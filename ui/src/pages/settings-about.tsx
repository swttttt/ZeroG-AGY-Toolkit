import { Info } from 'lucide-react';
import type { MetaResponse } from '../../../src/shared/api';
import { ErrorState } from '../components/states';
import { Badge, Card } from '../components/ui';
import { useI18n } from '../i18n';
import type { useResource } from '../lib/resource';
import { UpdateSummary } from './Updates';

export function About({ meta, error, reload }: { meta: MetaResponse | undefined; error: ReturnType<typeof useResource<MetaResponse>>['error']; reload: () => void }) {
  const { t } = useI18n();
  if (error && !meta) return <ErrorState error={error} onRetry={reload} />;
  const via = meta?.host.source === 'sidecar-env' ? t('settings.viaSidecarEnv') : meta?.host.source === 'daemon-file' ? t('settings.viaDaemonFile') : t('settings.viaNone');
  const rows: [string, React.ReactNode][] = [
    [t('settings.version'), <span className="mono">{meta?.version ?? '—'}</span>],
    [t('update.aboutStatus'), <UpdateSummary />],
    [t('settings.mode'), meta ? (meta.mode === 'sidecar' ? t('status.sidecar') : t('status.standalone')) : '—'],
    [t('settings.host'), meta?.host.connected ? <Badge tone="ok">{meta.host.lsVersion ?? t('status.connected')}</Badge> : <Badge tone="bad">{t('status.disconnected')}</Badge>],
    [t('settings.via'), via],
    [t('settings.node'), <span className="mono">{meta?.nodeVersion ?? '—'}</span>],
    [t('settings.platform'), <span className="mono">{meta?.platform ?? '—'}</span>],
    [t('settings.dataDir'), <span className="mono path">{meta?.dataDir ?? '—'}</span>],
    ['Antigravity', <span className="mono path">{meta?.appDataDir ?? '—'}</span>],
  ];
  return (
    <Card id="about" title={t('settings.about')} icon={Info}>
      <dl className="kv kv--wide">
        {rows.map(([k, v]) => (
          <div className="kv__row" key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
