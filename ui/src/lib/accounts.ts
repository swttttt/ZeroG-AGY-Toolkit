import type { AccountEvent, AccountRecord } from '../../../src/shared/api';
import type { I18n } from '../i18n';

/** "Pro · Google AI Pro", without repeating a name the host gives twice. */
export function planLabel(p: AccountRecord['plan']): string | null {
  if (!p) return null;
  const parts = [p.name, p.tier].filter((x): x is string => !!x);
  const uniq = parts.filter((x, i) => parts.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  return uniq.length ? uniq.join(' · ') : (p.teamsTier?.replace(/^TEAMS_TIER_/, '') ?? null);
}

function accountName(id: string | undefined, byId: Map<string, AccountRecord>, t: I18n['t']): string {
  const r = id ? byId.get(id) : undefined;
  if (!r) return t('accounts.removedAccount');
  return r.note ? t('accounts.noteAndAddress', { note: r.note, address: r.masked }) : r.masked;
}

export function eventText(e: AccountEvent, byId: Map<string, AccountRecord>, t: I18n['t']): string {
  const account = accountName(e.account, byId, t);
  switch (e.kind) {
    case 'switched':
      return t('accounts.e_switched', { account, from: accountName(e.detail, byId, t) });
    case 'plan-changed':
      return t('accounts.e_planChanged', { account, from: e.detail ?? '—', to: planLabel(byId.get(e.account ?? '')?.plan) ?? '—' });
    case 'quota-empty':
      return t('accounts.e_quotaEmpty', { account, group: e.detail ?? '' });
    case 'quota-back':
      return t('accounts.e_quotaBack', { account, group: e.detail ?? '' });
    case 'first-seen':
      return t('accounts.e_firstSeen', { account });
    case 'signed-in':
      return t('accounts.e_signedIn', { account });
    case 'signed-out':
      return t('accounts.e_signedOut', { account });
    case 'auth-lost':
      return t('accounts.e_authLost', { account });
    case 'auth-restored':
      return t('accounts.e_authRestored', { account });
  }
}

export const eventTone = (k: AccountEvent['kind']): 'ok' | 'warn' | 'bad' | undefined =>
  k === 'auth-lost' || k === 'quota-empty' ? 'bad' : k === 'signed-out' || k === 'plan-changed' ? 'warn' : k === 'auth-restored' || k === 'quota-back' ? 'ok' : undefined;

// Quota has its own watcher; a first sighting is not news.
export const NOTICE_TONE: Partial<Record<AccountEvent['kind'], 'ok' | 'warn' | 'bad'>> = {
  'auth-lost': 'bad',
  'signed-out': 'warn',
  'plan-changed': 'warn',
  'auth-restored': 'ok',
  'signed-in': 'ok',
  switched: 'ok',
};
const NOTICE_MAX_AGE_MS = 24 * 3600_000;
const MAX_NOTICES = 3;

/**
 * Events newer than `seen` worth telling the user about, oldest first, at most
 * a day old and three at a time. Without `seen` there is no baseline yet, so none.
 */
export function accountNotices(events: AccountEvent[], seen: string | null, now = Date.now()): AccountEvent[] {
  if (seen === null) return [];
  return events
    .filter((e) => e.at > seen && NOTICE_TONE[e.kind] && now - Date.parse(e.at) <= NOTICE_MAX_AGE_MS)
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-MAX_NOTICES);
}
