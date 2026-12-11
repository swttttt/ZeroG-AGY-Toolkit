// System notifications from Antigravity's window: quota running low or back, a full context, an
// account with room, a newer ZeroG.
import type { SystemNotice } from '../../shared/api.js';
import type { EnhanceCtx } from './feature.js';
import type { Quota } from './quota.js';

export function createNotices(ctx: EnhanceCtx, deps: Pick<Quota, 'windowName'>) {
  const { openZeroG, openConversation } = ctx;
  const { t, pct } = ctx.fmt;
  const { windowName } = deps;
  /**
   * Shown by Antigravity's own window, so they carry its name and icon and use
   * the permission it already has. A click brings the window back and, for a
   * conversation, opens it. Nothing else happens on a click.
   */
  function showNotices(list: SystemNotice[]): 'shown' | 'denied' | 'failed' {
    const N = (globalThis as { Notification?: typeof Notification }).Notification;
    if (typeof N !== 'function') return 'failed';
    if (N.permission !== 'granted') return 'denied';
    try {
      for (const n of list.slice(0, 4)) {
        let title: string;
        let body: string;
        let tag: string;
        let conv: string | null = null;
        let route: string | null = null;
        if (n.kind === 'quota-low' || n.kind === 'quota-recovered') {
          title = t(n.kind === 'quota-low' ? 'notifyQuotaLow' : 'notifyQuotaBack');
          body = t('notifyQuotaBody', { group: n.group, window: windowName(n.window), pct: pct(n.remaining) });
          tag = `zerog-quota-${n.group}-${n.window}`;
        } else if (n.kind === 'context') {
          title = t('notifyContext');
          body = t('notifyContextBody', { title: n.title, pct: pct(n.utilization) });
          tag = `zerog-context-${n.sessionId}`;
          conv = n.sessionId;
        } else if (n.kind === 'account-suggest') {
          title = t('notifyAccountSuggest');
          body = t('notifyAccountSuggestBody', { group: n.group, pct: pct(n.remaining), to: n.to });
          tag = 'zerog-account-suggest';
          route = 'accounts';
        } else if (n.kind === 'update') {
          title = t('notifyUpdate');
          body = t('notifyUpdateBody', { version: n.version });
          tag = `zerog-update-${n.version}`;
        } else {
          title = t('notifyTest');
          body = t('notifyTestBody');
          tag = 'zerog-test';
        }
        const note = new N(title, { body, tag });
        note.onclick = () => {
          window.focus();
          if (conv) openConversation(conv);
          if (route) void openZeroG(route);
          note.close();
        };
      }
      return 'shown';
    } catch {
      return 'failed';
    }
  }
  return showNotices;
}
