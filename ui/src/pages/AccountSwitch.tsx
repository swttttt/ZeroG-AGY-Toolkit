import { ArrowRight, Check, CircleAlert, KeyRound, LoaderCircle, Plus, RotateCcw, ShieldAlert, X } from 'lucide-react';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { AccountRecord, AccountsResponse, AccountSwitchCheck, AccountSwitchJob } from '../../../src/shared/api';
import { ConfirmDialog, Dialog } from '../components/dialog';
import { SkeletonRows } from '../components/states';
import { Button } from '../components/ui';
import { useI18n } from '../i18n';
import { planLabel } from '../lib/accounts';
import { ApiError, postJson } from '../lib/api';
import { useFmt, useNow } from '../lib/hooks';
import { invalidate, useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

/**
 * One-click switching. Each account's Antigravity sign-in is kept in the Windows
 * Credential Manager (only when the user turns it on); a switch closes
 * Antigravity, puts the chosen sign-in in place and opens it again. ZeroG sees
 * which accounts are saved, never the sign-ins themselves.
 */

export const accountLabel = (rec: AccountRecord | undefined, fallback: string) => (rec ? rec.note || rec.masked : fallback);

/** A letter on a colour of its own per account: a stable, quiet way to tell accounts apart. */
export function AccountAvatar({ rec, size = 32 }: { rec: AccountRecord; size?: number }) {
  const letter = [...(rec.note || rec.masked).trim()][0]?.toUpperCase() ?? '?';
  const hue = parseInt(rec.id.slice(0, 4), 16) % 360;
  return (
    <span className="acct-av" aria-hidden style={{ '--h': hue, width: size, height: size, fontSize: Math.round(size * 0.44) } as CSSProperties}>
      {letter}
    </span>
  );
}

/** Lowest remaining quota at the account's last reading. */
export const lowestLeft = (rec: AccountRecord) => (rec.quota?.groups.length ? Math.min(...rec.quota.groups.map((g) => g.remaining)) : undefined);

function errorText(e: unknown) {
  return e instanceof ApiError ? e.message : String(e);
}

/** Turns one-click switching on for the signed-in account: its sign-in is copied into the Credential Manager. */
export function SaveSignInDialog({ open, rec, onClose }: { open: boolean; rec: AccountRecord | undefined; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!rec) return;
    setBusy(true);
    try {
      await postJson('/api/accounts/save', { id: rec.id, confirm: true });
      invalidate('/api/accounts');
      toast(t('accounts.saved'));
      onClose();
    } catch (e) {
      toast(t('accounts.saveFailed', { error: errorText(e) }), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog open={open} title={t('accounts.saveTitle')} confirmLabel={t('accounts.saveConfirm')} cancelLabel={t('common.cancel')} busy={busy} onConfirm={() => void save()} onClose={onClose}>
      <p>{t('accounts.saveBody', { account: accountLabel(rec, '') })}</p>
    </ConfirmDialog>
  );
}

export function UnsaveSignInDialog({ rec, onClose }: { rec: AccountRecord | null; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (!rec) return;
    setBusy(true);
    try {
      await postJson('/api/accounts/unsave', { id: rec.id, confirm: true });
      invalidate('/api/accounts');
      toast(t('accounts.unsaved'));
      onClose();
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog open={!!rec} title={t('accounts.unsaveTitle', { account: accountLabel(rec ?? undefined, '') })} confirmLabel={t('accounts.unsave')} cancelLabel={t('common.cancel')} danger busy={busy} onConfirm={() => void remove()} onClose={onClose}>
      <p>{t('accounts.unsaveBody')}</p>
    </ConfirmDialog>
  );
}

type Pick = { mode: 'switch'; to: string } | { mode: 'add' } | { mode: 'restore'; to: string | null };

/** Open the dialog on one account (confirm step), on adding an account, or on going back to the sign-in from before the last switch. */
export type SwitchStart = string | { restore: string | null } | { add: true } | null;

/**
 * Pick an account (or add one), then confirm: what happens, what it interrupts,
 * and that the way back is kept. `initial` jumps straight to confirming one account.
 */
export function SwitchDialog({ open, data, initial, onClose }: { open: boolean; data: AccountsResponse; initial?: SwitchStart; onClose: () => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(60_000);
  const toast = useToast();
  const [pick, setPick] = useState<Pick | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [accept, setAccept] = useState(false);
  const [acceptHost, setAcceptHost] = useState(false);
  const [busy, setBusy] = useState(false);
  const check = useResource<AccountSwitchCheck>(open && confirming ? '/api/accounts/switch-check' : null, { maxAgeMs: 0 });
  const saved = useMemo(() => new Set(data.vault.saved), [data.vault.saved]);
  const cur = data.current?.id ?? null;
  const byId = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: set up when the dialog opens or is aimed at another account, not on every accounts refresh
  useEffect(() => {
    if (!open) return;
    setAccept(false);
    setAcceptHost(false);
    setBusy(false);
    if (initial && typeof initial === 'object') {
      setPick('add' in initial ? { mode: 'add' } : { mode: 'restore', to: initial.restore });
      setConfirming(true);
    } else if (initial && initial !== cur && saved.has(initial)) {
      setPick({ mode: 'switch', to: initial });
      setConfirming(true);
    } else {
      setPick(null);
      setConfirming(false);
    }
  }, [open, initial]);

  const rows = useMemo(
    () =>
      [...data.accounts].sort((a, b) => {
        const rank = (r: AccountRecord) => (r.id === cur ? 0 : saved.has(r.id) ? 1 : 2);
        return rank(a) - rank(b) || b.lastSeen.localeCompare(a.lastSeen);
      }),
    [data.accounts, cur, saved],
  );
  const running = check.data?.tasks ?? [];
  // On an Antigravity version nobody has cleared for switching, the user allows it first.
  const host = check.data?.host;
  const hostBlocked = !!host && !host.allowed;
  const fromLabel = accountLabel(cur ? byId.get(cur) : undefined, t('accounts.thisAccount'));
  const target = pick && pick.mode !== 'add' && pick.to ? byId.get(pick.to) : undefined;

  const go = async () => {
    if (!pick) return;
    setBusy(true);
    try {
      await postJson('/api/accounts/switch', { mode: pick.mode, ...(pick.mode === 'switch' ? { to: pick.to } : {}), confirm: true, force: running.length > 0 && accept, allowHost: hostBlocked && acceptHost });
      invalidate('/api/accounts');
      toast(t('accounts.started'));
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'tasks_running') {
        // A task started after the dialog opened: show it and ask again.
        setAccept(false);
        void check.reload();
      }
      if (e instanceof ApiError && e.code === 'host_unverified') {
        // Antigravity changed version after the dialog opened: show that and ask again.
        setAcceptHost(false);
        void check.reload();
      }
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  if (confirming && pick) {
    const add = pick.mode === 'add';
    const back = pick.mode === 'restore';
    const toLabel = accountLabel(target, t('accounts.otherAccount'));
    return (
      <ConfirmDialog
        open={open}
        title={add ? t('accounts.confirmAddTitle') : back ? t('accounts.confirmBackTitle', { account: toLabel }) : t('accounts.confirmTitle', { account: toLabel })}
        confirmLabel={add ? t('accounts.confirmAddGo') : t('accounts.confirmGo')}
        cancelLabel={initial ? t('common.cancel') : t('accounts.back')}
        danger={running.length > 0 || hostBlocked}
        busy={busy}
        confirmDisabled={check.loading || (running.length > 0 && !accept) || (hostBlocked && !acceptHost)}
        onConfirm={() => void go()}
        onClose={() => (initial ? onClose() : setConfirming(false))}
      >
        {target && cur && byId.get(cur) && (
          <div className="acct-hop" aria-hidden>
            <span className="acct-hop__who">
              <AccountAvatar rec={byId.get(cur)!} size={24} />
              <span>{fromLabel}</span>
            </span>
            <ArrowRight className="acct-hop__arrow" />
            <span className="acct-hop__who is-to">
              <AccountAvatar rec={target} size={24} />
              <span>{accountLabel(target, '')}</span>
            </span>
          </div>
        )}
        <ul className="acct-steps">
          <li>{t('accounts.confirmRestart')}</li>
          {back ? <li>{t('accounts.confirmBack')}</li> : cur && <li>{t('accounts.confirmKeep', { account: fromLabel })}</li>}
          {add && <li>{t('accounts.confirmAdd')}</li>}
        </ul>
        {!check.loading && hostBlocked && (
          <>
            <div className="callout callout--warn">
              <ShieldAlert />
              <p>{host.version ? t('accounts.confirmHost', { version: host.version }) : t('accounts.confirmHostUnknown')}</p>
            </div>
            <label className="check">
              <input type="checkbox" checked={acceptHost} onChange={(e) => setAcceptHost(e.target.checked)} disabled={busy} />
              <span>{t('accounts.confirmHostAccept')}</span>
            </label>
          </>
        )}
        {check.loading ? (
          <SkeletonRows rows={1} />
        ) : running.length > 0 ? (
          <>
            <div className="callout callout--warn">
              <ShieldAlert />
              <p>{t('accounts.confirmRunning', { n: check.data?.running ?? running.length })}</p>
            </div>
            <ul className="native-running">
              {running.slice(0, 5).map((x) => (
                <li key={x.id} className="truncate">
                  {x.title}
                </li>
              ))}
            </ul>
            <label className="check">
              <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} disabled={busy} />
              <span>{t('accounts.confirmAccept')}</span>
            </label>
          </>
        ) : null}
      </ConfirmDialog>
    );
  }

  return (
    <Dialog
      open={open}
      title={t('accounts.pickTitle')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!pick} onClick={() => setConfirming(true)}>
            {t('accounts.pickNext')}
          </Button>
        </>
      }
    >
      <p className="subtle acct-pick__hint">{t('accounts.pickHint')}</p>
      <div className="acct-pick" role="radiogroup" aria-label={t('accounts.pickTitle')}>
        {rows.map((r) => {
          const isCur = r.id === cur;
          const ready = saved.has(r.id);
          const chosen = pick?.mode === 'switch' && pick.to === r.id;
          const left = lowestLeft(r);
          const plan = planLabel(r.plan);
          return (
            <button
              key={r.id}
              type="button"
              role="radio"
              aria-checked={chosen}
              className={`acct-pick__row${chosen ? ' is-chosen' : ''}${isCur ? ' is-current' : ''}`}
              disabled={isCur || !ready}
              title={!isCur && !ready ? t('accounts.pickNeedsLoginHint') : undefined}
              onClick={() => setPick({ mode: 'switch', to: r.id })}
              onDoubleClick={() => {
                if (isCur || !ready) return;
                setPick({ mode: 'switch', to: r.id });
                setConfirming(true);
              }}
            >
              <AccountAvatar rec={r} />
              <span className="acct-pick__who">
                <span className="acct-pick__name">{accountLabel(r, '')}</span>
                <span className="acct-pick__sub">{[r.note ? r.masked : '', plan ?? '', isCur ? '' : t('accounts.pickLastUsed', { time: fmt.relative(r.lastSeen, now) })].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="acct-pick__side">
                {isCur ? (
                  <span className="acct-pick__tag is-current">{t('accounts.pickCurrent')}</span>
                ) : !ready ? (
                  <span className="acct-pick__tag">{t('accounts.pickNeedsLogin')}</span>
                ) : left !== undefined ? (
                  <span className={`acct-pick__left${left <= 0.05 ? ' is-bad' : left <= 0.2 ? ' is-warn' : ''}`} title={r.quota ? t('accounts.pickLeftAt', { time: fmt.relative(r.quota.at, now) }) : undefined}>
                    {t('accounts.pickLeft', { pct: fmt.pct(left, 0) })}
                  </span>
                ) : null}
                {chosen ? <Check className="acct-pick__check" aria-hidden /> : <span className="acct-pick__dot" aria-hidden />}
              </span>
            </button>
          );
        })}
        <button type="button" role="radio" aria-checked={pick?.mode === 'add'} className={`acct-pick__row is-add${pick?.mode === 'add' ? ' is-chosen' : ''}`} onClick={() => setPick({ mode: 'add' })}>
          <span className="acct-av acct-av--add" aria-hidden>
            <Plus />
          </span>
          <span className="acct-pick__who">
            <span className="acct-pick__name">{t('accounts.pickAdd')}</span>
            <span className="acct-pick__sub">{t('accounts.pickAddSub')}</span>
          </span>
          <span className="acct-pick__side">{pick?.mode === 'add' ? <Check className="acct-pick__check" aria-hidden /> : <span className="acct-pick__dot" aria-hidden />}</span>
        </button>
      </div>
      <p className="subtle acct-pick__foot">
        <KeyRound aria-hidden />
        {t('accounts.pickFoot')}
      </p>
    </Dialog>
  );
}

const LIVE = new Set<AccountSwitchJob['state']>(['starting', 'closing', 'swapping', 'verifying']);
const SHOW_MS = 15 * 60_000;

/** The last switch, while it runs and for a while after: what happened and the way back. */
export function SwitchBanner({ data, onSwitch }: { data: AccountsResponse; onSwitch: (start: SwitchStart) => void }) {
  const { t } = useI18n();
  const now = useNow(5_000);
  const [hidden, setHidden] = useState<string | null>(null);
  const job = data.switchJob;
  if (!job || hidden === job.id) return null;
  const live = LIVE.has(job.state);
  if (!live && (!job.finishedAt || now - Date.parse(job.finishedAt) > SHOW_MS)) return null;
  const byId = new Map(data.accounts.map((a) => [a.id, a]));
  const to = accountLabel(job.to ? byId.get(job.to) : undefined, t('accounts.otherAccount'));
  const from = accountLabel(job.from ? byId.get(job.from) : undefined, t('accounts.otherAccount'));
  const fromSaved = !!job.from && data.vault.saved.includes(job.from) && data.current?.id !== job.from;

  let tone: 'live' | 'ok' | 'warn' | 'bad' = 'live';
  let text = '';
  let action: { label: string; start: SwitchStart } | null = null;
  if (live) {
    text = job.state === 'verifying' ? (job.mode === 'add' ? t('accounts.s_waitingAdd') : t('accounts.s_verifying')) : job.mode === 'add' ? t('accounts.s_progressAdd') : t('accounts.s_progress', { account: to });
  } else if (job.state === 'done') {
    tone = 'ok';
    text = job.mode === 'add' ? (job.reason === 'same-account' ? t('accounts.s_doneSame', { account: to }) : t('accounts.s_doneAdd', { account: to })) : t('accounts.s_done', { account: to });
    if (fromSaved && job.reason !== 'same-account') action = { label: t('accounts.s_back', { account: from }), start: job.from };
  } else if (job.state === 'aborted') {
    tone = 'warn';
    text = t('accounts.s_aborted');
  } else if (job.state === 'failed') {
    tone = 'bad';
    text = job.reason === 'not-started' || job.reason === 'no-launch' ? t('accounts.s_notStarted') : job.rolledBack ? t('accounts.s_failed', { account: to }) : t('accounts.s_failedNoRollback', { account: to });
  } else {
    tone = 'warn';
    text = job.state === 'expired' ? t('accounts.s_expired') : job.reason === 'signed-out' ? t('accounts.s_mismatchOut', { account: to }) : t('accounts.s_mismatch', { account: to });
    if (data.vault.backup && job.from && data.current?.id !== job.from) action = { label: t('accounts.s_restore', { account: from }), start: { restore: job.from } };
  }

  const Icon = live ? LoaderCircle : tone === 'ok' ? Check : tone === 'bad' ? CircleAlert : RotateCcw;
  return (
    <div className={`acct-banner span-12 is-${tone}`} role="status" aria-live="polite">
      <Icon className={live ? 'acct-banner__icon spin' : 'acct-banner__icon'} aria-hidden />
      <p>{text}</p>
      {action && (
        <Button size="sm" variant={tone === 'ok' ? 'ghost' : 'default'} onClick={() => onSwitch(action!.start)}>
          {action.label}
        </Button>
      )}
      {!live && <Button size="sm" variant="ghost" iconOnly icon={X} aria-label={t('accounts.s_dismiss')} title={t('accounts.s_dismiss')} onClick={() => setHidden(job.id)} />}
    </div>
  );
}
