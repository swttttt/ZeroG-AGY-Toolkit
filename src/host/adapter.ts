import type { z } from 'zod';
import type {
  Account,
  AccountFeatures,
  AuthStatus,
  HostConnection,
  ModelInfo,
  QuotaGroup,
  McpServerInfo,
  SearchHit,
  SessionSummary,
  SidecarInfo,
  HostRuleView,
} from '../shared/api.js';
import type { Logger } from '../server/logger.js';
import { appVersionOf, HOST_APP_PAGE, type HostRpcMethod } from './contract.js';
import { hostEnums } from './enums.js';
import { discoverLanguageServer } from './discovery.js';
import { LsClient, RpcError } from './ls-client.js';
import type { HostPaths } from './paths.js';
import { uriToPath, WorkspaceNames } from './paths.js';
import {
  AuthStatusResponse,
  AvailableModelsResponse,
  BackgroundTasksResponse,
  EmptyResponse,
  ForkConversationResponse,
  MarkdownResponse,
  McpServerStatesResponse,
  PluginsResponse,
  StepsResponse,
  GeneratorMetadataResponse,
  QuotaSummaryResponse,
  SearchConversationsResponse,
  SidecarsResponse,
  TrajectoriesResponse,
  UserStatusResponse,
  type GeneratorMetadata,
  type RawStep,
} from './schemas.js';

/** One plugin's rule files from a GetAllPlugins reply; null when the plugin is not listed. */
export function pluginRulesFrom(res: z.infer<typeof PluginsResponse>, name: string): HostRuleView[] | null {
  const plugin = (res.plugins ?? []).find((p) => p.name === name);
  if (!plugin) return null;
  return (plugin.rules ?? []).flatMap((r): HostRuleView[] => {
    const where = r.scope?.projectScope?.absoluteFilePath ?? r.memoryId;
    if (!where) return [];
    const raw = r.scope?.projectScope?.trigger;
    const trigger = raw === undefined ? undefined : hostEnums.note('memoryTrigger', raw).toLowerCase();
    return [{ path: uriToPath(where), ...(trigger ? { trigger } : {}) }];
  });
}

const RUNNING_STATUS = /RUNNING|EXECUTING|GENERATING|BUSY/;

function matchSourceOf(raw: string | undefined): SearchHit['matchSource'] {
  if (!raw) return undefined;
  const v = hostEnums.note('matchSource', raw);
  return v === 'AGENT' ? 'agent' : v === 'USER' ? 'user' : 'other';
}

export function shortStatus(status: string | undefined): string {
  return status === undefined ? 'UNKNOWN' : hostEnums.note('runStatus', status);
}

function nonEmpty(s: string | undefined): string | undefined {
  const t = s?.trim();
  return t ? t : undefined;
}

/** A link to a conversation other than `id` itself; a main conversation names itself as its root. */
function otherConversation(link: string | undefined, id: string): string | undefined {
  const t = nonEmpty(link);
  return t && t.toLowerCase() !== id.toLowerCase() ? t : undefined;
}

type Trajectory = NonNullable<z.infer<typeof TrajectoriesResponse>['trajectorySummaries']>[string];
/** Conversation types Antigravity runs for another conversation and never lists. */
const UNLISTED_TYPES = new Set(['CORTEX_TRAJECTORY_TYPE_SIDE_QUESTION', 'CORTEX_TRAJECTORY_TYPE_COMMIT_MESSAGE_GENERATION']);

/**
 * Antigravity's own rule for a conversation of its list (its window bundle, 2.40): no parent, no
 * subagent role, not a battle-mode fork, not a side question or commit message, not marked hidden.
 * The others (subagents, swarm workers…) are shown inside the conversation that started them.
 */
function listedByHost(t: Trajectory): boolean {
  const m = t.trajectoryMetadata;
  return !nonEmpty(m?.parentConversationId) && !m?.subagentSpec && !m?.isBattleModeFork && !m?.sourceMetadata?.hideFromConversationList && !UNLISTED_TYPES.has(t.trajectoryType ?? '');
}

type PlanInfo = NonNullable<NonNullable<NonNullable<z.infer<typeof UserStatusResponse>['userStatus']>['planStatus']>['planInfo']>;

/** Only what the host states; a flag it leaves out stays unknown rather than false. */
function features(p: PlanInfo | undefined): AccountFeatures | undefined {
  if (!p) return undefined;
  const f: AccountFeatures = {
    webSearch: p.cascadeWebSearchEnabled,
    browser: p.browserEnabled,
    background: p.canAllowCascadeInBackground,
    mcp: p.defaultTeamConfig?.allowMcpServers,
    autoRunCommands: p.defaultTeamConfig?.allowAutoRunCommands,
    knowledgeBase: p.knowledgeBaseEnabled,
  };
  const known = Object.fromEntries(Object.entries(f).filter(([, v]) => typeof v === 'boolean')) as AccountFeatures;
  return Object.keys(known).length ? known : undefined;
}

/**
 * The only module that talks to Antigravity. Everything above it receives
 * normalised ZeroG types, so a host change is absorbed here (or in the zod
 * schemas) instead of rippling through the product.
 */
/**
 * The language server keeps the quota it last fetched from Google and answers
 * from that until something asks it to refresh: after a little use the 5-hour
 * window could stay at a reading minutes old (seen on Antigravity 2.39). With
 * forceRefresh it fetches again, as Antigravity's own quota panel does; ZeroG
 * asks for that at most this often, and the readings in between get the value
 * that refresh left behind.
 */
export const QUOTA_REFRESH_MS = 60_000;
/** A refresh that does not answer this fast falls back to the cached reading. */
const QUOTA_REFRESH_TIMEOUT_MS = 5000;

export class HostAdapter {
  private client: LsClient | null = null;
  private readonly workspaceNames = new WorkspaceNames();
  private status: HostConnection = { connected: false, source: 'none', error: 'not-found', checkedAt: new Date(0).toISOString() };

  constructor(
    private readonly paths: HostPaths,
    private readonly log: Logger,
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  get mode(): 'sidecar' | 'standalone' {
    return this.env.ANTIGRAVITY_SIDECAR_WEB_PORT ? 'sidecar' : 'standalone';
  }

  /** The current host:port for matching native windows, without the RPC credentials. */
  get languageServerAddress(): string | null {
    return (this.client ?? this.discover())?.endpoint.address ?? null;
  }

  private discover(): LsClient | null {
    const endpoint = discoverLanguageServer(this.paths.appDataDir, this.env);
    if (!endpoint) return null;
    if (this.client?.endpoint.address !== endpoint.address) {
      this.log.info('host', `language server via ${endpoint.source} at ${endpoint.address}`);
    }
    this.client = new LsClient(endpoint, this.fetchImpl);
    return this.client;
  }

  /** Cheap liveness check; refreshes the endpoint when the host restarted. */
  async connection(): Promise<HostConnection> {
    const checkedAt = new Date().toISOString();
    let client = this.client ?? this.discover();
    let ok = client ? await client.healthy() : false;
    // Not answering: Antigravity may have restarted on another port; look again, once.
    if (client && !ok) {
      client = this.discover();
      ok = client ? await client.healthy() : false;
    }
    if (!client) {
      this.status = { connected: false, source: 'none', error: 'not-found', checkedAt };
      return this.status;
    }
    this.status = ok
      ? { connected: true, source: client.endpoint.source, lsVersion: client.endpoint.lsVersion, checkedAt }
      : { connected: false, source: client.endpoint.source, error: 'unreachable', checkedAt };
    return this.status;
  }

  lastConnection(): HostConnection {
    return this.status;
  }

  private versionCache: { address: string; at: number; version: string } | null = null;

  /**
   * The running Antigravity version, read from the page its language server
   * serves (no window or enhanced mode needed); the hub file's version when the
   * page does not say. Kept for `maxAgeMs` per language-server address.
   */
  async hostVersion(maxAgeMs = 10 * 60_000): Promise<string | null> {
    const client = this.client ?? this.discover();
    if (!client) return null;
    const { address } = client.endpoint;
    const c = this.versionCache;
    if (c && c.address === address && Date.now() - c.at < maxAgeMs) return c.version;
    let version: string | null = null;
    try {
      const res = await this.fetchImpl(`http://${address}${HOST_APP_PAGE}`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) version = appVersionOf(await res.text());
    } catch {
      // Not answering right now: the hub file may still say.
    }
    version ??= client.endpoint.lsVersion ?? null;
    if (version) this.versionCache = { address, at: Date.now(), version };
    return version;
  }

  private refreshedAt = new Map<HostRpcMethod, number>();

  /**
   * A call that takes forceRefresh: fresh from Google once per QUOTA_REFRESH_MS,
   * the language server's cached answer otherwise, or when the refresh fails.
   */
  private async refreshing<S extends z.ZodType>(method: 'RetrieveUserQuotaSummary' | 'GetAvailableModels', schema: S, now = Date.now()): Promise<z.infer<S>> {
    if (now - (this.refreshedAt.get(method) ?? 0) >= QUOTA_REFRESH_MS) {
      this.refreshedAt.set(method, now);
      try {
        return await this.rpc(method, { forceRefresh: true }, schema, QUOTA_REFRESH_TIMEOUT_MS);
      } catch (error) {
        this.log.debug('host', `${method} refresh failed, using the cached answer: ${(error as Error).message}`);
      }
    }
    return this.rpc(method, {}, schema);
  }

  private async rpc<S extends z.ZodType>(method: HostRpcMethod, body: unknown, schema: S, timeoutMs?: number): Promise<z.infer<S>> {
    let client = this.client ?? this.discover();
    if (!client) throw new RpcError('unreachable', method, 'language server not found');
    try {
      return await client.call(method, body, schema, { timeoutMs });
    } catch (error) {
      // The host may have restarted on a new port: rediscover once.
      if (error instanceof RpcError && error.code === 'unreachable') {
        client = this.discover();
        if (client) return client.call(method, body, schema, { timeoutMs });
      }
      throw error;
    }
  }

  async account(): Promise<Account | null> {
    const res = await this.rpc('GetUserStatus', {}, UserStatusResponse);
    const u = res.userStatus;
    if (!u || (!u.email && !u.name)) return null;
    return {
      name: u.name ?? '',
      email: u.email ?? '',
      planName: nonEmpty(u.planStatus?.planInfo?.planName),
      tierName: nonEmpty(u.userTier?.name),
      tierId: nonEmpty(u.userTier?.id),
      teamsTier: nonEmpty(u.planStatus?.planInfo?.teamsTier),
      avatarDataUrl: u.profilePictureUrl?.startsWith('data:image/') ? u.profilePictureUrl : undefined,
      features: features(u.planStatus?.planInfo),
    };
  }

  /** Whether the host's Google sign-in is still valid (read-only). */
  async authStatus(): Promise<AuthStatus> {
    const res = await this.rpc('GetAuthStatus', {}, AuthStatusResponse);
    return { valid: res.authResult?.hasValidAuth === true, scopes: res.authResult?.grantedScopes?.length ?? 0 };
  }

  async quota(): Promise<QuotaGroup[]> {
    const res = await this.refreshing('RetrieveUserQuotaSummary', QuotaSummaryResponse);
    return (res.response?.groups ?? []).map((g) => ({
      name: g.displayName ?? '',
      description: nonEmpty(g.description),
      buckets: (g.buckets ?? []).map((b) => ({
        id: b.bucketId ?? `${g.displayName}-${b.window}`,
        label: b.displayName ?? b.window ?? '',
        window: b.window ?? '',
        remainingFraction: b.remainingFraction,
        resetTime: nonEmpty(b.resetTime),
      })),
    }));
  }

  async models(): Promise<ModelInfo[]> {
    const res = await this.refreshing('GetAvailableModels', AvailableModelsResponse);
    return Object.entries(res.response?.models ?? {})
      .map(([id, m]) => ({
        id,
        label: m.displayName ?? id,
        provider: nonEmpty(m.modelProvider === undefined ? undefined : hostEnums.note('modelProvider', m.modelProvider)),
        maxContextTokens: m.maxTokens || undefined,
        maxOutputTokens: m.maxOutputTokens || undefined,
        supportsThinking: m.supportsThinking,
        supportsImages: m.supportsImages,
        recommended: m.recommended,
        remainingFraction: m.quotaInfo?.remainingFraction,
        resetTime: nonEmpty(m.quotaInfo?.resetTime),
      }))
      .sort((a, b) => Number(Boolean(b.recommended)) - Number(Boolean(a.recommended)) || a.label.localeCompare(b.label));
  }

  async sidecars(): Promise<SidecarInfo[]> {
    const res = await this.rpc('GetSidecars', {}, SidecarsResponse);
    return (res.sidecars ?? []).map((s) => ({
      id: s.sidecarId,
      name: s.config?.displayName ?? s.sidecarId,
      status: s.status === undefined ? 'UNKNOWN' : hostEnums.note('sidecarStatus', s.status),
      running: s.status === 'SIDECAR_STATUS_RUNNING',
      bundled: Boolean(s.isBundled),
      startedAt: s.startTimeMs ? new Date(s.startTimeMs).toISOString() : undefined,
    }));
  }

  /**
   * Full session list. SearchConversations (empty query) is the host's own
   * index of every conversation; GetAllCascadeTrajectories adds live status
   * and step counts for the ones currently loaded.
   */
  async sessions(): Promise<SessionSummary[]> {
    const [index, loaded] = await Promise.all([
      this.rpc('SearchConversations', {}, SearchConversationsResponse),
      this.rpc('GetAllCascadeTrajectories', {}, TrajectoriesResponse).catch((error) => {
        this.log.warn('host', `GetAllCascadeTrajectories failed: ${(error as Error).message}`);
        return { trajectorySummaries: {} } as z.infer<typeof TrajectoriesResponse>;
      }),
    ]);
    const live = loaded.trajectorySummaries ?? {};
    const byId = new Map<string, SessionSummary>();
    for (const r of index.results ?? []) {
      byId.set(r.cascadeId, {
        id: r.cascadeId,
        title: nonEmpty(r.title) ?? '',
        status: 'IDLE',
        running: false,
        stepCount: 0,
        modifiedAt: nonEmpty(r.lastModifiedTime),
        workspaces: r.workspaceName ? [r.workspaceName] : [],
      });
    }
    for (const [id, t] of Object.entries(live)) {
      const prev = byId.get(id);
      const status = shortStatus(t.status);
      const workspaces = (t.workspaces ?? []).map((w) => w.workspaceFolderAbsoluteUri).filter((u): u is string => Boolean(u)).map(uriToPath);
      const rootId = otherConversation(t.trajectoryMetadata?.rootConversationId, id) ?? otherConversation(t.trajectoryMetadata?.parentConversationId, id);
      byId.set(id, {
        id,
        // A subagent has neither title nor summary; its role says what it was for.
        title: nonEmpty(t.annotations?.title) ?? nonEmpty(t.summary) ?? prev?.title ?? nonEmpty(t.trajectoryMetadata?.subagentSpec?.role) ?? '',
        status,
        running: RUNNING_STATUS.test(status),
        stepCount: t.stepCount,
        createdAt: nonEmpty(t.createdTime),
        modifiedAt: nonEmpty(t.lastModifiedTime) ?? prev?.modifiedAt,
        lastUserInputAt: nonEmpty(t.lastUserInputTime),
        workspaces: workspaces.length ? workspaces : (prev?.workspaces ?? []),
        projectId: nonEmpty(t.trajectoryMetadata?.projectId),
        rootId,
        ...(rootId || !listedByHost(t) ? { hidden: true } : {}),
        forkParentId: nonEmpty(t.forkParentConversationId),
      });
    }
    const list = [...byId.values()];
    this.workspaceNames.learn(list.flatMap((s) => s.workspaces));
    for (const s of list) s.workspaces = s.workspaces.map((w) => this.workspaceNames.resolve(w));
    return list.sort((a, b) => (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? ''));
  }

  async search(query: string): Promise<SearchHit[]> {
    const res = await this.rpc('SearchConversations', { query }, SearchConversationsResponse);
    return (res.results ?? []).map((r) => ({
      id: r.cascadeId,
      title: nonEmpty(r.title) ?? '',
      workspace: nonEmpty(r.workspaceName),
      snippet: nonEmpty(r.snippet),
      matchedStepIndex: r.matchSource ? r.matchedStepIndex : undefined,
      matchSource: matchSourceOf(r.matchSource),
      modifiedAt: nonEmpty(r.lastModifiedTime),
    }));
  }

  async generatorMetadata(sessionId: string): Promise<GeneratorMetadata> {
    return this.rpc('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: sessionId }, GeneratorMetadataResponse, 20000);
  }

  /**
   * Steps from `offset` on. The host supports an offset, so a long
   * conversation is read once and then only from its first unfinished step.
   */
  async steps(sessionId: string, offset = 0): Promise<RawStep[]> {
    const res = await this.rpc('GetCascadeTrajectorySteps', { cascadeId: sessionId, stepOffset: offset }, StepsResponse, 30_000);
    return res.steps ?? [];
  }

  async mcpServers(): Promise<{ servers: McpServerInfo[]; loading: boolean }> {
    const res = await this.rpc('GetMcpServerStates', {}, McpServerStatesResponse);
    const servers = (res.states ?? []).map((s): McpServerInfo => {
      const raw = hostEnums.note('mcpStatus', s.status);
      const status = raw === 'READY' ? 'ready' : raw === 'PENDING' ? 'pending' : raw === 'ERROR' ? 'error' : raw.startsWith('DISABLED') ? 'disabled' : 'unknown';
      return {
        name: nonEmpty(s.spec?.serverName) ?? nonEmpty(s.spec?.name) ?? nonEmpty(s.serverInfo?.name) ?? '?',
        status,
        tools: s.tools?.length ?? 0,
        toolErrors: s.toolErrors?.length ?? 0,
        error: nonEmpty(s.error),
        version: nonEmpty(s.serverInfo?.version),
      };
    });
    return { servers, loading: Boolean(res.isLoading) };
  }

  /**
   * The rule files Antigravity has loaded for one plugin (read-only), or null when it
   * does not list that plugin. Triggers come back as always_on, manual, model_decision…
   */
  async pluginRules(name: string): Promise<HostRuleView[] | null> {
    return pluginRulesFrom(await this.rpc('GetAllPlugins', {}, PluginsResponse), name);
  }

  /** Background tasks the host is running right now (any conversation). */
  async backgroundTasks(): Promise<RawStep[]> {
    const res = await this.rpc('ListBackgroundTasks', {}, BackgroundTasksResponse);
    return (res.tasks ?? []).map((t) => (t.step ?? {}) as RawStep);
  }

  /** Stops the current run of one conversation (official RPC, same as the stop button in Antigravity). */
  async cancel(sessionId: string): Promise<void> {
    await this.rpc('CancelCascadeInvocation', { cascadeId: sessionId }, EmptyResponse, 15_000);
  }

  /** Stops a conversation together with the subagents and tasks it started. */
  async stopTree(sessionId: string): Promise<void> {
    await this.rpc('ForceStopCascadeTree', { conversationId: sessionId }, EmptyResponse, 15_000);
  }

  /**
   * Conversations archived in Antigravity, asked for separately so none is
   * missed if the default index leaves them out. (On 2.38 a conversation
   * archived moments ago still shows in the default index for a while.)
   */
  async archivedSessions(): Promise<SessionSummary[]> {
    const res = await this.rpc('SearchConversations', { filters: { archivedOnly: true } }, SearchConversationsResponse);
    return (res.results ?? []).map((r) => ({
      id: r.cascadeId,
      title: nonEmpty(r.title) ?? '',
      status: 'IDLE',
      running: false,
      stepCount: 0,
      modifiedAt: nonEmpty(r.lastModifiedTime),
      workspaces: r.workspaceName ? [this.workspaceNames.resolve(r.workspaceName)] : [],
    }));
  }

  /**
   * Sets star / pin / archive on conversations through the host's own
   * annotation call. Always a merge: fields not sent stay as they are
   * (verified on Antigravity 2.38; a replace would drop the host's other
   * per-conversation settings).
   */
  async annotate(sessionId: string, patch: { starred?: boolean; pinned?: boolean; archived?: boolean }): Promise<void> {
    await this.rpc('UpdateConversationAnnotations', { cascadeId: sessionId, annotations: patch, mergeAnnotations: true }, EmptyResponse, 10_000);
  }

  /**
   * Starts a new conversation holding this one's steps up to and including
   * `step` (Antigravity's own fork; it adds a system note after them). On 2.38
   * the new conversation does not record where it came from.
   */
  async fork(sessionId: string, step: number): Promise<z.infer<typeof ForkConversationResponse>> {
    return this.rpc('ForkConversation', { sourceCascadeId: sessionId, forkAtStepIndex: step, targetForkWorkspace: 'FORK_TARGET_CURRENT_WORKSPACE' }, ForkConversationResponse, 30_000);
  }

  /** The conversation as Markdown, rendered by the host. */
  async markdown(sessionId: string): Promise<string> {
    return (await this.rpc('ConvertTrajectoryToMarkdown', { conversationId: sessionId }, MarkdownResponse, 30_000)).markdown ?? '';
  }

  /** Read-only probes used by the diagnostics page and compatibility checks. */
  probes(): Record<string, () => Promise<unknown>> {
    return {
      account: () => this.account(),
      quota: () => this.quota(),
      models: () => this.models(),
      sessions: () => this.sessions(),
      sidecars: () => this.sidecars(),
      mcp: async () => (await this.mcpServers()).servers,
    };
  }
}
