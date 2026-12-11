import { Activity, AlertTriangle, Bot, Clock, ListChecks, Wrench } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { AgentActionsResponse, AgentsResponse } from '../../../src/shared/api';
import { EmptyState, ErrorState, HostDownState, SkeletonBlock, SkeletonRows } from '../components/states';
import { AnimatedNumber, Button, Card, Segmented, Stat } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';
import { isHostDown, useResource } from '../lib/resource';
import { navigate, useRoute } from '../lib/router';
import { PageHeader } from '../shell/PageHeader';
import { Detail } from './tasks-detail';
import { TaskRow } from './tasks-row';
import { ActionsCard, BackgroundCard, McpCard } from './tasks-side';
import { Timeline } from './tasks-timeline';

type Hours = '6' | '24' | '168';

/** Conversations drawn at first and per "show more", in the timeline and in the list (a week can hold hundreds). */
const TASK_PAGE = 100;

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
