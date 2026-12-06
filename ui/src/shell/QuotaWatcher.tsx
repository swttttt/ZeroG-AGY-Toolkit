import { useEffect, useRef } from 'react';
import type { HostSnapshot } from '../../../src/shared/api';
import { useI18n } from '../i18n';
import { useFmt } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { quotaNotices, quotaSeen, type QuotaSeen } from '../../../src/shared/quota-notices';
import { useResource } from '../lib/resource';
import { navigate } from '../lib/router';
import { useToast } from '../lib/toast';

const POLL_MS = 60_000;

/**
 * Tells the user, while ZeroG is open, when a quota bucket drops to their
 * threshold or comes back after a reset. The first reading is a baseline and
 * never notifies; the values are the host's own fractions.
 */
export function QuotaWatcher() {
  const { t } = useI18n();
  const fmt = useFmt();
  const { settings } = usePrefs();
  const toast = useToast();
  const res = useResource<HostSnapshot>('/api/host', { pollMs: POLL_MS, maxAgeMs: POLL_MS });
  const seen = useRef<QuotaSeen | null>(null);
  const alerts = settings.quotaAlerts;

  useEffect(() => {
    if (!res.data) return;
    const next = quotaSeen(res.data);
    if (!next) return;
    const prev = seen.current;
    seen.current = next;
    for (const n of quotaNotices(prev, next, alerts)) {
      const window = n.window === '5h' ? t('dashboard.window5h') : n.window === 'weekly' ? t('dashboard.windowWeekly') : n.window;
      const action = { label: t('quota.open'), onClick: () => navigate('quota') };
      const params = { group: n.group, window, pct: fmt.pct(n.remaining, n.remaining < 0.1 ? 1 : 0) };
      if (n.kind === 'low') toast(t('quota.notifyLow', params), 'warn', action);
      else toast(t('quota.notifyRefilled', params), 'ok', action);
    }
  }, [res.data, alerts, t, fmt, toast]);

  return null;
}
