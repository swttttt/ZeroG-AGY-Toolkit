import { describe, expect, it } from 'vitest';
import { analyzeUsage, forecastDaily } from '../src/core/analysis';
import type { UsageByKey } from '../src/shared/api';
import type { GenerationRecord } from '../src/telemetry/generations';
import { SESSION_ID, session } from './helpers';

const now = new Date(2026, 11, 6, 15, 0, 0);
const sessions = new Map([[SESSION_ID, session()]]);
const at = (daysAgo: number, hour = 12) => new Date(2026, 11, 6 - daysAgo, hour).toISOString();

function rec(o: Partial<GenerationRecord>): GenerationRecord {
  return { sessionId: SESSION_ID, ordinal: 0, stepIndex: 0, model: 'm', input: 0, cacheRead: 0, output: 0, thinking: 0, contextUsed: 0, contextMax: 0, checkpointIndex: 0, retries: 0, ...o };
}

/** One call per day for the last `n` days (today excluded), `tokens` each. */
const steady = (n: number, tokens: (daysAgo: number) => number, extra: Partial<GenerationRecord> = {}) =>
  Array.from({ length: n }, (_, i) => rec({ time: at(i + 1), input: tokens(i + 1), ...extra }));

const row = (key: string, input: number): UsageByKey => ({ key, label: key, input, cacheRead: 0, output: 0, thinking: 0, calls: 1, retriedCalls: 0, retries: 0 });

describe('forecastDaily', () => {
  it('needs at least a week of active days', () => {
    expect(forecastDaily([0, 0, 0, 0, 0, 0, 0, 0, 100, 100, 100, 100, 100, 100])).toBeUndefined();
  });

  it('projects a perfect line exactly, with a zero-width band', () => {
    const f = forecastDaily(Array.from({ length: 14 }, (_, i) => 1000 + 100 * i))!;
    // days 14..20 → 2400 … 3000, sum 18 900
    expect(f.expected).toBe(18_900);
    expect(f.low).toBe(18_900);
    expect(f.high).toBe(18_900);
    expect(f.slopePerDay).toBe(100);
    expect(f.r2).toBe(1);
  });

  it('never projects negative days and widens the band with noise', () => {
    const f = forecastDaily([900, 50, 800, 100, 700, 120, 600, 90, 500, 60, 300, 40, 200, 10])!;
    expect(f.expected).toBeGreaterThanOrEqual(0);
    expect(f.low).toBeGreaterThanOrEqual(0);
    expect(f.high).toBeGreaterThan(f.expected);
    expect(f.r2).toBeLessThan(1);
  });
});

describe('analyzeUsage', () => {
  it('stays quiet on steady usage', () => {
    const { insights, forecast } = analyzeUsage([...steady(20, () => 100_000), rec({ time: at(0), input: 110_000 })], sessions, { now, sessionsInRange: [] });
    expect(insights).toEqual([]);
    expect(forecast?.expected).toBe(700_000);
  });

  it('flags a spike today with its basis', () => {
    const records = [...steady(20, (d) => 100_000 + (d % 3) * 5000), rec({ time: at(0, 9), input: 900_000 })];
    const { insights } = analyzeUsage(records, sessions, { now, sessionsInRange: [] });
    expect(insights[0]).toMatchObject({ id: 'spike', severity: 'warn', key: 'usage.insight.spikeToday', basisKey: 'usage.insight.spikeBasis' });
    expect(insights[0]!.basisParams).toMatchObject({ days: 14, active: 14 });
  });

  it('does not call a small day a spike after a quiet fortnight', () => {
    const records = [...steady(20, () => 1000), rec({ time: at(0), input: 50_000 })];
    expect(analyzeUsage(records, sessions, { now, sessionsInRange: [] }).insights).toEqual([]);
  });

  it('detects a cache-hit drop and a slowdown between the last 3 days and the 2 weeks before', () => {
    const records: GenerationRecord[] = [];
    for (let d = 0; d < 17; d++) {
      const recent = d < 3;
      for (let k = 0; k < 8; k++) records.push(rec({ time: at(d, 8 + k), input: recent ? 600 : 200, cacheRead: recent ? 400 : 800, output: 100, streamMs: recent ? 4000 : 1000, ttftMs: recent ? 3000 : 1000 }));
    }
    const ids = analyzeUsage(records, sessions, { now, sessionsInRange: [] }).insights.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['cache-drop', 'speed-drop', 'ttft-rise']));
  });

  it('names conversations far above the median, at most three', () => {
    const rows = [row('a', 100), row('b', 120), row('c', 90), row('d', 110), row('big', 5000), row('big2', 400)];
    const out = analyzeUsage([], sessions, { now, sessionsInRange: rows }).insights;
    expect(out.map((i) => i.sessionId)).toEqual(['big', 'big2']);
    expect(out[0]!.params).toMatchObject({ ratio: expect.any(Number), sharePct: expect.any(Number) });
  });
});
