import type { AccountsResponse, NativeAccounts } from '../../shared/api.js';
import { HttpError } from '../http.js';
import type { NativeContext } from './types.js';

/** Saved sign-ins change only when the user saves, removes or switches: re-read every 15 s. */
const ACCOUNTS_MS = 15_000;

/** Switching accounts from the window: the accounts it offers, the pre-check, and starting a switch, all through the account routes. */
export function createAccounts(ctx: NativeContext) {
  const { api } = ctx;
  const { log } = ctx.deps;

  // Accounts with a saved sign-in, for the palette and the quota card. Only where switching works.
  let accountsCache: { at: number; value: Promise<NativeAccounts | null> } | null = null;
  const feed = (): Promise<NativeAccounts | null> => {
    if (accountsCache && Date.now() - accountsCache.at < ACCOUNTS_MS) return accountsCache.value;
    const value = api
      .accounts()
      .then((data): NativeAccounts | null => {
        if (!data?.vault.supported) return null;
        const saved = new Set(data.vault.saved);
        const cur = data.current?.id;
        const label = (a: AccountsResponse['accounts'][number]) => a.note?.trim() || a.masked;
        const curRec = data.accounts.find((a) => a.id === cur);
        const job = data.switchJob;
        return {
          ...(curRec ? { current: label(curRec) } : {}),
          others: data.accounts
            .filter((a) => a.id !== cur && saved.has(a.id))
            .map((a) => ({ id: a.id, label: label(a), ...(a.plan?.name ? { plan: a.plan.name } : {}), ...(a.quota ? { quota: a.quota } : {}) })),
          busy: !!job && ['starting', 'closing', 'swapping', 'verifying'].includes(job.state),
        };
      })
      .catch(() => null);
    accountsCache = { at: Date.now(), value };
    return value;
  };

  return {
    feed,
    /** How many conversations are running, for the window's switch dialog. */
    async check(): Promise<{ running: number }> {
      const data = await api.switchCheck();
      return { running: data?.running ?? 0 };
    },
    /** Starts a switch to a saved account, or adding one; a refusal comes back as its code for the window to say. */
    async switchTo(mode: 'add' | 'switch', to: string | undefined, force: boolean): Promise<{ ok: true } | { ok: false; code: string }> {
      try {
        // The window asked the user in its own dialog before sending this, running tasks included.
        await api.switchAccount(mode, to, force);
      } catch (error) {
        if (error instanceof HttpError && error.code) return { ok: false, code: error.code };
        throw error;
      }
      accountsCache = null;
      log.info('native', `account ${mode} started from the window`);
      return { ok: true };
    },
  };
}
