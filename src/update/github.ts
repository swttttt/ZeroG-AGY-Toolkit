// Reads the project's GitHub Releases: the only source ZeroG takes updates from.
// One request per check, answered from cache when GitHub says nothing changed
// (ETag / If-None-Match, which GitHub does not count against the rate limit).
import { z } from 'zod';
import { parseSemver } from './semver.js';

export const GITHUB_API = 'https://api.github.com';
/** Hosts a release download may come from or be redirected to. https only. */
export const DOWNLOAD_HOSTS = ['github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
export const USER_AGENT = 'ZeroG-AGY-Toolkit-Updater';
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

export const isRepoSlug = (repo: unknown): repo is string => typeof repo === 'string' && REPO.test(repo) && !repo.includes('..');

const Asset = z.object({
  name: z.string(),
  size: z.number().int().nonnegative(),
  browser_download_url: z.string().url(),
  content_type: z.string().optional(),
  state: z.string().optional(),
});
const Release = z.object({
  tag_name: z.string(),
  name: z.string().nullable().optional(),
  body: z.string().nullable().optional(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  published_at: z.string().nullable().optional(),
  html_url: z.string().url(),
  assets: z.array(Asset),
});
const Releases = z.array(Release.loose());

export interface ReleaseAsset {
  name: string;
  size: number;
  url: string;
}

export interface ReleaseInfo {
  tag: string;
  version: string;
  name: string;
  /** Release notes as written on GitHub (Markdown), capped. */
  notes: string;
  prerelease: boolean;
  publishedAt: string | null;
  htmlUrl: string;
  assets: ReleaseAsset[];
}

export interface FeedCache {
  etag?: string;
  fetchedAt?: string;
  releases?: ReleaseInfo[];
}

export class FeedError extends Error {
  constructor(
    readonly code: 'offline' | 'timeout' | 'rate_limited' | 'not_found' | 'http' | 'bad_response',
    message: string,
    /** When it makes sense to ask again (rate limits). */
    readonly retryAt?: number,
  ) {
    super(message);
    this.name = 'FeedError';
  }
}

export interface FeedResult {
  releases: ReleaseInfo[];
  /** GitHub answered 304: the cached list is current. */
  notModified: boolean;
  cache: FeedCache;
}

export interface FeedOptions {
  repo: string;
  fetchImpl?: typeof fetch;
  /** Only for tests and the end-to-end harness: a loopback feed instead of api.github.com. */
  apiBase?: string;
  timeoutMs?: number;
}

const NOTES_MAX = 20_000;

/** True for the official API, and for a loopback test feed. */
export function isAllowedApiBase(base: string): boolean {
  try {
    const u = new URL(base);
    if (u.protocol === 'https:' && u.hostname === 'api.github.com') return true;
    return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  } catch {
    return false;
  }
}

export function toReleaseInfo(r: z.infer<typeof Release>): ReleaseInfo | null {
  if (r.draft) return null;
  const v = parseSemver(r.tag_name);
  if (!v) return null;
  return {
    tag: r.tag_name,
    version: v.version,
    name: (r.name ?? '').trim() || r.tag_name,
    notes: (r.body ?? '').slice(0, NOTES_MAX),
    prerelease: r.prerelease,
    publishedAt: r.published_at ?? null,
    htmlUrl: r.html_url,
    // Assets still uploading are not offered.
    assets: r.assets.filter((a) => !a.state || a.state === 'uploaded').map((a) => ({ name: a.name, size: a.size, url: a.browser_download_url })),
  };
}

export async function fetchReleases(opts: FeedOptions, cache: FeedCache = {}): Promise<FeedResult> {
  if (!isRepoSlug(opts.repo)) throw new FeedError('not_found', `not a GitHub repository: ${opts.repo}`);
  const base = opts.apiBase ?? GITHUB_API;
  if (!isAllowedApiBase(base)) throw new FeedError('http', `update source not allowed: ${base}`);
  const url = `${base.replace(/\/$/, '')}/repos/${opts.repo}/releases?per_page=30`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': USER_AGENT,
  };
  if (cache.etag && cache.releases) headers['If-None-Match'] = cache.etag;
  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)(url, { headers, signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000), redirect: 'follow' });
  } catch (error) {
    const name = (error as Error).name;
    throw new FeedError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'offline', (error as Error).message);
  }
  if (res.status === 304 && cache.releases) return { releases: cache.releases, notModified: true, cache };
  if (res.status === 404) throw new FeedError('not_found', `repository ${opts.repo} not found or has no public releases`);
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    const retryAfter = Number(res.headers.get('retry-after'));
    const retryAt = Number.isFinite(retryAfter) && retryAfter > 0 ? Date.now() + retryAfter * 1000 : Number.isFinite(reset) && reset > 0 ? reset * 1000 : Date.now() + 3_600_000;
    if (res.status === 429 || remaining === '0' || retryAfter) throw new FeedError('rate_limited', 'GitHub API rate limit reached', retryAt);
    throw new FeedError('http', `GitHub answered HTTP ${res.status}`);
  }
  if (!res.ok) throw new FeedError('http', `GitHub answered HTTP ${res.status}`);
  let parsed: z.infer<typeof Releases>;
  try {
    parsed = Releases.parse(await res.json());
  } catch (error) {
    throw new FeedError('bad_response', `unexpected release list: ${(error as Error).message.slice(0, 160)}`);
  }
  const releases = parsed.map(toReleaseInfo).filter((r): r is ReleaseInfo => r !== null);
  const etag = res.headers.get('etag') ?? undefined;
  return { releases, notModified: false, cache: { ...(etag ? { etag } : {}), fetchedAt: new Date().toISOString(), releases } };
}
