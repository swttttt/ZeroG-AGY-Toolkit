import { useCallback } from 'react';
import type { UpdateErrorInfo, UpdatePhase, UpdateStatus, UpdateStepId } from '../../../src/shared/update';
import type { MessageKey, Params } from '../i18n';
import { postJson, request } from './api';
import { primeResource, useResource } from './resource';

export const UPDATE_KEY = '/api/update';
export const BUSY_PHASES: readonly UpdatePhase[] = ['checking', 'downloading', 'verifying', 'backing-up', 'applying', 'validating', 'reloading', 'rolling-back'];

export const STEP_LABEL: Record<UpdateStepId, MessageKey> = {
  prepare: 'update.stepPrepare',
  download: 'update.stepDownload',
  verify: 'update.stepVerify',
  backup: 'update.stepBackup',
  apply: 'update.stepApply',
  validate: 'update.stepValidate',
};

export const PHASE_LABEL: Partial<Record<UpdatePhase, MessageKey>> = {
  checking: 'update.checking',
  downloading: 'update.phaseDownloading',
  verifying: 'update.phaseVerifying',
  'backing-up': 'update.phaseBackingUp',
  applying: 'update.phaseApplying',
  validating: 'update.phaseValidating',
  reloading: 'update.phaseReloading',
  'rolling-back': 'update.phaseRollingBack',
};

/** The update status, polled quickly while something runs and slowly otherwise. */
export function useUpdate() {
  // A running update polls every second, otherwise once a minute; every caller shares one timer.
  const probe = useResource<UpdateStatus>(UPDATE_KEY, { pollMs: (s) => (s && BUSY_PHASES.includes(s.phase) ? 1000 : 60_000), maxAgeMs: 30_000 });
  const busy = !!probe.data && BUSY_PHASES.includes(probe.data.phase);
  const act = useCallback(async (path: string, body: unknown = {}) => {
    const status = await postJson<UpdateStatus>(path, body);
    primeResource(UPDATE_KEY, status);
    return status;
  }, []);
  return {
    status: probe.data,
    error: probe.error,
    loading: probe.loading,
    reload: probe.reload,
    busy,
    check: () => act('/api/update/check'),
    start: () => act('/api/update/start'),
    cancel: () => act('/api/update/cancel'),
    snooze: (version: string, hours = 24) => act('/api/update/snooze', { version, hours }),
    skip: (version: string) => act('/api/update/skip', { version }),
    ack: (id: string) => act('/api/update/ack', { id }),
    rollback: () => act('/api/update/rollback'),
    restart: async () => {
      const r = await postJson<{ restart: { via: string; ok: boolean; error?: string }; status: UpdateStatus }>('/api/update/reload', {});
      primeResource(UPDATE_KEY, r.status);
      return r.restart;
    },
  };
}

/** A failure in the user's language; the technical message stays available as the detail. */
export function errorText(err: UpdateErrorInfo, t: (key: MessageKey, params?: Params) => string, retryIn = ''): string {
  switch (err.code) {
    case 'offline':
    case 'timeout':
    case 'stalled':
      return t('update.errorOffline');
    case 'rate_limited':
      return t('update.errorRateLimited', { time: retryIn });
    case 'not_found':
      return t('update.errorNotFound');
    case 'checksum':
    case 'size_mismatch':
      return t('update.errorChecksum');
    case 'signature':
      return t('update.errorSignature');
    case 'disk_space':
      return t('update.errorDiskSpace');
    case 'downgrade':
      return t('update.errorDowngrade');
    case 'bad_package':
    case 'too_large':
      return t('update.errorBadPackage');
    case 'in_use':
      return t('update.errorInUse');
    case 'restart':
      return t('update.errorRestart', { message: err.message });
    default:
      return t('update.errorGeneric', { message: err.message });
  }
}

/** How often the wait for a restart asks whether the service is back: every second on screen, rarely while the panel is hidden. */
export const RESTART_POLL_MS = 1000;
export const RESTART_POLL_HIDDEN_MS = 10_000;
/** Before the first question: the service that answers right away may still be the old one, about to go away. */
const RESTART_FIRST_MS = 1200;

interface RestartWait {
  target: string | null;
  until: number;
  stop?: () => boolean;
  /** The service failed to answer since this wait began. */
  wentAway: boolean;
  resolve: (back: boolean) => void;
}

const restartWaits = new Set<RestartWait>();
let restartPolling = false;

const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** The pause before the next question: a second, or up to RESTART_POLL_HIDDEN_MS while hidden (cut short when the panel shows again). */
function restartPause(): Promise<void> {
  if (!pageHidden()) return new Promise((r) => setTimeout(r, RESTART_POLL_MS));
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
      resolve();
    };
    const onShow = () => {
      if (!pageHidden()) done();
    };
    const timer = setTimeout(done, RESTART_POLL_HIDDEN_MS);
    document.addEventListener('visibilitychange', onShow);
  });
}

function endWait(w: RestartWait, back: boolean) {
  restartWaits.delete(w);
  w.resolve(back);
}

/** The one loop behind every waitForRestart(): asks /api/meta until no one waits any more. */
async function pollRestart(): Promise<void> {
  try {
    await new Promise((r) => setTimeout(r, RESTART_FIRST_MS));
    for (;;) {
      const now = Date.now();
      for (const w of [...restartWaits]) if (w.stop?.() || now >= w.until) endWait(w, false);
      // Returns in the same turn as this check (`finally` below): a wait that starts later starts a loop of its own.
      if (!restartWaits.size) return;
      let version: string | undefined;
      let answered = false;
      try {
        version = (await request<{ version?: string }>('/api/meta')).version;
        answered = true;
      } catch {
        for (const w of restartWaits) w.wentAway = true;
      }
      if (answered) {
        const back = [...restartWaits].filter((w) => (w.target ? version === w.target : w.wentAway));
        if (back.length && !window.__ZEROG_MCP_APP__) {
          // The page loads afresh from the new service: every wait is over.
          window.location.reload();
          for (const w of [...restartWaits]) endWait(w, true);
          return;
        }
        for (const w of back) endWait(w, true);
      }
      await restartPause();
    }
  } catch {
    // Nothing above is expected to throw; if something does, no wait is left hanging.
    for (const w of [...restartWaits]) endWait(w, false);
  } finally {
    restartPolling = false;
  }
}

/**
 * After the ZeroG service was asked to restart: wait until the server answers with the new
 * version (or, with no version to wait for, answers again after going away), then load the
 * panel afresh from it. True once it is back; false when it is not within `timeoutMs`, or
 * when `stop()` says to give up.
 *
 * Every caller (the update center, the notice card, a restart started from Antigravity's
 * window) shares one loop: the service is asked once a second however many wait, and only
 * every RESTART_POLL_HIDDEN_MS while the panel is hidden.
 */
export function waitForRestart(target: string | null, timeoutMs = 90_000, stop?: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    restartWaits.add({ target, until: Date.now() + timeoutMs, stop, wentAway: false, resolve });
    if (restartPolling) return;
    restartPolling = true;
    void pollRestart();
  });
}

/** Release notes as plain blocks: headings, list items and paragraphs, links reduced to their text. Never HTML. */
export function noteBlocks(markdown: string): { kind: 'h' | 'li' | 'p'; text: string }[] {
  const out: { kind: 'h' | 'li' | 'p'; text: string }[] = [];
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^importance\s*[:：]/i.test(line) || /^[-*_]{3,}$/.test(line)) continue;
    const text = (s: string) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1').trim();
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    const li = /^(?:[-*+]|\d+\.)\s+(.*)$/.exec(line);
    if (h) out.push({ kind: 'h', text: text(h[1]!) });
    else if (li) out.push({ kind: 'li', text: text(li[1]!) });
    else out.push({ kind: 'p', text: text(line) });
  }
  return out.filter((b) => b.text);
}
