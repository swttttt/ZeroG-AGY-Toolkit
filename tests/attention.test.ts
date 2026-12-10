import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { HttpError } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import { accountHash } from '../src/server/store/quota-history';
import type { AttentionResponse, QuotaGroup, QuotaReport, QuotaSnapshot, SessionSummary } from '../src/shared/api';
import { StoredSubagents } from '../src/telemetry/subagents';
import { metadata, session } from './helpers';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const HOUR = 3_600_000;
const RUNNING = 'aaaaaaaa-2222-4333-8444-555555555555';
const EMAIL = 'dev@example.com';

function setup(o: { connected?: boolean; quota?: QuotaGroup[] | null; sessions?: () => Promise<SessionSummary[]> } = {}) {
  const now = Date.now();
  const quota: QuotaGroup[] = [
    {
      name: 'Gemini',
      description: '',
      buckets: [
        // Below the 20% threshold: a warning from the live value alone.
        { id: 'a', label: '5h', window: '5h', remainingFraction: 0.1, resetTime: new Date(now + HOUR).toISOString() },
        // Above it, but going down 20 points an hour with four hours to the reset.
        { id: 'b', label: 'Pro', window: '5h', remainingFraction: 0.6, resetTime: new Date(now + 4 * HOUR).toISOString() },
      ],
    },
  ];
  const history: QuotaSnapshot[] = Array.from({ length: 9 }, (_, i) => ({
    at: new Date(now - (8 - i) * 15 * 60_000).toISOString(),
    account: accountHash(EMAIL),
    samples: [
      { key: 'Gemini|a', group: 'Gemini', label: '5h', window: '5h', remaining: 0.3 - i * 0.02 },
      { key: 'Gemini|b', group: 'Gemini', label: 'Pro', window: '5h', remaining: 1 - i * 0.05 },
    ],
  })) as QuotaSnapshot[];
  const list = [session({ id: RUNNING, title: 'Busy agent', running: true, status: 'CASCADE_RUN_STATUS_RUNNING', stepCount: 40, modifiedAt: new Date(now).toISOString() }), session({ modifiedAt: new Date(now - 2 * HOUR).toISOString() })];
  const adapter = {
    mode: 'sidecar',
    sessions: o.sessions ?? (async () => list),
    connection: async () => (o.connected === false ? { connected: false, error: 'not running' } : { connected: true }),
    account: async () => ({ email: EMAIL, name: 'Dev' }),
    authStatus: async () => null,
    quota: async () => (o.quota === undefined ? quota : o.quota),
    models: async () => [],
    sidecars: async () => [],
    steps: async () => [],
  };
  const telemetry = {
    records: vi.fn(async () => ({ records: [], scanned: 0, failed: 0 })),
    // 95% of the window used: a critical context.
    metadata: vi.fn(async () => ({ metadata: metadata([{ step: 39, input: 10, used: 950_000, max: 1_000_000 }]), stepTimes: new Map<number, string>() })),
  };
  const dir = mkdtempSync(join(tmpdir(), 'zerog-attention-'));
  const settings = { get: () => ({ ...DEFAULT_SETTINGS, includeCliUsage: false }), subscribe: () => () => {} };
  const routes = createRoutes({
    adapter,
    telemetry,
    subagents: new StoredSubagents(dir, dir, quiet),
    settings,
    log: quiet,
    paths: { appDataDir: dir, dataDir: dir },
    version: 't',
    startedAt: new Date().toISOString(),
    quotaHistory: { list: () => history, record: () => {} },
    actions: {},
  } as unknown as RouteDeps);
  const get = async <T>(path: string) => ((await routes.get(`GET ${path.split('?')[0]}`)!({ url: new URL(`http://127.0.0.1${path}`), method: 'GET', body: async () => undefined })) as { data: T }).data;
  return { get, telemetry };
}

describe('the attention list', () => {
  it('lists low quota, a forecast run-out, a full context and running agents', async () => {
    const { get } = setup();
    const data = await get<AttentionResponse>('/api/attention');
    const ids = data.items.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['quota:Gemini:a', 'quota-runout:Gemini|b', `context:${RUNNING}`, 'running']));
    expect(data.items.find((i) => i.id === 'quota-runout:Gemini|b')).toMatchObject({ severity: 'notice', tier: 'estimated' });
    expect(data.items.find((i) => i.id === `context:${RUNNING}`)).toMatchObject({ severity: 'critical' });
    expect(data.skipped).toEqual([]);
  });

  it('reads a running conversation’s context once for callers a moment apart', async () => {
    const { get, telemetry } = setup();
    await get<AttentionResponse>('/api/attention');
    await get<AttentionResponse>('/api/attention');
    expect(telemetry.metadata).toHaveBeenCalledTimes(1);
  });

  it('says what it could not read instead of failing', async () => {
    const { get, telemetry } = setup({
      sessions: async () => {
        throw new Error('host busy');
      },
    });
    const data = await get<AttentionResponse>('/api/attention');
    expect(data.skipped).toContain('sessions');
    expect(data.items.map((i) => i.id)).toContain('quota:Gemini:a');
    expect(telemetry.metadata).not.toHaveBeenCalled();
  });

  it('shows only that Antigravity is not running when it is not', async () => {
    const { get, telemetry } = setup({ connected: false });
    const data = await get<AttentionResponse>('/api/attention');
    expect(data.items.map((i) => i.id)).toEqual(['host-offline']);
    expect(telemetry.records).not.toHaveBeenCalled();
  });
});

describe('the quota report', () => {
  it('gives every bucket with its pace, history and plan', async () => {
    const { get } = setup();
    const data = await get<QuotaReport>('/api/quota?days=1');
    expect(data.buckets.map((b) => b.key)).toEqual(['Gemini|a', 'Gemini|b']);
    expect(data.buckets[1]!.forecast?.beforeReset).toBe(true);
    expect(data.history.find((h) => h.key === 'Gemini|b')!.points).toHaveLength(10);
    expect(data.tracking.count).toBe(9);
    expect(data.plan).toBeDefined();
  });

  it('answers 503 without Antigravity and 502 without quota, and checks its range', async () => {
    await expect(setup({ connected: false }).get('/api/quota')).rejects.toMatchObject({ status: 503, code: 'host_unreachable' } satisfies Partial<HttpError>);
    await expect(setup({ quota: null }).get('/api/quota')).rejects.toMatchObject({ status: 502, code: 'host_no_quota' });
    await expect(setup().get('/api/quota?days=90')).rejects.toMatchObject({ status: 400, code: 'bad_param' });
  });
});
