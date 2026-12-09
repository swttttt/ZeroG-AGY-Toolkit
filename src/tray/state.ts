import type { AccountQuotaSnap, AccountRecord, AccountsResponse, AccountSwitchJob, QuotaGroup } from '../shared/api.js';

/**
 * What the tray / menu-bar helper shows, written by the sidecar to ~/.zerog/tray-state.json
 * (TrayManager.publish). The helper has no i18n of its own and no access to ZeroG's data: every
 * text it shows is either in `labels` (already translated by the caller) or built from the
 * figures here. It keeps showing the last file after Antigravity is closed.
 */

export const TRAY_STATE_VERSION = 1;

/** Texts the helper shows. `{x}` are placeholders the helper fills in. */
export const TRAY_LABEL_KEYS = [
  'notSignedIn',
  'offline',
  'noQuota',
  'resetsAt',
  'readAt',
  'refreshedAt',
  'justNow',
  'minutesAgo',
  'hoursAgo',
  'daysAgo',
  'today',
  'todayCost',
  'switchTo',
  'accounts',
  'switchNeedsZerog',
  'switchUnavailable',
  'switching',
  'noSavedAccounts',
  'notSaved',
  'openAntigravity',
  'refresh',
  'quit',
  'confirmTitle',
  'confirmSwitch',
  'tasksRunning',
  'switchButton',
  'cancelButton',
  'ok',
  'switchFailed',
] as const;
export type TrayLabelKey = (typeof TRAY_LABEL_KEYS)[number];
export type TrayLabels = Record<TrayLabelKey, string>;

/** English fallbacks; the caller passes the interface language's texts. */
export const DEFAULT_TRAY_LABELS: TrayLabels = {
  notSignedIn: 'Not signed in',
  offline: 'ZeroG is not running: last known figures',
  noQuota: 'No quota reading yet',
  resetsAt: 'resets {t}',
  readAt: 'read {t}',
  refreshedAt: 'refreshed {t}',
  justNow: 'just now',
  minutesAgo: '{n} min ago',
  hoursAgo: '{n} h ago',
  daysAgo: '{n} d ago',
  today: 'Today: {tokens} tokens',
  todayCost: 'Today: {tokens} tokens, about {cost}',
  switchTo: 'Switch to',
  accounts: 'Accounts',
  switchNeedsZerog: 'Open Antigravity to switch accounts',
  switchUnavailable: 'One-click switching is not available on this system',
  switching: 'Switching accounts…',
  noSavedAccounts: 'No other account has a saved sign-in',
  notSaved: 'no saved sign-in',
  openAntigravity: 'Open Antigravity',
  refresh: 'Refresh',
  quit: 'Quit tray',
  confirmTitle: 'Switch account',
  confirmSwitch: 'Antigravity will close and open again signed in as {account}. Switch now?',
  tasksRunning: 'Tasks still running in Antigravity: {n}. Switching now interrupts them. Switch anyway?',
  switchButton: 'Switch',
  cancelButton: 'Cancel',
  ok: 'OK',
  switchFailed: 'The switch did not start: {reason}',
};

export interface TrayWindow {
  /** "5h", "weekly" (or its translated name); empty when the group has a single window. */
  label: string;
  /** 0..1, as Antigravity reports it. */
  remaining: number;
  resetAt?: string;
}

export interface TrayGroup {
  name: string;
  windows: TrayWindow[];
}

/** The window that runs out first. */
export interface TrayLowest {
  group: string;
  window: string;
  remaining: number;
  resetAt?: string;
}

export interface TrayQuota {
  /** When the figures were read. */
  at: string;
  groups: TrayGroup[];
  lowest: TrayLowest | null;
}

export interface TrayAccount {
  id: string;
  /** Masked address, as ZeroG stores it. */
  masked: string;
  /** What the menu shows: the user's note for the account, else the masked address. */
  label: string;
  plan?: string;
  current: boolean;
  /** A sign-in is saved for one-click switching. */
  saved: boolean;
  /** Last quota reading of the account (official values, possibly old). */
  quota?: TrayQuota;
  /** Set when the reading came from a background refresh rather than while the account was signed in. */
  refreshed?: string;
}

export interface TrayState {
  v: typeof TRAY_STATE_VERSION;
  at: string;
  /** Interface language (BCP 47), for dates and numbers. */
  locale: string;
  current: { id: string; masked: string; label: string; plan?: string } | null;
  /** The signed-in account's quota: live when Antigravity answered, else its last reading. */
  quota: (TrayQuota & { live: boolean }) | null;
  /** Every known account, the signed-in one first, then those with a saved sign-in. */
  accounts: TrayAccount[];
  /** Today's usage; the cost is an estimate from the price table. */
  today?: { tokens: number; calls?: number; cost?: { amount: number; currency: string }; text: string };
  /** One-click switching is offered on this computer. */
  canSwitch: boolean;
  /** A switch is under way. */
  switching: boolean;
  /** What "Open Antigravity" starts. */
  antigravity?: { path: string; args: string[] };
  /** "ZeroG · account · lowest window n%", at most 127 characters. */
  tooltip: string;
  labels: TrayLabels;
}

export interface TrayStateInput {
  /** GET /api/accounts as the server builds it. */
  accounts: Pick<AccountsResponse, 'current' | 'accounts' | 'vault' | 'switchJob'>;
  /** The signed-in account's live quota (HostSnapshot.quota); its last reading is used when absent. */
  quota?: QuotaGroup[] | null;
  /** When a background refresh read an account's quota, by account id (ISO time). */
  refreshed?: Record<string, string>;
  today?: { tokens: number; calls?: number; cost?: { amount: number; currency: string } } | null;
  /** Antigravity's executable (Windows, Linux) or app bundle (macOS), and flags to start it with. */
  antigravity?: { path: string; args?: string[] } | null;
  locale: string;
  labels?: Partial<Record<string, unknown>>;
  /** Names for quota windows ("5h" → "5 小时"), already translated. */
  windowNames?: Record<string, string>;
  now?: number | Date;
}

const MAX_ACCOUNTS = 30;
const MAX_GROUPS = 8;
const MAX_WINDOWS = 4;
export const TOOLTIP_MAX = 127;
const FINAL: ReadonlySet<AccountSwitchJob['state']> = new Set(['done', 'aborted', 'failed', 'mismatch', 'expired']);
const ACCOUNT_ID = /^[0-9a-f]{12}$/;
/** Flags "Open Antigravity" may pass: plain switches like --remote-debugging-port=0, nothing a shell or parser could split. */
const FLAG = /^--[a-z0-9][a-z0-9-]*(=[\w.:-]*)?$/i;

/**
 * Text from the user's accounts or the host, made safe to show: no control characters, no
 * bidirectional overrides (which could make one name look like another), trimmed and capped.
 */
export function cleanText(value: unknown, max = 80): string {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const s = value.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const iso = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
};

const fraction = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null);

/** "{n} min ago" with n = 5. */
export function fillLabel(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (key in params ? String(params[key]) : all));
}

export function percent(remaining: number): number {
  const r = Math.min(1, Math.max(0, remaining));
  // Some used is never shown as a full 100 (a 5-hour window after a little use is at 99.5%).
  return Math.min(Math.round(r * 100), r < 1 ? 99 : 100);
}

function lowestOf(groups: TrayGroup[]): TrayLowest | null {
  let low: TrayLowest | null = null;
  for (const g of groups)
    for (const w of g.windows)
      if (!low || w.remaining < low.remaining) low = { group: g.name, window: w.label, remaining: w.remaining, ...(w.resetAt ? { resetAt: w.resetAt } : {}) };
  return low;
}

function windowName(raw: unknown, names: Record<string, string> | undefined): string {
  const key = cleanText(raw, 24);
  return cleanText(names?.[key], 24) || key;
}

/** Live quota from the host: one window per bucket. */
function fromLive(groups: QuotaGroup[], names: Record<string, string> | undefined): TrayGroup[] {
  const out: TrayGroup[] = [];
  for (const g of groups.slice(0, MAX_GROUPS)) {
    const windows: TrayWindow[] = [];
    for (const b of g.buckets ?? []) {
      const remaining = fraction(b.remainingFraction);
      if (remaining === null || windows.length >= MAX_WINDOWS) continue;
      const resetAt = iso(b.resetTime);
      windows.push({ label: windowName(b.window, names), remaining, ...(resetAt ? { resetAt } : {}) });
    }
    const name = cleanText(g.name, 40);
    if (name && windows.length) out.push({ name, windows });
  }
  return out;
}

/** A stored reading: the group's lowest window, and each window when it has several. */
function fromSnap(groups: AccountQuotaSnap[] | undefined, names: Record<string, string> | undefined): TrayGroup[] {
  const out: TrayGroup[] = [];
  for (const g of (groups ?? []).slice(0, MAX_GROUPS)) {
    const name = cleanText(g.name, 40);
    if (!name) continue;
    const windows: TrayWindow[] = [];
    if (g.windows?.length) {
      for (const w of g.windows.slice(0, MAX_WINDOWS)) {
        const remaining = fraction(w.remaining);
        if (remaining === null) continue;
        const resetAt = iso(w.resetAt);
        windows.push({ label: windowName(w.window, names), remaining, ...(resetAt ? { resetAt } : {}) });
      }
    }
    if (!windows.length) {
      const remaining = fraction(g.remaining);
      if (remaining === null) continue;
      const resetAt = iso(g.resetAt);
      windows.push({ label: '', remaining, ...(resetAt ? { resetAt } : {}) });
    }
    out.push({ name, windows });
  }
  return out;
}

function planOf(rec: AccountRecord | undefined): string | undefined {
  const p = rec?.plan;
  return cleanText(p?.name || p?.tier || p?.teamsTier, 40) || undefined;
}

function safeLocale(locale: unknown): string {
  if (typeof locale !== 'string' || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(locale)) return 'en';
  try {
    return Intl.getCanonicalLocales(locale)[0] ?? 'en';
  } catch {
    return 'en';
  }
}

export function mergeLabels(given: Partial<Record<string, unknown>> | undefined): TrayLabels {
  const out = { ...DEFAULT_TRAY_LABELS };
  for (const key of TRAY_LABEL_KEYS) {
    const text = cleanText(given?.[key], 300);
    if (text) out[key] = text;
  }
  return out;
}

function formatTokens(n: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  } catch {
    return String(Math.round(n));
  }
}

function formatMoney(amount: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: amount < 10 ? 2 : 0 }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** The tooltip: "ZeroG · account · Gemini 5h 72%", cut to what Windows shows (127 characters). */
export function trayTooltip(current: TrayState['current'], lowest: TrayLowest | null, labels: TrayLabels): string {
  const parts = ['ZeroG', current ? current.label : labels.notSignedIn];
  if (current && lowest) parts.push(`${[lowest.group, lowest.window].filter(Boolean).join(' ')} ${percent(lowest.remaining)}%`);
  const text = parts.join(' · ');
  return text.length > TOOLTIP_MAX ? `${text.slice(0, TOOLTIP_MAX - 1)}…` : text;
}

/** Builds the helper's state from what the server already has. Pure: no clock unless `now` is left out. */
export function buildTrayState(input: TrayStateInput): TrayState {
  const now = input.now === undefined ? Date.now() : typeof input.now === 'number' ? input.now : input.now.getTime();
  const at = new Date(now).toISOString();
  const locale = safeLocale(input.locale);
  const labels = mergeLabels(input.labels);
  const names = input.windowNames;
  const res = input.accounts;
  const saved = new Set(res.vault?.supported ? (res.vault.saved ?? []) : []);
  const currentId = res.current?.id && ACCOUNT_ID.test(res.current.id) ? res.current.id : null;

  const accounts: TrayAccount[] = [];
  for (const rec of res.accounts ?? []) {
    if (!rec || typeof rec.id !== 'string' || !ACCOUNT_ID.test(rec.id)) continue;
    const masked = cleanText(rec.masked, 80) || rec.id;
    const label = cleanText(rec.note, 60) || masked;
    const plan = planOf(rec);
    const qAt = iso(rec.quota?.at);
    const groups = qAt ? fromSnap(rec.quota?.groups, names) : [];
    const extra = rec as unknown as { refreshed?: unknown; quota?: { refreshed?: unknown } };
    const refreshed = iso(input.refreshed?.[rec.id]) ?? iso(extra.refreshed) ?? iso(extra.quota?.refreshed);
    accounts.push({
      id: rec.id,
      masked,
      label,
      ...(plan ? { plan } : {}),
      current: rec.id === currentId,
      saved: saved.has(rec.id),
      ...(qAt && groups.length ? { quota: { at: qAt, groups, lowest: lowestOf(groups) } } : {}),
      ...(refreshed ? { refreshed } : {}),
    });
  }
  const lastSeen = new Map((res.accounts ?? []).map((r) => [r.id, r.lastSeen ?? '']));
  accounts.sort((a, b) => Number(b.current) - Number(a.current) || Number(b.saved) - Number(a.saved) || (lastSeen.get(b.id) ?? '').localeCompare(lastSeen.get(a.id) ?? ''));
  accounts.splice(MAX_ACCOUNTS);

  const own = currentId ? accounts.find((a) => a.id === currentId) : undefined;
  const current: TrayState['current'] = currentId
    ? { id: currentId, masked: own?.masked ?? currentId, label: own?.label ?? currentId, ...(own?.plan ? { plan: own.plan } : {}) }
    : null;

  let quota: TrayState['quota'] = null;
  if (current) {
    const live = Array.isArray(input.quota) ? fromLive(input.quota, names) : [];
    if (live.length) quota = { at, live: true, groups: live, lowest: lowestOf(live) };
    else if (own?.quota) quota = { ...own.quota, live: false };
  }

  let today: TrayState['today'];
  const t = input.today;
  if (t && typeof t.tokens === 'number' && Number.isFinite(t.tokens) && t.tokens >= 0) {
    const cost = t.cost && Number.isFinite(t.cost.amount) && t.cost.amount >= 0 && /^[A-Z]{3}$/.test(t.cost.currency) ? { amount: t.cost.amount, currency: t.cost.currency } : undefined;
    const tokens = formatTokens(t.tokens, locale);
    const text = cost ? fillLabel(labels.todayCost, { tokens, cost: formatMoney(cost.amount, cost.currency, locale) }) : fillLabel(labels.today, { tokens });
    today = { tokens: Math.round(t.tokens), ...(typeof t.calls === 'number' && Number.isFinite(t.calls) ? { calls: Math.round(t.calls) } : {}), ...(cost ? { cost } : {}), text: cleanText(text, 120) };
  }

  let antigravity: TrayState['antigravity'];
  const ag = input.antigravity;
  // eslint-disable-next-line no-control-regex
  if (ag && typeof ag.path === 'string' && ag.path && !/[\u0000-\u001f"]/.test(ag.path) && ag.path.length < 1024) {
    antigravity = { path: ag.path, args: (ag.args ?? []).filter((a) => typeof a === 'string' && FLAG.test(a)).slice(0, 8) };
  }

  const job = res.switchJob;
  return {
    v: TRAY_STATE_VERSION,
    at,
    locale,
    current,
    quota,
    accounts,
    ...(today ? { today } : {}),
    canSwitch: Boolean(res.vault?.supported),
    switching: Boolean(job && !FINAL.has(job.state)),
    ...(antigravity ? { antigravity } : {}),
    tooltip: trayTooltip(current, quota?.lowest ?? null, labels),
    labels,
  };
}

/**
 * The state without its time stamps (the state's own, and a live quota's, which is "now"): two
 * states with the same key look the same in the tray while ZeroG runs.
 */
export function trayStateKey(state: TrayState): string {
  const { at: _at, quota, ...rest } = state;
  const q = quota?.live ? { ...quota, at: '' } : quota;
  return JSON.stringify({ ...rest, quota: q });
}
