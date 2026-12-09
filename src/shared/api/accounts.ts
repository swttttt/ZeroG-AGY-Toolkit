import type { HostGate } from './diagnostics.js';
import type { AccountFeatures, AuthStatus } from './host.js';

// ── Account center ─────────────────────────────────────────────────────────

export type AccountEventKind = 'first-seen' | 'signed-in' | 'switched' | 'signed-out' | 'auth-lost' | 'auth-restored' | 'plan-changed' | 'quota-empty' | 'quota-back';

export interface AccountEvent {
  at: string;
  kind: AccountEventKind;
  /** Account id (short hash). */
  account?: string;
  /** The other account for a switch, the old plan for a plan change, the quota group for quota events. */
  detail?: string;
}

/** Lowest bucket of a quota group at the time of the snapshot. */
export interface AccountQuotaSnap {
  name: string;
  /** The lowest window: the one that runs out first. */
  remaining: number;
  resetAt?: string;
  /** Each window of the group ("5h", "weekly"), in the host's order, when it has more than one. */
  windows?: AccountQuotaWindow[];
}

export interface AccountQuotaWindow {
  window: string;
  remaining: number;
  resetAt?: string;
}

/**
 * One Google account ZeroG has seen signed in to Antigravity. Stored locally:
 * a short hash and a masked address only, never the full address or name.
 */
export interface AccountRecord {
  id: string;
  masked: string;
  note?: string;
  group?: string;
  firstSeen: string;
  lastSeen: string;
  plan?: { name?: string; tier?: string; teamsTier?: string };
  /**
   * Last quota reading: from Antigravity while this account was signed in, or (source "agy") read in the
   * background through Antigravity's official CLI while another account is signed in. Official values, possibly old.
   */
  quota?: { at: string; groups: AccountQuotaSnap[]; source?: 'host' | 'agy' };
  /** Proxy this account goes through when ZeroG starts Antigravity for it (switch) or reads its quota: http(s):// or socks5(h)://. */
  proxy?: string;
  /** Why the last background quota reading failed (a code), and when. */
  refreshError?: { at: string; code: string };
  /** Days on which ZeroG saw this account signed in (local dates, newest last, at most 120). */
  days: string[];
}

export interface CurrentAccount {
  id: string;
  /** Live from the host; never stored. The address is not sent at all: the record's masked form stands in. */
  name: string;
  avatarDataUrl?: string;
  features?: AccountFeatures;
  auth: AuthStatus | null;
}

export interface AccountsResponse {
  hostConnected: boolean;
  current: CurrentAccount | null;
  accounts: AccountRecord[];
  /** Newest first. */
  events: AccountEvent[];
  groups: string[];
  vault: AccountVaultInfo;
  /** The last one-click switch, while it runs and for a while after. */
  switchJob: AccountSwitchJob | null;
  /** The signed-in account runs low and a saved one has quota left (accountAutoSwitch). */
  suggestion: AccountSuggestion | null;
  /** Reading saved accounts' quota through Antigravity's CLI (agy). */
  agy: AgyInfo;
}

export interface AccountSuggestion {
  from: string;
  to: string;
  /** The account's note, or its masked address. */
  toLabel: string;
  /** Groups of the signed-in account at or under the threshold. */
  groups: string[];
  /** Lowest of those, signed-in account. */
  remaining: number;
  /** Lowest of those, suggested account (from its last reading). */
  candidateRemaining: number;
  at: string;
}

/** The `zerog` command line and MCP server (installed copy, sidecar mode). */
export type CliInfo = { installed: false } | { installed: true; dir: string; cli: string; mcp: string; mcpConfig: string };

export interface AgyInfo {
  /** Where agy is, if found. */
  found: boolean;
  version: string | null;
  /** agy ≥ 1.5.22 (it has `agy usage --json`). */
  supported: boolean;
  /** Account being read now. */
  running: string | null;
  /** Last background round, if any. */
  lastRunAt?: string;
}

export type HealthStatus = 'ok' | 'warn' | 'bad' | 'skip';

export interface AccountHealthCheck {
  id: 'host' | 'auth' | 'scopes' | 'plan' | 'quota' | 'quotaLevel' | 'models';
  status: HealthStatus;
  params?: Record<string, string | number>;
}

export interface AccountHealth {
  at: string;
  checks: AccountHealthCheck[];
}

export interface AccountSwitchCheck {
  running: number;
  hostConnected: boolean;
  /** Running conversations a switch would interrupt (at most 8). */
  tasks?: { id: string; title: string }[];
  /** Whether switching is allowed on the running Antigravity version without asking. */
  host?: HostGate;
}

/**
 * One-click switching (Windows): each account's Antigravity sign-in is kept in the
 * Windows Credential Manager. ZeroG lists which accounts have one; the sign-ins
 * themselves never leave the Credential Manager.
 */
export interface AccountVaultInfo {
  supported: boolean;
  /** Where saved sign-ins are kept: Windows Credential Manager, macOS Keychain, Linux Secret Service, or private files. */
  kind?: 'credential-manager' | 'keychain' | 'secret-service' | 'file';
  /** Account ids with a saved sign-in. */
  saved: string[];
  /** The sign-in from before the last switch is kept (one click back). */
  backup: boolean;
  error?: string;
}

export type AccountSwitchState =
  | 'starting'
  | 'closing'
  | 'swapping'
  | 'verifying'
  | 'done'
  /** Antigravity did not close (a prompt was left open), nothing changed. */
  | 'aborted'
  /** The sign-in could not be put in place; the earlier one was put back before Antigravity started. */
  | 'failed'
  /** Antigravity came back with another account (or none). */
  | 'mismatch'
  /** Adding an account: nobody signed in within half an hour. */
  | 'expired';

export interface AccountSwitchJob {
  id: string;
  mode: 'switch' | 'add' | 'restore';
  from: string | null;
  /** Wanted account; for 'add' the account that signed in. */
  to: string | null;
  state: AccountSwitchState;
  at: string;
  reason?: string;
  launchedAt?: string;
  finishedAt?: string;
  rolledBack?: boolean;
}

export interface AccountRefreshSettings {
  enabled: boolean;
  /** Minutes between readings of each saved account. */
  intervalMin: number;
}

export const ACCOUNT_REFRESH_INTERVALS = [15, 30, 60, 180, 360] as const;

export interface AccountAutoSwitchSettings {
  /** off; suggest: a notification with one-click switching; auto: switch by itself while no task runs. */
  mode: 'off' | 'suggest' | 'auto';
  /** Remaining fraction of the current account's lowest window at or below which it counts as low. */
  threshold: number;
}
