import { useEffect, useMemo } from 'react';
import type { AccountsResponse } from '../../../src/shared/api';
import { useI18n } from '../i18n';
import { accountNotices, eventText, NOTICE_TONE } from '../lib/accounts';
import { useResource } from '../lib/resource';
import { navigate } from '../lib/router';
import { useToast } from '../lib/toast';

const KEY = '/api/accounts';
const SEEN_KEY = 'orbitx.accounts.seen';
const POLL_MS = 60_000;

function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

function writeSeen(at: string): void {
  try {
    localStorage.setItem(SEEN_KEY, at);
  } catch {
    // storage unavailable: notices may repeat, nothing worse
  }
}

/**
 * Tells the user about account changes ZeroG saw: a sign-in that expired or
 * came back, a switch, a sign-out, a plan change. Changes seen while the
 * panel was closed are reported when it opens (up to a day back).
 */
export function AccountWatcher() {
  const { t } = useI18n();
  const toast = useToast();
  const res = useResource<AccountsResponse>(KEY, { pollMs: POLL_MS, maxAgeMs: POLL_MS });
  const byId = useMemo(() => new Map((res.data?.accounts ?? []).map((a) => [a.id, a])), [res.data]);

  useEffect(() => {
    const data = res.data;
    if (!data) return;
    const newest = data.events[0]?.at;
    const seen = readSeen();
    for (const e of accountNotices(data.events, seen)) {
      toast(eventText(e, byId, t), NOTICE_TONE[e.kind], { label: t('accounts.open'), onClick: () => navigate('accounts') });
    }
    if (newest && (seen === null || newest > seen)) writeSeen(newest);
    else if (seen === null) writeSeen(new Date(0).toISOString());
  }, [res.data, byId, t, toast]);

  return null;
}
