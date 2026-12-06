import type { CompactionStats, PriceRule, ReliabilityStats, SessionSummary, TokenTotals, UsageBucket, UsageByKey, UsageDay, UsageReport, UsageSeries } from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';
import { analyzeUsage } from './analysis.js';

export const emptyTotals = (): TokenTotals => ({ input: 0, cacheRead: 0, output: 0, thinking: 0, calls: 0 });

function add(t: TokenTotals, r: GenerationRecord): void {
  t.input += r.input;
  t.cacheRead += r.cacheRead;
  t.output += r.output;
  t.thinking += r.thinking;
  t.calls += 1;
}

/** Prompt (fresh + cached) plus output: the "tokens used" figure everywhere in ZeroG. */
export const tokensOf = (t: Pick<TokenTotals, 'input' | 'cacheRead' | 'output'>): number => t.input + t.cacheRead + t.output;

export function percentile(values: number[], p: number): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date (YYYY-MM-DD) of an instant. */
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local hour key, YYYY-MM-DDTHH. */
export const localHour = (date: Date): string => `${localDay(date)}T${pad(date.getHours())}`;

/** Monday 00:00 (local) of the week containing `date`. */
export function weekStart(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/** When a call happened: its transcript time, else the session's last change (a real upper bound). */
export function recordTime(r: GenerationRecord, sessions: ReadonlyMap<string, SessionSummary>): Date | undefined {
  const when = r.time ?? sessions.get(r.sessionId)?.modifiedAt;
  if (!when) return undefined;
  const at = new Date(when);
  return Number.isNaN(at.getTime()) ? undefined : at;
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

export function findPrice(model: string, rules: readonly PriceRule[]): PriceRule | undefined {
  return rules.find((r) => r.pattern.trim() && globToRegExp(r.pattern).test(model));
}

/** USD for one record, or undefined when no price rule matches the model. A call without tokens costs nothing, priced or not. */
export function estimateCost(r: Pick<GenerationRecord, 'model' | 'input' | 'output' | 'cacheRead'>, rules: readonly PriceRule[]): number | undefined {
  if (r.input + r.output + r.cacheRead === 0) return 0;
  const rule = findPrice(r.model, rules);
  if (!rule) return undefined;
  // A long prompt moves the whole call to the higher tier, as the providers bill it.
  const price = rule.longContext && r.input + r.cacheRead > rule.longContext.above ? rule.longContext : rule;
  return (r.input * price.inputPerMTok + r.output * price.outputPerMTok + r.cacheRead * price.cacheReadPerMTok) / 1_000_000;
}

/** Whole response time of a call, when the host reported both phases. */
export const responseMs = (r: GenerationRecord): number | undefined => (r.ttftMs !== undefined && r.streamMs !== undefined ? r.ttftMs + r.streamMs : undefined);

/**
 * Streams shorter than this were delivered in one burst after being buffered (seen live:
 * 252 tokens "streamed" in 68 ms), so they say nothing about generation speed.
 */
export const MIN_TIMED_STREAM_MS = 1000;

/** Output tokens per second while streaming; undefined when the call cannot be timed. */
export const outputTps = (r: GenerationRecord): number | undefined =>
  r.streamMs !== undefined && r.streamMs >= MIN_TIMED_STREAM_MS && r.output > 0 ? r.output / (r.streamMs / 1000) : undefined;

interface Bucket {
  key: string;
  label: string;
  totals: TokenTotals;
  ttft: number[];
  response: number[];
  tps: number[];
  retriedCalls: number;
  retries: number;
  cost?: number;
}

function bucket(map: Map<string, Bucket>, key: string, label: string): Bucket {
  let b = map.get(key);
  if (!b) {
    b = { key, label, totals: emptyTotals(), ttft: [], response: [], tps: [], retriedCalls: 0, retries: 0 };
    map.set(key, b);
  }
  return b;
}

function finish(map: Map<string, Bucket>): UsageByKey[] {
  return [...map.values()]
    .map((b) => ({
      key: b.key,
      label: b.label,
      ...b.totals,
      ttftMedianMs: percentile(b.ttft, 50),
      responseMedianMs: percentile(b.response, 50),
      outputTps: percentile(b.tps, 50),
      retriedCalls: b.retriedCalls,
      retries: b.retries,
      estimatedCostUsd: b.cost,
    }))
    .sort((a, b) => tokensOf(b) - tokensOf(a));
}

/** Ordered, gap-free buckets between two instants; `next` advances a bucket start in place. */
function timeBuckets(from: Date, to: Date, keyOf: (d: Date) => string, next: (d: Date) => void): Map<string, UsageBucket> {
  const out = new Map<string, UsageBucket>();
  for (const d = new Date(from); d <= to; next(d)) {
    const key = keyOf(d);
    if (!out.has(key)) out.set(key, { key, start: d.toISOString(), ...emptyTotals() });
  }
  return out;
}

/**
 * Context compactions found in the official records: a call whose checkpoint
 * index rose over the previous call of the same conversation. Calls before the
 * first one seen are unknown, so a conversation is never assumed to start at 0.
 */
export function compactionEvents(records: readonly GenerationRecord[], sessions: ReadonlyMap<string, SessionSummary>, from?: Date, to?: Date): CompactionStats['events'] {
  const bySession = new Map<string, GenerationRecord[]>();
  for (const r of records) {
    const list = bySession.get(r.sessionId);
    if (list) list.push(r);
    else bySession.set(r.sessionId, [r]);
  }
  const events: CompactionStats['events'] = [];
  for (const [sessionId, list] of bySession) {
    list.sort((a, b) => a.ordinal - b.ordinal);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1]!;
      const cur = list[i]!;
      if (prev.checkpointIndex < 0 || cur.checkpointIndex <= prev.checkpointIndex) continue;
      const at = recordTime(cur, sessions);
      if (from && (!at || at < from)) continue;
      if (to && at && at > to) continue;
      events.push({
        sessionId,
        title: sessions.get(sessionId)?.title || sessionId.slice(0, 8),
        time: cur.time,
        checkpoint: cur.checkpointIndex,
        contextBefore: prev.contextUsed || undefined,
        contextAfter: cur.contextUsed || undefined,
      });
    }
  }
  return events.sort((a, b) => (b.time ?? '').localeCompare(a.time ?? ''));
}

export interface AggregateOptions {
  /** The last N calendar days up to `now`; ignored when `from` is given. */
  days?: number;
  /** An explicit range (see core/usage-range.ts); `to` defaults to `now`. */
  from?: Date;
  to?: Date;
  now: Date;
  pricing: readonly PriceRule[];
  sessionsScanned: number;
  sessionsFailed: number;
  /** Multi-device usage: this computer's id and every device's name. */
  devices?: { local: string; name: (id: string) => string };
}

/**
 * Aggregates official per-call usage into the report the UI renders.
 * Calls without a transcript timestamp fall back to the session's last
 * modification time so they still land in a day (never invented: the
 * session timestamp is a real upper bound).
 *
 * `records` may reach further back than `days`: the analysis looks at the
 * last four weeks whatever range is shown.
 */
export function aggregateUsage(records: readonly GenerationRecord[], sessions: ReadonlyMap<string, SessionSummary>, opts: AggregateOptions): UsageReport {
  const end = new Date(opts.to ?? opts.now);
  const start = new Date(end);
  if (opts.from) start.setTime(opts.from.getTime());
  else {
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((opts.days ?? 30) - 1));
  }
  const today = localDay(opts.now);
  const firstDay = new Date(start);
  firstDay.setHours(0, 0, 0, 0);

  const totals = emptyTotals();
  const todayTotals = emptyTotals();
  const days = new Map<string, UsageDay>();
  for (let d = new Date(firstDay); d <= end; d.setDate(d.getDate() + 1)) {
    const key = localDay(d);
    days.set(key, { date: key, ...emptyTotals() });
  }

  const hourFrom = new Date(end);
  hourFrom.setMinutes(0, 0, 0);
  hourFrom.setHours(hourFrom.getHours() - 47);
  const hourly = timeBuckets(hourFrom, end, localHour, (d) => d.setHours(d.getHours() + 1));
  const hourOfDay: UsageBucket[] = Array.from({ length: 24 }, (_, h) => {
    const d = new Date(start);
    d.setHours(h, 0, 0, 0);
    return { key: String(h), start: d.toISOString(), ...emptyTotals() };
  });
  const weekly = timeBuckets(weekStart(start), end, (d) => localDay(d), (d) => d.setDate(d.getDate() + 7));
  const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const monthly = timeBuckets(new Date(start.getFullYear(), start.getMonth(), 1), end, monthKey, (d) => d.setMonth(d.getMonth() + 1));
  const yearly = timeBuckets(new Date(start.getFullYear(), 0, 1), end, (d) => String(d.getFullYear()), (d) => d.setFullYear(d.getFullYear() + 1));

  const byModel = new Map<string, Bucket>();
  const bySession = new Map<string, Bucket>();
  const byWorkspace = new Map<string, Bucket>();
  const byDevice = new Map<string, Bucket>();
  const ttft: number[] = [];
  const stream: number[] = [];
  const response: number[] = [];
  const tps: number[] = [];
  const unpriced = new Set<string>();
  const reliability: ReliabilityStats = { calls: 0, retriedCalls: 0, retries: 0 };
  let cost = 0;
  let pricedAny = false;
  let last: { r: GenerationRecord; at: Date } | undefined;

  for (const r of records) {
    const at = recordTime(r, sessions);
    if (!at || at > end) continue;
    if (at >= hourFrom) {
      const h = hourly.get(localHour(at));
      if (h) add(h, r);
    }
    if (at < start) continue;
    const session = sessions.get(r.sessionId);
    const day = localDay(at);
    if (r.time && (!last || at > last.at)) last = { r, at };

    add(totals, r);
    if (day === today) add(todayTotals, r);
    const dayRow = days.get(day);
    if (dayRow) add(dayRow, r);
    add(hourOfDay[at.getHours()]!, r);
    const w = weekly.get(localDay(weekStart(at)));
    if (w) add(w, r);
    const m = monthly.get(monthKey(at));
    if (m) add(m, r);
    const y = yearly.get(String(at.getFullYear()));
    if (y) add(y, r);

    const recordCost = estimateCost(r, opts.pricing);
    if (recordCost === undefined) unpriced.add(r.model);
    else {
      cost += recordCost;
      pricedAny = true;
    }

    const resp = responseMs(r);
    const speed = outputTps(r);
    reliability.calls++;
    if (r.retries > 0) {
      reliability.retriedCalls++;
      reliability.retries += r.retries;
    }

    const workspace = session?.workspaces[0] ?? '';
    const device = opts.devices ? (r.device ?? opts.devices.local) : undefined;
    for (const [map, key, label] of [
      [byModel, r.model, r.modelLabel ?? r.model],
      [bySession, r.sessionId, session?.title || r.sessionId.slice(0, 8)],
      [byWorkspace, workspace, workspace],
      ...(device !== undefined ? ([[byDevice, device, opts.devices!.name(device)]] as const) : []),
    ] as const) {
      const b = bucket(map, key, label);
      add(b.totals, r);
      if (r.ttftMs !== undefined) b.ttft.push(r.ttftMs);
      if (resp !== undefined) b.response.push(resp);
      if (speed !== undefined) b.tps.push(speed);
      if (r.retries > 0) {
        b.retriedCalls++;
        b.retries += r.retries;
      }
      if (recordCost !== undefined) b.cost = (b.cost ?? 0) + recordCost;
    }

    if (r.ttftMs !== undefined) ttft.push(r.ttftMs);
    if (r.streamMs !== undefined && r.streamMs > 0) stream.push(r.streamMs);
    if (resp !== undefined) response.push(resp);
    if (speed !== undefined) tps.push(speed);
  }
  if (reliability.calls > 0) reliability.firstTryRate = (reliability.calls - reliability.retriedCalls) / reliability.calls;

  const events = compactionEvents(records, sessions, start, end);
  const compactions: CompactionStats = { total: events.length, sessions: new Set(events.map((e) => e.sessionId)).size, events: events.slice(0, 50) };
  const sessionRows = finish(bySession).map((row) => (sessions.get(row.key)?.status === 'remote' ? { ...row, remote: true } : row));
  const { insights, forecast } = analyzeUsage(records, sessions, { now: end, sessionsInRange: sessionRows });

  const prompt = totals.input + totals.cacheRead;
  const series: UsageSeries = {
    hourly: [...hourly.values()],
    hourOfDay,
    weekly: [...weekly.values()],
    monthly: [...monthly.values()],
    yearly: [...yearly.values()],
  };
  return {
    days: days.size,
    from: start.toISOString(),
    to: end.toISOString(),
    totals,
    today: todayTotals,
    cacheHitRate: prompt > 0 ? totals.cacheRead / prompt : undefined,
    latency: {
      ttftP50Ms: percentile(ttft, 50),
      ttftP90Ms: percentile(ttft, 90),
      streamP50Ms: percentile(stream, 50),
      responseP50Ms: percentile(response, 50),
      responseP90Ms: percentile(response, 90),
      outputTps: percentile(tps, 50),
    },
    daily: [...days.values()],
    series,
    reliability,
    compactions,
    insights,
    forecast,
    lastCall: last && {
      time: last.at.toISOString(),
      model: last.r.model,
      modelLabel: last.r.modelLabel,
      output: last.r.output,
      ttftMs: last.r.ttftMs,
      streamMs: last.r.streamMs,
      outputTps: outputTps(last.r),
    },
    byModel: finish(byModel),
    bySession: sessionRows,
    byWorkspace: finish(byWorkspace),
    ...(opts.devices ? { byDevice: finish(byDevice), localDevice: opts.devices.local } : {}),
    estimatedCostUsd: pricedAny ? cost : undefined,
    unpricedModels: [...unpriced].sort(),
    sessionsScanned: opts.sessionsScanned,
    sessionsFailed: opts.sessionsFailed,
    sources: { tokens: 'official', timestamps: 'parsed', cost: 'estimated' },
    generatedAt: new Date().toISOString(),
  };
}

const CSV_HEADER = ['time', 'session_id', 'session_title', 'workspace', 'model', 'provider', 'input_tokens', 'cache_read_tokens', 'output_tokens', 'thinking_tokens', 'ttft_ms', 'stream_ms', 'context_used', 'context_max', 'retries', 'checkpoint_index', 'estimated_cost_usd', 'device'];

function csvCell(value: unknown): string {
  const s = value === undefined || value === null ? '' : String(value);
  // Neutralise spreadsheet formula injection, then quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function recordsToCsv(records: readonly GenerationRecord[], sessions: ReadonlyMap<string, SessionSummary>, pricing: readonly PriceRule[], devices?: { local: string; name: (id: string) => string }): string {
  const rows = [CSV_HEADER.join(',')];
  for (const r of records) {
    const s = sessions.get(r.sessionId);
    const cost = estimateCost(r, pricing);
    rows.push(
      [r.time ?? '', r.sessionId, s?.title ?? '', s?.workspaces[0] ?? '', r.model, r.provider ?? '', r.input, r.cacheRead, r.output, r.thinking, r.ttftMs ?? '', r.streamMs ?? '', r.contextUsed, r.contextMax, r.retries, r.checkpointIndex, cost === undefined ? '' : cost.toFixed(6), devices ? devices.name(r.device ?? devices.local) : '']
        .map(csvCell)
        .join(','),
    );
  }
  return `﻿${rows.join('\r\n')}\r\n`;
}
