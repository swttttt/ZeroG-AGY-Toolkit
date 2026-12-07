import { Activity, ArrowDown, ArrowUp, ArrowUpRight, Bot, Boxes, CalendarDays, ChartColumn, Check, CircleCheck, Clock, Cpu, Eye, EyeOff, FolderGit2, Gauge, GitBranch, GitCommitHorizontal, GripVertical, Info, Layers, MessagesSquare, OctagonAlert, PieChart, RotateCcw, ServerCog, ShieldCheck, SlidersHorizontal, Sparkles, TriangleAlert, UserRound, Zap } from 'lucide-react';
import { useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { DASHBOARD_CARDS, type AttentionResponse, type AttentionSeverity, type ContextReport, type DashboardCardId, type DashboardLayout, type HostSnapshot, type SessionsResponse, type UsageReport, type WorkspaceResponse } from '../../../src/shared/api';
import { BarChart, Heatmap, Ring, SegmentBar, Sparkline } from '../charts/charts';
import { EmptyState, ErrorState, HostDownState, SkeletonBlock, SkeletonRows } from '../components/states';
import { AnimatedNumber, Badge, Button, Card, Dot, Meter, Segmented, TierTag } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { refreshAll, useResource } from '../lib/resource';
import { href } from '../lib/router';
import { PageHeader } from '../shell/PageHeader';
import { adviceText, contextSegments, formatParams, fresh, resolveOrder, quotaTone, severityLabel, severityTone, sumDays, weekdayLabels, windowLabel } from './shared';

type Metric = 'tokens' | 'cache' | 'calls';

function StatusStrip({ host, context, sessions }: { host: ReturnType<typeof useResource<HostSnapshot>>; context: ReturnType<typeof useResource<ContextReport>>; sessions: ReturnType<typeof useResource<SessionsResponse>> }) {
  const { t } = useI18n();
  const conn = host.data?.connection;
  const account = host.data?.account;
  const running = sessions.data?.sessions.filter((s) => s.running) ?? [];
  return (
    <div className="status-strip">
      <div className="status-tile">
        <div className="status-tile__icon">
          <ServerCog />
        </div>
        <div className="status-tile__text">
          <span className="status-tile__label">{t('dashboard.host')}</span>
          <span className="status-tile__value">
            <Dot tone={!conn ? undefined : conn.connected ? 'ok' : 'bad'} live={conn?.connected} />
            {!conn ? t('status.checking') : conn.connected ? t('status.connected') : t('status.disconnected')}
          </span>
          <span className="status-tile__sub truncate">{conn?.lsVersion ? t('status.lsVersion', { version: conn.lsVersion }) : '—'}</span>
        </div>
      </div>
      <div className="status-tile">
        {account?.avatarDataUrl ? <img className="avatar" src={account.avatarDataUrl} alt="" /> : <div className="status-tile__icon"><UserRound /></div>}
        <div className="status-tile__text">
          <span className="status-tile__label">{t('dashboard.account')}</span>
          <span className="status-tile__value truncate">{account?.name || account?.email || (host.loading ? '…' : '—')}</span>
          <span className="status-tile__sub truncate">{[account?.tierName ?? account?.planName, account?.email].filter(Boolean).join(' · ') || '—'}</span>
        </div>
      </div>
      <div className="status-tile">
        <div className="status-tile__icon">
          <Cpu />
        </div>
        <div className="status-tile__text">
          <span className="status-tile__label">{t('dashboard.model')}</span>
          <span className="status-tile__value truncate">{context.data?.model ?? (context.loading ? '…' : '—')}</span>
          <span className="status-tile__sub truncate">{t('dashboard.modelHint')}</span>
        </div>
      </div>
      <a className="status-tile status-tile--link" href={href('tasks')}>
        <div className="status-tile__icon">
          <Bot />
        </div>
        <div className="status-tile__text">
          <span className="status-tile__label">{t('dashboard.running')}</span>
          <span className="status-tile__value">
            {running.length > 0 && <Dot tone="ok" live />}
            <span className="num">{sessions.data ? running.length : '…'}</span>
          </span>
          <span className="status-tile__sub truncate">{running[0]?.title || t('dashboard.runningIdle')}</span>
        </div>
      </a>
    </div>
  );
}

function QuotaCard({ host, className, compact }: { host: ReturnType<typeof useResource<HostSnapshot>>; className: string; compact: boolean }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const { settings, update } = usePrefs();
  const allGroups = host.data?.quota;
  const dualOnly = settings.quotaView === 'gemini-dual';
  const groups = useMemo(() => {
    if (!allGroups?.length || !dualOnly) return allGroups;
    const gem = allGroups.filter((g) => /gemini/i.test(g.name));
    return gem.length ? gem : allGroups;
  }, [allGroups, dualOnly]);
  return (
    <Card
      title={t('dashboard.quota')}
      icon={Gauge}
      actions={
        <>
          <button
            type="button"
            className={`btn btn--ghost btn--sm ${dualOnly ? 'is-active' : ''}`}
            onClick={() => void update({ quotaView: dualOnly ? 'all' : 'gemini-dual' }).catch(() => {})}
            title={t('quota.viewMode')}
          >
            {t(dualOnly ? 'quota.viewGeminiDual' : 'quota.viewAll')}
          </button>
          <TierTag tier="official" />
          <a className="btn btn--ghost btn--sm" href={href('quota')}>
            {t('common.viewAll')}
            <ArrowUpRight />
          </a>
        </>
      }
      className={className}
    >
      {host.loading ? (
        <SkeletonRows rows={3} />
      ) : !groups?.length ? (
        host.error ? <ErrorState error={host.error} onRetry={host.reload} compact /> : <EmptyState icon={Gauge} title={t('dashboard.quotaUnavailable')} />
      ) : (
        <div className={`quota-groups ${dualOnly ? 'quota-groups--dual' : ''}`}>
          {groups.map((g) => (
            <div className="quota-group" key={g.name}>
              <div className="quota-group__name truncate" title={g.description}>
                {g.name}
              </div>
              <div className="quota-group__rings">
                {[...g.buckets]
                  .sort((a, b) => (a.window === '5h' ? -1 : b.window === '5h' ? 1 : 0))
                  .map((b) => {
                    const resetMs = Date.parse(b.resetTime ?? '');
                    const expRem = b.window === 'weekly' && Number.isFinite(resetMs) ? Math.max(0, Math.min(1, (resetMs - now) / (168 * 3_600_000))) : null;
                    return (
                      <div className="quota" key={b.id}>
                        <Ring value={b.remainingFraction} tone={quotaTone(b.remainingFraction)} size={compact ? 44 : 58} stroke={compact ? 4 : 5}>
                          {fmt.pct(b.remainingFraction, 0)}
                        </Ring>
                        <div className="quota__text">
                          <span className="quota__window">{windowLabel(b, t)}</span>
                          <span className="quota__reset">{b.resetTime ? t('common.resetIn', { time: fmt.until(b.resetTime, now) }) : t('common.noReset')}</span>
                          {expRem !== null && (
                            <div className="qpace__bar qpace__bar--mini" title={t('quota.weeklyPaceDelta', { exp: fmt.pct(expRem, 0), diff: `${b.remainingFraction - expRem >= 0 ? '+' : '−'}${fmt.pct(Math.abs(b.remainingFraction - expRem), 0)}` })}>
                              <i className={`qpace__fill qpace__fill--${quotaTone(b.remainingFraction)}`} style={{ width: `${Math.round(b.remainingFraction * 100)}%` }} />
                              <div className="qpace__ticks" aria-hidden="true">
                                {Array.from({ length: 7 }, (_, i) => (
                                  <span key={i} />
                                ))}
                              </div>
                              <div className="qpace__ref" style={{ left: `${Math.round(expRem * 100)}%` }} />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function TokensCard({ usage, usage90, className, compact }: { usage: ReturnType<typeof useResource<UsageReport>>; usage90: ReturnType<typeof useResource<UsageReport>>; className: string; compact: boolean }) {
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
}

function PerfCard({ usage, className, compact }: { usage: ReturnType<typeof useResource<UsageReport>>; className: string; compact: boolean }) {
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
}

function TrendCard({ usage, className, compact }: { usage: ReturnType<typeof useResource<UsageReport>>; className: string; compact: boolean }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const [metric, setMetric] = useState<Metric>('tokens');
  const data = useMemo(
    () =>
      (usage.data?.daily ?? []).map((d) => ({
        key: d.date,
        label: fmt.day(d.date),
        value: metric === 'tokens' ? fresh(d) : metric === 'cache' ? d.cacheRead : d.calls,
        rows: [
          { label: t('usage.input'), value: fmt.num(d.input), color: 'var(--series-1)' },
          { label: t('usage.output'), value: fmt.num(d.output) },
          { label: t('usage.cacheRead'), value: fmt.num(d.cacheRead) },
          { label: t('usage.calls'), value: fmt.num(d.calls) },
        ],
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
}

function ContextCard({ context, className, compact }: { context: ReturnType<typeof useResource<ContextReport>>; className: string; compact: boolean }) {
  const { t, tx } = useI18n();
  const fmt = useFmt();
  const c = context.data;
  const tone = c ? severityTone(c.health.severity) : undefined;
  return (
    <Card
      title={t('dashboard.contextNow')}
      icon={Layers}
      className={className}
      actions={
        <a className="btn btn--ghost btn--sm" href={href('context', c ? { session: c.session.id } : undefined)}>
          {t('common.viewAll')}
          <ArrowUpRight />
        </a>
      }
    >
      {context.loading ? (
        <SkeletonRows rows={4} />
      ) : context.error && !c ? (
        context.error.code === 'no_session' ? <EmptyState icon={Layers} title={t('context.emptyTitle')} desc={t('context.emptyDesc')} /> : <ErrorState error={context.error} onRetry={context.reload} compact />
      ) : c ? (
        <div className="ctx-mini">
          <div className="ctx-mini__head">
            <div className="hero-num">
              <AnimatedNumber value={c.utilization * 100} format={(n) => fmt.pct(n / 100)} />
            </div>
            <Badge tone={tone}>{severityLabel(c.health.severity, t)}</Badge>
          </div>
          <div className="ctx-mini__sub">
            <span className="num">{fmt.compact(c.used)}</span> / <span className="num">{fmt.compact(c.max)}</span>
            <span className="subtle truncate"> · {c.session.title}</span>
          </div>
          <SegmentBar segments={contextSegments(c.groups, tx)} total={c.max} format={fmt.compact} ariaLabel={t('context.structure')} height={10} />
          {!compact && <p className="ctx-mini__advice">{adviceText(c.advice[0]!, tx)}</p>}
        </div>
      ) : null}
    </Card>
  );
}

function ActivityCard({ usage90, className }: { usage90: ReturnType<typeof useResource<UsageReport>>; className: string }) {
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
}

function ModelsCard({ usage, className, compact }: { usage: ReturnType<typeof useResource<UsageReport>>; className: string; compact: boolean }) {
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
}

function RecentCard({ sessions, className, compact }: { sessions: ReturnType<typeof useResource<SessionsResponse>>; className: string; compact: boolean }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const list = sessions.data?.sessions.slice(0, compact ? 4 : 6) ?? [];
  return (
    <Card
      title={t('dashboard.recent')}
      icon={MessagesSquare}
      className={className}
      bodyClass="card__body--flush"
      actions={
        <a className="btn btn--ghost btn--sm" href={href('sessions')}>
          {t('common.viewAll')}
          <ArrowUpRight />
        </a>
      }
    >
      {sessions.loading ? (
        <div style={{ padding: '4px 16px 16px' }}>
          <SkeletonRows rows={5} />
        </div>
      ) : sessions.error && !sessions.data ? (
        <ErrorState error={sessions.error} onRetry={sessions.reload} compact />
      ) : !list.length ? (
        <EmptyState icon={MessagesSquare} title={t('sessions.emptyTitle')} desc={t('sessions.emptyDesc')} />
      ) : (
        <ul className="session-mini">
          {list.map((s) => (
            <li key={s.id}>
              <a href={href('sessions', { id: s.id })}>
                <Dot tone={s.running ? 'ok' : undefined} live={s.running} />
                <span className="session-mini__title truncate">{s.title || s.id.slice(0, 8)}</span>
                <span className="session-mini__time">{fmt.relative(s.modifiedAt, now)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SystemCard({ host, className }: { host: ReturnType<typeof useResource<HostSnapshot>>; className: string }) {
  const { t } = useI18n();
  const sidecars = host.data?.sidecars ?? [];
  const running = sidecars.filter((s) => s.running).length;
  return (
    <Card title={t('dashboard.system')} icon={ShieldCheck} className={className} actions={<TierTag tier="official" />}>
      {host.loading ? (
        <SkeletonRows rows={3} />
      ) : (
        <div className="sys-list">
          <div className="sys-row">
            <Boxes />
            <span>{t('dashboard.sidecarsRunning', { n: running })}</span>
          </div>
          {sidecars.map((s) => (
            <div className="sys-row sys-row--sub" key={s.id}>
              <Dot tone={s.running ? 'ok' : 'warn'} />
              <span className="truncate">{s.name}</span>
              <span className="subtle mono truncate">{s.id}</span>
            </div>
          ))}
          <div className="sys-row">
            <Clock />
            <span className="subtle">{host.data ? t('common.updated', { time: new Date(host.data.fetchedAt).toLocaleTimeString() }) : '—'}</span>
          </div>
        </div>
      )}
    </Card>
  );
}

const SEVERITY_ICON: Record<AttentionSeverity, typeof Info> = { critical: OctagonAlert, warn: TriangleAlert, notice: Info, info: Sparkles };

function AttentionStrip({ attention }: { attention: ReturnType<typeof useResource<AttentionResponse>> }) {
  const { t, tx } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const items = attention.data?.items ?? [];
  if (attention.loading) return <div className="attention attention--loading"><SkeletonRows rows={1} /></div>;
  if (attention.error && !attention.data) return null;
  if (!items.length) {
    return (
      <div className="attention attention--calm" role="status">
        <CircleCheck />
        <span>{t('attention.allClear')}</span>
        {attention.data?.skipped.length ? <span className="subtle">· {t('attention.partial')}</span> : null}
      </div>
    );
  }
  const shown = items.slice(0, 4);
  return (
    <section className="attention" aria-label={t('attention.title')}>
      <h2 className="attention__title">{t('attention.title')}</h2>
      <ul className="attention__list">
        {shown.map((item) => {
          const Icon = SEVERITY_ICON[item.severity];
          const text = tx(item.key, formatParams(item.params, fmt, t, now), item.id);
          const body = (
            <>
              <Icon className={`attention__icon attention__icon--${item.severity}`} aria-hidden />
              <span className="attention__text">{text}</span>
              {item.tier === 'estimated' && <TierTag tier="estimated" />}
              {item.href && <ArrowUpRight className="attention__go" aria-hidden />}
            </>
          );
          return (
            <li key={item.id} className={`attention__item attention__item--${item.severity}`}>
              {item.href ? <a href={item.href}>{body}</a> : <div>{body}</div>}
            </li>
          );
        })}
      </ul>
      {items.length > shown.length && <p className="attention__more subtle">{t('attention.more', { n: items.length - shown.length })}</p>}
    </section>
  );
}

function WorkspaceCard({ workspace, className, compact }: { workspace: ReturnType<typeof useResource<WorkspaceResponse>>; className: string; compact: boolean }) {
  const { t, locale } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const w = workspace.data?.current;
  const g = w?.git;
  return (
    <Card title={t('dashboard.workspace')} icon={FolderGit2} className={className} actions={<span className="subtle card-hint">{t('dashboard.gitReadOnly')}</span>}>
      {workspace.loading ? (
        <SkeletonRows rows={3} />
      ) : workspace.error && !workspace.data ? (
        <ErrorState error={workspace.error} onRetry={workspace.reload} compact />
      ) : !w ? (
        <EmptyState icon={FolderGit2} title={t('dashboard.noWorkspace')} desc={t('dashboard.noWorkspaceDesc')} />
      ) : (
        <div className="ws-card">
          <div className="ws-card__name">
            <span className="truncate">{w.name}</span>
            {w.running > 0 && <Badge tone="ok">{t('dashboard.wsRunning', { n: w.running })}</Badge>}
          </div>
          <div className="ws-card__path mono truncate" title={w.path}>
            {w.path}
          </div>
          {w.nameOnly ? (
            <p className="ws-card__note">{t('dashboard.wsNameOnly')}</p>
          ) : !w.exists ? (
            <p className="ws-card__note">{t('dashboard.wsMissing')}</p>
          ) : !g ? (
            <p className="ws-card__note">{w.gitError === 'not-repo' ? (w.childRepos?.length ? t('dashboard.gitChildRepos', { n: w.childRepos.length, names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(w.childRepos) }) : t('dashboard.gitNotRepo')) : w.gitError === 'not-installed' ? t('dashboard.gitMissing') : w.gitError === 'timeout' ? t('dashboard.gitTimeout') : t('dashboard.gitFailed', { detail: w.gitErrorDetail ?? '' })}</p>
          ) : (
            <>
              <div className="ws-card__branch">
                <span className="git-pill" title={g.upstream}>
                  <GitBranch />
                  <span className="truncate">{g.detached ? t('dashboard.gitDetached') : g.branch}</span>
                </span>
                {g.ahead ? (
                  <span className="git-ab num" title={t('dashboard.gitAhead', { n: g.ahead })}>
                    <ArrowUp />
                    {g.ahead}
                  </span>
                ) : null}
                {g.behind ? (
                  <span className="git-ab num" title={t('dashboard.gitBehind', { n: g.behind })}>
                    <ArrowDown />
                    {g.behind}
                  </span>
                ) : null}
                {!g.upstream && !g.detached && <span className="subtle">{t('dashboard.gitNoUpstream')}</span>}
              </div>
              <div className="ws-card__changes">
                {g.conflicts > 0 && <Badge tone="bad">{t('dashboard.gitConflicts', { n: g.conflicts })}</Badge>}
                <span>{t('dashboard.gitStaged', { n: g.staged })}</span>
                <span>{t('dashboard.gitUnstaged', { n: g.unstaged })}</span>
                <span>{t('dashboard.gitUntracked', { n: g.untracked })}</span>
                {(g.added > 0 || g.removed > 0) && (
                  <span className="num">
                    <span className="diff-add">+{fmt.num(g.added)}</span> <span className="diff-del">−{fmt.num(g.removed)}</span>
                  </span>
                )}
              </div>
              {!compact && g.lastCommit && (
                <div className="ws-card__commit" title={g.lastCommit.subject}>
                  <GitCommitHorizontal />
                  <span className="mono">{g.lastCommit.hash}</span>
                  <span className="truncate">{g.lastCommit.subject}</span>
                  <span className="subtle">{fmt.relative(g.lastCommit.time, now)}</span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Card>
  );
}

function AvailableModelsCard({ host, className, compact }: { host: ReturnType<typeof useResource<HostSnapshot>>; className: string; compact: boolean }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const models = host.data?.models ?? [];
  return (
    <Card title={t('dashboard.available')} icon={Cpu} className={className} bodyClass="card__body--flush" actions={<TierTag tier="official" />}>
      {host.loading ? (
        <div style={{ padding: '4px 16px 16px' }}>
          <SkeletonRows rows={4} />
        </div>
      ) : host.error && !host.data ? (
        <ErrorState error={host.error} onRetry={host.reload} compact />
      ) : !models.length ? (
        <EmptyState icon={Cpu} title={t('dashboard.availableEmpty')} />
      ) : (
        <ul className={`avail-list ${compact ? 'avail-list--compact' : ''}`}>
          {models.map((m) => (
            <li key={m.id} title={m.id}>
              <span className="avail-list__name truncate">
                {m.label}
                {m.recommended && <Badge tone="accent">{t('dashboard.recommended')}</Badge>}
              </span>
              <span className="avail-list__meta subtle">
                {[m.provider, m.maxContextTokens ? t('dashboard.ctxSize', { size: fmt.compact(m.maxContextTokens) }) : undefined].filter(Boolean).join(' · ')}
              </span>
              {m.remainingFraction !== undefined ? (
                <span className="avail-list__quota" title={t('dashboard.remaining')}>
                  <span className="share__bar">
                    <i style={{ width: `${Math.max(0, Math.min(1, m.remainingFraction)) * 100}%`, background: `var(--${quotaTone(m.remainingFraction) === 'ok' ? 'ok' : quotaTone(m.remainingFraction) === 'warn' ? 'warn' : 'bad'})` }} />
                  </span>
                  <span className="num">{fmt.pct(m.remainingFraction, 0)}</span>
                </span>
              ) : (
                <span className="avail-list__quota subtle">—</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Default spans per layout. Hidden or reordered cards reflow (grid-auto-flow: dense). */
const SPANS: Record<DashboardCardId, { detailed: number; compact: number }> = {
  quota: { detailed: 5, compact: 6 },
  tokens: { detailed: 4, compact: 3 },
  perf: { detailed: 3, compact: 3 },
  trend: { detailed: 8, compact: 6 },
  context: { detailed: 4, compact: 3 },
  workspace: { detailed: 4, compact: 3 },
  activity: { detailed: 5, compact: 6 },
  models: { detailed: 3, compact: 3 },
  available: { detailed: 4, compact: 3 },
  recent: { detailed: 4, compact: 3 },
  system: { detailed: 4, compact: 3 },
};

const CARD_TITLE: Record<DashboardCardId, MessageKey> = {
  quota: 'dashboard.quota',
  tokens: 'dashboard.today',
  perf: 'dashboard.perf',
  trend: 'dashboard.trend',
  context: 'dashboard.contextNow',
  workspace: 'dashboard.workspace',
  activity: 'dashboard.activity',
  models: 'dashboard.models',
  available: 'dashboard.available',
  recent: 'dashboard.recent',
  system: 'dashboard.system',
};

function EditSlot({ id, index, count, title, onMove, onHide, onDrop, children }: { id: DashboardCardId; index: number; count: number; title: string; onMove: (from: number, to: number) => void; onHide: (id: DashboardCardId) => void; onDrop: (dragged: DashboardCardId, target: DashboardCardId) => void; children: ReactNode }) {
  const { t } = useI18n();
  const [over, setOver] = useState(false);
  const onDragStart = (e: DragEvent) => {
    e.dataTransfer.setData('text/x-zerog-card', id);
    e.dataTransfer.effectAllowed = 'move';
  };
  return (
    <div
      className={`dash-edit ${over ? 'is-over' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('text/x-zerog-card')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const dragged = e.dataTransfer.getData('text/x-zerog-card') as DashboardCardId;
        if (dragged && dragged !== id) onDrop(dragged, id);
      }}
    >
      <div className="dash-edit__bar">
        <span className="dash-edit__handle" draggable onDragStart={onDragStart} title={t('dashboard.dragHint')} aria-hidden>
          <GripVertical />
        </span>
        <span className="dash-edit__title truncate">{title}</span>
        <Button size="sm" variant="ghost" iconOnly icon={ArrowUp} disabled={index === 0} onClick={() => onMove(index, index - 1)} title={t('dashboard.moveEarlier')} aria-label={`${t('dashboard.moveEarlier')} · ${title}`} />
        <Button size="sm" variant="ghost" iconOnly icon={ArrowDown} disabled={index === count - 1} onClick={() => onMove(index, index + 1)} title={t('dashboard.moveLater')} aria-label={`${t('dashboard.moveLater')} · ${title}`} />
        <Button size="sm" variant="ghost" iconOnly icon={EyeOff} onClick={() => onHide(id)} title={t('dashboard.hideCard')} aria-label={`${t('dashboard.hideCard')} · ${title}`} />
      </div>
      <div className="dash-edit__card" inert>
        {children}
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { t } = useI18n();
  const { settings, update } = usePrefs();
  const host = useResource<HostSnapshot>('/api/host', { pollMs: 30_000 });
  const sessions = useResource<SessionsResponse>('/api/sessions', { pollMs: 20_000 });
  const context = useResource<ContextReport>('/api/context', { pollMs: 20_000 });
  const usage = useResource<UsageReport>('/api/usage?days=30', { pollMs: 60_000 });
  const usage90 = useResource<UsageReport>('/api/usage?days=90', { pollMs: 120_000 });
  const attention = useResource<AttentionResponse>('/api/attention', { pollMs: 20_000 });
  const workspace = useResource<WorkspaceResponse>('/api/workspace', { pollMs: 30_000 });
  const [editing, setEditing] = useState(false);

  const layout = settings.dashboard;
  const order = useMemo(() => resolveOrder(layout.order), [layout.order]);
  const hidden = new Set(layout.hidden);
  const visible = order.filter((id) => !hidden.has(id));
  const compact = layout.layout === 'compact';
  const save = (patch: Partial<DashboardLayout>) => void update({ dashboard: { ...layout, order, ...patch } });
  const move = (from: number, to: number) => {
    if (to < 0 || to >= visible.length) return;
    // Move inside the visible list, keeping hidden cards where they were.
    const ids = [...visible];
    const [card] = ids.splice(from, 1);
    ids.splice(to, 0, card!);
    let k = 0;
    save({ order: order.map((id) => (hidden.has(id) ? id : ids[k++]!)) });
  };
  const dropOn = (dragged: DashboardCardId, target: DashboardCardId) => move(visible.indexOf(dragged), visible.indexOf(target));

  const disconnected = host.data && !host.data.connection.connected;

  const render = (id: DashboardCardId, className: string): ReactNode => {
    switch (id) {
      case 'quota':
        return <QuotaCard host={host} className={className} compact={compact} />;
      case 'tokens':
        return <TokensCard usage={usage} usage90={usage90} className={className} compact={compact} />;
      case 'perf':
        return <PerfCard usage={usage} className={className} compact={compact} />;
      case 'trend':
        return <TrendCard usage={usage} className={className} compact={compact} />;
      case 'context':
        return <ContextCard context={context} className={className} compact={compact} />;
      case 'workspace':
        return <WorkspaceCard workspace={workspace} className={className} compact={compact} />;
      case 'activity':
        return <ActivityCard usage90={usage90} className={className} />;
      case 'models':
        return <ModelsCard usage={usage} className={className} compact={compact} />;
      case 'available':
        return <AvailableModelsCard host={host} className={className} compact={compact} />;
      case 'recent':
        return <RecentCard sessions={sessions} className={className} compact={compact} />;
      case 'system':
        return <SystemCard host={host} className={className} />;
    }
  };

  return (
    <div className="page">
      <PageHeader title={t('dashboard.title')} subtitle={t('dashboard.subtitle')} updatedAt={host.updatedAt} refreshing={host.refreshing || usage.refreshing} onRefresh={refreshAll}>
        {!disconnected && (
          <Button variant={editing ? 'primary' : 'ghost'} size="sm" icon={editing ? Check : SlidersHorizontal} onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
            {editing ? t('dashboard.doneEditing') : t('dashboard.customize')}
          </Button>
        )}
      </PageHeader>
      {disconnected ? (
        <Card>
          <HostDownState onRetry={refreshAll} />
        </Card>
      ) : (
        <>
          <StatusStrip host={host} context={context} sessions={sessions} />
          {editing ? (
            <div className="dash-toolbar" role="toolbar" aria-label={t('dashboard.customize')}>
              <Segmented<DashboardLayout['layout']>
                value={layout.layout}
                onChange={(v) => save({ layout: v })}
                label={t('dashboard.layout')}
                options={[
                  { value: 'detailed', label: t('dashboard.layoutDetailed') },
                  { value: 'compact', label: t('dashboard.layoutCompact') },
                ]}
              />
              <span className="subtle dash-toolbar__hint">{t('dashboard.editHint')}</span>
              <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => save({ order: [...DASHBOARD_CARDS], hidden: [], layout: 'detailed' })}>
                {t('dashboard.resetLayout')}
              </Button>
            </div>
          ) : (
            <AttentionStrip attention={attention} />
          )}
          <div className={`grid-12 dash-grid ${compact ? 'dash-grid--compact' : ''}`}>
            {visible.map((id, i) => {
              const span = `span-${SPANS[id][compact ? 'compact' : 'detailed']}`;
              if (!editing) return <div key={id} className={`dash-slot ${span}`}>{render(id, '')}</div>;
              return (
                <div key={id} className={`dash-slot ${span}`}>
                  <EditSlot id={id} index={i} count={visible.length} title={t(CARD_TITLE[id])} onMove={move} onHide={(c) => save({ hidden: [...layout.hidden, c] })} onDrop={dropOn}>
                    {render(id, '')}
                  </EditSlot>
                </div>
              );
            })}
          </div>
          {editing && layout.hidden.length > 0 && (
            <div className="dash-hidden">
              <span className="subtle">{t('dashboard.hiddenCards')}</span>
              {DASHBOARD_CARDS.filter((id) => hidden.has(id)).map((id) => (
                <Button key={id} size="sm" icon={Eye} onClick={() => save({ hidden: layout.hidden.filter((h) => h !== id) })}>
                  {t(CARD_TITLE[id])}
                </Button>
              ))}
            </div>
          )}
          {!editing && visible.length === 0 && (
            <EmptyState icon={SlidersHorizontal} title={t('dashboard.allHidden')} desc={t('dashboard.allHiddenDesc')} />
          )}
        </>
      )}
    </div>
  );
}
