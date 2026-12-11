import { describe, expect, it } from 'vitest';
import { aggregateUsage } from '../src/core/usage';
import { MAX_CUSTOM_DAYS, parseLocalDate, quotaCycles, resolveUsageRange, UsageRangeError } from '../src/core/usage-range';
import { accountTimeline, buildRequests, CACHE_DROP, hasFlag, matchesFilters, sortRequests, usageFacets } from '../src/core/usage-requests';
import type { AccountEvent, PriceRule, UsageQuotaCycle } from '../src/shared/api';
import type { GenerationRecord } from '../src/telemetry/generations';
import { SESSION_ID, session } from './helpers';

// Saturday 6 December 2026, 15:00 local time.
const now = new Date(2026, 11, 6, 15, 0, 0);
const local = (d: number, h = 0, m = 0, month = 11) => new Date(2026, month, d, h, m);
const none = { cycles: [] as UsageQuotaCycle[] };

const resolve = (q: Parameters<typeof resolveUsageRange>[0], ctx: Parameters<typeof resolveUsageRange>[2] = none) => resolveUsageRange(q, now, ctx);
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof UsageRangeError ? error.code : 'other';
  }
  return 'none';
};

describe('usage ranges', () => {
  it('resolves the calendar presets in local time', () => {
    expect(resolve({ range: 'today' })).toEqual({ range: 'today', from: local(6), to: now });
    expect(resolve({ range: '24h' }).from).toEqual(local(5, 15));
    expect(resolve({ range: 'yesterday' })).toEqual({ range: 'yesterday', from: local(5), to: new Date(local(6).getTime() - 1) });
    // Weeks start on Monday: 30 November.
    expect(resolve({ range: 'week' }).from).toEqual(local(30, 0, 0, 10));
    expect(resolve({ range: 'month' }).from).toEqual(local(1));
    expect(resolve({ range: '7d' }).from).toEqual(local(30, 0, 0, 10));
    expect(resolve({ range: '30d' }).from).toEqual(local(7, 0, 0, 10));
    expect(resolve({}).range).toBe('30d');
  });

  it('keeps the old days=N form', () => {
    expect(resolve({ days: '30' })).toEqual(resolve({ range: '30d' }));
    expect(resolve({ days: '90' })).toEqual(resolve({ range: '90d' }));
    expect(resolve({ days: '14' })).toMatchObject({ range: 'custom', from: local(23, 0, 0, 10) });
    expect(code(() => resolve({ days: '0' }))).toBe('bad_param');
    expect(code(() => resolve({ days: '1.5' }))).toBe('bad_param');
  });

  it('"all" starts on the day of the first call on record', () => {
    expect(resolve({ range: 'all' }, { cycles: [], earliest: local(3, 17, 30, 9) }).from).toEqual(local(3, 0, 0, 9));
    expect(resolve({ range: 'all' }).from).toEqual(resolve({ range: '30d' }).from);
  });

  it('custom ranges include the whole last day, stop at now and are bounded', () => {
    expect(resolve({ range: 'custom', from: '2026-12-01', to: '2026-12-03' })).toEqual({ range: 'custom', from: local(1), to: new Date(local(4).getTime() - 1) });
    expect(resolve({ range: 'custom', from: '2026-12-05', to: '2026-12-20' }).to).toEqual(now);
    expect(resolve({ range: 'custom', from: '2026-12-02' }).to).toEqual(new Date(local(3).getTime() - 1));
    expect(code(() => resolve({ range: 'custom', from: '2026-12-03', to: '2026-12-01' }))).toBe('bad_param');
    expect(code(() => resolve({ range: 'custom', from: '2026-12-07', to: '2026-12-08' }))).toBe('bad_param');
    expect(code(() => resolve({ range: 'custom', from: '2026-02-30', to: '2026-03-01' }))).toBe('bad_param');
    expect(code(() => resolve({ range: 'custom', from: '2024-01-01', to: '2026-12-01' }))).toBe('bad_param');
    expect(code(() => resolve({ range: 'fortnight' }))).toBe('bad_param');
    expect(MAX_CUSTOM_DAYS).toBeGreaterThanOrEqual(731);
  });

  it('parses only real calendar dates', () => {
    expect(parseLocalDate('2026-12-06')).toEqual(local(6));
    expect(parseLocalDate('2026-13-01')).toBeNull();
    expect(parseLocalDate('6/12/2026')).toBeNull();
  });

  it('quota cycles start one window before the reset Antigravity reports', () => {
    const hours = { '5h': 5, weekly: 168 };
    const cycles = quotaCycles(
      [
        { window: 'weekly', resetTime: '2026-12-13T03:00:00Z' },
        { window: 'weekly', resetTime: '2026-12-12T03:00:00Z' }, // another group resets sooner: that cycle wins
        { window: '5h', resetTime: '2026-12-06T09:00:00Z' },
        { window: '5h' }, // full bucket, no reset reported
        { window: 'monthly', resetTime: '2026-12-31T00:00:00Z' }, // unknown length
        { window: 'weekly', resetTime: '2026-12-01T00:00:00Z' }, // already past
      ],
      hours,
      new Date('2026-12-06T07:00:00Z'),
    );
    expect(cycles).toEqual([
      { window: 'weekly', start: '2026-12-05T03:00:00.000Z', reset: '2026-12-12T03:00:00.000Z' },
      { window: '5h', start: '2026-12-06T04:00:00.000Z', reset: '2026-12-06T09:00:00.000Z' },
    ]);
    expect(resolve({ range: 'quota-weekly' }, { cycles })).toEqual({ range: 'quota-weekly', from: new Date('2026-12-05T03:00:00Z'), to: now });
    expect(code(() => resolve({ range: 'quota-5h' }, { cycles: cycles.slice(0, 1) }))).toBe('no_quota_cycle');
  });
});

function rec(o: Partial<GenerationRecord>): GenerationRecord {
  return { sessionId: SESSION_ID, ordinal: 0, stepIndex: 0, model: 'gemini-test-pro', input: 0, cacheRead: 0, output: 0, thinking: 0, contextUsed: 0, contextMax: 0, checkpointIndex: 0, retries: 0, ...o };
}
const sessions = new Map([[SESSION_ID, session()]]);
const iso = (d: number, h: number, m = 0) => local(d, h, m).toISOString();

describe('per-call rows', () => {
  const records = [
    rec({ ordinal: 0, time: iso(6, 9), input: 2000, cacheRead: 18000, checkpointIndex: 1 }),
    // Cache fell from 90 % to 5 % on a 20k prompt, with no compaction: a cache drop.
    rec({ ordinal: 1, time: iso(6, 9, 5), input: 19000, cacheRead: 1000, checkpointIndex: 1, retries: 2 }),
    // Checkpoint rose: a compaction, which empties the cache by design — not a cache drop.
    rec({ ordinal: 2, time: iso(6, 9, 10), input: 20000, cacheRead: 0, checkpointIndex: 2 }),
    rec({ ordinal: 3, time: iso(6, 9, 15), input: 1000, cacheRead: 19000, checkpointIndex: 2, ttftMs: 900 }),
    // A small prompt never counts as a cache drop.
    rec({ ordinal: 4, time: iso(6, 9, 20), input: 900, cacheRead: 0, checkpointIndex: 2, ttftMs: 4000 }),
  ];

  it('flags retries, cache drops and compactions from the previous call of the conversation', () => {
    const rows = buildRequests(records, sessions, { pricing: [] });
    const by = new Map(rows.map((r) => [r.ordinal, r]));
    expect(by.get(0)).toMatchObject({ compaction: false, cacheDrop: false, cacheHit: 0.9 });
    expect(by.get(1)).toMatchObject({ cacheDrop: true, compaction: false, prevCacheHit: 0.9, retries: 2 });
    expect(by.get(2)).toMatchObject({ compaction: true, cacheDrop: false });
    expect(by.get(4)!.cacheDrop).toBe(false);
    expect(900 + 0).toBeLessThan(CACHE_DROP.minPrompt);
    expect(rows.filter((r) => hasFlag(r, 'retried')).map((r) => r.ordinal)).toEqual([1]);
    expect(sortRequests([...rows], 'ttft').map((r) => r.ordinal).slice(0, 2)).toEqual([4, 3]);
    expect(sortRequests([...rows], 'time')[0]!.ordinal).toBe(4);
  });

  it('prices each call and marks times taken from the conversation', () => {
    const pricing: PriceRule[] = [{ pattern: '*-pro', inputPerMTok: 1, outputPerMTok: 1, cacheReadPerMTok: 0 }];
    const [row] = buildRequests([rec({ input: 1_000_000 })], new Map([[SESSION_ID, session({ modifiedAt: iso(5, 8) })]]), { pricing });
    expect(row).toMatchObject({ costUsd: 1, timeFromSession: true, time: iso(5, 8) });
  });

  it('attributes calls to the account signed in at the time, and to nobody outside the log', () => {
    const events: AccountEvent[] = [
      { at: iso(6, 9, 2), kind: 'first-seen', account: 'aaaaaaaaaaaa' },
      { at: iso(6, 9, 12), kind: 'switched', account: 'bbbbbbbbbbbb', detail: 'aaaaaaaaaaaa' },
      { at: iso(6, 9, 18), kind: 'signed-out', account: 'bbbbbbbbbbbb' },
      { at: iso(6, 8), kind: 'quota-empty', account: 'cccccccccccc' }, // not a sign-in change
    ];
    const tl = accountTimeline(events);
    expect(tl.since).toBe(Date.parse(iso(6, 9, 2)));
    const rows = buildRequests(records, sessions, { pricing: [], accounts: tl });
    expect(rows.map((r) => r.account)).toEqual([undefined, 'aaaaaaaaaaaa', 'aaaaaaaaaaaa', 'bbbbbbbbbbbb', undefined]);
    expect(rows.filter((r) => matchesFilters(r, { account: '' })).map((r) => r.ordinal)).toEqual([0, 4]);
  });

  it('filters combine, and each facet is counted without its own filter', () => {
    const other = '22222222-2222-4222-8222-222222222222';
    const map = new Map([
      [SESSION_ID, session({ workspaces: ['/w/a'] })],
      [other, session({ id: other, workspaces: [] })],
    ]);
    const rows = buildRequests(
      [rec({ time: iso(6, 9), model: 'm1', input: 10 }), rec({ ordinal: 1, time: iso(6, 10), model: 'm2', input: 20 }), rec({ sessionId: other, time: iso(6, 11), model: 'm1', input: 40 })],
      map,
      { pricing: [] },
    );
    expect(rows.filter((r) => matchesFilters(r, { model: 'm1', workspace: '/w/a' }))).toHaveLength(1);
    expect(rows.filter((r) => matchesFilters(r, { workspace: '' }))).toHaveLength(1);
    expect(rows.filter((r) => matchesFilters(r, { session: other }))).toHaveLength(1);
    const facets = usageFacets(rows, { model: 'm1' }, () => undefined);
    // The model list still offers m2 while m1 is picked; the folder list follows the model filter.
    expect(facets.models.map((m) => [m.key, m.calls])).toEqual([
      ['m1', 2],
      ['m2', 1],
    ]);
    expect(facets.workspaces.map((w) => [w.key, w.calls])).toEqual([
      ['', 1],
      ['/w/a', 1],
    ]);
    expect(facets.accounts).toEqual([{ key: '', label: '', calls: 2, tokens: 50 }]);
  });
});

describe('aggregateUsage over an explicit range', () => {
  it('counts only calls between from and to, with day rows for every day touched', () => {
    const records = [rec({ time: iso(6, 8), input: 1 }), rec({ ordinal: 1, time: iso(6, 12), input: 10 }), rec({ ordinal: 2, time: iso(5, 23), input: 100 })];
    const r = aggregateUsage(records, sessions, { from: local(5, 22), to: local(6, 10), now, pricing: [], sessionsScanned: 1, sessionsFailed: 0 });
    expect(r.totals.input).toBe(101);
    expect(r.daily.map((d) => [d.date, d.input])).toEqual([
      ['2026-12-05', 100],
      ['2026-12-06', 1],
    ]);
    expect(r.days).toBe(2);
    expect(r.today.input).toBe(1);
  });
});
