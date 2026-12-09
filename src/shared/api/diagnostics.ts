// Diagnostics: checks, compatibility, host checks, performance and the log.

export interface DiagnosticCheck {
  id: string;
  ok: boolean;
  ms: number;
  /** Items returned by a list probe; the UI renders it in the chosen language. */
  count?: number;
  /** Error text from the host, only when the check failed. */
  detail?: string;
}

export interface DiagnosticsResponse {
  checks: DiagnosticCheck[];
  logs: LogEntry[];
  generatedAt: string;
  compat: CompatReport;
  perf: PerfReport;
}

/** One part of Antigravity's window the in-window components attach to. */
export interface CompatAnchor {
  id: string;
  /** settings.nativeUi switches that rely on it. */
  features: string[];
  /** ok: seen under the running version; missing: seen only under an earlier one; unseen: never seen. */
  state: 'ok' | 'missing' | 'unseen';
  seenIn: string | null;
  seenAt: string | null;
}

export interface CompatRpc {
  method: string;
  calls: number;
  fails: number;
  lastCode: string | null;
  lastError: string | null;
  lastAt: string;
  lastOkAt: string | null;
  /** The last call failed in a way that means the host API changed (unknown method or response shape). */
  changed: boolean;
}

export interface CompatReport {
  host: {
    /** Running Antigravity version, from its window; null when ZeroG is not attached. */
    version: string | null;
    /** Version the in-window components were last checked against. */
    verified: string;
    /** Most recent other version ZeroG ran with. */
    previous: string | null;
    /** First time ZeroG saw the running version. */
    since: string | null;
    /** ZeroG is attached to an Antigravity window, so the parts of the window are being looked for. */
    window: boolean;
  };
  anchors: CompatAnchor[];
  rpc: CompatRpc[];
  /** The automatic check of the running version, once it has run. */
  check: HostCheckResult | null;
  /** Account switching on the running version. */
  switching: HostGate;
  /** Enum values the running version sent that no earlier version did. */
  enums: { kind: string; values: string[] }[];
}

/**
 * One thing the host check looked at after Antigravity changed version: a
 * read-only method (by name), a folder or file (brain, transcript, plugins,
 * scope) or the stored sign-in (credential).
 */
export interface HostCheckItem {
  id: string;
  kind: 'rpc' | 'file' | 'credential';
  /** skipped: nothing to look at here (signed out, no conversations yet, another system). */
  state: 'ok' | 'failed' | 'skipped';
  detail?: string;
}

export interface HostCheckResult {
  version: string;
  at: string;
  /** No item failed. */
  ok: boolean;
  items: HostCheckItem[];
}

/**
 * verified: a version checked by hand; checked: the automatic check passed;
 * user: the user allowed it on this version; unchecked / failed / unknown: held back.
 */
export type HostGateReason = 'verified' | 'checked' | 'user' | 'unchecked' | 'failed' | 'unknown';

export interface HostGate {
  version: string | null;
  allowed: boolean;
  reason: HostGateReason;
  /** Ids of the check items that failed and switching needs. */
  problems: string[];
}

export interface PerfSample {
  at: string;
  cpuPct: number;
  rssMb: number;
  heapMb: number;
}

export interface ServerPerf {
  uptimeSec: number;
  /** % of one core since the previous sample. */
  cpuPct: number;
  /** % of one core since the sidecar started. */
  cpuPctAvg: number;
  /** CPU time (user + system) since the sidecar started, in ms: benchmarks diff two readings. */
  cpuMs: number;
  rssMb: number;
  heapMb: number;
  samples: PerfSample[];
  sampleEverySec: number;
}

export interface WindowPerf {
  path: string;
  renders: number;
  avgMs: number;
  maxMs: number;
  /** ZeroG elements in the window right now. */
  nodes: number;
  errors: number;
  tripped: string | null;
  /** Seconds since the components started in this window. */
  uptimeSec: number;
  /** Running-effect frames drawn in this window, and their average cost. */
  fxFrames: number;
  fxAvgMs: number;
}

export interface PerfReport {
  server: ServerPerf;
  windows: WindowPerf[];
}

export interface LogEntry {
  time: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  scope: string;
  message: string;
}

export interface ApiError {
  error: string;
  code?: string;
}
