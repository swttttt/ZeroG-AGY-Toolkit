import type { ContextAdvice, ContextCompaction, ContextGroup, ContextPart, ContextReport, ContextSeverity, SessionSummary } from '../shared/api.js';
import { hostEnums } from '../host/enums.js';
import type { GeneratorMetadata } from '../host/schemas.js';
import type { CompactStep } from '../agents/steps.js';

/** What a step needs to say which part of the context its message belongs to. */
export type StepInfo = Pick<CompactStep, 'type' | 'kind' | 'tool' | 'target'>;

const EMPTY_PARTS = (): Record<ContextPart, number> => ({ user: 0, assistant: 0, files: 0, tools: 0, system: 0, checkpoint: 0, other: 0 });

/**
 * Message names in the host's breakdown are "<step index>: <KIND>" (verified on
 * Antigravity 2.38: the index is the step index for every message). Tool output
 * is "GENERIC"; the step's own type and tool tell files apart from other tools.
 */
export function messagePart(name: string, step?: StepInfo): { stepIndex?: number; part: ContextPart } {
  const m = /^(\d+):\s*([A-Z_]+)/.exec(name);
  if (!m) return { part: 'other' };
  const stepIndex = Number(m[1]);
  const kind = m[2]!;
  if (kind === 'USER_INPUT') return { stepIndex, part: 'user' };
  if (kind === 'PLANNER_RESPONSE') return { stepIndex, part: 'assistant' };
  if (kind === 'SYSTEM_MESSAGE') return { stepIndex, part: 'system' };
  if (kind === 'CHECKPOINT') return { stepIndex, part: 'checkpoint' };
  if (!step) return { stepIndex, part: 'other' };
  if (step.kind === 'read' || step.kind === 'edit' || /FILE|DIRECTORY|CODE_ACTION|CODE_ITEM/.test(step.type)) return { stepIndex, part: 'files' };
  if (step.kind === 'search' && /grep|codebase|find_file|file_search/i.test(step.tool ?? '')) return { stepIndex, part: 'files' };
  return { stepIndex, part: 'tools' };
}

const MAX_CHILDREN = 40;

function severityFor(utilization: number): ContextSeverity {
  if (utilization >= 0.85) return 'critical';
  if (utilization >= 0.7) return 'warn';
  if (utilization >= 0.5) return 'notice';
  return 'ok';
}

const CHAT_TYPE = 'TOKEN_TYPE_CHAT_MESSAGES';

/**
 * Health score that agrees with the severity bands: ok ≥ 80, notice 60–80,
 * warn 35–60, critical < 35. Piecewise-linear in utilisation.
 */
const SCORE_POINTS: [number, number][] = [
  [0, 100],
  [0.5, 80],
  [0.7, 60],
  [0.85, 35],
  [1, 0],
];
export function healthScore(utilization: number): number {
  const u = Math.max(0, Math.min(1, utilization));
  for (let i = 1; i < SCORE_POINTS.length; i++) {
    const [u1, s1] = SCORE_POINTS[i]!;
    const [u0, s0] = SCORE_POINTS[i - 1]!;
    if (u <= u1) return s0 + ((u - u0) / (u1 - u0)) * (s1 - s0);
  }
  return 0;
}

/**
 * Builds the context report from the host's own context-window metadata —
 * the same numbers Antigravity uses to decide when to checkpoint. ZeroG only
 * reads them and suggests; it never edits or compacts a conversation.
 */
export function buildContextReport(session: SessionSummary, metadata: GeneratorMetadata, stepTimes: ReadonlyMap<number, string>, steps?: ReadonlyMap<number, StepInfo>): ContextReport | null {
  const gens = (metadata.generatorMetadata ?? []).filter((g) => g.chatModel?.chatStartMetadata?.contextWindowMetadata);
  if (!gens.length) return null;

  const series = gens.map((g, index) => {
    const ctx = g.chatModel!.chatStartMetadata!.contextWindowMetadata!;
    const stepIndex = g.stepIndices?.[0] ?? -1;
    const usage = g.chatModel?.usage;
    const prompt = usage ? usage.inputTokens + usage.cacheReadTokens : 0;
    return { index, stepIndex, time: stepTimes.get(stepIndex), used: ctx.estimatedTokensUsed, max: ctx.maxContextTokens, cacheHit: prompt > 0 ? usage!.cacheReadTokens / prompt : undefined };
  });
  const latest = gens[gens.length - 1]!;
  const ctx = latest.chatModel!.chatStartMetadata!.contextWindowMetadata!;
  const used = ctx.estimatedTokensUsed;
  const max = ctx.maxContextTokens || Math.max(...series.map((p) => p.max), 0);
  const utilization = max > 0 ? used / max : 0;

  const groups: ContextGroup[] = (ctx.tokenBreakdown?.groups ?? []).map((g) => {
    const children = (g.children ?? []).map((c) => ({ name: c.name ?? '', tokens: c.numTokens })).sort((a, b) => b.tokens - a.tokens);
    const head = children.slice(0, MAX_CHILDREN);
    const rest = children.slice(MAX_CHILDREN).reduce((s, c) => s + c.tokens, 0);
    if (rest > 0) head.push({ name: `+${children.length - MAX_CHILDREN}`, tokens: rest });
    return { name: g.name ?? '', type: hostEnums.note('tokenType', g.type), tokens: g.numTokens, children: head };
  });

  const chat = (ctx.tokenBreakdown?.groups ?? []).find((g) => g.type === CHAT_TYPE);
  const messages = (chat?.children ?? []).map((c) => {
    const name = c.name ?? '';
    const idx = /^(\d+):/.exec(name)?.[1];
    const step = idx === undefined ? undefined : steps?.get(Number(idx));
    const { stepIndex, part } = messagePart(name, step);
    return { name, tokens: c.numTokens, stepIndex, part, tool: step?.tool, target: step?.target };
  });
  const heaviestMessages = [...messages].sort((a, b) => b.tokens - a.tokens).slice(0, 8);
  let composition: ContextReport['composition'];
  if (messages.length) {
    const parts = EMPTY_PARTS();
    for (const m of messages) parts[m.part] += m.tokens;
    composition = { parts, attributed: Boolean(steps?.size) };
  }

  // A compaction is a call whose checkpoint index is above the previous call's.
  const compactions: ContextCompaction[] = [];
  for (let i = 1; i < gens.length; i++) {
    const prev = gens[i - 1]!.chatModel!.chatStartMetadata!.checkpointIndex ?? -1;
    const cur = gens[i]!.chatModel!.chatStartMetadata!.checkpointIndex ?? -1;
    if (prev >= 0 && cur > prev) compactions.push({ index: i, stepIndex: series[i]!.stepIndex, time: series[i]!.time, checkpoint: cur, before: series[i - 1]!.used, after: series[i]!.used });
  }

  const hitOf = (points: typeof series) => {
    let cached = 0;
    let prompt = 0;
    for (const p of points) {
      const u = gens[p.index]!.chatModel?.usage;
      if (!u) continue;
      cached += u.cacheReadTokens;
      prompt += u.inputTokens + u.cacheReadTokens;
    }
    return prompt > 0 ? cached / prompt : undefined;
  };
  const cache = { overall: hitOf(series), recent: hitOf(series.slice(-10)) };

  // Growth over the most recent window, ignoring drops caused by checkpoints.
  const window = series.slice(-11);
  const deltas = window.slice(1).map((p, i) => p.used - window[i]!.used).filter((d) => d > 0);
  const avgGrowthPerCall = deltas.length ? Math.round(deltas.reduce((s, d) => s + d, 0) / deltas.length) : 0;
  const callsUntilFull = avgGrowthPerCall > 0 && max > used ? Math.floor((max - used) / avgGrowthPerCall) : undefined;

  const severity = severityFor(utilization);
  const advice: ContextAdvice[] = [];
  const pct = Math.round(utilization * 100);
  if (severity === 'critical') advice.push({ id: 'critical', severity, key: 'context.adviceCritical', params: { pct } });
  else if (severity === 'warn') advice.push({ id: 'warn', severity, key: 'context.adviceWarn', params: { pct } });
  if (callsUntilFull !== undefined && callsUntilFull < 15) {
    advice.push({ id: 'runway', severity: callsUntilFull < 5 ? 'critical' : 'warn', key: 'context.adviceRunway', params: { calls: callsUntilFull } });
  }
  const heavy = heaviestMessages[0];
  if (heavy && max > 0 && (heavy.tokens >= 20_000 || heavy.tokens / max >= 0.05)) {
    advice.push({ id: 'heavy', severity: 'notice', key: 'context.adviceHeavy', params: { name: heavy.name, tokens: heavy.tokens } });
  }
  const overhead = groups.filter((g) => g.type !== 'CHAT_MESSAGES').reduce((s, g) => s + g.tokens, 0);
  if (used > 0 && overhead / used >= 0.35 && used > 20_000) {
    advice.push({ id: 'overhead', severity: 'notice', key: 'context.adviceOverhead', params: { pct: Math.round((overhead / used) * 100) } });
  }
  if (!advice.length) advice.push({ id: 'healthy', severity: 'ok', key: 'context.adviceHealthy' });

  const runwayPenalty = callsUntilFull !== undefined && callsUntilFull < 10 ? 15 : 0;
  const score = Math.max(0, Math.min(100, Math.round(healthScore(utilization)) - runwayPenalty));

  return {
    session,
    model: latest.chatModel?.modelDisplayName ?? latest.chatModel?.responseModel,
    used,
    max,
    utilization,
    groups,
    series,
    heaviestMessages,
    composition,
    cache,
    compactions,
    checkpoints: compactions.length,
    generations: gens.length,
    avgGrowthPerCall,
    callsUntilFull,
    health: { score, severity },
    advice,
    source: 'official',
    generatedAt: new Date().toISOString(),
  };
}
