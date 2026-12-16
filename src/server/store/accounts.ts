import { join } from 'node:path';
import { z } from 'zod';
import { localDay } from '../../core/usage.js';
import type { Account, AccountEvent, AccountQuotaSnap, AccountRecord, AuthStatus, QuotaGroup } from '../../shared/api.js';
import { readJson, writeFileAtomic } from './atomic.js';
import { accountHash } from './quota-history.js';

/**
 * The accounts ZeroG has seen signed in to Antigravity, and what happened to
 * them. Antigravity holds one Google account at a time and has no account
 * list of its own, so this is ZeroG's record, built only from what the host
 * reports while it runs. Stored: the same short hash the quota history uses,
 * a masked address, the plan, the last quota reading and the user's own note
 * and group — never the full address, the name or the picture.
 */

const KEEP_EVENTS = 300;
const KEEP_EVENT_DAYS = 120;
const KEEP_DAYS_SEEN = 120;
/** lastSeen alone is written at most this often; real changes are written right away. */
const SEEN_WRITE_MS = 10 * 60_000;
/** A quota reading identical to the stored one is refreshed at most this often. */
const QUOTA_REFRESH_MS = 10 * 60_000;
export const NOTE_MAX = 200;
export const GROUP_MAX = 40;

/** A proxy ZeroG can hand to Antigravity (Chromium's --proxy-server and its language server's environment). */
export function cleanProxy(value: string): string | undefined | null {
  const t = value.trim();
  if (!t) return undefined;
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return null;
  }
  if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(u.protocol) || !u.hostname || /[\s"'`$\\]/.test(t) || t.length > 300) return null;
  // ZeroG keeps no secrets in its files, and the proxy is passed to the switch on its command line.
  if (u.username || u.password) return null;
  return t.replace(/\/+$/, '');
}

const Window = z.object({ window: z.string().max(40), remaining: z.number().min(0).max(1), resetAt: z.string().optional() });
const Quota = z.object({ name: z.string(), remaining: z.number().min(0).max(1), resetAt: z.string().optional(), windows: z.array(Window).max(8).optional() });
const Rec = z.object({
  id: z.string().regex(/^[0-9a-f]{12}$/),
  masked: z.string().max(120),
  note: z.string().max(NOTE_MAX).optional(),
  group: z.string().max(GROUP_MAX).optional(),
  firstSeen: z.string(),
  lastSeen: z.string(),
  plan: z.object({ name: z.string().optional(), tier: z.string().optional(), teamsTier: z.string().optional() }).optional(),
  quota: z.object({ at: z.string(), groups: z.array(Quota), source: z.enum(['host', 'desktop', 'agy']).optional() }).optional(),
  proxy: z.string().max(300).optional(),
  refreshError: z.object({ at: z.string(), code: z.string().max(60) }).optional(),
  days: z.array(z.string()).default([]),
});
const Ev = z.object({
  at: z.string(),
  kind: z.enum(['first-seen', 'signed-in', 'switched', 'signed-out', 'auth-lost', 'auth-restored', 'plan-changed', 'quota-empty', 'quota-back']),
  account: z.string().optional(),
  detail: z.string().max(200).optional(),
});
const FileShape = z.object({
  version: z.literal(1),
  active: z.string().nullable().default(null),
  accounts: z.array(z.unknown()).default([]),
  events: z.array(z.unknown()).default([]),
  auth: z.record(z.string(), z.boolean()).default({}),
});

/** "jordan@example.com" → "jo•••@example.com". The domain stays: it is how people tell work and personal accounts apart. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return `${[...email.trim()].slice(0, 1).join('')}•••`;
  const local = [...email.slice(0, at)];
  return `${local.slice(0, local.length > 3 ? 2 : 1).join('')}•••@${email.slice(at + 1).toLowerCase()}`;
}

/** Same id the quota history uses; an account the host names without an address falls back to its name. */
export const accountId = (a: Account): string | undefined => accountHash(a.email || (a.name ? `name:${a.name}` : undefined));

const unit = (n: number) => Math.max(0, Math.min(1, n));

/** Per group: the lowest bucket (the one that runs out first), and every window when there are several. */
export function quotaSnap(groups: readonly QuotaGroup[]): AccountQuotaSnap[] {
  return groups.flatMap((g) => {
    if (!g.buckets.length) return [];
    const low = g.buckets.reduce((a, b) => (b.remainingFraction < a.remainingFraction ? b : a));
    const windows = g.buckets.length > 1 ? g.buckets.slice(0, 8).map((b) => ({ window: b.window.slice(0, 40), remaining: unit(b.remainingFraction), ...(b.resetTime ? { resetAt: b.resetTime } : {}) })) : undefined;
    return [{ name: g.name, remaining: unit(low.remainingFraction), ...(low.resetTime ? { resetAt: low.resetTime } : {}), ...(windows ? { windows } : {}) }];
  });
}

/** What a reading says, without its reset times: a 5-hour window's reset moves on every reading. */
const quotaKey = (groups: readonly AccountQuotaSnap[]) => JSON.stringify(groups.map((g) => [g.name, g.remaining, (g.windows ?? []).map((w) => [w.window, w.remaining])]));

/** Strips control characters and trims; empty means "remove". */
export function cleanText(value: string, max: number): string | undefined {
  const t = [...value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()].slice(0, max).join('');
  return t || undefined;
}

export interface Observation {
  connected: boolean;
  account: Account | null;
  auth: AuthStatus | null;
  quota: readonly QuotaGroup[] | null;
}

export class AccountBook {
  private readonly file: string;
  private accounts: AccountRecord[] = [];
  private events: AccountEvent[] = [];
  private active: string | null = null;
  private auth: Record<string, boolean> = {};
  private loaded = false;
  private dirty = false;
  private lastWrite = 0;
  private writeTimer: NodeJS.Timeout | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.file = join(dataDir, 'accounts.json');
  }

  async load(): Promise<void> {
    const raw = FileShape.safeParse(await readJson(this.file));
    if (raw.success) {
      this.accounts = raw.data.accounts.flatMap((a) => {
        const r = Rec.safeParse(a);
        return r.success ? [r.data as AccountRecord] : [];
      });
      this.events = raw.data.events.flatMap((e) => {
        const r = Ev.safeParse(e);
        return r.success ? [r.data as AccountEvent] : [];
      });
      this.active = raw.data.active;
      this.auth = raw.data.auth;
    }
    this.loaded = true;
  }

  list(): readonly AccountRecord[] {
    return this.accounts;
  }

  /** Newest first. */
  history(limit = 100): AccountEvent[] {
    return this.events.slice(-limit).reverse();
  }

  get activeId(): string | null {
    return this.active;
  }

  groups(): string[] {
    return [...new Set(this.accounts.flatMap((a) => (a.group ? [a.group] : [])))].sort((a, b) => a.localeCompare(b));
  }

  /**
   * Folds one reading of the host into the record. A host that is not
   * reachable says nothing about accounts, so it changes nothing.
   */
  observe(obs: Observation, now = Date.now()): void {
    if (!this.loaded || !obs.connected) return;
    const at = new Date(now).toISOString();
    const event = (e: Omit<AccountEvent, 'at'>) => {
      this.events.push({ at, ...e });
      this.dirty = true;
    };

    if (!obs.account) {
      if (this.active) {
        event({ kind: 'signed-out', account: this.active });
        this.active = null;
      }
      this.persist(now);
      return;
    }

    const id = accountId(obs.account);
    if (!id) return;
    let rec = this.accounts.find((a) => a.id === id);
    if (!rec) {
      rec = { id, masked: maskEmail(obs.account.email || obs.account.name), firstSeen: at, lastSeen: at, days: [] };
      this.accounts.push(rec);
      event({ kind: 'first-seen', account: id });
    }
    if (this.active !== id) {
      if (this.active) event({ kind: 'switched', account: id, detail: this.active });
      else if (this.events.some((e) => e.kind !== 'first-seen' || e.account !== id)) event({ kind: 'signed-in', account: id });
      this.active = id;
      this.dirty = true;
    }

    const day = localDay(new Date(now));
    if (rec.days.at(-1) !== day) {
      rec.days = [...rec.days, day].slice(-KEEP_DAYS_SEEN);
      this.dirty = true;
    }
    rec.lastSeen = at;

    const plan = { name: obs.account.planName, tier: obs.account.tierName, teamsTier: obs.account.teamsTier };
    const planKey = (p: AccountRecord['plan']) => `${p?.name ?? ''}|${p?.tier ?? ''}|${p?.teamsTier ?? ''}`;
    if (plan.name || plan.tier || plan.teamsTier) {
      if (rec.plan && planKey(rec.plan) !== planKey(plan)) event({ kind: 'plan-changed', account: id, detail: rec.plan.name ?? rec.plan.tier ?? rec.plan.teamsTier });
      if (!rec.plan || planKey(rec.plan) !== planKey(plan)) {
        rec.plan = Object.fromEntries(Object.entries(plan).filter(([, v]) => v)) as AccountRecord['plan'];
        this.dirty = true;
      }
    }

    if (obs.auth) {
      const before = this.auth[id];
      if (before !== obs.auth.valid) {
        if (before === true && !obs.auth.valid) event({ kind: 'auth-lost', account: id });
        if (before === false && obs.auth.valid) event({ kind: 'auth-restored', account: id });
        this.auth[id] = obs.auth.valid;
        this.dirty = true;
      }
    }

    if (obs.quota?.length) {
      const groups = quotaSnap(obs.quota);
      const prev = new Map((rec.quota?.groups ?? []).map((g) => [g.name, g.remaining]));
      for (const g of groups) {
        const was = prev.get(g.name);
        if (was === undefined) continue;
        if (was > 0 && g.remaining <= 0) event({ kind: 'quota-empty', account: id, detail: g.name });
        if (was <= 0 && g.remaining > 0) event({ kind: 'quota-back', account: id, detail: g.name });
      }
      const same = rec.quota && (!rec.quota.source || rec.quota.source === 'host') && quotaKey(rec.quota.groups) === quotaKey(groups);
      if (!same || now - Date.parse(rec.quota!.at) > QUOTA_REFRESH_MS) {
        rec.quota = { at, groups, source: 'host' };
        if (!same) this.dirty = true;
      }
      delete rec.refreshError;
    }
    this.persist(now);
  }

  /**
   * A reading of an account that is not signed in, through Antigravity. Never replaces a
   * newer reading, and never touches the signed-in account (Antigravity reports that one itself).
   */
  refreshed(id: string, quota: readonly QuotaGroup[] | null, error?: string, now = Date.now(), source: 'desktop' | 'agy' = 'agy'): AccountRecord | null {
    const rec = this.accounts.find((a) => a.id === id);
    if (!rec || id === this.active) return null;
    const at = new Date(now).toISOString();
    if (!quota) {
      rec.refreshError = { at, code: (error ?? 'failed').slice(0, 60) };
    } else {
      const groups = quotaSnap(quota);
      const prev = new Map((rec.quota?.groups ?? []).map((g) => [g.name, g.remaining]));
      for (const g of groups) {
        const was = prev.get(g.name);
        if (was === undefined) continue;
        if (was > 0 && g.remaining <= 0) this.events.push({ at, kind: 'quota-empty', account: id, detail: g.name });
        if (was <= 0 && g.remaining > 0) this.events.push({ at, kind: 'quota-back', account: id, detail: g.name });
      }
      if (!rec.quota || Date.parse(rec.quota.at) <= now) rec.quota = { at, groups, source };
      delete rec.refreshError;
    }
    this.dirty = true;
    this.persist(now, true);
    return rec;
  }

  /** Note, group and proxy are the user's own settings for an account. */
  update(id: string, patch: { note?: string | null; group?: string | null; proxy?: string | null }): AccountRecord | null {
    const rec = this.accounts.find((a) => a.id === id);
    if (!rec) return null;
    if (patch.proxy !== undefined) {
      const v = patch.proxy === null ? undefined : cleanProxy(patch.proxy);
      if (v === null) throw new Error('bad proxy');
      if (v) rec.proxy = v;
      else delete rec.proxy;
    }
    if (patch.note !== undefined) {
      const v = patch.note === null ? undefined : cleanText(patch.note, NOTE_MAX);
      if (v) rec.note = v;
      else delete rec.note;
    }
    if (patch.group !== undefined) {
      const v = patch.group === null ? undefined : cleanText(patch.group, GROUP_MAX);
      if (v) rec.group = v;
      else delete rec.group;
    }
    this.dirty = true;
    this.persist(0, true);
    return rec;
  }

  /** Drops what ZeroG kept about an account that is not signed in now. Antigravity is not touched. */
  forget(id: string): boolean {
    if (id === this.active) return false;
    const before = this.accounts.length;
    this.accounts = this.accounts.filter((a) => a.id !== id);
    if (this.accounts.length === before) return false;
    this.events = this.events.filter((e) => e.account !== id && e.detail !== id);
    delete this.auth[id];
    this.dirty = true;
    this.persist(0, true);
    return true;
  }

  private persist(now: number, immediate = false): void {
    const cutoff = (now || Date.now()) - KEEP_EVENT_DAYS * 86_400_000;
    if (this.events.length > KEEP_EVENTS || (this.events[0] && Date.parse(this.events[0].at) < cutoff)) {
      this.events = this.events.filter((e) => Date.parse(e.at) >= cutoff).slice(-KEEP_EVENTS);
      this.dirty = true;
    }
    // lastSeen ticks every reading; it is written with the next real change or every ten minutes.
    if (!this.dirty && (now || Date.now()) - this.lastWrite < SEEN_WRITE_MS) return;
    this.dirty = false;
    this.lastWrite = now || Date.now();
    if (immediate) {
      void this.flush().catch(() => {});
      return;
    }
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = undefined;
      void this.flush().catch(() => {});
    }, 1500);
    this.writeTimer.unref?.();
  }

  async flush(): Promise<void> {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = undefined;
    }
    const data = JSON.stringify({ version: 1, active: this.active, accounts: this.accounts, events: this.events, auth: this.auth });
    const write = this.queue.then(() => writeFileAtomic(this.file, data));
    this.queue = write.catch(() => {});
    await write;
  }
}
