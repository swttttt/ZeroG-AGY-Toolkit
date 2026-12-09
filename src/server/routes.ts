import { activePricing } from '../shared/pricing.js';
import { FontCatalog } from './fonts.js';
import { refreshFx } from './fx.js';
import { checkShareFolder, ShareError, type UsageShare } from './usage-share.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import type { HostAdapter } from '../host/adapter.js';
import { isSessionId, type HostPaths } from '../host/paths.js';
import { AgentTracker, agentState, backgroundFrom, summarize, tokensBySession } from '../agents/tracker.js';
import { compactStep } from '../agents/steps.js';
import { buildContextReport } from '../core/context.js';
import { contextRunway } from '../core/runway.js';
import { extractTurns } from '../core/session-extract.js';
import { dedupeCalls, normaliseGenerations, unifyModelIds } from '../telemetry/generations.js';
import { aggregateUsage, localDay, recordTime, recordsToCsv } from '../core/usage.js';
import { quotaCycles, resolveUsageRange, UsageRangeError, type ResolvedUsageRange } from '../core/usage-range.js';
import { accountTimeline, buildRequests, hasFlag, matchesFilters, sortRequests, usageFacets } from '../core/usage-requests.js';
import { LOOKBACK_DAYS } from '../core/analysis.js';
import { buildAttention } from '../core/attention.js';
import { analyzeBuckets, planQuota, recoveries, WINDOW_HOURS } from '../core/quota.js';
import { GitError, baseName, childRepos, gitUserEmail, isAbsolutePath, isDirectory, readGitStatus, recentCommits, type GitCommit } from '../core/git.js';
import { listProjects, projectReport } from '../core/projects.js';
import type { TelemetryService } from '../core/telemetry-service.js';
import type { StoredSubagents } from '../telemetry/subagents.js';
import { registerNativeRoutes, type NativeRouteDeps } from '../native/routes.js';
import type {
  AgentActionsResponse,
  AttentionResponse,
  CliInfo,
  ContextReport,
  GitStatus,
  ProjectDetail,
  ProjectsResponse,
  WorkspaceResponse,
  AgentsResponse,
  AccountsResponse,
  BackgroundTaskInfo,
  DiagnosticCheck,
  DiagnosticsResponse,
  HostSnapshot,
  WindowPerf,
  QuotaReport,
  MetaResponse,
  SearchResponse,
  SessionsResponse,
  SessionSummary,
  UsageFilters,
  UsageReport,
  UsageRequest,
  UsageRequestFlag,
  UsageRequestSort,
  UsageRequestsResponse,
} from '../shared/api.js';
import { HttpError, type Handler } from './http.js';
import { hostError, intParam, json, memo, settingsPullReply } from './route-util.js';
import { redactChangeResult, redactSettings, restoreSecrets } from './secrets.js';
import { registerAccountRoutes } from './account-routes.js';
import { registerAgentRuleRoutes, type AgentRules } from './agent-rules.js';
import { AccountSwitcher } from './account-switch.js';
import type { AccountVault } from './account-vault.js';
import type { AgyQuota } from './agy-quota.js';
import { AutoSwitch } from './auto-switch.js';
import type { ShimResult } from './cli-shims.js';
import { previewLocalFile } from '../core/file-preview.js';
import { EXT_ID_ATTR, EXT_ROOT_ATTR, loadExtensionRegistry, ZEROG_PUBLIC_THEME_VARS } from '../shared/extensions.js';
import { AiHelperService } from './ai-client.js';
import { registerAiRoutes } from './ai-routes.js';
import { ExternalSubagentManager } from './external-agent.js';
import { CliModelDiscovery } from './model-discovery.js';
import { registerSshRoutes } from './ssh-routes.js';
import type { SshRemoteService } from './ssh-remote.js';
import { registerWslRoutes } from './wsl-routes.js';
import type { CliUsageCollector } from '../telemetry/cli-usage.js';
import { registerInstanceRoutes } from './instance-routes.js';
import type { InstanceManager } from './instances.js';
import { registerProxyRoutes } from './proxy-routes.js';
import type { ProxyManager } from './proxy.js';
import type { SshSyncService } from './ssh-sync.js';
import { mkdtemp, readFile as readFileAsync, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { findAntigravityExe } from '../native/launch.js';
import { registerPromptRoutes } from './prompt-routes.js';
import type { PromptStore } from './store/prompts.js';
import { registerExplorerRoutes, type ExplorerStores } from './explorer-routes.js';
import type { AccountBook } from './store/accounts.js';
import { createNativeServices, type NativeUpdater } from './native-services.js';
import { SystemNotifier } from './notifier.js';
import type { Logger } from './logger.js';
import type { ActionLog } from './store/actions.js';
import { accountHash, type QuotaHistory } from './store/quota-history.js';
import { exportSettings, planImport, SettingsFileError, type SettingsStore } from './store/settings.js';
import { CompatLog } from './store/compat.js';
import type { HostWatch } from './host-check.js';
import { ProcessMeter } from './perf.js';
import { rpcHealth } from '../host/ls-client.js';
import { hostVersionOf } from '../shared/host-anchors.js';
import { homedir } from 'node:os';

/** Filled in by createRoutes for the server's own timers. */
export interface RouteHooks {
  autoSwitch?: AutoSwitch;
  /** GET /api/accounts' body, for the tray. */
  accountsBody?: () => Promise<AccountsResponse>;
}

export interface RouteDeps {
  version: string;
  startedAt: string;
  paths: HostPaths;
  adapter: HostAdapter;
  telemetry: TelemetryService;
  /** Subagents the host no longer lists, whose calls usage still counts. */
  subagents: StoredSubagents;
  settings: SettingsStore;
  actions: ActionLog;
  log: Logger;
  /** Local record of quota readings; without it the quota page shows only the live reading. */
  quotaHistory?: QuotaHistory;
  /** Minutes between background quota readings (shown to the user). */
  quotaIntervalMin?: number;
  native?: Omit<NativeRouteDeps, 'sessions' | 'log'>;
  /** Session Explorer's index and notes; without them its routes are not registered. */
  explorer?: ExplorerStores;
  /** Prompt templates; without them the prompt routes are not registered. */
  prompts?: PromptStore;
  /** Accounts seen signed in to Antigravity; without it the account routes are not registered. */
  accounts?: AccountBook;
  /** Saved sign-ins for one-click switching (Windows; needs `native` for the restart). */
  vault?: AccountVault;
  /** This server's own file: the account switch on macOS and Linux runs it again for its switch step. */
  serverFile?: string;
  /** Saved accounts' quota through Antigravity's CLI (agy). */
  agy?: AgyQuota;
  /** Standalone global proxy manager; without it the proxy routes are not registered. */
  proxy?: ProxyManager;
  /** Filled in here for the server's timers: the low-quota check made with the switcher, and the accounts body the tray shows. */
  hooks?: RouteHooks;
  /** Copying a saved sign-in to an SSH host (needs `vault` and `accounts`). */
  ssh?: SshSyncService;
  /** Zero-install SSH remote sessions/usage collector and cross-device settings sync. */
  sshRemote?: SshRemoteService;
  /** Local `agy` CLI & safety-precheck usage collector. */
  cliUsage?: CliUsageCollector;
  /** Optional M6 AI helper service & external subagent runner. */
  ai?: AiHelperService;
  externalSubagents?: ExternalSubagentManager;
  /** Installed sidecars/hub folder (for generating the stable delegation MCP snippet). */
  hubDir?: string | null;
  /** The `zerog` command line and MCP launchers, once written (installed copy only). */
  cli?: () => ShimResult | null;
  /** Extra Antigravity instances (own --user-data-dir); without it the routes are not registered. */
  instances?: InstanceManager;
  /** Starts the system notifier (needs `native`). The server does; tests leave it off. */
  systemNotify?: boolean;
  /** Per-Antigravity-version record of the window parts the components found. */
  compat?: CompatLog;
  /** Notices an Antigravity update, checks it, and clears account switching on it. */
  hostWatch?: HostWatch;
  /** Multi-device usage through a shared folder; without it the share routes are not registered. */
  share?: UsageShare;
  /** CPU and memory samples of this process. */
  meter?: ProcessMeter;
  /** Installed fonts for the font picker; tests give their own folders. */
  fonts?: FontCatalog;
  /** Optional agent rules in the plugin's rules folder; without it the routes are not registered. */
  agentRules?: AgentRules;
  /** The update manager for Antigravity's window, once it exists. */
  updates?: () => NativeUpdater | null;
}

const REQUEST_FLAGS: readonly UsageRequestFlag[] = ['retried', 'cacheDrop', 'compaction'];
const REQUEST_SORTS: readonly UsageRequestSort[] = ['time', 'tokens', 'output', 'ttft', 'cost'];

/** Filters of the usage views. workspace="" means conversations without a folder, account="" calls with no known account. */
function usageFilters(p: URLSearchParams): UsageFilters {
  const f: UsageFilters = {};
  const model = p.get('model');
  if (model) f.model = model.slice(0, 300);
  const workspace = p.get('workspace');
  if (workspace !== null) f.workspace = workspace.slice(0, 2000);
  const session = p.get('session');
  if (session) {
    if (!isSessionId(session)) throw new HttpError(400, 'session must be a conversation id', 'bad_param');
    f.session = session;
  }
  const account = p.get('account');
  if (account !== null) {
    if (account && !/^[0-9a-f]{12}$/.test(account)) throw new HttpError(400, 'account must be an account id', 'bad_param');
    f.account = account;
  }
  const device = p.get('device');
  if (device !== null) {
    if (!/^[0-9a-f]{12}$/.test(device)) throw new HttpError(400, 'device must be a device id', 'bad_param');
    f.device = device;
  }
  return f;
}

export function createRoutes(deps: RouteDeps): Map<string, Handler> {
  const { adapter, telemetry, settings, actions, log } = deps;
  const tracker = new AgentTracker(adapter);
  const routes = new Map<string, Handler>();

  const sessions = memo(3000, () => adapter.sessions());
  const settled = <T>(p: Promise<T>, scope: string) =>
    p.catch((error) => {
      log.warn('host', `${scope}: ${(error as Error).message}`);
      return null;
    });

  const host = memo(5000, async (): Promise<HostSnapshot> => {
    const connection = await adapter.connection();
    if (!connection.connected) {
      return { connection, account: null, auth: null, quota: null, models: [], sidecars: [], fetchedAt: new Date().toISOString() };
    }
    let accountFailed = false;
    const [account, auth, quota, models, sidecars] = await Promise.all([
      adapter.account().catch((error) => {
        accountFailed = true;
        log.warn('host', `account: ${(error as Error).message}`);
        return null;
      }),
      settled(adapter.authStatus(), 'auth'),
      settled(adapter.quota(), 'quota'),
      settled(adapter.models(), 'models'),
      settled(adapter.sidecars(), 'sidecars'),
    ]);
    // Every fresh reading the UI triggers also feeds the quota history and the account book.
    if (quota?.length) deps.quotaHistory?.record(quota, account?.email);
    // A failed account call is not a sign-out: only a clean "nobody signed in" counts as one.
    if (!accountFailed) deps.accounts?.observe({ connected: true, account, auth, quota });
    return { connection, account, auth, quota, models: models ?? [], sidecars: sidecars ?? [], fetchedAt: new Date().toISOString() };
  });

  const loadSessions = async (): Promise<SessionSummary[]> => {
    try {
      return await sessions();
    } catch (error) {
      throw hostError(error);
    }
  };

  routes.set('GET /api/meta', async () => {
    const meta: MetaResponse = {
      name: 'ZeroG-AGY-Toolkit',
      version: deps.version,
      mode: adapter.mode,
      platform: process.platform,
      nodeVersion: process.version,
      dataDir: deps.paths.dataDir,
      appDataDir: deps.paths.appDataDir,
      host: await adapter.connection(),
      startedAt: deps.startedAt,
    };
    return json(meta);
  });

  routes.set('GET /api/host', async () => json(await host()));

  routes.set('GET /api/sessions', async () => {
    const data: SessionsResponse = { sessions: await loadSessions(), source: 'official', fetchedAt: new Date().toISOString() };
    return json(data);
  });

  routes.set('GET /api/search', async ({ url }) => {
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
    if (!q) throw new HttpError(400, 'q is required', 'bad_param');
    try {
      const data: SearchResponse = { query: q, hits: await adapter.search(q), source: 'official' };
      return json(data);
    } catch (error) {
      throw hostError(error);
    }
  });

  /**
   * The conversations whose calls count toward usage, with their calls since `since`: the
   * host's list plus the subagents it has unloaded (telemetry/subagents.ts).
   */
  const usageSessions = async (since: number) => {
    const known = await deps.subagents.complete(await loadSessions());
    let list = known.sessions;
    // Sessions untouched inside the window cannot contribute calls to it.
    const relevant = list.filter((s) => !s.modifiedAt || Date.parse(s.modifiedAt) >= since);
    const { records, scanned, failed } = await telemetry.records(relevant);
    // Reading an unloaded subagent's calls loads it; now the host says which conversation started it.
    if (deps.subagents.ask(relevant.filter((s) => known.unnamed.has(s.id)).map((s) => s.id))) {
      const relisted = await adapter.sessions().catch(() => null);
      if (relisted) list = (await deps.subagents.complete(relisted)).sessions;
    }
    return { list, records, scanned, failed };
  };

  const usageFor = (days: number) => usageSessions(Date.now() - days * 86_400_000);

  /** Range, filters and calls behind every usage view, built in one place so the page, the list and the export agree. */
  const usageQuery = async (url: URL) => {
    const now = new Date();
    const p = url.searchParams;
    const snapshot = await host().catch(() => null);
    const cycles = quotaCycles((snapshot?.quota ?? []).flatMap((g) => g.buckets), WINDOW_HOURS, now);
    const resolve = (earliest?: Date): ResolvedUsageRange => {
      try {
        return resolveUsageRange({ range: p.get('range'), days: p.get('days'), from: p.get('from'), to: p.get('to') }, now, { cycles, ...(earliest ? { earliest } : {}) });
      } catch (error) {
        if (error instanceof UsageRangeError) throw new HttpError(400, error.message, error.code);
        throw error;
      }
    };
    let range = resolve();
    const all = range.range === 'all';
    const filters = usageFilters(p);
    // The analysis always looks back four weeks, even when a shorter range is shown.
    const since = all ? -Infinity : Math.min(range.from.getTime(), now.getTime() - LOOKBACK_DAYS * 86_400_000);
    const local = await usageSessions(since);
    const { list, scanned, failed } = local;
    // Local `agy` CLI and safety precheck calls (enabled by default).
    const cliData =
      deps.cliUsage && settings.get().includeCliUsage
        ? await deps.cliUsage.collect().catch((error) => {
            log.warn('cli-usage', `local CLI usage not read: ${(error as Error).message}`);
            return null;
          })
        : null;
    const localWithCli = cliData?.records.length ? local.records.concat(cliData.records) : local.records;
    const baseSessions = cliData?.sessions.length ? [...list, ...cliData.sessions] : list;

    // Other computers' calls, from the shared folder and/or configured SSH remote hosts.
    const share = deps.share?.enabled ? deps.share : undefined;
    const remote = share
      ? await share.remote(baseSessions).catch((error) => {
          log.warn('share', `shared usage not read: ${(error as Error).message}`);
          return null;
        })
      : null;
    const sshHosts = settings.get().sshUsageHosts;
    const sshRemoteData =
      deps.sshRemote && sshHosts.length
        ? await deps.sshRemote.remoteUsage(sshHosts, [...baseSessions, ...(remote?.sessions ?? [])]).catch((error) => {
            log.warn('ssh-remote', `SSH remote usage not read: ${(error as Error).message}`);
            return null;
          })
        : null;

    const remoteRecords = [...(remote?.records ?? []), ...(sshRemoteData?.records ?? [])];
    const remoteSessions = [...(remote?.sessions ?? []), ...(sshRemoteData?.sessions ?? [])];
    const remoteNames = new Map<string, string>([...(remote?.names ?? []), ...(sshRemoteData?.names ?? [])]);
    const localDevice = share ? await share.deviceId() : sshRemoteData?.records.length ? 'local' : undefined;
    const localDeviceName = share ? share.deviceName() : 'This device';
    const devices = localDevice ? { local: localDevice, name: (id: string) => (id === localDevice ? localDeviceName : (remoteNames.get(id) ?? id)) } : undefined;
    const sessions = new Map([...baseSessions, ...remoteSessions].map((s) => [s.id, s]));
    // A call read from more than one place (another computer's copy of this one's file, a forked conversation) counts once.
    const records = dedupeCalls(unifyModelIds(remoteRecords.length ? localWithCli.concat(remoteRecords) : localWithCli), (id) => sessions.get(id)?.createdAt);
    if (all) {
      let first = Infinity;
      for (const r of records) {
        const at = recordTime(r, sessions)?.getTime();
        if (at !== undefined && at < first) first = at;
      }
      range = resolve(Number.isFinite(first) ? new Date(first) : undefined);
    }
    const accounts = accountTimeline(deps.accounts ? [...deps.accounts.history(1000)].reverse() : []);
    const rows = buildRequests(records, sessions, { pricing: activePricing(settings.get()), accounts, ...(devices ? { localDevice: devices.local, deviceName: devices.name } : {}) });
    const from = range.from.getTime();
    const to = range.to.getTime();
    const inRange = rows.filter((r) => {
      const t = r.time ? Date.parse(r.time) : NaN;
      return t >= from && t <= to;
    });
    const keep = (r: UsageRequest) => matchesFilters(r, filters);
    // The records behind the charts keep the four-week lookback; the filters apply to them as well.
    const rowOf = new Map(rows.map((r) => [`${r.sessionId}#${r.ordinal}`, r]));
    const filtered = records.filter((rec) => {
      const row = rowOf.get(`${rec.sessionId}#${rec.ordinal}`);
      return !!row && keep(row);
    });
    const labelOf = (id: string) => deps.accounts?.list().find((a) => a.id === id)?.masked;
    const extra = {
      ...(filters.session ? { sessionTitle: sessions.get(filters.session)?.title || filters.session.slice(0, 8) } : {}),
      ...(accounts.since !== undefined ? { accountsSince: new Date(accounts.since).toISOString() } : {}),
    };
    return { now, range, cycles, sessions, records, filtered, scanned, failed, filters, inRange, keep, labelOf, extra, devices };
  };

  routes.set('GET /api/usage', async ({ url }) => {
    const q = await usageQuery(url);
    const report = aggregateUsage(q.filtered, q.sessions, { from: q.range.from, to: q.range.to, now: q.now, pricing: activePricing(settings.get()), sessionsScanned: q.scanned, sessionsFailed: q.failed, ...(q.devices ? { devices: q.devices } : {}) });
    const requestFlags = { retried: 0, cacheDrop: 0, compaction: 0 };
    for (const r of q.inRange) if (q.keep(r)) for (const f of REQUEST_FLAGS) if (hasFlag(r, f)) requestFlags[f]++;
    const data: UsageReport = { ...report, range: q.range.range, filters: q.filters, facets: usageFacets(q.inRange, q.filters, q.labelOf, q.devices), cycles: q.cycles, requestFlags, ...q.extra };
    return json(data);
  });

  routes.set('GET /api/usage/requests', async ({ url }) => {
    const q = await usageQuery(url);
    const flag = url.searchParams.get('flag');
    if (flag !== null && !REQUEST_FLAGS.includes(flag as UsageRequestFlag)) throw new HttpError(400, `flag must be one of ${REQUEST_FLAGS.join(', ')}`, 'bad_param');
    const sort = url.searchParams.get('sort') ?? 'time';
    if (!REQUEST_SORTS.includes(sort as UsageRequestSort)) throw new HttpError(400, `sort must be one of ${REQUEST_SORTS.join(', ')}`, 'bad_param');
    const offset = intParam(url, 'offset', 0, 0, 10_000_000);
    const limit = intParam(url, 'limit', 100, 1, 500);
    const matching = q.inRange.filter(q.keep);
    const counts = { calls: matching.length, retried: 0, cacheDrop: 0, compaction: 0 };
    for (const r of matching) for (const f of REQUEST_FLAGS) if (hasFlag(r, f)) counts[f]++;
    const listed = sortRequests(flag ? matching.filter((r) => hasFlag(r, flag as UsageRequestFlag)) : matching, sort as UsageRequestSort);
    const data: UsageRequestsResponse = {
      range: q.range.range,
      from: q.range.from.toISOString(),
      to: q.range.to.toISOString(),
      filters: q.filters,
      counts,
      total: listed.length,
      offset,
      limit,
      rows: listed.slice(offset, offset + limit),
      ...q.extra,
      generatedAt: new Date().toISOString(),
    };
    return json(data);
  });

  routes.set('GET /api/usage/export', async ({ url }) => {
    const format = url.searchParams.get('format') ?? 'csv';
    if (format !== 'csv' && format !== 'json') throw new HttpError(400, 'format must be csv or json', 'bad_param');
    const q = await usageQuery(url);
    const from = q.range.from.getTime();
    const to = q.range.to.getTime();
    const inRange = q.filtered.filter((r) => {
      const t = recordTime(r, q.sessions)?.getTime();
      return t !== undefined && t >= from && t <= to;
    });
    const stamp = localDay(new Date());
    const scope = q.filters.session ? `session-${q.filters.session.slice(0, 8)}` : `usage-${url.searchParams.get('days') ? `${url.searchParams.get('days')}d` : q.range.range}`;
    const base = `zerog-${scope}-${stamp}`;
    if (format === 'csv') {
      return { kind: 'file', contentType: 'text/csv; charset=utf-8', filename: `${base}.csv`, data: recordsToCsv(inRange, q.sessions, activePricing(settings.get()), q.devices) };
    }
    const report = aggregateUsage(q.filtered, q.sessions, { from: q.range.from, to: q.range.to, now: q.now, pricing: activePricing(settings.get()), sessionsScanned: q.scanned, sessionsFailed: q.failed, ...(q.devices ? { devices: q.devices } : {}) });
    const body = JSON.stringify({ generator: `ZeroG-AGY-Toolkit ${deps.version}`, range: q.range.range, filters: q.filters, report, records: inRange }, null, 2);
    return { kind: 'file', contentType: 'application/json; charset=utf-8', filename: `${base}.json`, data: body };
  });

  routes.set('GET /api/context', async ({ url }) => {
    const list = await loadSessions();
    const requested = url.searchParams.get('session');
    if (requested && !isSessionId(requested)) throw new HttpError(400, 'session must be a conversation id', 'bad_param');
    const session = requested ? list.find((s) => s.id === requested) : (list.find((s) => s.running) ?? list[0]);
    if (!session) throw new HttpError(404, 'no session', 'no_session');
    try {
      const [{ metadata, stepTimes }, steps] = await Promise.all([
        telemetry.metadata(session.id, session.running ? 2000 : 15_000),
        // Steps only label tool output (files vs other tools); the report stands without them.
        tracker.steps(session).catch((error) => {
          log.warn('context', `steps for ${session.id.slice(0, 8)}: ${(error as Error).message}`);
          return undefined;
        }),
      ]);
      const report = buildContextReport(session, metadata, stepTimes, steps && new Map(steps.map((st) => [st.index, st])));
      if (!report) throw new HttpError(404, 'this session has no context data yet', 'no_context');
      // Turns left, the same estimate the input bar shows; the report stands without it.
      const index = deps.explorer?.index;
      const turns = await (settings.get().sessionIndex && index ? index.ensure(session).then((e) => e.turns) : adapter.steps(session.id, 0).then((raw) => extractTurns(raw))).catch(() => null);
      const runway = turns?.length
        ? contextRunway(normaliseGenerations(session.id, metadata, stepTimes), turns, { used: report.used, max: report.max, lastCompactionAt: report.compactions.at(-1)?.before, running: session.running })
        : undefined;
      return json(runway ? { ...report, runway } : report);
    } catch (error) {
      throw hostError(error);
    }
  });

  // ── Workspace & Git (read-only) ───────────────────────────────────────
  const workspaceList = listProjects;

  const gitCache = new Map<string, () => Promise<GitStatus>>();
  const gitFor = (path: string) => {
    let load = gitCache.get(path);
    if (!load) {
      if (gitCache.size > 20) gitCache.clear();
      load = memo(5000, () => readGitStatus(path));
      gitCache.set(path, load);
    }
    return load();
  };

  const workspace = async (requested?: string): Promise<WorkspaceResponse> => {
    const recent = workspaceList(await loadSessions());
    // Only folders Antigravity itself reported: the endpoint never probes arbitrary paths.
    const pick = requested ? recent.find((w) => w.path === requested) : recent[0];
    if (requested && !pick) throw new HttpError(404, 'not a workspace of any Antigravity conversation', 'no_workspace');
    if (!pick) return { recent, fetchedAt: new Date().toISOString() };
    if (!isAbsolutePath(pick.path)) return { current: { ...pick, exists: false, nameOnly: true, git: null }, recent: recent.slice(0, 12), fetchedAt: new Date().toISOString() };
    const exists = await isDirectory(pick.path);
    let git: GitStatus | null = null;
    let gitError: NonNullable<WorkspaceResponse['current']>['gitError'];
    let gitErrorDetail: string | undefined;
    if (exists) {
      try {
        git = await gitFor(pick.path);
      } catch (error) {
        gitError = error instanceof GitError ? error.code : 'failed';
        if (gitError === 'failed') gitErrorDetail = (error as Error).message.slice(0, 200);
        if (gitError !== 'not-repo') log.warn('git', `${gitError}: ${(error as Error).message}`);
      }
    }
    const nested = gitError === 'not-repo' ? await childRepos(pick.path) : undefined;
    return { current: { ...pick, exists, git, gitError, gitErrorDetail, childRepos: nested?.length ? nested : undefined }, recent: recent.slice(0, 12), fetchedAt: new Date().toISOString() };
  };

  routes.set('GET /api/workspace', async ({ url }) => json(await workspace(url.searchParams.get('path')?.slice(0, 1024) || undefined)));

  // ── Projects ──────────────────────────────────────────────────────────
  routes.set('GET /api/projects', async () => {
    const body: ProjectsResponse = { projects: workspaceList(await loadSessions()).slice(0, 40), fetchedAt: new Date().toISOString() };
    return json(body);
  });

  const commitCache = new Map<string, () => Promise<{ commits: GitCommit[]; by: 'you' | 'all' }>>();
  const commitsFor = (path: string, days: number) => {
    const key = `${days}|${path}`;
    let load = commitCache.get(key);
    if (!load) {
      if (commitCache.size > 20) commitCache.clear();
      load = memo(30_000, async () => {
        const email = await gitUserEmail(path);
        return { commits: await recentCommits(path, days, email), by: email ? ('you' as const) : ('all' as const) };
      });
      commitCache.set(key, load);
    }
    return load();
  };

  routes.set('GET /api/projects/detail', async ({ url }) => {
    const requested = url.searchParams.get('path')?.slice(0, 1024) || undefined;
    const days = intParam(url, 'days', 30, 1, 90);
    const { list, records } = await usageFor(days);
    const projects = workspaceList(list);
    // Only folders Antigravity itself reported: the endpoint never probes arbitrary paths.
    const pick = requested ? projects.find((w) => w.path === requested) : projects[0];
    if (!pick) throw new HttpError(404, 'not a workspace of any Antigravity conversation', 'no_workspace');
    const nameOnly = !isAbsolutePath(pick.path);
    const exists = !nameOnly && (await isDirectory(pick.path));
    let git: GitStatus | null = null;
    let gitError: ProjectDetail['gitError'];
    let commits: GitCommit[] | null = null;
    let commitsBy: ProjectDetail['commitsBy'];
    let repos: ProjectDetail['repos'];
    if (exists) {
      try {
        git = await gitFor(pick.path);
        const c = await commitsFor(pick.path, days);
        commits = c.commits;
        commitsBy = c.by;
      } catch (error) {
        gitError = error instanceof GitError ? error.code : 'failed';
        if (gitError !== 'not-repo') log.warn('git', `${gitError}: ${(error as Error).message}`);
      }
      // A container folder: count the repositories directly inside it.
      if (gitError === 'not-repo') {
        const kids = await childRepos(pick.path);
        if (kids.length) {
          const found = await Promise.all(
            kids.map(async (name) => {
              const dir = join(pick.path, name);
              try {
                const [status, c] = await Promise.all([gitFor(dir), commitsFor(dir, days)]);
                return { repo: { name, branch: status.branch, ...(status.detached ? { detached: true } : {}), changes: status.staged + status.unstaged + status.untracked + status.conflicts }, commits: c.commits.map((x) => ({ ...x, repo: name })), by: c.by };
              } catch (error) {
                return { repo: { name, changes: 0, error: error instanceof GitError ? error.code : ('failed' as const) }, commits: [], by: undefined };
              }
            }),
          );
          repos = found.map((f) => f.repo);
          commits = found.flatMap((f) => f.commits).sort((a, b) => b.time.localeCompare(a.time));
          const by = new Set(found.map((f) => f.by).filter((x) => x !== undefined));
          commitsBy = by.size === 1 ? [...by][0] : by.size > 1 ? 'mixed' : undefined;
        }
      }
    }
    const report = projectReport({ path: pick.path, list, records, commits, pricing: activePricing(settings.get()), days, now: new Date() });
    const body: ProjectDetail = {
      project: { ...pick, exists, ...(nameOnly ? { nameOnly: true } : {}) },
      git,
      ...(gitError ? { gitError } : {}),
      ...(commitsBy ? { commitsBy } : {}),
      ...(repos ? { repos } : {}),
      ...report,
      fetchedAt: new Date().toISOString(),
    };
    return json(body);
  });

  // ── Quota intelligence ────────────────────────────────────────────────
  const quotaRecords = memo(60_000, () => usageFor(8));

  routes.set('GET /api/quota', async ({ url }) => {
    const days = intParam(url, 'days', 7, 1, 35);
    const snapshot = await host();
    if (!snapshot.connection.connected) throw new HttpError(503, snapshot.connection.error ?? 'host not connected', 'host_unreachable');
    if (!snapshot.quota) throw new HttpError(502, 'the host did not return quota', 'host_no_quota');
    const now = Date.now();
    const account = accountHash(snapshot.account?.email);
    const all = (deps.quotaHistory?.list() ?? []).filter((s) => s.account === account);
    // Token efficiency is optional: the quota report stands without the local records.
    const usage = await quotaRecords().catch(() => null);
    const lowAt = settings.get().quotaAlerts.lowAt;
    const buckets = analyzeBuckets({
      groups: snapshot.quota,
      snapshots: all,
      account,
      records: usage?.records ?? [],
      sessions: new Map((usage?.list ?? []).map((s) => [s.id, s])),
      now,
      lowAt,
    });
    const from = now - days * 86_400_000;
    const inRange = all.filter((s) => Date.parse(s.at) >= from);
    const history = buckets.map((b) => ({
      key: b.key,
      points: [...inRange.flatMap((s): [number, number][] => {
        const x = s.samples.find((v) => v.key === b.key);
        return x ? [[Date.parse(s.at), x.remaining]] : [];
      }), [now, b.remaining] as [number, number]],
    }));
    const data: QuotaReport = {
      buckets,
      history,
      recoveries: recoveries(all, account).filter((r) => Date.parse(r.at) >= from),
      plan: planQuota(buckets, lowAt, now),
      snapshots: inRange.slice(-50).reverse(),
      tracking: { since: all[0]?.at, count: all.length, intervalMin: deps.quotaIntervalMin ?? 5 },
      sources: { remaining: 'official', history: 'parsed', forecast: 'estimated' },
      generatedAt: new Date(now).toISOString(),
    };
    return json(data);
  });

  // ── Attention: what matters right now ─────────────────────────────────
  const attentionInsights = memo(60_000, async () => {
    const { list, records, scanned, failed } = await usageFor(LOOKBACK_DAYS);
    return aggregateUsage(records, new Map(list.map((s) => [s.id, s])), { days: 7, now: new Date(), pricing: [], sessionsScanned: scanned, sessionsFailed: failed }).insights;
  });

  routes.set('GET /api/attention', async () => {
    const skipped: string[] = [];
    const snapshot = await host();
    const connected = snapshot.connection.connected;
    let list: SessionSummary[] = [];
    if (connected) {
      try {
        list = await sessions();
      } catch {
        skipped.push('sessions');
      }
    }
    const running = list.filter((s) => s.running).slice(0, 4);
    const [states, contexts, insights, ws] = await Promise.all([
      pool(running, 2, (s) => tracker.steps(s)),
      pool(running, 2, async (s): Promise<ContextReport | null> => {
        const { metadata, stepTimes } = await telemetry.metadata(s.id, 2000);
        return buildContextReport(s, metadata, stepTimes);
      }),
      connected ? attentionInsights().catch(() => (skipped.push('usage'), [])) : Promise.resolve([]),
      connected ? workspace().catch(() => (skipped.push('workspace'), undefined)) : Promise.resolve(undefined),
    ]);
    if (states.some((x) => x instanceof Error)) skipped.push('agents');
    if (contexts.some((x) => x instanceof Error)) skipped.push('context');
    const data: AttentionResponse = {
      items: buildAttention({
        connected,
        quota: snapshot.quota,
        quotaLowAt: settings.get().quotaAlerts.lowAt,
        quotaForecasts: snapshot.quota
          ? analyzeBuckets({ groups: snapshot.quota, snapshots: deps.quotaHistory?.list() ?? [], account: accountHash(snapshot.account?.email), records: [], sessions: new Map(), now: Date.now(), lowAt: settings.get().quotaAlerts.lowAt })
          : undefined,
        agents: running.map((s, i) => {
          const steps = states[i];
          return { session: s, state: agentState(s, steps instanceof Error ? undefined : steps) };
        }),
        contexts: contexts.filter((c): c is ContextReport => Boolean(c) && !(c instanceof Error)),
        insights,
        workspace: ws?.current,
      }),
      skipped,
      generatedAt: new Date().toISOString(),
    };
    return json(data);
  });

  // ── Agent Command Center ──────────────────────────────────────────────
  const mcp = memo(10_000, () => adapter.mcpServers());
  const hostBackground = memo(4000, async (): Promise<BackgroundTaskInfo[]> =>
    (await adapter.backgroundTasks()).map((raw) => {
      const s = compactStep(raw, 0);
      const id = s.taskId ?? '';
      return { id, sessionId: id.split('/')[0] ?? '', title: s.taskTitle, command: s.target, startedAt: s.movedToBackgroundAt ?? s.startedAt, state: s.state };
    }),
  );

  /** Runs `fn` over items, at most `limit` at a time, so the host is never flooded. */
  async function pool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<Array<R | Error>> {
    const out: Array<R | Error> = new Array(items.length);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return out;
  }

  routes.set('GET /api/agents', async ({ url }) => {
    const hours = intParam(url, 'hours', 24, 1, 168);
    const now = Date.now();
    const from = now - hours * 3_600_000;
    const list = await loadSessions();
    const tracked = list.filter((s) => s.running || Date.parse(s.modifiedAt ?? '') >= from || Date.parse(s.lastUserInputAt ?? '') >= from);
    const [stepLists, usage, mcpState, bg] = await Promise.all([
      pool(tracked, 2, (s) => tracker.steps(s)),
      telemetry.records(tracked).catch(() => ({ records: [], scanned: 0, failed: tracked.length })),
      settled(mcp(), 'mcp'),
      settled(hostBackground(), 'background tasks'),
    ]);
    const tokens = tokensBySession(usage.records);
    let failed = 0;
    const agents = tracked.flatMap((s, i) => {
      const steps = stepLists[i];
      if (steps instanceof Error) {
        failed++;
        log.warn('agents', `steps for ${s.id.slice(0, 8)}: ${steps.message}`);
        return [];
      }
      return [summarize(s, steps!, { from, to: now, now, tokens: tokens.get(s.id) })];
    });
    // Running first, then most recent activity.
    agents.sort((a, b) => Number(b.state !== 'idle') - Number(a.state !== 'idle') || (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? ''));
    const inWindow = (iso?: string) => {
      const t = Date.parse(iso ?? '');
      return Number.isFinite(t) && t >= from;
    };
    let toolCalls = 0;
    let errors = 0;
    for (const steps of stepLists) {
      if (!steps || steps instanceof Error) continue;
      for (const st of steps) {
        if (!inWindow(st.startedAt ?? st.createdAt)) continue;
        if (st.tool) toolCalls++;
        if (st.state === 'error' || (st.exitCode !== undefined && st.exitCode !== 0)) errors++;
      }
    }
    // Background tasks: the host's live list plus those seen in tracked conversations.
    const background = new Map<string, BackgroundTaskInfo>();
    for (const [i, s] of tracked.entries()) {
      const steps = stepLists[i];
      if (steps && !(steps instanceof Error)) for (const b of backgroundFrom(steps, s.id)) if (b.state === 'running' || b.state === 'pending' || b.state === 'waiting') background.set(b.id, b);
    }
    for (const b of bg ?? []) if (b.id) background.set(b.id, b);

    const data: AgentsResponse = {
      agents,
      window: { from: new Date(from).toISOString(), to: new Date(now).toISOString(), hours },
      totals: {
        running: agents.filter((a) => a.state !== 'idle').length,
        active: agents.filter((a) => a.spans.length > 0).length,
        toolCalls,
        errors,
        activeMs: agents.reduce((sum, a) => sum + a.spans.reduce((t, [x, y]) => t + (Date.parse(y) - Date.parse(x)), 0), 0),
      },
      mcp: mcpState,
      background: [...background.values()],
      failed,
      source: 'official',
      fetchedAt: new Date(now).toISOString(),
    };
    return json(data);
  });

  routes.set('GET /api/agents/session', async ({ url }) => {
    const id = url.searchParams.get('id') ?? '';
    if (!isSessionId(id)) throw new HttpError(400, 'id must be a conversation id', 'bad_param');
    const list = await loadSessions();
    const session = list.find((s) => s.id === id);
    if (!session) throw new HttpError(404, 'conversation not found', 'no_session');
    try {
      const usage = await telemetry.records([session]).catch(() => ({ records: [] }));
      return json(await tracker.detail(session, list, tokensBySession(usage.records).get(id)));
    } catch (error) {
      throw hostError(error);
    }
  });

  routes.set('POST /api/agents/stop', async ({ body }) => {
    const input = (await body()) as { sessionId?: unknown; tree?: unknown; confirm?: unknown } | undefined;
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId : '';
    if (!isSessionId(sessionId)) throw new HttpError(400, 'sessionId must be a conversation id', 'bad_param');
    // The UI only sends this after the user confirmed in a dialog.
    if (input?.confirm !== true) throw new HttpError(400, 'stopping an agent needs confirm: true', 'confirm_required');
    const tree = input?.tree === true;
    const session = (await loadSessions()).find((s) => s.id === sessionId);
    if (!session) throw new HttpError(404, 'conversation not found', 'no_session');
    if (!session.running) throw new HttpError(409, 'this agent is not running', 'not_running');
    try {
      if (tree) await adapter.stopTree(sessionId);
      else await adapter.cancel(sessionId);
    } catch (error) {
      await actions.record({ action: tree ? 'stop-tree' : 'stop', sessionId, title: session.title, ok: false, detail: (error as Error).message.slice(0, 200) });
      log.warn('agents', `stop ${sessionId.slice(0, 8)} failed: ${(error as Error).message}`);
      throw hostError(error);
    }
    const action = await actions.record({ action: tree ? 'stop-tree' : 'stop', sessionId, title: session.title, ok: true });
    log.info('agents', `stopped ${sessionId.slice(0, 8)}${tree ? ' (tree)' : ''}`);
    return json(action);
  });

  // Where the `zerog` command line and MCP server are, for the settings page to show and copy.
  routes.set('GET /api/cli', async () => {
    const r = deps.cli?.() ?? null;
    const body: CliInfo = r ? { installed: true, dir: r.dir, cli: r.cli, mcp: r.mcp, mcpConfig: JSON.stringify(r.mcpConfig, null, 2) } : { installed: false };
    return json(body);
  });

  routes.set('GET /api/agents/actions', async () => {
    const data: AgentActionsResponse = { actions: await actions.list(50) };
    return json(data);
  });

  if (deps.native) registerNativeRoutes(routes, { ...deps.native, sessions: loadSessions, log });
  if (deps.accounts) {
    const native = deps.native;
    const vault = native && deps.vault?.supported ? deps.vault : undefined;
    const switcher = vault && native
      ? new AccountSwitcher({
          vault,
          stateDir: native.stateDir,
          host,
          sessions: loadSessions,
          exe: () => findAntigravityExe(native.env),
          enhanced: async () => (await native.bridge.status()).endpoint.state === 'ok',
          log,
          proxyFor: (id) => deps.accounts?.list().find((a) => a.id === id)?.proxy,
          ...(deps.serverFile ? { serverFile: deps.serverFile } : {}),
          ...(deps.hostWatch ? { gate: () => deps.hostWatch!.gate(), allowHost: () => deps.hostWatch!.allowSwitch() } : {}),
        })
      : undefined;
    // A switch survives the restart it causes: pick it up again.
    switcher?.watch();
    const book = deps.accounts;
    const auto =
      vault && native && switcher
        ? new AutoSwitch({
            accounts: book,
            settings: () => settings.get(),
            saved: async () => (await vault.list()).saved,
            running: async () => (await loadSessions()).filter((s) => s.running).length,
            start: (to) => switcher.start({ mode: 'switch', to }),
            notify: (notice) => native.bridge.notify([notice]),
            log,
          })
        : undefined;
    if (deps.hooks && auto) deps.hooks.autoSwitch = auto;
    const payloadFor =
      vault
        ? async (id: string): Promise<string | null> => {
            const dir = await mkdtemp(join(tmpdir(), 'zerog-ssh-'));
            try {
              const file = join(dir, 'token');
              return (await vault.exportTo(id, file)) ? (await readFileAsync(file, 'utf8')).trim() : null;
            } finally {
              await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
            }
          }
        : undefined;
    if (deps.ssh) {
      registerSshRoutes(routes, {
        sync: deps.ssh,
        ...(payloadFor ? { payloadFor, currentAccountId: () => book.activeId } : {}),
        ...(deps.sshRemote ? { remote: deps.sshRemote } : {}),
        settings,
        version: deps.version,
      });
    }
    registerWslRoutes(routes, {
      payloadFor: payloadFor ?? (async () => null),
      currentAccountId: () => book.activeId,
    });
    const accountRoutes = registerAccountRoutes(routes, {
      adapter,
      accounts: book,
      host,
      sessions: loadSessions,
      settings: () => settings.get(),
      ...(vault ? { vault } : {}),
      ...(switcher ? { switcher } : {}),
      ...(vault && deps.agy ? { agy: deps.agy } : {}),
      ...(auto ? { auto } : {}),
      ...(switcher && deps.hostWatch ? { gate: () => deps.hostWatch!.gate() } : {}),
    });
    if (deps.hooks) deps.hooks.accountsBody = accountRoutes.body;
  }
  if (deps.prompts) {
    const native = deps.native;
    registerPromptRoutes(routes, {
      store: deps.prompts,
      sessions: loadSessions,
      settings: () => settings.get(),
      index: deps.explorer?.index,
      ...(native ? { insert: (text: string) => native.bridge.insertText(text) } : {}),
      branchOf: async (path) => (isAbsolutePath(path) && (await isDirectory(path)) ? (await gitFor(path)).branch : undefined),
    });
  }
  if (deps.instances) registerInstanceRoutes(routes, { manager: deps.instances });
  if (deps.proxy) registerProxyRoutes(routes, deps.proxy);
  if (deps.agentRules) registerAgentRuleRoutes(routes, { rules: deps.agentRules, settings: () => settings.get() });
  if (deps.explorer) registerExplorerRoutes(routes, { ...deps.explorer, version: deps.version, paths: deps.paths, adapter, telemetry, settings, actions, log, sessions: loadSessions });
  // The components ZeroG adds to Antigravity's window use the same data and checks as these routes.
  deps.native?.bridge.setServices(
    createNativeServices({
      paths: deps.paths,
      adapter,
      telemetry,
      settings,
      tracker,
      log,
      routes,
      host,
      sessions: loadSessions,
      workspacePath: (list, raw) => {
        if (isAbsolutePath(raw)) return raw;
        const match = list.map((s) => s.workspaces[0]).find((p) => p && isAbsolutePath(p) && baseName(p).toLowerCase() === raw.toLowerCase());
        return match ?? raw;
      },
      meta: deps.explorer?.meta,
      index: deps.explorer?.index,
      quotaHistory: deps.quotaHistory,
      updates: deps.updates,
    }),
  );
  if (deps.native && deps.systemNotify) {
    const bridge = deps.native.bridge;
    new SystemNotifier({
      settings: () => settings.get(),
      host,
      sessions: loadSessions,
      context: async (s) => {
        const meta = await telemetry.metadata(s.id, 5000);
        const report = buildContextReport(s, meta.metadata, meta.stepTimes);
        return report ? { utilization: report.utilization } : null;
      },
      deliver: (notices) => bridge.notify(notices),
      log,
    }).start();
  }

  routes.set('GET /api/settings', async () => json(redactSettings(settings.get())));

  // Installed fonts for the font picker: read from the font files on this computer, never sent anywhere.
  const fonts = deps.fonts ?? new FontCatalog();
  routes.set('GET /api/fonts', async ({ url }) => {
    const { result, fresh } = await fonts.list(url.searchParams.get('refresh') === '1');
    if (fresh) log.info('fonts', `read ${result.files} font files in ${result.ms} ms: ${result.fonts.length} families, ${result.skipped} skipped`);
    return json(result);
  });

  routes.set('POST /api/fx/refresh', async () => {
    try {
      return json(await refreshFx(settings));
    } catch (error) {
      deps.log.warn('fx', `rate refresh failed: ${(error as Error).message}`);
      throw new HttpError(502, `Could not fetch exchange rates: ${(error as Error).message}`.slice(0, 300), 'fx_unavailable');
    }
  });

  if (deps.share) {
    const share = deps.share;
    routes.set('GET /api/share', async () => json(await share.status()));
    /** Picks (or, with "", stops using) the shared folder; a folder ZeroG cannot write in is refused. */
    routes.set('POST /api/share/folder', async ({ body }) => {
      const input = (await body()) as { dir?: unknown } | undefined;
      if (typeof input?.dir !== 'string' || input.dir.length > 1000) throw new HttpError(400, 'dir must be a folder path', 'bad_param');
      const dir = input.dir.trim();
      if (dir) {
        try {
          await checkShareFolder(dir);
        } catch (error) {
          if (error instanceof ShareError) throw new HttpError(400, error.message, `share_${error.code}`);
          throw error;
        }
      }
      await settings.update({ shareDir: dir });
      if (dir) await share.writeNow().catch(() => {});
      return json(await share.status());
    });
    routes.set('POST /api/share/write', async () => {
      await share.writeNow().catch(() => {});
      return json(await share.status());
    });
    /** Stops sharing and removes only this computer's own file; the other computers' files are theirs. */
    routes.set('POST /api/share/remove', async () => {
      const removed = await share.removeOwn();
      await settings.update({ shareDir: '' });
      return json({ removed, status: await share.status() });
    });
    /** Cross-device settings sync via the shared folder (never includes local paths or proxy credentials). */
    routes.set('POST /api/share/settings/push', async () => {
      try {
        return json({ ok: true, ...(await share.pushSettings(deps.version)) });
      } catch (error) {
        if (error instanceof ShareError) throw new HttpError(400, error.message, `share_${error.code}`);
        throw error;
      }
    });
    /** Without apply: what the shared file would change, and its digest. With apply and that digest: takes it. */
    routes.set('POST /api/share/settings/pull', async ({ body }) => {
      const input = (await body()) as { apply?: unknown; expect?: unknown } | undefined;
      try {
        return json(await settingsPullReply(settings, await share.readSharedSettings(), input));
      } catch (error) {
        if (error instanceof ShareError) throw new HttpError(400, error.message, `share_${error.code}`);
        if (error instanceof SettingsFileError) throw new HttpError(400, error.message, 'not_settings');
        throw error;
      }
    });
  }

  // Settings files: everything but this computer's own settings; a copy is kept before anything is replaced.
  routes.set('GET /api/settings/export', async () => {
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return { kind: 'file', contentType: 'application/json; charset=utf-8', filename: `zerog-settings-${day}.json`, data: JSON.stringify(exportSettings(settings.get(), deps.version), null, 2) };
  });
  /** Without apply: what the file would change. With apply: takes it, after a copy of the current settings. */
  routes.set('POST /api/settings/import', async ({ body }) => {
    const input = (await body()) as { file?: unknown; apply?: unknown } | undefined;
    try {
      if (input?.apply !== true) {
        const { patch: _patch, ...preview } = planImport(input?.file, settings.get());
        return json(preview);
      }
      const result = await settings.import(input.file);
      log.info('settings', `imported a settings file: ${result.changed.length} changed, ${result.skipped.length} skipped`);
      return json(redactChangeResult(result));
    } catch (error) {
      if (error instanceof SettingsFileError) throw new HttpError(400, error.message, 'not_settings');
      throw error;
    }
  });
  /** Without apply: which settings a reset would change. */
  routes.set('POST /api/settings/reset', async ({ body }) => {
    const input = (await body()) as { apply?: unknown } | undefined;
    if (input?.apply !== true) return json({ changed: settings.resetPlan(), skipped: [] });
    const result = await settings.reset();
    log.info('settings', `reset to defaults: ${result.changed.length} changed`);
    return json(redactChangeResult(result));
  });
  routes.set('GET /api/settings/backups', async () => json({ backups: await settings.backups() }));
  routes.set('POST /api/settings/restore', async ({ body }) => {
    const input = (await body()) as { id?: unknown } | undefined;
    if (typeof input?.id !== 'string') throw new HttpError(400, 'id must be a backup id', 'bad_param');
    try {
      const result = await settings.restore(input.id);
      log.info('settings', `restored the copy from ${input.id}: ${result.changed.length} changed`);
      return json(redactChangeResult(result));
    } catch (error) {
      if (error instanceof SettingsFileError) throw new HttpError(404, error.message, 'no_backup');
      throw error;
    }
  });

  routes.set('POST /api/settings', async ({ body }) => {
    try {
      return json(redactSettings(await settings.update(restoreSecrets(await body(), settings.get()))));
    } catch (error) {
      if (error instanceof ZodError) {
        throw new HttpError(400, error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), 'invalid_settings');
      }
      throw error;
    }
  });

  const compat = deps.compat ?? new CompatLog(null);
  const meter = deps.meter ?? new ProcessMeter();

  const diagnostics = async (): Promise<DiagnosticsResponse> => {
    const checks: DiagnosticCheck[] = [];
    const time = async (id: string, fn: () => Promise<unknown>) => {
      const started = Date.now();
      try {
        const value = await fn();
        checks.push({ id, ok: true, ms: Date.now() - started, ...(Array.isArray(value) ? { count: value.length } : {}) });
      } catch (error) {
        checks.push({ id, ok: false, ms: Date.now() - started, detail: (error as Error).message.slice(0, 200) });
      }
    };
    await time('connection', async () => {
      const c = await adapter.connection();
      if (!c.connected) throw new Error(c.error ?? 'not connected');
      return c;
    });
    for (const [id, probe] of Object.entries(adapter.probes())) await time(id, probe);
    const native = deps.native ? await deps.native.bridge.status().catch(() => null) : null;
    // The window says which version it is; without one, the language server's page does.
    const windowVersion = hostVersionOf(native?.endpoint.browser);
    const hostVersion = windowVersion ?? (deps.hostWatch ? await deps.hostWatch.version() : null);
    // Windows report what they have seen so far, including anything from before the message channel was up.
    if (windowVersion) for (const w of native?.windows ?? []) if (w.enhance?.anchors?.length) compat.seen(windowVersion, w.enhance.anchors);
    const windows: WindowPerf[] = (native?.windows ?? [])
      .filter((w) => w.enhance)
      .map((w) => {
        const e = w.enhance!;
        return {
          path: w.path,
          renders: e.renders,
          avgMs: e.renders ? Math.round((e.busyMs / e.renders) * 100) / 100 : 0,
          maxMs: Math.round(e.maxMs * 10) / 10,
          nodes: e.nodes ?? 0,
          errors: e.errors,
          tripped: e.tripped,
          uptimeSec: Math.max(0, Math.round((Date.now() - e.startedAt) / 1000)),
          fxFrames: e.fx?.frames ?? 0,
          fxAvgMs: e.fx?.frames ? Math.round((e.fx.ms / e.fx.frames) * 1000) / 1000 : 0,
        };
      });
    return {
      checks,
      logs: log.recent(120),
      generatedAt: new Date().toISOString(),
      compat: compat.report(hostVersion, rpcHealth.list(), windowVersion !== null),
      perf: { server: meter.report(), windows },
    };
  };

  routes.set('GET /api/diagnostics', async () => json(await diagnostics()));

  // Runs the host check on the running Antigravity version now (it changes nothing there).
  routes.set('POST /api/compat/check', async () => {
    if (!deps.hostWatch) throw new HttpError(501, 'the host check is not available here', 'unsupported');
    if (!(await deps.hostWatch.check())) throw new HttpError(503, 'Antigravity is not answering', 'host_unavailable');
    return json(await diagnostics());
  });

  // One file to attach to a bug report. No conversation text, prompts, account
  // names or credentials: logs are already redacted, and the user's home folder
  // is replaced with "~" so paths do not carry their Windows user name.
  routes.set('GET /api/diagnostics/export', async () => {
    const d = await diagnostics();
    const native = deps.native ? await deps.native.bridge.status().catch(() => null) : null;
    const s = settings.get();
    const conn = await adapter.connection();
    const bundle = {
      kind: 'zerog-diagnostics',
      v: 1,
      generatedAt: d.generatedAt,
      privacy: 'No conversation content, prompts, account names, e-mail addresses or credentials. Paths under the home folder are shown as ~.',
      zerog: { version: deps.version, mode: adapter.mode, startedAt: deps.startedAt, platform: process.platform, arch: process.arch, node: process.version },
      host: { connected: conn.connected, source: conn.source ?? null, lsVersion: conn.lsVersion ?? null, error: conn.error ?? null },
      native: native
        ? {
            safeMode: native.safeMode,
            active: native.active,
            endpoint: { state: native.endpoint.state, browser: native.endpoint.browser },
            enhance: native.enhance.enabled,
            translate: native.translate.enabled,
            windows: native.windows.map((w) => ({ path: w.path, attachedAt: w.attachedAt, error: w.error, enhance: w.enhance, translate: w.stats })),
            lastError: native.lastError,
          }
        : null,
      settings: {
        language: s.language,
        languageFollowsSystem: s.languageFollowsSystem,
        theme: s.theme,
        motion: s.motion,
        currency: s.currency,
        taskNotify: s.taskNotify,
        systemNotify: s.systemNotify,
        sessionIndex: s.sessionIndex,
        nativeTranslate: s.nativeTranslate,
        nativeUi: s.nativeUi,
      },
      checks: d.checks,
      compat: d.compat,
      perf: d.perf,
      logs: d.logs,
    };
    const day = d.generatedAt.slice(0, 10);
    return { kind: 'file', contentType: 'application/json; charset=utf-8', filename: `zerog-diagnostics-${day}.json`, data: scrubHome(JSON.stringify(bundle, null, 2)) };
  });

  registerAiRoutes(routes, {
    settings,
    ai: deps.ai ?? new AiHelperService(),
    subagents: deps.externalSubagents ?? new ExternalSubagentManager({ log }),
    modelDiscovery: new CliModelDiscovery({
      log,
      hostModels: async () => {
        if (typeof adapter.models !== 'function') return [];
        const list = await adapter.models().catch(() => []);
        return list.map((m) => ({ id: m.id, label: m.label, provider: m.provider }));
      },
    }),
    delegationMcpConfig: () => {
      const hub = deps.hubDir ?? (deps.serverFile ? dirname(dirname(dirname(deps.serverFile))) : null);
      if (!hub) return null;
      return {
        mcpServers: {
          'zerog-delegation': {
            command: process.execPath,
            args: [join(hub, 'mcp-delegation.mjs')],
            ...(process.env.ELECTRON_RUN_AS_NODE === '1' ? { env: { ELECTRON_RUN_AS_NODE: '1' } } : {}),
          },
        },
      };
    },
  });

  routes.set('GET /api/preview', async ({ url }) => {
    const path = (url.searchParams.get('path') ?? '').trim();
    if (!path) throw new HttpError(400, 'path is required', 'bad_param');
    try {
      return json(await previewLocalFile(path));
    } catch (error) {
      throw new HttpError(400, (error as Error).message, 'preview_failed');
    }
  });

  routes.set('GET /api/extensions/registry', async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const candidates = [
      join(deps.paths.dataDir, 'extensions-registry.json'),
      join(here, '..', '..', '..', '..', 'plugins', 'registry.json'),
      join(here, '..', '..', 'plugins', 'registry.json'),
      join(process.cwd(), 'plugins', 'registry.json'),
    ];
    for (const file of candidates) {
      try {
        return json(await loadExtensionRegistry(file));
      } catch {
        // try next
      }
    }
    return json({
      schemaVersion: 1,
      updatedAt: new Date().toISOString().slice(0, 10),
      specDoc: 'docs/EXTENSIONS.md',
      conventions: {
        rootAttribute: EXT_ROOT_ATTR,
        idAttribute: EXT_ID_ATTR,
        cssPrefixPattern: 'zgx-<extension-id>-*',
        themeVars: [...ZEROG_PUBLIC_THEME_VARS],
      },
      extensions: [],
    });
  });

  return routes;
}

/** Replaces the user's home folder (both slash styles, any case) with "~". */
export function scrubHome(text: string, home = homedir()): string {
  if (!home || home.length < 4) return text;
  const forward = home.replace(/\\/g, '/');
  // Raw, forward-slashed and JSON-escaped (doubled backslashes) spellings.
  const variants = new Set([home, forward, JSON.stringify(home).slice(1, -1)]);
  let out = text;
  // Only whole folder names: C:\Users\Ann must not eat the start of C:\Users\Anna.
  for (const v of [...variants].sort((a, b) => b.length - a.length)) out = out.replace(new RegExp(`${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\\\/"'\\s]|$)`, 'gi'), '~');
  return out;
}
