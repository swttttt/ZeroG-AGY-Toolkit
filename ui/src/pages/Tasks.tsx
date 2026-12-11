import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Ban,
  Bot,
  CheckCircle2,
  Circle,
  CircleDot,
  Clock,
  FileText,
  FolderOpen,
  GitBranch,
  Globe,
  Hand,
  History,
  Layers,
  ListChecks,
  Loader2,
  MessagesSquare,
  PenLine,
  Plug,
  ScrollText,
  Search,
  Server,
  Square,
  Terminal,
  Timer,
  Workflow,
  Wrench,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { memo, useCallback, useMemo, useState } from 'react';
import type {
  AgentActionsResponse,
  AgentDetail,
  AgentsResponse,
  AgentState,
  AgentSummary,
  BackgroundTaskInfo,
  StepState,
  ToolKind,
} from '../../../src/shared/api';
import { ChartTip, type TipState } from '../charts/ChartTip';
import { ConfirmDialog } from '../components/dialog';
import { EmptyState, ErrorState, HostDownState, SkeletonBlock, SkeletonRows } from '../components/states';
import { AnimatedNumber, Badge, Button, Card, Dot, Meter, Segmented, Stat, TierTag } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { ApiError, postJson } from '../lib/api';
import { useFmt, useNow, useWidth } from '../lib/hooks';
import { isHostDown, useResource } from '../lib/resource';
import { href, navigate, useRoute } from '../lib/router';
import { useToast } from '../lib/toast';
import { PageHeader } from '../shell/PageHeader';

type Hours = '6' | '24' | '168';
type Tab = 'tools' | 'runs' | 'errors' | 'graph';

const KIND_ICON: Record<ToolKind, LucideIcon> = {
  command: Terminal,
  read: FileText,
  edit: PenLine,
  search: Search,
  browser: Globe,
  mcp: Plug,
  plan: ListChecks,
  other: Wrench,
};
const KINDS = Object.keys(KIND_ICON) as ToolKind[];
const KIND_KEY: Record<ToolKind, MessageKey> = {
  command: 'tasks.kindCommand',
  read: 'tasks.kindRead',
  edit: 'tasks.kindEdit',
  search: 'tasks.kindSearch',
  browser: 'tasks.kindBrowser',
  mcp: 'tasks.kindMcp',
  plan: 'tasks.kindPlan',
  other: 'tasks.kindOther',
};
const STEP_KEY: Record<StepState, MessageKey> = {
  done: 'tasks.stepDone',
  running: 'tasks.stepRunning',
  waiting: 'tasks.stepWaiting',
  pending: 'tasks.stepPending',
  cancelled: 'tasks.stepCancelled',
  error: 'tasks.stepError',
};
const STATE_KEY: Record<AgentState, MessageKey> = { running: 'tasks.stateRunning', waiting: 'tasks.stateWaiting', idle: 'tasks.stateIdle' };
const PAGE = 80;
/** Conversations drawn at first and per "show more", in the timeline and in the list (a week can hold hundreds). */
const TASK_PAGE = 100;

function workspaceName(path?: string): string | undefined {
  return path?.split(/[\\/]/).filter(Boolean).pop();
}

function StateDot({ state }: { state: AgentState }) {
  return <Dot tone={state === 'running' ? 'ok' : state === 'waiting' ? 'warn' : undefined} live={state !== 'idle'} />;
}

function StepIcon({ state }: { state: StepState }) {
  const Icon = state === 'done' ? CheckCircle2 : state === 'running' ? Loader2 : state === 'waiting' ? Hand : state === 'pending' ? CircleDot : state === 'cancelled' ? Ban : XCircle;
  return <Icon className={`step-icon step-icon--${state}`} aria-hidden />;
}

// ── Timeline ───────────────────────────────────────────────────────────

/** Hour or day labels. In a narrow pane only every k-th tick is labelled, and none runs into "now". */
function TimelineAxis({ ticks, from, span, days }: { ticks: number[]; from: number; span: number; days: boolean }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const [ref, width] = useWidth<HTMLDivElement>();
  const shown = useMemo(() => {
    if (!width) return [];
    const minGap = days ? 64 : 48;
    const px = (x: number) => ((x - from) / span) * width;
    const every = ticks.length > 1 ? Math.max(1, Math.ceil(minGap / (px(ticks[1]!) - px(ticks[0]!)))) : 1;
    return ticks.filter((x, i) => i % every === 0 && width - px(x) >= minGap && px(x) >= minGap / 2);
  }, [ticks, width, from, span, days]);
  return (
    <div className="timeline__axis" aria-hidden ref={ref}>
      {shown.map((x) => (
        <span key={x} className="timeline__tick" style={{ left: `${((x - from) / span) * 100}%` }}>
          {days ? fmt.shortDay(x) : fmt.clock(x)}
        </span>
      ))}
      <span className="timeline__tick timeline__tick--now" style={{ left: '100%' }}>
        {t('tasks.now')}
      </span>
    </div>
  );
}

interface TimelineProps {
  data: AgentsResponse;
  /** How many lanes are drawn (the rest wait for "show more"). */
  limit: number;
  selected?: string;
  onSelect: (id: string) => void;
  onMore: () => void;
}

/** Memoised: the page's clock and a poll that brought back the same reply leave it alone. */
const Timeline = memo(function Timeline({ data, limit, selected, onSelect, onMore }: TimelineProps) {
  const { t } = useI18n();
  const fmt = useFmt();
  const [tip, setTip] = useState<TipState | null>(null);
  const from = Date.parse(data.window.from);
  const to = Date.parse(data.window.to);
  const span = Math.max(1, to - from);
  const active = useMemo(() => data.agents.filter((a) => a.spans.length > 0), [data.agents]);
  const lanes = active.length > limit ? active.slice(0, limit) : active;

  const ticks = useMemo(() => {
    const out: number[] = [];
    const hours = data.window.hours;
    if (hours > 48) {
      const d = new Date(from);
      d.setHours(24, 0, 0, 0);
      for (; d.getTime() < to; d.setDate(d.getDate() + 1)) out.push(d.getTime());
    } else {
      const step = (hours <= 6 ? 1 : 3) * 3_600_000;
      const d = new Date(from);
      d.setMinutes(0, 0, 0);
      let x = d.getTime() + 3_600_000;
      while (new Date(x).getHours() % (step / 3_600_000) !== 0) x += 3_600_000;
      for (; x < to; x += step) out.push(x);
    }
    return out;
  }, [from, to, data.window.hours]);

  const pct = (ms: number) => `${((ms - from) / span) * 100}%`;
  if (!lanes.length) return <EmptyState icon={Activity} title={t('tasks.noActivity')} desc={t('tasks.noActivityDesc')} />;

  return (
    <div className="timeline" onMouseLeave={() => setTip(null)}>
      <TimelineAxis ticks={ticks} from={from} span={span} days={data.window.hours > 48} />
      {/* A list of buttons: role="listitem" on the button itself would hide that it can be pressed. */}
      <ul className="timeline__lanes">
        {lanes.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              className={`timeline__lane ${a.id === selected ? 'is-selected' : ''}`}
              onClick={() => onSelect(a.id)}
              aria-label={a.title || a.id}
              aria-current={a.id === selected ? 'true' : undefined}
            >
              <span className="timeline__label">
                <StateDot state={a.state} />
                <span className="truncate">{a.title || a.id.slice(0, 8)}</span>
              </span>
              <span className="timeline__track">
                {ticks.map((x) => (
                  <span key={x} className="timeline__grid" style={{ left: pct(x) }} />
                ))}
                {a.spans.map(([s, e], i) => {
                  const start = Date.parse(s);
                  const end = Date.parse(e);
                  const live = a.state !== 'idle' && i === a.spans.length - 1;
                  return (
                    <span
                      key={s}
                      className={`timeline__bar ${live ? 'is-live' : ''}`}
                      style={{ left: pct(start), width: `max(3px, ${((end - start) / span) * 100}%)` }}
                      onMouseMove={(ev) =>
                        setTip({
                          x: ev.clientX,
                          y: ev.clientY,
                          title: a.title || a.id.slice(0, 8),
                          rows: [
                            { label: t('tasks.spanTime'), value: `${fmt.clock(start)} – ${live ? t('tasks.now') : fmt.clock(end)}` },
                            { label: t('tasks.spanLength'), value: fmt.duration(end - start) },
                          ],
                        })
                      }
                    />
                  );
                })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {active.length > limit && (
        <div className="pad center">
          <Button size="sm" variant="ghost" onClick={onMore}>
            {t('common.showMore', { n: active.length - limit })}
          </Button>
        </div>
      )}
      <ChartTip tip={tip} />
    </div>
  );
});

// ── Task list ──────────────────────────────────────────────────────────

/** One conversation in the list. Memoised: picking another row or a poll that changed nothing leaves the others alone. */
const TaskRow = memo(function TaskRow({ a, selected, onSelect, now }: { a: AgentSummary; selected: boolean; onSelect: (id: string) => void; now: number }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const KindIcon = a.current?.kind ? KIND_ICON[a.current.kind] : Wrench;
  return (
    <li>
      <button type="button" className={`task-row ${selected ? 'is-selected' : ''}`} onClick={() => onSelect(a.id)} aria-pressed={selected}>
        <span className="task-row__head">
          <StateDot state={a.state} />
          <span className="task-row__title truncate">{a.title || a.id.slice(0, 8)}</span>
          <span className="task-row__time">{fmt.relative(a.lastActivityAt, now)}</span>
        </span>
        {a.current && (
          <span className="task-row__current">
            <KindIcon />
            <span className="mono">{a.current.tool}</span>
            {a.current.target && <span className="truncate subtle">{a.current.target}</span>}
          </span>
        )}
        <span className="task-row__meta">
          {workspaceName(a.workspace) && (
            <span className="chip" title={a.workspace}>
              <FolderOpen size={11} />
              {workspaceName(a.workspace)}
            </span>
          )}
          <span>{t('tasks.toolCallsN', { n: a.toolCalls })}</span>
          {a.errors > 0 && <span className="task-row__bad">{t('tasks.errorsN', { n: a.errors })}</span>}
          {a.plan && (
            <span className="task-row__plan">
              <Meter value={a.plan.total ? a.plan.done / a.plan.total : 0} />
              {a.plan.done}/{a.plan.total}
            </span>
          )}
        </span>
      </button>
    </li>
  );
});

// ── Detail ─────────────────────────────────────────────────────────────

function ToolsTab({ detail }: { detail: AgentDetail }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const [kind, setKind] = useState<ToolKind | 'all'>('all');
  const [limit, setLimit] = useState(PAGE);
  const counts = useMemo(() => {
    const m = new Map<ToolKind, number>();
    for (const r of detail.tools) m.set(r.kind, (m.get(r.kind) ?? 0) + 1);
    return m;
  }, [detail.tools]);
  const rows = useMemo(() => detail.tools.filter((r) => kind === 'all' || r.kind === kind).reverse(), [detail.tools, kind]);
  if (!detail.tools.length) return <EmptyState icon={Wrench} title={t('tasks.noTools')} />;
  return (
    <>
      <div className="chips task-kinds" role="group" aria-label={t('tasks.filterKind')}>
        <button type="button" className={`chip chip--btn ${kind === 'all' ? 'is-on' : ''}`} aria-pressed={kind === 'all'} onClick={() => setKind('all')}>
          {t('tasks.allKinds')} <span className="subtle">{detail.tools.length}</span>
        </button>
        {KINDS.filter((k) => counts.get(k)).map((k) => {
          const Icon = KIND_ICON[k];
          return (
            <button key={k} type="button" className={`chip chip--btn ${kind === k ? 'is-on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
              <Icon size={11} />
              {t(KIND_KEY[k])} <span className="subtle">{counts.get(k)}</span>
            </button>
          );
        })}
      </div>
      <div className="tool-table" role="table" aria-label={t('tasks.tabTools')}>
        <div className="tool-table__row tool-table__row--head" role="row">
          <span role="columnheader">{t('tasks.colTime')}</span>
          <span role="columnheader">{t('tasks.colTool')}</span>
          <span role="columnheader">{t('tasks.colTarget')}</span>
          <span role="columnheader" className="num">
            {t('tasks.colDuration')}
          </span>
          <span role="columnheader">{t('tasks.colState')}</span>
        </div>
        {rows.slice(0, limit).map((r) => {
          const Icon = KIND_ICON[r.kind];
          return (
            <div className="tool-table__row" role="row" key={r.index}>
              <span className="mono subtle" role="cell">
                {fmt.clock(r.startedAt)}
              </span>
              <span className="tool-table__tool" role="cell">
                <Icon />
                <span className="mono truncate">{r.tool}</span>
              </span>
              <span className="mono truncate subtle" role="cell" title={r.target}>
                {r.target ?? '—'}
              </span>
              <span className="num mono" role="cell">
                {fmt.ms(r.durationMs)}
              </span>
              <span className="tool-table__state" role="cell">
                <StepIcon state={r.state} />
                <span>{r.exitCode ? t('tasks.exitCode', { code: r.exitCode }) : t(STEP_KEY[r.state])}</span>
                {r.backgroundTaskId && <Badge tone="info">{t('tasks.backgroundBadge')}</Badge>}
              </span>
            </div>
          );
        })}
      </div>
      {rows.length > limit && (
        <div className="pad center">
          <Button size="sm" variant="ghost" onClick={() => setLimit((n) => n + PAGE)}>
            {t('common.showMore', { n: rows.length - limit })}
          </Button>
        </div>
      )}
    </>
  );
}

function RunsTab({ detail, now }: { detail: AgentDetail; now: number }) {
  const { t } = useI18n();
  const fmt = useFmt();
  if (!detail.runs.length) return <EmptyState icon={History} title={t('tasks.noRuns')} />;
  return (
    <ol className="run-list">
      {[...detail.runs].reverse().map((r) => (
        <li className="run" key={r.executionId}>
          <StepIcon state={r.state === 'done' ? 'done' : r.state === 'running' ? 'running' : r.state === 'cancelled' ? 'cancelled' : 'error'} />
          <div className="run__main">
            <div className="run__prompt">{r.prompt ?? <span className="subtle">{t('tasks.noPrompt')}</span>}</div>
            <div className="run__meta">
              <span>{fmt.relative(r.startedAt, now)}</span>
              <span>{fmt.duration(r.durationMs)}</span>
              <span>{t('tasks.toolCallsN', { n: r.toolCalls })}</span>
              <span>{t('tasks.modelCallsN', { n: r.modelCalls })}</span>
              {r.errors > 0 && <span className="task-row__bad">{t('tasks.errorsN', { n: r.errors })}</span>}
            </div>
          </div>
          <Badge tone={r.state === 'running' ? 'info' : r.state === 'cancelled' ? 'warn' : r.state === 'error' ? 'bad' : 'ok'}>{t(`tasks.run_${r.state}`)}</Badge>
        </li>
      ))}
    </ol>
  );
}

function ErrorsTab({ detail }: { detail: AgentDetail }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const causes = useMemo(() => {
    const byKind = { exit: 0, error: 0, cancelled: 0 };
    const byTool = new Map<string, number>();
    for (const e of detail.errors) {
      byKind[e.kind]++;
      if (e.tool) byTool.set(e.tool, (byTool.get(e.tool) ?? 0) + 1);
    }
    return { byKind, tools: [...byTool.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4) };
  }, [detail.errors]);
  if (!detail.errors.length) return <EmptyState icon={CheckCircle2} title={t('tasks.noErrors')} />;
  return (
    <>
    <div className="err-summary" aria-label={t('tasks.failureSummary')}>
      <span className="err-summary__label">{t('tasks.failureSummary')}</span>
      {causes.byKind.exit > 0 && <Badge tone="bad">{t('tasks.causeExit', { n: causes.byKind.exit })}</Badge>}
      {causes.byKind.error > 0 && <Badge tone="bad">{t('tasks.causeError', { n: causes.byKind.error })}</Badge>}
      {causes.byKind.cancelled > 0 && <Badge tone="warn">{t('tasks.causeCancelled', { n: causes.byKind.cancelled })}</Badge>}
      {causes.tools.map(([tool, n]) => (
        <span key={tool} className="chip">
          <span className="mono">{tool}</span> <span className="subtle">{n}</span>
        </span>
      ))}
    </div>
    <ul className="err-list">
      {[...detail.errors].reverse().map((e) => (
        <li className="err" key={e.index}>
          {e.kind === 'cancelled' ? <Ban className="step-icon step-icon--cancelled" /> : <AlertTriangle className="step-icon step-icon--error" />}
          <div className="err__main">
            <div className="err__head">
              <span className="mono">{e.tool}</span>
              <span className="subtle">{fmt.dateTime(e.at)}</span>
            </div>
            <div className="err__msg">{e.kind === 'exit' ? t('tasks.exitCode', { code: e.exitCode ?? '?' }) : t(e.kind === 'cancelled' ? 'tasks.stepCancelled' : 'tasks.stepError')}</div>
            {e.message && <div className="err__msg subtle">{e.message}</div>}
          </div>
          <span className="subtle mono">#{e.index}</span>
        </li>
      ))}
    </ul>
    </>
  );
}

function GraphTab({ detail, onSelect }: { detail: AgentDetail; onSelect: (id: string) => void }) {
  const { t } = useI18n();
  const s = detail.summary;
  const hasRelations = s.rootId || detail.children.length || detail.background.length;
  if (!hasRelations) return <EmptyState icon={Workflow} title={t('tasks.noRelations')} desc={t('tasks.noRelationsDesc')} />;
  const node = (icon: LucideIcon, label: string, title: string, state?: StepState | AgentState, onClick?: () => void) => {
    const Icon = icon;
    const body = (
      <>
        <Icon />
        <span className="graph-node__kind">{label}</span>
        <span className="truncate">{title}</span>
        {state && <span className="graph-node__state">{t(state in STATE_KEY ? STATE_KEY[state as AgentState] : STEP_KEY[state as StepState])}</span>}
      </>
    );
    return onClick ? (
      <button type="button" className="graph-node graph-node--link" onClick={onClick}>
        {body}
      </button>
    ) : (
      <div className="graph-node">{body}</div>
    );
  };
  return (
    <div className="graph" role="tree" aria-label={t('tasks.tabGraph')}>
      {s.rootId && <div className="graph__level">{node(GitBranch, t('tasks.graphRoot'), s.rootId.slice(0, 8), undefined, () => onSelect(s.rootId!))}</div>}
      <div className="graph__level graph__level--self">{node(Bot, t('tasks.graphSelf'), s.title || s.id.slice(0, 8), s.state)}</div>
      <ul className="graph__children">
        {detail.children.map((c) => (
          <li key={c.id}>{node(Bot, t('tasks.graphChild'), c.title || c.id.slice(0, 8), c.state, () => onSelect(c.id))}</li>
        ))}
        {detail.background.map((b) => (
          <li key={b.id}>{node(Terminal, t('tasks.graphTask'), b.title || b.command || b.id, b.state)}</li>
        ))}
      </ul>
    </div>
  );
}

function Detail({ id, onSelect, onStopped }: { id: string; onSelect: (id: string) => void; onStopped: () => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const now = useNow(10_000);
  const [tab, setTab] = useState<Tab>('tools');
  const [confirm, setConfirm] = useState(false);
  const [tree, setTree] = useState(false);
  const [busy, setBusy] = useState(false);
  // Every 4 s while the conversation runs or waits, every 30 s once it is idle.
  const detail = useResource<AgentDetail>(`/api/agents/session?id=${id}`, { pollMs: (d) => (d && d.summary.state !== 'idle' ? 4000 : 30_000), maxAgeMs: 3000 });

  if (detail.loading)
    return (
      <Card className="task-detail">
        <SkeletonRows rows={3} />
        <div className="mt">
          <SkeletonBlock height={220} />
        </div>
      </Card>
    );
  if (detail.error && !detail.data)
    return (
      <Card className="task-detail">
        <ErrorState error={detail.error} onRetry={detail.reload} />
      </Card>
    );
  const d = detail.data!;
  const s = d.summary;

  const stop = async () => {
    setBusy(true);
    try {
      await postJson('/api/agents/stop', { sessionId: s.id, tree, confirm: true });
      toast(t('tasks.stopSent'));
      setConfirm(false);
      void detail.reload();
      onStopped();
    } catch (error) {
      toast(t('tasks.stopFailed', { error: error instanceof ApiError ? error.message : String(error) }), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const CurIcon = s.current?.kind ? KIND_ICON[s.current.kind] : Wrench;
  return (
    <Card className="task-detail">
      <div className="task-detail__head">
        <div className="task-detail__title">
          <h2 className="truncate" title={s.title}>
            {s.title || s.id.slice(0, 8)}
          </h2>
          <div className="task-detail__badges">
            <Badge tone={s.state === 'running' ? 'ok' : s.state === 'waiting' ? 'warn' : undefined}>
              <StateDot state={s.state} />
              {t(STATE_KEY[s.state])}
            </Badge>
            <span className="mono subtle">{s.status}</span>
            {workspaceName(s.workspace) && (
              <span className="chip" title={s.workspace}>
                <FolderOpen size={11} />
                {workspaceName(s.workspace)}
              </span>
            )}
            <TierTag tier="official" />
          </div>
        </div>
        <div className="task-detail__actions">
          <a className="btn btn--ghost btn--sm" href={href('context', { session: s.id })}>
            <Layers />
            {t('nav.context')}
          </a>
          <a className="btn btn--ghost btn--sm" href={href('sessions', { id: s.id })}>
            <MessagesSquare />
            {t('nav.sessions')}
            <ArrowUpRight />
          </a>
          {s.state !== 'idle' && (
            <Button size="sm" variant="danger" icon={Square} onClick={() => setConfirm(true)}>
              {t('tasks.stop')}
            </Button>
          )}
        </div>
      </div>

      <div className="task-stats">
        <Stat label={t('tasks.activeTime')} icon={Timer} value={fmt.duration(s.activeMs)} sub={t('tasks.since', { time: fmt.dateTime(s.startedAt) })} />
        <Stat label={t('tasks.steps')} value={fmt.num(s.steps)} sub={t('tasks.modelCallsN', { n: s.modelCalls })} />
        <Stat label={t('tasks.toolCalls')} value={fmt.num(s.toolCalls)} sub={t('tasks.errorsAndCancelled', { errors: s.errors, cancelled: s.cancelled })} />
        <Stat label={t('tasks.tokens')} tier="official" value={s.tokens ? fmt.compact(s.tokens.input + s.tokens.output) : '—'} sub={s.tokens ? t('tasks.tokensDetail', { input: fmt.compact(s.tokens.input), output: fmt.compact(s.tokens.output), cache: fmt.compact(s.tokens.cacheRead) }) : t('tasks.tokensNone')} />
      </div>

      {s.current && (
        <div className={`task-current ${s.current.state === 'running' ? 'is-live' : s.current.state === 'waiting' ? 'is-waiting' : ''}`}>
          <div className="task-current__label">{s.current.state === 'waiting' ? t('tasks.waitingApproval') : s.current.state === 'running' || s.current.state === 'pending' ? t('tasks.currentStep') : t('tasks.lastStep')}</div>
          <div className="task-current__body">
            <CurIcon />
            <span className="mono">{s.current.tool}</span>
            <span className="truncate subtle mono" title={s.current.target}>
              {s.current.target}
            </span>
            <span className="task-current__since">{fmt.relative(s.current.since, now)}</span>
          </div>
        </div>
      )}

      {s.plan && (
        <div className="task-plan">
          <div className="task-plan__head">
            <ListChecks />
            <span>{t('tasks.plan')}</span>
            <span className="subtle">{t('tasks.planProgress', { done: s.plan.done, total: s.plan.total })}</span>
          </div>
          <Meter value={s.plan.total ? s.plan.done / s.plan.total : 0} tone={s.plan.done === s.plan.total ? 'ok' : undefined} />
          <ol className="task-plan__items">
            {s.plan.items.map((p, i) => (
              <li key={i} className={`task-plan__item is-${p.status}`}>
                {p.status === 'done' ? <CheckCircle2 /> : p.status === 'active' ? <Loader2 /> : <Circle />}
                <span>{p.title}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="task-tabs">
        <Segmented<Tab>
          label={t('tasks.detailTabs')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'tools', label: `${t('tasks.tabTools')} ${d.tools.length}` },
            { value: 'runs', label: `${t('tasks.tabRuns')} ${d.runs.length}` },
            { value: 'errors', label: `${t('tasks.tabErrors')} ${d.errors.length}` },
            { value: 'graph', label: t('tasks.tabGraph') },
          ]}
        />
      </div>
      <div className="task-tab">
        {tab === 'tools' && <ToolsTab detail={d} />}
        {tab === 'runs' && <RunsTab detail={d} now={now} />}
        {tab === 'errors' && <ErrorsTab detail={d} />}
        {tab === 'graph' && <GraphTab detail={d} onSelect={onSelect} />}
      </div>

      <ConfirmDialog
        open={confirm}
        danger
        busy={busy}
        title={t('tasks.stopTitle')}
        confirmLabel={t('tasks.stopConfirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => void stop()}
        onClose={() => setConfirm(false)}
      >
        <p className="dialog__lead">{s.title || s.id}</p>
        <p>{t('tasks.stopDesc')}</p>
        <label className="check">
          <input type="checkbox" checked={tree} onChange={(e) => setTree(e.target.checked)} disabled={busy} />
          <span>{t('tasks.stopTree')}</span>
        </label>
      </ConfirmDialog>
    </Card>
  );
}

// ── Side panels ────────────────────────────────────────────────────────

function McpCard({ data }: { data: AgentsResponse }) {
  const { t } = useI18n();
  const servers = data.mcp?.servers ?? [];
  return (
    <Card title={t('tasks.mcp')} icon={Server} className="span-4" bodyClass="card__body--flush" actions={<TierTag tier="official" />}>
      {!data.mcp ? (
        <EmptyState icon={Server} title={t('tasks.mcpUnavailable')} />
      ) : !servers.length ? (
        <EmptyState icon={Plug} title={data.mcp.loading ? t('tasks.mcpLoading') : t('tasks.mcpEmpty')} desc={t('tasks.mcpEmptyDesc')} />
      ) : (
        <ul className="side-list">
          {servers.map((m) => (
            <li key={m.name} className="side-row">
              <Dot tone={m.status === 'ready' ? 'ok' : m.status === 'error' ? 'bad' : 'warn'} />
              <div className="side-row__main">
                <span className="truncate">{m.name}</span>
                <span className="subtle">
                  {t('tasks.mcpTools', { n: m.tools })}
                  {m.version ? ` · ${m.version}` : ''}
                  {m.toolErrors ? ` · ${t('tasks.errorsN', { n: m.toolErrors })}` : ''}
                </span>
                {m.error && <span className="side-row__err">{m.error}</span>}
              </div>
              <Badge tone={m.status === 'ready' ? 'ok' : m.status === 'error' ? 'bad' : 'warn'}>{t(`tasks.mcp_${m.status}`)}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function BackgroundCard({ tasks, onSelect }: { tasks: BackgroundTaskInfo[]; onSelect: (id: string) => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(15_000);
  return (
    <Card title={t('tasks.background')} icon={Terminal} className="span-4" bodyClass="card__body--flush" actions={<TierTag tier="official" />}>
      {!tasks.length ? (
        <EmptyState icon={Terminal} title={t('tasks.noBackground')} desc={t('tasks.noBackgroundDesc')} />
      ) : (
        <ul className="side-list">
          {tasks.map((b) => (
            <li key={b.id} className="side-row">
              <StepIcon state={b.state} />
              <div className="side-row__main">
                <span className="truncate mono" title={b.command}>
                  {b.title || b.command || b.id}
                </span>
                <span className="subtle">{fmt.relative(b.startedAt, now)}</span>
              </div>
              {b.sessionId && (
                <Button size="sm" variant="ghost" onClick={() => onSelect(b.sessionId)}>
                  {t('tasks.open')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ActionsCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const actions = useResource<AgentActionsResponse>('/api/agents/actions', { maxAgeMs: 2000 });
  const list = actions.data?.actions ?? [];
  return (
    <Card title={t('tasks.actions')} icon={ScrollText} className="span-4" bodyClass="card__body--flush">
      {actions.loading ? (
        <div className="pad">
          <SkeletonRows rows={2} />
        </div>
      ) : actions.error && !actions.data ? (
        <ErrorState error={actions.error} onRetry={actions.reload} compact />
      ) : !list.length ? (
        <EmptyState icon={ScrollText} title={t('tasks.noActions')} desc={t('tasks.noActionsDesc')} />
      ) : (
        <ul className="side-list">
          {list.slice(0, 8).map((a) => (
            <li key={a.id} className="side-row">
              {a.ok ? <CheckCircle2 className="step-icon step-icon--done" /> : <XCircle className="step-icon step-icon--error" />}
              <div className="side-row__main">
                <span className="truncate">{a.title || a.sessionId.slice(0, 8)}</span>
                <span className="subtle">
                  {t(a.action === 'stop-tree' ? 'tasks.actionStopTree' : 'tasks.actionStop')} · {fmt.dateTime(a.at)}
                </span>
                {!a.ok && a.detail && <span className="side-row__err">{a.detail}</span>}
              </div>
              <Badge tone={a.ok ? 'ok' : 'bad'}>{t(a.ok ? 'tasks.actionOk' : 'tasks.actionFailed')}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ── Page ───────────────────────────────────────────────────────────────

export function TasksPage() {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(15_000);
  const route = useRoute();
  const [hours, setHours] = useState<Hours>('24');
  // Every 5 s while something runs, every 20 s otherwise.
  const data = useResource<AgentsResponse>(`/api/agents?hours=${hours}`, { pollMs: (d) => ((d?.totals.running ?? 0) > 0 ? 5000 : 20_000), maxAgeMs: 4000 });
  const actions = useResource<AgentActionsResponse>('/api/agents/actions');

  const agents = data.data?.agents ?? [];
  const requested = route.params.get('id') ?? undefined;
  const selected = requested ?? agents[0]?.id;
  const select = useCallback((id: string) => navigate('tasks', { id }, true), []);
  // How many conversations are drawn: back to one batch when another window is picked.
  const [more, setMore] = useState({ key: hours, limit: TASK_PAGE });
  const limit = more.key === hours ? more.limit : TASK_PAGE;
  const showMore = useCallback(() => setMore({ key: hours, limit: limit + TASK_PAGE }), [hours, limit]);
  const shownAgents = agents.length > limit ? agents.slice(0, limit) : agents;
  const hostDown = isHostDown(data.error) && !data.data;
  const d = data.data;

  return (
    <div className="page">
      <PageHeader title={t('tasks.title')} subtitle={t('tasks.subtitle')} updatedAt={data.updatedAt} stale={data.stale} refreshing={data.refreshing} onRefresh={data.reload}>
        <Segmented<Hours>
          label={t('tasks.window')}
          value={hours}
          onChange={setHours}
          options={[
            { value: '6', label: t('tasks.hours6') },
            { value: '24', label: t('tasks.hours24') },
            { value: '168', label: t('tasks.days7') },
          ]}
        />
      </PageHeader>

      {hostDown ? (
        <Card>
          <HostDownState onRetry={data.reload} />
        </Card>
      ) : data.error && !d ? (
        <Card>
          <ErrorState error={data.error} onRetry={data.reload} />
        </Card>
      ) : (
        <>
          <div className="kpi-grid kpi-grid--5">
            {!d
              ? Array.from({ length: 5 }, (_, i) => (
                  <div className="card kpi" key={i}>
                    <SkeletonRows rows={2} />
                  </div>
                ))
              : [
                  <Stat key="r" label={t('tasks.running')} icon={Activity} tier="official" value={<AnimatedNumber value={d.totals.running} format={fmt.num} />} sub={d.totals.running ? t('tasks.runningLive') : t('tasks.runningNone')} />,
                  <Stat key="a" label={t('tasks.active')} icon={Bot} value={<AnimatedNumber value={d.totals.active} format={fmt.num} />} sub={t('tasks.inWindow', { window: t(hours === '6' ? 'tasks.hours6' : hours === '24' ? 'tasks.hours24' : 'tasks.days7') })} />,
                  <Stat key="t" label={t('tasks.toolCalls')} icon={Wrench} value={<AnimatedNumber value={d.totals.toolCalls} format={fmt.num} />} />,
                  <Stat key="e" label={t('tasks.errors')} icon={AlertTriangle} value={<AnimatedNumber value={d.totals.errors} format={fmt.num} />} sub={t('tasks.errorsHint')} />,
                  <Stat key="m" label={t('tasks.activeTime')} icon={Clock} value={fmt.duration(d.totals.activeMs)} sub={t('tasks.activeTimeHint')} />,
                ].map((stat, i) => (
                  <div className="card kpi" key={i}>
                    {stat}
                  </div>
                ))}
          </div>

          {d && d.failed > 0 && (
            <div className="callout callout--warn mt">
              <AlertTriangle />
              <p>{t('tasks.failedSome', { n: d.failed })}</p>
            </div>
          )}

          <Card title={t('tasks.timeline')} icon={Activity} className="mt" footer={<span>{t('tasks.timelineHint')}</span>}>
            {!d ? <SkeletonBlock height={140} /> : <Timeline data={d} limit={limit} selected={selected} onSelect={select} onMore={showMore} />}
          </Card>

          <div className={`split split--tasks mt ${selected ? 'has-detail' : ''}`}>
            <Card title={t('tasks.list')} icon={ListChecks} className="split__list" bodyClass="card__body--flush" actions={d ? <span className="subtle">{fmt.num(agents.length)}</span> : null}>
              {!d ? (
                <div className="pad">
                  <SkeletonRows rows={5} />
                </div>
              ) : !agents.length ? (
                <EmptyState icon={Bot} title={t('tasks.noTasks')} desc={t('tasks.noTasksDesc')} />
              ) : (
                <>
                  <ul className="task-list">
                    {shownAgents.map((a) => (
                      <TaskRow key={a.id} a={a} selected={a.id === selected} onSelect={select} now={now} />
                    ))}
                  </ul>
                  {agents.length > limit && (
                    <div className="pad center">
                      <Button size="sm" variant="ghost" onClick={showMore}>
                        {t('common.showMore', { n: agents.length - limit })}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </Card>
            {selected ? (
              <Detail key={selected} id={selected} onSelect={select} onStopped={() => (void data.reload(), void actions.reload())} />
            ) : (
              <Card className="task-detail">
                <EmptyState icon={Bot} title={t('tasks.selectTask')} />
              </Card>
            )}
          </div>

          {d && (
            <div className="grid-12 mt">
              <McpCard data={d} />
              <BackgroundCard tasks={d.background} onSelect={select} />
              <ActionsCard />
            </div>
          )}
        </>
      )}
    </div>
  );
}
