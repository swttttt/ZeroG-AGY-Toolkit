import { BatteryMedium, BellRing, CalendarClock, Columns3, History, Info, ListChecks, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import type { InsightSeverity, QuotaBucketReport, QuotaReport, QuotaViewMode } from '../../../src/shared/api';
import { Ring, TimeLines, type TimeSeries } from '../charts/charts';
import { EmptyState, ErrorState, HostDownState, SkeletonBlock, SkeletonRows } from '../components/states';
import { Card, Segmented, TierTag } from '../components/ui';
import { useI18n, type I18n } from '../i18n';
import type { Fmt } from '../lib/format';
import { useFmt, useNow } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { isHostDown, useResource } from '../lib/resource';
import { navigate, type Route } from '../lib/router';
import { PageHeader } from '../shell/PageHeader';
import { formatParams, quotaTone } from './shared';

type Range = '1' | '7' | '30';
const RANGES: Range[] = ['1', '7', '30'];
const RANGE_LABEL = { '1': 'quota.range1', '7': 'quota.range7', '30': 'quota.range30' } as const;
const PLAN_ICON: Record<InsightSeverity, typeof Info> = { warn: TriangleAlert, notice: Info, info: Sparkles };
const LOW_PRESETS = [0.1, 0.2, 0.3, 0.5];
/** Readings are taken every few minutes; a longer silence means nothing was observed. */
const GAP_MS = 45 * 60_000;

const windowName = (w: string, t: I18n['t']) => (w === '5h' ? t('dashboard.window5h') : w === 'weekly' ? t('dashboard.windowWeekly') : w);
const bucketName = (b: Pick<QuotaBucketReport, 'group' | 'window'>, t: I18n['t']) => `${b.group} · ${windowName(b.window, t)}`;
const perHour = (v: number, fmt: Fmt, t: I18n['t']) => t('quota.perHour', { pct: fmt.pct(v, v < 0.1 ? 1 : 0) });

/** Shorter windows first inside each group, groups in the host's order. */
function ordered(buckets: QuotaBucketReport[]): QuotaBucketReport[] {
  const groups = [...new Set(buckets.map((b) => b.group))];
  const rank = (w: string) => (w === '5h' ? 0 : w === 'daily' ? 1 : w === 'weekly' ? 2 : 3);
  return [...buckets].sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || rank(a.window) - rank(b.window));
}

function Fact({ label, children, tier }: { label: string; children: React.ReactNode; tier?: 'official' | 'estimated' }) {
  const { t } = useI18n();
  return (
    <div className="qfact">
      <dt title={tier === 'estimated' ? t('tier.estimatedHint') : undefined}>
        {label}
        {tier === 'estimated' && <span className="qfact__est" aria-label={t('tier.estimated')} />}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

function BucketCard({ b, now }: { b: QuotaBucketReport; now: number }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const tone = quotaTone(b.remaining);
  const f = b.forecast;
  const idle = b.pace !== undefined && b.pace.perHour <= 0.0005;
  return (
    <Card title={bucketName(b, t)} icon={BatteryMedium} className="span-6 qcard" actions={<TierTag tier="official" />}>
      <div className="qcard__top">
        <Ring value={b.remaining} tone={tone} size={84} stroke={7}>
          {fmt.pct(b.remaining, 0)}
        </Ring>
        <div className="qcard__head">
          <span className="qcard__left">{t('quota.left')}</span>
          <span className="qcard__reset">{b.resetTime ? t('quota.resetsIn', { time: fmt.until(b.resetTime, now), at: fmt.dateTime(b.resetTime) }) : t('quota.noReset')}</span>
          {f?.beforeReset && f.emptyAt && <span className="qcard__warn">{t('quota.runsOutFirst', { time: fmt.until(f.emptyAt, now) })}</span>}
        </div>
      </div>
      <dl className="qfacts">
        {b.window === 'weekly' && b.weeklyRef && (
          <div className="qpace">
            <div className="qpace__head">
              <span>{t('quota.weeklyPaceTitle')}</span>
              <span className={`num ${b.weeklyRef.delta < -0.1 ? 'tone-warn' : 'subtle'}`}>
                {t('quota.weeklyPaceDelta', {
                  exp: fmt.pct(b.weeklyRef.expectedRemaining, 0),
                  diff: `${b.weeklyRef.delta >= 0 ? '+' : '−'}${fmt.pct(Math.abs(b.weeklyRef.delta), 0)}`,
                })}
              </span>
            </div>
            <div className="qpace__bar" role="img" aria-label={t('quota.weeklyPaceTitle')}>
              <i className={`qpace__fill qpace__fill--${tone}`} style={{ width: `${Math.round(b.remaining * 100)}%` }} />
              <div className="qpace__ticks" aria-hidden="true">
                {Array.from({ length: 7 }, (_, i) => (
                  <span key={i} />
                ))}
              </div>
              <div
                className="qpace__ref"
                style={{ insetInlineStart: `${Math.round(b.weeklyRef.expectedRemaining * 100)}%` }}
                title={t('quota.weeklyPaceRefHint', { day: b.weeklyRef.dayElapsed.toFixed(1), exp: fmt.pct(b.weeklyRef.expectedRemaining, 0) })}
              />
            </div>
            <div className="qpace__days" aria-hidden="true">
              {['D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1'].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
          </div>
        )}
        <Fact label={t('quota.pace')} tier="estimated">
          {b.pace && !idle ? (
            <>
              <b className="num">{perHour(b.pace.perHour, fmt, t)}</b>
              <span className="subtle num"> {t('quota.band', { low: fmt.pct(b.pace.low, 1), high: fmt.pct(b.pace.high, 1) })}</span>
            </>
          ) : b.pace ? (
            <span className="subtle">{t('quota.idle')}</span>
          ) : (
            <span className="subtle">{t('quota.collecting', { n: b.observed })}</span>
          )}
        </Fact>
        {b.sustainablePerHour !== undefined && (
          <Fact label={t('quota.sustainable')} tier="estimated">
            <b className="num">{perHour(b.sustainablePerHour, fmt, t)}</b>
          </Fact>
        )}
        {f && (
          <Fact label={t('quota.forecast')} tier="estimated">
            {f.emptyAt ? (
              <>
                <b className={f.beforeReset ? 'tone-warn' : undefined}>{t('quota.emptyAt', { time: fmt.dateTime(f.emptyAt) })}</b>
                {(f.earliest || f.latest) && <span className="subtle num"> {t('quota.emptyRange', { earliest: f.earliest ? fmt.dateTime(f.earliest) : '—', latest: f.latest ? fmt.dateTime(f.latest) : t('quota.notWithinWindow') })}</span>}
              </>
            ) : (
              <span>{t('quota.lasts')}</span>
            )}
            {f.remainingAtReset !== undefined && !f.beforeReset && <span className="subtle num"> · {t('quota.leftAtReset', { pct: fmt.pct(f.remainingAtReset, 0) })}</span>}
          </Fact>
        )}
        {!f && b.forecastIn !== undefined && (
          <Fact label={t('quota.forecast')} tier="estimated">
            <span className="subtle">{t('quota.forecastPending', { time: fmt.duration(b.forecastIn * 3_600_000) })}</span>
          </Fact>
        )}
        {b.efficiency && (
          <Fact label={t('quota.efficiency')} tier="estimated">
            <b className="num">{t('quota.perPct', { tokens: fmt.compact(b.efficiency.tokensPerPct) })}</b>
            <span className="subtle num"> {t('quota.efficiencyBasis', { tokens: fmt.compact(b.efficiency.tokens), pct: fmt.pct(b.efficiency.consumed, 0) })}</span>
          </Fact>
        )}
        {b.budget && (
          <Fact label={t('quota.budget')} tier="estimated">
            <b className="num">{t('quota.perDay', { pct: fmt.pct(b.budget.perDay, 0) })}</b>
            {b.budget.tokensPerDay !== undefined && <span className="subtle num"> {t('quota.perDayTokens', { tokens: fmt.compact(b.budget.tokensPerDay) })}</span>}
          </Fact>
        )}
      </dl>
      <p className="qcard__basis">{b.pace ? t('quota.basis', { n: b.pace.points, span: fmt.duration(b.pace.spanHours * 3_600_000) }) : t('quota.basisNone')}</p>
    </Card>
  );
}

/** Every bucket on one row each, so model groups can be compared at a glance. */
function CompareCard({ r, now }: { r: QuotaReport; now: number }) {
  const { t } = useI18n();
  const fmt = useFmt();
  return (
    <Card title={t('quota.compare')} icon={Columns3} className="span-12" actions={<TierTag tier="estimated" />}>
      <div className="table-wrap">
        <table className="table qcompare">
          <thead>
            <tr>
              <th>{t('quota.colBucket')}</th>
              <th className="num">{t('quota.left')}</th>
              <th className="num">{t('quota.pace')}</th>
              <th className="num">{t('quota.sustainable')}</th>
              <th>{t('quota.forecast')}</th>
              <th className="num">{t('quota.efficiency')}</th>
            </tr>
          </thead>
          <tbody>
            {ordered(r.buckets).map((b) => (
              <tr key={b.key}>
                <td className="truncate">{bucketName(b, t)}</td>
                <td className="num">
                  <span className={`qcompare__left qcompare__left--${quotaTone(b.remaining)}`}>{fmt.pct(b.remaining, 0)}</span>
                </td>
                <td className="num">{b.pace ? perHour(b.pace.perHour, fmt, t) : '—'}</td>
                <td className="num">{b.sustainablePerHour !== undefined ? perHour(b.sustainablePerHour, fmt, t) : '—'}</td>
                <td>{!b.forecast ? '—' : b.forecast.emptyAt ? <span className={b.forecast.beforeReset ? 'tone-warn' : undefined}>{t('quota.inAbout', { time: fmt.until(b.forecast.emptyAt, now) })}</span> : t('quota.lastsShort')}</td>
                <td className="num">{b.efficiency ? t('quota.perPct', { tokens: fmt.compact(b.efficiency.tokensPerPct) }) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function HistoryCard({ r, days }: { r: QuotaReport; days: number }) {
  const { t, locale } = useI18n();
  const fmt = useFmt();
  const to = Date.parse(r.generatedAt);
  const buckets = ordered(r.buckets);
  const series: TimeSeries[] = buckets.map((b, i) => ({
    key: b.key,
    label: bucketName(b, t),
    color: `var(--series-${(i % 8) + 1})`,
    points: r.history.find((h) => h.key === b.key)?.points ?? [],
  }));
  // The axis starts at the first reading when recording began inside the range (at least an hour shown).
  const first = Math.min(...series.flatMap((s) => s.points.map((p) => p[0])), to);
  const from = Math.max(to - days * 86_400_000, Math.min(first, to - 3_600_000));
  const tick = useMemo(() => {
    const f = to - from <= 36 * 3_600_000 ? new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }) : new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' });
    return (v: number) => f.format(new Date(v));
  }, [from, to, locale]);
  const observed = series.some((s) => s.points.length > 1);
  return (
    <Card title={t('quota.history')} icon={History} className="span-12" actions={<TierTag tier="official" />}>
      {observed ? (
        <TimeLines series={series} from={from} to={to} gapMs={GAP_MS} formatY={(v) => fmt.pct(v, 0)} formatTick={tick} formatTime={(v) => fmt.dateTime(new Date(v).toISOString())} ariaLabel={t('quota.history')} />
      ) : (
        <EmptyState icon={History} title={t('quota.historyEmpty')} desc={t('quota.historyEmptyDesc', { min: r.tracking.intervalMin })} />
      )}
      <p className="footnote-inline">{t('quota.historyNote')}</p>
    </Card>
  );
}

function PlanCard({ r, now }: { r: QuotaReport; now: number }) {
  const { t, tx } = useI18n();
  const fmt = useFmt();
  return (
    <Card title={t('quota.plan')} icon={ListChecks} className="span-7" actions={<TierTag tier="estimated" />}>
      {r.plan.length === 0 ? (
        <p className="insights__calm">{r.buckets.some((b) => b.pace) ? t('quota.planCalm') : t('quota.planCollecting')}</p>
      ) : (
        <ul className="insights__list">
          {r.plan.map((p) => {
            const Icon = PLAN_ICON[p.severity];
            return (
              <li key={p.id} className={`insight insight--${p.severity}`}>
                <Icon className="insight__icon" aria-hidden />
                <div className="insight__body">
                  <span className="insight__text">{tx(p.key, formatParams(p.params, fmt, t, now), p.id)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function ResetsCard({ r, now }: { r: QuotaReport; now: number }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const upcoming = ordered(r.buckets)
    .filter((b) => b.resetTime && Date.parse(b.resetTime) > now && b.remaining < 1)
    .sort((a, b) => Date.parse(a.resetTime!) - Date.parse(b.resetTime!));
  return (
    <Card title={t('quota.resets')} icon={CalendarClock} className="span-5">
      <div className="qresets">
        <h4 className="qresets__label">{t('quota.upcoming')}</h4>
        {upcoming.length === 0 ? (
          <p className="subtle">{t('quota.upcomingNone')}</p>
        ) : (
          <ul className="qresets__list">
            {upcoming.map((b) => (
              <li key={b.key}>
                <span className="truncate">{bucketName(b, t)}</span>
                <span className="num subtle" title={fmt.dateTime(b.resetTime)}>
                  {fmt.until(b.resetTime, now)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <h4 className="qresets__label">{t('quota.recovered')}</h4>
        {r.recoveries.length === 0 ? (
          <p className="subtle">{t('quota.recoveredNone')}</p>
        ) : (
          <ul className="qresets__list">
            {r.recoveries.slice(0, 8).map((x) => (
              <li key={`${x.key}-${x.at}`}>
                <span className="truncate">
                  <RotateCcw className="qresets__icon" aria-hidden />
                  {bucketName(x, t)}
                </span>
                <span className="num">
                  {fmt.pct(x.from, 0)} → {fmt.pct(x.to, 0)}
                </span>
                <span className="num subtle" title={fmt.dateTime(x.at)}>
                  {fmt.relative(x.at, now)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function AlertsCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const { settings, update, loaded } = usePrefs();
  const a = settings.quotaAlerts;
  const save = (patch: Partial<typeof a>) => void update({ quotaAlerts: { ...a, ...patch } }).catch(() => {});
  const presets = LOW_PRESETS.includes(a.lowAt) ? LOW_PRESETS : [...LOW_PRESETS, a.lowAt].sort((x, y) => x - y);
  return (
    <Card title={t('quota.alerts')} icon={BellRing} className="span-6">
      <div className="qalerts">
        <div className="qalerts__row">
          <span>{t('quota.lowAt')}</span>
          <Segmented<string> value={String(a.lowAt)} options={presets.map((v) => ({ value: String(v), label: fmt.pct(v, 0) }))} onChange={(v) => loaded && save({ lowAt: Number(v) })} label={t('quota.lowAt')} />
        </div>
        <label className="check">
          <input type="checkbox" checked={a.notifyRecovered} disabled={!loaded} onChange={(e) => save({ notifyRecovered: e.target.checked })} />
          <span>{t('quota.notifyRecovered')}</span>
        </label>
        <p className="footnote-inline">{t('quota.alertsHint')}</p>
      </div>
    </Card>
  );
}

function ReadingsCard({ r }: { r: QuotaReport }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const cols = ordered(r.buckets);
  const rows = r.snapshots.slice(0, 20);
  return (
    <Card title={t('quota.readings')} icon={History} className="span-6" actions={<TierTag tier="official" />}>
      {rows.length === 0 ? (
        <p className="subtle">{t('quota.readingsNone')}</p>
      ) : (
        <div className="table-wrap qreadings">
          <table className="table">
            <thead>
              <tr>
                <th>{t('quota.colTime')}</th>
                {cols.map((c) => (
                  <th key={c.key} className="num" title={bucketName(c, t)}>
                    <span className="qreadings__group truncate">{c.group}</span>
                    <span className="subtle">{windowName(c.window, t)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.at}>
                  <td className="num">{fmt.dateTime(s.at)}</td>
                  {cols.map((c) => {
                    const v = s.samples.find((x) => x.key === c.key)?.remaining;
                    return (
                      <td key={c.key} className="num">
                        {v === undefined ? '—' : fmt.pct(v, 0)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function QuotaPage({ route }: { route: Route }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const { settings, update } = usePrefs();
  const raw = route.params.get('days');
  const days: Range = RANGES.includes(raw as Range) ? (raw as Range) : '7';
  const q = useResource<QuotaReport>(`/api/quota?days=${days}`, { pollMs: 60_000 });
  const r = q.data;
  const hostDown = isHostDown(q.error);
  const viewMode: QuotaViewMode = settings.quotaView ?? 'all';
  const visibleBuckets = useMemo(() => {
    if (!r) return [];
    const all = ordered(r.buckets);
    if (viewMode !== 'gemini-dual') return all;
    const gem = all.filter((b) => /gemini/i.test(b.group));
    return gem.length ? gem : all;
  }, [r, viewMode]);

  return (
    <div className="page">
      <PageHeader title={t('quota.title')} subtitle={t('quota.subtitle')} updatedAt={q.updatedAt} stale={q.stale} refreshing={q.refreshing} onRefresh={q.reload}>
        <Segmented<QuotaViewMode>
          value={viewMode}
          options={[
            { value: 'all', label: t('quota.viewAll') },
            { value: 'gemini-dual', label: t('quota.viewGeminiDual') },
          ]}
          onChange={(v) => void update({ quotaView: v }).catch(() => {})}
          label={t('quota.viewMode')}
        />
        <Segmented<Range> value={days} options={RANGES.map((d) => ({ value: d, label: t(RANGE_LABEL[d]) }))} onChange={(d) => navigate('quota', { days: d === '7' ? undefined : d }, true)} label={t('quota.range')} />
      </PageHeader>

      {hostDown && !r ? (
        <HostDownState onRetry={q.reload} />
      ) : q.loading && !r ? (
        <div className="grid-12">
          <Card className="span-6">
            <SkeletonRows rows={5} />
          </Card>
          <Card className="span-6">
            <SkeletonRows rows={5} />
          </Card>
          <Card className="span-12">
            <SkeletonBlock height={220} />
          </Card>
        </div>
      ) : q.error && !r ? (
        q.error.code === 'host_no_quota' ? <EmptyState icon={BatteryMedium} title={t('quota.unavailable')} desc={t('quota.unavailableDesc')} /> : <ErrorState error={q.error} onRetry={q.reload} />
      ) : r ? (
        <div className="grid-12">
          <div className="callout span-12 qnote">
            <Info />
            <p>
              {t('quota.sourceNote', { min: r.tracking.intervalMin })}{' '}
              {r.tracking.since ? t('quota.trackingSince', { since: fmt.dateTime(r.tracking.since), count: r.tracking.count }) : t('quota.trackingNone')}
            </p>
          </div>
          {visibleBuckets.map((b) => (
            <BucketCard key={b.key} b={b} now={now} />
          ))}
          <CompareCard r={r} now={now} />
          <HistoryCard r={r} days={Number(days)} />
          <PlanCard r={r} now={now} />
          <ResetsCard r={r} now={now} />
          <AlertsCard />
          <ReadingsCard r={r} />
        </div>
      ) : null}
    </div>
  );
}
