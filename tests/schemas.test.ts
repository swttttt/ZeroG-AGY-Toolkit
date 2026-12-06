import { describe, expect, it } from 'vitest';
import { GeneratorMetadataResponse, parseDurationMs, QuotaSummaryResponse } from '../src/host/schemas';
import { normaliseGenerations } from '../src/telemetry/generations';
import { parseTranscript } from '../src/telemetry/transcript';

describe('parseDurationMs', () => {
  it('parses protobuf JSON durations', () => {
    expect(parseDurationMs('6.04s')).toBeCloseTo(6040);
    expect(parseDurationMs('0s')).toBe(0);
    expect(parseDurationMs('12s')).toBe(12000);
  });
  it('rejects anything else', () => {
    expect(parseDurationMs(undefined)).toBeUndefined();
    expect(parseDurationMs('abc')).toBeUndefined();
  });
});

describe('host schemas', () => {
  it('reads int64 strings and fills omitted proto3 defaults with 0', () => {
    const parsed = GeneratorMetadataResponse.parse({
      generatorMetadata: [{ stepIndices: [3], chatModel: { usage: { inputTokens: '1200', outputTokens: 80 }, timeToFirstToken: '1.5s' } }],
    });
    const usage = parsed.generatorMetadata![0]!.chatModel!.usage!;
    expect(usage.inputTokens).toBe(1200);
    expect(usage.cacheReadTokens).toBe(0);
    expect(parsed.generatorMetadata![0]!.chatModel!.timeToFirstToken).toBe(1500);
  });

  it('clamps quota fractions into 0..1', () => {
    const parsed = QuotaSummaryResponse.parse({ response: { groups: [{ buckets: [{ bucketId: 'a', remainingFraction: 1.4 }, { bucketId: 'b' }] }] } });
    const buckets = parsed.response!.groups![0]!.buckets!;
    expect(buckets[0]!.remainingFraction).toBe(1);
    expect(buckets[1]!.remainingFraction).toBe(0);
  });
});

describe('normaliseGenerations', () => {
  it('keeps official numbers and joins transcript times by step index', () => {
    const md = GeneratorMetadataResponse.parse({
      generatorMetadata: [
        { stepIndices: [2], chatModel: { usage: { inputTokens: 100, cacheReadTokens: 900, outputTokens: 50, thinkingOutputTokens: 20 }, responseModel: 'm1', retryInfos: [{}, {}] } },
        { stepIndices: [5] },
      ],
    });
    const recs = normaliseGenerations('s', md, new Map([[2, '2026-12-01T00:00:00Z']]));
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ input: 100, cacheRead: 900, output: 50, thinking: 20, model: 'm1', time: '2026-12-01T00:00:00Z', retries: 1 });
  });
});

describe('parseTranscript', () => {
  it('tolerates junk lines and collects step times', () => {
    const text = ['{"step_index":0,"type":"USER_INPUT","created_at":"2026-12-01T00:00:00Z"}', 'not json', '{"step_index":1,"type":"PLANNER_RESPONSE","created_at":"2026-12-01T00:00:05Z"}', ''].join('\n');
    const stats = parseTranscript(text);
    expect(stats.stepTimes.get(1)).toBe('2026-12-01T00:00:05Z');
    expect(stats.steps).toBe(2);
  });
});
