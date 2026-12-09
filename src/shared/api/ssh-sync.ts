// ── Sign-in sync to SSH hosts ───────────────────────────────────────────
// Copies a saved Antigravity sign-in to a remote machine over the user's own ssh (Remote-SSH).

export type SshServerState = 'running' | 'not-running' | 'unknown';

export interface SshHostInfo {
  alias: string;
  hostName?: string;
  user?: string;
  port?: number;
}

export interface SshHostsInfo {
  /** Whether the ssh program was found. */
  ssh: boolean;
  hosts: SshHostInfo[];
}

export interface SshLogItem {
  at: string;
  op: 'sync' | 'restore' | 'stop';
  host: string;
  account?: string;
  ok: boolean;
  code?: string;
  files?: number;
  server?: SshServerState;
  stopped?: number;
}

export interface SshLogInfo {
  /** Newest first. */
  entries: SshLogItem[];
}

export interface SshSyncReply {
  ok: true;
  host: string;
  account: string;
  written: string[];
  backups: string[];
  cli: 'written' | 'absent' | 'skipped';
  server: SshServerState;
  os: string;
}

export interface SshRestoreReply {
  ok: true;
  host: string;
  restored: string[];
  server: SshServerState;
  os: string;
}

export interface SshStopReply {
  ok: true;
  host: string;
  found: number;
  stopped: number;
  os: string;
}
