// Usage and settings on SSH hosts, and WSL.

export interface SshRemoteHostStatus {
  host: string;
  configured: boolean;
  os?: string;
  source?: 'rpc' | 'disk';
  fetchedAt?: string;
  sessions: number;
  records: number;
}

export interface SshRemotePullResult {
  ok: true;
  host: string;
  os: string;
  source: 'rpc' | 'disk';
  fetchedAt: string;
  sessions: number;
  records: number;
  /** The host's answer stopped before its end: the conversation it stopped in was left out. */
  truncated?: boolean;
}

export interface SshRemoteStatusResponse {
  ssh: boolean;
  configuredHosts: string[];
  hosts: SshRemoteHostStatus[];
}

export interface SshSettingsSyncResult {
  ok: true;
  host: string;
  op: 'push' | 'pull';
  path?: string;
}

export interface WslDistroInfo {
  name: string;
  state: string;
  version: 1 | 2;
  default: boolean;
}

export interface WslStatusResponse {
  mode: 'windows-host' | 'inside-wsl' | 'unsupported';
  supported: boolean;
  distro?: string | null;
  interop?: boolean;
  wslg?: boolean;
  windowsHostIp?: string;
  distros: WslDistroInfo[];
  error?: string;
}
