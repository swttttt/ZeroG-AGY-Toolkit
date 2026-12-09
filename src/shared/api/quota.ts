import type { DataTier } from './host.js';
import type { InsightSeverity } from './usage.js';
import type { WeeklyPaceRef } from './window.js';

// ── Quota intelligence ────────────────────────────────────────────────────

/** One bucket's reading in a snapshot. `remaining` is the host's own fraction. */
export interface QuotaSample {
  key: string;
  group: string;
  label: string;
  window: string;
  remaining: number;
  resetTime?: string;
}

export interface QuotaSnapshot {
  at: string;
  /** Short hash of the account, so series of different accounts never mix. Never the address itself. */
  account?: string;
  samples: QuotaSample[];
}

/** Consumption pace from recorded snapshots: fraction of the bucket per hour. */
export interface QuotaPace {
  perHour: number;
  /** 95 % band of the fitted slope. */
  low: number;
  high: number;
  points: number;
  spanHours: number;
}

export interface QuotaBucketReport {
  key: string;
  group: string;
  label: string;
  window: string;
  remaining: number;
  resetTime?: string;
  /** Recorded readings in the analysis window; fewer than 3 means no pace yet. */
  observed: number;
  pace?: QuotaPace;
  /** At this pace: when it runs out (with the band) and what is left at reset. */
  forecast?: { emptyAt?: string; earliest?: string; latest?: string; beforeReset: boolean; remainingAtReset?: number };
  /** Hours of readings still needed before there is a forecast (see forecastMinHours). */
  forecastIn?: number;
  /** Highest pace that still lasts until the reset. */
  sustainablePerHour?: number;
  /** Tokens the group's models used per 1 % of this bucket (estimated). */
  efficiency?: { tokens: number; consumed: number; tokensPerPct: number };
  /** Weekly or daily buckets: what can be spent per day until the reset. */
  budget?: { perDay: number; tokensPerDay?: number; days: number };
  /** 7-day uniform-pace reference for weekly buckets. */
  weeklyRef?: WeeklyPaceRef;
}

export interface QuotaRecovery {
  key: string;
  group: string;
  label: string;
  window: string;
  at: string;
  from: number;
  to: number;
}

export interface QuotaPlanItem {
  id: string;
  severity: InsightSeverity;
  key: string;
  params: Record<string, string | number>;
}

export interface QuotaReport {
  buckets: QuotaBucketReport[];
  /** Remaining over time per bucket, oldest first: [epoch ms, fraction]. */
  history: { key: string; points: [number, number][] }[];
  recoveries: QuotaRecovery[];
  plan: QuotaPlanItem[];
  snapshots: QuotaSnapshot[];
  tracking: { since?: string; count: number; intervalMin: number };
  sources: { remaining: DataTier; history: DataTier; forecast: DataTier };
  generatedAt: string;
}

export interface QuotaAlerts {
  /** Warn when a bucket's remaining fraction is at or below this. */
  lowAt: number;
  /** Tell the user when a bucket that was low or empty is reset. */
  notifyRecovered: boolean;
}

/**
 * System notifications ZeroG adds while no Antigravity window is in front.
 * Approval requests and finished tasks are Antigravity's own notifications
 * (its "Enable notifications for agent" setting); ZeroG does not repeat them.
 */
export interface SystemNotify {
  /** A quota bucket drops to the alert threshold, or is refilled (follows quotaAlerts). */
  quota: boolean;
  /** A running conversation's context reaches CONTEXT_NOTIFY_AT. */
  context: boolean;
}

/** Context use at which a running conversation counts as nearly full (the critical band). */
export const CONTEXT_NOTIFY_AT = 0.85;

export type SystemNotice =
  | { kind: 'quota-low' | 'quota-recovered'; group: string; window: string; remaining: number }
  | { kind: 'context'; sessionId: string; title: string; utilization: number }
  | { kind: 'update'; version: string }
  /** The signed-in account runs low and a saved account still has quota (accountAutoSwitch "suggest"). */
  | { kind: 'account-suggest'; to: string; group: string; remaining: number }
  | { kind: 'test' };

/**
 * shown: handed to the system; focused: a window was in front, so nothing was shown;
 * no-window: no Antigravity window attached; off: in-window components are off;
 * denied: Antigravity has no notification permission.
 */
export type SystemNotifyResult = 'shown' | 'focused' | 'no-window' | 'off' | 'denied' | 'failed';

export interface SystemNotifyTestResponse {
  result: SystemNotifyResult;
}
