import type { AiProtocol, AiProviderConfig, Settings, SettingsChangeResult } from '../shared/api.js';
import { maskApiKey, resolveBaseUrl } from './ai-client.js';
import { HttpError } from './http.js';
import { maskProxyUrl, parseProxyUrl } from './proxy-relay.js';

/**
 * Secrets in settings (AI provider keys, the proxy password) stay in the
 * sidecar: every response that carries settings shows them masked, a masked
 * value sent back means "keep the stored one", and a stored secret is only
 * ever reused for the address it was saved for.
 */

/** The marker both masks use (`sk-a•••7890`, `http://user:•••@host:port`). */
export const MASK = '•••';
export const isMasked = (value: string): boolean => value.includes(MASK);

/** The proxy URL with any password masked; a URL without one is returned as it is. */
export function redactProxyUrl(url: string): string {
  const parsed = parseProxyUrl(url);
  if (parsed) return parsed.password ? maskProxyUrl(url) : url;
  // Not one the relay can use (port 0, say), but it may still carry a password.
  return url.replace(/^([a-z][a-z0-9+.-]*:\/\/[^:@/]*):[^@/]*@/i, `$1:${MASK}@`);
}

/** Settings as any holder of the API token sees them. */
export function redactSettings(s: Settings): Settings {
  return {
    ...s,
    proxy: { ...s.proxy, url: redactProxyUrl(s.proxy.url) },
    ai: { ...s.ai, providers: s.ai.providers.map((p) => ({ ...p, apiKey: maskApiKey(p.apiKey) })) },
  };
}

export const redactChangeResult = (r: SettingsChangeResult): SettingsChangeResult => ({ ...r, settings: redactSettings(r.settings) });

/** Whether two provider settings send their key to the same place (same protocol, same effective base URL). */
export function sameEndpoint(a: { protocol: AiProtocol; baseUrl?: string }, b: { protocol: AiProtocol; baseUrl?: string }): boolean {
  return a.protocol === b.protocol && resolveBaseUrl(a.protocol, a.baseUrl) === resolveBaseUrl(b.protocol, b.baseUrl);
}

/**
 * The key to use for a provider when the caller sent `given` (blank or masked
 * means "the saved one"). The saved key is reused only for the protocol and
 * address it was saved with; for any other the key must be entered again.
 */
export function keyFor(given: unknown, saved: AiProviderConfig | undefined, next: { protocol: AiProtocol; baseUrl?: string }): string {
  const key = typeof given === 'string' ? given.trim() : '';
  if (key && !isMasked(key)) return key;
  if (!saved?.apiKey) return '';
  if (!sameEndpoint(saved, next)) {
    throw new HttpError(400, `Enter the API key for ${saved.name} again: its protocol or address changed, and the saved key is only sent to the address it was saved for`, 'key_required');
  }
  return saved.apiKey;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const AI_PROTOCOLS: readonly string[] = ['openai', 'openai-responses', 'anthropic', 'gemini'];

/**
 * A settings patch from the API with masked secrets put back to the stored
 * values. A mask that does not stand for the stored secret at the same
 * address is refused rather than saved as the secret itself.
 */
export function restoreSecrets(patch: unknown, current: Settings): unknown {
  if (!isObject(patch)) return patch;
  let out: Record<string, unknown> = patch;

  const proxy = patch.proxy;
  if (isObject(proxy) && typeof proxy.url === 'string' && isMasked(proxy.url)) {
    if (redactProxyUrl(current.proxy.url) !== proxy.url.trim()) {
      throw new HttpError(400, 'Enter the proxy password again: the masked proxy URL does not match the saved one', 'secret_masked');
    }
    out = { ...out, proxy: { ...proxy, url: current.proxy.url } };
  }

  const ai = patch.ai;
  if (isObject(ai) && Array.isArray(ai.providers)) {
    const providers = ai.providers.map((p: unknown) => {
      if (!isObject(p) || typeof p.apiKey !== 'string' || !isMasked(p.apiKey)) return p;
      const saved = current.ai.providers.find((s) => s.id === p.id);
      if (!saved?.apiKey || maskApiKey(saved.apiKey) !== p.apiKey.trim()) {
        throw new HttpError(400, `The API key for ${typeof p.name === 'string' ? p.name.slice(0, 80) : 'a provider'} is masked: send the key itself`, 'secret_masked');
      }
      const protocol = typeof p.protocol === 'string' && AI_PROTOCOLS.includes(p.protocol) ? (p.protocol as AiProtocol) : null;
      if (!protocol) return p; // the schema refuses it
      return { ...p, apiKey: keyFor(p.apiKey, saved, { protocol, baseUrl: typeof p.baseUrl === 'string' ? p.baseUrl : '' }) };
    });
    out = { ...out, ai: { ...ai, providers } };
  }
  return out;
}
