import { ChevronRight, CircleAlert, CircleCheck, DatabaseZap, Info, Layers, Lightbulb, MessageSquareText, MessagesSquare, Minimize2, TrendingUp, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ContextAdvice, ContextPart, ContextReport, SessionsResponse } from '../../../src/shared/api';
import { LineChart, Ring, SegmentBar, Sparkline, type Segment } from '../charts/charts';
import { EmptyState, ErrorState, HostDownState, SkeletonBlock, SkeletonRows } from '../components/states';
import { AnimatedNumber, Badge, Card, Stat, TierTag } from '../components/ui';
import { useI18n, type I18n, type MessageKey } from '../i18n';
import { useFmt } from '../lib/hooks';
import { useResource, isHostDown } from '../lib/resource';
import { navigate, type Route } from '../lib/router';
import { PageHeader } from '../shell/PageHeader';
import { adviceText, contextSegments, groupColor, groupLabel, severityLabel, severityTone } from './shared';

const ADVICE_ICON = { ok: CircleCheck, notice: Info, warn: TriangleAlert, critical: CircleAlert } as const;

function AdviceList({ advice }: { advice: ContextAdvice[] }) {
  const { tx } = useI18n();
  return (
    <ul className="advice">
      {advice.map((a) => {
        const Icon = ADVICE_ICON[a.severity];
        return (
          <li key={a.id} className={`advice__item advice__item--${severityTone(a.severity)}`}>
            <Icon />
            <span>{adviceText(a, tx)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Structure({ report }: { report: ContextReport }) {
  const { t, tx } = useI18n();
  const fmt = useFmt();
  const [open, setOpen] = useState<string | null>(null);
  const groups = [...report.groups].sort((a, b) => b.tokens - a.tokens);
  return (
    <>
      <SegmentBar segments={contextSegments(report.groups, tx)} total={report.max} height={14} format={fmt.compact} ariaLabel={t('context.structure')} />
      <div className="legend">
        {contextSegments(report.groups, tx).map((s) => (
          <span className="legend__item" key={s.key}>
            <span className="legend__swatch" style={{ background: s.color }} />
            {s.label}
            <span className="legend__value">{fmt.compact(s.value)}</span>
          </span>
        ))}
      </div>
      <div className="tree">
        {groups.map((g) => {
          const key = g.type || g.name;
          const expanded = open === key;
          return (
            <div className={`tree__group ${expanded ? 'is-open' : ''}`} key={key}>
              <button className="tree__row" onClick={() => setOpen(expanded ? null : key)} aria-expanded={expanded}>
                <ChevronRight className="tree__chev" />
                <span className="legend__swatch" style={{ background: groupColor(g.type) }} />
                <span className="tree__name truncate">{groupLabel(g, tx)}</span>
                <span className="tree__pct num">{fmt.pct(g.tokens / Math.max(1, report.used))}</span>
                <span className="tree__val num">{fmt.num(g.tokens)}</span>
              </button>
              {expanded && (
                <div className="tree__children">
                  {g.children.map((c) => (
                    <div className="tree__child" key={c.name}>
                      <span className="truncate mono">{c.name}</span>
                      <span className="tree__bar">
                        <i style={{ width: `${(c.tokens / Math.max(1, g.children[0]?.tokens ?? 1)) * 100}%`, background: groupColor(g.type) }} />
                      </span>
                      <span className="num">{fmt.num(c.tokens)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Fixed order and colour per part: colour follows the part, never its size. */
const PARTS: { part: ContextPart; label: MessageKey; color: string }[] = [
  { part: 'user', label: 'context.partUser', color: 'var(--series-1)' },
  { part: 'assistant', label: 'context.partAssistant', color: 'var(--series-2)' },
  { part: 'files', label: 'context.partFiles', color: 'var(--series-3)' },
  { part: 'tools', label: 'context.partTools', color: 'var(--series-4)' },
  { part: 'system', label: 'context.partSystem', color: 'var(--series-5)' },
  { part: 'checkpoint', label: 'context.partCheckpoint', color: 'var(--series-6)' },
  { part: 'other', label: 'context.partOther', color: 'var(--chart-axis)' },
];

const partLabel = (part: ContextPart | undefined, t: I18n['t']) => t(PARTS.find((p) => p.part === part)?.label ?? 'context.partOther');

function Composition({ report }: { report: ContextReport }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const comp = report.composition;
  if (!comp) return <EmptyState icon={MessagesSquare} title={t('context.compositionEmpty')} />;
  const total = Object.values(comp.parts).reduce((a, b) => a + b, 0);
  const segments: Segment[] = PARTS.filter((p) => comp.parts[p.part] > 0).map((p) => ({ key: p.part, label: t(p.label), value: comp.parts[p.part], color: p.color }));
  return (
    <>
      <SegmentBar segments={segments} total={total} height={14} format={fmt.compact} ariaLabel={t('context.composition')} />
      <div className="part-grid">
        {PARTS.filter((p) => comp.parts[p.part] > 0 || p.part !== 'other').map((p) => (
          <div className="part-cell" key={p.part}>
            <span className="part-cell__label">
              <span className="legend__swatch" style={{ background: p.color }} />
              {t(p.label)}
            </span>
            <b className="num">{fmt.compact(comp.parts[p.part])}</b>
            <span className="subtle num">{fmt.pct(comp.parts[p.part] / Math.max(1, total), 0)}</span>
          </div>
        ))}
      </div>
      {!comp.attributed && <p className="footnote-inline">{t('context.compositionUnattributed')}</p>}
    </>
  );
}

function CacheReuse({ report }: { report: ContextReport }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const values = report.series.map((p) => p.cacheHit ?? 0);
  return (
    <div className="cache-reuse">
      <div className="mini-stats">
        <div>
          <span>{t('context.cacheOverall')}</span>
          <b className="num">{fmt.pct(report.cache.overall)}</b>
        </div>
        <div>
          <span>{t('context.cacheRecent')}</span>
          <b className="num">{fmt.pct(report.cache.recent)}</b>
        </div>
      </div>
      {values.length > 1 && (
        <div className="cache-reuse__spark" aria-label={t('context.cacheSeries')}>
          <span className="subtle">{t('context.cacheSeries')}</span>
          <Sparkline values={values} height={40} color="var(--series-3)" />
        </div>
      )}
      <p className="footnote-inline">{t('context.cacheHint')}</p>
    </div>
  );
}

function CompactionTimeline({ report }: { report: ContextReport }) {
  const { t } = useI18n();
  const fmt = useFmt();
  if (!report.compactions.length) return <p className="insights__calm">{t('context.timelineEmpty')}</p>;
  return (
    <ol className="ctx-timeline">
      {[...report.compactions].reverse().map((e) => (
        <li key={e.index}>
          <span className="ctx-timeline__dot" aria-hidden />
          <span className="ctx-timeline__when num">{e.time ? fmt.dateTime(e.time) : t('context.call', { n: e.index + 1 })}</span>
          <span className="ctx-timeline__what">{t('context.timelineRow', { n: e.index + 1, checkpoint: e.checkpoint })}</span>
          <span className="ctx-timeline__delta num">
            {fmt.compact(e.before)} → {fmt.compact(e.after)}
            {e.before > e.after && <span className="diff-add"> {t('context.timelineFreed', { tokens: fmt.compact(e.before - e.after) })}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ContextPage({ route }: { route: Route }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const requested = route.params.get('session') ?? '';
  const sessions = useResource<SessionsResponse>('/api/sessions', { pollMs: 30_000 });
  const ctx = useResource<ContextReport>(`/api/context${requested ? `?session=${encodeURIComponent(requested)}` : ''}`, { pollMs: 20_000 });
  const c = ctx.data;
  const tone = c ? severityTone(c.health.severity) : undefined;
  const rw = c?.runway;
  const turnsLeft = rw?.turns;

  const points = useMemo(
    () =>
      (c?.series ?? []).map((p) => ({
        x: p.index,
        y: p.used,
        title: t('context.call', { n: p.index + 1 }),
        rows: [
          { label: t('context.used'), value: `${fmt.num(p.used)} (${fmt.pct(p.used / Math.max(1, p.max))})`, color: 'var(--series-1)' },
          ...(p.cacheHit !== undefined ? [{ label: t('context.cacheHitRow'), value: fmt.pct(p.cacheHit, 0) }] : []),
          ...(p.time ? [{ label: '', value: fmt.dateTime(p.time) }] : []),
        ],
      })),
    [c, fmt, t],
  );

  const hostDown = isHostDown(ctx.error);

  return (
    <div className="page">
      <PageHeader title={t('context.title')} subtitle={t('context.subtitle')} updatedAt={ctx.updatedAt} stale={ctx.stale} refreshing={ctx.refreshing} onRefresh={ctx.reload}>
        <select
          className="select session-select"
          value={c?.session.id ?? requested}
          onChange={(e) => navigate('context', { session: e.target.value })}
          aria-label={t('context.session')}
          disabled={!sessions.data?.sessions.length}
        >
          {!sessions.data && <option value="">{sessions.error ? t('errors.loadFailedTitle') : t('common.loading')}</option>}
          {sessions.data?.sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.running ? '● ' : ''}
              {s.title || s.id.slice(0, 8)}
            </option>
          ))}
        </select>
      </PageHeader>

      {hostDown && !c ? (
        <Card>
          <HostDownState onRetry={ctx.reload} />
        </Card>
      ) : ctx.error && !c ? (
        <Card>
          {ctx.error.code === 'no_session' ? <EmptyState icon={Layers} title={t('context.emptyTitle')} desc={t('context.emptyDesc')} /> : <ErrorState error={ctx.error} onRetry={ctx.reload} />}
        </Card>
      ) : ctx.loading || !c ? (
        <div className="grid-12">
          <div className="card span-12" style={{ padding: 20 }}>
            <SkeletonRows rows={3} />
          </div>
          <div className="card span-7" style={{ padding: 20 }}>
            <SkeletonBlock height={220} />
          </div>
          <div className="card span-5" style={{ padding: 20 }}>
            <SkeletonRows rows={6} />
          </div>
        </div>
      ) : (
        <div className="grid-12">
          <section className="card span-12 ctx-hero">
            <Ring value={c.utilization} tone={tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : 'ok'} size={108} stroke={9}>
              <div className="ctx-hero__ring">
                <AnimatedNumber value={c.utilization * 100} format={(n) => fmt.pct(n / 100)} />
                <span>{t('context.used')}</span>
              </div>
            </Ring>
            <div className="ctx-hero__main">
              <div className="ctx-hero__title">
                <h2 className="truncate">{c.session.title || c.session.id.slice(0, 8)}</h2>
                <Badge tone={tone}>{severityLabel(c.health.severity, t)}</Badge>
                <TierTag tier="official" />
              </div>
              <div className="ctx-hero__sub">
                <span className="num">{fmt.num(c.used)}</span>
                <span className="subtle"> / {t('context.ofMax', { max: fmt.num(c.max) })}</span>
                {c.model && <span className="subtle"> · {c.model}</span>}
              </div>
              <div className="ctx-stats">
                <Stat label={t('context.health')} value={<span className="num">{c.health.score}</span>} sub="/ 100" />
                <Stat label={t('context.generations')} value={<span className="num">{fmt.num(c.generations)}</span>} />
                <Stat label={t('context.compactions')} value={<span className="num">{fmt.num(c.compactions.length)}</span>} />
                <Stat label={t('context.perCall')} value={<span className="num">{fmt.compact(c.avgGrowthPerCall)}</span>} />
                {turnsLeft !== undefined ? (
                  <Stat
                    label={t('context.turnsLeft')}
                    value={<span className="num">{turnsLeft === 0 ? t('context.turnsNow') : t('context.turnsValue', { n: fmt.num(turnsLeft) })}</span>}
                    sub={rw!.low !== undefined && rw!.high !== undefined && rw!.low !== rw!.high ? t('context.turnsRange', { low: fmt.num(rw!.low), high: fmt.num(rw!.high) }) : undefined}
                  />
                ) : (
                  // Too few turns yet: the per-call estimate, and when the turn one will come.
                  <Stat
                    label={t('context.runway')}
                    value={<span className="num">{c.callsUntilFull !== undefined ? t('context.runwayValue', { n: c.callsUntilFull }) : '—'}</span>}
                    sub={rw?.needed ? t('context.turnsFew', { need: fmt.num(rw.needed) }) : undefined}
                  />
                )}
              </div>
              {turnsLeft !== undefined && (
                <p className="ctx-runway-note">
                  <TierTag tier="estimated" />
                  <span>
                    {t('context.turnsBasis', {
                      k: fmt.num(rw!.samples),
                      per: fmt.compact(rw!.perTurn),
                      limit: t(rw!.limitSource === 'compaction' ? 'context.limitCompaction' : 'context.limitMax'),
                      left: fmt.compact(rw!.remaining),
                    })}
                  </span>
                </p>
              )}
            </div>
          </section>

          <Card title={t('context.structure')} icon={Layers} className="span-7" actions={<TierTag tier="official" />}>
            <Structure report={c} />
          </Card>

          <Card title={t('context.advice')} icon={Lightbulb} className="span-5" footer={<span>{t('context.adviceNote')}</span>}>
            <AdviceList advice={c.advice} />
          </Card>

          <Card title={t('context.composition')} icon={MessagesSquare} className="span-7" actions={<span className="subtle card-hint">{t('context.compositionHint')}</span>}>
            <Composition report={c} />
          </Card>

          <Card title={t('context.cacheReuse')} icon={DatabaseZap} className="span-5" actions={<TierTag tier="official" />}>
            <CacheReuse report={c} />
          </Card>

          <Card title={t('context.growth')} icon={TrendingUp} className="span-7" actions={<span className="subtle card-hint">{t('context.growthHint')}</span>}>
            <LineChart points={points} limit={c.max} limitLabel={t('context.limit')} height={220} format={fmt.compact} ariaLabel={t('context.growth')} />
          </Card>

          <Card title={t('context.heaviest')} icon={MessageSquareText} className="span-5">
            <div className="heavy-list">
              {c.heaviestMessages.map((m) => (
                <div className="heavy-row" key={m.name} title={m.target}>
                  <span className="heavy-row__label truncate">
                    <span className="legend__swatch" style={{ background: PARTS.find((p) => p.part === m.part)?.color }} />
                    {m.stepIndex !== undefined && <span className="subtle num">#{m.stepIndex}</span>} {partLabel(m.part, t)}
                    {m.tool && <span className="mono subtle"> · {m.tool}</span>}
                    {m.target && <span className="mono subtle"> {m.target}</span>}
                  </span>
                  <span className="tree__bar">
                    <i style={{ width: `${(m.tokens / Math.max(1, c.heaviestMessages[0]?.tokens ?? 1)) * 100}%`, background: groupColor('CHAT_MESSAGES') }} />
                  </span>
                  <span className="num">{fmt.num(m.tokens)}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card title={t('context.timeline')} icon={Minimize2} className="span-12" actions={<TierTag tier="official" />}>
            <CompactionTimeline report={c} />
          </Card>
        </div>
      )}
    </div>
  );
}
