import { RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';

/**
 * `updatedAt` is when the data last came back. `stale` says the last refresh
 * failed, so the time shown is the age of old data, not of a fresh check.
 */
export function PageHeader({ title, subtitle, updatedAt, stale, refreshing, onRefresh, children }: { title: string; subtitle?: string; updatedAt?: number; stale?: boolean; refreshing?: boolean; onRefresh?: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(15_000);
  const when = updatedAt ? fmt.relative(new Date(updatedAt).toISOString(), now) : '';
  return (
    <header className="page-head">
      <div className="page-head__text">
        <h1 tabIndex={-1}>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="page-head__actions">
        {children}
        {onRefresh && (
          <>
            {updatedAt ? (
              <span className={`page-head__updated${stale ? ' is-stale' : ''}`} title={stale ? t('common.staleHint', { time: when }) : undefined}>
                {t('common.updated', { time: when })}
                {stale && <span className="page-head__stale"> · {t('common.stale')}</span>}
              </span>
            ) : null}
            <Button variant="ghost" iconOnly icon={RotateCw} loading={refreshing} onClick={onRefresh} title={t('common.refresh')} aria-label={t('common.refresh')} />
          </>
        )}
      </div>
    </header>
  );
}
