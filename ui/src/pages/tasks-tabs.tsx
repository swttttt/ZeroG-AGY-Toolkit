import { AlertTriangle, Ban, Bot, CheckCircle2, GitBranch, History, Terminal, Workflow, Wrench, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AgentDetail, AgentState, StepState, ToolKind } from '../../../src/shared/api';
import { EmptyState } from '../components/states';
import { Badge, Button } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt } from '../lib/hooks';
import { KIND_ICON, KIND_KEY, KINDS, STATE_KEY, STEP_KEY, StepIcon } from './tasks-parts';

/** Tool calls drawn at first and per "show more". */
const PAGE = 80;

export function ToolsTab({ detail }: { detail: AgentDetail }) {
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

export function RunsTab({ detail, now }: { detail: AgentDetail; now: number }) {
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

export function ErrorsTab({ detail }: { detail: AgentDetail }) {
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

export function GraphTab({ detail, onSelect }: { detail: AgentDetail; onSelect: (id: string) => void }) {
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
