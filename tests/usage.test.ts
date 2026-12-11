import { describe, expect, it, vi } from 'vitest';
import { aggregateUsage, estimateCost, findPrice, outputTps, percentile, recordsToCsv } from '../src/core/usage';
import { GeneratorMetadataResponse } from '../src/host/schemas';
import type { PriceRule } from '../src/shared/api';
import { globRegExp } from '../src/shared/pricing';
import { normaliseGenerations, unifyModelIds, type GenerationRecord } from '../src/telemetry/generations';
import { SESSION_ID, session } from './helpers';

function rec(o: Partial<GenerationRecord>): GenerationRecord {
  return { sessionId: SESSION_ID, ordinal: 0, stepIndex: 0, model: 'gemini-test-pro', input: 0, cacheRead: 0, output: 0, thinking: 0, contextUsed: 0, contextMax: 0, checkpointIndex: 0, retries: 0, ...o };
}

const now = new Date(2026, 11, 6, 15, 0, 0);
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();
const sessions = new Map([[SESSION_ID, session()]]);
const opts = { days: 7, now, pricing: [] as PriceRule[], sessionsScanned: 1, sessionsFailed: 0 };

describe('output speed', () => {
  it('is measured only on streams long enough to time', () => {
    expect(outputTps(rec({ output: 300, streamMs: 2000 }))).toBe(150);
    // Seen live: a buffered reply delivered at once, which would read as 3,706 tok/s.
    expect(outputTps(rec({ output: 252, streamMs: 68 }))).toBeUndefined();
    expect(outputTps(rec({ output: 0, streamMs: 5000 }))).toBeUndefined();
    expect(outputTps(rec({ output: 10 }))).toBeUndefined();
  });
});

describe('pricing', () => {
  const rules: PriceRule[] = [{ pattern: 'gemini-*-pro', inputPerMTok: 2, outputPerMTok: 10, cacheReadPerMTok: 0.5 }];
  it('matches globs case-insensitively and escapes regex characters', () => {
    expect(findPrice('Gemini-Test-PRO', rules)).toBeDefined();
    expect(findPrice('gemini-test-flash', rules)).toBeUndefined();
    expect(findPrice('a.b', [{ ...rules[0]!, pattern: 'a.b' }])).toBeDefined();
    expect(findPrice('axb', [{ ...rules[0]!, pattern: 'a.b' }])).toBeUndefined();
  });
  it('estimates USD per million tokens and returns undefined without a rule', () => {
    expect(estimateCost({ model: 'gemini-x-pro', input: 1_000_000, output: 100_000, cacheRead: 2_000_000 }, rules)).toBeCloseTo(2 + 1 + 1);
    expect(estimateCost({ model: 'other', input: 1, output: 1, cacheRead: 1 }, rules)).toBeUndefined();
  });
  it('prices a call without tokens at nothing, with or without a rule', () => {
    expect(estimateCost({ model: 'MODEL_PLACEHOLDER_M535', input: 0, output: 0, cacheRead: 0 }, rules)).toBe(0);
    expect(estimateCost({ model: 'gemini-x-pro', input: 0, output: 0, cacheRead: 0 }, rules)).toBe(0);
  });

  it('compiles each pattern once and resolves each model once per list of rules', () => {
    expect(globRegExp('gemini-*-pro')).toBe(globRegExp('gemini-*-pro'));
    const list: PriceRule[] = [{ ...rules[0]!, pattern: 'gemini-*-flash' }, ...rules];
    const call = { model: 'gemini-y-pro', input: 1_000_000, output: 0, cacheRead: 0 };
    expect(estimateCost(call, list)).toBe(2);
    const test = vi.spyOn(RegExp.prototype, 'test');
    try {
      for (let i = 0; i < 1000; i++) estimateCost(call, list);
      expect(test).not.toHaveBeenCalled();
      // Another list (the settings changed) is worked out again.
      expect(estimateCost(call, [...list])).toBe(2);
      expect(test).toHaveBeenCalled();
    } finally {
      test.mockRestore();
    }
  });

  it('never answers from a list of rules as it was before it changed', () => {
    const list: PriceRule[] = [{ pattern: 'gemini-*', inputPerMTok: 1, outputPerMTok: 0, cacheReadPerMTok: 0 }];
    const call = (model: string) => estimateCost({ model, input: 1_000_000, output: 0, cacheRead: 0 }, list);
    expect(call('gemini-a')).toBe(1);
    expect(call('claude-a')).toBeUndefined();
    // A price changed in place is read from the rule.
    list[0]!.inputPerMTok = 3;
    expect(call('gemini-a')).toBe(3);
    // A pattern changed, or a rule added, in place.
    list[0] = { ...list[0]!, pattern: 'gemini-b*' };
    expect(call('gemini-a')).toBeUndefined();
    list.push({ pattern: 'claude-*', inputPerMTok: 5, outputPerMTok: 0, cacheReadPerMTok: 0 });
    expect(call('claude-a')).toBe(5);
    list[1]!.pattern = 'nothing';
    expect(call('claude-a')).toBeUndefined();
  });
});

describe("calls recorded under the host's model id", () => {
  const label = 'Gemini Test Pro (High)';
  const rules: PriceRule[] = [{ pattern: 'gemini-test-pro', inputPerMTok: 2, outputPerMTok: 10, cacheReadPerMTok: 0.5 }];
  // Seen live: calls of the same model, some named by their response model, some only by the host's id and without tokens.
  const live = [
    rec({ time: at(6, 9), input: 1_000_000, output: 100_000, modelLabel: label }),
    rec({ time: at(6, 10), model: 'MODEL_PLACEHOLDER_M535', modelLabel: label }),
    rec({ time: at(6, 11), model: 'MODEL_PLACEHOLDER_M535', modelLabel: label, input: 500_000 }),
  ];

  it('take the name other calls with the same display name were recorded under', () => {
    const out = unifyModelIds(live);
    expect(out.map((r) => r.model)).toEqual(['gemini-test-pro', 'gemini-test-pro', 'gemini-test-pro']);
    expect(live[1]!.model).toBe('MODEL_PLACEHOLDER_M535'); // the cached records are left as they were
  });

  it('take the most common name, and keep the id when no other call names the model', () => {
    const out = unifyModelIds([
      rec({ model: 'gemini-test-pro-preview', modelLabel: label }),
      rec({ modelLabel: label }),
      rec({ modelLabel: label }),
      rec({ model: 'MODEL_PLACEHOLDER_M1', modelLabel: label }),
      rec({ model: 'MODEL_PLACEHOLDER_M2', modelLabel: 'Something Else' }),
      rec({ model: 'MODEL_PLACEHOLDER_M3' }),
    ]);
    expect(out.slice(3).map((r) => r.model)).toEqual(['gemini-test-pro', 'MODEL_PLACEHOLDER_M2', 'MODEL_PLACEHOLDER_M3']);
  });

  it('leave a list without host ids as it is', () => {
    const plain = [rec({ modelLabel: label })];
    expect(unifyModelIds(plain)).toBe(plain);
  });

  it('are priced and counted with their model, so no model reads as unpriced', () => {
    const r = aggregateUsage(unifyModelIds(live), sessions, { ...opts, pricing: rules });
    expect(r.unpricedModels).toEqual([]);
    expect(r.byModel.map((m) => [m.key, m.calls])).toEqual([['gemini-test-pro', 3]]);
    expect(r.estimatedCostUsd).toBeCloseTo(2 + 1 + 1);
  });

  it('without tokens never read as unpriced, even when nothing names their model', () => {
    const r = aggregateUsage([rec({ time: at(6, 9), input: 1_000_000, modelLabel: label }), rec({ time: at(6, 10), model: 'MODEL_PLACEHOLDER_M9', modelLabel: 'Other' })], sessions, { ...opts, pricing: rules });
    expect(r.unpricedModels).toEqual([]);
    expect(r.estimatedCostUsd).toBeCloseTo(2);
  });

  it('are unified within one conversation as it is read', () => {
    const md = GeneratorMetadataResponse.parse({
      generatorMetadata: [
        { stepIndices: [2], chatModel: { usage: { inputTokens: 100, outputTokens: 5, model: 'MODEL_PLACEHOLDER_M535' }, responseModel: 'gemini-test-pro', modelDisplayName: label } },
        { stepIndices: [], chatModel: { usage: { inputTokens: 40, outputTokens: 2, model: 'MODEL_PLACEHOLDER_M535' }, modelDisplayName: label } },
      ],
    });
    expect(normaliseGenerations('s', md, new Map()).map((r) => r.model)).toEqual(['gemini-test-pro', 'gemini-test-pro']);
  });
});

describe('percentile', () => {
  it('uses nearest-rank', () => {
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([5, 1, 3, 2, 4], 90)).toBe(5);
    expect(percentile([], 50)).toBeUndefined();
  });
});

describe('aggregateUsage', () => {
  const records = [
    rec({ time: at(6, 9), input: 100, cacheRead: 900, output: 50, thinking: 10, ttftMs: 1000 }),
    rec({ time: at(6, 10), input: 300, cacheRead: 700, output: 150, ttftMs: 3000, model: 'gemini-test-flash' }),
    rec({ time: at(2), input: 1000, output: 10 }),
    rec({ time: at(1, 8), input: 9999 }), // the 7-day window starts Nov 30 00:00, so Dec 1 is inside
    rec({ time: at(-20), input: 5 }), // Nov 10: outside the window
  ];

  it('sums official totals, computes cache hit over the whole prompt and fills empty days', () => {
    const r = aggregateUsage(records, sessions, opts);
    expect(r.daily).toHaveLength(7);
    expect(r.daily.at(-1)!.date).toBe('2026-12-06');
    expect(r.today).toMatchObject({ input: 400, cacheRead: 1600, output: 200, calls: 2 });
    // cache hit = cacheRead / (input + cacheRead), never cacheRead / input
    expect(r.cacheHitRate).toBeCloseTo(1600 / (100 + 300 + 1000 + 9999 + 1600), 6);
    expect(r.totals.calls).toBe(4);
    expect(r.byModel.map((m) => m.key).sort()).toEqual(['gemini-test-flash', 'gemini-test-pro']);
    expect(r.estimatedCostUsd).toBeUndefined();
    expect(r.sources).toEqual({ tokens: 'official', timestamps: 'parsed', cost: 'estimated' });
  });

  it('reports models without a price instead of inventing a cost', () => {
    const r = aggregateUsage(records, sessions, { ...opts, pricing: [{ pattern: '*-pro', inputPerMTok: 1, outputPerMTok: 1, cacheReadPerMTok: 1 }] });
    expect(r.estimatedCostUsd).toBeGreaterThan(0);
    expect(r.unpricedModels).toEqual(['gemini-test-flash']);
  });

  it('falls back to the session time when a record has no timestamp', () => {
    const r = aggregateUsage([rec({ input: 42 })], new Map([[SESSION_ID, session({ modifiedAt: at(5) })]]), opts);
    expect(r.daily.find((d) => d.date === '2026-12-05')!.input).toBe(42);
  });
});

describe('recordsToCsv', () => {
  it('writes a BOM, a header and neutralises spreadsheet formulas', () => {
    const csv = recordsToCsv([rec({ time: at(6), input: 1 })], new Map([[SESSION_ID, session({ title: '=HYPERLINK("http://x")' })]]), []);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [header, row] = csv.slice(1).trim().split(/\r?\n/);
    expect(header).toMatch(/^time,/);
    expect(row).toContain(`"'=HYPERLINK(""http://x"")"`);
  });
});

describe('aggregateUsage — extended statistics', () => {
  it('reports response time, first-try rate and per-model efficiency', () => {
    const r = aggregateUsage(
      [
        rec({ time: at(6, 9), output: 100, ttftMs: 1000, streamMs: 2000 }),
        rec({ time: at(6, 10), output: 300, ttftMs: 500, streamMs: 1000, retries: 2 }),
        rec({ time: at(6, 11), output: 10 }),
      ],
      sessions,
      opts,
    );
    expect(r.latency.responseP50Ms).toBe(1500);
    expect(r.latency.responseP90Ms).toBe(3000);
    expect(r.reliability).toEqual({ calls: 3, retriedCalls: 1, retries: 2, firstTryRate: 2 / 3 });
    const pro = r.byModel[0]!;
    expect(pro.outputTps).toBe(50); // tps 50 and 300 → nearest-rank median is the lower one
    expect(pro.retriedCalls).toBe(1);
    expect(pro.retries).toBe(2);
  });

  it('builds hour, hour-of-day, week, month and year buckets without gaps', () => {
    const r = aggregateUsage([rec({ time: at(6, 9), input: 10 }), rec({ time: at(5, 23), input: 5 }), rec({ time: at(1, 8), input: 1 })], sessions, opts);
    expect(r.series.hourly).toHaveLength(48);
    expect(r.series.hourly.at(-1)!.key).toBe('2026-12-06T15');
    expect(r.series.hourly.find((h) => h.key === '2026-12-06T09')!.input).toBe(10);
    expect(r.series.hourOfDay).toHaveLength(24);
    expect(r.series.hourOfDay[23]!.input).toBe(5);
    // Nov 30 2026 is a Monday; Dec 6 is the Sunday that ends the same week.
    expect(r.series.weekly.map((w) => w.key)).toEqual(['2026-11-30']);
    expect(r.series.weekly[0]!.input).toBe(16);
    expect(r.series.monthly.map((m) => m.key)).toEqual(['2026-11', '2026-12']);
    expect(r.series.yearly.map((y) => [y.key, y.input])).toEqual([['2026', 16]]);
  });

  it('counts a compaction only when the checkpoint index rises within a conversation', () => {
    const r = aggregateUsage(
      [
        rec({ ordinal: 0, time: at(6, 8), checkpointIndex: 0, contextUsed: 900 }),
        rec({ ordinal: 1, time: at(6, 9), checkpointIndex: 1, contextUsed: 200 }),
        rec({ ordinal: 2, time: at(6, 10), checkpointIndex: 1 }),
        rec({ ordinal: 3, time: at(6, 11), checkpointIndex: 3 }),
        rec({ ordinal: 0, sessionId: 'other', time: at(6, 9), checkpointIndex: 4 }), // first call seen: no assumption
      ],
      sessions,
      opts,
    );
    expect(r.compactions.total).toBe(2);
    expect(r.compactions.sessions).toBe(1);
    expect(r.compactions.events.at(-1)).toMatchObject({ checkpoint: 1, contextBefore: 900, contextAfter: 200 });
  });
});
