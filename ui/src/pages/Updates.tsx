import { ArrowUpCircle, CircleAlert, CircleCheck, CircleDashed, CircleX, Clock, Download, ExternalLink, History, Loader2, RefreshCw, RotateCcw, Settings2, ShieldCheck, SkipForward, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { UPDATE_INTERVALS, type UpdateChannel, type UpdateHistoryResponse, type UpdateImportance, type UpdateRelease, type UpdateSettings, type UpdateStatus, type UpdateStep } from '../../../src/shared/update';
import { ConfirmDialog } from '../components/dialog';
import { Field } from '../components/field';
import { EmptyState, ErrorState, SkeletonRows } from '../components/states';
import { Badge, Button, Card, Meter, Segmented } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { invalidate, useResource } from '../lib/resource';
import { href } from '../lib/router';
import { useToast } from '../lib/toast';
import { errorText, noteBlocks, PHASE_LABEL, STEP_LABEL, useUpdate, waitForRestart } from '../lib/update';
import { PageHeader } from '../shell/PageHeader';

const IMPORTANCE_TONE: Record<UpdateImportance, 'info' | 'warn' | 'bad'> = { normal: 'info', important: 'warn', critical: 'bad' };
const IMPORTANCE_LABEL: Record<UpdateImportance, MessageKey> = { normal: 'update.importanceNormal', important: 'update.importanceImportant', critical: 'update.importanceCritical' };

/** Release notes, rendered as text (never as HTML). */
export function ReleaseNotes({ notes, limit }: { notes: string; limit?: number }) {
  const { t } = useI18n();
  const blocks = noteBlocks(notes);
  if (!blocks.length) return <p className="upd-notes__empty">{t('update.notesEmpty')}</p>;
  const shown = limit ? blocks.slice(0, limit) : blocks;
  return (
    <div className="upd-notes">
      {shown.map((b, i) => (b.kind === 'h' ? <h4 key={i}>{b.text}</h4> : b.kind === 'li' ? <p key={i} className="upd-notes__li">{b.text}</p> : <p key={i}>{b.text}</p>))}
      {limit && blocks.length > limit && <p className="upd-notes__more">…</p>}
    </div>
  );
}

function StepIcon({ state }: { state: UpdateStep['state'] }) {
  if (state === 'done') return <CircleCheck className="upd-step__icon is-done" />;
  if (state === 'active') return <Loader2 className="upd-step__icon is-active spin" />;
  if (state === 'failed') return <CircleX className="upd-step__icon is-failed" />;
  return <CircleDashed className="upd-step__icon" />;
}

/** The six stages of an update with the real download figures under them. */
export function UpdateProgressView({ status }: { status: UpdateStatus }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const p = status.progress;
  const label = PHASE_LABEL[status.phase];
  return (
    <div className="upd-progress" aria-live="polite">
      {label && <div className="upd-progress__phase">{t(label)}</div>}
      {p && (
        <>
          <Meter value={p.total ? p.bytes / p.total : 0} label={t('update.stepDownload')} />
          <div className="upd-progress__nums num">
            <span>{p.total ? `${fmt.pct(p.bytes / p.total, 0)} · ` : ''}{t('update.progress', { done: fmt.bytes(p.bytes), total: p.total ? fmt.bytes(p.total) : '?' })}</span>
            {p.speed > 0 && <span>{t('update.speed', { speed: fmt.bytes(p.speed) })}</span>}
            {p.eta !== null && p.eta > 0 && <span>{t('update.eta', { time: fmt.duration(p.eta * 1000) })}</span>}
          </div>
        </>
      )}
      {status.steps.length > 0 && (
        <ol className="upd-steps">
          {status.steps.map((s) => (
            <li key={s.id} className={`upd-step is-${s.state}`}>
              <StepIcon state={s.state} />
              <span>{t(STEP_LABEL[s.id])}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function blockerText(r: UpdateRelease, status: UpdateStatus, t: ReturnType<typeof useI18n>['t']): string | null {
  if (r.blocker === 'no-package') return t('update.blockerPackage', { platform: status.platform.label });
  if (r.blocker === 'no-checksum') return t('update.blockerChecksum');
  if (r.blocker === 'no-signature') return t('update.blockerSignature');
  return null;
}

function applyBlockedText(status: UpdateStatus, t: ReturnType<typeof useI18n>['t']): string | null {
  if (status.applyBlocked === 'dev') return t('update.cannotApplyDev');
  if (status.applyBlocked === 'no-repo') return t('update.cannotApplyRepo');
  if (status.applyBlocked === 'unsupported') return t('update.cannotApplyPlatform', { platform: status.platform.label });
  return null;
}

/** "Restart the ZeroG service": waits for the new version and reloads the panel from it. */
export function useRestart() {
  const { t } = useI18n();
  const toast = useToast();
  const u = useUpdate();
  const [restarting, setRestarting] = useState(false);
  const run = async (target: string | null) => {
    setRestarting(true);
    try {
      const r = await u.restart();
      if (!r.ok) {
        toast(t('update.errorRestart', { message: r.error ?? '' }), 'bad');
        setRestarting(false);
        return;
      }
      if (!(await waitForRestart(target))) {
        toast(t('update.restartSlow'), 'warn');
        setRestarting(false);
      }
    } catch {
      // The service went away while answering: that is the restart itself.
      if (!(await waitForRestart(target))) {
        toast(t('update.restartSlow'), 'warn');
        setRestarting(false);
      }
    }
  };
  return { restarting, run };
}

/** Current state, the release on offer and every action on it. */
export function UpdateStatusCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const toast = useToast();
  const u = useUpdate();
  const restart = useRestart();
  const [checking, setChecking] = useState(false);
  const [confirmRollback, setConfirmRollback] = useState(false);
  const s = u.status;
  if (u.error && !s) return <ErrorState error={u.error} onRetry={u.reload} />;
  if (!s) return <Card title={t('update.title')} icon={ArrowUpCircle}><SkeletonRows rows={4} /></Card>;

  const r = s.available;
  const blocked = applyBlockedText(s, t);
  const check = async () => {
    setChecking(true);
    try {
      const next = await u.check();
      if (!next.available && !next.lastCheckError) toast(t('update.upToDate'), 'ok');
      invalidate('/api/update/history');
    } catch (error) {
      toast((error as Error).message, 'bad');
    } finally {
      setChecking(false);
    }
  };
  const act = (fn: () => Promise<unknown>) => () => void fn().catch((error: Error) => toast(error.message, 'bad'));
  const retryIn = s.nextCheckAt ? fmt.until(s.nextCheckAt, now) : '';
  const running = u.busy && s.phase !== 'checking';

  return (
    <Card
      id="updateStatus"
      title={t('update.title')}
      icon={ArrowUpCircle}
      actions={
        <Button size="sm" icon={RefreshCw} loading={checking || s.phase === 'checking'} disabled={!s.repo || running} onClick={() => void check()}>
          {t('update.checkNow')}
        </Button>
      }
    >
      <dl className="kv kv--wide upd-kv">
        <div className="kv__row">
          <dt>{t('update.current')}</dt>
          <dd className="mono">v{s.current}</dd>
        </div>
        <div className="kv__row">
          <dt>{t('update.channel')}</dt>
          <dd>{s.channel === 'beta' ? t('update.channelBeta') : t('update.channelStable')}</dd>
        </div>
        <div className="kv__row">
          <dt>{t('update.lastCheck')}</dt>
          <dd>{s.lastCheckAt ? fmt.relative(s.lastCheckAt, now) : t('update.never')}</dd>
        </div>
        {s.nextCheckAt && (
          <div className="kv__row">
            <dt>{t('update.nextCheck')}</dt>
            <dd>{fmt.until(s.nextCheckAt, now)}</dd>
          </div>
        )}
      </dl>

      {blocked && (
        <div className="callout callout--warn upd-gap">
          <TriangleAlert />
          <p>{blocked}</p>
        </div>
      )}
      {s.lastCheckError && !s.error && (
        <div className="callout callout--warn upd-gap">
          <CircleAlert />
          <p>{errorText(s.lastCheckError, t, retryIn)}</p>
        </div>
      )}

      {/* Switched and waiting for the restart */}
      {s.phase === 'ready' && s.ready && (
        <div className="upd-state upd-state--ok upd-gap">
          <CircleCheck />
          <div>
            <h3>{t('update.readyTitle')}</h3>
            <p>{t('update.readyDesc', { version: s.ready.version })}</p>
            <p className="upd-muted">{t('update.readyLater')}</p>
            <div className="upd-actions">
              <Button variant="primary" icon={RefreshCw} loading={restart.restarting} onClick={() => void restart.run(s.ready!.version)}>
                {t('update.restartNow')}
              </Button>
            </div>
            {restart.restarting && <p className="upd-muted">{t('update.restarting')}</p>}
          </div>
        </div>
      )}

      {/* Failed */}
      {s.phase === 'failed' && s.error && (
        <div className="upd-state upd-state--bad upd-gap">
          <CircleX />
          <div>
            <h3>{t('update.failedTitle')}</h3>
            <p>{s.error.step ? t('update.failedAt', { step: t(STEP_LABEL[s.error.step]), message: errorText(s.error, t, retryIn) }) : errorText(s.error, t, retryIn)}</p>
            <p className="upd-muted">{s.error.rolledBack ? t('update.failedRolledBack') : t('update.failedSafe')}</p>
            <details className="upd-detail">
              <summary>{t('update.detail')}</summary>
              <code>{s.error.code}: {s.error.message}</code>
            </details>
            <div className="upd-actions">
              {r?.installable && s.canApply && (
                <Button variant="primary" icon={RotateCcw} onClick={act(async () => (await u.ack(s.notice?.id ?? 'failure'), await u.start()))}>
                  {t('update.retry')}
                </Button>
              )}
              <Button variant="ghost" onClick={act(() => u.ack(s.notice?.id ?? 'failure'))}>
                {t('update.dismiss')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Running */}
      {running && (
        <div className="upd-gap">
          <UpdateProgressView status={s} />
          {(s.phase === 'downloading' || s.phase === 'verifying') && (
            <div className="upd-actions">
              <Button size="sm" variant="ghost" onClick={act(u.cancel)}>
                {t('update.cancel')}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Nothing new */}
      {!r && !running && s.phase !== 'ready' && s.phase !== 'failed' && s.lastCheckAt && !s.lastCheckError && (
        <div className="upd-state upd-state--ok upd-gap">
          <CircleCheck />
          <div>
            <h3>{t('update.upToDate')}</h3>
            <p>{t('update.upToDateDesc', { version: s.current, channel: s.channel === 'beta' ? t('update.channelBeta') : t('update.channelStable') })}</p>
          </div>
        </div>
      )}

      {/* A release on offer */}
      {r && !running && s.phase !== 'ready' && (
        <div className="upd-release upd-gap" id="release">
          <div className="upd-release__head">
            <div>
              <div className="upd-release__eyebrow">{t('update.newVersion')}</div>
              <h3 className="upd-release__title">{t('update.newVersionLine', { version: r.version })}</h3>
            </div>
            <div className="upd-release__badges">
              {r.channel === 'beta' && <Badge tone="accent">{t('update.channelBeta')}</Badge>}
              <Badge tone={IMPORTANCE_TONE[r.importance]}>{t(IMPORTANCE_LABEL[r.importance])}</Badge>
            </div>
          </div>
          <dl className="kv kv--wide">
            <div className="kv__row">
              <dt>{t('update.current')} → {t('update.latest')}</dt>
              <dd className="mono">
                v{s.current} → v{r.version}
              </dd>
            </div>
            {r.publishedAt && (
              <div className="kv__row">
                <dt>{t('update.releaseDate')}</dt>
                <dd>{fmt.dateTime(r.publishedAt)}</dd>
              </div>
            )}
            {r.size !== null && (
              <div className="kv__row">
                <dt>{t('update.size')}</dt>
                <dd className="num">{fmt.bytes(r.size)}</dd>
              </div>
            )}
            <div className="kv__row">
              <dt>{t('update.verify')}</dt>
              <dd>
                <Badge tone={r.checksum ? 'ok' : 'bad'} icon={ShieldCheck}>
                  {r.signed && s.signing ? t('update.verifySigned') : r.checksum ? t('update.verifyChecksum') : t('update.verifyNone')}
                </Badge>
              </dd>
            </div>
          </dl>
          {r.failedBefore && (
            <div className="callout callout--warn upd-gap">
              <TriangleAlert />
              <p>{t('update.failedBefore')}</p>
            </div>
          )}
          {blockerText(r, s, t) && (
            <div className="callout callout--warn upd-gap">
              <TriangleAlert />
              <p>{blockerText(r, s, t)}</p>
            </div>
          )}
          {s.phase === 'downloaded' && <p className="upd-muted upd-gap">{t('update.downloaded')}</p>}
          <div className="upd-actions">
            {r.installable && s.canApply && (
              <Button variant="primary" icon={Download} onClick={act(u.start)}>
                {s.phase === 'downloaded' ? t('update.install') : t('update.updateNow')}
              </Button>
            )}
            {s.snoozed?.version !== r.version && (
              <Button icon={Clock} onClick={act(async () => (await u.snooze(r.version, 24), toast(t('update.snoozed', { time: fmt.duration(24 * 3_600_000) }), 'ok')))}>
                {t('update.later')}
              </Button>
            )}
            <Button variant="ghost" icon={SkipForward} onClick={act(async () => (await u.skip(r.version), toast(t('update.skipped', { version: r.version }), 'ok')))}>
              {t('update.skip')}
            </Button>
            <a className="btn btn--ghost" href={r.url} target="_blank" rel="noreferrer noopener">
              <ExternalLink />
              {t('update.openOnGithub')}
            </a>
          </div>
          <div className="upd-release__notes">
            <h4 className="upd-release__notes-title">{t('update.notes')}</h4>
            <ReleaseNotes notes={r.notes} />
          </div>
        </div>
      )}

      {s.rollbackTo && !running && (
        <div className="upd-rollback upd-gap">
          <p className="upd-muted">{t('update.rollbackHint')}</p>
          <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setConfirmRollback(true)}>
            {t('update.rollback', { version: s.rollbackTo })}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirmRollback}
        title={t('update.rollback', { version: s.rollbackTo ?? '' })}
        confirmLabel={t('update.rollback', { version: s.rollbackTo ?? '' })}
        cancelLabel={t('common.cancel')}
        onClose={() => setConfirmRollback(false)}
        onConfirm={() => {
          const to = s.rollbackTo;
          setConfirmRollback(false);
          toast(t('update.rollbackStarted', { version: to ?? '' }), 'ok');
          void u
            .rollback()
            .then(() => waitForRestart(to))
            .catch(() => waitForRestart(to));
        }}
      >
        <p>{t('update.rollbackConfirm', { version: s.rollbackTo ?? '' })}</p>
      </ConfirmDialog>
    </Card>
  );
}

const RESULT_TONE: Record<string, 'ok' | 'bad' | 'warn' | 'info'> = { success: 'ok', failed: 'bad', 'rolled-back': 'warn', cancelled: 'info', pending: 'info' };
const RESULT_ICON: Record<string, LucideIcon> = { success: CircleCheck, failed: CircleX, 'rolled-back': RotateCcw, cancelled: CircleDashed, pending: Loader2 };

export function UpdateHistoryCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const h = useResource<UpdateHistoryResponse>('/api/update/history', { pollMs: 30_000 });
  return (
    <Card id="updateHistory" title={t('update.history')} icon={History} className="mt">
      {h.error && !h.data ? (
        <ErrorState error={h.error} onRetry={h.reload} />
      ) : !h.data ? (
        <SkeletonRows rows={3} />
      ) : !h.data.entries.length ? (
        <EmptyState title={t('update.historyEmpty')} />
      ) : (
        <div className="table-wrap">
          <table className="table upd-history">
            <thead>
              <tr>
                <th>{t('update.historyWhen')}</th>
                <th>{t('update.historyVersions')}</th>
                <th>{t('update.historySource')}</th>
                <th>{t('update.historyResult')}</th>
                <th>{t('update.historyCheck')}</th>
              </tr>
            </thead>
            <tbody>
              {h.data.entries.map((e) => {
                const Icon = RESULT_ICON[e.result] ?? CircleDashed;
                return (
                  <tr key={e.id}>
                    <td className="num">{fmt.dateTime(e.at)}</td>
                    <td className="mono">
                      {e.from ? `v${e.from} → ` : ''}v{e.to}
                    </td>
                    <td>{t(`update.source_${e.source}` as MessageKey)}</td>
                    <td>
                      <Badge tone={RESULT_TONE[e.result]} icon={Icon} title={e.error}>
                        {t(`update.result_${e.result}` as MessageKey)}
                      </Badge>
                      {e.error && <div className="upd-history__error" title={e.error}>{e.error}</div>}
                    </td>
                    <td>
                      {e.checksum === 'ok' ? t('update.checkOk') : e.checksum === 'failed' ? t('update.checkFailed') : t('update.checkSkipped')}
                      {e.signature === 'ok' && ` · ${t('update.signedOk')}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** Every update setting, saved with the rest of ZeroG's settings. */
export function UpdateSettingsCard() {
  const { t } = useI18n();
  const { settings, update, loaded } = usePrefs();
  const u = useUpdate();
  const us = settings.updates;
  const save = (patch: Partial<UpdateSettings>) => void update({ updates: { ...us, ...patch } }).catch(() => {});
  const interval = (h: number) => (h % 24 === 0 ? t('update.intervalDays', { n: h / 24 }) : t('update.intervalHours', { n: h }));
  const toggle = (key: 'autoCheck' | 'notifyBeforeDownload' | 'autoApply' | 'autoRollback', label: MessageKey, hint: MessageKey) => (
    <Field id={`updates.${key}`} label={t(label)} hint={t(hint)}>
      <Segmented<'on' | 'off'>
        value={us[key] ? 'on' : 'off'}
        onChange={(v) => loaded && save({ [key]: v === 'on' })}
        label={t(label)}
        options={[
          { value: 'on', label: t('native.on') },
          { value: 'off', label: t('native.off') },
        ]}
      />
    </Field>
  );
  const repo = u.status?.repo;
  return (
    <Card id="updateSettings" title={t('update.settingsTitle')} icon={Settings2} className="mt">
      {toggle('autoCheck', 'update.autoCheck', 'update.autoCheckHint')}
      <Field id="updates.channel" label={t('update.channel')} hint={t('update.channelHint')}>
        <Segmented<UpdateChannel>
          value={us.channel}
          onChange={(channel) => save({ channel })}
          label={t('update.channel')}
          options={[
            { value: 'stable', label: t('update.channelStable') },
            { value: 'beta', label: t('update.channelBeta') },
          ]}
        />
      </Field>
      <Field id="updates.intervalHours" label={t('update.interval')}>
        <select className="select" value={us.intervalHours} disabled={!loaded || !us.autoCheck} onChange={(e) => save({ intervalHours: Number(e.target.value) })} aria-label={t('update.interval')}>
          {UPDATE_INTERVALS.map((h) => (
            <option key={h} value={h}>
              {interval(h)}
            </option>
          ))}
        </select>
      </Field>
      {toggle('notifyBeforeDownload', 'update.notifyBeforeDownload', 'update.notifyBeforeDownloadHint')}
      {toggle('autoApply', 'update.autoApply', 'update.autoApplyHint')}
      {toggle('autoRollback', 'update.autoRollback', 'update.autoRollbackHint')}
      <div className="callout upd-gap">
        <ShieldCheck />
        <p>{t('update.security', { repo: repo ?? t('update.noRepo'), signed: u.status?.signing ? t('update.securitySigned') : '' })}</p>
      </div>
    </Card>
  );
}

/** One line for Settings → About and the settings section: where updates stand, with a way to the center. */
export function UpdateSummary() {
  const { t } = useI18n();
  const u = useUpdate();
  const s = u.status;
  if (!s) return <span className="upd-muted">—</span>;
  return (
    <span className="upd-summary">
      {s.available ? <Badge tone="accent">{t('update.aboutAvailable', { version: s.available.version })}</Badge> : s.phase === 'ready' ? <Badge tone="ok">{t('update.readyTitle')}</Badge> : s.lastCheckAt ? <Badge tone="ok">{t('update.aboutUpToDate')}</Badge> : null}
      <a className="inline-link" href={href('updates')}>
        {t('update.openCenter')}
      </a>
    </span>
  );
}

export function UpdatesPage() {
  const { t } = useI18n();
  const u = useUpdate();
  return (
    <div className="page">
      <PageHeader title={t('update.title')} subtitle={t('update.subtitle')} refreshing={u.loading} onRefresh={() => void u.reload()} />
      <div className="upd-page">
        <UpdateStatusCard />
        <UpdateSettingsCard />
        <UpdateHistoryCard />
      </div>
    </div>
  );
}
