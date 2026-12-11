import { ArrowDown, ArrowUp, EyeOff, GripVertical } from 'lucide-react';
import { useState, type DragEvent, type ReactNode } from 'react';
import type { DashboardCardId } from '../../../src/shared/api';
import { Button } from '../components/ui';
import { useI18n } from '../i18n';

/** A card while the dashboard is being customised: a bar to drag, move or hide it, over the card itself (inert). */
export function EditSlot({ id, index, count, title, onMove, onHide, onDrop, children }: { id: DashboardCardId; index: number; count: number; title: string; onMove: (from: number, to: number) => void; onHide: (id: DashboardCardId) => void; onDrop: (dragged: DashboardCardId, target: DashboardCardId) => void; children: ReactNode }) {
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
