// Usage: Token totals, series, forecasts, insights and the request list.
import type { DataTier } from './host.js';

export interface TokenTotals {
  input: number;
  cacheRead: number;
  output: number;
  thinking: number;
  calls: number;
}

/**
 * The "tokens" figure everywhere in ZeroG: new prompt tokens plus output (thinking included).
 * Cache reads stay out of it and are always shown on their own: every call reads the whole
 * conversation again from the cache, so they grow with each call (a long conversation reads
 * tens of millions) and make up nine tenths of any sum that includes them, at a tenth of the price.
 */
export const tokensUsed = (t: { input: number; output: number }): number => t.input + t.output;

export interface UsageDay extends TokenTotals {
  date: string; // YYYY-MM-DD in the server's local time zone
}

export interface UsageByKey extends TokenTotals {
  key: string;
  label: string;
  ttftMedianMs?: number;
  /** First token + streaming, median over calls that report both. */
  responseMedianMs?: number;
  /** Output tokens per second while streaming, median over calls. */
  outputTps?: number;
  /** Calls that needed at least one retry, and the retries they took. */
  retriedCalls: number;
  retries: number;
  estimatedCostUsd?: number;
  /** A conversation from another computer (multi-device usage): nothing to open here. */
  remote?: boolean;
}

export interface LatencyStats {
  ttftP50Ms?: number;
  ttftP90Ms?: number;
  streamP50Ms?: number;
  /** Whole response time (first token + streaming), over calls that report both. */
  responseP50Ms?: number;
  responseP90Ms?: number;
  /** Output tokens per second of streaming, median over calls. */
  outputTps?: number;
}

/** A time bucket of usage; `start` is the bucket's first instant (local time). */
export interface UsageBucket extends TokenTotals {
  key: string;
  start: string;
}

/**
 * From the host's retry records on calls that produced a response. Calls that
 * failed for good are not in the host's generation list, so this is the share
 * of answered calls that needed no retry, not an overall success rate.
 */
export interface ReliabilityStats {
  calls: number;
  retriedCalls: number;
  retries: number;
  firstTryRate?: number;
}

/** Context compactions: a call whose checkpoint index is higher than the previous call's. */
export interface CompactionStats {
  total: number;
  sessions: number;
  events: { sessionId: string; title: string; time?: string; checkpoint: number; contextBefore?: number; contextAfter?: number }[];
}

export type InsightSeverity = 'info' | 'notice' | 'warn';

/** A finding from local analysis. Always tier "estimated"; `basis` says how it was computed. */
export interface UsageInsight {
  id: 'spike' | 'cache-drop' | 'speed-drop' | 'speed-rise' | 'ttft-rise' | 'heavy-session';
  severity: InsightSeverity;
  /** i18n key + params for the finding and for its basis. */
  key: string;
  params: Record<string, string | number>;
  basisKey: string;
  basisParams: Record<string, string | number>;
  sessionId?: string;
}

/** Linear trend of daily tokens, projected forward. Estimated, never official. */
export interface UsageForecast {
  method: 'linear-daily';
  /** Complete days fitted (today, still in progress, is left out). */
  basisDays: number;
  activeDays: number;
  horizonDays: number;
  expected: number;
  low: number;
  high: number;
  /** Change in tokens per day per day, from the fitted line. */
  slopePerDay: number;
  /** Coefficient of determination of the fit, 0..1. */
  r2: number;
  meanPerDay: number;
}

export interface UsageSeries {
  /** Last 48 hours, one bucket per local hour. */
  hourly: UsageBucket[];
  /** Calls and tokens by local hour of day (0–23) over the range. */
  hourOfDay: UsageBucket[];
  /** Weeks start on Monday. */
  weekly: UsageBucket[];
  monthly: UsageBucket[];
  yearly: UsageBucket[];
}

/** Time ranges of the usage page; quota-* follow Antigravity's own quota cycles. */
export type UsageRange = 'today' | '24h' | 'yesterday' | 'week' | 'month' | '7d' | '30d' | '90d' | '365d' | 'all' | 'quota-weekly' | 'quota-5h' | 'custom';

/** A quota window's current cycle: one window length before the reset Antigravity reports. */
export interface UsageQuotaCycle {
  window: string;
  start: string;
  reset: string;
}

/** Cross-filters of the usage page; a missing key means "all". account "" = not known. */
export interface UsageFilters {
  model?: string;
  workspace?: string;
  session?: string;
  account?: string;
  /** Device id from the shared usage folder. */
  device?: string;
}

export interface UsageFacet {
  key: string;
  label: string;
  calls: number;
  tokens: number;
}

export interface UsageFacets {
  models: UsageFacet[];
  workspaces: UsageFacet[];
  /** Inferred from ZeroG's sign-in log; key "" = calls with no known account. */
  accounts: UsageFacet[];
  /** Only while multi-device usage is on: this computer first, then the others. */
  devices: UsageFacet[];
}

export type UsageRequestFlag = 'retried' | 'cacheDrop' | 'compaction';

export type UsageRequestSort = 'time' | 'tokens' | 'output' | 'ttft' | 'cost';

/** One model call, as Antigravity recorded it, with flags derived from its conversation. */
export interface UsageRequest {
  sessionId: string;
  title: string;
  workspace: string;
  ordinal: number;
  stepIndex: number;
  time?: string;
  /** No transcript time: `time` is the conversation's last change (an upper bound). */
  timeFromSession: boolean;
  model: string;
  modelLabel?: string;
  input: number;
  cacheRead: number;
  output: number;
  thinking: number;
  cacheHit?: number;
  /** The previous call of the same conversation, for the cache-drop basis. */
  prevCacheHit?: number;
  ttftMs?: number;
  streamMs?: number;
  outputTps?: number;
  contextUsed: number;
  contextMax: number;
  retries: number;
  checkpoint: number;
  /** The checkpoint index rose over the previous call: the context was compacted. */
  compaction: boolean;
  cacheDrop: boolean;
  /** Account signed in at the time, from ZeroG's sign-in log (inferred). */
  account?: string;
  /** Device the call was made on, while multi-device usage is on. */
  device?: string;
  /** Read from another computer's usage file: there is no conversation to open here. */
  remote?: boolean;
  /** Name of that computer. */
  deviceName?: string;
  costUsd?: number;
}

export interface UsageRequestsResponse {
  range: UsageRange;
  from: string;
  to: string;
  filters: UsageFilters;
  sessionTitle?: string;
  /** Calls matching range and filters, before the flag filter; and how many carry each flag. */
  counts: { calls: number; retried: number; cacheDrop: number; compaction: number };
  /** Rows after the flag filter, before paging. */
  total: number;
  offset: number;
  limit: number;
  rows: UsageRequest[];
  /** First moment ZeroG's sign-in log covers (accounts before it are unknown). */
  accountsSince?: string;
  generatedAt: string;
}

export interface UsageReport {
  /** Set by /api/usage: the range, filters and what can be picked. */
  range?: UsageRange;
  filters?: UsageFilters;
  facets?: UsageFacets;
  cycles?: UsageQuotaCycle[];
  sessionTitle?: string;
  accountsSince?: string;
  /** Calls in the range and filters that carry each request flag. */
  requestFlags?: { retried: number; cacheDrop: number; compaction: number };
  days: number;
  from: string;
  to: string;
  totals: TokenTotals;
  today: TokenTotals;
  cacheHitRate?: number;
  latency: LatencyStats;
  daily: UsageDay[];
  series: UsageSeries;
  reliability: ReliabilityStats;
  compactions: CompactionStats;
  insights: UsageInsight[];
  forecast?: UsageForecast;
  /** The most recent completed call in the range (the host reports no in-flight token counts). */
  lastCall?: { time: string; model: string; modelLabel?: string; output: number; ttftMs?: number; streamMs?: number; outputTps?: number };
  byModel: UsageByKey[];
  bySession: UsageByKey[];
  byWorkspace: UsageByKey[];
  /** Only while multi-device usage is on. */
  byDevice?: UsageByKey[];
  /** This computer's device id, while multi-device usage is on. */
  localDevice?: string;
  estimatedCostUsd?: number;
  /** Models seen without a configured price — cost is incomplete for them. */
  unpricedModels: string[];
  sessionsScanned: number;
  sessionsFailed: number;
  sources: { tokens: DataTier; timestamps: DataTier; cost: DataTier };
  generatedAt: string;
}
