// Small helpers over generation records: when a call happened, how fast it was, percentiles.
// Shared by usage.ts and analysis.ts (which usage.ts also uses).
import type { SessionSummary } from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';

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
