// Types shared by the update manager (server) and the update UI.

export type OsKind = 'windows' | 'macos' | 'linux' | 'wsl2' | 'wsl1';
/**
 * verified: run with a real Antigravity by the maintainers. ci: installer and updater tested on
 * that system in CI, not yet with a real Antigravity. experimental: expected to work, untested.
 * unsupported: known not to work.
 */
export type SupportLevel = 'verified' | 'ci' | 'experimental' | 'unsupported';

export interface PlatformInfo {
  os: OsKind;
  platform: string;
  arch: string;
  osRelease: string;
  node: string;
  /** Human-readable summary, e.g. "Ubuntu 24.04 LTS · x64 · WSL2". */
  label: string;
  distro?: { id: string; versionId: string; name: string };
  wsl?: { version: 1 | 2; distro: string | null; interop: boolean };
  mac?: { appleSilicon: boolean };
  support: SupportLevel;
}

export type UpdateChannel = 'stable' | 'beta';
export type UpdateImportance = 'normal' | 'important' | 'critical';

export interface UpdateSettings {
  /** Look for new releases in the background. */
  autoCheck: boolean;
  channel: UpdateChannel;
  /** Hours between background checks. */
  intervalHours: number;
  /** Ask before downloading (off: download and verify in the background, then ask). */
  notifyBeforeDownload: boolean;
  /** Install a downloaded, verified update without asking (the restart still waits for you). */
  autoApply: boolean;
  /** Go back to the previous version when the new one fails its own checks after starting. */
  autoRollback: boolean;
}

export const UPDATE_INTERVALS = [1, 3, 6, 12, 24, 72, 168] as const;

export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = {
  autoCheck: true,
  channel: 'stable',
  // Hourly, so a new release reaches Antigravity's title bar soon after it is published (a 304 when nothing changed).
  intervalHours: 1,
  notifyBeforeDownload: true,
  autoApply: false,
  autoRollback: true,
};

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'downloaded'
  | 'backing-up'
  | 'applying'
  | 'validating'
  | 'ready'
  | 'reloading'
  | 'rolling-back'
  | 'failed';

export type UpdateStepId = 'prepare' | 'download' | 'verify' | 'backup' | 'apply' | 'validate';
export type UpdateStepState = 'pending' | 'active' | 'done' | 'failed' | 'skipped';

export interface UpdateStep {
  id: UpdateStepId;
  state: UpdateStepState;
}

export interface UpdateRelease {
  version: string;
  tag: string;
  name: string;
  /** Release notes (Markdown as written on GitHub). */
  notes: string;
  publishedAt: string | null;
  url: string;
  channel: UpdateChannel;
  importance: UpdateImportance;
  /** Package size in bytes, when there is a package for this computer. */
  size: number | null;
  asset: string | null;
  /** A SHA-256 list is published with the release. */
  checksum: boolean;
  /** A signature of that list is published (verified when ZeroG has the signing key built in). */
  signed: boolean;
  /** Everything needed to update in place is there. */
  installable: boolean;
  /** Why it is not installable. */
  blocker?: 'no-package' | 'no-checksum' | 'no-signature';
  /** This version was installed before and had to be rolled back: never installed automatically again. */
  failedBefore?: boolean;
}

export interface UpdateProgress {
  bytes: number;
  total: number | null;
  /** Bytes per second. */
  speed: number;
  /** Seconds left, when known. */
  eta: number | null;
}

export type UpdateErrorCode =
  | 'offline'
  | 'timeout'
  | 'rate_limited'
  | 'not_found'
  | 'http'
  | 'bad_response'
  | 'stalled'
  | 'too_large'
  | 'size_mismatch'
  | 'blocked_host'
  | 'aborted'
  | 'checksum'
  | 'signature'
  | 'bad_package'
  | 'downgrade'
  | 'disk_space'
  | 'in_use'
  | 'write_failed'
  | 'validation'
  | 'not_installed'
  | 'not_zerog'
  | 'unsupported'
  | 'start_failed'
  | 'restart'
  | 'internal';

export interface UpdateErrorInfo {
  code: UpdateErrorCode;
  message: string;
  at: string;
  step?: UpdateStepId;
  /** The previous version was put back. */
  rolledBack?: boolean;
}

/** Shown once after a start: the update went through, or it was undone. */
export interface UpdateNotice {
  id: string;
  kind: 'updated' | 'rolled-back';
  from: string;
  to: string;
  at: string;
  reason?: string;
}

export interface UpdateStatus {
  current: string;
  /** owner/name of the official repository, or null when this build has none. */
  repo: string | null;
  /** This copy can update itself in place (an installed plugin, a supported system). */
  canApply: boolean;
  applyBlocked?: 'dev' | 'no-repo' | 'unsupported';
  channel: UpdateChannel;
  phase: UpdatePhase;
  lastCheckAt: string | null;
  lastCheckError: UpdateErrorInfo | null;
  nextCheckAt: string | null;
  available: UpdateRelease | null;
  progress: UpdateProgress | null;
  steps: UpdateStep[];
  /** Switched and waiting for the ZeroG service to restart. */
  ready: { version: string } | null;
  /** "Update now" is running: once installed, the ZeroG service restarts into this version by itself. */
  restartTo: string | null;
  error: UpdateErrorInfo | null;
  snoozed: { version: string; until: string } | null;
  skipped: string[];
  notice: UpdateNotice | null;
  /** Releases are signed and this build checks the signature. */
  signing: boolean;
  platform: PlatformInfo;
  /** A previous version still on disk that a rollback can return to. */
  rollbackTo: string | null;
}

export type UpdateResult = 'success' | 'failed' | 'rolled-back' | 'pending' | 'cancelled';

export interface UpdateHistoryEntry {
  id: string;
  at: string;
  from: string;
  to: string;
  channel: UpdateChannel;
  /** github: in-app update; installer: install script; rollback: a manual rollback. */
  source: 'github' | 'installer' | 'rollback';
  result: UpdateResult;
  checksum: 'ok' | 'failed' | 'skipped';
  signature: 'ok' | 'failed' | 'unsigned';
  bytes?: number;
  error?: string;
  rolledBack: boolean;
  finishedAt?: string;
}

export interface UpdateHistoryResponse {
  entries: UpdateHistoryEntry[];
}
