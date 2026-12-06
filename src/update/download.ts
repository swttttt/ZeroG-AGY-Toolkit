// Streams a release file to disk with real progress, following GitHub's
// redirects only to GitHub's own hosts, resuming an interrupted download when
// the server allows it, and giving up on a stalled connection.
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DOWNLOAD_HOSTS, USER_AGENT } from './github.js';

export interface DownloadProgress {
  bytes: number;
  /** null when the server does not say. */
  total: number | null;
  /** Bytes per second over the last few seconds. */
  speed: number;
  /** Seconds left at the current speed, or null. */
  eta: number | null;
}

export class DownloadError extends Error {
  constructor(
    readonly code: 'offline' | 'http' | 'stalled' | 'too_large' | 'size_mismatch' | 'blocked_host' | 'aborted',
    message: string,
  ) {
    super(message);
    this.name = 'DownloadError';
  }
}

export interface DownloadOptions {
  url: string;
  dest: string;
  expectedSize?: number;
  maxBytes?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (p: DownloadProgress) => void;
  /** Loopback hosts allowed for the test feed. */
  allowLoopback?: boolean;
  stallMs?: number;
}

export function isAllowedDownloadUrl(raw: string, allowLoopback = false): boolean {
  try {
    const u = new URL(raw);
    if (u.username || u.password) return false;
    if (u.protocol === 'https:' && DOWNLOAD_HOSTS.includes(u.hostname)) return true;
    return allowLoopback && u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  } catch {
    return false;
  }
}

const MAX_REDIRECTS = 5;

async function open(opts: DownloadOptions, from: number): Promise<Response> {
  let url = opts.url;
  const fetchImpl = opts.fetchImpl ?? fetch;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedDownloadUrl(url, opts.allowLoopback)) throw new DownloadError('blocked_host', `download host not allowed: ${new URL(url).host}`);
    const headers: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: 'application/octet-stream' };
    if (from > 0) headers.Range = `bytes=${from}-`;
    let res: Response;
    try {
      res = await fetchImpl(url, { headers, redirect: 'manual', ...(opts.signal ? { signal: opts.signal } : {}) });
    } catch (error) {
      if (opts.signal?.aborted) throw new DownloadError('aborted', 'download cancelled');
      throw new DownloadError('offline', (error as Error).message);
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!next) throw new DownloadError('http', `redirect without a location (HTTP ${res.status})`);
      url = new URL(next, url).toString();
      continue;
    }
    return res;
  }
  throw new DownloadError('http', 'too many redirects');
}

/**
 * Downloads to `<dest>.part` and renames to `dest` only when complete. A `.part` left by an
 * interrupted attempt is continued with a Range request; a server that ignores the range
 * simply sends the whole file again.
 */
export async function download(opts: DownloadOptions): Promise<{ bytes: number; resumed: boolean }> {
  const part = `${opts.dest}.part`;
  await mkdir(dirname(opts.dest), { recursive: true });
  let from = 0;
  try {
    from = (await stat(part)).size;
    if (opts.expectedSize !== undefined && from >= opts.expectedSize) from = 0;
  } catch {
    from = 0;
  }
  let res = await open(opts, from);
  let resumed = from > 0 && res.status === 206;
  if (from > 0 && !resumed) {
    // The server sent the whole file (or refused the range): start over.
    if (res.status === 416) {
      await res.body?.cancel().catch(() => {});
      await rm(part, { force: true });
      from = 0;
      res = await open(opts, 0);
    } else from = 0;
    resumed = false;
  }
  if (!res.ok || !res.body) throw new DownloadError('http', `download failed: HTTP ${res.status}`);
  const length = Number(res.headers.get('content-length'));
  const total = Number.isFinite(length) && length > 0 ? from + length : (opts.expectedSize ?? null);
  const max = opts.maxBytes ?? 200 * 1024 * 1024;
  if (total !== null && total > max) throw new DownloadError('too_large', `file is larger than ${max} bytes`);

  let bytes = from;
  const window: { at: number; bytes: number }[] = [{ at: Date.now(), bytes }];
  let lastReport = 0;
  let lastData = Date.now();
  const report = (force = false) => {
    const now = Date.now();
    if (!force && now - lastReport < 200) return;
    lastReport = now;
    window.push({ at: now, bytes });
    while (window.length > 2 && now - window[0]!.at > 4000) window.shift();
    const first = window[0]!;
    const secs = (now - first.at) / 1000;
    const speed = secs > 0.2 ? (bytes - first.bytes) / secs : 0;
    opts.onProgress?.({ bytes, total, speed, eta: total !== null && speed > 0 ? Math.max(0, (total - bytes) / speed) : null });
  };
  const counter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      bytes += chunk.length;
      lastData = Date.now();
      if (bytes > max) return done(new DownloadError('too_large', `file is larger than ${max} bytes`));
      report();
      done(null, chunk);
    },
  });
  const stallMs = opts.stallMs ?? 30_000;
  const stall = new AbortController();
  const timer = setInterval(() => {
    if (Date.now() - lastData > stallMs) stall.abort();
  }, Math.min(1000, stallMs));
  const onAbort = () => stall.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), counter, createWriteStream(part, { flags: resumed ? 'a' : 'w', mode: 0o600 }), { signal: stall.signal });
  } catch (error) {
    if (opts.signal?.aborted) throw new DownloadError('aborted', 'download cancelled');
    if (stall.signal.aborted) throw new DownloadError('stalled', 'the download stopped receiving data');
    if (error instanceof DownloadError) throw error;
    // The partial file stays for the next attempt to continue from.
    throw new DownloadError('offline', (error as Error).message);
  } finally {
    clearInterval(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
  report(true);
  if (opts.expectedSize !== undefined && bytes !== opts.expectedSize) {
    await rm(part, { force: true });
    throw new DownloadError('size_mismatch', `expected ${opts.expectedSize} bytes, received ${bytes}`);
  }
  await rm(opts.dest, { force: true });
  await rename(part, opts.dest);
  return { bytes, resumed };
}
