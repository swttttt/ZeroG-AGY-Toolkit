import { analyzeBuckets } from '../../core/quota.js';
import type { HostSnapshot, QuotaBucketReport, QuotaSnapshot } from '../../shared/api.js';
import { accountHash } from '../store/quota-history.js';

/** A forecast is an estimate from the pace; worked out again at least this often even when nothing changed. */
const MAX_AGE_MS = 60_000;

export interface QuotaForecastDeps {
  /** Recorded quota readings; without them every bucket has only its live value. */
  history?: () => readonly QuotaSnapshot[];
  /** The user's low-quota threshold (settings.quotaAlerts.lowAt). */
  lowAt: () => number;
}

/**
 * Pace and run-out forecasts of the live quota, shared by the attention list and Antigravity's
 * window. They change only with a new reading or a new live value, so they are worked out once
 * per change (and once a minute), however many pages and windows ask.
 */
export class QuotaForecasts {
  private cache: { key: string; at: number; reports: QuotaBucketReport[] } | null = null;

  constructor(private readonly deps: QuotaForecastDeps) {}

  /** Recorded readings, oldest first. */
  history(): readonly QuotaSnapshot[] {
    return this.deps.history?.() ?? [];
  }

  /** Every live bucket with its pace and forecast; null when the host gave no quota. */
  reports(snap: Pick<HostSnapshot, 'quota' | 'account'>): QuotaBucketReport[] | null {
    if (!snap.quota) return null;
    const history = this.history();
    const account = accountHash(snap.account?.email);
    const lowAt = this.deps.lowAt();
    const key = `${history.length}|${history.at(-1)?.at ?? ''}|${account ?? ''}|${lowAt}|${JSON.stringify(snap.quota.map((g) => [g.name, g.buckets.map((b) => [b.id, b.remainingFraction, b.resetTime])]))}`;
    const now = Date.now();
    if (this.cache?.key === key && now - this.cache.at < MAX_AGE_MS) return this.cache.reports;
    const reports = analyzeBuckets({ groups: snap.quota, snapshots: history, account, records: [], sessions: new Map(), now, lowAt });
    this.cache = { key, at: now, reports };
    return reports;
  }
}
