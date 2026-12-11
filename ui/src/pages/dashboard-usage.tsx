import { Activity, CalendarDays, ChartColumn, PieChart, Zap } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { BarChart, Heatmap, Sparkline } from '../charts/charts';
import { EmptyState, ErrorState, SkeletonBlock, SkeletonRows } from '../components/states';
import { AnimatedNumber, Card, Meter, Segmented, TierTag } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';
import { useUsage30, useUsage90 } from './dashboard-data';
import { fresh, sumDays, tokenTipRows, weekdayLabels } from './shared';

type Metric = 'tokens' | 'cache' | 'calls';

export const TokensCard = memo(function TokensCard({ className, compact }: { className: string; compact: boolean }) {
  const usage = useUsage30();
  const usage90 = useUsage90();
  const { t } = useI18n();
  const fmt = useFmt();
  const r = usage.data;
  const daily = usage90.data?.daily ?? r?.daily ?? [];
  const last7 = sumDays(daily.slice(-7));
  const last30 = sumDays(daily.slice(-30));
  return (
    <Card title={t('dashboard.today')} icon={Zap} actions={<TierTag tier="official" />} className={className}>
      {usage.loading ? (
        <SkeletonRows rows={3} />
      ) : usage.error && !r ? (
        <ErrorState error={usage.error} onRetry={usage.reload} compact />
      ) : (
        <div className="tokens-card">
          <div className="hero-num">
            <AnimatedNumber value={r ? fresh(r.today) : 0} format={fmt.compact} />
            <span className="hero-num__unit">{t('common.tokens')}</span>
          </div>
          <div className="tokens-card__meta">
            <span>{t('common.calls', { n: r?.today.calls ?? 0 })}</span>
            <span className="subtle">·</span>
            <span>
              {t('usage.cacheRead')} {fmt.compact(r?.today.cacheRead)}
            </span>
          </div>
          {!compact && <Sparkline values={daily.slice(-14).map((d) => fresh(d))} height={36} />}
          <div className="mini-stats">
            <div>
              <span>{t('dashboard.last7')}</span>
              <b className="num">{fmt.compact(fresh(last7))}</b>
            </div>
            <div>
              <span>{t('dashboard.last30')}</span>
              <b className="num">{fmt.compact(fresh(last30))}</b>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
});

export const PerfCard = memo(function PerfCard({ className, compact }: { className: string; compact: boolean }) {
  const usage = useUsage30();
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(15_000);
  const r = usage.data;
  const last = r?.lastCall;
  return (
    <Card title={t('dashboard.perf')} icon={Activity} actions={<TierTag tier="official" />} className={className}>
      {usage.loading ? (
        <SkeletonRows rows={3} />
      ) : usage.error && !r ? (
        <ErrorState error={usage.error} onRetry={usage.reload} compact />
      ) : (
        <div className="perf-card">
          <div className="perf-card__hero">
            <div className="hero-num">
              <AnimatedNumber value={(r?.cacheHitRate ?? 0) * 100} format={(n) => fmt.pct(n / 100)} />
            </div>
            <span className="subtle">{t('dashboard.cacheHit')}</span>
          </div>
          <Meter value={r?.cacheHitRate ?? 0} tone="ok" label={t('dashboard.cacheHit')} />
          <div className="mini-stats">
            <div>
              <span>{t('dashboard.ttft')} P50</span>
              <b className="num">{fmt.ms(r?.latency.ttftP50Ms)}</b>
            </div>
            <div>
              <span>{t('usage.speed')}</span>
              <b className="num">{r?.latency.outputTps ? t('common.perSecond', { n: Math.round(r.latency.outputTps) }) : '—'}</b>
            </div>
          </div>
          {!compact && (
            <div className="last-call" title={t('dashboard.lastCallHint')}>
              <span className="last-call__label">
                <Zap />
                {t('dashboard.lastCall')}
              </span>
              {last ? (
                <span className="last-call__value">
                  <b className="num">{last.outputTps ? t('common.perSecond', { n: Math.round(last.outputTps) }) : '—'}</b>
                  <span className="subtle num">
                    {t('dashboard.ttft')} {fmt.ms(last.ttftMs)} · {fmt.relative(last.time, now)}
                  </span>
                </span>
              ) : (
                <span className="subtle">—</span>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
});

export const TrendCard = memo(function TrendCard({ className, compact }: { className: string; compact: boolean }) {
  const usage = useUsage30();
  const { t } = useI18n();
  const fmt = useFmt();
  const [metric, setMetric] = useState<Metric>('tokens');
  const data = useMemo(
    () =>
      (usage.data?.daily ?? []).map((d) => ({
        key: d.date,
        label: fmt.day(d.date),
        value: metric === 'tokens' ? fresh(d) : metric === 'cache' ? d.cacheRead : d.calls,
        rows: tokenTipRows(d, t, fmt),
      })),
    [usage.data, metric, fmt, t],
  );
  const empty = usage.data && usage.data.totals.calls === 0;
  return (
    <Card
      title={t('dashboard.trend')}
      icon={ChartColumn}
      className={className}
      actions={
        <Segmented<Metric>
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'tokens', label: t('dashboard.metricTokens') },
            { value: 'cache', label: t('dashboard.metricCache') },
            { value: 'calls', label: t('dashboard.metricCalls') },
          ]}
        />
      }
    >
      {usage.loading ? (
        <SkeletonBlock height={compact ? 130 : 190} />
      ) : usage.error && !usage.data ? (
        <ErrorState error={usage.error} onRetry={usage.reload} />
      ) : empty ? (
        <EmptyState icon={ChartColumn} title={t('usage.emptyTitle')} desc={t('usage.emptyDesc')} />
      ) : (
        <BarChart data={data} height={compact ? 130 : 190} format={fmt.compact} ariaLabel={t('dashboard.trend')} />
      )}
    </Card>
  );
});

export const ActivityCard = memo(function ActivityCard({ className }: { className: string }) {
  const usage90 = useUsage90();
  const { t, locale } = useI18n();
  const fmt = useFmt();
  const days = (usage90.data?.daily ?? []).slice(-84).map((d) => ({
    date: d.date,
    value: d.calls,
    title: fmt.day(d.date),
    rows: [
      { label: t('usage.calls'), value: fmt.num(d.calls) },
      { label: t('dashboard.metricTokens'), value: fmt.compact(fresh(d)) },
    ],
  }));
  return (
    <Card title={t('dashboard.activity')} icon={CalendarDays} className={className} actions={<span className="subtle card-hint">{t('dashboard.activityHint')}</span>}>
      {usage90.loading ? (
        <SkeletonBlock height={120} />
      ) : usage90.error && !usage90.data ? (
        <ErrorState error={usage90.error} onRetry={usage90.reload} compact />
      ) : (
        <>
          <Heatmap days={days} weekdayLabels={weekdayLabels(locale)} ariaLabel={t('dashboard.activity')} />
          <div className="heat-scale">
            <span>{t('dashboard.less')}</span>
            {[0, 1, 2, 3, 4].map((l) => (
              <i key={l} style={{ background: `var(--seq-${l})` }} />
            ))}
            <span>{t('dashboard.more')}</span>
          </div>
        </>
      )}
    </Card>
  );
});

export const ModelsCard = memo(function ModelsCard({ className, compact }: { className: string; compact: boolean }) {
  const usage = useUsage30();
  const { t } = useI18n();
  const fmt = useFmt();
  const rows = usage.data?.byModel ?? [];
  const total = rows.reduce((s, m) => s + fresh(m), 0);
  return (
    <Card title={t('dashboard.models')} icon={PieChart} className={className} actions={<span className="subtle card-hint">{t('dashboard.last30')}</span>}>
      {usage.loading ? (
        <SkeletonRows rows={4} />
      ) : !rows.length ? (
        <EmptyState icon={PieChart} title={t('usage.emptyTitle')} />
      ) : (
        <div className="model-list">
          {rows.slice(0, compact ? 3 : 5).map((m) => (
            <div className="model-row" key={m.key} title={m.key}>
              <div className="model-row__top">
                <span className="truncate">{m.label}</span>
                <span className="num subtle">{fmt.pct(fresh(m) / Math.max(1, total), 0)}</span>
              </div>
              <div className="share__bar">
                <i style={{ width: `${(fresh(m) / Math.max(1, total)) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
});
