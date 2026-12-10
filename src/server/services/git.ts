import { gitUserEmail, readGitStatus, recentCommits, type GitCommit } from '../../core/git.js';
import type { GitStatus } from '../../shared/api.js';

/** Folders whose status is kept; past this the least recently read goes. */
const MAX_PATHS = 32;
/** Commits change only with a commit or a pull: read again after this. */
const COMMITS_MS = 30_000;

interface Entry<T> {
  at: number;
  /** The reading, or the error it ended with: "not a repository" is asked once per TTL, not on every call. */
  result?: { ok: true; value: T } | { ok: false; error: unknown };
  pending?: Promise<T>;
}

export interface CommitsResult {
  commits: GitCommit[];
  by: 'you' | 'all';
}

export interface GitCacheOptions {
  status?: (dir: string) => Promise<GitStatus>;
  commits?: (dir: string, days: number) => Promise<CommitsResult>;
}

async function readCommits(dir: string, days: number): Promise<CommitsResult> {
  const email = await gitUserEmail(dir);
  return { commits: await recentCommits(dir, days, email), by: email ? 'you' : 'all' };
}

/**
 * Git readings shared by the API and Antigravity's window: one `git status` per folder however
 * many pages, routes and window feeds ask, each caller saying how old a reading it accepts.
 * Concurrent askers share the one running read.
 */
export class GitCache {
  private readonly statuses = new Map<string, Entry<GitStatus>>();
  private readonly commitLists = new Map<string, Entry<CommitsResult>>();
  private readonly readStatus: (dir: string) => Promise<GitStatus>;
  private readonly readCommits: (dir: string, days: number) => Promise<CommitsResult>;

  constructor(opts: GitCacheOptions = {}) {
    this.readStatus = opts.status ?? ((dir) => readGitStatus(dir));
    this.readCommits = opts.commits ?? readCommits;
  }

  /** The folder's status, read again when the last reading is older than `maxAgeMs`. */
  status(path: string, maxAgeMs = 5000): Promise<GitStatus> {
    return cached(this.statuses, path, maxAgeMs, () => this.readStatus(path));
  }

  /** Recent commits (the user's own when git knows their e-mail address). */
  commits(path: string, days: number): Promise<CommitsResult> {
    return cached(this.commitLists, `${days}|${path}`, COMMITS_MS, () => this.readCommits(path, days));
  }

  /** Forgets a folder after ZeroG changed it (a branch switch), so the next reading is fresh. */
  invalidate(path: string): void {
    this.statuses.delete(path);
    for (const key of this.commitLists.keys()) if (key.endsWith(`|${path}`)) this.commitLists.delete(key);
  }
}

function cached<T>(map: Map<string, Entry<T>>, key: string, maxAgeMs: number, load: () => Promise<T>): Promise<T> {
  const hit = map.get(key);
  if (hit?.pending) return hit.pending;
  if (hit?.result && Date.now() - hit.at < maxAgeMs) {
    // Most recently used last, so the oldest is the first to go.
    map.delete(key);
    map.set(key, hit);
    return hit.result.ok ? Promise.resolve(hit.result.value) : Promise.reject(hit.result.error);
  }
  const entry: Entry<T> = { at: hit?.at ?? 0, ...(hit?.result ? { result: hit.result } : {}) };
  const pending = load().then(
    (value) => {
      if (map.get(key) === entry) Object.assign(entry, { at: Date.now(), result: { ok: true, value }, pending: undefined });
      return value;
    },
    (error: unknown) => {
      if (map.get(key) === entry) Object.assign(entry, { at: Date.now(), result: { ok: false, error }, pending: undefined });
      throw error;
    },
  );
  entry.pending = pending;
  map.delete(key);
  map.set(key, entry);
  while (map.size > MAX_PATHS) map.delete(map.keys().next().value!);
  return pending;
}
