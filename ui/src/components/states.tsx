import { CircleAlert, Inbox, PlugZap, RotateCw, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import type { ApiError } from '../lib/api';
import { isHostDown } from '../lib/resource';
import { Button, Skeleton } from './ui';

export function EmptyState({ icon: Icon = Inbox, title, desc, actions }: { icon?: LucideIcon; title: string; desc?: string; actions?: ReactNode }) {
  return (
    <div className="state">
      <div className="state__icon">
        <Icon />
      </div>
      <div className="state__title">{title}</div>
      {desc && <p className="state__desc">{desc}</p>}
      {actions && <div className="state__actions">{actions}</div>}
    </div>
  );
}

/** Maps API failures to a message the user can act on. */
export function ErrorState({ error, onRetry, compact }: { error: ApiError; onRetry?: () => void; compact?: boolean }) {
  const { t } = useI18n();
  const hostDown = isHostDown(error);
  const title = hostDown ? t('errors.hostDownTitle') : t('errors.loadFailedTitle');
  const desc =
    error.code === 'unauthorized'
      ? t('errors.unauthorized')
      : hostDown
        ? t('errors.hostDownDesc')
        : error.code === 'network'
          ? t('errors.network')
          : error.code === 'no_context'
            ? t('errors.noContext')
            : error.message;
  return (
    <div className={`state state--error ${compact ? 'state--compact' : ''}`} role="alert">
      <div className="state__icon">{hostDown ? <PlugZap /> : <CircleAlert />}</div>
      <div className="state__title">{title}</div>
      <p className="state__desc">{desc}</p>
      {onRetry && (
        <div className="state__actions">
          <Button icon={RotateCw} size="sm" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function SkeletonRows({ rows = 4, gap = 12 }: { rows?: number; gap?: number }) {
  return (
    <div style={{ display: 'grid', gap }} aria-busy aria-label="loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={12} width={`${88 - ((i * 17) % 40)}%`} />
      ))}
    </div>
  );
}

export function SkeletonBlock({ height = 160 }: { height?: number }) {
  return <Skeleton height={height} style={{ borderRadius: 8 }} />;
}

export function HostDownState({ onRetry }: { onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <EmptyState
      icon={PlugZap}
      title={t('errors.hostDownTitle')}
      desc={t('errors.hostDownDesc')}
      actions={
        onRetry ? (
          <Button icon={RotateCw} size="sm" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        ) : undefined
      }
    />
  );
}
