import type { HostSnapshot, QuotaAlerts } from './api.js';

/** A rise of at least this much counts as a refill, not rounding noise. */
const RISE = 0.05;

export interface QuotaReading {
  group: string;
  window: string;
  remaining: number;
}

export interface QuotaSeen {
  /** Readings of different accounts are never compared. */
  account: string | undefined;
  buckets: Map<string, QuotaReading>;
}

export type QuotaNotice = { kind: 'low' | 'recovered'; group: string; window: string; remaining: number };

export function quotaSeen(host: HostSnapshot): QuotaSeen | null {
  if (!host.connection.connected || !host.quota) return null;
  const buckets = new Map<string, QuotaReading>();
  for (const g of host.quota) for (const b of g.buckets) buckets.set(`${g.name}|${b.id}`, { group: g.name, window: b.window, remaining: b.remainingFraction });
  return { account: host.account?.email, buckets };
}

/**
 * Notices for real changes between two official readings: a bucket drops to
 * the user's threshold, or a bucket that was at or under it is refilled.
 */
export function quotaNotices(prev: QuotaSeen | null, next: QuotaSeen | null, alerts: QuotaAlerts): QuotaNotice[] {
  if (!prev || !next || prev.account !== next.account) return [];
  const out: QuotaNotice[] = [];
  for (const [key, now] of next.buckets) {
    const before = prev.buckets.get(key);
    if (!before) continue;
    if (before.remaining > alerts.lowAt && now.remaining <= alerts.lowAt) out.push({ kind: 'low', ...now });
    else if (alerts.notifyRecovered && before.remaining <= alerts.lowAt && now.remaining - before.remaining >= RISE) out.push({ kind: 'recovered', ...now });
  }
  return out;
}
