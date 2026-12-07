import { RpcError } from '../host/ls-client.js';
import { HttpError, type Reply } from './http.js';
import { redactChangeResult } from './secrets.js';
import { planImport, settingsDigest, type SettingsStore } from './store/settings.js';

/** TTL memo with in-flight de-duplication: concurrent UI requests share one RPC. */
export function memo<T>(ttlMs: number, load: () => Promise<T>): () => Promise<T> {
  let value: { at: number; data: T } | undefined;
  let pending: Promise<T> | undefined;
  return async () => {
    if (value && Date.now() - value.at < ttlMs) return value.data;
    pending ??= load()
      .then((data) => {
        value = { at: Date.now(), data };
        return data;
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}

export const json = (data: unknown, status = 200): Reply => ({ kind: 'json', data, status });

export function hostError(error: unknown): HttpError {
  if (error instanceof RpcError) {
    const status = error.code === 'unreachable' || error.code === 'timeout' ? 503 : 502;
    return new HttpError(status, error.message, `host_${error.code}`);
  }
  return error instanceof HttpError ? error : new HttpError(500, (error as Error).message, 'internal');
}

export function intParam(url: URL, name: string, fallback: number, min: number, max: number): number {
  const raw = url.searchParams.get(name);
  const n = raw === null ? fallback : Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${name} must be an integer in [${min}, ${max}]`, 'bad_param');
  return n;
}

/**
 * A settings pull (from the shared folder or an SSH host), asked first and then done. Without
 * apply: what the file would change, and its digest. With apply: takes the file only when
 * `expect` is the digest of the file as read now, so what is applied is what the preview showed.
 */
export async function settingsPullReply(settings: SettingsStore, file: unknown, input: { apply?: unknown; expect?: unknown } | undefined): Promise<Record<string, unknown>> {
  const digest = settingsDigest(file);
  if (input?.apply !== true) {
    const { patch: _patch, ...preview } = planImport(file, settings.get());
    return { preview, digest };
  }
  if (typeof input.expect !== 'string') throw new HttpError(400, 'applying a settings pull needs expect: the digest its preview returned', 'expect_required');
  if (input.expect !== digest) throw new HttpError(409, 'the settings file changed after its preview; look at it again', 'settings_changed');
  // The applied settings go back masked, like every other response that carries them.
  return { applied: true, ...redactChangeResult(await settings.import(file)) };
}
