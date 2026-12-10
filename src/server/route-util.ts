import { ZodError, type z } from 'zod';
import { RpcError } from '../host/ls-client.js';
import type { Settings } from '../shared/api.js';
import { HttpError, type Reply } from './http.js';
import { redactChangeResult } from './secrets.js';
import { planImport, SettingsFileError, settingsDigest, type SettingsStore } from './store/settings.js';

/** A failed check as one readable line: each problem with the field it is about. */
export function issueText(error: ZodError, max = 3): string {
  const shown = error.issues.slice(0, max).map((i) => `${i.path.join('.') || 'body'}: ${i.message.replace(/^Invalid input: /, '')}`);
  const more = error.issues.length - shown.length;
  return more > 0 ? `${shown.join('; ')} (and ${more} more)` : shown.join('; ');
}

/**
 * Checks a request body at the door. A missing body counts as `{}`, as the routes always took it;
 * one that does not fit the schema is answered 400 with a short message, never a 500 from deeper
 * in. `code` stays what a route answered before for the same mistake, where the panel knows it.
 */
export function parseBody<T>(schema: z.ZodType<T>, raw: unknown, code = 'bad_request'): T {
  const result = schema.safeParse(raw ?? {});
  if (!result.success) throw new HttpError(400, issueText(result.error), code);
  return result.data;
}

/** Saves a settings change; a value the settings refuse is the caller's mistake (400), not the server's. */
export async function updateSettings(settings: Pick<SettingsStore, 'update'>, patch: unknown): Promise<Settings> {
  try {
    return await settings.update(patch);
  } catch (error) {
    if (error instanceof ZodError) throw new HttpError(400, issueText(error, Number.POSITIVE_INFINITY), 'invalid_settings');
    throw error;
  }
}

/** Runs a settings-file step; a file that is not ZeroG settings is answered 400 `not_settings`. */
export async function settingsFile<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (error instanceof SettingsFileError) throw new HttpError(400, error.message, 'not_settings');
    throw error;
  }
}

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
