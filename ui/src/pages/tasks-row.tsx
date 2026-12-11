import { FolderOpen, Wrench } from 'lucide-react';
import { memo } from 'react';
import type { AgentSummary } from '../../../src/shared/api';
import { Meter } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt } from '../lib/hooks';
import { KIND_ICON, StateDot, workspaceName } from './tasks-parts';

/** One conversation in the list. Memoised: picking another row or a poll that changed nothing leaves the others alone. */
export const TaskRow = memo(function TaskRow({ a, selected, onSelect, now }: { a: AgentSummary; selected: boolean; onSelect: (id: string) => void; now: number }) {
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
