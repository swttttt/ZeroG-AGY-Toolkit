import { LOOKBACK_DAYS } from '../../core/analysis.js';
import { WINDOW_HOURS } from '../../core/quota.js';
import { aggregateUsage, localDay, recordTime, recordsToCsv } from '../../core/usage.js';
import { quotaCycles, resolveUsageRange, UsageRangeError, type ResolvedUsageRange } from '../../core/usage-range.js';
import { hasFlag, matchesFilters, sortRequests, usageFacets } from '../../core/usage-requests.js';
import { isSessionId } from '../../host/paths.js';
import type { UsageFilters, UsageReport, UsageRequest, UsageRequestFlag, UsageRequestSort, UsageRequestsResponse } from '../../shared/api.js';
import { activePricing } from '../../shared/pricing.js';
import { HttpError } from '../http.js';
import { intParam, json } from '../route-util.js';
import { DAY_MS } from '../services/usage.js';
import type { RouteContext } from './types.js';

const REQUEST_FLAGS: readonly UsageRequestFlag[] = ['retried', 'cacheDrop', 'compaction'];
const REQUEST_SORTS: readonly UsageRequestSort[] = ['time', 'tokens', 'output', 'ttft', 'cost'];

/** Filters of the usage views. workspace="" means conversations without a folder, account="" calls with no known account. */
export function usageFilters(p: URLSearchParams): UsageFilters {
  const f: UsageFilters = {};
  const model = p.get('model');
  if (model) f.model = model.slice(0, 300);
  const workspace = p.get('workspace');
  if (workspace !== null) f.workspace = workspace.slice(0, 2000);
  const session = p.get('session');
  if (session) {
    if (!isSessionId(session)) throw new HttpError(400, 'session must be a conversation id', 'bad_param');
    f.session = session;
  }
  const account = p.get('account');
  if (account !== null) {
    if (account && !/^[0-9a-f]{12}$/.test(account)) throw new HttpError(400, 'account must be an account id', 'bad_param');
    f.account = account;
  }
  const device = p.get('device');
  if (device !== null) {
    if (!/^[0-9a-f]{12}$/.test(device)) throw new HttpError(400, 'device must be a device id', 'bad_param');
    f.device = device;
  }
  return f;
}

const hasFilters = (f: UsageFilters) => Object.keys(f).length > 0;

export function registerUsageRoutes({ deps, routes, services }: RouteContext): void {
  const { settings } = deps;

  /** Range, filters and calls behind every usage view, built in one place so the page, the list and the export agree. */
  const usageQuery = async (url: URL) => {
    const now = new Date();
    const p = url.searchParams;
    const snapshot = await services.host().catch(() => null);
    const cycles = quotaCycles((snapshot?.quota ?? []).flatMap((g) => g.buckets), WINDOW_HOURS, now);
    const resolve = (earliest?: Date): ResolvedUsageRange => {
      try {
        return resolveUsageRange({ range: p.get('range'), days: p.get('days'), from: p.get('from'), to: p.get('to') }, now, { cycles, ...(earliest ? { earliest } : {}) });
      } catch (error) {
        if (error instanceof UsageRangeError) throw new HttpError(400, error.message, error.code);
        throw error;
      }
    };
    let range = resolve();
    const all = range.range === 'all';
    const filters = usageFilters(p);
    // The analysis always looks back four weeks, even when a shorter range is shown.
    const since = all ? -Infinity : Math.min(range.from.getTime(), now.getTime() - LOOKBACK_DAYS * DAY_MS);
    // One shared reading of every source; this request only cuts its range and filters out of it.
    const view = await services.usage.view(since);
    const { sessions, records, rows, scanned, failed, devices } = view;
    if (all) {
      let first = Infinity;
      for (const r of records) {
        const at = recordTime(r, sessions)?.getTime();
        if (at !== undefined && at < first) first = at;
      }
      range = resolve(Number.isFinite(first) ? new Date(first) : undefined);
    }
    const from = range.from.getTime();
    const to = range.to.getTime();
    const inRange = rows.filter((r) => {
      const t = r.time ? Date.parse(r.time) : NaN;
      return t >= from && t <= to;
    });
    const keep = (r: UsageRequest) => matchesFilters(r, filters);
    // The records behind the charts keep the four-week lookback; the filters apply to them as well.
    // One conversation's (its own page asks for it) is picked by id first, without a look at every row.
    const candidates = filters.session ? records.filter((rec) => rec.sessionId === filters.session) : records;
    const filtered = hasFilters(filters)
      ? candidates.filter((rec) => {
          const row = view.rowOf(rec);
          return !!row && keep(row);
        })
      : records;
    const labelOf = (id: string) => deps.accounts?.list().find((a) => a.id === id)?.masked;
    const extra = {
      ...(filters.session ? { sessionTitle: sessions.get(filters.session)?.title || filters.session.slice(0, 8) } : {}),
      ...(view.accounts.since !== undefined ? { accountsSince: new Date(view.accounts.since).toISOString() } : {}),
    };
    return { now, range, cycles, sessions, records, filtered, scanned, failed, filters, inRange, keep, labelOf, extra, devices };
  };

  routes.set('GET /api/usage', async ({ url }) => {
    const q = await usageQuery(url);
    const report = aggregateUsage(q.filtered, q.sessions, { from: q.range.from, to: q.range.to, now: q.now, pricing: activePricing(settings.get()), sessionsScanned: q.scanned, sessionsFailed: q.failed, ...(q.devices ? { devices: q.devices } : {}) });
    const requestFlags = { retried: 0, cacheDrop: 0, compaction: 0 };
    for (const r of q.inRange) if (q.keep(r)) for (const f of REQUEST_FLAGS) if (hasFlag(r, f)) requestFlags[f]++;
    const data: UsageReport = { ...report, range: q.range.range, filters: q.filters, facets: usageFacets(q.inRange, q.filters, q.labelOf, q.devices), cycles: q.cycles, requestFlags, ...q.extra };
    return json(data);
  });

  routes.set('GET /api/usage/requests', async ({ url }) => {
    const q = await usageQuery(url);
    const flag = url.searchParams.get('flag');
    if (flag !== null && !REQUEST_FLAGS.includes(flag as UsageRequestFlag)) throw new HttpError(400, `flag must be one of ${REQUEST_FLAGS.join(', ')}`, 'bad_param');
    const sort = url.searchParams.get('sort') ?? 'time';
    if (!REQUEST_SORTS.includes(sort as UsageRequestSort)) throw new HttpError(400, `sort must be one of ${REQUEST_SORTS.join(', ')}`, 'bad_param');
    const offset = intParam(url, 'offset', 0, 0, 10_000_000);
    const limit = intParam(url, 'limit', 100, 1, 500);
    const matching = q.inRange.filter(q.keep);
    const counts = { calls: matching.length, retried: 0, cacheDrop: 0, compaction: 0 };
    for (const r of matching) for (const f of REQUEST_FLAGS) if (hasFlag(r, f)) counts[f]++;
    // Sorted in place: `matching` is this request's own copy, never the shared rows.
    const listed = sortRequests(flag ? matching.filter((r) => hasFlag(r, flag as UsageRequestFlag)) : matching, sort as UsageRequestSort);
    const data: UsageRequestsResponse = {
      range: q.range.range,
      from: q.range.from.toISOString(),
      to: q.range.to.toISOString(),
      filters: q.filters,
      counts,
      total: listed.length,
      offset,
      limit,
      rows: listed.slice(offset, offset + limit),
      ...q.extra,
      generatedAt: new Date().toISOString(),
    };
    return json(data);
  });

  routes.set('GET /api/usage/export', async ({ url }) => {
    const format = url.searchParams.get('format') ?? 'csv';
    if (format !== 'csv' && format !== 'json') throw new HttpError(400, 'format must be csv or json', 'bad_param');
    const q = await usageQuery(url);
    const from = q.range.from.getTime();
    const to = q.range.to.getTime();
    const inRange = q.filtered.filter((r) => {
      const t = recordTime(r, q.sessions)?.getTime();
      return t !== undefined && t >= from && t <= to;
    });
    const stamp = localDay(new Date());
    const scope = q.filters.session ? `session-${q.filters.session.slice(0, 8)}` : `usage-${url.searchParams.get('days') ? `${url.searchParams.get('days')}d` : q.range.range}`;
    const base = `zerog-${scope}-${stamp}`;
    if (format === 'csv') {
      return { kind: 'file', contentType: 'text/csv; charset=utf-8', filename: `${base}.csv`, data: recordsToCsv(inRange, q.sessions, activePricing(settings.get()), q.devices) };
    }
    const report = aggregateUsage(q.filtered, q.sessions, { from: q.range.from, to: q.range.to, now: q.now, pricing: activePricing(settings.get()), sessionsScanned: q.scanned, sessionsFailed: q.failed, ...(q.devices ? { devices: q.devices } : {}) });
    const body = JSON.stringify({ generator: `ZeroG-AGY-Toolkit ${deps.version}`, range: q.range.range, filters: q.filters, report, records: inRange }, null, 2);
    return { kind: 'file', contentType: 'application/json; charset=utf-8', filename: `${base}.json`, data: body };
  });
}
