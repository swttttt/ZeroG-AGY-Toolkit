import { isToolStep, type CompactStep } from '../../agents/steps.js';
import { outputTps } from '../../core/usage.js';
import {
  MAX_NATIVE_CALLS,
  MAX_TASK_TRAIL,
  type AgentSummary,
  type NativeCall,
  type NativeCallsReply,
  type NativeConversationFeed,
  type NativeTaskFeed,
  type NativeTrailStep,
  type NativeTurnUsage,
  type PlanItem,
  type ToolKind,
} from '../../shared/api.js';
import type { GenerationRecord } from '../../telemetry/generations.js';

// Figures the window shows for a conversation, worked out from its model calls and its steps: the
// recent output speed, each turn's calls, the latest run for the overview panel and the calls for
// the in-window charts. Nothing here reads anything.

const SPEED_SAMPLES = 5;
const median = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
};

/**
 * Output speed of the conversation's last few calls, as a median of the host's own timings.
 * One call alone is too noisy to show: a reply that was buffered and then delivered at once
 * reports a stream of a few milliseconds (252 tokens in 68 ms reads as 3,700 tok/s).
 */
export function recentSpeed(records: readonly GenerationRecord[]): NativeConversationFeed['speed'] | undefined {
  const picked: GenerationRecord[] = [];
  for (let i = records.length - 1; i >= 0 && picked.length < SPEED_SAMPLES; i--) {
    const r = records[i]!;
    if (outputTps(r) !== undefined) picked.push(r);
  }
  if (!picked.length) return undefined;
  const ttft = picked.flatMap((r) => (r.ttftMs !== undefined ? [r.ttftMs] : []));
  const latest = picked[0]!;
  return {
    tps: Math.round(median(picked.map((r) => outputTps(r)!)) * 10) / 10,
    samples: picked.length,
    ...(ttft.length ? { ttftMs: Math.round(median(ttft)) } : {}),
    ...(latest.time ? { at: latest.time } : {}),
    model: latest.modelLabel ?? latest.model,
  };
}

/** A turn's calls before the cost is converted to the display currency. */
export type TurnUsageUsd = Omit<NativeTurnUsage, 'cost'> & { usd?: number };

/**
 * Each turn's model calls, matched by step: a call belongs to the turn whose step range holds
 * the step it produced. Calls outside every range (a turn not in the list) are left out.
 */
export function turnUsages(
  records: readonly GenerationRecord[],
  turns: readonly { step: number; endStep: number }[],
  price: (r: GenerationRecord) => number | undefined,
): Array<TurnUsageUsd | undefined> {
  const order = turns.map((t, i) => ({ t, i })).sort((a, b) => a.t.step - b.t.step);
  const groups: GenerationRecord[][] = turns.map(() => []);
  for (const r of records) {
    if (r.stepIndex < 0) continue;
    let lo = 0;
    let hi = order.length - 1;
    let k = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (order[mid]!.t.step <= r.stepIndex) {
        k = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    if (k < 0 || r.stepIndex > order[k]!.t.endStep) continue;
    groups[order[k]!.i]!.push(r);
  }
  return groups.map((recs) => usageOf(recs, price));
}

/** Totals of a group of calls; the cost only when every call has a price, so a partial sum never shows. */
export function usageOf(recs: readonly GenerationRecord[], price: (r: GenerationRecord) => number | undefined): TurnUsageUsd | undefined {
  if (!recs.length) return undefined;
  const u: TurnUsageUsd = { calls: recs.length, input: 0, cacheRead: 0, output: 0, retries: 0, models: [] };
  const models = new Map<string, number>();
  const tps: number[] = [];
  const ttft: number[] = [];
  let usd = 0;
  let priced = true;
  for (const r of recs) {
    u.input += r.input;
    u.cacheRead += r.cacheRead;
    u.output += r.output;
    u.retries += r.retries;
    const label = r.modelLabel ?? r.model;
    models.set(label, (models.get(label) ?? 0) + 1);
    const speed = outputTps(r);
    if (speed !== undefined) tps.push(speed);
    if (r.ttftMs !== undefined) ttft.push(r.ttftMs);
    const c = price(r);
    if (c === undefined) priced = false;
    else usd += c;
  }
  u.models = [...models].map(([label, calls]) => ({ label, calls })).sort((a, b) => b.calls - a.calls);
  if (tps.length) u.tps = Math.round(median(tps) * 10) / 10;
  if (ttft.length) u.ttftMs = Math.round(median(ttft));
  if (priced) u.usd = usd;
  return u;
}

const TRAIL_TARGET_MAX = 120;

/**
 * The conversation's latest run, for the overview panel: the steps after the user's last message.
 * A plan counts only when the agent wrote it during this run; an older one may no longer apply.
 */
export function taskOf(steps: readonly CompactStep[], sum: Pick<AgentSummary, 'state' | 'current' | 'backgroundTasks'>): NativeTaskFeed | undefined {
  let at = -1;
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i]!.type === 'USER_INPUT') {
      at = i;
      break;
    }
  }
  if (at < 0) return undefined;
  const first = steps[at]!;
  const run = steps.slice(at + 1);
  const stopped = sum.state === 'idle';
  const tools: Partial<Record<ToolKind, number>> = {};
  const trail: NativeTrailStep[] = [];
  let errors = 0;
  let plan: PlanItem[] | undefined;
  for (const s of run) {
    if (s.plan) plan = s.plan;
    if (!isToolStep(s)) continue;
    const kind = s.kind ?? 'other';
    tools[kind] = (tools[kind] ?? 0) + 1;
    const failed = s.state === 'error' || (s.exitCode !== undefined && s.exitCode !== 0);
    if (failed) errors++;
    // A run that stopped leaves its unfinished steps behind: they did not complete.
    const open = s.state === 'running' || s.state === 'pending' || s.state === 'waiting';
    const state: NativeTrailStep['state'] = failed ? 'error' : open ? (stopped ? 'cancelled' : s.state === 'waiting' ? 'waiting' : 'running') : s.state === 'cancelled' ? 'cancelled' : 'done';
    const from = Date.parse(s.startedAt ?? s.createdAt ?? '');
    const to = Date.parse(s.completedAt ?? '');
    trail.push({
      step: s.index,
      kind,
      state,
      ...(s.target ? { target: s.target.slice(0, TRAIL_TARGET_MAX) } : {}),
      ...(Number.isFinite(from) && Number.isFinite(to) && to >= from ? { ms: to - from } : {}),
    });
  }
  const last = run.at(-1) ?? first;
  const lastAt = last.completedAt ?? last.startedAt ?? last.createdAt;
  const cur = sum.current;
  const live = sum.state === 'running' || sum.state === 'waiting';
  return {
    step: first.index,
    ...(first.createdAt ? { startedAt: first.createdAt } : {}),
    ...(lastAt ? { lastAt } : {}),
    steps: run.length,
    tools,
    errors,
    ...(plan ? { plan: { items: plan, done: plan.filter((p) => p.status === 'done').length, total: plan.length } } : {}),
    ...(live && cur
      ? {
          current: {
            ...(cur.kind ? { kind: cur.kind } : {}),
            ...(cur.target ? { target: cur.target.slice(0, TRAIL_TARGET_MAX) } : {}),
            ...(cur.since ? { since: cur.since } : {}),
            waiting: sum.state === 'waiting',
          },
        }
      : {}),
    trail: trail.slice(-MAX_TASK_TRAIL),
    earlier: Math.max(0, trail.length - MAX_TASK_TRAIL),
    background: sum.backgroundTasks,
  };
}

/** The conversation's latest calls for the in-window charts: per-call figures, nothing else. */
export function callsReply(records: readonly GenerationRecord[]): NativeCallsReply {
  const from = Math.max(0, records.length - MAX_NATIVE_CALLS);
  const calls = records.slice(from).map((r, i): NativeCall => {
    const speed = outputTps(r);
    return {
      n: from + i + 1,
      step: r.stepIndex,
      ...(r.time ? { at: r.time } : {}),
      model: r.modelLabel ?? r.model,
      input: r.input,
      cacheRead: r.cacheRead,
      output: r.output,
      ...(speed !== undefined ? { tps: Math.round(speed * 10) / 10 } : {}),
      ...(r.ttftMs !== undefined ? { ttftMs: r.ttftMs } : {}),
      retries: r.retries,
    };
  });
  return { calls, total: records.length };
}
