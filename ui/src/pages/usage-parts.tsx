import { CalendarRange, ChevronDown, ChevronLeft, ChevronRight, ListTree, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { UsageFacet, UsageQuotaCycle, UsageRange, UsageReport, UsageRequest, UsageRequestFlag, UsageRequestSort, UsageRequestsResponse } from '../../../src/shared/api';
import { EmptyState, ErrorState, SkeletonRows } from '../components/states';
import { Badge, Button, Card, Segmented, TierTag } from '../components/ui';
import { useI18n, type I18n, type MessageKey } from '../i18n';
import type { Fmt } from '../lib/format';
import { useFmt } from '../lib/hooks';
import { useResource } from '../lib/resource';
import { href } from '../lib/router';

/** Stands for "" (no folder / no known account) in the page's own URL, where empty values are dropped. */
export const NONE = '~';
export const REQUEST_PAGE = 100;

export type UsageView = 'overview' | 'requests';

/** Everything the usage page shows, kept in its URL so a drill-down can be linked and goes back with the browser. */
export interface UsageState {
  view: UsageView;
  range: UsageRange;
  from?: string;
  to?: string;
  model?: string;
  ws?: string;
  session?: string;
  acct?: string;
  /** Device id (multi-device usage). */
  dev?: string;
  flag?: UsageRequestFlag;
  sort: UsageRequestSort;
  page: number;
}

const RANGES: readonly UsageRange[] = ['today', '24h', 'yesterday', 'week', 'month', '7d', '30d', '90d', '365d', 'all', 'quota-weekly', 'quota-5h', 'custom'];
const FLAGS: readonly UsageRequestFlag[] = ['retried', 'cacheDrop', 'compaction'];
const SORTS: readonly UsageRequestSort[] = ['time', 'tokens', 'output', 'ttft', 'cost'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function readUsageState(p: URLSearchParams): UsageState {
  const range = p.get('range') as UsageRange | null;
  const flag = p.get('flag') as UsageRequestFlag | null;
  const sort = p.get('sort') as UsageRequestSort | null;
  const from = p.get('from') ?? '';
  const to = p.get('to') ?? '';
  const custom = range === 'custom' && DATE.test(from);
  const page = Number(p.get('page') ?? 0);
  const opt = (k: string) => p.get(k) || undefined;
  return {
    view: p.get('view') === 'requests' ? 'requests' : 'overview',
    range: range && RANGES.includes(range) && (range !== 'custom' || custom) ? range : '30d',
    ...(custom ? { from, to: DATE.test(to) ? to : from } : {}),
    model: opt('model'),
    ws: opt('ws'),
    session: opt('session'),
    acct: opt('acct'),
    dev: opt('dev'),
    flag: flag && FLAGS.includes(flag) ? flag : undefined,
    sort: sort && SORTS.includes(sort) ? sort : 'time',
    page: Number.isInteger(page) && page > 0 ? page : 0,
  };
}

/** The page's URL parameters; defaults are left out so a plain visit stays #/usage. */
export function usageParams(s: UsageState): Record<string, string | undefined> {
  return {
    view: s.view === 'requests' ? 'requests' : undefined,
    range: s.range === '30d' ? undefined : s.range,
    from: s.range === 'custom' ? s.from : undefined,
    to: s.range === 'custom' ? s.to : undefined,
    model: s.model,
    ws: s.ws,
    session: s.session,
    acct: s.acct,
    dev: s.dev,
    flag: s.view === 'requests' ? s.flag : undefined,
    sort: s.view === 'requests' && s.sort !== 'time' ? s.sort : undefined,
    page: s.view === 'requests' && s.page > 0 ? String(s.page) : undefined,
  };
}

/** Range and filters as the API takes them (empty workspace / account are real values there). */
export function usageApiQuery(s: UsageState): string {
  const q = new URLSearchParams({ range: s.range });
  if (s.range === 'custom' && s.from) {
    q.set('from', s.from);
    q.set('to', s.to ?? s.from);
  }
  if (s.model) q.set('model', s.model);
  if (s.ws !== undefined) q.set('workspace', s.ws === NONE ? '' : s.ws);
  if (s.session) q.set('session', s.session);
  if (s.acct !== undefined) q.set('account', s.acct === NONE ? '' : s.acct);
  if (s.dev) q.set('device', s.dev);
  return q.toString();
}

export const hasFilters = (s: UsageState) => s.model !== undefined || s.ws !== undefined || s.session !== undefined || s.acct !== undefined || s.dev !== undefined;

export const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

const RANGE_KEY: Record<UsageRange, MessageKey> = {
  today: 'usage.rangeToday',
  '24h': 'usage.range24h',
  yesterday: 'usage.rangeYesterday',
  week: 'usage.rangeWeek',
  month: 'usage.rangeMonth',
  '7d': 'usage.range',
  '30d': 'usage.range',
  '90d': 'usage.range',
  '365d': 'usage.range',
  all: 'usage.rangeAll',
  'quota-weekly': 'usage.rangeQuotaWeekly',
  'quota-5h': 'usage.rangeQuota5h',
  custom: 'usage.rangeCustom',
};

const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function rangeLabel(s: Pick<UsageState, 'range' | 'from' | 'to'>, t: I18n['t'], fmt: Fmt): string {
  if (s.range === 'custom' && s.from) return s.from === s.to || !s.to ? fmt.day(s.from) : t('usage.rangeSpan', { from: fmt.day(s.from), to: fmt.day(s.to) });
  const n = /^(\d+)d$/.exec(s.range);
  return t(RANGE_KEY[s.range], n ? { n: Number(n[1]) } : undefined);
}

const QUICK: readonly UsageRange[] = ['today', '24h', 'yesterday', 'week', 'month'];
const RECENT: readonly UsageRange[] = ['7d', '30d', '90d', '365d', 'all'];

/** Range menu: calendar presets, rolling days, Antigravity's own quota cycles and any span of dates. */
export function RangePicker({ state, cycles, onPick }: { state: UsageState; cycles: readonly UsageQuotaCycle[]; onPick: (range: UsageRange, from?: string, to?: string) => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const today = localDate(new Date());
  const weekAgo = localDate(new Date(Date.now() - 6 * 86_400_000));
  const [from, setFrom] = useState(state.from ?? weekAgo);
  const [to, setTo] = useState(state.to ?? today);
  const id = useId();

  // biome-ignore lint/correctness/useExhaustiveDependencies: takes the applied range when the picker opens
  useEffect(() => {
    if (!open) return;
    setFrom(state.from ?? weekAgo);
    setTo(state.to ?? today);
    const down = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    // The chosen option takes the focus, so the keyboard starts where the user is.
    requestAnimationFrame(() => wrap.current?.querySelector<HTMLButtonElement>('.rp-opt.is-on, .rp-opt')?.focus());
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const pick = (range: UsageRange, a?: string, b?: string) => {
    onPick(range, a, b);
    setOpen(false);
    trigger.current?.focus();
  };
  const option = (r: UsageRange) => (
    <button key={r} type="button" className={`rp-opt ${state.range === r ? 'is-on' : ''}`} aria-pressed={state.range === r} onClick={() => pick(r)}>
      {rangeLabel({ range: r }, t, fmt)}
    </button>
  );
  const valid = DATE.test(from) && DATE.test(to) && from <= to && from <= today;
  const quota = (['quota-weekly', 'quota-5h'] as const).map((r) => ({ r, cycle: cycles.find((c) => c.window === (r === 'quota-weekly' ? 'weekly' : '5h')) }));

  return (
    <div className="rp" ref={wrap}>
      <button ref={trigger} type="button" className={`rp-trigger ${open ? 'is-open' : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
        <CalendarRange aria-hidden />
        <span className="rp-trigger__label">{rangeLabel(state, t, fmt)}</span>
        <ChevronDown className="rp-trigger__chev" aria-hidden />
      </button>
      {open && (
        <div className="rp-pop" role="dialog" id={id} aria-label={t('usage.rangeTitle')}>
          <div className="rp-group">
            <span className="rp-group__label">{t('usage.rangeGroupQuick')}</span>
            <div className="rp-opts">{QUICK.map(option)}</div>
          </div>
          <div className="rp-group">
            <span className="rp-group__label">{t('usage.rangeGroupRecent')}</span>
            <div className="rp-opts">{RECENT.map(option)}</div>
          </div>
          <div className="rp-group">
            <span className="rp-group__label" title={t('usage.rangeQuotaHint')}>
              {t('usage.rangeGroupQuota')}
            </span>
            <div className="rp-opts rp-opts--two">
              {quota.map(({ r, cycle }) => (
                <button
                  key={r}
                  type="button"
                  className={`rp-opt rp-opt--cycle ${state.range === r ? 'is-on' : ''}`}
                  aria-pressed={state.range === r}
                  disabled={!cycle}
                  title={cycle ? t('usage.rangeQuotaTip', { start: `${fmt.shortDay(cycle.start)} ${fmt.clock(cycle.start)}`, reset: `${fmt.shortDay(cycle.reset)} ${fmt.clock(cycle.reset)}` }) : t('usage.rangeQuotaNone')}
                  onClick={() => pick(r)}
                >
                  <span>{t(RANGE_KEY[r])}</span>
                  <span className="rp-opt__sub num">{cycle ? t('usage.rangeQuotaSince', { time: `${fmt.shortDay(cycle.start)} ${fmt.clock(cycle.start)}` }) : t('usage.rangeQuotaUnknown')}</span>
                </button>
              ))}
            </div>
          </div>
          <form
            className="rp-group rp-custom"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) pick('custom', from, to);
            }}
          >
            <span className="rp-group__label">{t('usage.rangeGroupCustom')}</span>
            <div className="rp-custom__row">
              <input type="date" className="input rp-date num" value={from} max={today} onChange={(e) => setFrom(e.target.value)} aria-label={t('usage.rangeFrom')} />
              <span className="rp-custom__dash" aria-hidden>
                –
              </span>
              <input type="date" className="input rp-date num" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} aria-label={t('usage.rangeTo')} />
              <Button size="sm" variant="primary" type="submit" disabled={!valid}>
                {t('usage.rangeApply')}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function FacetSelect({ value, facets, all, label, none, onChange, title }: { value?: string; facets: readonly UsageFacet[]; all: string; label: (f: UsageFacet) => string; none: string; onChange: (v?: string) => void; title?: string }) {
  const fmt = useFmt();
  const items = facets.map((f) => ({ value: f.key === '' ? NONE : f.key, text: `${f.key === '' ? none : label(f)} · ${fmt.num(f.calls)}` }));
  // A filter from a link may name something the range does not have: it stays visible so it can be cleared.
  if (value !== undefined && !items.some((i) => i.value === value)) items.unshift({ value, text: `${value === NONE ? none : label({ key: value, label: value, calls: 0, tokens: 0 })} · 0` });
  return (
    <select className={`select select--sm ${value !== undefined ? 'is-set' : ''}`} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} aria-label={all} title={title}>
      <option value="">{all}</option>
      {items.map((i) => (
        <option key={i.value} value={i.value}>
          {i.text}
        </option>
      ))}
    </select>
  );
}

/** View switch and cross-filters; every number on the page follows them. */
export function UsageFilterBar({ state, report, onChange }: { state: UsageState; report?: UsageReport; onChange: (patch: Partial<UsageState>) => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const f = report?.facets;
  const known = (f?.accounts ?? []).filter((a) => a.key !== '');
  const accountTitle = t('usage.accountHint', { since: report?.accountsSince ? fmt.dateTime(report.accountsSince) : '—' });
  const span = report ? t('usage.rangeSpan', { from: `${fmt.shortDay(report.from)} ${fmt.clock(report.from)}`, to: state.range === 'yesterday' || state.range === 'custom' ? `${fmt.shortDay(report.to)} ${fmt.clock(report.to)}` : t('usage.rangeNow') }) : '';
  return (
    <div className="toolbar usage-filters">
      <Segmented<UsageView>
        value={state.view}
        onChange={(view) => onChange({ view })}
        label={t('usage.view')}
        options={[
          { value: 'overview', label: t('usage.viewOverview') },
          { value: 'requests', label: t('usage.viewRequests') },
        ]}
      />
      <FacetSelect value={state.model} facets={f?.models ?? []} all={t('usage.allModels')} none="—" label={(x) => x.label} onChange={(model) => onChange({ model })} />
      <FacetSelect value={state.ws} facets={f?.workspaces ?? []} all={t('usage.allWorkspaces')} none={t('usage.noWorkspace')} label={(x) => folderName(x.key)} onChange={(ws) => onChange({ ws })} />
      {(known.length > 0 || state.acct !== undefined) && (
        <FacetSelect value={state.acct} facets={f?.accounts ?? []} all={t('usage.allAccounts')} none={t('usage.unknownAccount')} label={(x) => x.label} onChange={(acct) => onChange({ acct })} title={accountTitle} />
      )}
      {((f?.devices.length ?? 0) > 1 || state.dev !== undefined) && (
        <FacetSelect value={state.dev} facets={f?.devices ?? []} all={t('usage.allDevices')} none="—" label={(x) => x.label} onChange={(dev) => onChange({ dev })} title={t('usage.deviceHint')} />
      )}
      {state.session && (
        <span className="chip usage-chip" title={report?.sessionTitle}>
          <span className="truncate">{t('usage.sessionChip', { title: report?.sessionTitle ?? state.session.slice(0, 8) })}</span>
          <button type="button" className="usage-chip__x" aria-label={t('usage.clearSession')} onClick={() => onChange({ session: undefined })}>
            <X aria-hidden />
          </button>
        </span>
      )}
      {hasFilters(state) && (
        <Button size="sm" variant="ghost" icon={X} onClick={() => onChange({ model: undefined, ws: undefined, session: undefined, acct: undefined, dev: undefined })}>
          {t('usage.clearFilters')}
        </Button>
      )}
      {report && <span className="toolbar__count subtle num">{t('usage.scope', { span, n: report.totals.calls })}</span>}
    </div>
  );
}

const FLAG_KEY: Record<UsageRequestFlag, MessageKey> = { retried: 'usage.reqRetried', cacheDrop: 'usage.reqCacheDrop', compaction: 'usage.reqCompaction' };
const SORT_KEY: Record<UsageRequestSort, MessageKey> = { time: 'usage.sortTime', tokens: 'usage.sortTokens', output: 'usage.sortOutput', ttft: 'usage.sortTtft', cost: 'usage.sortCost' };

function RequestFlags({ r }: { r: UsageRequest }) {
  const { t } = useI18n();
  const fmt = useFmt();
  if (!r.retries && !r.cacheDrop && !r.compaction) return <span className="subtle">—</span>;
  return (
    <span className="req-flags">
      {r.retries > 0 && <Badge tone="warn">{t('usage.flagRetried', { n: r.retries })}</Badge>}
      {r.cacheDrop && (
        <Badge tone="warn" title={t('usage.flagCacheDropTip', { prev: fmt.pct(r.prevCacheHit, 0), now: fmt.pct(r.cacheHit, 0), prompt: fmt.compact(r.input + r.cacheRead) })}>
          {t('usage.flagCacheDrop')}
        </Badge>
      )}
      {r.compaction && (
        <Badge tone="info" title={t('usage.flagCompactionTip', { n: r.checkpoint })}>
          {t('usage.flagCompaction')}
        </Badge>
      )}
    </span>
  );
}

/** Every call in the range and filters, newest first by default, one page at a time. */
export function RequestsCard({ state, onChange, priced, cost }: { state: UsageState; onChange: (patch: Partial<UsageState>) => void; priced: boolean; cost: (usd: number | undefined) => string }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const params = new URLSearchParams(usageApiQuery(state));
  if (state.flag) params.set('flag', state.flag);
  params.set('sort', state.sort);
  params.set('offset', String(state.page * REQUEST_PAGE));
  params.set('limit', String(REQUEST_PAGE));
  const res = useResource<UsageRequestsResponse>(`/api/usage/requests?${params}`, { pollMs: 60_000 });
  const d = res.data;
  const first = d && d.total ? d.offset + 1 : 0;
  const last = d ? Math.min(d.offset + d.rows.length, d.total) : 0;
  const counts = d?.counts;
  const showCost = priced || !!d?.rows.some((r) => r.costUsd !== undefined);

  return (
    <Card
      title={t('usage.reqTitle')}
      icon={ListTree}
      className="mt"
      bodyClass="card__body--flush"
      actions={
        <div className="card__actions-row">
          <div className="chips req-filter" role="group" aria-label={t('usage.reqFlags')}>
            <button type="button" className={`chip chip--btn ${!state.flag ? 'is-on' : ''}`} aria-pressed={!state.flag} onClick={() => onChange({ flag: undefined })}>
              {t('usage.reqAll')} <span className="subtle num">{counts ? fmt.num(counts.calls) : ''}</span>
            </button>
            {FLAGS.map((f) => (
              <button key={f} type="button" className={`chip chip--btn ${state.flag === f ? 'is-on' : ''}`} aria-pressed={state.flag === f} disabled={!!counts && counts[f] === 0 && state.flag !== f} onClick={() => onChange({ flag: state.flag === f ? undefined : f })}>
                {t(FLAG_KEY[f])} <span className="subtle num">{counts ? fmt.num(counts[f]) : ''}</span>
              </button>
            ))}
          </div>
          <select className="select select--sm" value={state.sort} onChange={(e) => onChange({ sort: e.target.value as UsageRequestSort })} aria-label={t('usage.reqSort')}>
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {t(SORT_KEY[s])}
              </option>
            ))}
          </select>
        </div>
      }
      footer={
        <>
          <span>{t('usage.reqRuleNote')}</span>
          <span className="foot-tiers">
            <TierTag tier="official" />
            <TierTag tier="parsed" />
          </span>
          {d && d.total > 0 && (
            <span className="req-pager">
              <span className="num">{t('usage.reqPage', { from: fmt.num(first), to: fmt.num(last), total: fmt.num(d.total) })}</span>
              <Button size="sm" variant="ghost" iconOnly icon={ChevronLeft} aria-label={t('usage.reqPrev')} title={t('usage.reqPrev')} disabled={state.page === 0} onClick={() => onChange({ page: state.page - 1 })} />
              <Button size="sm" variant="ghost" iconOnly icon={ChevronRight} aria-label={t('usage.reqNext')} title={t('usage.reqNext')} disabled={last >= d.total} onClick={() => onChange({ page: state.page + 1 })} />
            </span>
          )}
        </>
      }
    >
      {res.loading && !d ? (
        <div className="pad">
          <SkeletonRows rows={6} />
        </div>
      ) : res.error && !d ? (
        <ErrorState error={res.error} onRetry={res.reload} compact />
      ) : !d?.rows.length ? (
        <EmptyState icon={ListTree} title={t('usage.reqEmpty')} />
      ) : (
        <div className="table-wrap req-wrap">
          <table className="table req-table">
            <thead>
              <tr>
                <th>{t('usage.colTime')}</th>
                <th>{t('usage.colSession')}</th>
                <th className="req-col-model">{t('usage.colModel')}</th>
                <th className="r">{t('usage.colInput')}</th>
                <th className="r">{t('usage.colCacheHit')}</th>
                <th className="r">{t('usage.colOutput')}</th>
                <th className="r">{t('usage.colTtftOne')}</th>
                <th className="r req-col-speed">{t('usage.colSpeed')}</th>
                {showCost && <th className="r">{t('usage.colCost')}</th>}
                <th>{t('usage.colFlags')}</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={`${r.sessionId}-${r.ordinal}`} className={r.cacheDrop || r.retries > 0 ? 'req-row--warn' : undefined}>
                  <td className="num req-time" title={r.timeFromSession ? t('usage.timeApprox') : r.time}>
                    {r.timeFromSession && <span className="req-approx">≈</span>}
                    {r.time ? `${fmt.shortDay(r.time)} ${fmt.clock(r.time)}` : '—'}
                  </td>
                  <td className="lead">
                    <div className="req-session">
                      {r.remote ? (
                        <span className="truncate" title={t('usage.reqRemote', { device: r.deviceName ?? '' })}>
                          {r.title}
                        </span>
                      ) : (
                        <a className="row-link truncate" href={href('sessions', { id: r.sessionId, step: String(Math.max(0, r.stepIndex)) })} title={t('usage.reqOpen', { title: r.title })}>
                          {r.title}
                        </a>
                      )}
                      <span className="subtle truncate" title={r.workspace}>
                        {r.remote && r.deviceName && <span className="req-device">{r.deviceName} · </span>}
                        {r.workspace ? folderName(r.workspace) : t('usage.noWorkspace')}
                        {/* Shown here instead of in its own column when the card is narrow. */}
                        <span className="req-inline-model"> · {r.modelLabel ?? r.model}</span>
                      </span>
                    </div>
                  </td>
                  <td className="req-col-model">
                    <span className="truncate req-model" title={r.model}>
                      {r.modelLabel ?? r.model}
                    </span>
                  </td>
                  <td className="r num">{fmt.compact(r.input)}</td>
                  <td className="r num" title={t('usage.cacheTip', { cache: fmt.num(r.cacheRead), prompt: fmt.num(r.input + r.cacheRead) })}>
                    <span className="req-hit">
                      <i style={{ ['--hit' as string]: String(r.cacheHit ?? 0) }} aria-hidden />
                      {fmt.pct(r.cacheHit, 0)}
                    </span>
                  </td>
                  <td className="r num" title={r.thinking ? t('usage.thinking', { value: fmt.num(r.thinking) }) : undefined}>
                    {fmt.compact(r.output)}
                    {r.outputTps ? <span className="req-inline-speed subtle">{t('common.perSecond', { n: Math.round(r.outputTps) })}</span> : null}
                  </td>
                  <td className="r num">{fmt.ms(r.ttftMs)}</td>
                  <td className="r num req-col-speed">{r.outputTps ? t('common.perSecond', { n: Math.round(r.outputTps) }) : '—'}</td>
                  {showCost && <td className="r num">{cost(r.costUsd)}</td>}
                  <td>
                    <RequestFlags r={r} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
