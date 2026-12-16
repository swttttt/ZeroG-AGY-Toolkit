import type { AccountRecord, AccountSuggestion, Settings, SystemNotice } from '../shared/api.js';
import type { Logger } from './logger.js';
import type { AccountBook } from './store/accounts.js';

/**
 * When the signed-in account runs low, points at a saved account that still has quota in the same
 * groups: as a notification ("suggest"), or by switching to it when nothing is running ("auto").
 * Readings of other accounts come from the last time they were signed in or from a background reading. A window whose
 * reset time has passed counts as full again.
 */

/** A suggestion is made once per low spell; an automatic switch at most every 30 minutes. */
const AUTO_GAP_MS = 30 * 60_000;
/** A candidate has to be clearly better than the threshold, so accounts don't trade places. */
const MARGIN = 0.2;
/** Readings older than this are not trusted for an automatic switch (a suggestion still uses them). */
const AUTO_MAX_AGE_MS = 24 * 3600_000;
const DEAD = new Set(['invalid-grant', 'auth-required', 'verification-required', 'subscription-required', 'region', 'identity-mismatch', 'not-saved']);

export interface AutoSwitchDeps {
  accounts: AccountBook;
  settings: () => Settings;
  /** Ids with a saved sign-in. */
  saved: () => Promise<string[]>;
  /** Conversations still running in Antigravity. */
  running: () => Promise<number>;
  /** Starts the one-click switch; refuses (throws) when one is under way or tasks run. */
  start: (to: string) => Promise<unknown>;
  notify: (notice: SystemNotice) => Promise<unknown>;
  log: Logger;
  now?: () => number;
}

/** What is left of one group: the reading, or full when its reset time has passed. */
export function groupLeft(rec: AccountRecord, group: string, now: number): number | null {
  const g = rec.quota?.groups.find((x) => x.name === group);
  if (!g) return null;
  const windows = g.windows?.length ? g.windows : [{ remaining: g.remaining, ...(g.resetAt ? { resetAt: g.resetAt } : {}) }];
  let min = 1;
  for (const w of windows) {
    const reset = w.resetAt ? Date.parse(w.resetAt) : NaN;
    min = Math.min(min, Number.isFinite(reset) && reset <= now ? 1 : w.remaining);
  }
  return min;
}

/** The low groups of the signed-in account and the best saved account for them, if any. */
export function pickAccount(active: AccountRecord, others: readonly AccountRecord[], threshold: number, now: number, maxAgeMs = Infinity): AccountSuggestion | null {
  const low = (active.quota?.groups ?? []).filter((g) => (groupLeft(active, g.name, now) ?? 1) <= threshold).map((g) => g.name);
  if (!low.length) return null;
  let best: { rec: AccountRecord; left: number } | null = null;
  for (const rec of others) {
    if (rec.id === active.id || !rec.quota) continue;
    if (rec.refreshError && DEAD.has(rec.refreshError.code) && rec.refreshError.at >= rec.quota.at) continue;
    if (now - Date.parse(rec.quota.at) > maxAgeMs) continue;
    let left = 1;
    for (const name of low) left = Math.min(left, groupLeft(rec, name, now) ?? -1);
    if (left < Math.min(1, threshold + MARGIN)) continue;
    if (!best || left > best.left) best = { rec, left };
  }
  if (!best) return null;
  const lowest = Math.min(...low.map((n) => groupLeft(active, n, now) ?? 0));
  return { from: active.id, to: best.rec.id, toLabel: best.rec.note || best.rec.masked, groups: low, remaining: lowest, candidateRemaining: best.left, at: new Date(now).toISOString() };
}

export class AutoSwitch {
  private current: AccountSuggestion | null = null;
  /** The low spell already announced: the account and its low groups. */
  private spell = '';
  private lastAuto = 0;
  private checking = false;
  private readonly now: () => number;

  constructor(private readonly deps: AutoSwitchDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** The suggestion standing now, for the panel. */
  suggestion(): AccountSuggestion | null {
    return this.current;
  }

  /** Called after every new reading of the signed-in account or of a saved one. */
  async check(): Promise<AccountSuggestion | null> {
    if (this.checking) return this.current;
    this.checking = true;
    try {
      return await this.run();
    } catch (error) {
      this.deps.log.debug('accounts', `low-quota check skipped: ${(error as Error).message}`);
      return this.current;
    } finally {
      this.checking = false;
    }
  }

  private async run(): Promise<AccountSuggestion | null> {
    const { mode, threshold } = this.deps.settings().accountAutoSwitch;
    const activeId = this.deps.accounts.activeId;
    const list = this.deps.accounts.list();
    const active = list.find((a) => a.id === activeId);
    if (mode === 'off' || !active) return (this.current = null);
    const saved = new Set(await this.deps.saved());
    const others = list.filter((a) => saved.has(a.id) && a.id !== active.id);
    const now = this.now();
    const pick = pickAccount(active, others, threshold, now);
    if (!pick) {
      this.current = null;
      // Still low but nobody to switch to: keep the spell, so a later candidate is announced once.
      const stillLow = (active.quota?.groups ?? []).some((g) => (groupLeft(active, g.name, now) ?? 1) <= threshold);
      if (!stillLow) this.spell = '';
      return null;
    }
    this.current = pick;
    const spell = `${active.id}:${pick.groups.join(',')}`;
    if (mode === 'auto' && now - this.lastAuto > AUTO_GAP_MS) {
      const fresh = pickAccount(active, others, threshold, now, AUTO_MAX_AGE_MS);
      if (fresh && (await this.deps.running().catch(() => 1)) === 0) {
        this.lastAuto = now;
        try {
          await this.deps.start(fresh.to);
          this.spell = spell;
          this.deps.log.info('accounts', `quota low (${fresh.groups.join(', ')}): switching to ${fresh.to} automatically`);
          return fresh;
        } catch (error) {
          this.deps.log.info('accounts', `automatic switch not started: ${(error as Error).message}`);
        }
      }
    }
    if (spell !== this.spell) {
      this.spell = spell;
      this.deps.log.info('accounts', `quota low (${pick.groups.join(', ')}): suggesting ${pick.to}`);
      await this.deps.notify({ kind: 'account-suggest', to: pick.toLabel, group: pick.groups[0]!, remaining: pick.remaining }).catch(() => {});
    }
    return pick;
  }

  /** The user dismissed the suggestion: not shown again for this low spell. */
  dismiss(): void {
    this.current = null;
  }
}
