import { describe, expect, it } from 'vitest';
import { buildContextReport, healthScore, messagePart, type StepInfo } from '../src/core/context';
import { zhCN } from '../ui/src/i18n/locales/zh-CN';
import { metadata, session } from './helpers';

const groups = (chat: number, system: number, children = [{ name: 'msg-a', numTokens: 30_000 }, { name: 'msg-b', numTokens: 2_000 }]) => [
  { name: 'Chat', type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: chat, children },
  { name: 'System', type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: system },
];

describe('buildContextReport', () => {
  it('returns null when the session has no context metadata', () => {
    expect(buildContextReport(session(), { generatorMetadata: [] }, new Map())).toBeNull();
  });

  it('reports utilisation, structure and growth from the latest call', () => {
    const md = metadata([
      { step: 1, used: 100_000, max: 500_000 },
      { step: 4, used: 140_000, max: 500_000 },
      { step: 9, used: 180_000, max: 500_000, groups: groups(150_000, 30_000) },
    ]);
    const r = buildContextReport(session(), md, new Map([[9, '2026-12-06T01:00:00Z']]))!;
    expect(r.used).toBe(180_000);
    expect(r.utilization).toBeCloseTo(0.36);
    expect(r.health.severity).toBe('ok');
    expect(r.avgGrowthPerCall).toBe(40_000);
    expect(r.callsUntilFull).toBe(8);
    expect(r.series.at(-1)!.time).toBe('2026-12-06T01:00:00Z');
    expect(r.groups.map((g) => g.type)).toEqual(['CHAT_MESSAGES', 'SYSTEM_PROMPT']);
    expect(r.heaviestMessages[0]).toMatchObject({ name: 'msg-a', tokens: 30_000, part: 'other' });
    // 36 % used → 86 points; a runway under 10 calls costs 15
    expect(r.health.score).toBe(86 - 15);
    expect(r.advice.map((a) => a.id)).toEqual(expect.arrayContaining(['runway', 'heavy']));
  });

  it('ignores drops caused by checkpoints when estimating growth', () => {
    const md = metadata([
      { step: 1, used: 400_000, max: 500_000 },
      { step: 2, used: 100_000, max: 500_000 },
      { step: 3, used: 110_000, max: 500_000 },
    ]);
    expect(buildContextReport(session(), md, new Map())!.avgGrowthPerCall).toBe(10_000);
  });

  it('keeps the health score inside the band of its severity', () => {
    expect(healthScore(0)).toBe(100);
    expect(healthScore(0.49)).toBeGreaterThan(80);
    expect(healthScore(0.6)).toBeCloseTo(70);
    expect(healthScore(0.8)).toBeGreaterThan(35);
    expect(healthScore(0.8)).toBeLessThan(60);
    expect(healthScore(0.95)).toBeLessThan(35);
    expect(healthScore(1.2)).toBe(0);
  });

  it('escalates severity at 50 / 70 / 85 %', () => {
    const sev = (used: number) => buildContextReport(session(), metadata([{ step: 1, used, max: 1000 }]), new Map())!.health.severity;
    expect([sev(400), sev(500), sev(700), sev(850)]).toEqual(['ok', 'notice', 'warn', 'critical']);
  });

  it('caps very long child lists and keeps the remainder as one row', () => {
    const children = Array.from({ length: 55 }, (_, i) => ({ name: `m${i}`, numTokens: 100 - i }));
    const r = buildContextReport(session(), metadata([{ step: 1, used: 5000, max: 10_000, groups: groups(4000, 1000, children) }]), new Map())!;
    const chat = r.groups[0]!;
    expect(chat.children).toHaveLength(41);
    expect(chat.children.at(-1)!.name).toBe('+15');
  });

  it('only emits advice keys that exist in the dictionary', () => {
    const scenarios = [
      metadata([{ step: 1, used: 900, max: 1000 }]),
      metadata([{ step: 1, used: 600, max: 1000 }, { step: 2, used: 750, max: 1000 }]),
      metadata([{ step: 1, used: 60_000, max: 500_000, groups: groups(20_000, 40_000) }]),
      metadata([{ step: 1, used: 10, max: 1000 }]),
    ];
    const context = zhCN.context as Record<string, string>;
    for (const md of scenarios) {
      for (const a of buildContextReport(session(), md, new Map())!.advice) {
        const [ns, key] = a.key.split('.');
        expect(ns).toBe('context');
        expect(context[key!], a.key).toBeTypeOf('string');
      }
    }
  });

  it('never reports a model call that the host did not return', () => {
    const r = buildContextReport(session(), metadata([{ step: 1, used: 10, max: 100 }]), new Map())!;
    expect(r.generations).toBe(1);
    expect(r.source).toBe('official');
  });
});

describe('context composition, cache reuse and compactions', () => {
  const steps = new Map<number, StepInfo>([
    [2, { type: 'VIEW_FILE', kind: 'read', tool: 'view_file', target: 'src/a.ts' }],
    [3, { type: 'RUN_COMMAND', kind: 'command', tool: 'run_command', target: 'pnpm test' }],
    [4, { type: 'GENERIC', kind: 'search', tool: 'grep_search' }],
    [5, { type: 'GENERIC', kind: 'browser', tool: 'search_web' }],
  ]);

  it('maps every breakdown message to its part through the step it came from', () => {
    expect(messagePart('0: USER_INPUT')).toEqual({ stepIndex: 0, part: 'user' });
    expect(messagePart('1: PLANNER_RESPONSE')).toEqual({ stepIndex: 1, part: 'assistant' });
    expect(messagePart('2: GENERIC', steps.get(2))).toEqual({ stepIndex: 2, part: 'files' });
    expect(messagePart('3: GENERIC', steps.get(3))).toEqual({ stepIndex: 3, part: 'tools' });
    expect(messagePart('4: GENERIC', steps.get(4)).part).toBe('files');
    expect(messagePart('5: GENERIC', steps.get(5)).part).toBe('tools');
    expect(messagePart('6: GENERIC').part).toBe('other'); // steps unavailable: never guessed
    expect(messagePart('9: CHECKPOINT').part).toBe('checkpoint');
    expect(messagePart('odd name').part).toBe('other');
  });

  const chat = { name: 'Chat', type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: 1000, children: [
    { name: '0: USER_INPUT', numTokens: 100 },
    { name: '1: PLANNER_RESPONSE', numTokens: 200 },
    { name: '2: GENERIC', numTokens: 400 },
    { name: '3: GENERIC', numTokens: 300 },
  ] };

  it('sums parts, labels heavy messages with their tool and target', () => {
    const r = buildContextReport(session(), metadata([{ step: 3, used: 1000, max: 10_000, groups: [chat] }]), new Map(), steps)!;
    expect(r.composition).toEqual({ parts: { user: 100, assistant: 200, files: 400, tools: 300, system: 0, checkpoint: 0, other: 0 }, attributed: true });
    expect(r.heaviestMessages[0]).toMatchObject({ stepIndex: 2, part: 'files', tool: 'view_file', target: 'src/a.ts' });
    const bare = buildContextReport(session(), metadata([{ step: 3, used: 1000, max: 10_000, groups: [chat] }]), new Map())!;
    expect(bare.composition).toMatchObject({ attributed: false, parts: { other: 700 } });
  });

  it('finds compactions where the checkpoint index rises and reports cache reuse', () => {
    const md = metadata([
      { step: 1, used: 9000, max: 10_000, checkpoint: 0, input: 100, cacheRead: 900 },
      { step: 3, used: 2000, max: 10_000, checkpoint: 1, input: 1000, cacheRead: 0 },
      { step: 5, used: 2500, max: 10_000, checkpoint: 1, input: 200, cacheRead: 800 },
    ]);
    const r = buildContextReport(session(), md, new Map())!;
    expect(r.compactions).toEqual([{ index: 1, stepIndex: 3, time: undefined, checkpoint: 1, before: 9000, after: 2000 }]);
    expect(r.checkpoints).toBe(1);
    expect(r.series.map((p) => p.cacheHit)).toEqual([0.9, 0, 0.8]);
    expect(r.cache.overall).toBeCloseTo(1700 / 3000, 6);
  });
});
