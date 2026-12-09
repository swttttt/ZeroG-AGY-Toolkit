// Usage across devices through a shared folder.

/** Why another computer's usage file could not be used. */
export type ShareProblem = 'invalid' | 'too_large' | 'unreadable' | 'version';

/** Why this computer's usage file could not be written. */
export type ShareWriteError = 'not_absolute' | 'not_found' | 'not_dir' | 'not_writable' | 'failed';

/** One computer's usage file in the shared folder. */
export interface ShareDevice {
  id: string;
  name: string;
  platform: string;
  /** This computer. */
  local: boolean;
  /** When that computer last wrote its file. */
  generatedAt?: string;
  records: number;
  sessions: number;
  problem?: ShareProblem;
}

/** GET /api/share */
export interface UsageShareStatus {
  enabled: boolean;
  dir: string;
  /** Subfolder ZeroG keeps its files in. */
  folder: string;
  deviceId: string;
  deviceName: string;
  /** The computer's own name, used when no device name is set. */
  hostName: string;
  shareTitles: boolean;
  lastWrite?: { at: string; records: number; bytes: number };
  writeError?: ShareWriteError;
  devices: ShareDevice[];
}
