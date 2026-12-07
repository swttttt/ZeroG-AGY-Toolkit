import type { AiProtocol, AiProviderConfig, AiStatusResponse, ExternalSubagentTarget } from '../shared/api.js';
import { HttpError, type Handler } from './http.js';
import { json } from './route-util.js';
import { AiHelperService, maskApiKey, testProvider } from './ai-client.js';
import type { ExternalSubagentManager } from './external-agent.js';
import { keyFor } from './secrets.js';
import type { SettingsStore } from './store/settings.js';

const PROTOCOLS: readonly AiProtocol[] = ['openai', 'openai-responses', 'anthropic', 'gemini'];
type AiFeature = 'translateThinking' | 'translateTitles' | 'tabComplete' | 'promptEnhance';

/** The in-window helpers run only while their switch in Settings → AI is on, whoever calls. */
function requireFeature(settings: SettingsStore, feature: AiFeature): void {
  if (!settings.get().ai[feature]) throw new HttpError(409, `${feature} is turned off in Settings → AI`, 'feature_off');
}

export interface AiRouteDeps {
  settings: SettingsStore;
  ai: AiHelperService;
  subagents: ExternalSubagentManager;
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

export function registerAiRoutes(routes: Map<string, Handler>, deps: AiRouteDeps): void {
  const { settings, ai, subagents } = deps;

  routes.set('GET /api/ai/status', async () => {
    const cfg = settings.get().ai;
    const status: AiStatusResponse = {
      defaultProviderId: cfg.defaultProviderId,
      translateThinking: cfg.translateThinking,
      translateTitles: cfg.translateTitles,
      tabComplete: cfg.tabComplete,
      promptEnhance: cfg.promptEnhance,
      providers: cfg.providers.map((p) => ({
        id: p.id,
        name: p.name,
        protocol: p.protocol,
        baseUrl: p.baseUrl,
        model: p.model,
        enabled: p.enabled,
        hasKey: p.apiKey.trim().length > 0,
        maskedKey: maskApiKey(p.apiKey),
      })),
      clis: subagents.detect(),
      recentRuns: subagents.list().slice(0, 20),
    };
    return json(status);
  });

  routes.set('POST /api/ai/test', async ({ body }) => {
    const input = (await body()) as { providerId?: unknown; provider?: Partial<AiProviderConfig> } | undefined;
    let target: AiProviderConfig | null = null;
    if (typeof input?.providerId === 'string' && input.providerId) {
      target = settings.get().ai.providers.find((p) => p.id === input.providerId) ?? null;
    } else if (input?.provider && typeof input.provider.model === 'string' && typeof input.provider.protocol === 'string') {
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

  routes.set('POST /api/ai/translate', async ({ body }) => {
    const input = (await body()) as { text?: unknown; targetLang?: unknown; kind?: unknown; providerId?: unknown } | undefined;
    if (typeof input?.text !== 'string' || !input.text.trim()) throw new HttpError(400, 'text is required', 'bad_param');
    const kind = input.kind === 'title' ? 'title' : 'thinking';
    requireFeature(settings, kind === 'title' ? 'translateTitles' : 'translateThinking');
    const provider = pickAiProvider(settings, typeof input.providerId === 'string' ? input.providerId : undefined);
    if (!provider) throw new HttpError(409, 'No enabled AI provider configured', 'no_provider');
    const targetLang = typeof input.targetLang === 'string' && input.targetLang.trim() ? input.targetLang.trim() : settings.get().language;
    return json(await ai.translate(provider, { text: input.text, targetLang, kind }));
  });

  routes.set('POST /api/ai/complete', async ({ body }) => {
    const input = (await body()) as { draft?: unknown; title?: unknown; lang?: unknown; providerId?: unknown } | undefined;
    if (typeof input?.draft !== 'string') throw new HttpError(400, 'draft is required', 'bad_param');
    requireFeature(settings, 'tabComplete');
    const provider = pickAiProvider(settings, typeof input.providerId === 'string' ? input.providerId : undefined);
    if (!provider) throw new HttpError(409, 'No enabled AI provider configured', 'no_provider');
    const lang = typeof input.lang === 'string' && input.lang.trim() ? input.lang.trim() : settings.get().language;
    return json(await ai.complete(provider, { draft: input.draft, ...(typeof input.title === 'string' ? { title: input.title } : {}), lang }));
  });

  routes.set('POST /api/ai/enhance-prompt', async ({ body }) => {
    const input = (await body()) as { draft?: unknown; lang?: unknown; providerId?: unknown } | undefined;
    if (typeof input?.draft !== 'string' || !input.draft.trim()) throw new HttpError(400, 'draft is required', 'bad_param');
    requireFeature(settings, 'promptEnhance');
    const provider = pickAiProvider(settings, typeof input.providerId === 'string' ? input.providerId : undefined);
    if (!provider) throw new HttpError(409, 'No enabled AI provider configured', 'no_provider');
    const lang = typeof input.lang === 'string' && input.lang.trim() ? input.lang.trim() : settings.get().language;
    return json(await ai.enhancePrompt(provider, { draft: input.draft, lang }));
  });

  routes.set('GET /api/ai/subagents', async () => json({ clis: subagents.detect(), runs: subagents.list() }));

  routes.set('POST /api/ai/subagents/run', async ({ body }) => {
    const input = (await body()) as { target?: unknown; prompt?: unknown; cwd?: unknown; providerId?: unknown; confirm?: unknown } | undefined;
    const target = input?.target === 'codex' || input?.target === 'claude' || input?.target === 'provider' ? (input.target as ExternalSubagentTarget) : null;
    if (!target) throw new HttpError(400, 'target must be codex, claude or provider', 'bad_param');
    if (typeof input?.prompt !== 'string' || !input.prompt.trim()) throw new HttpError(400, 'prompt is required', 'bad_param');
    // A local CLI acts on files in its working folder: the window asks first, and so must any other caller.
    if (target !== 'provider' && input.confirm !== true) throw new HttpError(400, `running ${target} needs confirm: true`, 'confirm_required');
    const provider = target === 'provider' ? pickAiProvider(settings, typeof input.providerId === 'string' ? input.providerId : undefined) ?? undefined : undefined;
    if (target === 'provider' && !provider) throw new HttpError(409, 'No enabled AI provider configured', 'no_provider');
    const cwd = typeof input.cwd === 'string' && input.cwd.trim() ? input.cwd.trim() : undefined;
    return json(await subagents.run({ target, prompt: input.prompt, cwd, provider }));
  });

  routes.set('POST /api/ai/subagents/cancel', async ({ body }) => {
    const input = (await body()) as { id?: unknown } | undefined;
    if (typeof input?.id !== 'string' || !input.id) throw new HttpError(400, 'id is required', 'bad_param');
    return json({ ok: subagents.cancel(input.id) });
  });

  // Safe provider CRUD: never returns raw API keys to the UI, and preserves existing key when blank/masked.
  routes.set('POST /api/ai/providers/save', async ({ body }) => {
    const input = (await body()) as Partial<AiProviderConfig> & { setDefault?: boolean } | undefined;
    if (!input || typeof input.name !== 'string' || !input.name.trim() || typeof input.model !== 'string' || !input.model.trim()) {
      throw new HttpError(400, 'name and model are required', 'bad_param');
    }
    const protocol = input.protocol;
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
    await settings.update({ ai: { ...cur, providers, defaultProviderId } });
    return json({ ok: true, id, defaultProviderId });
  });

  routes.set('POST /api/ai/providers/delete', async ({ body }) => {
    const input = (await body()) as { id?: unknown } | undefined;
    if (typeof input?.id !== 'string' || !input.id) throw new HttpError(400, 'id is required', 'bad_param');
    const cur = settings.get().ai;
    const providers = cur.providers.filter((p) => p.id !== input.id);
    const defaultProviderId = cur.defaultProviderId === input.id ? (providers[0]?.id ?? '') : cur.defaultProviderId;
    await settings.update({ ai: { ...cur, providers, defaultProviderId } });
    return json({ ok: true, defaultProviderId });
  });

  routes.set('POST /api/ai/features', async ({ body }) => {
    const input = (await body()) as Partial<Pick<ReturnType<SettingsStore['get']>['ai'], 'defaultProviderId' | 'translateThinking' | 'translateTitles' | 'tabComplete' | 'promptEnhance'>> | undefined;
    const cur = settings.get().ai;
    await settings.update({
      ai: {
        ...cur,
        ...(typeof input?.defaultProviderId === 'string' ? { defaultProviderId: input.defaultProviderId } : {}),
        ...(typeof input?.translateThinking === 'boolean' ? { translateThinking: input.translateThinking } : {}),
        ...(typeof input?.translateTitles === 'boolean' ? { translateTitles: input.translateTitles } : {}),
        ...(typeof input?.tabComplete === 'boolean' ? { tabComplete: input.tabComplete } : {}),
        ...(typeof input?.promptEnhance === 'boolean' ? { promptEnhance: input.promptEnhance } : {}),
      },
    });
    return json({ ok: true });
  });
}
