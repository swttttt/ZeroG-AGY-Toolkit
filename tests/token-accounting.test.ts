import { describe, expect, it } from 'vitest';
import { aggregateUsage } from '../src/core/usage';
import { GeneratorMetadataResponse } from '../src/host/schemas';
import { tokensUsed } from '../src/shared/api';
import { parseCliUsageContent, usageCounts } from '../src/telemetry/cli-usage';
import { dedupeCalls, isEmptyCall, normaliseGenerations, type GenerationRecord } from '../src/telemetry/generations';
import { createFmt } from '../ui/src/lib/format';
import { session } from './helpers';

function rec(o: Partial<GenerationRecord>): GenerationRecord {
  return { sessionId: 'a', ordinal: 0, stepIndex: 0, model: 'gemini-test-pro', input: 0, cacheRead: 0, output: 0, thinking: 0, contextUsed: 0, contextMax: 0, checkpointIndex: 0, retries: 0, ...o };
}

describe('the Token figure', () => {
  it('is new input plus output; cache reads are left out', () => {
    // One busy day as recorded live: the cache reads are fourteen times the rest.
    expect(tokensUsed({ input: 4_206_766, output: 677_054 })).toBe(4_883_820);
  });

  it('orders models, conversations and projects by it, not by cache reads', () => {
    const at = new Date(2026, 11, 6, 9).toISOString();
    const r = aggregateUsage(
      [rec({ time: at, model: 'long-context', input: 1_000, cacheRead: 9_000_000, output: 100 }), rec({ time: at, model: 'busy', input: 200_000, cacheRead: 0, output: 50_000, ordinal: 1 })],
      new Map([['a', session({ id: 'a' })]]),
      { days: 1, now: new Date(2026, 11, 6, 15), pricing: [], sessionsScanned: 1, sessionsFailed: 0 },
    );
    expect(r.byModel.map((m) => m.key)).toEqual(['busy', 'long-context']);
  });
});

describe('calls that are not calls', () => {
  it('are left out when a conversation is read: the entry a subagent leaves when it hands back has no tokens', () => {
    const md = GeneratorMetadataResponse.parse({
      generatorMetadata: [
        { stepIndices: [3], chatModel: { usage: { inputTokens: 1200, cacheReadTokens: 30_000, outputTokens: 80 }, responseModel: 'gemini-test-pro', timeToFirstToken: '0.9s', streamingDuration: '1.5s' } },
        { stepIndices: [], chatModel: { usage: { model: 'gemini-test-pro' }, chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 31_000 } } } },
      ],
    });
    const out = normaliseGenerations('s', md, new Map());
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ ordinal: 0, input: 1200, cacheRead: 30_000 });
  });

  it('are dropped from records read before this was fixed (the cache on disk, other computers)', () => {
    const kept = rec({ input: 5, ttftMs: 10 });
    expect(isEmptyCall(rec({}))).toBe(true);
    expect(dedupeCalls([rec({}), kept])).toEqual([kept]);
  });
});

describe('the same call recorded twice', () => {
  const call = { time: '2026-11-19T02:22:51Z', model: 'gemini-3.8-flash', input: 12_827, output: 60, thinking: 51, ttftMs: 6428, streamMs: 197, stepIndex: 1 };

  it("counts once: a fork carries its parent's calls, which stay with the parent", () => {
    const created = new Map([
      ['parent', '2026-11-19T02:22:00Z'],
      ['fork', '2026-11-19T02:30:00Z'],
    ]);
    const copy = rec({ ...call, sessionId: 'fork' });
    const own = rec({ ...call, sessionId: 'parent' });
    const later = rec({ ...call, sessionId: 'fork', ordinal: 1, input: 13_000, ttftMs: 7000, streamMs: 300 });
    // The fork is read first, as the host lists the newest conversation first.
    const out = dedupeCalls([copy, later, own], (id) => created.get(id));
    expect(out).toEqual([own, later]);
  });

  it('is told apart by its timings even when a copy has no time of its own', () => {
    const { time: _t, ...untimed } = call;
    expect(dedupeCalls([rec({ ...call, sessionId: 'a' }), rec({ ...untimed, sessionId: 'b' })])).toHaveLength(1);
  });

  it('never merges two real calls: other timings, or an untimed entry in another place of its conversation', () => {
    const a = rec({ ...call });
    const b = rec({ ...call, ordinal: 1, ttftMs: 6429 });
    expect(dedupeCalls([a, b])).toEqual([a, b]);
    const p = rec({ model: 'sir_flash_lite', input: 400, output: 1, time: '2026-12-06T10:00:00Z', stepIndex: 4, ordinal: 3 });
    const q = { ...p, ordinal: 4 };
    expect(dedupeCalls([p, q])).toEqual([p, q]);
    // Without timings or a time nothing can tell two calls apart, so both count.
    const bare = rec({ input: 9 });
    expect(dedupeCalls([bare, { ...bare }])).toHaveLength(2);
  });

  it('returns the list itself when nothing repeats', () => {
    const list = [rec({ input: 1, ttftMs: 1 }), rec({ input: 2, ttftMs: 2 })];
    expect(dedupeCalls(list)).toBe(list);
  });
});

describe('local CLI usage in ZeroG terms (input without cache reads, output with thinking)', () => {
  it("takes the cached part out of Gemini's promptTokenCount and adds thinking to candidatesTokenCount", () => {
    expect(usageCounts({ promptTokenCount: 10_000, cachedContentTokenCount: 8_000, candidatesTokenCount: 300, thoughtsTokenCount: 200 }, false)).toEqual({ input: 2_000, cacheRead: 8_000, output: 500, thinking: 200 });
  });

  it("takes the cached part out of OpenAI's prompt_tokens and input_tokens", () => {
    expect(usageCounts({ prompt_tokens: 5_000, completion_tokens: 400, prompt_tokens_details: { cached_tokens: 4_096 }, completion_tokens_details: { reasoning_tokens: 300 } }, false)).toEqual({ input: 904, cacheRead: 4_096, output: 400, thinking: 300 });
    expect(usageCounts({ input_tokens: 5_000, output_tokens: 400, input_tokens_details: { cached_tokens: 4_000 } }, false)).toMatchObject({ input: 1_000, cacheRead: 4_000 });
  });

  it("keeps Anthropic's and Antigravity's input, which already leaves the cache out", () => {
    expect(usageCounts({ input_tokens: 120, cache_read_input_tokens: 9_000, output_tokens: 40 }, false)).toEqual({ input: 120, cacheRead: 9_000, output: 40, thinking: 0 });
    expect(usageCounts({ inputTokens: 120, cacheReadTokens: 9_000, outputTokens: 40, thinkingOutputTokens: 10 }, false)).toEqual({ input: 120, cacheRead: 9_000, output: 40, thinking: 10 });
  });

  it('reads bare input / output only inside a usage object or beside a model name', () => {
    expect(parseCliUsageContent(JSON.stringify({ input: 3, output: 1, theme: 'dark' }), '/x/settings.json')).toEqual([]);
    expect(parseCliUsageContent(JSON.stringify({ model: 'm', input: 3, output: 1 }), '/x/r.json')).toHaveLength(1);
    expect(parseCliUsageContent(JSON.stringify({ usage: { input: 3, output: 1 } }), '/x/u.json')).toHaveLength(1);
  });

  it('never takes cache_read_input_tokens in a log line for input_tokens', () => {
    const [r] = parseCliUsageContent('2026-12-06T12:00:00Z model=agy-pro cache_read_input_tokens=9000 input_tokens=420 output_tokens=18', '/x/agy.log');
    expect(r).toMatchObject({ input: 420, cacheRead: 9000, output: 18 });
    const [o] = parseCliUsageContent('2026-12-06T12:00:00Z model=gpt prompt_tokens=5000 cached_tokens=4000 completion_tokens=10', '/x/agy.log');
    expect(o).toMatchObject({ input: 1000, cacheRead: 4000, output: 10 });
  });
});

describe('compact numbers', () => {
  it('keep three significant digits, so an eight-digit count reads at a glance', () => {
    const zh = createFmt('zh-CN');
    expect(zh.compact(60_889_813)).toBe('6090万');
    expect(zh.compact(4_206_766)).toBe('421万');
    expect(zh.compact(677_054)).toBe('67.7万');
    expect(zh.compact(148_599_734)).toBe('1.49亿');
    expect(zh.compact(9_999)).toBe('9,999');
    const en = createFmt('en');
    expect(en.compact(60_889_813)).toBe('60.9M');
    expect(en.compact(677_054)).toBe('677K');
  });
});
