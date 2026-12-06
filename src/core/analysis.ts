import type { SessionSummary, UsageByKey, UsageForecast, UsageInsight } from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';
import { localDay, outputTps, percentile, recordTime } from './usage.js';

/** Fresh tokens (input + output), the same measure the Dashboard and Usage charts show. */
const fresh = (t: { input: number; output: number }) => t.input + t.output;

/**
 * Local usage analysis. Every finding is an estimate from the official
 * per-call records and carries the numbers it was computed from, so the UI can
 * show its basis next to it. Thresholds are deliberately conservative: a quiet
 * panel is better than one that cries wolf.
 */

/** Days the analysis looks back, whatever range the page shows. */
export const LOOKBACK_DAYS = 28;
const BASELINE = 14;
const RECENT = 3;

interface Day {
  date: string;
  tokens: number;
  calls: number;
  input: number;
  cacheRead: number;
  tps: number[];
  ttft: number[];
}

function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / (values.length - 1));
}

const round = (n: number, digits = 0) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** Daily rows for the last LOOKBACK_DAYS local days; the last row is today. */
function dailyRows(records: readonly GenerationRecord[], sessions: ReadonlyMap<string, SessionSummary>, now: Date): Day[] {
  const rows = new Map<string, Day>();
  const first = new Date(now);
  first.setHours(0, 0, 0, 0);
  first.setDate(first.getDate() - (LOOKBACK_DAYS - 1));
  for (let d = new Date(first); d <= now; d.setDate(d.getDate() + 1)) {
    const date = localDay(d);
    rows.set(date, { date, tokens: 0, calls: 0, input: 0, cacheRead: 0, tps: [], ttft: [] });
  }
  for (const r of records) {
    const at = recordTime(r, sessions);
    if (!at || at < first || at > now) continue;
    const row = rows.get(localDay(at));
    if (!row) continue;
    row.tokens += fresh(r);
    row.calls++;
    row.input += r.input;
    row.cacheRead += r.cacheRead;
    const speed = outputTps(r);
    if (speed !== undefined) row.tps.push(speed);
    if (r.ttftMs !== undefined) row.ttft.push(r.ttftMs);
  }
  return [...rows.values()];
}

/** Today (or yesterday) far above the two weeks before it. */
function spike(days: Day[]): UsageInsight | undefined {
  for (const [offset, which] of [
    [1, 'Today'],
    [2, 'Yesterday'],
  ] as const) {
    const i = days.length - offset;
    const day = days[i];
    const base = days.slice(Math.max(0, i - BASELINE), i);
    if (!day || base.length < BASELINE) continue;
    const values = base.map((d) => d.tokens);
    const active = values.filter((v) => v > 0).length;
    if (active < 5) continue;
    const m = mean(values);
    const sd = stdDev(values);
    // Absolute floor so a quiet fortnight does not make a normal day look alarming.
    if (day.tokens > m + 3 * sd && day.tokens > 2 * m && day.tokens >= 200_000) {
      return {
        id: 'spike',
        severity: 'warn',
        key: `usage.insight.spike${which}`,
        params: { dayTokens: day.tokens, ratio: round(day.tokens / m, 1) },
        basisKey: 'usage.insight.spikeBasis',
        basisParams: { days: BASELINE, active, meanTokens: round(m), sdTokens: round(sd) },
      };
    }
  }
  return undefined;
}

function windowStats(days: Day[]) {
  const input = days.reduce((a, d) => a + d.input, 0);
  const cacheRead = days.reduce((a, d) => a + d.cacheRead, 0);
  return {
    calls: days.reduce((a, d) => a + d.calls, 0),
    hit: input + cacheRead > 0 ? cacheRead / (input + cacheRead) : undefined,
    tps: days.flatMap((d) => d.tps),
    ttft: days.flatMap((d) => d.ttft),
  };
}

/** The last three days (today included) against the fortnight before them. */
function shifts(days: Day[]): UsageInsight[] {
  const recent = windowStats(days.slice(-RECENT));
  const prior = windowStats(days.slice(-(RECENT + BASELINE), -RECENT));
  const basisParams = { recentDays: RECENT, recentCalls: recent.calls, priorDays: BASELINE, priorCalls: prior.calls };
  const out: UsageInsight[] = [];

  if (recent.calls >= 20 && prior.calls >= 20 && recent.hit !== undefined && prior.hit !== undefined && prior.hit - recent.hit >= 0.15) {
    out.push({ id: 'cache-drop', severity: 'notice', key: 'usage.insight.cacheDrop', params: { recentPct: recent.hit, priorPct: prior.hit }, basisKey: 'usage.insight.shiftBasis', basisParams });
  }

  if (recent.tps.length >= 10 && prior.tps.length >= 10) {
    const now = percentile(recent.tps, 50)!;
    const before = percentile(prior.tps, 50)!;
    const change = before > 0 ? now / before - 1 : 0;
    const params = { recentTps: round(now, 1), priorTps: round(before, 1), changePct: Math.abs(change) };
    if (change <= -0.3) out.push({ id: 'speed-drop', severity: 'notice', key: 'usage.insight.speedDrop', params, basisKey: 'usage.insight.shiftBasis', basisParams });
    else if (change >= 0.3) out.push({ id: 'speed-rise', severity: 'info', key: 'usage.insight.speedRise', params, basisKey: 'usage.insight.shiftBasis', basisParams });
  }

  if (recent.ttft.length >= 10 && prior.ttft.length >= 10) {
    const now = percentile(recent.ttft, 50)!;
    const before = percentile(prior.ttft, 50)!;
    if (before > 0 && now / before - 1 >= 0.3 && now - before >= 500) {
      out.push({ id: 'ttft-rise', severity: 'notice', key: 'usage.insight.ttftRise', params: { recentMs: now, priorMs: before, changePct: now / before - 1 }, basisKey: 'usage.insight.shiftBasis', basisParams });
    }
  }
  return out;
}

/** Conversations using far more than the typical one in the shown range. */
function heavySessions(rows: readonly UsageByKey[]): UsageInsight[] {
  if (rows.length < 4) return [];
  const values = rows.map(fresh);
  const median = percentile(values, 50) ?? 0;
  const total = values.reduce((a, b) => a + b, 0);
  if (median <= 0 || total <= 0) return [];
  return [...rows]
    .sort((a, b) => fresh(b) - fresh(a))
    .slice(0, 3)
    .filter((r) => fresh(r) > 3 * median)
    .map((r) => ({
      id: 'heavy-session' as const,
      severity: 'info' as const,
      key: 'usage.insight.heavySession',
      params: { title: r.label, sessionTokens: fresh(r), ratio: round(fresh(r) / median, 1), sharePct: fresh(r) / total },
      basisKey: 'usage.insight.heavyBasis',
      basisParams: { sessions: rows.length, medianTokens: median },
      sessionId: r.key,
    }));
}

/**
 * Least-squares line through the last BASELINE complete days, projected over
 * the next `horizon` days. The band assumes independent daily noise (95 %).
 */
export function forecastDaily(values: number[], horizon = 7): UsageForecast | undefined {
  const n = values.length;
  const active = values.filter((v) => v > 0).length;
  if (n < 7 || active < 7) return undefined;
  const xs = values.map((_, i) => i);
  const xm = mean(xs);
  const ym = mean(values);
  const sxx = xs.reduce((a, x) => a + (x - xm) ** 2, 0);
  const slope = xs.reduce((a, x, i) => a + (x - xm) * (values[i]! - ym), 0) / sxx;
  const intercept = ym - slope * xm;
  const fit = (x: number) => intercept + slope * x;
  const ssRes = values.reduce((a, y, i) => a + (y - fit(i)) ** 2, 0);
  const ssTot = values.reduce((a, y) => a + (y - ym) ** 2, 0);
  const sigma = Math.sqrt(ssRes / Math.max(1, n - 2));
  let expected = 0;
  for (let k = 1; k <= horizon; k++) expected += Math.max(0, fit(n - 1 + k));
  const margin = 1.96 * sigma * Math.sqrt(horizon);
  return {
    method: 'linear-daily',
    basisDays: n,
    activeDays: active,
    horizonDays: horizon,
    expected: round(expected),
    low: round(Math.max(0, expected - margin)),
    high: round(expected + margin),
    slopePerDay: round(slope),
    r2: ssTot > 0 ? round(Math.max(0, 1 - ssRes / ssTot), 3) : ssRes === 0 ? 1 : 0,
    meanPerDay: round(ym),
  };
}

export interface AnalyzeOptions {
  now: Date;
  /** Per-conversation usage over the range the page shows. */
  sessionsInRange: readonly UsageByKey[];
}

export function analyzeUsage(records: readonly GenerationRecord[], sessions: ReadonlyMap<string, SessionSummary>, opts: AnalyzeOptions): { insights: UsageInsight[]; forecast?: UsageForecast } {
  const days = dailyRows(records, sessions, opts.now);
  const insights: UsageInsight[] = [];
  const s = spike(days);
  if (s) insights.push(s);
  insights.push(...shifts(days), ...heavySessions(opts.sessionsInRange));
  // Today is still running, so the trend is fitted on complete days only.
  const forecast = forecastDaily(days.slice(-(BASELINE + 1), -1).map((d) => d.tokens));
  const rank = { warn: 0, notice: 1, info: 2 } as const;
  insights.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { insights, forecast };
}
