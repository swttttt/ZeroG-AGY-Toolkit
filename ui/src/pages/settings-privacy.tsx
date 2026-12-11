import { CircleCheck, Lock } from 'lucide-react';
import type { MetaResponse } from '../../../src/shared/api';
import { Field } from '../components/field';
import { Card, Segmented } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { usePrefs } from '../lib/prefs';

export function Privacy({ meta }: { meta: MetaResponse | undefined }) {
  const { t } = useI18n();
  const { settings, update } = usePrefs();
  const points: MessageKey[] = ['settings.privacyLocal', 'settings.privacyReadOnly', 'settings.privacyCache', 'settings.privacyNative'];
  return (
    <Card title={t('settings.privacy')} icon={Lock}>
      <ul className="check-list">
        {points.map((k) => (
          <li key={k}>
            <CircleCheck />
            <span>{t(k)}</span>
          </li>
        ))}
      </ul>
      <Field id="sessionIndex" label={t('settings.sessionIndex')} hint={t('settings.sessionIndexHint')}>
        <Segmented<'on' | 'off'>
          value={settings.sessionIndex ? 'on' : 'off'}
          onChange={(v) => void update({ sessionIndex: v === 'on' }).catch(() => {})}
          label={t('settings.sessionIndex')}
          options={[
            { value: 'on', label: t('native.on') },
            { value: 'off', label: t('native.off') },
          ]}
        />
      </Field>
      <Field id="dataDir" label={t('settings.dataDir')}>
        <span className="mono path">{meta?.dataDir ?? '—'}</span>
      </Field>
    </Card>
  );
}
