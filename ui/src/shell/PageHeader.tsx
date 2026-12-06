import { RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';

export function PageHeader({ title, subtitle, updatedAt, refreshing, onRefresh, children }: { title: string; subtitle?: string; updatedAt?: number; refreshing?: boolean; onRefresh?: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(15_000);
  return (
    <header className="page-head">
      <div className="page-head__text">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="page-head__actions">
        {children}
        {onRefresh && (
          <>
            {updatedAt ? <span className="page-head__updated">{t('common.updated', { time: fmt.relative(new Date(updatedAt).toISOString(), now) })}</span> : null}
            <Button variant="ghost" iconOnly icon={RotateCw} loading={refreshing} onClick={onRefresh} title={t('common.refresh')} aria-label={t('common.refresh')} />
          </>
        )}
      </div>
    </header>
  );
}
