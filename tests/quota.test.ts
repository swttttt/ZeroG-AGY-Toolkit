import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAttention } from '../src/core/attention';
import { analyzeBuckets, currentCycle, fitPace, groupModels, planQuota, recoveries } from '../src/core/quota';
import { HostAdapter, QUOTA_REFRESH_MS } from '../src/host/adapter';
import { createLogger } from '../src/server/logger';
import { accountHash, HEARTBEAT_MS, KEEP_DAYS, prune, QuotaHistory } from '../src/server/store/quota-history';
import { percent } from '../src/tray/state';
import { createFmt } from '../ui/src/lib/format';
import type { QuotaGroup, QuotaSnapshot } from '../src/shared/api';
import type { GenerationRecord } from '../src/telemetry/generations';
import { quotaNotices, quotaSeen } from '../src/shared/quota-notices';
import { zhCN } from '../ui/src/i18n/locales/zh-CN';
import { SESSION_ID, session } from './helpers';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-06T12:00:00Z');
const iso = (t: number) => new Date(t).toISOString();

const group = (remaining: number, resetTime?: string, window = '5h'): QuotaGroup => ({
  name: 'Gemini Models',
  description: 'Models within this group: Gemini 4 Neon, Orchestrator (Neon)',
  buckets: [{ id: `g-${window}`, label: window, window, remainingFraction: remaining, resetTime }],
});

/** Readings of one bucket at the given hours before NOW. */
const snaps = (points: [hoursAgo: number, remaining: number][], account = 'acct', key = 'Gemini Models|g-5h', window = '5h'): QuotaSnapshot[] =>
  points.map(([h, r]) => ({ at: iso(NOW - h * HOUR), account, samples: [{ key, group: 'Gemini Models', label: window, window, remaining: r }] }));

const record = (hoursAgo: number, tokens: number, modelLabel = 'Gemini 4 Neon (High)'): GenerationRecord => ({
  sessionId: SESSION_ID,
  ordinal: 0,
  stepIndex: 0,
  time: iso(NOW - hoursAgo * HOUR),
  model: 'm',
  modelLabel,
  input: tokens / 2,
  cacheRead: 0,
  output: tokens / 2,
  thinking: 0,
  contextUsed: 0,
  contextMax: 0,
  checkpointIndex: 0,
  retries: 0,
});

describe('quota analysis', () => {
  it('reads the model list from the group description', () => {
    expect(groupModels('Models within this group: Gemini 4 Neon, Orchestrator (Neon), Claude Opus 5.5')).toEqual(['Gemini 4 Neon', 'Orchestrator (Neon)', 'Claude Opus 5.5']);
    expect(groupModels(undefined)).toEqual([]);
  });

  it('starts the cycle after the last refill', () => {
    const pts: [number, number][] = [[0, 0.5], [1, 0.4], [2, 0.9], [3, 0.8]];
    expect(currentCycle(pts, 0)).toEqual([[2, 0.9], [3, 0.8]]);
  });

  it('fits a pace with a band and refuses too few or too close readings', () => {
    const pts: [number, number][] = [0, 1, 2, 3].map((h) => [h * HOUR, 1 - 0.1 * h]);
    const pace = fitPace(pts)!;
    expect(pace.perHour).toBeCloseTo(0.1, 6);
    expect(pace.low).toBeCloseTo(0.1, 6); // a perfect line has no spread
    expect(fitPace(pts.slice(0, 2))).toBeUndefined();
    expect(fitPace([[0, 1], [60_000, 0.99], [120_000, 0.98]])).toBeUndefined();
  });

  it('forecasts a run-out before the reset and the pace that would last', () => {
    const [b] = analyzeBuckets({
      groups: [group(0.4, iso(NOW + 3 * HOUR))],
      snapshots: snaps([[3, 0.7], [2, 0.6], [1, 0.5]]),
      account: 'acct',
      records: [],
      sessions: new Map(),
      now: NOW,
      lowAt: 0.2,
    });
    expect(b!.pace!.perHour).toBeCloseTo(0.1, 6);
    expect(b!.forecast!.beforeReset).toBe(false); // 0.4 at 0.1/h lasts 4 h; reset in 3 h
    expect(b!.forecast!.remainingAtReset).toBeCloseTo(0.1, 6);
    expect(b!.sustainablePerHour).toBeCloseTo(0.4 / 3, 6);

    const [fast] = analyzeBuckets({ groups: [group(0.4, iso(NOW + 5 * HOUR))], snapshots: snaps([[3, 0.7], [2, 0.6], [1, 0.5]]), account: 'acct', records: [], sessions: new Map(), now: NOW, lowAt: 0.2 });
    expect(fast!.forecast!.beforeReset).toBe(true);
    expect(Date.parse(fast!.forecast!.emptyAt!)).toBe(NOW + 4 * HOUR);
  });

  it('waits for enough readings before forecasting, longer for longer windows', () => {
    // Three hours of fast use: plenty for a 5-hour bucket, far too little to speak for a week.
    const weekly = group(0.6, iso(NOW + 5 * 24 * HOUR), 'weekly');
    const [w] = analyzeBuckets({ groups: [weekly], snapshots: snaps([[3, 0.9], [2, 0.8], [1, 0.7]], 'acct', 'Gemini Models|g-weekly', 'weekly'), account: 'acct', records: [], sessions: new Map(), now: NOW, lowAt: 0.2 });
    expect(w!.pace!.perHour).toBeCloseTo(0.1, 6);
    expect(w!.forecast).toBeUndefined();
    expect(w!.forecastIn).toBeCloseTo(168 * 0.15 - 3, 6);
    expect(planQuota([w!], 0.2, NOW).some((p) => p.key === 'quota.planRunOut')).toBe(false);
    // Twenty minutes of a 5-hour bucket, which waits for 45.
    const [s] = analyzeBuckets({ groups: [group(0.6, iso(NOW + 3 * HOUR))], snapshots: snaps([[1 / 3, 0.64], [0.25, 0.63], [1 / 6, 0.62]]), account: 'acct', records: [], sessions: new Map(), now: NOW, lowAt: 0.2 });
    expect(s!.forecast).toBeUndefined();
    expect(s!.forecastIn).toBeCloseTo(0.75 - 1 / 3, 6);
  });

  it('never mixes readings of another account', () => {
    const [b] = analyzeBuckets({ groups: [group(0.4)], snapshots: snaps([[3, 0.7], [2, 0.6], [1, 0.5]], 'other'), account: 'acct', records: [], sessions: new Map(), now: NOW, lowAt: 0.2 });
    expect(b!.observed).toBe(1);
    expect(b!.pace).toBeUndefined();
  });

  it('measures tokens per percent from the group models only, and budgets weekly buckets', () => {
    const weekly = { ...group(0.6, iso(NOW + 3 * 24 * HOUR), 'weekly') };
    const [b] = analyzeBuckets({
      groups: [weekly],
      snapshots: snaps([[3, 0.7], [2, 0.65], [1, 0.62]], 'acct', 'Gemini Models|g-weekly', 'weekly'),
      account: 'acct',
      records: [record(2.5, 100_000), record(0.5, 100_000), record(1, 500_000, 'Claude Opus 5.5'), record(10, 900_000)],
      sessions: new Map([[SESSION_ID, session()]]),
      now: NOW,
      lowAt: 0.2,
    });
    expect(b!.efficiency!.consumed).toBeCloseTo(0.1, 6);
    expect(b!.efficiency!.tokens).toBe(200_000);
    expect(b!.efficiency!.tokensPerPct).toBeCloseTo(20_000, 3);
    expect(b!.budget!.days).toBeCloseTo(3, 6);
    expect(b!.budget!.perDay).toBeCloseTo(0.2, 6);
    expect(b!.budget!.tokensPerDay).toBeCloseTo(400_000, 0);
  });

  it('lists refills newest first', () => {
    const r = recoveries(snaps([[5, 0.3], [4, 0.1], [3, 1], [2, 0.8], [1, 0.95]]), 'acct');
    expect(r.map((x) => [x.from, x.to])).toEqual([[0.8, 0.95], [0.1, 1]]);
  });

  it('only plans with keys the dictionary has, warnings first', () => {
    const buckets = analyzeBuckets({ groups: [group(0.4, iso(NOW + 5 * HOUR)), { name: 'Claude', buckets: [{ id: 'c', label: 'w', window: 'weekly', remainingFraction: 0.9, resetTime: iso(NOW + 12 * HOUR) }] }, { name: 'Low', buckets: [{ id: 'l', label: '5h', window: '5h', remainingFraction: 0.1 }] }], snapshots: snaps([[3, 0.7], [2, 0.6], [1, 0.5]]), account: 'acct', records: [], sessions: new Map(), now: NOW, lowAt: 0.2 });
    const plan = planQuota(buckets, 0.2, NOW);
    expect(plan[0]!.severity).toBe('warn');
    expect(plan.map((p) => p.key)).toEqual(expect.arrayContaining(['quota.planRunOut', 'quota.planSwitch', 'quota.planLowNoReset', 'quota.planUseIt', 'quota.planBudget']));
    const dict = zhCN.quota as Record<string, string>;
    for (const p of plan) expect(dict[p.key.split('.')[1]!], p.key).toBeTypeOf('string');
  });
});

describe('quota history store', () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('stores readings with an account hash, never the address, and skips repeats inside the heartbeat', async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerog-quota-'));
    const h = new QuotaHistory(dir);
    await h.load();
    const email = 'someone@example.com';
    expect(h.record([group(0.9, iso(NOW + HOUR))], email, NOW)).toBe(true);
    expect(h.record([group(0.9, iso(NOW + HOUR + 500))], email, NOW + 5 * 60_000)).toBe(false);
    expect(h.record([group(0.9, iso(NOW + HOUR))], email, NOW + HEARTBEAT_MS + 1)).toBe(true);
    expect(h.record([group(0.8, iso(NOW + HOUR))], email, NOW + HEARTBEAT_MS + 10_000)).toBe(true); // burst: replaces the last
    expect(h.list()).toHaveLength(2);
    await h.flush();
    const text = await readFile(join(dir, 'quota-history.json'), 'utf8');
    expect(text).not.toContain('example.com');
    expect(text).toContain(accountHash(email)!);
    const again = new QuotaHistory(dir);
    await again.load();
    expect(again.list().map((s) => s.samples[0]!.remaining)).toEqual([0.9, 0.8]);
  });

  it('treats a full bucket with a rolling reset time as the same reading', async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerog-quota-'));
    const h = new QuotaHistory(dir);
    await h.load();
    expect(h.record([group(1, iso(NOW + 5 * HOUR))], undefined, NOW)).toBe(true);
    expect(h.record([group(1, iso(NOW + 5 * HOUR + 5 * 60_000))], undefined, NOW + 5 * 60_000)).toBe(false);
  });

  it('thins old readings to one an hour and drops the oldest', () => {
    const old = NOW - 10 * 24 * HOUR;
    const list: QuotaSnapshot[] = [
      { at: iso(NOW - (KEEP_DAYS + 1) * 24 * HOUR), samples: [] },
      { at: iso(old), samples: [] },
      { at: iso(old + 10 * 60_000), samples: [] },
      { at: iso(old + HOUR), samples: [] },
      { at: iso(NOW - HOUR), samples: [] },
      { at: iso(NOW - HOUR + 60_000), samples: [] },
    ];
    expect(prune(list, NOW).map((s) => s.at)).toEqual([iso(old + 10 * 60_000), iso(old + HOUR), iso(NOW - HOUR), iso(NOW - HOUR + 60_000)]);
  });
});

describe('quota notices and attention', () => {
  const host = (remaining: number, email = 'a@b.c') => ({ connection: { connected: true } as never, account: { email } as never, quota: [group(remaining)], models: [], sidecars: [], fetchedAt: '' });
  const alerts = { lowAt: 0.2, notifyRecovered: true };

  it('notifies once when a bucket crosses the threshold and when it is refilled', () => {
    expect(quotaNotices(null, quotaSeen(host(0.1)), alerts)).toEqual([]);
    expect(quotaNotices(quotaSeen(host(0.3)), quotaSeen(host(0.2)), alerts).map((n) => n.kind)).toEqual(['low']);
    expect(quotaNotices(quotaSeen(host(0.2)), quotaSeen(host(0.15)), alerts)).toEqual([]);
    expect(quotaNotices(quotaSeen(host(0.1)), quotaSeen(host(1)), alerts).map((n) => n.kind)).toEqual(['recovered']);
    expect(quotaNotices(quotaSeen(host(0.1)), quotaSeen(host(1)), { ...alerts, notifyRecovered: false })).toEqual([]);
    expect(quotaNotices(quotaSeen(host(0.3)), quotaSeen(host(0.1, 'other@b.c')), alerts)).toEqual([]);
  });

  it('uses the user threshold and adds pace warnings as estimates', () => {
    const quota = [group(0.25, iso(NOW + 5 * HOUR))];
    const base = { connected: true, agents: [], contexts: [], insights: [] };
    expect(buildAttention({ ...base, quota })).toEqual([]);
    expect(buildAttention({ ...base, quota, quotaLowAt: 0.3 }).map((i) => i.key)).toEqual(['attention.quotaLow']);
    const forecasts = analyzeBuckets({ groups: quota, snapshots: snaps([[3, 0.55], [2, 0.45], [1, 0.35]]), account: 'acct', records: [], sessions: new Map(), now: NOW, lowAt: 0.2 });
    const [item] = buildAttention({ ...base, quota, quotaForecasts: forecasts });
    expect(item).toMatchObject({ key: 'attention.quotaRunOut', tier: 'estimated', severity: 'notice' });
  });
});

describe('reading the quota from Antigravity', () => {
  const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {} });
  const summary = (remainingFraction: number) => ({ response: { groups: [{ displayName: 'Gemini Models', buckets: [{ bucketId: 'gemini-5h', window: '5h', remainingFraction }] }] } });

  /** A language server whose cached quota is `cached` until a forceRefresh fetches `fresh`. */
  function host(opts: { cached: number; fresh: number; refreshFails?: boolean }) {
    const bodies: unknown[] = [];
    let cached = opts.cached;
    const fetchImpl = (async (_url: string | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { forceRefresh?: boolean };
      bodies.push(body);
      if (body.forceRefresh) {
        if (opts.refreshFails) return new Response('{"code":"unavailable"}', { status: 503 });
        cached = opts.fresh;
      }
      return new Response(JSON.stringify(summary(cached)));
    }) as typeof fetch;
    const adapter = new HostAdapter({ appDataDir: '/none', configDir: '/none', dataDir: '/none' }, quiet, { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5', ANTIGRAVITY_CSRF_TOKEN: 'token-123' }, fetchImpl);
    const fivehour = async () => (await adapter.quota())[0]!.buckets[0]!.remainingFraction;
    return { bodies, fivehour };
  }

  it('asks for a fresh reading at most once a minute, the cached one in between', async () => {
    const h = host({ cached: 1, fresh: 0.995 });
    const t0 = Date.now();
    expect(await h.fivehour()).toBe(0.995);
    expect(await h.fivehour()).toBe(0.995);
    expect(h.bodies).toEqual([{ forceRefresh: true }, {}]);
    const realNow = Date.now;
    Date.now = () => t0 + QUOTA_REFRESH_MS + 1;
    try {
      await h.fivehour();
    } finally {
      Date.now = realNow;
    }
    expect(h.bodies.at(-1)).toEqual({ forceRefresh: true });
  });

  it('falls back to the cached reading when the refresh fails', async () => {
    const h = host({ cached: 0.98, fresh: 0.5, refreshFails: true });
    expect(await h.fivehour()).toBe(0.98);
    expect(h.bodies).toEqual([{ forceRefresh: true }, {}]);
  });

  it('never shows a used window as 100%', () => {
    const fmt = createFmt('en');
    expect(fmt.pct(0.99504)).toBe('99.5%');
    expect(fmt.pct(0.99996)).toBe('99.9%');
    expect(fmt.pct(0.9994)).toBe('99.9%');
    expect(fmt.pct(1)).toBe('100%');
    expect(fmt.pct(0.6911964)).toBe('69.1%');
    expect(percent(0.99504)).toBe(99);
    expect(percent(0.999)).toBe(99);
    expect(percent(1)).toBe(100);
    expect(percent(0.6911964)).toBe(69);
  });
});
