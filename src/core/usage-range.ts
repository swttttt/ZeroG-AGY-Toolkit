import type { UsageRange, UsageQuotaCycle } from '../shared/api.js';
import { weekStart } from './usage.js';

const DAY = 86_400_000;
/** Longest custom range: two years of daily bars is already more than a chart can show. */
export const MAX_CUSTOM_DAYS = 731;

export const USAGE_RANGES: readonly UsageRange[] = ['today', '24h', 'yesterday', 'week', 'month', '7d', '30d', '90d', '365d', 'all', 'quota-weekly', 'quota-5h', 'custom'];

export interface ResolvedUsageRange {
  range: UsageRange;
  from: Date;
  to: Date;
}

/** A request the range cannot be built from; `code` is the API error code. */
export class UsageRangeError extends Error {
  constructor(
    message: string,
    readonly code: 'bad_param' | 'no_quota_cycle',
  ) {
    super(message);
  }
}

const midnight = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

/** A local calendar date (YYYY-MM-DD) at local midnight; null when it is not a real date. */
export function parseLocalDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

/**
 * The cycles of Antigravity's own quota windows that are running now: each starts one window
 * length before the reset the host reports. Only windows with a known length and a reset time
 * count; per window the soonest reset wins (several quota groups can share a window).
 */
export function quotaCycles(buckets: readonly { window: string; resetTime?: string }[], windowHours: Readonly<Record<string, number>>, now: Date): UsageQuotaCycle[] {
  const best = new Map<string, number>();
  for (const b of buckets) {
    const hours = windowHours[b.window];
    const reset = b.resetTime ? Date.parse(b.resetTime) : NaN;
    if (!hours || !Number.isFinite(reset) || reset <= now.getTime()) continue;
    const prev = best.get(b.window);
    if (prev === undefined || reset < prev) best.set(b.window, reset);
  }
  return [...best.entries()]
    .map(([window, reset]) => ({ window, start: new Date(reset - windowHours[window]! * 3_600_000).toISOString(), reset: new Date(reset).toISOString() }))
    .sort((a, b) => Date.parse(b.reset) - Date.parse(a.reset));
}

/**
 * Turns the query of /api/usage into the instants it covers. `days=N` (the old form) means the
 * last N calendar days including today. Ranges end now, except yesterday and past custom dates.
 * "all" starts at `earliest` (the first call on record), or 30 days back when there is none.
 */
export function resolveUsageRange(
  q: { range?: string | null; days?: string | null; from?: string | null; to?: string | null },
  now: Date,
  ctx: { cycles: readonly UsageQuotaCycle[]; earliest?: Date },
): ResolvedUsageRange {
  let range = (q.range ?? '').trim() as UsageRange | '';
  if (!range && q.days) {
    const n = Number(q.days);
    if (!Number.isInteger(n) || n < 1 || n > 365) throw new UsageRangeError('days must be a whole number from 1 to 365', 'bad_param');
    const from = midnight(now);
    from.setDate(from.getDate() - (n - 1));
    return { range: n === 7 ? '7d' : n === 30 ? '30d' : n === 90 ? '90d' : n === 365 ? '365d' : 'custom', from, to: now };
  }
  if (!range) range = '30d';
  if (!USAGE_RANGES.includes(range)) throw new UsageRangeError(`range must be one of ${USAGE_RANGES.join(', ')}`, 'bad_param');

  const lastDays = (n: number) => {
    const from = midnight(now);
    from.setDate(from.getDate() - (n - 1));
    return { range, from, to: now };
  };
  switch (range) {
    case 'today':
      return { range, from: midnight(now), to: now };
    case '24h':
      return { range, from: new Date(now.getTime() - DAY), to: now };
    case 'yesterday': {
      const to = midnight(now);
      const from = new Date(to);
      from.setDate(from.getDate() - 1);
      return { range, from, to: new Date(to.getTime() - 1) };
    }
    case 'week':
      return { range, from: weekStart(now), to: now };
    case 'month':
      return { range, from: new Date(now.getFullYear(), now.getMonth(), 1), to: now };
    case '7d':
      return lastDays(7);
    case '30d':
      return lastDays(30);
    case '90d':
      return lastDays(90);
    case '365d':
      return lastDays(365);
    case 'all':
      return { range, from: ctx.earliest && ctx.earliest < now ? midnight(ctx.earliest) : lastDays(30).from, to: now };
    case 'quota-weekly':
    case 'quota-5h': {
      const cycle = ctx.cycles.find((c) => c.window === (range === 'quota-weekly' ? 'weekly' : '5h'));
      if (!cycle) throw new UsageRangeError('Antigravity has not reported a reset time for this quota window', 'no_quota_cycle');
      return { range, from: new Date(cycle.start), to: now };
    }
    case 'custom': {
      const from = parseLocalDate(q.from ?? '');
      const toDay = parseLocalDate(q.to ?? q.from ?? '');
      if (!from || !toDay) throw new UsageRangeError('a custom range needs from and to as YYYY-MM-DD', 'bad_param');
      if (toDay < from) throw new UsageRangeError('from must not be after to', 'bad_param');
      if (from > now) throw new UsageRangeError('the range starts in the future', 'bad_param');
      if ((toDay.getTime() - from.getTime()) / DAY + 1 > MAX_CUSTOM_DAYS) throw new UsageRangeError(`a custom range covers at most ${MAX_CUSTOM_DAYS} days`, 'bad_param');
      const end = new Date(toDay);
      end.setDate(end.getDate() + 1);
      return { range, from, to: new Date(Math.min(end.getTime() - 1, now.getTime())) };
    }
  }
  throw new UsageRangeError('unknown range', 'bad_param');
}
