import { CircleCheck, CircleSlash, FolderSync, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ShareDevice, ShareProblem, ShareWriteError, UsageShareStatus } from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { Field } from '../components/field';
import { SkeletonRows } from '../components/states';
import { Badge, Button, Card, Segmented } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { ApiError, postJson } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

const WRITE_ERROR: Record<ShareWriteError, MessageKey> = {
  not_absolute: 'settings.shareErrNotAbsolute',
  not_found: 'settings.shareErrNotFound',
  not_dir: 'settings.shareErrNotDir',
  not_writable: 'settings.shareErrNotWritable',
  failed: 'settings.shareErrFailed',
};
const PROBLEM: Record<ShareProblem, MessageKey> = {
  invalid: 'settings.shareBadInvalid',
  too_large: 'settings.shareBadTooLarge',
  unreadable: 'settings.shareBadUnreadable',
  version: 'settings.shareBadVersion',
};
const PLATFORM: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };

/** Server error code ("share_not_found") back to the write error it stands for. */
const codeOf = (error: unknown): ShareWriteError | undefined => {
  const code = error instanceof ApiError ? error.code.replace(/^share_/, '') : '';
  return code in WRITE_ERROR ? (code as ShareWriteError) : undefined;
};

function DeviceRow({ d }: { d: ShareDevice }) {
  const { t } = useI18n();
  const fmt = useFmt();
  return (
    <div className="share-device" role="row">
      <span className="share-device__name">
        <span className="truncate">{d.name}</span>
        {d.local && <Badge tone="info">{t('settings.shareThisDevice')}</Badge>}
      </span>
      <span className="subtle">{PLATFORM[d.platform] ?? d.platform ?? ''}</span>
      {d.problem ? (
        <span className="warn-text share-device__state">{t(PROBLEM[d.problem])}</span>
      ) : (
        <span className="subtle share-device__state" title={d.generatedAt ? fmt.dateTime(d.generatedAt) : undefined}>
          {d.generatedAt ? fmt.relative(d.generatedAt) : t('settings.shareNotYet')}
        </span>
      )}
      <span className="r num">{d.problem ? '—' : t('settings.shareCalls', { n: d.records })}</span>
    </div>
  );
}

/** Multi-device usage through a folder the user syncs between computers themselves. */
export function ShareCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const { settings, update, reload: reloadPrefs, loaded } = usePrefs();
  const status = useResource<UsageShareStatus>('/api/share', { pollMs: 60_000 });
  const s = status.data;
  const [dir, setDir] = useState(settings.shareDir);
  const [name, setName] = useState(settings.shareDeviceName);
  const [busy, setBusy] = useState<'folder' | 'write' | 'remove' | null>(null);
  const [folderError, setFolderError] = useState<ShareWriteError | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => setDir(settings.shareDir), [settings.shareDir]);
  useEffect(() => setName(settings.shareDeviceName), [settings.shareDeviceName]);

  const enabled = settings.shareDir !== '';
  const changed = dir.trim() !== settings.shareDir;

  const setFolder = async (next: string) => {
    setBusy('folder');
    setFolderError(null);
    try {
      await postJson<UsageShareStatus>('/api/share/folder', { dir: next });
      await Promise.all([reloadPrefs().catch(() => {}), status.reload()]);
      toast(t(next ? 'settings.shareStarted' : 'settings.shareStopped'));
    } catch (error) {
      const code = codeOf(error);
      if (code) setFolderError(code);
      else toast(t('settings.shareErrFailed'), 'bad');
    } finally {
      setBusy(null);
    }
  };
  const writeNow = async () => {
    setBusy('write');
    try {
      await postJson<UsageShareStatus>('/api/share/write', {});
      await status.reload();
    } finally {
      setBusy(null);
    }
  };
  const removeOwn = async () => {
    setBusy('remove');
    try {
      const r = await postJson<{ removed: boolean }>('/api/share/remove', {});
      await Promise.all([reloadPrefs().catch(() => {}), status.reload()]);
      toast(t(r.removed ? 'settings.shareRemoved' : 'settings.shareNothingToRemove'));
    } catch {
      toast(t('settings.shareErrFailed'), 'bad');
    } finally {
      setBusy(null);
      setConfirmRemove(false);
    }
  };
  const commitName = () => {
    const next = name.trim().slice(0, 60);
    if (next !== settings.shareDeviceName) void update({ shareDeviceName: next }).catch(() => {});
  };

  const writeError = folderError ?? s?.writeError ?? null;
  const folderHint = writeError ? (
    <span className="warn-text">{t(WRITE_ERROR[writeError])}</span>
  ) : enabled ? (
    t('settings.shareFolderOn', { folder: s?.folder ?? 'ZeroG-usage' })
  ) : (
    t('settings.shareFolderHint')
  );

  return (
    <Card
      title={t('settings.shareTitle')}
      icon={FolderSync}
      className="mt"
      actions={enabled ? <Badge tone="ok">{t('settings.shareOn')}</Badge> : <Badge>{t('settings.shareOff')}</Badge>}
      footer={
        enabled && s ? (
          <>
            <span>{s.lastWrite ? t('settings.shareLastWrite', { time: fmt.relative(s.lastWrite.at), size: fmt.bytes(s.lastWrite.bytes) }) : t('settings.shareNotYet')}</span>
            <span className="foot-sep" />
            <Button size="sm" variant="ghost" icon={RefreshCw} loading={busy === 'write'} disabled={!!busy} onClick={() => void writeNow()}>
              {t('settings.shareWriteNow')}
            </Button>
            <Button size="sm" variant="ghost" icon={Trash2} disabled={!!busy} onClick={() => setConfirmRemove(true)}>
              {t('settings.shareRemove')}
            </Button>
          </>
        ) : undefined
      }
    >
      <p className="prose">{t('settings.shareIntro')}</p>
      <ul className="check-list share-points">
        <li>
          <CircleCheck />
          <span>{t('settings.shareWrites')}</span>
        </li>
        <li>
          <CircleSlash />
          <span>{t('settings.shareNever')}</span>
        </li>
      </ul>
      <Field id="shareDir" label={t('settings.shareFolder')} hint={folderHint} stack>
        <span className="share-folder">
          <input
            className={`input mono ${folderError ? 'is-invalid' : ''}`}
            value={dir}
            placeholder={t('settings.shareFolderPlaceholder')}
            spellCheck={false}
            disabled={!loaded || busy === 'folder'}
            onChange={(e) => {
              setDir(e.target.value);
              setFolderError(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && changed && dir.trim() && void setFolder(dir.trim())}
            aria-label={t('settings.shareFolder')}
            aria-invalid={!!folderError}
          />
          {changed && dir.trim() ? (
            <Button size="sm" variant="primary" loading={busy === 'folder'} onClick={() => void setFolder(dir.trim())}>
              {t(enabled ? 'settings.shareChange' : 'settings.shareStart')}
            </Button>
          ) : enabled ? (
            <Button size="sm" variant="ghost" loading={busy === 'folder'} onClick={() => void setFolder('')}>
              {t('settings.shareStop')}
            </Button>
          ) : null}
        </span>
      </Field>
      <Field id="shareDeviceName" label={t('settings.shareName')} hint={t('settings.shareNameHint')}>
        <input
          className="input share-name"
          value={name}
          maxLength={60}
          placeholder={s?.hostName ?? ''}
          disabled={!loaded}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => e.key === 'Enter' && commitName()}
          aria-label={t('settings.shareName')}
        />
      </Field>
      <Field id="shareTitles" label={t('settings.shareTitles')} hint={t('settings.shareTitlesHint')}>
        <Segmented<'on' | 'off'>
          value={settings.shareTitles ? 'on' : 'off'}
          onChange={(v) => void update({ shareTitles: v === 'on' }).catch(() => {})}
          label={t('settings.shareTitles')}
          options={[
            { value: 'on', label: t('native.on') },
            { value: 'off', label: t('native.off') },
          ]}
        />
      </Field>
      {enabled && (
        <div className="share-devices" role="table" aria-label={t('settings.shareDevices')}>
          <div className="share-device share-device--head" role="row">
            <span>{t('settings.shareDevices')}</span>
            <span>{t('settings.shareSystem')}</span>
            <span>{t('settings.shareState')}</span>
            <span className="r">{t('settings.shareCallsHead')}</span>
          </div>
          {!s ? <SkeletonRows rows={2} /> : s.devices.map((d) => <DeviceRow key={d.id} d={d} />)}
          {s && s.devices.length < 2 && <p className="footnote">{t('settings.shareAlone')}</p>}
        </div>
      )}
      <ConfirmDialog
        open={confirmRemove}
        title={t('settings.shareRemoveTitle')}
        confirmLabel={t('settings.shareRemove')}
        cancelLabel={t('common.cancel')}
        danger
        busy={busy === 'remove'}
        onConfirm={() => void removeOwn()}
        onClose={() => setConfirmRemove(false)}
      >
        <p>{t('settings.shareRemoveBody')}</p>
      </ConfirmDialog>
    </Card>
  );
}
