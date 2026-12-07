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
  // First read decides the pace; a running update polls every second.
  const probe = useResource<UpdateStatus>(UPDATE_KEY, { pollMs: 60_000, maxAgeMs: 30_000 });
  const busy = !!probe.data && BUSY_PHASES.includes(probe.data.phase);
  const fast = useResource<UpdateStatus>(busy ? UPDATE_KEY : null, { pollMs: 1000 });
  void fast;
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

/**
 * After the ZeroG service was asked to restart: wait until the server answers with the new
 * version (or answers again at all), then load the panel afresh from it.
 */
export async function waitForRestart(target: string | null, timeoutMs = 90_000, stop?: () => boolean): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  let wentAway = false;
  await new Promise((r) => setTimeout(r, 1200));
  while (Date.now() < until) {
    if (stop?.()) return false;
    try {
      const meta = await request<{ version?: string }>('/api/meta');
      if ((target && meta.version === target) || (!target && wentAway)) {
        if (!window.__ZEROG_MCP_APP__) window.location.reload();
        return true;
      }
    } catch {
      wentAway = true;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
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
