import type { QuotaBucketReport, QuotaGroup, QuotaPace, QuotaPlanItem, QuotaRecovery, QuotaSnapshot, SessionSummary, WeeklyPaceRef } from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';
import { recordTime } from './usage.js';

/**
 * Quota analysis from the host's official fractions and ZeroG's own recorded
 * readings. Remaining fractions and reset times are official; pace, forecasts,
 * efficiency and budgets are estimates, and each carries what it was built from.
 */

/** Window lengths in hours for the windows Antigravity reports. */
export const WINDOW_HOURS: Record<string, number> = { '5h': 5, daily: 24, weekly: 168 };
const HOUR = 3_600_000;
/** A rise of at least this much between readings is a reset/recovery. */
const RECOVERY_STEP = 0.05;
/** Below this pace (per hour) the bucket counts as not being used. */
const IDLE_PACE = 0.0005;

export const lookbackHours = (window: string) => WINDOW_HOURS[window] ?? 24;

/** 7-day uniform-pace reference for weekly quota buckets. */
export function weeklyPaceRef(remaining: number, resetTime: string | undefined, now = Date.now()): WeeklyPaceRef | undefined {
  const reset = Date.parse(resetTime ?? '');
  if (!Number.isFinite(reset)) return undefined;
  const totalHours = 168;
  const hoursLeft = Math.max(0, Math.min(totalHours, (reset - now) / HOUR));
  const expectedRemaining = hoursLeft / totalHours;
  return {
    expectedRemaining,
    delta: Math.max(0, Math.min(1, remaining)) - expectedRemaining,
    dayElapsed: (totalHours - hoursLeft) / 24,
  };
}
/**
 * Hours of readings a forecast needs: 15 % of the window, at least half an hour.
 * A weekly bucket then waits a day, so a busy afternoon is not stretched over a week.
 */
export const forecastMinHours = (window: string) => Math.max(0.5, lookbackHours(window) * 0.15);

/** Model names listed in a quota group's description ("Models within this group: A, B, C"). */
export function groupModels(description: string | undefined): string[] {
  const m = /:\s*(.+)$/s.exec(description ?? '');
  if (!m) return [];
  return m[1]!
    .split(/,\s*/)
    .map((s) => s.trim().replace(/\.$/, ''))
    .filter((s) => s.length > 1);
}

const usesModel = (label: string | undefined, names: readonly string[]) => {
  const l = (label ?? '').toLowerCase();
  return l.length > 0 && names.some((n) => l.startsWith(n.toLowerCase()));
};

/** Readings of one bucket for one account, oldest first. */
export function seriesOf(snapshots: readonly QuotaSnapshot[], key: string, account: string | undefined): [number, number][] {
  const out: [number, number][] = [];
  for (const s of snapshots) {
    if (s.account !== account) continue;
    const sample = s.samples.find((x) => x.key === key);
    const t = Date.parse(s.at);
    if (sample && Number.isFinite(t)) out.push([t, sample.remaining]);
  }
  return out;
}

/** Points since the last reset inside the lookback window. */
export function currentCycle(points: readonly [number, number][], from: number): [number, number][] {
  let start = 0;
  for (let i = 1; i < points.length; i++) if (points[i]![1] - points[i - 1]![1] >= RECOVERY_STEP) start = i;
  return points.slice(start).filter(([t]) => t >= from);
}

/** Least-squares pace (fraction per hour) with a 95 % band on the slope. */
export function fitPace(points: readonly [number, number][]): QuotaPace | undefined {
  const n = points.length;
  if (n < 3) return undefined;
  const t0 = points[0]![0];
  const xs = points.map(([t]) => (t - t0) / HOUR);
  const ys = points.map(([, v]) => v);
  const span = xs[n - 1]!;
  if (span < 0.25) return undefined;
  const xm = xs.reduce((a, b) => a + b, 0) / n;
  const ym = ys.reduce((a, b) => a + b, 0) / n;
  const sxx = xs.reduce((a, x) => a + (x - xm) ** 2, 0);
  if (sxx <= 0) return undefined;
  const slope = xs.reduce((a, x, i) => a + (x - xm) * (ys[i]! - ym), 0) / sxx;
  const resid = xs.reduce((a, x, i) => a + (ys[i]! - (ym + slope * (x - xm))) ** 2, 0);
  const se = n > 2 ? Math.sqrt(resid / (n - 2) / sxx) : 0;
  const perHour = Math.max(0, -slope);
  return { perHour, low: Math.max(0, perHour - 1.96 * se), high: perHour + 1.96 * se, points: n, spanHours: span };
}

export interface QuotaInput {
  groups: readonly QuotaGroup[];
  snapshots: readonly QuotaSnapshot[];
  account?: string;
  records: readonly GenerationRecord[];
  sessions: ReadonlyMap<string, SessionSummary>;
  now: number;
  lowAt: number;
}

export function analyzeBuckets(input: QuotaInput): QuotaBucketReport[] {
  const { now } = input;
  return input.groups.flatMap((g) => {
    const models = groupModels(g.description);
    return g.buckets.map((b): QuotaBucketReport => {
      const key = `${g.name}|${b.id}`;
      const remaining = Math.max(0, Math.min(1, b.remainingFraction));
      const recorded = seriesOf(input.snapshots, key, input.account);
      // The live reading is newer than any snapshot.
      const last = recorded.at(-1);
      if (!last || now - last[0] > 30_000 || Math.abs(last[1] - remaining) > 1e-6) recorded.push([now, remaining]);
      const cycle = currentCycle(recorded, now - lookbackHours(b.window) * HOUR);
      const pace = fitPace(cycle);
      const reset = Date.parse(b.resetTime ?? '');
      const hoursToReset = Number.isFinite(reset) && reset > now ? (reset - now) / HOUR : undefined;
      const report: QuotaBucketReport = { key, group: g.name, label: b.label, window: b.window, remaining, resetTime: b.resetTime, observed: cycle.length, pace };

      if (hoursToReset !== undefined) report.sustainablePerHour = remaining / hoursToReset;
      const minHours = forecastMinHours(b.window);
      if (pace && pace.spanHours < minHours) {
        report.forecastIn = minHours - pace.spanHours;
      } else if (pace) {
        if (pace.perHour > IDLE_PACE && remaining > 0) {
          const at = (rate: number) => (rate > IDLE_PACE ? new Date(now + (remaining / rate) * HOUR).toISOString() : undefined);
          const emptyAt = at(pace.perHour)!;
          report.forecast = {
            emptyAt,
            earliest: at(pace.high),
            latest: at(pace.low),
            beforeReset: Number.isFinite(reset) ? Date.parse(emptyAt) < reset : false,
            remainingAtReset: hoursToReset !== undefined ? Math.max(0, remaining - pace.perHour * hoursToReset) : undefined,
          };
        } else {
          report.forecast = { beforeReset: false, remainingAtReset: hoursToReset !== undefined ? remaining : undefined };
        }
      }

      // Tokens of this group's models per 1 % of the bucket, over the same readings.
      if (models.length && cycle.length >= 2) {
        const from = cycle[0]![0];
        let consumed = 0;
        for (let i = 1; i < cycle.length; i++) consumed += Math.max(0, cycle[i - 1]![1] - cycle[i]![1]);
        if (consumed >= 0.02) {
          let tokens = 0;
          for (const r of input.records) {
            if (!usesModel(r.modelLabel ?? r.model, models)) continue;
            const t = recordTime(r, input.sessions)?.getTime();
            if (t !== undefined && t >= from && t <= now) tokens += r.input + r.output;
          }
          if (tokens > 0) report.efficiency = { tokens, consumed, tokensPerPct: tokens / (consumed * 100) };
        }
      }

      if (hoursToReset !== undefined && (WINDOW_HOURS[b.window] ?? 0) >= 24) {
        const days = hoursToReset / 24;
        const perDay = days <= 1 ? remaining : remaining / days;
        report.budget = { perDay, days, tokensPerDay: report.efficiency ? perDay * 100 * report.efficiency.tokensPerPct : undefined };
      }
      if (b.window === 'weekly') {
        const ref = weeklyPaceRef(remaining, b.resetTime, now);
        if (ref) report.weeklyRef = ref;
      }
      return report;
    });
  });
}

/** Rises between consecutive readings: resets and refills, newest first. */
export function recoveries(snapshots: readonly QuotaSnapshot[], account: string | undefined, limit = 20): QuotaRecovery[] {
  const prev = new Map<string, number>();
  const out: QuotaRecovery[] = [];
  for (const s of snapshots) {
    if (s.account !== account) continue;
    for (const x of s.samples) {
      const before = prev.get(x.key);
      if (before !== undefined && x.remaining - before >= RECOVERY_STEP) out.push({ key: x.key, group: x.group, label: x.label, window: x.window, at: s.at, from: before, to: x.remaining });
      prev.set(x.key, x.remaining);
    }
  }
  return out.reverse().slice(0, limit);
}

/** Short, ranked advice built from the bucket reports. */
export function planQuota(buckets: readonly QuotaBucketReport[], lowAt: number, now: number): QuotaPlanItem[] {
  const items: QuotaPlanItem[] = [];
  const healthiest = (exclude: string) =>
    [...new Set(buckets.map((b) => b.group))]
      .filter((g) => g !== exclude)
      .map((g) => ({ group: g, min: Math.min(...buckets.filter((b) => b.group === g).map((b) => b.remaining)) }))
      .filter((g) => g.min >= 0.5)
      .sort((a, b) => b.min - a.min)[0];

  for (const b of buckets) {
    const where = { group: b.group, window: b.window };
    if (b.forecast?.beforeReset && b.forecast.emptyAt) {
      items.push({ id: `runout:${b.key}`, severity: 'warn', key: 'quota.planRunOut', params: { ...where, emptyAt: b.forecast.emptyAt, ...(b.resetTime ? { resetAt: b.resetTime } : {}), sustainablePct: b.sustainablePerHour ?? 0 } });
      const other = healthiest(b.group);
      if (other) items.push({ id: `switch:${b.key}`, severity: 'info', key: 'quota.planSwitch', params: { ...where, other: other.group, otherPct: other.min } });
    } else if (b.remaining <= lowAt) {
      items.push({ id: `low:${b.key}`, severity: 'notice', key: b.resetTime ? 'quota.planLow' : 'quota.planLowNoReset', params: { ...where, remainingPct: b.remaining, ...(b.resetTime ? { resetAt: b.resetTime } : {}) } });
    }
    if (b.budget && b.remaining > lowAt) {
      items.push({ id: `budget:${b.key}`, severity: 'info', key: b.budget.tokensPerDay ? 'quota.planBudgetTokens' : 'quota.planBudget', params: { ...where, perDayPct: b.budget.perDay, ...(b.budget.tokensPerDay ? { dayTokens: b.budget.tokensPerDay } : {}) } });
    }
    const reset = Date.parse(b.resetTime ?? '');
    if (Number.isFinite(reset) && reset - now < 24 * HOUR && reset > now && b.remaining >= 0.5 && (WINDOW_HOURS[b.window] ?? 0) >= 24) {
      items.push({ id: `useit:${b.key}`, severity: 'info', key: 'quota.planUseIt', params: { ...where, remainingPct: b.remaining, resetAt: b.resetTime! } });
    }
  }
  const rank = { warn: 0, notice: 1, info: 2 } as const;
  return items.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
