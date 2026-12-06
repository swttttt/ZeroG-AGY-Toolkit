import { ArrowUpRight, ChartColumn, Clock3, Download, FileJson, Filter, Gauge, Info, Layers3, Settings2, Sparkles, TrendingUp, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { displayCurrency, type InsightSeverity, type TokenTotals, type UsageBucket, type UsageByKey, type UsageReport } from '../../../src/shared/api';
import { BarChart, type BarDatum } from '../charts/charts';
import { EmptyState, ErrorState, HostDownState, SkeletonBlock, SkeletonRows } from '../components/states';
import { AnimatedNumber, Badge, Button, Card, Segmented, Stat, TierTag } from '../components/ui';
import { useI18n, type I18n } from '../i18n';
import { download } from '../lib/api';
import type { Fmt } from '../lib/format';
import { useFmt, useNow } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { useResource, isHostDown } from '../lib/resource';
import { href, navigate, useRoute } from '../lib/router';
import { useToast } from '../lib/toast';
import { PageHeader } from '../shell/PageHeader';
import { formatParams, fresh, money } from './shared';
import { PRICE_PRESET } from '../../../src/shared/pricing';
import { NONE, RangePicker, RequestsCard, UsageFilterBar, folderName, readUsageState, usageApiQuery, usageParams, type UsageState } from './usage-parts';

type Metric = 'tokens' | 'input' | 'output' | 'cache' | 'calls';
type Grain = 'hour' | 'day' | 'week' | 'month' | 'year';
type Breakdown = 'model' | 'efficiency' | 'session' | 'workspace' | 'device';

const metricValue = (d: TokenTotals, metric: Metric) => (metric === 'tokens' ? fresh(d) : metric === 'input' ? d.input : metric === 'output' ? d.output : metric === 'cache' ? d.cacheRead : d.calls);

function tipRows(d: TokenTotals, t: I18n['t'], fmt: Fmt) {
  return [
    { label: t('usage.input'), value: fmt.num(d.input) },
    { label: t('usage.output'), value: fmt.num(d.output) },
    { label: t('usage.thinking', { value: '' }).trim(), value: fmt.num(d.thinking) },
    { label: t('usage.cacheRead'), value: fmt.num(d.cacheRead) },
    { label: t('usage.calls'), value: fmt.num(d.calls) },
  ];
}

/** Axis label and tooltip title for a bucket of the chosen grain. */
function bucketLabels(b: UsageBucket, grain: Grain, locale: string, fmt: Fmt): { label: string; title: string } {
  const d = new Date(b.start);
  if (grain === 'hour') {
    const hour = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).format(d);
    return { label: hour, title: `${fmt.shortDay(b.start)} ${fmt.clock(b.start)}` };
  }
  if (grain === 'week') {
    const end = new Date(d);
    end.setDate(end.getDate() + 6);
    return { label: fmt.shortDay(b.start), title: `${fmt.shortDay(b.start)} – ${fmt.shortDay(end.toISOString())}` };
  }
  if (grain === 'month') {
    const label = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short' }).format(d);
    return { label, title: label };
  }
  return { label: b.key, title: b.key };
}

type DrillKind = 'model' | 'session' | 'workspace' | 'device';
/** Filter the whole page to one row, or open its calls in the request list. */
type Drill = (kind: DrillKind, key: string, requests?: boolean) => void;

function UsageTable({ rows, kind, priced, cost, drill, localDevice }: { rows: UsageByKey[]; kind: DrillKind; priced: boolean; cost: (usd: number | undefined) => string; drill: Drill; localDevice?: string }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const total = rows.reduce((s, r) => s + fresh(r), 0);
  const head = kind === 'model' ? t('usage.colModel') : kind === 'session' ? t('usage.colSession') : kind === 'device' ? t('usage.colDevice') : t('usage.colWorkspace');
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>{head}</th>
            <th className="r">{t('usage.colCalls')}</th>
            <th className="r">{t('usage.colInput')}</th>
            <th className="r">{t('usage.colOutput')}</th>
            <th className="r">{t('usage.colCache')}</th>
            <th>{t('usage.colShare')}</th>
            <th className="r">{t('usage.colTtft')}</th>
            {priced && <th className="r">{t('usage.colCost')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="lead">
                <span className="drill-cell">
                  <button type="button" className="drill truncate" title={`${kind === 'workspace' ? r.key || t('usage.noWorkspace') : r.label} · ${t('usage.drillFilter')}`} onClick={() => drill(kind, r.key)}>
                    {kind === 'workspace' ? (r.key ? folderName(r.key) : t('usage.noWorkspace')) : r.label}
                  </button>
                  {kind === 'device' && r.key === localDevice && <Badge tone="info">{t('usage.thisDevice')}</Badge>}
                  {kind === 'session' && !r.remote && (
                    <a className="drill-open" href={href('sessions', { id: r.key })} title={t('usage.openSession')} aria-label={t('usage.openSession')}>
                      <ArrowUpRight aria-hidden />
                    </a>
                  )}
                </span>
              </td>
              <td className="r num">
                <button type="button" className="drill drill--num" title={t('usage.drillRequests')} onClick={() => drill(kind, r.key, true)}>
                  {fmt.num(r.calls)}
                </button>
              </td>
              <td className="r num">{fmt.compact(r.input)}</td>
              <td className="r num">{fmt.compact(r.output)}</td>
              <td className="r num">{fmt.compact(r.cacheRead)}</td>
              <td>
                <div className="share">
                  <div className="share__bar">
                    <i style={{ width: `${(fresh(r) / Math.max(1, total)) * 100}%` }} />
                  </div>
                  <span className="share__pct num">{fmt.pct(fresh(r) / Math.max(1, total), 0)}</span>
                </div>
              </td>
              <td className="r num">{fmt.ms(r.ttftMedianMs)}</td>
              {priced && <td className="r num">{cost(r.estimatedCostUsd)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Per-model efficiency: what each model costs in time, cache and retries per call. */
function EfficiencyTable({ rows, priced, cost, drill }: { rows: UsageByKey[]; priced: boolean; cost: (usd: number | undefined) => string; drill: Drill }) {
  const { t } = useI18n();
  const fmt = useFmt();
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>{t('usage.colModel')}</th>
            <th className="r">{t('usage.colCalls')}</th>
            <th className="r">{t('usage.colOutPerCall')}</th>
            <th className="r">{t('usage.colCacheHit')}</th>
            <th className="r">{t('usage.colTtft')}</th>
            <th className="r">{t('usage.colResponse')}</th>
            <th className="r">{t('usage.colSpeed')}</th>
            <th className="r">{t('usage.colRetry')}</th>
            {priced && <th className="r">{t('usage.colCostPerCall')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const prompt = r.input + r.cacheRead;
            return (
              <tr key={r.key}>
                <td className="lead">
                  <button type="button" className="drill truncate" title={`${r.key} · ${t('usage.drillFilter')}`} onClick={() => drill('model', r.key)}>
                    {r.label}
                  </button>
                </td>
                <td className="r num">
                  <button type="button" className="drill drill--num" title={t('usage.drillRequests')} onClick={() => drill('model', r.key, true)}>
                    {fmt.num(r.calls)}
                  </button>
                </td>
                <td className="r num">{fmt.compact(r.calls ? r.output / r.calls : undefined)}</td>
                <td className="r num">{fmt.pct(prompt > 0 ? r.cacheRead / prompt : undefined, 0)}</td>
                <td className="r num">{fmt.ms(r.ttftMedianMs)}</td>
                <td className="r num">{fmt.ms(r.responseMedianMs)}</td>
                <td className="r num">{r.outputTps ? t('common.perSecond', { n: Math.round(r.outputTps) }) : '—'}</td>
                <td className={`r num ${r.retriedCalls > 0 ? 'warn-text' : ''}`}>{fmt.pct(r.calls ? r.retriedCalls / r.calls : undefined, 1)}</td>
                {priced && <td className="r num">{r.estimatedCostUsd !== undefined && r.calls ? cost(r.estimatedCostUsd / r.calls) : '—'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const INSIGHT_ICON: Record<InsightSeverity, typeof Info> = { warn: TriangleAlert, notice: Info, info: Sparkles };

function InsightsCard({ r }: { r: UsageReport }) {
  const { t, tx } = useI18n();
  const fmt = useFmt();
  const now = useNow(60_000);
  const f = r.forecast;
  return (
    <Card title={t('usage.insights')} icon={Sparkles} className="span-7" actions={<TierTag tier="estimated" />}>
      <div className="insights">
        {r.insights.length === 0 ? (
          <p className="insights__calm">{t('usage.insightsCalm')}</p>
        ) : (
          <ul className="insights__list">
            {r.insights.map((i, k) => {
              const Icon = INSIGHT_ICON[i.severity];
              const text = tx(i.key, formatParams(i.params, fmt, t, now), i.id);
              return (
                <li key={`${i.id}-${k}`} className={`insight insight--${i.severity}`}>
                  <Icon className="insight__icon" aria-hidden />
                  <div className="insight__body">
                    <span className="insight__text">
                      {i.sessionId ? (
                        <a className="row-link" href={href('sessions', { id: i.sessionId })}>
                          {text}
                        </a>
                      ) : (
                        text
                      )}
                    </span>
                    <span className="insight__basis">{tx(i.basisKey, formatParams(i.basisParams, fmt, t, now))}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="forecast">
          <div className="forecast__head">
            <TrendingUp />
            <span>{t('usage.forecast')}</span>
          </div>
          {f ? (
            <>
              <div className="forecast__value">
                <span className="num">{fmt.compact(f.expected)}</span>
                <span className="subtle num">{t('usage.forecastRange', { low: fmt.compact(f.low), high: fmt.compact(f.high) })}</span>
              </div>
              <p className="forecast__basis">{t('usage.forecastBasis', { days: f.basisDays, active: f.activeDays, mean: fmt.compact(f.meanPerDay), slope: `${f.slopePerDay >= 0 ? '+' : '−'}${fmt.compact(Math.abs(f.slopePerDay))}`, r2: f.r2.toFixed(2) })}</p>
            </>
          ) : (
            <p className="forecast__basis">{t('usage.forecastNone')}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

function HourOfDayCard({ r }: { r: UsageReport }) {
  const { t, locale } = useI18n();
  const fmt = useFmt();
  const data: BarDatum[] = r.series.hourOfDay.map((b) => {
    const d = new Date(b.start);
    return { key: b.key, label: new Intl.DateTimeFormat(locale, { hour: 'numeric' }).format(d), title: t('usage.hourOfDayTip', { hour: fmt.clock(b.start) }), value: b.calls, rows: [{ label: t('usage.calls'), value: fmt.num(b.calls) }, { label: t('dashboard.metricTokens'), value: fmt.compact(fresh(b)) }] };
  });
  return (
    <Card title={t('usage.hourOfDay')} icon={Clock3} className="span-5" actions={<span className="subtle card-hint">{t('usage.hourOfDayHint')}</span>}>
      {r.totals.calls === 0 ? <EmptyState icon={Clock3} title={t('usage.emptyTitle')} /> : <BarChart data={data} height={180} format={fmt.compact} ariaLabel={t('usage.hourOfDay')} />}
    </Card>
  );
}

export function UsagePage() {
  const { t, locale } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const { settings } = usePrefs();
  const route = useRoute();
  const state = readUsageState(route.params);
  const set = (patch: Partial<UsageState>) => navigate('usage', usageParams({ ...state, page: 0, ...patch }), true);
  const query = usageApiQuery(state);
  const [metric, setMetric] = useState<Metric>('tokens');
  const [grain, setGrain] = useState<Grain>('day');
  const [breakdown, setBreakdown] = useState<Breakdown>('model');
  const [exporting, setExporting] = useState<string | null>(null);
  const usage = useResource<UsageReport>(`/api/usage?${query}`, { pollMs: 60_000 });
  const r = usage.data;
  const priced = r?.estimatedCostUsd !== undefined;
  const currency = displayCurrency(settings);
  const cost = (usd: number | undefined) => money(usd, settings, locale);

  const chart = useMemo((): BarDatum[] => {
    if (!r) return [];
    if (grain === 'day') {
      // Today's bar is still filling up: it says so on the axis instead of being one more date.
      const n = new Date();
      const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
      const word = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day');
      const todayWord = word.charAt(0).toLocaleUpperCase(locale) + word.slice(1);
      return r.daily.map((d) => ({
        key: d.date,
        label: d.date === today ? todayWord : fmt.day(d.date),
        ...(d.date === today ? { title: `${fmt.day(d.date)} · ${todayWord}` } : {}),
        value: metricValue(d, metric),
        rows: tipRows(d, t, fmt),
      }));
    }
    const buckets = grain === 'hour' ? r.series.hourly : grain === 'week' ? r.series.weekly : grain === 'month' ? r.series.monthly : r.series.yearly;
    return buckets.map((b) => ({ key: b.key, ...bucketLabels(b, grain, locale, fmt), value: metricValue(b, metric), rows: tipRows(b, t, fmt) }));
  }, [r, metric, grain, fmt, t, locale]);

  const doExport = async (format: 'csv' | 'json') => {
    setExporting(format);
    try {
      const name = await download(`/api/usage/export?${query}&format=${format}`, `zerog-usage.${format}`);
      toast(t('usage.exported', { file: name }));
    } catch (error) {
      toast((error as Error).message, 'bad');
    } finally {
      setExporting(null);
    }
  };

  const drill: Drill = (kind, key, requests) =>
    set({
      ...(kind === 'model' ? { model: key } : kind === 'workspace' ? { ws: key === '' ? NONE : key } : kind === 'device' ? { dev: key } : { session: key }),
      ...(requests ? { view: 'requests' as const, flag: undefined } : {}),
    });
  const toRequests = (flag?: UsageState['flag']) => set({ view: 'requests', flag });

  const hasDevices = (r?.byDevice?.length ?? 0) > 1;
  const shown: Breakdown = breakdown === 'device' && !hasDevices ? 'model' : breakdown;
  const rows = shown === 'model' || shown === 'efficiency' ? r?.byModel : shown === 'session' ? r?.bySession.slice(0, 20) : shown === 'device' ? r?.byDevice : r?.byWorkspace;
  const hostDown = isHostDown(usage.error);
  const rel = r?.reliability;

  return (
    <div className="page">
      <PageHeader title={t('usage.title')} subtitle={t('usage.subtitle')} updatedAt={usage.updatedAt} refreshing={usage.refreshing} onRefresh={usage.reload}>
        <RangePicker state={state} cycles={r?.cycles ?? []} onPick={(range, from, to) => set({ range, from, to })} />
        <Button icon={Download} onClick={() => doExport('csv')} loading={exporting === 'csv'} disabled={!r || r.totals.calls === 0}>
          {t('usage.exportCsv')}
        </Button>
        <Button icon={FileJson} onClick={() => doExport('json')} loading={exporting === 'json'} disabled={!r || r.totals.calls === 0}>
          {t('usage.exportJson')}
        </Button>
      </PageHeader>

      <UsageFilterBar state={state} report={r} onChange={set} />

      {hostDown && !r ? (
        <Card>
          <HostDownState onRetry={usage.reload} />
        </Card>
      ) : usage.error && !r ? (
        <Card>
          <ErrorState error={usage.error} onRetry={usage.reload} />
        </Card>
      ) : (
        <>
          <div className="kpi-grid kpi-grid--4">
            {usage.loading || !r ? (
              Array.from({ length: 8 }, (_, i) => (
                <div className="card kpi" key={i}>
                  <SkeletonRows rows={2} />
                </div>
              ))
            ) : (
              <>
                <div className="card kpi">
                  <Stat label={t('usage.input')} tier="official" value={<AnimatedNumber value={r.totals.input} format={fmt.compact} />} sub={t('common.calls', { n: r.totals.calls })} />
                </div>
                <div className="card kpi">
                  <Stat label={t('usage.output')} tier="official" value={<AnimatedNumber value={r.totals.output} format={fmt.compact} />} sub={t('usage.thinking', { value: fmt.compact(r.totals.thinking) })} />
                </div>
                <div className="card kpi">
                  <Stat
                    label={t('usage.cacheRead')}
                    tier="official"
                    value={<AnimatedNumber value={r.totals.cacheRead} format={fmt.compact} />}
                    sub={
                      <>
                        {`${t('usage.cacheHit')} ${fmt.pct(r.cacheHitRate)}`}
                        {r.requestFlags && r.requestFlags.cacheDrop > 0 && (
                          <>
                            {' · '}
                            <button type="button" className="inline-link warn-text" onClick={() => toRequests('cacheDrop')}>
                              {t('usage.cacheDrops', { n: r.requestFlags.cacheDrop })}
                            </button>
                          </>
                        )}
                      </>
                    }
                  />
                </div>
                <div className="card kpi">
                  <Stat
                    label={t('usage.response')}
                    tier="official"
                    value={<span className="num">{fmt.ms(r.latency.responseP50Ms)}</span>}
                    sub={t('usage.responseDetail', { p90: fmt.ms(r.latency.responseP90Ms), ttft: fmt.ms(r.latency.ttftP50Ms) })}
                  />
                </div>
                <div className="card kpi">
                  <Stat label={t('usage.speed')} tier="official" value={<span className="num">{r.latency.outputTps ? t('common.perSecond', { n: Math.round(r.latency.outputTps) }) : '—'}</span>} sub={t('usage.speedHint')} />
                </div>
                <div className="card kpi" title={t('usage.firstTryHint')}>
                  <Stat
                    label={t('usage.firstTry')}
                    tier="official"
                    value={<span className="num">{fmt.pct(rel?.firstTryRate)}</span>}
                    sub={
                      rel && rel.retriedCalls > 0 ? (
                        <button type="button" className="inline-link warn-text" onClick={() => toRequests('retried')}>
                          {t('usage.retried', { n: rel.retriedCalls, retries: rel.retries })}
                        </button>
                      ) : (
                        t('usage.noRetries')
                      )
                    }
                  />
                </div>
                <div className="card kpi" title={t('usage.compactionsHint')}>
                  <Stat
                    label={t('usage.compactions')}
                    tier="official"
                    value={<span className="num">{fmt.num(r.compactions.total)}</span>}
                    sub={
                      r.compactions.total > 0 ? (
                        <button type="button" className="inline-link" onClick={() => toRequests('compaction')}>
                          {t('usage.compactionSessions', { n: r.compactions.sessions })}
                        </button>
                      ) : (
                        t('usage.compactionSessions', { n: r.compactions.sessions })
                      )
                    }
                  />
                </div>
                <div className="card kpi">
                  <Stat
                    label={t('usage.cost')}
                    tier="estimated"
                    value={priced ? <span className="num">{cost(r.estimatedCostUsd)}</span> : <span className="kpi__unset">{t('usage.costUnset')}</span>}
                    sub={
                      priced ? (
                        r.unpricedModels.length ? (
                          <span className="warn-text">{t('usage.unpriced', { n: r.unpricedModels.length })}</span>
                        ) : (
                          <a href={href('settings', { section: 'pricing' })} className="inline-link subtle-link" title={t('usage.priceBasisTip')}>
                            {settings.pricingSource === 'preset'
                              ? t(settings.pricingMode === 'current' ? 'usage.priceBasisCurrent' : 'usage.priceBasisStandard', { date: PRICE_PRESET.checkedAt })
                              : t('usage.priceBasisCustom')}
                            {currency !== 'USD' && ` · ${t('usage.rateNote', { rate: String(Number((settings.fxRates[currency]?.rate ?? 1).toPrecision(6))), code: currency })}`}
                          </a>
                        )
                      ) : (
                        <a href={href('settings', { section: 'pricing' })} className="inline-link">
                          <Settings2 size={12} /> {t('usage.configurePricing')}
                        </a>
                      )
                    }
                  />
                </div>
              </>
            )}
          </div>

          {state.view === 'requests' ? (
            <RequestsCard state={state} onChange={set} priced={priced} cost={cost} />
          ) : (
          <>
          <Card
            title={t('usage.trend')}
            icon={ChartColumn}
            className="mt"
            actions={
              <div className="card__actions-row">
                <Segmented<Grain>
                  value={grain}
                  onChange={setGrain}
                  label={t('usage.grain')}
                  options={[
                    { value: 'hour', label: t('usage.grainHour') },
                    { value: 'day', label: t('usage.grainDay') },
                    { value: 'week', label: t('usage.grainWeek') },
                    { value: 'month', label: t('usage.grainMonth') },
                    { value: 'year', label: t('usage.grainYear') },
                  ]}
                />
                <Segmented<Metric>
                  value={metric}
                  onChange={setMetric}
                  label={t('usage.metric')}
                  options={[
                    { value: 'tokens', label: t('dashboard.metricTokens') },
                    { value: 'input', label: t('usage.input') },
                    { value: 'output', label: t('usage.output') },
                    { value: 'cache', label: t('usage.cacheRead') },
                    { value: 'calls', label: t('usage.calls') },
                  ]}
                />
              </div>
            }
            footer={grain === 'hour' ? <span>{t('usage.hourlyNote')}</span> : undefined}
          >
            {usage.loading || !r ? (
              <SkeletonBlock height={240} />
            ) : r.totals.calls === 0 && grain !== 'hour' ? (
              <EmptyState icon={ChartColumn} title={t('usage.emptyTitle')} desc={t('usage.emptyDesc')} />
            ) : (
              <BarChart data={chart} height={240} format={fmt.compact} ariaLabel={t('usage.trend')} />
            )}
          </Card>

          {r && !usage.loading && (
            <div className="grid-12 mt">
              <InsightsCard r={r} />
              <HourOfDayCard r={r} />
            </div>
          )}

          <Card
            className="mt"
            title={shown === 'model' ? t('usage.byModel') : shown === 'efficiency' ? t('usage.efficiency') : shown === 'session' ? t('usage.bySession') : shown === 'device' ? t('usage.byDevice') : t('usage.byWorkspace')}
            icon={shown === 'efficiency' ? Gauge : Layers3}
            actions={
              <Segmented<Breakdown>
                value={shown}
                onChange={setBreakdown}
                options={[
                  { value: 'model', label: t('usage.byModel') },
                  { value: 'efficiency', label: t('usage.efficiency') },
                  { value: 'session', label: t('usage.bySession') },
                  { value: 'workspace', label: t('usage.byWorkspace') },
                  ...(hasDevices ? [{ value: 'device' as const, label: t('usage.byDevice') }] : []),
                ]}
              />
            }
            footer={
              r && (
                <>
                  <span>{t('usage.sources')}</span>
                  <span className="foot-sep" />
                  <span>{t('usage.footnote', { scanned: r.sessionsScanned })}</span>
                  {r.sessionsFailed > 0 && <span className="warn-text">{t('usage.footnoteFailed', { n: r.sessionsFailed })}</span>}
                  <span className="foot-tiers">
                    <TierTag tier="official" />
                    <TierTag tier="parsed" />
                    <TierTag tier="estimated" />
                  </span>
                </>
              )
            }
          >
            {usage.loading || !r ? (
              <SkeletonRows rows={5} />
            ) : !rows?.length ? (
              <EmptyState icon={Layers3} title={t('usage.emptyTitle')} />
            ) : shown === 'efficiency' ? (
              <EfficiencyTable rows={rows} priced={priced} cost={cost} drill={drill} />
            ) : (
              <UsageTable rows={rows} kind={shown} priced={priced} cost={cost} drill={drill} localDevice={r.localDevice} />
            )}
          </Card>
          {shown === 'session' && r && r.bySession.length > 20 && (
            <p className="footnote">
              <a href={href('sessions')} className="inline-link">
                {t('common.viewAll')} <ArrowUpRight size={12} />
              </a>
            </p>
          )}
          <p className="footnote drill-note">
            <Filter size={12} aria-hidden /> {t('usage.drillNote')}
          </p>
          </>
          )}
        </>
      )}
    </div>
  );
}
