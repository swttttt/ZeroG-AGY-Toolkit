import { ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SessionsResponse } from '../../../src/shared/api';
import { useI18n } from '../i18n';
import { ApiError, postJson } from '../lib/api';
import { invalidate, useResource } from '../lib/resource';
import { useToast } from '../lib/toast';
import { ConfirmDialog } from './dialog';
import { SkeletonRows } from './states';

/**
 * Restarts Antigravity in enhanced mode after the user saw what it means and
 * which running tasks it would interrupt. Used by Settings and the banner.
 */
export function RelaunchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [accept, setAccept] = useState(false);
  const sessions = useResource<SessionsResponse>(open ? '/api/sessions' : null, { maxAgeMs: 2000 });
  const running = (sessions.data?.sessions ?? []).filter((x) => x.running);

  useEffect(() => {
    if (open) setAccept(false);
  }, [open]);

  const relaunch = async () => {
    setBusy(true);
    try {
      await postJson('/api/native/relaunch', { confirm: true, allowRunning: running.length > 0 && accept });
      toast(t('native.relaunchStarted'));
      invalidate('/api/native');
      invalidate('/api/native/brief');
      invalidate('/api/native/actions');
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'tasks_running') {
        // A task started after the dialog opened: show it and ask again.
        setAccept(false);
        void sessions.reload();
      }
      toast(t('native.actionFailed', { error: error instanceof ApiError ? error.message : String(error) }), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open={open}
      danger={running.length > 0}
      busy={busy}
      title={t('native.relaunchTitle')}
      confirmLabel={t('native.relaunchConfirm')}
      cancelLabel={t('common.cancel')}
      confirmDisabled={sessions.loading || (running.length > 0 && !accept)}
      onConfirm={() => void relaunch()}
      onClose={onClose}
    >
      <p>{t('native.relaunchBody')}</p>
      {sessions.loading ? (
        <SkeletonRows rows={1} />
      ) : running.length > 0 ? (
        <>
          <div className="callout callout--warn">
            <ShieldAlert />
            <p>{t('native.relaunchRunning', { n: running.length })}</p>
          </div>
          <ul className="native-running">
            {running.slice(0, 5).map((x) => (
              <li key={x.id} className="truncate">
                {x.title || x.id.slice(0, 8)}
              </li>
            ))}
          </ul>
          <label className="check">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} disabled={busy} />
            <span>{t('native.relaunchAccept')}</span>
          </label>
        </>
      ) : null}
    </ConfirmDialog>
  );
}
