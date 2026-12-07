import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { parseLog, recentCommits } from '../src/core/git';
import { listProjects, projectReport } from '../src/core/projects';
import type { HostAdapter } from '../src/host/adapter';
import type { HttpError } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import type { ProjectDetail, ProjectsResponse } from '../src/shared/api';
import type { GenerationRecord } from '../src/telemetry/generations';
import { StoredSubagents } from '../src/telemetry/subagents';
import { session } from './helpers';

const A = '11111111-2222-4333-8444-555555555555';
const B = '22222222-2222-4333-8444-555555555555';
const C = '33333333-2222-4333-8444-555555555555';
const NOW = new Date('2026-12-06T12:00:00');
const day = (n: number, h = 10) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - n);
  d.setHours(h, 0, 0, 0);
  return d.toISOString();
};
const rec = (sessionId: string, time: string, extra: Partial<GenerationRecord> = {}): GenerationRecord => ({
  sessionId,
  ordinal: 0,
  stepIndex: 0,
  time,
  model: 'gemini-x',
  input: 100,
  cacheRead: 1000,
  output: 50,
  thinking: 0,
  contextUsed: 0,
  contextMax: 0,
  checkpointIndex: 0,
  retries: 0,
  ...extra,
});

describe('git log', () => {
  it('reads commits with their line counts', () => {
    const text = '\x1eabc1234\x1f2026-12-05T10:00:00+08:00\x1ffeat: one\x1f two\n3\t1\ta.ts\n-\t-\tlogo.png\n\n\x1edef5678\x1f2026-12-04T09:00:00+08:00\x1fdocs\n';
    expect(parseLog(text)).toEqual([
      { hash: 'abc1234', time: '2026-12-05T10:00:00+08:00', subject: 'feat: one\x1f two', added: 3, removed: 1, files: 2 },
      { hash: 'def5678', time: '2026-12-04T09:00:00+08:00', subject: 'docs', added: 0, removed: 0, files: 0 },
    ]);
  });
});

describe('project report', () => {
  const list = [
    session({ id: A, title: 'Login page', workspaces: ['/work/app'], modifiedAt: day(0), stepCount: 30 }),
    // The index sometimes names the workspace only: resolved through another conversation.
    session({ id: B, title: 'Fix tests', workspaces: ['app'], modifiedAt: day(3) }),
    session({ id: C, title: 'Elsewhere', workspaces: ['/work/other'], modifiedAt: day(1) }),
    session({ id: '44444444-2222-4333-8444-555555555555', title: 'Old', workspaces: ['/work/app'], modifiedAt: day(60) }),
  ];

  it('groups conversations by folder, resolving bare names', () => {
    expect(listProjects(list).map((p) => [p.name, p.sessions])).toEqual([
      ['app', 3],
      ['other', 1],
    ]);
  });

  it('sums calls, tokens, cost and commits inside the window, day by day', () => {
    const records = [rec(A, day(0)), rec(A, day(0, 8)), rec(B, day(3)), rec(C, day(1)), rec(A, day(40)), rec(B, day(3), { model: 'unknown-model' })];
    const commits = [
      { hash: 'a1', time: day(0, 11), subject: 'feat', added: 10, removed: 2, files: 1 },
      { hash: 'b2', time: day(5), subject: 'fix', added: 1, removed: 1, files: 1 },
      { hash: 'c3', time: day(45), subject: 'old', added: 99, removed: 0, files: 1 },
    ];
    const pricing = [{ pattern: 'gemini-x', inputPerMTok: 1, outputPerMTok: 2, cacheReadPerMTok: 0.1 }];
    const r = projectReport({ path: '/work/app', list, records, commits, pricing, days: 30, now: NOW });
    expect(r.stats).toMatchObject({ days: 30, sessions: 2, calls: 4, input: 400, cache: 4000, output: 200, unpriced: true, commits: 2, added: 11, removed: 3, activeDays: 3 });
    expect(r.sessions.map((s) => [s.title, s.calls, s.tokens])).toEqual([
      ['Login page', 2, 2300],
      ['Fix tests', 2, 2300],
    ]);
    // Newest day first: today (A's calls and a commit), three days ago (B), five days ago (a commit).
    expect(r.timeline.map((d) => [d.sessions.map((s) => s.title), d.commits.map((c) => c.hash), d.tokens])).toEqual([
      [['Login page'], ['a1'], 2300],
      [['Fix tests'], [], 2300],
      [[], ['b2'], 0],
    ]);
    expect(r.timeline[0]!.day > r.timeline[1]!.day && r.timeline[1]!.day > r.timeline[2]!.day).toBe(true);
    // A's two calls today at 100 in / 1000 cache / 50 out, B's one priced call: 3 × (100·1 + 50·2 + 1000·0.1) / 1e6.
    expect(r.stats.cost).toBeCloseTo((3 * (100 + 100 + 100)) / 1e6, 12);
  });

  it('leaves Git figures out when there is no repository, and cost out when nothing is priced', () => {
    const r = projectReport({ path: '/work/app', list, records: [rec(A, day(0))], commits: null, pricing: [], days: 7, now: NOW });
    expect(r.stats.commits).toBeUndefined();
    expect(r.stats.cost).toBeUndefined();
    expect(r.stats.unpriced).toBe(true);
  });
});

describe('projects with real git', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'zerog-proj-')));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const gitIn = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } });
  const repo = (name: string, email?: string) => {
    const dir = join(root, name);
    mkdirSync(dir);
    gitIn(dir, 'init', '-q', '-b', 'main');
    if (email) gitIn(dir, 'config', 'user.email', email);
    gitIn(dir, 'config', 'user.name', 'Dev');
    gitIn(dir, 'config', 'commit.gpgsign', 'false');
    return dir;
  };
  const commit = (dir: string, file: string, text: string, author?: string) => {
    writeFileSync(join(dir, file), text);
    gitIn(dir, 'add', file);
    gitIn(dir, 'commit', '-q', '-m', `add ${file}`, ...(author ? ['--author', author] : []));
  };

  it('counts only the configured author’s commits', async () => {
    const dir = repo('solo', 'me@example.com');
    commit(dir, 'a.txt', 'one\ntwo\n');
    commit(dir, 'b.txt', 'x\n', 'Other <other@example.com>');
    expect((await recentCommits(dir, 30, 'me@example.com')).map((c) => [c.subject, c.added])).toEqual([['add a.txt', 2]]);
    expect((await recentCommits(dir, 30)).length).toBe(2);
    // The address is matched literally, never as a pattern.
    expect(await recentCommits(dir, 30, '.*')).toEqual([]);
  });

  it('serves a container folder as the sum of the repositories inside it', async () => {
    const box = join(root, 'box');
    mkdirSync(box);
    const web = join(box, 'web');
    mkdirSync(web);
    gitIn(web, 'init', '-q', '-b', 'main');
    gitIn(web, 'config', 'user.email', 'me@example.com');
    gitIn(web, 'config', 'user.name', 'Dev');
    gitIn(web, 'config', 'commit.gpgsign', 'false');
    commit(web, 'index.html', '<p>hi</p>\n');
    writeFileSync(join(web, 'dirty.txt'), 'pending');
    const api = join(box, 'api');
    mkdirSync(api);
    gitIn(api, 'init', '-q', '-b', 'dev');
    gitIn(api, 'config', 'user.name', 'Dev');
    gitIn(api, 'config', 'user.email', 'me@example.com');
    gitIn(api, 'config', 'commit.gpgsign', 'false');
    commit(api, 'main.go', 'package main\n\nfunc main() {}\n');

    const now = new Date().toISOString();
    const adapter = { sessions: vi.fn(async () => [session({ id: A, workspaces: [box], modifiedAt: now })]) } as unknown as HostAdapter;
    const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
    const telemetry = { records: async () => ({ records: [rec(A, now)], scanned: 1, failed: 0 }) };
    const subagents = new StoredSubagents(root, root, quiet);
    const routes = createRoutes({ adapter, log: quiet, telemetry, subagents, settings: { get: () => ({ pricing: [] }) }, paths: { appDataDir: root, dataDir: root }, version: 't', startedAt: now } as unknown as RouteDeps);
    const get = async <T,>(path: string) => ((await routes.get(`GET ${path.split('?')[0]}`)!({ url: new URL(`http://x${path}`), method: 'GET', body: async () => undefined })) as { data: T }).data;

    const list = await get<ProjectsResponse>('/api/projects');
    expect(list.projects.map((p) => p.name)).toEqual(['box']);
    const d = await get<ProjectDetail>(`/api/projects/detail?path=${encodeURIComponent(box)}`);
    expect(d.gitError).toBe('not-repo');
    expect(d.repos?.map((r) => [r.name, r.branch, r.changes]).sort()).toEqual([
      ['api', 'dev', 0],
      ['web', 'main', 1],
    ]);
    expect(d.commitsBy).toBe('you');
    expect(d.stats).toMatchObject({ commits: 2, added: 4, sessions: 1, calls: 1 });
    expect(d.timeline[0]!.commits.map((c) => c.repo).sort()).toEqual(['api', 'web']);
    // Only folders Antigravity reported can be asked about.
    const code = await get(`/api/projects/detail?path=${encodeURIComponent(root)}`).then(
      () => 'ok',
      (e: HttpError) => `${e.status} ${e.code}`,
    );
    expect(code).toBe('404 no_workspace');
  });
});
