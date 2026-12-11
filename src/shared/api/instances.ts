// ── Antigravity instances ────────────────────────────────────────────────
// Extra Antigravity windows, each with its own --user-data-dir. Since Antigravity 2.6 every instance
// shares the one Google sign-in (system credential store): instances separate projects and settings.

/** Environment variables an instance may set: proxies only. */
export type InstanceEnvKey = 'HTTPS_PROXY' | 'HTTP_PROXY' | 'NO_PROXY' | 'ALL_PROXY';

export type InstanceEnv = Partial<Record<InstanceEnvKey, string>>;

/** One extra Antigravity, as the panel sees it. The default instance (Antigravity itself) is never listed. */
export interface InstanceInfo {
  /** 8 hex digits. */
  id: string;
  name: string;
  /** Its --user-data-dir: settings, extensions state, open projects, window layout. */
  dataDir: string;
  /** The data folder is ZeroG's own (inside ~/.zerog/instances): only then can removing the instance move it to the trash. */
  ownData: boolean;
  /** Extra Antigravity arguments passed at launch, each `--flag` or `--flag=value` from `InstancesResponse.allowedArgs`. */
  args: string[];
  /**
   * Arguments saved by an earlier ZeroG that this version no longer takes: kept in instances.json but
   * never passed at launch. Saving the instance's arguments again replaces them.
   */
  refusedArgs?: string[];
  /** A folder opened at launch. */
  workspace?: string;
  env: InstanceEnv;
  createdAt: string;
  lastLaunchedAt?: string;
  running: boolean;
  /** Main processes (no `--type=`) started with this data folder. */
  pids: number[];
}

export interface InstancesResponse {
  /** Windows, macOS or Linux. */
  supported: boolean;
  /** Antigravity's program (Antigravity.exe, Antigravity.app, the Linux binary) was found, so instances can be started. */
  antigravityFound: boolean;
  /** 'unavailable': the process list could not be read, so every instance shows as not running. */
  processes: 'ok' | 'unavailable';
  /** ~/.zerog/instances: where the data folders live by default. */
  root: string;
  max: number;
  /** The only extra arguments an instance takes: `--flag`, or `--flag=…` for one that has a value. */
  allowedArgs: string[];
  instances: InstanceInfo[];
}

export interface InstanceCreateRequest {
  name: string;
  /** Absolute; defaults to ~/.zerog/instances/<id>. Must not exist yet, be empty, or already be an Antigravity profile. Fixed once created. */
  dataDir?: string;
  args?: string[];
  workspace?: string | null;
  env?: InstanceEnv;
}

/** Fields left out stay as they are; `workspace: null` and `env: {}` clear them. Changes apply at the next launch. */
export interface InstanceUpdateRequest {
  id: string;
  name?: string;
  args?: string[];
  workspace?: string | null;
  env?: InstanceEnv;
}

export interface InstanceRemoveRequest {
  id: string;
  /** Move the data folder to a `.trash-<time>-<id>` folder in ~/.zerog/instances (never deleted outright). */
  deleteData?: boolean;
  confirm: true;
}

export interface InstanceSavedResponse {
  instance: InstanceInfo;
}

export interface InstanceRemoveResponse {
  ok: true;
  /**
   * kept: not asked to delete; trashed: moved to `trash`; missing: the folder did not exist (never launched);
   * outside: a data folder outside ~/.zerog/instances is never moved, it stays where it is.
   */
  data: 'kept' | 'trashed' | 'missing' | 'outside';
  trash?: string;
}

export interface InstanceLaunchResponse {
  ok: true;
  /** It was already running: Antigravity hands the request to that window (it comes forward, the workspace opens there). */
  alreadyRunning: boolean;
  /** Saved arguments left out because this version no longer takes them (InstanceInfo.refusedArgs). */
  skippedArgs?: string[];
}

export interface InstanceStopResponse {
  ok: true;
  /** Processes whose window was asked to close (Windows) or that got SIGTERM (macOS, Linux); 0 on Windows when no window could be asked. */
  asked: number;
  pids: number[];
}
