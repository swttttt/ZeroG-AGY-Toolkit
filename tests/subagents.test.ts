import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cacheCurrent } from '../src/core/telemetry-service';
import type { HostAdapter } from '../src/host/adapter';
import { createLogger } from '../src/server/logger';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import type { SessionSummary, UsageReport } from '../src/shared/api';
import type { GenerationRecord } from '../src/telemetry/generations';
import { StoredSubagents, storedConversations } from '../src/telemetry/subagents';
import { session } from './helpers';

const ROOT = '11111111-2222-4333-8444-555555555555';
const SUB = '22222222-2222-4333-8444-555555555555';
const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** An Antigravity data folder holding these conversation files, and a ZeroG data folder. */
function folders(ids: string[], at = new Date('2026-12-07T00:15:00Z')) {
  const base = mkdtempSync(join(tmpdir(), 'zerog-subagents-'));
  dirs.push(base);
  const app = join(base, 'agy');
  const data = join(base, 'zerog');
  mkdirSync(join(app, 'conversations'), { recursive: true });
  for (const id of ids) {
    const file = join(app, 'conversations', `${id}.db`);
    writeFileSync(file, '');
    utimesSync(file, at, at);
  }
  return { app, data };
}

const root = (o: Partial<SessionSummary> = {}) => session({ id: ROOT, title: 'Bug analysis', workspaces: ['/work/app'], modifiedAt: '2026-12-07T00:20:00.000Z', ...o });
const loadedSub = (o: Partial<SessionSummary> = {}) => session({ id: SUB, title: 'CSS auditor', workspaces: [], rootId: ROOT, modifiedAt: '2026-12-07T00:14:58.000Z', ...o });

describe('stored conversations', () => {
  it('lists the conversation files and when they changed', async () => {
    const { app } = folders([ROOT, SUB]);
    writeFileSync(join(app, 'conversations', 'notes.txt'), '');
    writeFileSync(join(app, 'conversations', 'not-an-id.db'), '');
    const found = await storedConversations(app);
    expect(found.map((c) => c.id).sort()).toEqual([ROOT, SUB]);
    expect(found[0]!.modifiedAt).toBe('2026-12-07T00:15:00.000Z');
  });

  it('is empty when Antigravity keeps no such folder', async () => {
    expect(await storedConversations(join(tmpdir(), 'zerog-no-such-folder'))).toEqual([]);
  });
});

describe('subagents Antigravity has unloaded', () => {
  it('are added to the host list, unnamed until the host has named them once', async () => {
    const { app, data } = folders([ROOT, SUB]);
    const subagents = new StoredSubagents(app, data, quiet);
    const first = await subagents.complete([root()]);
    expect(first.sessions.map((s) => s.id)).toEqual([ROOT, SUB]);
    expect(first.sessions[1]).toMatchObject({ id: SUB, title: '', running: false, modifiedAt: '2026-12-07T00:15:00.000Z', workspaces: [] });
    expect([...first.unnamed]).toEqual([SUB]);

    // While loaded the host lists it with the conversation that started it; it takes that project.
    const loaded = await subagents.complete([root(), loadedSub()]);
    expect(loaded.sessions).toHaveLength(2);
    expect(loaded.sessions[1]).toMatchObject({ id: SUB, rootId: ROOT, workspaces: ['/work/app'] });

    // After a restart, unloaded again: still named and in its project.
    const later = await new StoredSubagents(app, data, quiet).complete([root()]);
    expect(later.unnamed.size).toBe(0);
    expect(later.sessions[1]).toMatchObject({ id: SUB, title: 'CSS auditor', rootId: ROOT, workspaces: ['/work/app'] });
    // Ids and roles only.
    expect(JSON.parse(readFileSync(join(data, 'cache', 'subagents.json'), 'utf8'))).toEqual({ version: 1, agents: { [SUB]: { root: ROOT, title: 'CSS auditor' } } });
  });

  it('are forgotten once Antigravity no longer keeps them', async () => {
    const { app, data } = folders([ROOT, SUB]);
    await new StoredSubagents(app, data, quiet).complete([root(), loadedSub()]);
    rmSync(join(app, 'conversations', `${SUB}.db`));
    await new StoredSubagents(app, data, quiet).complete([root()]);
    expect(JSON.parse(readFileSync(join(data, 'cache', 'subagents.json'), 'utf8')).agents).toEqual({});
  });

  it('are asked about once per run', () => {
    const subagents = new StoredSubagents('x', 'y', quiet);
    expect(subagents.ask([SUB])).toBe(true);
    expect(subagents.ask([SUB])).toBe(false);
    expect(subagents.ask([])).toBe(false);
  });
});

describe('usage record cache', () => {
  it('stays current across a subagent being unloaded and loaded again', () => {
    // Read while unloaded (file time), then listed by the host a moment earlier: still current.
    expect(cacheCurrent('2026-12-06T16:14:27.971Z', '2026-12-06T16:13:57.934197200Z')).toBe(true);
    expect(cacheCurrent('2026-12-06T16:13:57.934Z', '2026-12-06T16:20:00.000Z')).toBe(false);
    expect(cacheCurrent('', '')).toBe(true);
    expect(cacheCurrent('', '2026-12-06T16:13:57.934Z')).toBe(false);
  });
});

describe('usage', () => {
  it('counts the calls of subagents the host no longer lists', async () => {
    const now = new Date();
    const { app, data } = folders([ROOT, SUB], now);
    const rec = (sessionId: string): GenerationRecord => ({ sessionId, ordinal: 0, stepIndex: 0, time: now.toISOString(), model: 'gemini-test', input: 100, cacheRead: 9000, output: 50, thinking: 0, contextUsed: 0, contextMax: 0, checkpointIndex: 0, retries: 0 });
    const top = root({ modifiedAt: now.toISOString() });
    // The host's list: the subagent appears only once reading its calls has loaded it.
    const sessions = vi.fn<() => Promise<SessionSummary[]>>().mockResolvedValueOnce([top]).mockResolvedValue([top, loadedSub({ modifiedAt: now.toISOString() })]);
    const adapter = { sessions } as unknown as HostAdapter;
    const telemetry = { records: vi.fn(async (list: SessionSummary[]) => ({ records: list.map((s) => rec(s.id)), scanned: list.length, failed: 0 })) };
    const routes = createRoutes({
      adapter,
      telemetry,
      subagents: new StoredSubagents(app, data, quiet),
      log: quiet,
      settings: { get: () => ({ pricing: [], pricingSource: 'custom', sshUsageHosts: [] }) },
      paths: { appDataDir: app, dataDir: data },
      version: 't',
      startedAt: now.toISOString(),
    } as unknown as RouteDeps);
    const res = (await routes.get('GET /api/usage')!({ url: new URL('http://x/api/usage?range=today'), method: 'GET', body: async () => undefined })) as { data: UsageReport };

    expect(telemetry.records.mock.calls[0]![0].map((s) => s.id)).toEqual([ROOT, SUB]);
    expect(res.data.totals).toMatchObject({ calls: 2, cacheRead: 18_000 });
    expect(res.data.bySession.map((r) => r.label).sort()).toEqual(['Bug analysis', 'CSS auditor']);
    expect(res.data.byWorkspace).toEqual([expect.objectContaining({ key: '/work/app', calls: 2 })]);
  });
});
