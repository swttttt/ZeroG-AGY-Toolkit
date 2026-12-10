import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/server/logger';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import { UsageService, type UsageServiceDeps } from '../src/server/services/usage';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { Settings, SessionSummary, UsageReport, UsageRequestsResponse } from '../src/shared/api';
import type { GenerationRecord } from '../src/telemetry/generations';
import { StoredSubagents } from '../src/telemetry/subagents';
import { session } from './helpers';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const DAY = 86_400_000;
const idOf = (n: number) => `${n.toString(16).padStart(8, '0')}-2222-4333-8444-555555555555`;

afterEach(() => {
  vi.useRealTimers();
});

/** Conversations last changed `ages` days ago, each with a few calls just before that. */
function fixture(ages: number[]) {
  const now = Date.now();
  const sessions: SessionSummary[] = ages.map((age, i) =>
    session({ id: idOf(i + 1), title: `S${i + 1}`, modifiedAt: new Date(now - age * DAY).toISOString(), createdAt: new Date(now - age * DAY - 3_600_000).toISOString(), workspaces: [`/w/${i % 2}`] }),
  );
  const calls = new Map<string, GenerationRecord[]>();
  for (const [i, s] of sessions.entries()) {
    const end = Date.parse(s.modifiedAt!);
    calls.set(
      s.id,
      Array.from({ length: 3 }, (_, k) => ({ sessionId: s.id, ordinal: k, stepIndex: k, time: new Date(end - (3 - k) * 60_000).toISOString(), model: 'gemini-test-pro', input: 1000 * (i + 1), cacheRead: 0, output: 100, thinking: 0, contextUsed: 0, contextMax: 0, checkpointIndex: 0, retries: 0 })),
    );
  }
  const records = vi.fn(async (list: SessionSummary[]) => ({ records: list.flatMap((s) => calls.get(s.id) ?? []), scanned: list.length, failed: 0 }));
  return { now, sessions, calls, records };
}

function service(f: ReturnType<typeof fixture>, over: Partial<UsageServiceDeps> & { settings?: () => Settings } = {}) {
  let settings: Settings = { ...DEFAULT_SETTINGS, includeCliUsage: false };
  const deps: UsageServiceDeps = {
    adapter: { sessions: async () => f.sessions },
    telemetry: { records: f.records },
    subagents: { complete: async (list) => ({ sessions: [...list], unnamed: new Set<string>() }), ask: () => false },
    settings: { get: over.settings ?? (() => settings) },
    log: quiet,
    sessions: async () => f.sessions,
    ...over,
  } as UsageServiceDeps;
  return { usage: new UsageService(deps), set: (patch: Partial<Settings>) => (settings = { ...settings, ...patch }) };
}

describe('one reading of usage for every view', () => {
  it('reads the calls once for every range up to a month, and cuts each range from it', async () => {
    const f = fixture([0.1, 2, 6, 12, 20, 60]);
    const { usage } = service(f);
    const [today, week, quota, month] = await Promise.all([usage.view(f.now - DAY), usage.view(f.now - 7 * DAY), usage.local(f.now - 8 * DAY), usage.view(f.now - 30 * DAY)]);
    expect(f.records).toHaveBeenCalledTimes(1);
    // Each range scans the conversations changed in it, as when each read its own.
    expect([today.scanned, week.scanned, quota.scanned, month.scanned]).toEqual([1, 3, 3, 5]);
    expect(new Set(week.records.map((r) => r.sessionId)).size).toBe(3);
    expect(quota.records).toHaveLength(9);
    expect(quota.list).toHaveLength(6);
    expect(month.rows).toHaveLength(15);
    expect(month.rowOf(month.records[0]!)).toBe(month.rows.find((r) => r.sessionId === month.records[0]!.sessionId && r.ordinal === month.records[0]!.ordinal));
  });

  it('reads a longer look back once and serves shorter ones from it while it is current', async () => {
    const f = fixture([1, 50, 400]);
    const { usage } = service(f);
    const all = await usage.view(-Infinity);
    expect(all.records).toHaveLength(9);
    const week = await usage.view(f.now - 7 * DAY);
    expect(f.records).toHaveBeenCalledTimes(1);
    expect(week.records.map((r) => r.sessionId)).toEqual([idOf(1), idOf(1), idOf(1)]);
    expect(week.scanned).toBe(1);
  });

  it('shows new calls once its reading is older than the cache window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const f = fixture([0.1]);
    const { usage } = service(f, { ttlMs: 20_000 });
    expect((await usage.view(f.now - DAY)).records).toHaveLength(3);
    f.calls.get(idOf(1))!.push({ ...f.calls.get(idOf(1))![0]!, ordinal: 9, time: new Date().toISOString() });
    vi.advanceTimersByTime(10_000);
    expect((await usage.view(f.now - DAY)).records).toHaveLength(3);
    vi.advanceTimersByTime(10_001);
    expect((await usage.view(f.now - DAY)).records).toHaveLength(4);
    expect(f.records).toHaveBeenCalledTimes(2);
  });

  it('reads again at once after a settings change that alters the result', async () => {
    const f = fixture([0.1, 3]);
    const collect = vi.fn(async () => ({ records: [], sessions: [], filesScanned: 0 }));
    const remoteUsage = vi.fn(async (_hosts: readonly string[], _local: readonly SessionSummary[]) => ({ records: [], sessions: [], names: new Map<string, string>() }));
    const { usage, set } = service(f, { cliUsage: { collect }, sshRemote: { remoteUsage } as never });
    const first = await usage.view(f.now - 7 * DAY);
    expect(first.rows[0]!.costUsd).toBeUndefined();
    set({ pricingSource: 'custom', pricing: [{ pattern: 'gemini-test-pro', inputPerMTok: 1, outputPerMTok: 10, cacheReadPerMTok: 0.1 }] } as Partial<Settings>);
    const priced = await usage.view(f.now - 7 * DAY);
    expect(priced.rows[0]!.costUsd).toBeGreaterThan(0);
    expect(collect).not.toHaveBeenCalled();
    set({ includeCliUsage: true });
    await usage.view(f.now - 7 * DAY);
    expect(collect).toHaveBeenCalledTimes(1);
    set({ sshUsageHosts: ['dev-box'] });
    await usage.view(f.now - 7 * DAY);
    expect(remoteUsage).toHaveBeenCalledTimes(1);
    expect(remoteUsage.mock.calls[0]![0]).toEqual(['dev-box']);
    // The host's own calls did not change: they were read once.
    expect(f.records).toHaveBeenCalledTimes(1);
  });

  it('reads the shared folder again when the folder changes, and on request', async () => {
    const f = fixture([0.1]);
    const remote = vi.fn(async () => ({ records: [], sessions: [], names: new Map<string, string>() }));
    let dir = '';
    const share = { get enabled() { return dir !== ''; }, remote, deviceId: async () => 'abcdefabcdef', deviceName: () => 'Desk' };
    const { usage, set } = service(f, { share: share as never });
    await usage.view(f.now - DAY);
    expect(remote).not.toHaveBeenCalled();
    dir = 'D:/share';
    set({ shareDir: dir });
    await usage.view(f.now - DAY);
    expect(remote).toHaveBeenCalledTimes(1);
    await usage.view(f.now - DAY);
    expect(remote).toHaveBeenCalledTimes(1);
    usage.invalidate();
    await usage.view(f.now - DAY);
    expect(remote).toHaveBeenCalledTimes(2);
    expect(f.records).toHaveBeenCalledTimes(2);
  });

  it('starts a new reading after a switch of account', async () => {
    const f = fixture([0.1]);
    const events = [{ at: new Date(f.now - DAY).toISOString(), kind: 'seen', account: 'aaaaaaaaaaaa' }];
    const { usage } = service(f, { accounts: { history: (limit?: number) => events.slice(-1 * (limit ?? 1000)).reverse() } as never });
    await usage.view(f.now - DAY);
    await usage.view(f.now - DAY);
    expect(f.records).toHaveBeenCalledTimes(1);
    events.push({ at: new Date().toISOString(), kind: 'switch', account: 'bbbbbbbbbbbb' });
    const after = await usage.view(f.now - DAY);
    expect(after.accounts).toBeDefined();
    // Only the part that depends on accounts is read again.
    expect(f.records).toHaveBeenCalledTimes(1);
  });

  it('does not keep a failed reading', async () => {
    const f = fixture([0.1]);
    f.records.mockRejectedValueOnce(new Error('host busy'));
    const { usage } = service(f);
    await expect(usage.view(f.now - DAY)).rejects.toThrow('host busy');
    await expect(usage.view(f.now - DAY)).resolves.toHaveProperty('records');
    expect(f.records).toHaveBeenCalledTimes(2);
  });
});

describe('the usage routes over the shared reading', () => {
  function routes(f: ReturnType<typeof fixture>) {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-usage-cache-'));
    const settings = { get: () => ({ ...DEFAULT_SETTINGS, includeCliUsage: false }), subscribe: () => () => {} };
    const adapter = { mode: 'sidecar', sessions: async () => f.sessions, connection: async () => ({ connected: true }), account: async () => null, authStatus: async () => null, quota: async () => null, models: async () => [], sidecars: async () => [] };
    const table = createRoutes({ adapter, telemetry: { records: f.records, metadata: async () => null }, subagents: new StoredSubagents(dir, dir, quiet), settings, log: quiet, paths: { appDataDir: dir, dataDir: dir }, version: 't', startedAt: new Date().toISOString(), actions: {} } as unknown as RouteDeps);
    return async <T>(path: string) => (await table.get(`GET ${path.split('?')[0]}`)!({ url: new URL(`http://127.0.0.1${path}`), method: 'GET', body: async () => undefined })) as { data: T };
  }

  it('answer the page, the request list and the window together from one read', async () => {
    const f = fixture([0.1, 2, 6, 12, 20]);
    const get = routes(f);
    const [today, week, month, list] = await Promise.all([
      get<UsageReport>('/api/usage?range=today'),
      get<UsageReport>('/api/usage?range=7d'),
      get<UsageReport>('/api/usage?range=30d'),
      get<UsageRequestsResponse>('/api/usage/requests?range=30d'),
    ]);
    expect(f.records).toHaveBeenCalledTimes(1);
    expect(month.data.totals.calls).toBe(15);
    expect(list.data.total).toBe(15);
    expect(week.data.totals.calls).toBeLessThan(month.data.totals.calls);
    expect(today.data.range).toBe('today');
  });

  it('give one conversation’s year from the same reading, with the same figures as its row in the full report', async () => {
    const f = fixture([0.1, 2, 40, 200]);
    const get = routes(f);
    const full = await get<UsageReport>('/api/usage?days=365');
    for (const s of f.sessions) {
      const one = await get<UsageReport>(`/api/usage?days=365&session=${s.id}`);
      expect(one.data.totals.calls).toBe(3);
      expect(one.data.bySession).toEqual([full.data.bySession.find((x) => x.key === s.id)]);
      expect(one.data.sessionTitle).toBe(s.title);
    }
    expect(f.records).toHaveBeenCalledTimes(1);
  });
});
