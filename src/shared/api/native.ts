import type { Locale } from './settings.js';

// ── Native UI bridge (experimental) ─────────────────────────────────────

export type DebugPortState = 'missing' | 'unreachable' | 'foreign' | 'ok';

export interface NativeRuntimeStats {
  version: string;
  lang: string | null;
  active: boolean;
  applied: number;
  restored: number;
  batches: number;
  busyMs: number;
  maxBatchMs: number;
  errors: number;
  /** Set when the runtime switched itself off after repeated errors. */
  tripped: string | null;
  startedAt: number;
  misses: number;
}

/** Counters of the in-window components (Phase 4.1). */
export interface NativeEnhanceStats {
  version: string;
  active: boolean;
  renders: number;
  busyMs: number;
  maxMs: number;
  errors: number;
  /** Set when the components switched themselves off after repeated errors. */
  tripped: string | null;
  /** The components that switched themselves off after repeated errors (the rest keep running). */
  off?: string[];
  startedAt: number;
  feedAt: string | null;
  /** Kinds of ZeroG elements currently in the window (input, footer, row, …). */
  mounted: string[];
  /** Parts of Antigravity's window seen since the components started (shared/host-anchors ids). */
  anchors?: string[];
  /** ZeroG elements (including their children) in the window right now. */
  nodes?: number;
  /** Running-effect frames drawn since the components started, and the time they took. */
  fx?: { frames: number; ms: number };
}

export interface NativeWindow {
  /** Window path without query or ids, e.g. "/" or "/c/…". */
  path: string;
  attachedAt: string;
  stats: NativeRuntimeStats | null;
  enhance: NativeEnhanceStats | null;
  error: string | null;
  /** Another plugin is already enhancing this Antigravity window, so ZeroG paused its own components here. */
  conflict?: string | null;
}

export interface NativeShortcut {
  path: string;
  /** launcher = the macOS "Antigravity (ZeroG)" app in ~/Applications. */
  kind: 'desktop' | 'desktop-all' | 'start-menu' | 'start-menu-all' | 'taskbar' | 'launcher';
  enhanced: boolean;
  /** ZeroG added the flag (and can remove it). */
  managed: boolean;
}

export interface NativeLaunchInfo {
  /** Relaunch works on Windows and macOS; shortcuts are Antigravity's own on Windows, ZeroG's launcher app on macOS. */
  supported: boolean;
  exe: string | null;
  shortcuts: NativeShortcut[];
  shortcutsError: string | null;
  lastRelaunch: { at: string; line: string } | null;
  /** How to start Antigravity in enhanced mode by hand on this platform. */
  manualCommand: string;
}

/** Why the custom dictionary file could not be used as a whole. */
export interface CustomDictionaryError {
  code: 'syntax' | 'not_object' | 'not_file' | 'too_large' | 'read';
  message: string;
  line?: number;
  column?: number;
}

/** One entry or section of the custom dictionary that was left out. */
export interface CustomDictionaryIssue {
  code: 'unknown_lang' | 'not_object' | 'empty_key' | 'too_long' | 'bad_scope' | 'bad_value' | 'too_many';
  lang?: string;
  key?: string;
}

export interface CustomDictionaryInfo {
  path: string;
  exists: boolean;
  loadedAt: string | null;
  revision: number;
  languages: { lang: Locale; entries: number; blank: number }[];
  /** Set while the file is broken; the last good version stays in use. */
  error: CustomDictionaryError | null;
  issues: CustomDictionaryIssue[];
  skipped: number;
}

/** Working habits ZeroG can add to Antigravity's agent as plugin rules (off by default). */
export const AGENT_RULES = ['progressUpdates', 'efficientIO'] as const;

export type AgentRuleId = (typeof AGENT_RULES)[number];

/** A rule file of this plugin as Antigravity reports it (GetAllPlugins). */
export interface HostRuleView {
  path: string;
  /** always_on, manual, model_decision, glob… as Antigravity reads the file's front matter. */
  trigger?: string;
}

export interface AgentRuleState {
  id: AgentRuleId;
  /** File name inside the plugin's rules folder. */
  file: string;
  /** The setting is on. */
  enabled: boolean;
  /** ZeroG's file is on disk. */
  written: boolean;
  /** A file of that name exists that ZeroG did not write; it is left alone. */
  conflict: boolean;
  /** ZeroG's file differs from what this version writes (edited by hand or older); rewritten on the next change. */
  edited: boolean;
  bytes?: number;
  /** Antigravity lists the file among this plugin's rules; null when it could not be asked. */
  loaded: boolean | null;
  trigger?: string;
  /** Estimated tokens the rule adds to every turn (about 4 characters a token). */
  tokens: number;
  /** The exact file content. */
  text: string;
}

export interface AgentRulesInfo {
  /** Only the copy installed in Antigravity can write rules; a dev or standalone server cannot. */
  supported: boolean;
  reason?: 'not_installed';
  /** The plugin's rules folder. */
  dir?: string;
  rules: AgentRuleState[];
  /** Antigravity answered the check. */
  hostChecked?: boolean;
  error?: string;
}

/** Untranslated Antigravity UI texts seen while collecting, minus those the dictionary already lists. */
export interface NativeMissesResponse {
  collecting: boolean;
  language: Locale;
  misses: string[];
}

export interface NativeStatus {
  safeMode: boolean;
  platform: string;
  /**
   * available: the language has a translation (built in, from the custom dictionary, or both);
   * builtIn: ZeroG ships a table for it; custom: entries the custom dictionary adds for it.
   */
  translate: { enabled: boolean; language: Locale; available: boolean; builtIn: boolean; custom: number; collecting: boolean };
  /** In-window components: on when any of them is; hostKeys are Antigravity's own shortcuts read from its window. */
  enhance: { enabled: boolean; hostKeys: string[] };
  /** The bridge is polling for Antigravity windows. */
  active: boolean;
  endpoint: { state: DebugPortState; port: number | null; browser: string | null };
  windows: NativeWindow[];
  lastError: string | null;
  checkedAt: string;
  launch: NativeLaunchInfo;
}

/**
 * GET /api/native/brief: the status without the launch scan (the shortcuts, which on Windows are
 * listed by PowerShell, and the last relaunch), for what the panel polls outside the native settings.
 */
export interface NativeBrief extends Omit<NativeStatus, 'launch'> {
  launch: Pick<NativeLaunchInfo, 'supported' | 'exe'>;
}

export interface NativeAction {
  id: string;
  at: string;
  action: 'relaunch' | 'shortcuts-apply' | 'shortcuts-restore' | 'shortcuts-auto';
  ok: boolean;
  detail?: string;
}

export interface NativeShortcutResult {
  path: string;
  ok: boolean;
  changed: boolean;
  error?: string;
  note?: string;
}

export interface NativeShortcutsResponse {
  results: NativeShortcutResult[];
  status: NativeStatus;
}
