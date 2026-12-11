import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import type { AiProtocol, AiProviderConfig, BuiltinCliTarget, CliModelsResult, DiscoveredModel, ProviderModelsResult } from '../shared/api.js';
import { cleanEnv } from '../native/launch.js';
import { resolveBaseUrl } from './ai-client.js';
import { findBinary, isValidCliModel, planCliSpawn, resolvePreferredCodexBinary } from './external-agent.js';
import type { Logger } from './logger.js';

/**
 * Automatic model discovery for:
 * - Custom LLM HTTP providers (`GET /models`, Anthropic `/v1/models`, Gemini `/v1beta/models`)
 * - Local Codex CLI (live `codex app-server --listen stdio://` `model/list`, plus `~/.codex/models_cache.json` & `config.toml`)
 * - Local Claude Code CLI (`~/.claude/settings*.json` + built-in session aliases)
 * - Local Gemini CLI (`~/.gemini/settings.json` + standard Gemini CLI model IDs)
 * - Local Antigravity CLI (`agy` via connected HostAdapter models when available)
 */

const CLI_CACHE_TTL_MS = 5 * 60_000;
const CODEX_RPC_TIMEOUT_MS = 5000;
const PROVIDER_MODELS_TIMEOUT_MS = 10_000;

const CLAUDE_BUILTIN_ALIASES: readonly DiscoveredModel[] = [
  { id: 'sonnet', label: 'Sonnet (latest alias)', isDefault: true, source: 'builtin' },
  { id: 'opus', label: 'Opus (latest alias)', source: 'builtin' },
  { id: 'haiku', label: 'Haiku (latest alias)', source: 'builtin' },
  { id: 'fable', label: 'Fable (latest alias)', source: 'builtin' },
];

const GEMINI_BUILTIN_MODELS: readonly DiscoveredModel[] = [
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', isDefault: true, source: 'builtin' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', source: 'builtin' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', source: 'builtin' },
  { id: 'gemini-3-pro-preview', label: 'Gemini 3 Pro Preview', source: 'builtin' },
  { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview', source: 'builtin' },
];

function dedupeModels(items: readonly DiscoveredModel[]): DiscoveredModel[] {
  const map = new Map<string, DiscoveredModel>();
  for (const m of items) {
    const id = m.id.trim();
    if (!id || !isValidCliModel(id)) continue;
    const prev = map.get(id);
    if (!prev) {
      map.set(id, { ...m, id, label: m.label.trim() || id });
    } else {
      map.set(id, {
        ...prev,
        label: prev.label !== prev.id ? prev.label : m.label.trim() || prev.id,
        isDefault: Boolean(prev.isDefault || m.isDefault),
        hidden: prev.hidden === false || m.hidden === false ? false : Boolean(prev.hidden && m.hidden),
      });
    }
  }
  return [...map.values()].sort((a, b) => {
    const aVis = a.hidden ? 1 : 0;
    const bVis = b.hidden ? 1 : 0;
    if (aVis !== bVis) return aVis - bVis;
    const aDef = a.isDefault ? 0 : 1;
    const bDef = b.isDefault ? 0 : 1;
    if (aDef !== bDef) return aDef - bDef;
    return a.id.localeCompare(b.id);
  });
}

function readJsonFile(path: string, readText: (p: string) => string): Record<string, unknown> | null {
  try {
    const raw = readText(path);
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Reads `model = "..."` from `~/.codex/config.toml` (top-level line only). */
export function parseCodexConfigModel(text: string): string | undefined {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[')) break; // stop at first TOML section header
    const m = /^model\s*=\s*"([^"]+)"/.exec(line) ?? /^model\s*=\s*'([^']+)'/.exec(line);
    if (m?.[1] && isValidCliModel(m[1])) return m[1];
  }
  return undefined;
}

/** Parses models from `~/.codex/models_cache.json`. */
export function parseCodexModelsCache(json: Record<string, unknown>): DiscoveredModel[] {
  const arr = Array.isArray(json.models) ? json.models : Array.isArray(json.data) ? json.data : [];
  const out: DiscoveredModel[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.slug === 'string' ? rec.slug : typeof rec.id === 'string' ? rec.id : typeof rec.model === 'string' ? rec.model : '';
    if (!id || !isValidCliModel(id)) continue;
    const label = typeof rec.display_name === 'string' ? rec.display_name : typeof rec.displayName === 'string' ? rec.displayName : id;
    const hidden = rec.visibility === 'hide' || rec.hidden === true;
    const isDefault = rec.isDefault === true || (!hidden && arr.length === 1);
    out.push({ id, label, ...(isDefault ? { isDefault: true } : {}), ...(hidden ? { hidden: true } : {}), source: 'cache' });
  }
  return out;
}

/** Queries live models from local `codex app-server --listen stdio://` via JSON-RPC `model/list`. */
export async function queryCodexAppServerModels(
  binary: string,
  opts: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    exists?: (p: string) => boolean;
    readText?: (p: string) => string;
    spawnFn?: typeof spawn;
    timeoutMs?: number;
  } = {},
): Promise<DiscoveredModel[] | null> {
  const plan = planCliSpawn(binary, ['app-server', '--listen', 'stdio://'], {
    platform: opts.platform,
    env: opts.env,
    exists: opts.exists,
    readText: opts.readText,
  });
  const env = cleanEnv(opts.env ?? process.env);
  const timeoutMs = opts.timeoutMs ?? CODEX_RPC_TIMEOUT_MS;
  return new Promise<DiscoveredModel[] | null>((resolve) => {
    let settled = false;
    let buf = '';
    let child: ChildProcess;
    const done = (result: DiscoveredModel[] | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child?.kill();
      } catch {
        // ignore
      }
      resolve(result);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    timer.unref?.();
    try {
      child = (opts.spawnFn ?? spawn)(plan.file, plan.args, {
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        ...(plan.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      });
    } catch {
      done(null);
      return;
    }
    child.stdin?.on('error', () => {});
    child.on('error', () => done(null));
    child.on('close', () => done(null));
    child.stdout?.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf8');
      for (let nl = buf.indexOf('\n'); nl >= 0; nl = buf.indexOf('\n')) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (msg.id === 1 && msg.result !== undefined) {
          child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'initialized' })}\n`);
          child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'model/list', params: { includeHidden: true } })}\n`);
        } else if (msg.id === 2) {
          const res = (msg.result ?? {}) as Record<string, unknown>;
          const rawList = Array.isArray(res.data) ? res.data : Array.isArray(res.models) ? res.models : [];
          const models: DiscoveredModel[] = [];
          for (const item of rawList) {
            if (!item || typeof item !== 'object') continue;
            const rec = item as Record<string, unknown>;
            const id = typeof rec.id === 'string' ? rec.id : typeof rec.model === 'string' ? rec.model : typeof rec.slug === 'string' ? rec.slug : '';
            if (!id || !isValidCliModel(id)) continue;
            const label = typeof rec.displayName === 'string' ? rec.displayName : typeof rec.display_name === 'string' ? rec.display_name : id;
            const hidden = rec.hidden === true || rec.visibility === 'hide';
            const isDefault = rec.isDefault === true;
            models.push({ id, label, ...(isDefault ? { isDefault: true } : {}), ...(hidden ? { hidden: true } : {}), source: 'live' });
          }
          done(models);
        }
      }
    });
    child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'zerog', version: '0.6.5' } } })}\n`);
  });
}

/** Fetches the live model list from a custom HTTP LLM provider (OpenAI / Responses / Anthropic / Gemini). */
export async function fetchProviderModels(
  provider: Pick<AiProviderConfig, 'protocol' | 'baseUrl' | 'apiKey'>,
  opts: { fetchFn?: typeof fetch; timeoutMs?: number } = {},
): Promise<ProviderModelsResult> {
  const fetchedAt = new Date().toISOString();
  const base = resolveBaseUrl(provider.protocol, provider.baseUrl);
  const timeoutMs = opts.timeoutMs ?? PROVIDER_MODELS_TIMEOUT_MS;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  timer.unref?.();

  let url = '';
  const headers: Record<string, string> = { Accept: 'application/json' };
  const protocol: AiProtocol = provider.protocol;
  if (protocol === 'openai' || protocol === 'openai-responses') {
    const root = base.replace(/\/(chat\/completions|responses)$/i, '');
    url = `${root}/models`;
    if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;
  } else if (protocol === 'anthropic') {
    const root = base.replace(/\/messages$/i, '');
    url = root.endsWith('/v1') ? `${root}/models` : `${root}/v1/models`;
    headers['anthropic-version'] = '2023-06-01';
    if (provider.apiKey) headers['x-api-key'] = provider.apiKey;
  } else {
    const root = base.includes('/v1beta') ? base : `${base}/v1beta`;
    url = `${root}/models`;
    // Gemini API key strictly travels in x-goog-api-key header, never in URL query string.
    if (provider.apiKey) headers['x-goog-api-key'] = provider.apiKey;
  }

  try {
    const resp = await (opts.fetchFn ?? fetch)(url, { method: 'GET', headers, signal: ctrl.signal });
    const raw = await resp.text();
    if (!resp.ok) {
      let detail = raw.slice(0, 180);
      try {
        const parsed = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
        detail = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message ?? parsed.message ?? detail;
      } catch {
        // raw
      }
      return { models: [], fetchedAt, error: `HTTP ${resp.status}: ${detail.slice(0, 180)}` };
    }
    const json = JSON.parse(raw) as Record<string, unknown>;
    const list: DiscoveredModel[] = [];
    if (protocol === 'gemini') {
      const items = Array.isArray(json.models) ? json.models : [];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const rawName = typeof rec.name === 'string' ? rec.name : '';
        const id = rawName.replace(/^models\//, '');
        if (!id) continue;
        // Skip embedding-only models when supportedGenerationMethods is given.
        if (Array.isArray(rec.supportedGenerationMethods) && !rec.supportedGenerationMethods.includes('generateContent')) continue;
        const label = typeof rec.displayName === 'string' && rec.displayName.trim() ? rec.displayName.trim() : id;
        list.push({ id, label, source: 'live' });
      }
    } else {
      const items = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const id = typeof rec.id === 'string' ? rec.id : typeof rec.name === 'string' ? rec.name : '';
        if (!id) continue;
        const label = typeof rec.display_name === 'string' && rec.display_name.trim() ? rec.display_name.trim() : id;
        list.push({ id, label, source: 'live' });
      }
    }
    return { models: list.sort((a, b) => a.id.localeCompare(b.id)), fetchedAt };
  } catch (error) {
    const msg = (error as { name?: string }).name === 'AbortError' ? `Timed out after ${timeoutMs} ms` : (error as Error).message.slice(0, 180);
    return { models: [], fetchedAt, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

export interface ModelDiscoveryDeps {
  log?: Logger;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  exists?: (p: string) => boolean;
  readText?: (p: string) => string;
  spawnFn?: typeof spawn;
  /** Optional callback returning Antigravity's own available models (for agy / gemini enrichment). */
  hostModels?: () => Promise<Array<{ id: string; label: string; provider?: string }>>;
}

export class CliModelDiscovery {
  private readonly cache = new Map<BuiltinCliTarget, { at: number; result: CliModelsResult }>();

  constructor(private readonly deps: ModelDiscoveryDeps = {}) {}

  /** Looks the models up, starting `codex app-server` for Codex's live list (and `codex --version` to pick its binary). */
  async discover(target: BuiltinCliTarget, refresh = false): Promise<CliModelsResult> {
    const hit = this.cache.get(target);
    if (!refresh && hit && Date.now() - hit.at < CLI_CACHE_TTL_MS) return hit.result;
    const result = await this.discoverFresh(target, true);
    this.cache.set(target, { at: Date.now(), result });
    return result;
  }

  async discoverAll(refresh = false): Promise<Record<BuiltinCliTarget, CliModelsResult>> {
    const [codex, claude, gemini, agy] = await Promise.all([
      this.discover('codex', refresh),
      this.discover('claude', refresh),
      this.discover('gemini', refresh),
      this.discover('agy', refresh),
    ]);
    return { codex, claude, gemini, agy };
  }

  /**
   * What is known without starting any program: the last lookup's result, however old, or else what
   * the CLIs' own files say (Codex's models_cache.json and config.toml, the others' settings), with
   * the binary found on PATH. For GET requests, which must not start programs; discover() does.
   */
  async peek(target: BuiltinCliTarget): Promise<CliModelsResult> {
    return this.cache.get(target)?.result ?? this.discoverFresh(target, false);
  }

  async peekAll(): Promise<Record<BuiltinCliTarget, CliModelsResult>> {
    const [codex, claude, gemini, agy] = await Promise.all([this.peek('codex'), this.peek('claude'), this.peek('gemini'), this.peek('agy')]);
    return { codex, claude, gemini, agy };
  }

  /** `live`: Codex's list may come from `codex app-server`; without it no program is started. */
  private async discoverFresh(target: BuiltinCliTarget, live: boolean): Promise<CliModelsResult> {
    const env = this.deps.env ?? process.env;
    const platform = this.deps.platform ?? process.platform;
    const pathMod = platform === 'win32' ? win32 : posix;
    const home = this.deps.home ?? homedir();
    const exists = this.deps.exists ?? existsSync;
    const readText = this.deps.readText ?? ((p: string) => readFileSync(p, 'utf8'));
    const fetchedAt = new Date().toISOString();
    const isRealHost = !this.deps.exists && !this.deps.spawnFn && !this.deps.platform && !this.deps.env?.ZEROG_CODEX_BIN;
    const bin =
      target === 'codex' && isRealHost && live
        ? (await resolvePreferredCodexBinary().catch(() => ({ path: findBinary('codex', env, platform, home, exists) }))).path
        : findBinary(target, env, platform, home, exists);

    if (target === 'codex') {
      const codexHome = env.CODEX_HOME || pathMod.join(home, '.codex');
      let configuredModel: string | undefined;
      try {
        configuredModel = parseCodexConfigModel(readText(pathMod.join(codexHome, 'config.toml')));
      } catch {
        // optional
      }
      let listed: DiscoveredModel[] | null = null;
      if (bin && live) {
        listed = await queryCodexAppServerModels(bin, { platform, env, exists, readText, spawnFn: this.deps.spawnFn }).catch(() => null);
      }
      const cacheJson = readJsonFile(pathMod.join(codexHome, 'models_cache.json'), readText);
      const cached = cacheJson ? parseCodexModelsCache(cacheJson) : [];
      const items = dedupeModels([...(listed ?? []), ...cached]);
      const defaultModel = items.find((m) => m.isDefault && !m.hidden)?.id ?? items.find((m) => !m.hidden)?.id ?? items[0]?.id;
      const source = listed && listed.length ? 'live' : cached.length ? 'cache' : configuredModel ? 'config' : 'none';
      return {
        target,
        available: !!bin,
        ...(defaultModel ? { defaultModel } : {}),
        ...(configuredModel ? { configuredModel } : {}),
        models: items,
        source,
        fetchedAt,
      };
    }

    if (target === 'claude') {
      const claudeDir = pathMod.join(home, '.claude');
      const items: DiscoveredModel[] = [...CLAUDE_BUILTIN_ALIASES];
      let configuredModel: string | undefined;
      for (const file of ['settings.local.json', 'settings.json']) {
        const j = readJsonFile(pathMod.join(claudeDir, file), readText);
        if (!j) continue;
        if (!configuredModel && typeof j.model === 'string' && isValidCliModel(j.model)) {
          configuredModel = j.model;
          items.unshift({ id: j.model, label: j.model, isDefault: true, source: 'config' });
        }
        if (Array.isArray(j.availableModels)) {
          for (const m of j.availableModels) {
            if (typeof m === 'string' && isValidCliModel(m)) items.push({ id: m, label: m, source: 'config' });
          }
        }
      }
      const models = dedupeModels(items);
      const defaultModel = configuredModel ?? models[0]?.id;
      return {
        target,
        available: !!bin,
        ...(defaultModel ? { defaultModel } : {}),
        ...(configuredModel ? { configuredModel } : {}),
        models,
        source: configuredModel ? 'config' : 'builtin',
        fetchedAt,
      };
    }

    if (target === 'gemini') {
      const geminiDir = pathMod.join(home, '.gemini');
      const items: DiscoveredModel[] = [...GEMINI_BUILTIN_MODELS];
      let configuredModel: string | undefined;
      const j = readJsonFile(pathMod.join(geminiDir, 'settings.json'), readText);
      if (j) {
        const rawModel =
          typeof j.model === 'string'
            ? j.model
            : j.model && typeof j.model === 'object' && typeof (j.model as { name?: unknown }).name === 'string'
              ? ((j.model as { name: string }).name)
              : typeof j.selectedModel === 'string'
                ? j.selectedModel
                : undefined;
        if (rawModel && isValidCliModel(rawModel)) {
          configuredModel = rawModel;
          items.unshift({ id: rawModel, label: rawModel, isDefault: true, source: 'config' });
        }
      }
      const models = dedupeModels(items);
      const defaultModel = configuredModel ?? models[0]?.id;
      return {
        target,
        available: !!bin,
        ...(defaultModel ? { defaultModel } : {}),
        ...(configuredModel ? { configuredModel } : {}),
        models,
        source: configuredModel ? 'config' : 'builtin',
        fetchedAt,
      };
    }

    // agy: pull live models from Antigravity's own Language Server if available.
    let hostList: DiscoveredModel[] = [];
    if (this.deps.hostModels) {
      const got = await this.deps.hostModels().catch(() => []);
      hostList = got.filter((m) => isValidCliModel(m.id)).map((m) => ({ id: m.id, label: m.label || m.id, source: 'live' as const }));
    }
    const models = dedupeModels(hostList);
    return {
      target,
      available: !!bin,
      ...(models[0] ? { defaultModel: models[0].id } : {}),
      models,
      source: models.length ? 'live' : 'none',
      fetchedAt,
    };
  }
}
