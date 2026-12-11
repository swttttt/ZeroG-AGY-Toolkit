import { Bell, BellRing, Palette } from 'lucide-react';
import { useState } from 'react';
import { LOCALES, type Density, type MotionMode, type SystemNotify, type SystemNotifyResult, type SystemNotifyTestResponse, type TaskNotify, type ThemeMode } from '../../../src/shared/api';
import { Field } from '../components/field';
import { Button, Card, Segmented } from '../components/ui';
import { LOCALE_NAMES, useI18n, type MessageKey } from '../i18n';
import { postJson } from '../lib/api';
import { usePrefs } from '../lib/prefs';
import { useToast } from '../lib/toast';

export function Appearance() {
  const { t } = useI18n();
  const { settings, update } = usePrefs();
  const save = (patch: Parameters<typeof update>[0]) => void update(patch).catch(() => {});
  return (
    <>
    <Card title={t('settings.appearance')} icon={Palette}>
      <Field id="language" label={t('settings.language')} hint={t('settings.languageHint')}>
        <select
          className="select"
          value={settings.languageFollowsSystem ? 'system' : settings.language}
          onChange={(e) => save(e.target.value === 'system' ? { languageFollowsSystem: true } : { language: e.target.value as (typeof LOCALES)[number], languageFollowsSystem: false })}
          aria-label={t('settings.language')}
        >
          <option value="system">{settings.languageFollowsSystem ? t('settings.languageSystemNow', { language: LOCALE_NAMES[settings.language] }) : t('settings.languageSystem')}</option>
          {LOCALES.map((l) => (
            <option key={l} value={l}>
              {LOCALE_NAMES[l]}
            </option>
          ))}
        </select>
      </Field>
      <Field id="theme" label={t('settings.theme')} hint={t('settings.themeHint')}>
        <Segmented<ThemeMode>
          value={settings.theme}
          onChange={(theme) => save({ theme })}
          label={t('settings.theme')}
          options={[
            { value: 'system', label: t('settings.themeSystem') },
            { value: 'dark', label: t('settings.themeDark') },
            { value: 'light', label: t('settings.themeLight') },
          ]}
        />
      </Field>
      <Field id="motion" label={t('settings.motion')} hint={t('settings.motionHint')}>
        <Segmented<MotionMode>
          value={settings.motion}
          onChange={(motion) => save({ motion })}
          label={t('settings.motion')}
          options={[
            { value: 'full', label: t('settings.motionFull') },
            { value: 'reduced', label: t('settings.motionReduced') },
            { value: 'off', label: t('settings.motionOff') },
          ]}
        />
      </Field>
      <Field id="density" label={t('settings.density')}>
        <Segmented<Density>
          value={settings.density}
          onChange={(density) => save({ density })}
          label={t('settings.density')}
          options={[
            { value: 'comfortable', label: t('settings.densityComfortable') },
            { value: 'compact', label: t('settings.densityCompact') },
          ]}
        />
      </Field>
    </Card>
    <Card title={t('settings.notifications')} icon={Bell} className="mt">
      <Field id="taskNotify" label={t('settings.taskNotify')} hint={t('settings.taskNotifyHint')}>
        <Segmented<TaskNotify>
          value={settings.taskNotify}
          onChange={(taskNotify) => save({ taskNotify })}
          label={t('settings.taskNotify')}
          options={[
            { value: 'all', label: t('settings.taskNotifyAll') },
            { value: 'approval', label: t('settings.taskNotifyApproval') },
            { value: 'off', label: t('settings.taskNotifyOff') },
          ]}
        />
      </Field>
      <SystemNotifyField />
      <Field id="tray" label={t('settings.tray')} hint={t('settings.trayHint')}>
        <Segmented<'on' | 'off'>
          value={settings.tray.enabled ? 'on' : 'off'}
          onChange={(v) => save({ tray: { enabled: v === 'on' } })}
          label={t('settings.tray')}
          options={[
            { value: 'on', label: t('native.on') },
            { value: 'off', label: t('native.off') },
          ]}
        />
      </Field>
    </Card>
    </>
  );
}

const NOTIFY_RESULT: Record<SystemNotifyResult, MessageKey> = {
  shown: 'settings.systemNotifyShown',
  // The test is sent even while Antigravity is in front, so this does not happen; kept for completeness.
  focused: 'settings.systemNotifyShown',
  'no-window': 'settings.systemNotifyNoWindow',
  off: 'settings.systemNotifyOff',
  denied: 'settings.systemNotifyDenied',
  failed: 'settings.systemNotifyFailed',
};

/** Quota and context notices from Antigravity's window while it is in the background. */
function SystemNotifyField() {
  const { t } = useI18n();
  const { settings, update, loaded } = usePrefs();
  const toast = useToast();
  const [testing, setTesting] = useState(false);
  const sn = settings.systemNotify;
  const save = (patch: Partial<SystemNotify>) => void update({ systemNotify: { ...sn, ...patch } }).catch(() => {});
  const test = async () => {
    setTesting(true);
    try {
      const r = await postJson<SystemNotifyTestResponse>('/api/native/notify-test', {});
      // The panel runs on the same computer as Antigravity, so its platform names the right settings app.
      const mac = r.result === 'shown' && /Mac/i.test(navigator.platform || navigator.userAgent);
      toast(t(mac ? 'settings.systemNotifyShownMac' : NOTIFY_RESULT[r.result]), r.result === 'shown' ? 'ok' : 'warn');
    } catch {
      toast(t('settings.systemNotifyFailed'), 'warn');
    } finally {
      setTesting(false);
    }
  };
  return (
    <Field id="systemNotify" label={t('settings.systemNotify')} hint={t('settings.systemNotifyHint')}>
      <div className="sysnotify">
        <label className="check">
          <input type="checkbox" checked={sn.quota} disabled={!loaded} onChange={(e) => save({ quota: e.target.checked })} />
          <span>{t('settings.systemNotifyQuota')}</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={sn.context} disabled={!loaded} onChange={(e) => save({ context: e.target.checked })} />
          <span>{t('settings.systemNotifyContext')}</span>
        </label>
        <Button size="sm" variant="ghost" icon={BellRing} disabled={testing} onClick={() => void test()}>
          {t('settings.systemNotifyTest')}
        </Button>
      </div>
    </Field>
  );
}
