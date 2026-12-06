import type { ContextRunway } from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';

/** Turns needed before a runway is worth showing. */
export const RUNWAY_MIN_SAMPLES = 3;
const RUNWAY_WINDOW = 8;

const quantile = (sorted: readonly number[], q: number): number => {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
};

/**
 * How many more turns fit before the context fills, from how much it grew in
 * the conversation's own recent turns. A turn's growth is the context size of
 * its last call minus the previous turn's; turns that contained a compaction,
 * shrank, or are still running are left out. The median gives the estimate and
 * the 25th–75th percentiles its range.
 *
 * The ceiling is the size at which this conversation last compacted, when it
 * has compacted and that is above the current size: Antigravity's real trigger
 * is not published, so the observed one is a better guide than the maximum.
 */
export function contextRunway(
  records: readonly GenerationRecord[],
  turns: readonly { step: number; endStep: number }[],
  opts: { used: number; max: number; lastCompactionAt?: number; running: boolean },
): ContextRunway | undefined {
  if (!(opts.max > 0) || !turns.length || !records.length) return undefined;
  const sorted = [...records].sort((a, b) => a.stepIndex - b.stepIndex || a.ordinal - b.ordinal);
  // The last call of each turn, and whether the checkpoint moved inside it.
  const ends: ({ used: number; checkpoint: number; compacted: boolean } | null)[] = [];
  let i = 0;
  let prevCheckpoint: number | undefined;
  const complete = opts.running ? turns.slice(0, -1) : turns;
  for (const t of complete) {
    while (i < sorted.length && sorted[i]!.stepIndex < t.step) prevCheckpoint = sorted[i++]!.checkpointIndex;
    let last: GenerationRecord | undefined;
    let compacted = false;
    while (i < sorted.length && sorted[i]!.stepIndex <= t.endStep) {
      const r = sorted[i++]!;
      if (prevCheckpoint !== undefined && r.checkpointIndex > prevCheckpoint) compacted = true;
      prevCheckpoint = r.checkpointIndex;
      last = r;
    }
    ends.push(last && last.contextUsed > 0 ? { used: last.contextUsed, checkpoint: last.checkpointIndex, compacted } : null);
  }
  const growth: number[] = [];
  for (let k = 1; k < ends.length; k++) {
    const a = ends[k - 1];
    const b = ends[k];
    if (!a || !b || b.compacted || b.checkpoint !== a.checkpoint) continue;
    const d = b.used - a.used;
    if (d > 0) growth.push(d);
  }
  const recent = growth.slice(-RUNWAY_WINDOW);
  const observed = opts.lastCompactionAt !== undefined && opts.lastCompactionAt > opts.used && opts.lastCompactionAt <= opts.max;
  const limit = observed ? opts.lastCompactionAt! : opts.max;
  const remaining = Math.max(0, limit - opts.used);
  const base = { samples: recent.length, remaining, limit, limitSource: observed ? ('compaction' as const) : ('max' as const) };
  if (recent.length < RUNWAY_MIN_SAMPLES) return { ...base, perTurn: 0, needed: RUNWAY_MIN_SAMPLES - recent.length };
  const s = [...recent].sort((a, b) => a - b);
  const median = quantile(s, 0.5);
  const fast = quantile(s, 0.75);
  const slow = quantile(s, 0.25);
  return {
    ...base,
    perTurn: Math.round(median),
    turns: Math.floor(remaining / median),
    low: Math.floor(remaining / fast),
    high: Math.floor(remaining / slow),
  };
}
