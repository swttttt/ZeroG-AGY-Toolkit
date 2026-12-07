import { CircleCheck, CircleSlash, Download, FolderSync, Plus, RefreshCw, Server, Terminal, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ShareDevice, ShareProblem, ShareWriteError, SshRemoteStatusResponse, UsageShareStatus, WslStatusResponse } from '../../../src/shared/api';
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
  const [busy, setBusy] = useState<'folder' | 'write' | 'remove' | 'push-set' | 'pull-set' | null>(null);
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
  const pushSettings = async () => {
    setBusy('push-set');
    try {
      await postJson('/api/share/settings/push', {});
      toast(t('settings.shareSettingsPushed'), 'ok');
    } catch {
      toast(t('settings.shareErrFailed'), 'bad');
    } finally {
      setBusy(null);
    }
  };
  const pullSettings = async () => {
    setBusy('pull-set');
    try {
      await postJson('/api/share/settings/pull', { apply: true });
      await reloadPrefs().catch(() => {});
      toast(t('settings.shareSettingsPulled'), 'ok');
    } catch {
      toast(t('settings.shareErrFailed'), 'bad');
    } finally {
      setBusy(null);
    }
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
        <>
          <Field id="shareSettingsSync" label={t('settings.shareSettingsSync')}>
            <div className="native-buttons">
              <Button size="sm" variant="ghost" icon={Upload} loading={busy === 'push-set'} disabled={!!busy} onClick={() => void pushSettings()}>
                {t('settings.shareSettingsPush')}
              </Button>
              <Button size="sm" variant="ghost" icon={Download} loading={busy === 'pull-set'} disabled={!!busy} onClick={() => void pullSettings()}>
                {t('settings.shareSettingsPull')}
              </Button>
            </div>
          </Field>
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
        </>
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

/** Local CLI / precheck usage, zero-install SSH remote usage & settings sync, and WSL2 automation. */
export function RemoteDataCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const { settings, update, reload: reloadPrefs, loaded } = usePrefs();
  const sshRemote = useResource<SshRemoteStatusResponse>('/api/ssh/remote', { pollMs: 60_000 });
  const wsl = useResource<WslStatusResponse>('/api/wsl/status', { pollMs: 60_000 });
  const [hostDraft, setHostDraft] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const addHost = async () => {
    const h = hostDraft.trim();
    if (!h) return;
    if (settings.sshUsageHosts.includes(h)) {
      setHostDraft('');
      return;
    }
    setBusyKey('add');
    try {
      await update({ sshUsageHosts: [...settings.sshUsageHosts, h] });
      setHostDraft('');
      await sshRemote.reload();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setBusyKey(null);
    }
  };

  const removeHost = async (host: string) => {
    setBusyKey(`rm:${host}`);
    try {
      await update({ sshUsageHosts: settings.sshUsageHosts.filter((x) => x !== host) });
      await sshRemote.reload();
    } finally {
      setBusyKey(null);
    }
  };

  const pullHost = async (host: string) => {
    setBusyKey(`pull:${host}`);
    try {
      const r = await postJson<{ host: string; sessions: number; records: number }>('/api/ssh/remote/pull', { host });
      toast(t('settings.sshRemotePulled', { host: r.host, sessions: r.sessions, records: r.records }), 'ok');
      await sshRemote.reload();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setBusyKey(null);
    }
  };

  const pullAll = async () => {
    setBusyKey('pull-all');
    try {
      await postJson('/api/ssh/remote/pull-all', {});
      await sshRemote.reload();
      toast(t('settings.shareSettingsPulled'), 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setBusyKey(null);
    }
  };

  const sshPushSettings = async (host: string) => {
    setBusyKey(`spush:${host}`);
    try {
      await postJson('/api/ssh/settings/push', { host, confirm: true });
      toast(t('settings.shareSettingsPushed'), 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setBusyKey(null);
    }
  };

  const sshPullSettings = async (host: string) => {
    setBusyKey(`spull:${host}`);
    try {
      await postJson('/api/ssh/settings/pull', { host, apply: true });
      await reloadPrefs().catch(() => {});
      toast(t('settings.shareSettingsPulled'), 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setBusyKey(null);
    }
  };

  const wslAction = async (path: string, distro: string) => {
    setBusyKey(`wsl:${path}:${distro}`);
    try {
      await postJson(path, { distro, confirm: true });
      toast(t('common.done'), 'ok');
      await wsl.reload();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <>
      <Card title={t('settings.cliUsageTitle')} icon={Terminal} className="mt">
        <Field id="includeCliUsage" label={t('settings.cliUsage')} hint={t('settings.cliUsageHint')}>
          <Segmented<'on' | 'off'>
            value={settings.includeCliUsage ? 'on' : 'off'}
            onChange={(v) => void update({ includeCliUsage: v === 'on' }).catch(() => {})}
            label={t('settings.cliUsage')}
            options={[
              { value: 'on', label: t('native.on') },
              { value: 'off', label: t('native.off') },
            ]}
          />
        </Field>
      </Card>

      <Card
        title={t('settings.sshRemoteTitle')}
        icon={Server}
        className="mt"
        actions={
          settings.sshUsageHosts.length > 0 ? (
            <Button size="sm" variant="ghost" icon={RefreshCw} loading={busyKey === 'pull-all'} disabled={!!busyKey} onClick={() => void pullAll()}>
              {t('settings.sshRemotePullAll')}
            </Button>
          ) : undefined
        }
      >
        <p className="prose">{t('settings.sshRemoteIntro')}</p>
        <Field id="sshUsageHosts" label={t('settings.sshRemoteHost')} stack>
          <span className="share-folder">
            <input
              className="input mono"
              value={hostDraft}
              placeholder="dev-box / user@host:22"
              spellCheck={false}
              disabled={!loaded || !!busyKey}
              onChange={(e) => setHostDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && hostDraft.trim() && void addHost()}
            />
            <Button size="sm" variant="primary" icon={Plus} disabled={!hostDraft.trim() || !!busyKey} loading={busyKey === 'add'} onClick={() => void addHost()}>
              {t('settings.sshRemoteAdd')}
            </Button>
          </span>
        </Field>
        {sshRemote.data && sshRemote.data.hosts.length > 0 && (
          <ul className="side-list" style={{ marginTop: '10px' }}>
            {sshRemote.data.hosts.map((h) => (
              <li key={h.host} className="side-row">
                <div className="side-row__main">
                  <span className="mono">{h.host}</span>
                  <span className="subtle">
                    {h.fetchedAt ? `${h.sessions} · ${t('settings.shareCalls', { n: h.records })} · ${fmt.relative(h.fetchedAt)}` : t('settings.shareNotYet')}
                  </span>
                </div>
                <div className="native-buttons">
                  <Button size="sm" variant="ghost" icon={RefreshCw} loading={busyKey === `pull:${h.host}`} disabled={!!busyKey} onClick={() => void pullHost(h.host)}>
                    {t('settings.sshRemotePull')}
                  </Button>
                  <Button size="sm" variant="ghost" icon={Upload} loading={busyKey === `spush:${h.host}`} disabled={!!busyKey} onClick={() => void sshPushSettings(h.host)} title={t('settings.sshRemotePushSet')}>
                    {t('settings.sshRemotePushSet')}
                  </Button>
                  <Button size="sm" variant="ghost" icon={Download} loading={busyKey === `spull:${h.host}`} disabled={!!busyKey} onClick={() => void sshPullSettings(h.host)} title={t('settings.sshRemotePullSet')}>
                    {t('settings.sshRemotePullSet')}
                  </Button>
                  {h.configured && (
                    <Button size="sm" variant="ghost" iconOnly icon={Trash2} disabled={!!busyKey} onClick={() => void removeHost(h.host)} aria-label={t('common.remove')} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t('settings.wslTitle')} icon={Terminal} className="mt">
        <p className="prose">{t('settings.wslHint')}</p>
        {!wsl.data || wsl.data.mode === 'unsupported' ? (
          <p className="subtle">{t('settings.wslUnsupported')}</p>
        ) : wsl.data.mode === 'inside-wsl' ? (
          <div className="native-buttons">
            <Badge tone="ok">{`WSL2 · ${wsl.data.distro ?? 'Linux'}`}</Badge>
            {wsl.data.windowsHostIp && <Badge>{`Windows Host: ${wsl.data.windowsHostIp}`}</Badge>}
            <Badge tone={wsl.data.wslg ? 'ok' : undefined}>{wsl.data.wslg ? 'WSLg Ready' : 'Headless'}</Badge>
          </div>
        ) : (
          <ul className="side-list">
            {wsl.data.distros.map((d) => (
              <li key={d.name} className="side-row">
                <div className="side-row__main">
                  <span className="mono">
                    {d.name} {d.default ? '★' : ''}
                  </span>
                  <span className="subtle">{`WSL${d.version} · ${d.state}`}</span>
                </div>
                <div className="native-buttons">
                  <Button size="sm" variant="ghost" disabled={!!busyKey} loading={busyKey === `wsl:/api/wsl/sync-auth:${d.name}`} onClick={() => void wslAction('/api/wsl/sync-auth', d.name)}>
                    {t('settings.wslSyncAuth')}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={!!busyKey} loading={busyKey === `wsl:/api/wsl/restore-auth:${d.name}`} onClick={() => void wslAction('/api/wsl/restore-auth', d.name)}>
                    {t('settings.wslRestoreAuth')}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={!!busyKey} loading={busyKey === `wsl:/api/wsl/restart-server:${d.name}`} onClick={() => void wslAction('/api/wsl/restart-server', d.name)}>
                    {t('settings.wslRestart')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
