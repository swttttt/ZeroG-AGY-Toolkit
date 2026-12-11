import { Check, Eye, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { DASHBOARD_CARDS, type DashboardCardId, type DashboardLayout } from '../../../src/shared/api';
import { EmptyState, HostDownState } from '../components/states';
import { Button, Card, Segmented } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { usePrefs } from '../lib/prefs';
import { refreshAll } from '../lib/resource';
import { PageHeader } from '../shell/PageHeader';
import { useHost } from './dashboard-data';
import { EditSlot } from './dashboard-edit';
import { AvailableModelsCard, QuotaCard, SystemCard } from './dashboard-host';
import { AttentionStrip, StatusStrip } from './dashboard-status';
import { ActivityCard, ModelsCard, PerfCard, TokensCard, TrendCard } from './dashboard-usage';
import { ContextCard, RecentCard, WorkspaceCard } from './dashboard-work';
import { resolveOrder } from './shared';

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

export function DashboardPage() {
  const { t } = useI18n();
  const { settings, update } = usePrefs();
  const host = useHost();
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
        return <QuotaCard className={className} compact={compact} />;
      case 'tokens':
        return <TokensCard className={className} compact={compact} />;
      case 'perf':
        return <PerfCard className={className} compact={compact} />;
      case 'trend':
        return <TrendCard className={className} compact={compact} />;
      case 'context':
        return <ContextCard className={className} compact={compact} />;
      case 'workspace':
        return <WorkspaceCard className={className} compact={compact} />;
      case 'activity':
        return <ActivityCard className={className} />;
      case 'models':
        return <ModelsCard className={className} compact={compact} />;
      case 'available':
        return <AvailableModelsCard className={className} compact={compact} />;
      case 'recent':
        return <RecentCard className={className} compact={compact} />;
      case 'system':
        return <SystemCard className={className} />;
    }
  };

  return (
    <div className="page">
      <PageHeader title={t('dashboard.title')} subtitle={t('dashboard.subtitle')} updatedAt={host.updatedAt} stale={host.stale} refreshing={host.refreshing} onRefresh={refreshAll}>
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
          <StatusStrip />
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
            <AttentionStrip />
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
