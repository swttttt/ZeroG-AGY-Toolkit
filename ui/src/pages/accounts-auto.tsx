import { ArrowLeftRight, CloudCog, ExternalLink, Lightbulb, RefreshCw, RotateCcw, Server, Square, Terminal, X } from 'lucide-react';
import { useState } from 'react';
import { ACCOUNT_REFRESH_INTERVALS, type AccountRecord, type AccountsResponse, type SshHostsInfo, type SshLogInfo, type SshRestoreReply, type SshStopReply, type SshSyncReply } from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { Field } from '../components/field';
import { ErrorState, SkeletonRows } from '../components/states';
import { Badge, Button, Card, Segmented } from '../components/ui';
import { useI18n, type I18n, type MessageKey } from '../i18n';
import { ApiError, postJson } from '../lib/api';
import { useFmt, useNow } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { invalidate, useResource } from '../lib/resource';
import { useToast } from '../lib/toast';
import type { SwitchStart } from './AccountSwitch';

const REFRESH_CODES = ['cli-missing', 'cli-outdated', 'cli-version', 'not-saved', 'auth-required', 'invalid-grant', 'verification-required', 'subscription-required', 'region', 'identity-mismatch', 'timeout', 'bad-response', 'failed', 'busy'] as const;
const THRESHOLDS = [0.05, 0.1, 0.2, 0.3] as const;
const SSH_CODES = ['bad_host', 'bad_payload', 'busy', 'no_ssh', 'auth', 'hostkey', 'unreachable', 'timeout', 'remote', 'no_backup', 'no_signin', 'no_account'] as const;

/** Why a background reading of an account failed, in words. */
export function refreshErrorText(code: string, t: I18n['t']): string {
  return (REFRESH_CODES as readonly string[]).includes(code) ? t(`accounts.rErr_${code.replace(/-/g, '_')}` as MessageKey) : t('accounts.rErr_failed');
}

function sshErrorText(e: unknown, t: I18n['t']): string {
  const code = e instanceof ApiError ? e.code : '';
  return (SSH_CODES as readonly string[]).includes(code) ? t(`accounts.sshErr_${code}` as MessageKey) : (e as Error).message;
}

const label = (rec: AccountRecord | undefined) => (rec ? rec.note || rec.masked : '');

/** A stale CLI status should never prevent a retry after installing or upgrading agy. */
function useQuotaRefresh(rec?: AccountRecord) {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await postJson<{ ok: boolean; code?: string; read?: number }>('/api/accounts/refresh-quota', rec ? { id: rec.id } : {});
      if (!r.ok) toast(refreshErrorText(r.code ?? 'failed', t), 'bad');
      else toast(rec ? t('accounts.refreshOk', { account: label(rec) }) : t('accounts.refreshAllDone', { n: r.read ?? 0 }));
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      invalidate('/api/accounts');
      setBusy(false);
    }
  };
  return { busy, run };
}

function agyProblem(agy: AccountsResponse['agy'], t: I18n['t']) {
  if (!agy.found) return t('accounts.agyMissing');
  if (!agy.version) return t('accounts.rErr_cli_version');
  return t('accounts.agyOutdated', { version: agy.version });
}

/** Reads one saved account's quota now, through agy. */
export function RefreshQuotaButton({ rec, data }: { rec: AccountRecord; data: AccountsResponse }) {
  const { t } = useI18n();
  const { busy, run } = useQuotaRefresh(rec);
  if (!data.vault.supported || !data.vault.saved.includes(rec.id) || rec.id === data.current?.id) return null;
  const { agy } = data;
  const loading = busy || agy.running === rec.id;
  let title = t('accounts.refreshQuota');
  if (loading) title = t('common.loading');
  else if (agy.running) title = t('accounts.rErr_busy');
  else if (!agy.supported) title = `${agyProblem(agy, t)} · ${t('common.retry')}`;
  return <Button size="sm" variant="ghost" iconOnly icon={RefreshCw} loading={loading} disabled={!!agy.running} aria-label={t('accounts.refreshQuota')} title={title} onClick={() => void run()} />;
}

export function AgyNotice({ agy }: { agy: AccountsResponse['agy'] }) {
  const { t } = useI18n();
  if (agy.supported) return null;
  return (
    <p className="callout callout--warn">
      {agyProblem(agy, t)}
      <a className="inline-link" href="https://antigravity.google/docs/getting-started/?tab=cli" target="_blank" rel="noreferrer noopener">
        Antigravity CLI (agy ≥ 1.5.22) <ExternalLink aria-hidden size={14} />
      </a>
    </p>
  );
}

/** The signed-in account runs low and a saved one still has quota: one click over. */
export function SuggestionBanner({ data, onSwitch }: { data: AccountsResponse; onSwitch: (start: SwitchStart) => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const s = data.suggestion;
  const job = data.switchJob;
  if (!s || (job && ['starting', 'closing', 'swapping', 'verifying'].includes(job.state))) return null;
  const dismiss = async () => {
    await postJson('/api/accounts/suggestion/dismiss', {}).catch(() => {});
    invalidate('/api/accounts');
  };
  return (
    <div className="acct-banner span-12 is-warn" role="status">
      <Lightbulb className="acct-banner__icon" aria-hidden />
      <p>{t('accounts.suggestText', { group: s.groups.join(' · '), pct: fmt.pct(s.remaining, 0), account: s.toLabel, left: fmt.pct(s.candidateRemaining, 0) })}</p>
      <Button size="sm" icon={ArrowLeftRight} onClick={() => onSwitch(s.to)}>
        {t('accounts.suggestSwitch', { account: s.toLabel })}
      </Button>
      <Button size="sm" variant="ghost" iconOnly icon={X} aria-label={t('accounts.s_dismiss')} title={t('accounts.s_dismiss')} onClick={() => void dismiss()} />
    </div>
  );
}

/** Background readings of saved accounts through agy, and what to do when the signed-in one runs low. */
export function AutomationCard({ data }: { data: AccountsResponse }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(60_000);
  const { settings, update } = usePrefs();
  const { busy, run: refreshAll } = useQuotaRefresh();
  if (!data.vault.supported) return null;
  const save = (patch: Parameters<typeof update>[0]) => void update(patch).catch(() => {});
  const { agy } = data;
  const others = data.vault.saved.filter((id) => id !== data.current?.id).length;
  const minutes = (n: number) => (n < 60 ? t('accounts.everyMin', { n }) : t('accounts.everyHour', { n: n / 60 }));
  return (
    <Card
      title={t('accounts.autoTitle')}
      icon={CloudCog}
      className="span-12"
      actions={
        agy.supported ? (
          <Badge tone="ok" icon={Terminal}>
            agy {agy.version}
          </Badge>
        ) : (
          <Badge tone="warn" icon={Terminal}>
            {agyProblem(agy, t)}
          </Badge>
        )
      }
    >
      <p className="subtle acct-known__note">{t('accounts.autoNote')}</p>
      <Field id="accountRefresh" label={t('accounts.bgRefresh')} hint={t('accounts.bgRefreshHint')}>
        <Segmented<'on' | 'off'>
          value={settings.accountRefresh.enabled ? 'on' : 'off'}
          onChange={(v) => save({ accountRefresh: { ...settings.accountRefresh, enabled: v === 'on' } })}
          label={t('accounts.bgRefresh')}
          options={[
            { value: 'on', label: t('native.on') },
            { value: 'off', label: t('native.off') },
          ]}
        />
      </Field>
      <Field id="accountRefreshInterval" label={t('accounts.bgInterval')} hint={agy.lastRunAt ? t('accounts.bgLastRun', { time: fmt.relative(agy.lastRunAt, now) }) : undefined}>
        <div className="acct-auto__row">
          <select className="select select--sm" value={settings.accountRefresh.intervalMin} disabled={!settings.accountRefresh.enabled} onChange={(e) => save({ accountRefresh: { ...settings.accountRefresh, intervalMin: Number(e.target.value) } })} aria-label={t('accounts.bgInterval')}>
            {ACCOUNT_REFRESH_INTERVALS.map((n) => (
              <option key={n} value={n}>
                {minutes(n)}
              </option>
            ))}
          </select>
          <Button size="sm" icon={RefreshCw} loading={busy || !!agy.running} disabled={!others} onClick={() => void refreshAll()}>
            {t('accounts.refreshAll')}
          </Button>
        </div>
      </Field>
      <Field id="accountAutoSwitch" label={t('accounts.autoMode')} hint={t('accounts.autoModeHint')}>
        <Segmented<'off' | 'suggest' | 'auto'>
          value={settings.accountAutoSwitch.mode}
          onChange={(mode) => save({ accountAutoSwitch: { ...settings.accountAutoSwitch, mode } })}
          label={t('accounts.autoMode')}
          options={[
            { value: 'off', label: t('accounts.autoOff') },
            { value: 'suggest', label: t('accounts.autoSuggest') },
            { value: 'auto', label: t('accounts.autoAuto') },
          ]}
        />
      </Field>
      <Field id="accountAutoSwitchThreshold" label={t('accounts.autoThreshold')} hint={t('accounts.autoThresholdHint')}>
        <select className="select select--sm" value={settings.accountAutoSwitch.threshold} disabled={settings.accountAutoSwitch.mode === 'off'} onChange={(e) => save({ accountAutoSwitch: { ...settings.accountAutoSwitch, threshold: Number(e.target.value) } })} aria-label={t('accounts.autoThreshold')}>
          {THRESHOLDS.map((n) => (
            <option key={n} value={n}>
              {fmt.pct(n, 0)}
            </option>
          ))}
        </select>
      </Field>
    </Card>
  );
}

type SshAction = 'sync' | 'restore' | 'stop';

/** Copies a saved sign-in to a machine the user reaches over ssh (Antigravity's Remote-SSH). */
export function SshCard({ data }: { data: AccountsResponse }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(60_000);
  const toast = useToast();
  const hosts = useResource<SshHostsInfo>(data.vault.supported ? '/api/ssh/hosts' : null, { maxAgeMs: 60_000 });
  const log = useResource<SshLogInfo>(data.vault.supported ? '/api/ssh/log' : null, { maxAgeMs: 10_000 });
  const [host, setHost] = useState('');
  const [account, setAccount] = useState('');
  const [alsoCli, setAlsoCli] = useState(true);
  const [ask, setAsk] = useState<SshAction | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data.vault.supported) return null;
  const byId = new Map(data.accounts.map((a) => [a.id, a]));
  const choices = [...new Set([...(data.current ? [data.current.id] : []), ...data.vault.saved])].filter((id) => byId.has(id));
  const pick = account || data.current?.id || choices[0] || '';
  const target = host.trim();
  const run = async () => {
    if (!ask) return;
    setBusy(true);
    try {
      if (ask === 'sync') {
        const r = await postJson<SshSyncReply>('/api/ssh/sync', { host: target, account: pick, alsoCli, confirm: true });
        toast(t(r.server === 'running' ? 'accounts.sshSyncedRestart' : 'accounts.sshSynced', { host: r.host, n: r.written.length }));
      } else if (ask === 'restore') {
        const r = await postJson<SshRestoreReply>('/api/ssh/restore', { host: target, confirm: true });
        toast(t('accounts.sshRestored', { host: r.host, n: r.restored.length }));
      } else {
        const r = await postJson<SshStopReply>('/api/ssh/stop-server', { host: target, confirm: true });
        toast(t('accounts.sshStopped', { host: r.host, n: r.stopped }));
      }
      setAsk(null);
    } catch (e) {
      toast(sshErrorText(e, t), 'bad');
    } finally {
      setBusy(false);
      void log.reload();
    }
  };
  const noSsh = hosts.data && !hosts.data.ssh;
  return (
    <Card title={t('accounts.sshTitle')} icon={Server} className="span-12">
      <p className="subtle acct-known__note">{t('accounts.sshNote')}</p>
      {hosts.loading && !hosts.data ? (
        <SkeletonRows rows={2} />
      ) : hosts.error && !hosts.data ? (
        <ErrorState error={hosts.error} onRetry={hosts.reload} compact />
      ) : noSsh ? (
        <p className="callout callout--warn">{t('accounts.sshMissing')}</p>
      ) : (
        <>
          <div className="acct-ssh">
            <label>
              <span>{t('accounts.sshHost')}</span>
              <input className="input input--sm" value={host} list="acct-ssh-hosts" placeholder={t('accounts.sshHostPlaceholder')} onChange={(e) => setHost(e.target.value)} spellCheck={false} autoCapitalize="off" />
              <datalist id="acct-ssh-hosts">
                {(hosts.data?.hosts ?? []).map((h) => (
                  <option key={h.alias} value={h.alias}>
                    {[h.user && `${h.user}@`, h.hostName ?? h.alias, h.port && `:${h.port}`].filter(Boolean).join('')}
                  </option>
                ))}
              </datalist>
            </label>
            <label>
              <span>{t('accounts.sshAccount')}</span>
              <select className="select select--sm" value={pick} onChange={(e) => setAccount(e.target.value)}>
                {choices.map((id) => (
                  <option key={id} value={id}>
                    {label(byId.get(id))}
                    {id === data.current?.id ? ` · ${t('accounts.thisAccount')}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="acct-ssh__check">
              <input type="checkbox" checked={alsoCli} onChange={(e) => setAlsoCli(e.target.checked)} />
              <span>{t('accounts.sshAlsoCli')}</span>
            </label>
            <div className="acct-ssh__act">
              <Button size="sm" variant="primary" icon={Server} disabled={!target || !pick} onClick={() => setAsk('sync')}>
                {t('accounts.sshSync')}
              </Button>
              <Button size="sm" variant="ghost" icon={RotateCcw} disabled={!target} onClick={() => setAsk('restore')}>
                {t('accounts.sshRestore')}
              </Button>
              <Button size="sm" variant="ghost" icon={Square} disabled={!target} onClick={() => setAsk('stop')}>
                {t('accounts.sshStop')}
              </Button>
            </div>
          </div>
          {!!log.data?.entries.length && (
            <ol className="acct-ev acct-ssh__log">
              {log.data.entries.slice(0, 8).map((e, i) => (
                <li key={`${e.at}-${i}`} className={e.ok ? '' : 'is-bad'}>
                  <time dateTime={e.at} title={fmt.dateTime(e.at)}>
                    {fmt.relative(e.at, now)}
                  </time>
                  <span>
                    {t(`accounts.sshLog_${e.op}` as MessageKey, { host: e.host, account: label(e.account ? byId.get(e.account) : undefined) || '—' })}
                    {!e.ok && e.code ? ` · ${(SSH_CODES as readonly string[]).includes(e.code) ? t(`accounts.sshErr_${e.code}` as MessageKey) : e.code}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      <ConfirmDialog
        open={!!ask}
        title={ask === 'sync' ? t('accounts.sshSync') : ask === 'restore' ? t('accounts.sshRestore') : t('accounts.sshStop')}
        confirmLabel={ask === 'sync' ? t('accounts.sshSync') : ask === 'restore' ? t('accounts.sshRestore') : t('accounts.sshStop')}
        cancelLabel={t('common.cancel')}
        danger={ask === 'stop'}
        busy={busy}
        onConfirm={() => void run()}
        onClose={() => setAsk(null)}
      >
        <p>{ask === 'sync' ? t('accounts.sshSyncBody', { host: target, account: label(byId.get(pick)) }) : ask === 'restore' ? t('accounts.sshRestoreBody', { host: target }) : t('accounts.sshStopBody', { host: target })}</p>
      </ConfirmDialog>
    </Card>
  );
}
