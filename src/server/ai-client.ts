import type { AiChatMessage, AiProviderConfig, AiProtocol, AiTestResult } from '../shared/api.js';

/**
 * Zero-dependency multi-protocol LLM client for optional M6 AI helpers:
 * - OpenAI Chat Completions (`openai`)
 * - OpenAI Responses API (`openai-responses`)
 * - Anthropic Messages API (`anthropic`)
 * - Google Gemini GenerateContent API (`gemini`, key sent via x-goog-api-key header, never in URL)
 *
 * Used strictly on user opt-in for thinking/title translation, Tab ghost-text completion,
 * prompt enhancement, multi-turn Workbench chat, and custom-provider external subagent delegation.
 */

export const DEFAULT_BASE_URLS: Record<AiProtocol, string> = {
  openai: 'https://api.openai.com/v1',
  'openai-responses': 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
};

export interface AiCallOptions {
  system?: string;
  prompt?: string;
  messages?: AiChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}

export interface AiCallResult {
  text: string;
  latencyMs: number;
  model: string;
  usage?: { input?: number; output?: number };
}

/** Masks an API key for UI display & diagnostics (never exposes full secret). */
export function maskApiKey(key: string): string {
  const k = key.trim();
  if (!k) return '';
  if (k.length <= 8) return '••••';
  return `${k.slice(0, 4)}•••${k.slice(-4)}`;
}

/** Normalizes a provider's base URL (trims trailing slashes, applies protocol default). */
export function resolveBaseUrl(protocol: AiProtocol, raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_BASE_URLS[protocol];
}

function normalizedTurns(opts: AiCallOptions): AiChatMessage[] {
  if (opts.messages && opts.messages.length > 0) {
    return opts.messages.filter((m) => m.content.trim().length > 0).map((m) => ({ role: m.role, content: m.content }));
  }
  const prompt = (opts.prompt ?? '').trim();
  return prompt ? [{ role: 'user', content: prompt }] : [];
}

function buildRequest(provider: AiProviderConfig, opts: AiCallOptions): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const base = resolveBaseUrl(provider.protocol, provider.baseUrl);
  const maxTokens = opts.maxTokens ?? 1024;
  const temperature = opts.temperature ?? 0.3;
  const turns = normalizedTurns(opts);
  if (!turns.length) throw new Error('Prompt or messages are required');

  if (provider.protocol === 'openai') {
    const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    const messages: Array<{ role: string; content: string }> = [];
    if (opts.system) messages.push({ role: 'system', content: opts.system });
    for (const m of turns) messages.push({ role: m.role, content: m.content });
    return {
      url,
      headers: {
        'Content-Type': 'application/json',
        ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}),
      },
      body: { model: provider.model, messages, max_tokens: maxTokens, temperature },
    };
  }

  if (provider.protocol === 'openai-responses') {
    const url = base.endsWith('/responses') ? base : `${base}/responses`;
    const input =
      turns.length === 1 && turns[0]!.role === 'user'
        ? turns[0]!.content
        : turns.map((m) => ({ role: m.role, content: m.content }));
    return {
      url,
      headers: {
        'Content-Type': 'application/json',
        ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}),
      },
      body: {
        model: provider.model,
        ...(opts.system ? { instructions: opts.system } : {}),
        input,
        max_output_tokens: maxTokens,
        temperature,
      },
    };
  }

  if (provider.protocol === 'anthropic') {
    const url = base.endsWith('/messages') ? base : base.endsWith('/v1') ? `${base}/messages` : `${base}/v1/messages`;
    return {
      url,
      headers: {
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
        ...(provider.apiKey ? { 'x-api-key': provider.apiKey } : {}),
      },
      body: {
        model: provider.model,
        max_tokens: maxTokens,
        temperature,
        ...(opts.system ? { system: opts.system } : {}),
        messages: turns.map((m) => ({ role: m.role, content: m.content })),
      },
    };
  }

  // Gemini GenerateContent API: API key strictly in x-goog-api-key header (never query string).
  const root = base.includes('/v1beta') ? base : `${base}/v1beta`;
  const url = `${root}/models/${encodeURIComponent(provider.model)}:generateContent`;
  return {
    url,
    headers: {
      'Content-Type': 'application/json',
      ...(provider.apiKey ? { 'x-goog-api-key': provider.apiKey } : {}),
    },
    body: {
      ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}),
      contents: turns.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: maxTokens, temperature },
    },
  };
}

function extractResponse(protocol: AiProtocol, json: Record<string, unknown>, fallbackModel: string): { text: string; model: string; usage?: { input?: number; output?: number } } {
  if (protocol === 'openai') {
    const choices = Array.isArray(json.choices) ? (json.choices as Array<{ message?: { content?: unknown } }>) : [];
    const content = choices[0]?.message?.content;
    const text =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((p) => (typeof p === 'object' && p && 'text' in p ? String((p as { text?: unknown }).text ?? '') : '')).join('')
          : '';
    const u = json.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
    return { text: text.trim(), model: typeof json.model === 'string' ? json.model : fallbackModel, ...(u ? { usage: { input: u.prompt_tokens, output: u.completion_tokens } } : {}) };
  }

  if (protocol === 'openai-responses') {
    let text = typeof json.output_text === 'string' ? json.output_text : '';
    if (!text && Array.isArray(json.output)) {
      const chunks: string[] = [];
      for (const item of json.output as Array<{ content?: Array<{ text?: string }> }>) {
        for (const c of item.content ?? []) if (typeof c.text === 'string') chunks.push(c.text);
      }
      text = chunks.join('');
    }
    const u = json.usage as { input_tokens?: number; output_tokens?: number } | undefined;
    return { text: text.trim(), model: typeof json.model === 'string' ? json.model : fallbackModel, ...(u ? { usage: { input: u.input_tokens, output: u.output_tokens } } : {}) };
  }

  if (protocol === 'anthropic') {
    const blocks = Array.isArray(json.content) ? (json.content as Array<{ type?: string; text?: string }>) : [];
    const text = blocks.filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text!).join('');
    const u = json.usage as { input_tokens?: number; output_tokens?: number } | undefined;
    return { text: text.trim(), model: typeof json.model === 'string' ? json.model : fallbackModel, ...(u ? { usage: { input: u.input_tokens, output: u.output_tokens } } : {}) };
  }

  // Gemini
  const cands = Array.isArray(json.candidates) ? (json.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>) : [];
  const text = (cands[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  const u = json.usageMetadata as { promptTokenCount?: number; candidatesTokenCount?: number } | undefined;
  return { text: text.trim(), model: typeof json.modelVersion === 'string' ? json.modelVersion : fallbackModel, ...(u ? { usage: { input: u.promptTokenCount, output: u.candidatesTokenCount } } : {}) };
}

/** Calls a configured custom LLM provider over its native HTTP protocol. */
export async function callProvider(provider: AiProviderConfig, opts: AiCallOptions): Promise<AiCallResult> {
  if (!provider.model.trim()) throw new Error('Provider model is required');
  const req = buildRequest(provider, opts);
  const timeoutMs = opts.timeoutMs ?? 25_000;
  const ctrl = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => ctrl.abort();
  if (opts.signal) {
    if (opts.signal.aborted) ctrl.abort();
    else opts.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const started = Date.now();
  try {
    const resp = await (opts.fetchFn ?? fetch)(req.url, {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: ctrl.signal,
    });
    const rawText = await resp.text();
    if (!resp.ok) {
      let detail = rawText.slice(0, 200);
      try {
        const parsedErr = JSON.parse(rawText) as { error?: { message?: string } | string; message?: string };
        detail = typeof parsedErr.error === 'string' ? parsedErr.error : parsedErr.error?.message ?? parsedErr.message ?? detail;
      } catch {
        // raw text
      }
      throw new Error(`HTTP ${resp.status}: ${detail.slice(0, 200)}`);
    }
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const out = extractResponse(provider.protocol, parsed, provider.model);
    return { ...out, latencyMs: Math.max(1, Date.now() - started) };
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError') {
      throw new Error(timedOut ? `Provider request timed out after ${timeoutMs} ms` : 'Provider request cancelled');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onExternalAbort);
  }
}

/** Tests connectivity and response latency of a provider with a minimal ping prompt. */
export async function testProvider(provider: AiProviderConfig, fetchFn?: typeof fetch): Promise<AiTestResult> {
  const checkedAt = new Date().toISOString();
  try {
    const res = await callProvider(provider, { prompt: 'Reply with OK only.', maxTokens: 16, temperature: 0, timeoutMs: 12_000, fetchFn });
    return { ok: true, latencyMs: res.latencyMs, model: res.model, reply: res.text.slice(0, 80), checkedAt };
  } catch (error) {
    return { ok: false, error: (error as Error).message.slice(0, 240), checkedAt };
  }
}

/** High-level AI helper service with bounded translation LRU caching. */
export class AiHelperService {
  private readonly cache = new Map<string, string>();
  private readonly MAX_CACHE = 400;

  constructor(private readonly fetchFn?: typeof fetch) {}

  private cacheGet(key: string): string | undefined {
    const hit = this.cache.get(key);
    if (hit !== undefined) {
      this.cache.delete(key);
      this.cache.set(key, hit);
    }
    return hit;
  }

  private cacheSet(key: string, val: string): void {
    this.cache.set(key, val);
    if (this.cache.size > this.MAX_CACHE) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
  }

  async translate(provider: AiProviderConfig, input: { text: string; targetLang: string; kind: 'thinking' | 'title' }): Promise<{ translated: string; cached: boolean }> {
    const clean = input.text.trim().slice(0, input.kind === 'title' ? 300 : 12_000);
    if (!clean) return { translated: '', cached: true };
    const key = `${provider.id}:${input.kind}:${input.targetLang}:${clean}`;
    const hit = this.cacheGet(key);
    if (hit !== undefined) return { translated: hit, cached: true };

    const system =
      input.kind === 'title'
        ? `Translate the following short software engineering conversation title into ${input.targetLang}. Preserve code identifiers, tool names, and filenames. Output ONLY the translated title with no quotes or explanation.`
        : `Translate the following AI reasoning/thinking notes into clear, natural ${input.targetLang}. Preserve code blocks, filenames, paths, and technical identifiers verbatim. Output ONLY the translation.`;
    const res = await callProvider(provider, {
      system,
      prompt: clean,
      maxTokens: input.kind === 'title' ? 96 : 2048,
      temperature: 0.1,
      timeoutMs: input.kind === 'title' ? 12_000 : 30_000,
      fetchFn: this.fetchFn,
    });
    const translated = res.text.replace(/^["'「『]|["'」』]$/g, '').trim();
    if (translated) this.cacheSet(key, translated);
    return { translated, cached: false };
  }

  async complete(provider: AiProviderConfig, input: { draft: string; title?: string; lang: string }): Promise<{ completion: string }> {
    const draft = input.draft.slice(-1200);
    if (draft.trim().length < 6) return { completion: '' };
    const system = `You are an inline ghost-text autocomplete engine for a coding agent prompt box. Predict ONLY the short natural continuation (1 short phrase or sentence, max 120 chars) that immediately follows the user's draft, in the same language (${input.lang}). Never repeat any part of the user's draft. Never add quotes, markdown fences, or explanations. If unsure, output empty string.`;
    const prompt = `${input.title ? `Conversation title: ${input.title}\n` : ''}User draft so far:\n${draft}`;
    const res = await callProvider(provider, { system, prompt, maxTokens: 64, temperature: 0.2, timeoutMs: 8000, fetchFn: this.fetchFn });
    let completion = res.text.replace(/^```[\s\S]*?\n|```$/g, '').replace(/\r?\n/g, ' ').trim();
    // Guard against the model repeating the draft prefix
    const tail = draft.trim();
    if (tail && completion.startsWith(tail)) completion = completion.slice(tail.length);
    return { completion: completion.slice(0, 160) };
  }

  async enhancePrompt(provider: AiProviderConfig, input: { draft: string; lang: string }): Promise<{ enhanced: string }> {
    const draft = input.draft.trim().slice(0, 8000);
    if (!draft) return { enhanced: '' };
    const system = `You are an expert prompt engineer for an AI coding agent. Rewrite the user's rough prompt in ${input.lang} to be crystal-clear, structured, unambiguous, and immediately actionable (preserving every filename, symbol, requirement, and constraint). Output ONLY the improved prompt text without preambles or meta commentary.`;
    const res = await callProvider(provider, { system, prompt: draft, maxTokens: 1536, temperature: 0.3, timeoutMs: 25_000, fetchFn: this.fetchFn });
    return { enhanced: res.text.trim() };
  }
}
