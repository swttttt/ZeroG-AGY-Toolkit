import type {
  AiChatMessage,
  AiChatResponse,
  AiProtocol,
  AiProviderConfig,
  AiProviderSummary,
  AiStatusResponse,
  BuiltinCliTarget,
  CustomCliAgentConfig,
  CustomCliAgentSummary,
  DelegationMcpConfigSnippet,
  DelegationTargetsResponse,
  ExternalCliDetectionMap,
  ExternalSubagentTarget,
} from '../shared/api.js';
import { z } from 'zod';
import { HttpError, type Handler } from './http.js';
import { body, json, updateSettings } from './route-util.js';
import { AiHelperService, callProvider, maskApiKey, testProvider } from './ai-client.js';
import { isValidCliModel, MAX_DELEGATION_DEPTH, type ExternalSubagentManager } from './external-agent.js';
import { CliModelDiscovery, fetchProviderModels } from './model-discovery.js';
import { keyFor } from './secrets.js';
import type { SettingsStore } from './store/settings.js';

const PROTOCOLS: readonly AiProtocol[] = ['openai', 'openai-responses', 'anthropic', 'gemini'];
const BUILTIN_CLIS: readonly BuiltinCliTarget[] = ['codex', 'claude', 'gemini', 'agy'];
const TARGETS: readonly ExternalSubagentTarget[] = ['codex', 'claude', 'gemini', 'agy', 'custom', 'provider'];
const MAX_CHAT_MESSAGES = 40;
const MAX_WAIT_MS = 25_000;
type AiFeature = 'translateThinking' | 'translateTitles' | 'tabComplete' | 'promptEnhance';

// Request bodies. A field left out or null is not given; whether one is required, and the limits
// on values, are checked by the handlers, each with its own answer.
const text = z.string().nullish();
const num = z.number().nullish();
/** A provider being edited: what the form sends (the saved one's other fields may come along). */
const ProviderDraft = z
  .object({ id: z.string().optional(), name: z.string().optional(), protocol: z.string().optional(), baseUrl: z.string().optional(), apiKey: z.string().optional(), model: z.string().optional(), enabled: z.boolean().optional() })
  .loose();
const ProviderPick = z.object({ providerId: text, provider: ProviderDraft.nullish() });
const ChatBody = z.object({ providerId: text, model: text, system: text, messages: z.array(z.unknown()).optional(), prompt: text, maxTokens: num, temperature: num, source: text, depth: num });
const TranslateBody = z.object({ text, targetLang: text, kind: text, providerId: text });
const CompleteBody = z.object({ draft: text, title: text, lang: text, providerId: text });
const EnhanceBody = z.object({ draft: text, lang: text, providerId: text });
const RunBody = z.object({
  target: text,
  prompt: text,
  source: text,
  depth: num,
  confirm: z.unknown().optional(),
  providerId: text,
  cliId: text,
  cwd: text,
  system: text,
  model: text,
  timeoutMs: num,
  waitMs: num,
});
const IdBody = z.object({ id: text });
const CliModelsBody = z.object({ target: text, refresh: z.boolean().nullish() });
const ProviderSaveBody = ProviderDraft.extend({ setDefault: z.boolean().nullish() });
const CliSaveBody = z.object({ id: text, name: text, command: text, args: z.array(z.unknown()).nullish(), enabled: z.boolean().optional() });
const FeaturesBody = z.object({
  defaultProviderId: z.string().optional(),
  translateThinking: z.boolean().optional(),
  translateTitles: z.boolean().optional(),
  tabComplete: z.boolean().optional(),
  promptEnhance: z.boolean().optional(),
  allowMcpDelegation: z.boolean().optional(),
  allowExternalToAgy: z.boolean().optional(),
});

/** The in-window helpers run only while their switch in Settings → AI is on, whoever calls. */
function requireFeature(settings: SettingsStore, feature: AiFeature): void {
  if (!settings.get().ai[feature]) throw new HttpError(409, `${feature} is turned off in Settings → AI`, 'feature_off');
}

export interface AiRouteDeps {
  settings: SettingsStore;
  ai: AiHelperService;
  subagents: ExternalSubagentManager;
  modelDiscovery?: CliModelDiscovery;
  delegationMcpConfig?: () => DelegationMcpConfigSnippet | null;
  fetchFn?: typeof fetch;
}

/** Resolves a provider by id or defaultProviderId (falling back to the first enabled provider). */
export function pickAiProvider(settings: SettingsStore, providerId?: string): AiProviderConfig | null {
  const ai = settings.get().ai;
  const list = ai.providers.filter((p) => p.enabled);
  if (!list.length) return null;
  if (providerId) {
    const exact = list.find((p) => p.id === providerId);
    if (exact) return exact;
  }
  if (ai.defaultProviderId) {
    const def = list.find((p) => p.id === ai.defaultProviderId);
    if (def) return def;
  }
  return list[0]!;
}

function summarizeProvider(p: AiProviderConfig): AiProviderSummary {
  return {
    id: p.id,
    name: p.name,
    protocol: p.protocol,
    baseUrl: p.baseUrl,
    model: p.model,
    enabled: p.enabled,
    hasKey: p.apiKey.trim().length > 0,
    maskedKey: maskApiKey(p.apiKey),
  };
}

function detectAllClis(subagents: ExternalSubagentManager): ExternalCliDetectionMap {
  if (typeof subagents.detectAll === 'function') return subagents.detectAll();
  const base = subagents.detect();
  return {
    codex: base.codex ?? { available: false },
    claude: base.claude ?? { available: false },
    gemini: { available: false },
    agy: { available: false },
  };
}

function resolveCustomClis(subagents: ExternalSubagentManager, clis: readonly CustomCliAgentConfig[] | undefined): CustomCliAgentSummary[] {
  return (clis ?? []).map((c) => (typeof subagents.resolveCustomCli === 'function' ? subagents.resolveCustomCli(c) : { ...c, available: false }));
}

function parseTarget(raw: unknown): ExternalSubagentTarget | null {
  return typeof raw === 'string' && (TARGETS as readonly string[]).includes(raw) ? (raw as ExternalSubagentTarget) : null;
}

function parseMessages(raw: unknown): AiChatMessage[] | null {
  if (!Array.isArray(raw)) return null;
  const out: AiChatMessage[] = [];
  for (const item of raw.slice(-MAX_CHAT_MESSAGES)) {
    if (!item || typeof item !== 'object') return null;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') return null;
    if (content.trim()) out.push({ role, content });
  }
  return out;
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = Number(n);
  return Number.isFinite(num) ? Math.max(min, Math.min(max, num)) : fallback;
}

function checkMcpDelegation(settings: SettingsStore, target: ExternalSubagentTarget, depth: number): void {
  const ai = settings.get().ai;
  if (target === 'agy') {
    if (!ai.allowExternalToAgy) {
      throw new HttpError(403, 'External delegation to local agy CLI is turned off in Settings → AI', 'delegation_off');
    }
  } else if (!ai.allowMcpDelegation) {
    throw new HttpError(403, 'MCP delegation is turned off in Settings → AI', 'delegation_off');
  }
  if (depth >= MAX_DELEGATION_DEPTH) {
    throw new HttpError(409, `Delegation recursion limit reached (max depth ${MAX_DELEGATION_DEPTH})`, 'recursion_limit');
  }
}

/** The AI helpers Antigravity's window uses: translating thinking and titles, finishing a draft, improving a prompt. */
export interface AiHelpers {
  /** `input`: { text, targetLang?, kind?: 'thinking' | 'title', providerId? }. */
  translate(input: unknown): Promise<{ translated: string; cached: boolean }>;
  /** `input`: { draft, title?, lang?, providerId? }. */
  complete(input: unknown): Promise<{ completion: string }>;
  /** `input`: { draft, lang?, providerId? }. */
  enhancePrompt(input: unknown): Promise<{ enhanced: string }>;
}

/**
 * The window's AI helpers, for the routes and the window alike. Their input is checked as a
 * request body is (bad_param), and each runs only while its switch in Settings → AI is on, with
 * the provider asked for or the default one; the answers and error codes are the routes' own.
 */
export function createAiHelpers(settings: SettingsStore, ai: AiHelperService): AiHelpers {
  const provider = (providerId: unknown): AiProviderConfig => {
    const picked = pickAiProvider(settings, typeof providerId === 'string' ? providerId : undefined);
    if (!picked) throw new HttpError(409, 'No enabled AI provider configured', 'no_provider');
    return picked;
  };
  const langOf = (raw: unknown): string => (typeof raw === 'string' && raw.trim() ? raw.trim() : settings.get().language);
  return {
    async translate(raw) {
      const input = body(TranslateBody, raw);
      if (typeof input.text !== 'string' || !input.text.trim()) throw new HttpError(400, 'text is required', 'bad_param');
      const kind = input.kind === 'title' ? 'title' : 'thinking';
      requireFeature(settings, kind === 'title' ? 'translateTitles' : 'translateThinking');
      const target = provider(input.providerId);
      return ai.translate(target, { text: input.text, targetLang: langOf(input.targetLang), kind });
    },
    async complete(raw) {
      const input = body(CompleteBody, raw);
      if (typeof input.draft !== 'string') throw new HttpError(400, 'draft is required', 'bad_param');
      requireFeature(settings, 'tabComplete');
      const target = provider(input.providerId);
      return ai.complete(target, { draft: input.draft, ...(typeof input.title === 'string' ? { title: input.title } : {}), lang: langOf(input.lang) });
    },
    async enhancePrompt(raw) {
      const input = body(EnhanceBody, raw);
      if (typeof input.draft !== 'string' || !input.draft.trim()) throw new HttpError(400, 'draft is required', 'bad_param');
      requireFeature(settings, 'promptEnhance');
      const target = provider(input.providerId);
      return ai.enhancePrompt(target, { draft: input.draft, lang: langOf(input.lang) });
    },
  };
}

export function registerAiRoutes(routes: Map<string, Handler>, deps: AiRouteDeps): void {
  const { settings, ai, subagents } = deps;
  const discovery = deps.modelDiscovery ?? new CliModelDiscovery();
  const helpers = createAiHelpers(settings, ai);

  routes.set('GET /api/ai/status', async () => {
    if (typeof subagents.ensurePreferredCodex === 'function') await subagents.ensurePreferredCodex().catch(() => {});
    const cfg = settings.get().ai;
    const allClis = detectAllClis(subagents);
    const mcpSnippet = deps.delegationMcpConfig?.() ?? null;
    const status: AiStatusResponse = {
      defaultProviderId: cfg.defaultProviderId,
      translateThinking: cfg.translateThinking,
      translateTitles: cfg.translateTitles,
      tabComplete: cfg.tabComplete,
      promptEnhance: cfg.promptEnhance,
      allowMcpDelegation: Boolean(cfg.allowMcpDelegation),
      allowExternalToAgy: Boolean(cfg.allowExternalToAgy),
      providers: cfg.providers.map(summarizeProvider),
      customClis: resolveCustomClis(subagents, cfg.customClis),
      clis: { codex: allClis.codex, claude: allClis.claude, gemini: allClis.gemini, agy: allClis.agy },
      allClis,
      recentRuns: subagents.list().slice(0, 20),
      ...(mcpSnippet ? { delegationMcpConfig: mcpSnippet } : {}),
    };
    return json(status);
  });

  routes.set('POST /api/ai/test', async (ctx) => {
    const input = body(ProviderPick, await ctx.body());
    let target: AiProviderConfig | null = null;
    if (typeof input.providerId === 'string' && input.providerId) {
      target = settings.get().ai.providers.find((p) => p.id === input.providerId) ?? null;
    } else if (input.provider && typeof input.provider.model === 'string' && typeof input.provider.protocol === 'string') {
      const protocol = input.provider.protocol as AiProtocol;
      if (!PROTOCOLS.includes(protocol)) throw new HttpError(400, 'invalid protocol', 'bad_param');
      const baseUrl = typeof input.provider.baseUrl === 'string' ? input.provider.baseUrl.trim() : '';
      if (baseUrl && !/^https?:\/\//i.test(baseUrl)) throw new HttpError(400, 'baseUrl must start with http:// or https://', 'bad_param');
      const existing = typeof input.provider.id === 'string' ? settings.get().ai.providers.find((p) => p.id === input.provider!.id) : undefined;
      target = {
        id: String(input.provider.id ?? 'test'),
        name: String(input.provider.name ?? 'Test'),
        protocol,
        baseUrl,
        // A blank or masked key means the saved one, and only for the address it was saved for.
        apiKey: keyFor(input.provider.apiKey, existing, { protocol, baseUrl }),
        model: input.provider.model,
        enabled: true,
      };
    } else {
      target = pickAiProvider(settings);
    }
    if (!target) throw new HttpError(400, 'No AI provider configured', 'no_provider');
    return json(await testProvider(target, deps.fetchFn));
  });

  const cliTarget = (raw: string | null | undefined): BuiltinCliTarget | null => {
    const target = (raw ?? '').trim();
    if (!target) return null;
    if (!(BUILTIN_CLIS as readonly string[]).includes(target)) throw new HttpError(400, `target must be one of ${BUILTIN_CLIS.join(', ')}`, 'bad_param');
    return target as BuiltinCliTarget;
  };

  /**
   * The models of the built-in local CLIs (codex, claude, gemini, agy) as last looked up, or as their
   * own files list them: a GET starts no program (POST below looks them up).
   */
  routes.set('GET /api/ai/cli-models', async ({ url }) => {
    const target = cliTarget(url.searchParams.get('target'));
    return json(target ? await discovery.peek(target) : await discovery.peekAll());
  });

  /** Looks the models up, which for Codex starts `codex app-server`; `refresh` skips the 5-minute cache. */
  routes.set('POST /api/ai/cli-models', async (ctx) => {
    const input = body(CliModelsBody, await ctx.body());
    const target = cliTarget(input.target);
    const refresh = input.refresh === true;
    return json(target ? await discovery.discover(target, refresh) : await discovery.discoverAll(refresh));
  });

  /** Fetches the live model catalog from a saved or draft custom HTTP LLM provider. */
  routes.set('POST /api/ai/providers/models', async (ctx) => {
    const input = body(ProviderPick, await ctx.body());
    let target: Pick<AiProviderConfig, 'protocol' | 'baseUrl' | 'apiKey'> | null = null;
    const pid = typeof input.providerId === 'string' ? input.providerId.trim() : '';
    if (pid) {
      const found = settings.get().ai.providers.find((p) => p.id === pid);
      if (found) target = { protocol: found.protocol, baseUrl: found.baseUrl, apiKey: found.apiKey };
    } else if (input.provider && typeof input.provider.protocol === 'string') {
      const protocol = input.provider.protocol as AiProtocol;
      if (!PROTOCOLS.includes(protocol)) throw new HttpError(400, 'invalid protocol', 'bad_param');
      const baseUrl = typeof input.provider.baseUrl === 'string' ? input.provider.baseUrl.trim() : '';
      if (baseUrl && !/^https?:\/\//i.test(baseUrl)) throw new HttpError(400, 'baseUrl must start with http:// or https://', 'bad_param');
      const existing = typeof input.provider.id === 'string' ? settings.get().ai.providers.find((p) => p.id === input.provider!.id) : undefined;
      target = {
        protocol,
        baseUrl,
        apiKey: keyFor(input.provider.apiKey, existing, { protocol, baseUrl }),
      };
    } else {
      const def = pickAiProvider(settings);
      if (def) target = { protocol: def.protocol, baseUrl: def.baseUrl, apiKey: def.apiKey };
    }
    if (!target) throw new HttpError(400, 'No AI provider configured', 'no_provider');
    return json(await fetchProviderModels(target, { fetchFn: deps.fetchFn }));
  });

  /** Multi-turn chat / one-shot ask against any configured custom LLM provider (Workbench + MCP `zerog_ask_model`). */
  routes.set('POST /api/ai/chat', async (ctx) => {
    const input = body(ChatBody, await ctx.body());
    const source = input.source === 'mcp' ? 'mcp' : 'ui';
    if (source === 'mcp') {
      const depth = clamp(input.depth, 0, 10, 0);
      checkMcpDelegation(settings, 'provider', depth);
    }
    const providerId = typeof input.providerId === 'string' && input.providerId.trim() ? input.providerId.trim() : undefined;
    const baseProvider = pickAiProvider(settings, providerId);
    if (!baseProvider) throw new HttpError(409, 'No enabled AI provider configured', 'no_provider');
    const overrideModel = typeof input.model === 'string' && input.model.trim() ? input.model.trim().slice(0, 160) : undefined;
    const provider: AiProviderConfig = overrideModel ? { ...baseProvider, model: overrideModel } : baseProvider;

    const messages = input.messages !== undefined ? parseMessages(input.messages) : null;
    if (input.messages !== undefined && (!messages || !messages.length)) {
      throw new HttpError(400, 'messages must be a non-empty array of { role, content }', 'bad_param');
    }
    const prompt = typeof input.prompt === 'string' && input.prompt.trim() ? input.prompt.trim() : undefined;
    if (!messages?.length && !prompt) throw new HttpError(400, 'prompt or messages are required', 'bad_param');

    const system = typeof input.system === 'string' && input.system.trim() ? input.system.trim().slice(0, 8000) : undefined;
    const maxTokens = Math.round(clamp(input.maxTokens, 16, 8192, 2048));
    const temperature = clamp(input.temperature, 0, 2, 0.3);
    const res = await callProvider(provider, {
      ...(system ? { system } : {}),
      ...(messages?.length ? { messages } : { prompt }),
      maxTokens,
      temperature,
      timeoutMs: 60_000,
      fetchFn: deps.fetchFn,
    });
    const reply: AiChatResponse = {
      text: res.text,
      model: res.model,
      providerId: provider.id,
      providerName: provider.name,
      latencyMs: res.latencyMs,
      ...(res.usage ? { usage: res.usage } : {}),
    };
    return json(reply);
  });

  routes.set('POST /api/ai/translate', async (ctx) => json(await helpers.translate(await ctx.body())));
  routes.set('POST /api/ai/complete', async (ctx) => json(await helpers.complete(await ctx.body())));
  routes.set('POST /api/ai/enhance-prompt', async (ctx) => json(await helpers.enhancePrompt(await ctx.body())));

  routes.set('GET /api/ai/subagents', async () => json({ clis: detectAllClis(subagents), runs: subagents.list() }));

  routes.set('GET /api/ai/subagents/targets', async () => {
    if (typeof subagents.ensurePreferredCodex === 'function') await subagents.ensurePreferredCodex().catch(() => {});
    const cfg = settings.get().ai;
    const clis = detectAllClis(subagents);
    // What is already known: listing the targets starts no CLI.
    const cliModels = await discovery.peekAll().catch(() => undefined);
    const reply: DelegationTargetsResponse = {
      allowMcpDelegation: Boolean(cfg.allowMcpDelegation),
      allowExternalToAgy: Boolean(cfg.allowExternalToAgy),
      defaultProviderId: cfg.defaultProviderId,
      providers: cfg.providers.filter((p) => p.enabled).map(summarizeProvider),
      clis,
      ...(cliModels ? { cliModels } : {}),
      customClis: resolveCustomClis(subagents, cfg.customClis).filter((c) => c.enabled),
      activeRuns: typeof subagents.active === 'function' ? subagents.active() : subagents.list().filter((r) => r.status === 'running'),
    };
    return json(reply);
  });

  const resolveRunParams = (input: z.infer<typeof RunBody>) => {
    const target = parseTarget(input.target);
    if (!target) throw new HttpError(400, `target must be one of ${TARGETS.join(', ')}`, 'bad_param');
    if (typeof input.prompt !== 'string' || !input.prompt.trim()) throw new HttpError(400, 'prompt is required', 'bad_param');
    const source = input.source === 'mcp' ? ('mcp' as const) : ('ui' as const);
    const depth = Math.floor(clamp(input.depth, 0, 10, 0));
    if (source === 'mcp') {
      checkMcpDelegation(settings, target, depth);
    } else if (target !== 'provider' && input.confirm !== true) {
      // A local CLI acts on files in its working folder: the window asks first, and so must any other caller.
      throw new HttpError(400, `running ${target} needs confirm: true`, 'confirm_required');
    }
    const provider = target === 'provider' ? pickAiProvider(settings, typeof input.providerId === 'string' ? input.providerId : undefined) ?? undefined : undefined;
    if (target === 'provider' && !provider) throw new HttpError(409, 'No enabled AI provider configured', 'no_provider');
    let customCli: CustomCliAgentConfig | undefined;
    if (target === 'custom') {
      const cliId = typeof input.cliId === 'string' ? input.cliId.trim() : '';
      const list = (settings.get().ai.customClis ?? []).filter((c) => c.enabled);
      customCli = cliId ? list.find((c) => c.id === cliId) : list[0];
      if (!customCli) throw new HttpError(409, 'No enabled custom CLI agent configured or matched', 'no_cli');
    }
    const cwd = typeof input.cwd === 'string' && input.cwd.trim() ? input.cwd.trim() : undefined;
    const system = typeof input.system === 'string' && input.system.trim() ? input.system.trim().slice(0, 8000) : undefined;
    const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : undefined;
    if (model && !isValidCliModel(model)) throw new HttpError(400, 'model contains invalid characters', 'bad_param');
    const timeoutMs = input.timeoutMs !== undefined && input.timeoutMs !== null ? Math.round(clamp(input.timeoutMs, 1000, 15 * 60_000, 10 * 60_000)) : undefined;
    return { target, prompt: input.prompt, system, cwd, ...(model ? { model } : {}), provider, customCli, timeoutMs, source, depth };
  };

  routes.set('POST /api/ai/subagents/run', async (ctx) => {
    const params = resolveRunParams(body(RunBody, await ctx.body()));
    if (params.target === 'codex' && typeof subagents.ensurePreferredCodex === 'function') await subagents.ensurePreferredCodex();
    try {
      return json(await subagents.run(params));
    } catch (error) {
      if ((error as Error).message.includes('Too many external subagents')) throw new HttpError(429, (error as Error).message, 'busy');
      throw error;
    }
  });

  routes.set('POST /api/ai/subagents/start', async (ctx) => {
    const input = body(RunBody, await ctx.body());
    const params = resolveRunParams(input);
    if (params.target === 'codex' && typeof subagents.ensurePreferredCodex === 'function') await subagents.ensurePreferredCodex();
    const waitMs = Math.round(clamp(input.waitMs, 0, MAX_WAIT_MS, 0));
    try {
      const started = subagents.start(params);
      if (waitMs > 0 && started.status === 'running') {
        const waited = await subagents.wait(started.id, waitMs);
        if (waited) return json(waited);
      }
      return json(started, 202);
    } catch (error) {
      if ((error as Error).message.includes('Too many external subagents')) throw new HttpError(429, (error as Error).message, 'busy');
      throw error;
    }
  });

  routes.set('GET /api/ai/subagents/get', async ({ url }) => {
    const id = (url.searchParams.get('id') ?? '').trim();
    if (!id) throw new HttpError(400, 'id is required', 'bad_param');
    const waitMs = Math.round(clamp(url.searchParams.get('waitMs'), 0, MAX_WAIT_MS, 0));
    const run = waitMs > 0 ? await subagents.wait(id, waitMs) : subagents.get(id);
    if (!run) throw new HttpError(404, `subagent run ${id} was not found`, 'not_found');
    return json(run);
  });

  routes.set('POST /api/ai/subagents/cancel', async (ctx) => {
    const input = body(IdBody, await ctx.body());
    if (typeof input.id !== 'string' || !input.id) throw new HttpError(400, 'id is required', 'bad_param');
    return json({ ok: subagents.cancel(input.id) });
  });

  // Safe provider CRUD: never returns raw API keys to the UI, and preserves existing key when blank/masked.
  routes.set('POST /api/ai/providers/save', async (ctx) => {
    const input = body(ProviderSaveBody, await ctx.body());
    if (typeof input.name !== 'string' || !input.name.trim() || typeof input.model !== 'string' || !input.model.trim()) {
      throw new HttpError(400, 'name and model are required', 'bad_param');
    }
    const protocol = input.protocol as AiProtocol | undefined;
    if (!protocol || !PROTOCOLS.includes(protocol)) {
      throw new HttpError(400, 'invalid protocol', 'bad_param');
    }
    const cur = settings.get().ai;
    const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : `p-${Date.now().toString(36)}`;
    const existing = cur.providers.find((p) => p.id === id);
    const baseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : '';
    // A blank or masked key keeps the saved one, but only while protocol and address stay the same.
    const apiKey = keyFor(input.apiKey, existing, { protocol, baseUrl });
    const nextProvider: AiProviderConfig = {
      id,
      name: input.name.trim(),
      protocol,
      baseUrl,
      apiKey,
      model: input.model.trim(),
      enabled: input.enabled !== false,
    };
    const providers = existing ? cur.providers.map((p) => (p.id === id ? nextProvider : p)) : [...cur.providers, nextProvider];
    const defaultProviderId = input.setDefault || !cur.defaultProviderId ? id : cur.defaultProviderId;
    await updateSettings(settings, { ai: { ...cur, providers, defaultProviderId } });
    return json({ ok: true, id, defaultProviderId });
  });

  routes.set('POST /api/ai/providers/delete', async (ctx) => {
    const { id } = body(IdBody, await ctx.body());
    if (typeof id !== 'string' || !id) throw new HttpError(400, 'id is required', 'bad_param');
    const cur = settings.get().ai;
    const providers = cur.providers.filter((p) => p.id !== id);
    const defaultProviderId = cur.defaultProviderId === id ? (providers[0]?.id ?? '') : cur.defaultProviderId;
    await updateSettings(settings, { ai: { ...cur, providers, defaultProviderId } });
    return json({ ok: true, defaultProviderId });
  });

  // Custom local CLI agent CRUD (prompts always travel via stdin; arguments are a validated string array).
  routes.set('POST /api/ai/clis/save', async (ctx) => {
    const input = body(CliSaveBody, await ctx.body());
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const command = typeof input.command === 'string' ? input.command.trim() : '';
    if (!name || !command) throw new HttpError(400, 'name and command are required', 'bad_param');
    if (/[\0\r\n"%]/.test(command)) throw new HttpError(400, 'command contains forbidden characters', 'bad_param');
    const rawArgs = input.args ?? [];
    const args: string[] = [];
    for (const a of rawArgs.slice(0, 20)) {
      if (typeof a !== 'string') throw new HttpError(400, 'args must be an array of strings', 'bad_param');
      const t = a.trim();
      if (!t) continue;
      if (/[\0\r\n]/.test(t) || t.length > 120) throw new HttpError(400, 'argument is invalid', 'bad_param');
      args.push(t);
    }
    const cur = settings.get().ai;
    const list = cur.customClis ?? [];
    const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : `cli-${Date.now().toString(36)}`;
    const nextCli: CustomCliAgentConfig = { id, name, command, args, enabled: input.enabled !== false };
    const existing = list.some((c) => c.id === id);
    const customClis = existing ? list.map((c) => (c.id === id ? nextCli : c)) : [...list, nextCli];
    await updateSettings(settings, { ai: { ...cur, customClis } });
    return json({ ok: true, id, cli: typeof subagents.resolveCustomCli === 'function' ? subagents.resolveCustomCli(nextCli) : { ...nextCli, available: false } });
  });

  routes.set('POST /api/ai/clis/delete', async (ctx) => {
    const { id } = body(IdBody, await ctx.body());
    if (typeof id !== 'string' || !id) throw new HttpError(400, 'id is required', 'bad_param');
    const cur = settings.get().ai;
    const customClis = (cur.customClis ?? []).filter((c) => c.id !== id);
    await updateSettings(settings, { ai: { ...cur, customClis } });
    return json({ ok: true });
  });

  routes.set('POST /api/ai/features', async (ctx) => {
    const input = body(FeaturesBody, await ctx.body());
    const cur = settings.get().ai;
    // Only the switches given change.
    await updateSettings(settings, { ai: { ...cur, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) } });
    return json({ ok: true });
  });
}
