import { ArrowUpCircle, CircleCheck, Clock, Download, FileText, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { useFmt } from '../lib/hooks';
import { navigate, useRoute } from '../lib/router';
import { useToast } from '../lib/toast';
import { useUpdate, waitForRestart } from '../lib/update';
import type { UpdateStatus } from '../../../src/shared/update';
import { useRestart } from '../pages/Updates';

const SEEN_KEY = 'zerog.update.cardDismissed';
const RELOADED_KEY = 'zerog.update.reloadedFor';
declare const __ZEROG_VERSION__: string;
/** The version this panel was built as; null where the build does not say. */
const PANEL_VERSION = typeof __ZEROG_VERSION__ === 'string' ? __ZEROG_VERSION__ : null;

/**
 * The panel follows ZeroG's restarts: after "update now" it waits for the new version and loads
 * afresh from it; a panel older than the service it talks to (updated from Antigravity's window
 * while this page was idle) loads afresh once.
 */
function useFollowUpdate(s: UpdateStatus | undefined): void {
  const target = s?.restartTo ?? null;
  useEffect(() => {
    if (!target) return;
    let live = true;
    // The same wait as the restart button's (one loop for all, slow while hidden: lib/update.ts).
    void waitForRestart(target, 15 * 60_000, () => !live);
    return () => {
      live = false;
    };
  }, [target]);
  const running = s?.current ?? null;
  useEffect(() => {
    if (window.__ZEROG_MCP_APP__) return;
    if (!running || !PANEL_VERSION || running === PANEL_VERSION || /-dev$/.test(running) || /-dev$/.test(PANEL_VERSION)) return;
    try {
      if (sessionStorage.getItem(RELOADED_KEY) === running) return;
      sessionStorage.setItem(RELOADED_KEY, running);
    } catch {
      return;
    }
    window.location.reload();
  }, [running]);
}

function dismissedFor(): string | null {
  try {
    return sessionStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

const REASON: Record<string, MessageKey> = {
  start_failed: 'update.reason_start_failed',
  load_failed: 'update.reason_load_failed',
  validation_failed: 'update.reason_validation_failed',
  missing: 'update.reason_missing',
};

/**
 * The lightweight notices: a new version (once per version and session, not while snoozed or on
 * the update center itself), an update ready to switch to, and how the last update went. Never
 * modal, never in the way of the page.
 */
export function UpdateWatcher() {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const route = useRoute();
  const u = useUpdate();
  const restart = useRestart();
  const [dismissed, setDismissed] = useState(dismissedFor);
  const s = u.status;
  useFollowUpdate(s);
  if (!s) return null;
  const onCenter = route.page === 'updates';
  const close = (version: string) => {
    setDismissed(version);
    try {
      sessionStorage.setItem(SEEN_KEY, version);
    } catch {
      // ignore
    }
  };
  const fail = (error: Error) => toast(error.message, 'bad');

  // 1. How the last update went: shown once, until acknowledged.
  const n = s.notice;
  if (n) {
    const ok = n.kind === 'updated';
    return (
      <aside className={`upd-card ${ok ? 'upd-card--ok' : 'upd-card--warn'}`} role="status" aria-live="polite">
        {ok ? <CircleCheck className="upd-card__icon" /> : <TriangleAlert className="upd-card__icon" />}
        <div className="upd-card__body">
          <div className="upd-card__title">{ok ? t('update.updatedTitle', { version: n.to }) : t('update.rolledBackTitle')}</div>
          <p className="upd-card__text">
            {ok ? t('update.updatedDesc', { from: n.from || '?' }) : t('update.rolledBackDesc', { from: n.from, to: n.to, reason: t(REASON[n.reason ?? ''] ?? 'update.reason_start_failed') })}
          </p>
          <div className="upd-card__actions">
            {!onCenter && (
              <Button size="sm" icon={FileText} onClick={() => navigate('updates')}>
                {ok ? t('update.viewChangelog') : t('update.history')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void u.ack(n.id).catch(fail)}>
              {t('update.dismiss')}
            </Button>
          </div>
        </div>
      </aside>
    );
  }
  if (onCenter) return null;

  // 2. Installed and waiting for the ZeroG service to restart.
  if (s.phase === 'ready' && s.ready && dismissed !== `ready-${s.ready.version}`) {
    const v = s.ready.version;
    return (
      <aside className="upd-card upd-card--ok" role="status" aria-live="polite">
        <RefreshCw className="upd-card__icon" />
        <div className="upd-card__body">
          <div className="upd-card__title">{t('update.readyTitle')}</div>
          <p className="upd-card__text">{t('update.readyDesc', { version: v })}</p>
          {restart.restarting && <p className="upd-card__text upd-muted">{t('update.restarting')}</p>}
          <div className="upd-card__actions">
            <Button size="sm" variant="primary" icon={RefreshCw} loading={restart.restarting} onClick={() => void restart.run(v)}>
              {t('update.restartNow')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => close(`ready-${v}`)}>
              {t('update.later')}
            </Button>
          </div>
        </div>
        <button type="button" className="upd-card__close" onClick={() => close(`ready-${v}`)} aria-label={t('common.close')} title={t('common.close')}>
          <X />
        </button>
      </aside>
    );
  }

  // 3. A new version.
  const r = s.available;
  const quiet = !r || u.busy || s.phase === 'failed' || dismissed === r.version || (s.snoozed?.version === r.version && Date.parse(s.snoozed.until) > Date.now());
  if (quiet || !r) return null;
  return (
    <aside className="upd-card" role="status" aria-live="polite" aria-label={t('update.newVersion')}>
      <ArrowUpCircle className="upd-card__icon" />
      <div className="upd-card__body">
        <div className="upd-card__title">{t('update.newVersion')}</div>
        <p className="upd-card__text">{t('update.newVersionLine', { version: r.version })}</p>
        <p className="upd-card__meta num">
          v{s.current} → v{r.version}
          {r.publishedAt ? ` · ${fmt.shortDay(r.publishedAt)}` : ''}
          {r.size !== null ? ` · ${fmt.bytes(r.size)}` : ''}
          {r.importance !== 'normal' ? ` · ${t(r.importance === 'critical' ? 'update.importanceCritical' : 'update.importanceImportant')}` : ''}
        </p>
        <div className="upd-card__actions">
          {r.installable && s.canApply && !r.failedBefore && (
            <Button
              size="sm"
              variant="primary"
              icon={Download}
              onClick={() =>
                void u
                  .start()
                  .then(() => navigate('updates'))
                  .catch(fail)
              }
            >
              {t('update.updateNow')}
            </Button>
          )}
          <Button
            size="sm"
            icon={Clock}
            onClick={() =>
              void u
                .snooze(r.version, 24)
                .then(() => close(r.version))
                .catch(fail)
            }
          >
            {t('update.later')}
          </Button>
          <Button size="sm" variant="ghost" icon={FileText} onClick={() => navigate('updates')}>
            {t('update.viewChangelog')}
          </Button>
        </div>
      </div>
      <button type="button" className="upd-card__close" onClick={() => close(r.version)} aria-label={t('common.close')} title={t('common.close')}>
        <X />
      </button>
    </aside>
  );
}
