import { ArrowUpRight, Boxes, Clock, Cpu, Gauge, ShieldCheck } from 'lucide-react';
import { memo, useMemo } from 'react';
import { Ring } from '../charts/charts';
import { EmptyState, ErrorState, SkeletonRows } from '../components/states';
import { Badge, Card, Dot, TierTag } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { href } from '../lib/router';
import { useHost } from './dashboard-data';
import { quotaTone, windowLabel } from './shared';

export const QuotaCard = memo(function QuotaCard({ className, compact }: { className: string; compact: boolean }) {
  const host = useHost();
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const { settings, update } = usePrefs();
  const allGroups = host.data?.quota;
  const dualOnly = settings.quotaView === 'gemini-dual';
  const groups = useMemo(() => {
    if (!allGroups?.length || !dualOnly) return allGroups;
    const gem = allGroups.filter((g) => /gemini/i.test(g.name));
    return gem.length ? gem : allGroups;
  }, [allGroups, dualOnly]);
  return (
    <Card
      title={t('dashboard.quota')}
      icon={Gauge}
      actions={
        <>
          <button
            type="button"
            className={`btn btn--ghost btn--sm ${dualOnly ? 'is-active' : ''}`}
            onClick={() => void update({ quotaView: dualOnly ? 'all' : 'gemini-dual' }).catch(() => {})}
            title={t('quota.viewMode')}
          >
            {t(dualOnly ? 'quota.viewGeminiDual' : 'quota.viewAll')}
          </button>
          <TierTag tier="official" />
          <a className="btn btn--ghost btn--sm" href={href('quota')}>
            {t('common.viewAll')}
            <ArrowUpRight />
          </a>
        </>
      }
      className={className}
    >
      {host.loading ? (
        <SkeletonRows rows={3} />
      ) : !groups?.length ? (
        host.error ? <ErrorState error={host.error} onRetry={host.reload} compact /> : <EmptyState icon={Gauge} title={t('dashboard.quotaUnavailable')} />
      ) : (
        <div className={`quota-groups ${dualOnly ? 'quota-groups--dual' : ''}`}>
          {groups.map((g) => (
            <div className="quota-group" key={g.name}>
              <div className="quota-group__name truncate" title={g.description}>
                {g.name}
              </div>
              <div className="quota-group__rings">
                {[...g.buckets]
                  .sort((a, b) => (a.window === '5h' ? -1 : b.window === '5h' ? 1 : 0))
                  .map((b) => {
                    const resetMs = Date.parse(b.resetTime ?? '');
                    const expRem = b.window === 'weekly' && Number.isFinite(resetMs) ? Math.max(0, Math.min(1, (resetMs - now) / (168 * 3_600_000))) : null;
                    return (
                      <div className="quota" key={b.id}>
                        <Ring value={b.remainingFraction} tone={quotaTone(b.remainingFraction)} size={compact ? 44 : 58} stroke={compact ? 4 : 5}>
                          {fmt.pct(b.remainingFraction, 0)}
                        </Ring>
                        <div className="quota__text">
                          <span className="quota__window">{windowLabel(b, t)}</span>
                          <span className="quota__reset">{b.resetTime ? t('common.resetIn', { time: fmt.until(b.resetTime, now) }) : t('common.noReset')}</span>
                          {expRem !== null && (
                            <div className="qpace__bar qpace__bar--mini" title={t('quota.weeklyPaceDelta', { exp: fmt.pct(expRem, 0), diff: `${b.remainingFraction - expRem >= 0 ? '+' : '−'}${fmt.pct(Math.abs(b.remainingFraction - expRem), 0)}` })}>
                              <i className={`qpace__fill qpace__fill--${quotaTone(b.remainingFraction)}`} style={{ width: `${Math.round(b.remainingFraction * 100)}%` }} />
                              <div className="qpace__ticks" aria-hidden="true">
                                {Array.from({ length: 7 }, (_, i) => (
                                  <span key={i} />
                                ))}
                              </div>
                              <div className="qpace__ref" style={{ insetInlineStart: `${Math.round(expRem * 100)}%` }} />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
});

export const SystemCard = memo(function SystemCard({ className }: { className: string }) {
  const host = useHost();
  const { t } = useI18n();
  const sidecars = host.data?.sidecars ?? [];
  const running = sidecars.filter((s) => s.running).length;
  return (
    <Card title={t('dashboard.system')} icon={ShieldCheck} className={className} actions={<TierTag tier="official" />}>
      {host.loading ? (
        <SkeletonRows rows={3} />
      ) : (
        <div className="sys-list">
          <div className="sys-row">
            <Boxes />
            <span>{t('dashboard.sidecarsRunning', { n: running })}</span>
          </div>
          {sidecars.map((s) => (
            <div className="sys-row sys-row--sub" key={s.id}>
              <Dot tone={s.running ? 'ok' : 'warn'} />
              <span className="truncate">{s.name}</span>
              <span className="subtle mono truncate">{s.id}</span>
            </div>
          ))}
          <div className="sys-row">
            <Clock />
            <span className="subtle">{host.data ? t('common.updated', { time: new Date(host.data.fetchedAt).toLocaleTimeString() }) : '—'}</span>
          </div>
        </div>
      )}
    </Card>
  );
});

export const AvailableModelsCard = memo(function AvailableModelsCard({ className, compact }: { className: string; compact: boolean }) {
  const host = useHost();
  const { t } = useI18n();
  const fmt = useFmt();
  const models = host.data?.models ?? [];
  return (
    <Card title={t('dashboard.available')} icon={Cpu} className={className} bodyClass="card__body--flush" actions={<TierTag tier="official" />}>
      {host.loading ? (
        <div style={{ padding: '4px 16px 16px' }}>
          <SkeletonRows rows={4} />
        </div>
      ) : host.error && !host.data ? (
        <ErrorState error={host.error} onRetry={host.reload} compact />
      ) : !models.length ? (
        <EmptyState icon={Cpu} title={t('dashboard.availableEmpty')} />
      ) : (
        <ul className={`avail-list ${compact ? 'avail-list--compact' : ''}`}>
          {models.map((m) => (
            <li key={m.id} title={m.id}>
              <span className="avail-list__name truncate">
                {m.label}
                {m.recommended && <Badge tone="accent">{t('dashboard.recommended')}</Badge>}
              </span>
              <span className="avail-list__meta subtle">
                {[m.provider, m.maxContextTokens ? t('dashboard.ctxSize', { size: fmt.compact(m.maxContextTokens) }) : undefined].filter(Boolean).join(' · ')}
              </span>
              {m.remainingFraction !== undefined ? (
                <span className="avail-list__quota" title={t('dashboard.remaining')}>
                  <span className="share__bar">
                    <i style={{ width: `${Math.max(0, Math.min(1, m.remainingFraction)) * 100}%`, background: `var(--${quotaTone(m.remainingFraction) === 'ok' ? 'ok' : quotaTone(m.remainingFraction) === 'warn' ? 'warn' : 'bad'})` }} />
                  </span>
                  <span className="num">{fmt.pct(m.remainingFraction, 0)}</span>
                </span>
              ) : (
                <span className="avail-list__quota subtle">—</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
});
