import { CheckCircle2, Plug, ScrollText, Server, Terminal, XCircle } from 'lucide-react';
import type { AgentActionsResponse, AgentsResponse, BackgroundTaskInfo } from '../../../src/shared/api';
import { EmptyState, ErrorState, SkeletonRows } from '../components/states';
import { Badge, Button, Card, Dot, TierTag } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';
import { useResource } from '../lib/resource';
import { StepIcon } from './tasks-parts';

export function McpCard({ data }: { data: AgentsResponse }) {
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

export function BackgroundCard({ tasks, onSelect }: { tasks: BackgroundTaskInfo[]; onSelect: (id: string) => void }) {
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

export function ActionsCard() {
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
