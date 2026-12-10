import { agentState } from '../../agents/tracker.js';
import { LOOKBACK_DAYS } from '../../core/analysis.js';
import { buildAttention } from '../../core/attention.js';
import { analyzeBuckets, planQuota, recoveries } from '../../core/quota.js';
import { aggregateUsage } from '../../core/usage.js';
import type { AttentionResponse, ContextReport, QuotaReport, SessionSummary } from '../../shared/api.js';
import { HttpError } from '../http.js';
import { intParam, json, memo } from '../route-util.js';
import { mapSettled } from '../../core/concurrency.js';
import { DAY_MS } from '../services/usage.js';
import { accountHash } from '../store/quota-history.js';
import type { RouteContext } from './types.js';

/** Quota intelligence, and the attention list built from the same readings. */
export function registerQuotaRoutes({ deps, routes, services }: RouteContext): void {
  const { settings } = deps;

  routes.set('GET /api/quota', async ({ url }) => {
    const days = intParam(url, 'days', 7, 1, 35);
    const snapshot = await services.host();
    if (!snapshot.connection.connected) throw new HttpError(503, snapshot.connection.error ?? 'host not connected', 'host_unreachable');
    if (!snapshot.quota) throw new HttpError(502, 'the host did not return quota', 'host_no_quota');
    const now = Date.now();
    const account = accountHash(snapshot.account?.email);
    const all = (deps.quotaHistory?.list() ?? []).filter((s) => s.account === account);
    // Token efficiency is optional: the quota report stands without the local records.
    const usage = await services.usage.local(now - 8 * DAY_MS).catch(() => null);
    const lowAt = settings.get().quotaAlerts.lowAt;
    const buckets = analyzeBuckets({
      groups: snapshot.quota,
      snapshots: all,
      account,
      records: usage?.records ?? [],
      sessions: new Map((usage?.list ?? []).map((s) => [s.id, s])),
      now,
      lowAt,
    });
    const from = now - days * DAY_MS;
    const inRange = all.filter((s) => Date.parse(s.at) >= from);
    const history = buckets.map((b) => ({
      key: b.key,
      points: [...inRange.flatMap((s): [number, number][] => {
        const x = s.samples.find((v) => v.key === b.key);
        return x ? [[Date.parse(s.at), x.remaining]] : [];
      }), [now, b.remaining] as [number, number]],
    }));
    const data: QuotaReport = {
      buckets,
      history,
      recoveries: recoveries(all, account).filter((r) => Date.parse(r.at) >= from),
      plan: planQuota(buckets, lowAt, now),
      snapshots: inRange.slice(-50).reverse(),
      tracking: { since: all[0]?.at, count: all.length, intervalMin: deps.quotaIntervalMin ?? 5 },
      sources: { remaining: 'official', history: 'parsed', forecast: 'estimated' },
      generatedAt: new Date(now).toISOString(),
    };
    return json(data);
  });

  // ── Attention: what matters right now ─────────────────────────────────
  const attentionInsights = memo(60_000, async () => {
    const { list, records, scanned, failed } = await services.usage.local(Date.now() - LOOKBACK_DAYS * DAY_MS);
    return aggregateUsage(records, new Map(list.map((s) => [s.id, s])), { days: 7, now: new Date(), pricing: [], sessionsScanned: scanned, sessionsFailed: failed }).insights;
  });

  routes.set('GET /api/attention', async () => {
    const skipped: string[] = [];
    const snapshot = await services.host();
    const connected = snapshot.connection.connected;
    let list: SessionSummary[] = [];
    if (connected) {
      try {
        list = await services.sessions();
      } catch {
        skipped.push('sessions');
      }
    }
    const running = list.filter((s) => s.running).slice(0, 4);
    const [states, contexts, insights, ws] = await Promise.all([
      mapSettled(running, 2, (s) => services.tracker.steps(s)),
      // The window's feed reads the same conversations every few seconds: its reading is reused.
      mapSettled(running, 2, (s) => services.contexts.report(s, 2000)),
      connected ? attentionInsights().catch(() => (skipped.push('usage'), [])) : Promise.resolve([]),
      connected ? services.workspace().catch(() => (skipped.push('workspace'), undefined)) : Promise.resolve(undefined),
    ]);
    if (states.some((x) => x instanceof Error)) skipped.push('agents');
    if (contexts.some((x) => x instanceof Error)) skipped.push('context');
    const data: AttentionResponse = {
      items: buildAttention({
        connected,
        quota: snapshot.quota,
        quotaLowAt: settings.get().quotaAlerts.lowAt,
        quotaForecasts: services.forecasts.reports(snapshot) ?? undefined,
        agents: running.map((s, i) => {
          const steps = states[i];
          return { session: s, state: agentState(s, steps instanceof Error ? undefined : steps) };
        }),
        contexts: contexts.filter((c): c is ContextReport => Boolean(c) && !(c instanceof Error)),
        insights,
        workspace: ws?.current,
      }),
      skipped,
      generatedAt: new Date().toISOString(),
    };
    return json(data);
  });
}
