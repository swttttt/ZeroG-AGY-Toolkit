import { Languages, Rocket, X } from 'lucide-react';
import { useState } from 'react';
import type { NativeStatus } from '../../../src/shared/api';
import { RelaunchDialog } from '../components/RelaunchDialog';
import { Button } from '../components/ui';
import { useI18n } from '../i18n';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';

const DISMISS_KEY = 'orbitx.restartBanner.dismissed';

function dismissed(): boolean {
  try {
    return sessionStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Right after install the running Antigravity has no debug port, so its UI is
 * still English: one restart (the shortcuts are already set up) fixes that.
 */
export function RestartBanner() {
  const { t } = useI18n();
  const { settings } = usePrefs();
  const [hidden, setHidden] = useState(dismissed);
  const [open, setOpen] = useState(false);
  const status = useResource<NativeStatus>(settings.nativeTranslate && !hidden ? '/api/native' : null, { pollMs: 30_000 });
  const s = status.data;
  const show = !!s && !hidden && settings.nativeTranslate && s.translate.available && !s.safeMode && s.endpoint.state !== 'ok' && s.launch.supported && !!s.launch.exe;
  if (!show && !open) return null;
  return (
    <>
      {show && (
        <div className="restart-banner" role="status">
          <Languages className="restart-banner__icon" />
          <span className="restart-banner__text">{t('native.bannerText')}</span>
          <Button size="sm" variant="primary" icon={Rocket} onClick={() => setOpen(true)}>
            {t('native.bannerRestart')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            icon={X}
            aria-label={t('common.close')}
            title={t('common.close')}
            onClick={() => {
              setHidden(true);
              try {
                sessionStorage.setItem(DISMISS_KEY, '1');
              } catch {
                // ignore
              }
            }}
          />
        </div>
      )}
      <RelaunchDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
