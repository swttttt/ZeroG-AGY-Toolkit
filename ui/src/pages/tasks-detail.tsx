import { ArrowUpRight, CheckCircle2, Circle, FolderOpen, Layers, ListChecks, Loader2, MessagesSquare, Square, Timer, Wrench } from 'lucide-react';
import { useState } from 'react';
import type { AgentDetail } from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { ErrorState, SkeletonBlock, SkeletonRows } from '../components/states';
import { Badge, Button, Card, Meter, Segmented, Stat, TierTag } from '../components/ui';
import { useI18n } from '../i18n';
import { ApiError, postJson } from '../lib/api';
import { useFmt, useNow } from '../lib/hooks';
import { useResource } from '../lib/resource';
import { href } from '../lib/router';
import { useToast } from '../lib/toast';
import { KIND_ICON, STATE_KEY, StateDot, workspaceName } from './tasks-parts';
import { ErrorsTab, GraphTab, RunsTab, ToolsTab } from './tasks-tabs';

type Tab = 'tools' | 'runs' | 'errors' | 'graph';

export function Detail({ id, onSelect, onStopped }: { id: string; onSelect: (id: string) => void; onStopped: () => void }) {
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
