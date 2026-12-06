import { RpcError } from '../host/ls-client.js';
import { HttpError, type Reply } from './http.js';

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
