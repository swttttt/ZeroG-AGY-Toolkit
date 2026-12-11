import { ArrowUpRight, Bot, CircleCheck, Cpu, Info, OctagonAlert, ServerCog, Sparkles, TriangleAlert, UserRound } from 'lucide-react';
import { memo } from 'react';
import type { AttentionSeverity } from '../../../src/shared/api';
import { SkeletonRows } from '../components/states';
import { Dot, TierTag } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';
import { href } from '../lib/router';
import { useAttention, useContextReport, useHost, useSessions } from './dashboard-data';
import { formatParams } from './shared';

export const StatusStrip = memo(function StatusStrip() {
  const host = useHost();
  const context = useContextReport();
  const sessions = useSessions();
  const { t } = useI18n();
  const conn = host.data?.connection;
  const account = host.data?.account;
  const running = sessions.data?.sessions.filter((s) => s.running) ?? [];
  return (
    <div className="status-strip">
      <div className="status-tile">
        <div className="status-tile__icon">
          <ServerCog />
        </div>
        <div className="status-tile__text">
          <span className="status-tile__label">{t('dashboard.host')}</span>
          <span className="status-tile__value">
            <Dot tone={!conn ? undefined : conn.connected ? 'ok' : 'bad'} live={conn?.connected} />
            {!conn ? t('status.checking') : conn.connected ? t('status.connected') : t('status.disconnected')}
          </span>
          <span className="status-tile__sub truncate">{conn?.lsVersion ? t('status.lsVersion', { version: conn.lsVersion }) : '—'}</span>
        </div>
      </div>
      <div className="status-tile">
        {account?.avatarDataUrl ? <img className="avatar" src={account.avatarDataUrl} alt="" /> : <div className="status-tile__icon"><UserRound /></div>}
        <div className="status-tile__text">
          <span className="status-tile__label">{t('dashboard.account')}</span>
          <span className="status-tile__value truncate">{account?.name || account?.email || (host.loading ? '…' : '—')}</span>
          <span className="status-tile__sub truncate">{[account?.tierName ?? account?.planName, account?.email].filter(Boolean).join(' · ') || '—'}</span>
        </div>
      </div>
      <div className="status-tile">
        <div className="status-tile__icon">
          <Cpu />
        </div>
        <div className="status-tile__text">
          <span className="status-tile__label">{t('dashboard.model')}</span>
          <span className="status-tile__value truncate">{context.data?.model ?? (context.loading ? '…' : '—')}</span>
          <span className="status-tile__sub truncate">{t('dashboard.modelHint')}</span>
        </div>
      </div>
      <a className="status-tile status-tile--link" href={href('tasks')}>
        <div className="status-tile__icon">
          <Bot />
        </div>
        <div className="status-tile__text">
          <span className="status-tile__label">{t('dashboard.running')}</span>
          <span className="status-tile__value">
            {running.length > 0 && <Dot tone="ok" live />}
            <span className="num">{sessions.data ? running.length : '…'}</span>
          </span>
          <span className="status-tile__sub truncate">{running[0]?.title || t('dashboard.runningIdle')}</span>
        </div>
      </a>
    </div>
  );
});

const SEVERITY_ICON: Record<AttentionSeverity, typeof Info> = { critical: OctagonAlert, warn: TriangleAlert, notice: Info, info: Sparkles };

export const AttentionStrip = memo(function AttentionStrip() {
  const attention = useAttention();
  const { t, tx } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const items = attention.data?.items ?? [];
  if (attention.loading) return <div className="attention attention--loading"><SkeletonRows rows={1} /></div>;
  if (attention.error && !attention.data) return null;
  if (!items.length) {
    return (
      <div className="attention attention--calm" role="status">
        <CircleCheck />
        <span>{t('attention.allClear')}</span>
        {attention.data?.skipped.length ? <span className="subtle">· {t('attention.partial')}</span> : null}
      </div>
    );
  }
  const shown = items.slice(0, 4);
  return (
    <section className="attention" aria-label={t('attention.title')}>
      <h2 className="attention__title">{t('attention.title')}</h2>
      <ul className="attention__list">
        {shown.map((item) => {
          const Icon = SEVERITY_ICON[item.severity];
          const text = tx(item.key, formatParams(item.params, fmt, t, now), item.id);
          const body = (
            <>
              <Icon className={`attention__icon attention__icon--${item.severity}`} aria-hidden />
              <span className="attention__text">{text}</span>
              {item.tier === 'estimated' && <TierTag tier="estimated" />}
              {item.href && <ArrowUpRight className="attention__go" aria-hidden />}
            </>
          );
          return (
            <li key={item.id} className={`attention__item attention__item--${item.severity}`}>
              {item.href ? <a href={item.href}>{body}</a> : <div>{body}</div>}
            </li>
          );
        })}
      </ul>
      {items.length > shown.length && <p className="attention__more subtle">{t('attention.more', { n: items.length - shown.length })}</p>}
    </section>
  );
});
