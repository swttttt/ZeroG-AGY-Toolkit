import { execFile } from 'node:child_process';
import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { GitBranchInfo, GitStatus } from '../shared/api.js';

/**
 * Read-only Git access for the workspace card. Every call:
 * - runs `git` directly (no shell), with fixed arguments and a short timeout;
 * - sets GIT_OPTIONAL_LOCKS=0 so `status` never rewrites the index;
 * - disables fsmonitor and external diff/textconv, so a repository's config
 *   cannot make ZeroG start another program.
 */
const SAFE_CONFIG = ['-c', 'core.fsmonitor=false', '-c', 'diff.external=', '-c', 'core.quotepath=false', '--no-pager'];

export type GitFailure = 'not-installed' | 'not-repo' | 'timeout' | 'failed';

export class GitError extends Error {
  constructor(
    readonly code: GitFailure,
    message: string,
  ) {
    super(message);
  }
}

function git(cwd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      [...SAFE_CONFIG, ...args],
      { cwd, timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' } },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        const e = error as NodeJS.ErrnoException & { killed?: boolean };
        if (e.code === 'ENOENT') return reject(new GitError('not-installed', 'git is not installed or not on PATH'));
        if (e.killed) return reject(new GitError('timeout', `git ${args[0]} timed out`));
        if (/not a git repository/i.test(stderr)) return reject(new GitError('not-repo', 'not a Git repository'));
        reject(new GitError('failed', (stderr || e.message).trim().split('\n')[0]!.slice(0, 200)));
      },
    );
  });
}

/** Parses `git status --porcelain=v2 --branch`. */
export function parseStatus(text: string): Omit<GitStatus, 'added' | 'removed' | 'lastCommit'> {
  const out: Omit<GitStatus, 'added' | 'removed' | 'lastCommit'> = { detached: false, staged: 0, unstaged: 0, untracked: 0, conflicts: 0 };
  for (const line of text.split('\n')) {
    if (line.startsWith('# branch.head ')) {
      const head = line.slice(14).trim();
      if (head === '(detached)') out.detached = true;
      else out.branch = head;
    } else if (line.startsWith('# branch.upstream ')) out.upstream = line.slice(18).trim();
    else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line);
      if (m) {
        out.ahead = Number(m[1]);
        out.behind = Number(m[2]);
      }
    } else if (line.startsWith('1 ') || line.startsWith('2 ')) {
      const xy = line.slice(2, 4);
      if (xy[0] !== '.') out.staged++;
      if (xy[1] !== '.') out.unstaged++;
    } else if (line.startsWith('u ')) out.conflicts++;
    else if (line.startsWith('? ')) out.untracked++;
  }
  return out;
}

/** Sums `git diff --numstat` lines; binary files ("-") count as files only. */
export function parseNumstat(text: string): { added: number; removed: number; files: number } {
  let added = 0;
  let removed = 0;
  let files = 0;
  for (const line of text.split('\n')) {
    const m = /^(\d+|-)\t(\d+|-)\t/.exec(line);
    if (!m) continue;
    files++;
    if (m[1] !== '-') added += Number(m[1]);
    if (m[2] !== '-') removed += Number(m[2]);
  }
  return { added, removed, files };
}

/** Absolute on this OS, or a Windows drive path reported with forward slashes. */
export const isAbsolutePath = (path: string): boolean => isAbsolute(path) || /^[a-z]:[\\/]/i.test(path);

export const baseName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export async function isDirectory(path: string): Promise<boolean> {
  if (!isAbsolutePath(path)) return false;
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

/** Branch, ahead/behind, change counts, line totals against HEAD and the last commit. */
export async function readGitStatus(dir: string, timeoutMs = 4000): Promise<GitStatus> {
  const status = parseStatus(await git(dir, ['status', '--porcelain=v2', '--branch', '--untracked-files=normal'], timeoutMs));
  const [diff, log] = await Promise.all([
    // HEAD may not exist yet (no commits): then there is nothing to diff against.
    git(dir, ['diff', 'HEAD', '--numstat', '--no-renames', '--no-ext-diff', '--no-textconv'], timeoutMs).catch(() => ''),
    git(dir, ['log', '-1', '--format=%h%x00%s%x00%cI'], timeoutMs).catch(() => ''),
  ]);
  const { added, removed } = parseNumstat(diff);
  const [hash, subject, time] = log.trim().split('\0');
  return { ...status, added, removed, lastCommit: hash && time ? { hash, subject: (subject ?? '').slice(0, 200), time } : undefined };
}

/** Git repositories directly inside `dir` (one level, at most `limit`), for container folders. */
export async function childRepos(dir: string, limit = 8): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries.slice(0, 200)) {
    if (out.length >= limit) break;
    if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') continue;
    try {
      await stat(join(dir, e.name, '.git'));
      out.push(e.name);
    } catch {
      // not a repository
    }
  }
  return out;
}

export interface GitCommit {
  /** Set when the commit comes from a repository inside a container folder. */
  repo?: string;
  hash: string;
  time: string;
  subject: string;
  added: number;
  removed: number;
  files: number;
}

const REC = '\x1e';
const SEP = '\x1f';

/** Parses `git log --numstat --format=%x1e%h%x1f%cI%x1f%s`. */
export function parseLog(text: string): GitCommit[] {
  const out: GitCommit[] = [];
  for (const chunk of text.split(REC)) {
    if (!chunk.trim()) continue;
    const nl = chunk.indexOf('\n');
    const head = nl < 0 ? chunk : chunk.slice(0, nl);
    const [hash, time, ...rest] = head.split(SEP);
    if (!hash || !time) continue;
    const stats = parseNumstat(nl < 0 ? '' : chunk.slice(nl + 1));
    out.push({ hash, time, subject: rest.join(SEP).slice(0, 200), ...stats });
  }
  return out;
}

/** The repository's configured author address, if any (used only to filter the log, never stored). */
export async function gitUserEmail(dir: string, timeoutMs = 3000): Promise<string | undefined> {
  const email = (await git(dir, ['config', '--get', 'user.email'], timeoutMs).catch(() => '')).trim();
  return email || undefined;
}

/** Commits of the last `days` days on the current branch, newest first, optionally by one author. */
export async function recentCommits(dir: string, days: number, author?: string, limit = 400, timeoutMs = 6000): Promise<GitCommit[]> {
  const args = ['log', `--since=${Math.max(1, Math.round(days))}.days.ago`, `--max-count=${limit}`, '--numstat', '--no-renames', '--no-ext-diff', '--no-textconv', `--format=${REC}%h${SEP}%cI${SEP}%s`];
  // --fixed-strings: the address is matched literally, never as a pattern.
  if (author) args.push('--fixed-strings', `--author=<${author}>`);
  return parseLog(await git(dir, args, timeoutMs).catch((error) => {
    // A repository without commits has no log.
    if (error instanceof GitError && /does not have any commits|bad default revision/i.test(error.message)) return '';
    throw error;
  }));
}

/** Strict local branch name guard: refuses flags, traversal, whitespace and control chars. */
export function isValidBranchName(name: string): boolean {
  if (!name || name.length > 200) return false;
  if (name.startsWith('-') || name.startsWith('/') || name.endsWith('/') || name.endsWith('.') || name.endsWith('.lock')) return false;
  if (/[\x00-\x20\x7f~^:?*[\]\\]/.test(name) || name.includes('..') || name.includes('@{') || name.includes('//')) return false;
  return true;
}

/** Lists local Git branches ordered by most recent commit, with current branch first. */
export async function listGitBranches(dir: string, timeoutMs = 4000): Promise<GitBranchInfo[]> {
  const out = await git(dir, ['for-each-ref', '--sort=-committerdate', '--format=%(HEAD)%00%(refname:short)%00%(upstream:short)%00%(objectname:short)%00%(committerdate:iso-strict)', 'refs/heads'], timeoutMs);
  const branches: GitBranchInfo[] = [];
  for (const line of out.split('\n')) {
    if (!line.trim()) continue;
    const [head, name, upstream, hash, committedAt] = line.split('\0');
    if (!name) continue;
    branches.push({
      name,
      current: head === '*',
      ...(upstream ? { upstream } : {}),
      hash: hash ?? '',
      ...(committedAt ? { committedAt } : {}),
    });
  }
  return branches.sort((a, b) => Number(b.current) - Number(a.current));
}

/** Switches to an existing local Git branch without forcing or discarding uncommitted changes. */
export async function switchGitBranch(dir: string, branch: string, timeoutMs = 8000): Promise<{ ok: true; branch: string }> {
  const clean = branch.trim();
  if (!isValidBranchName(clean)) throw new GitError('failed', 'Invalid branch name');
  // Verify the branch exists locally before switching.
  await git(dir, ['show-ref', '--verify', '--quiet', `refs/heads/${clean}`], timeoutMs).catch(() => {
    throw new GitError('failed', `Local branch "${clean}" does not exist`);
  });
  await git(dir, ['checkout', clean], timeoutMs);
  return { ok: true, branch: clean };
}
