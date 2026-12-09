// Components ZeroG adds to Antigravity's own window (enhanced mode): options, shortcuts, feeds and replies.
import type { EffectLevel, EffectPalette } from '../comet.js';
import type { AccountQuotaSnap } from './accounts.js';
import type { AgentState, PlanItem, ToolKind } from './agents.js';
import type { ContextSeverity } from './context.js';
import type { DataTier } from './host.js';
import type { CurrencyCode } from './money.js';

export type QuotaViewMode = 'all' | 'gemini-dual';

export type NativeThemePreset = 'native' | 'oled' | 'grayscale' | 'nord' | 'warm';

export const CONTEXT_TARGETS = [0, 256_000, 500_000, 1_000_000] as const;

export const STALL_ALERT_SECS = [0, 30, 60, 90, 120, 180] as const;

export const SIDEBAR_PROJECT_LIMITS = [0, 3, 5, 8, 12] as const;

export interface WeeklyPaceRef {
  /** Expected remaining fraction (0–1) under a uniform 7-day burn rate. */
  expectedRemaining: number;
  /** Actual remaining minus expected remaining (>0 = ahead / under budget, <0 = burning faster than 7-day pace). */
  delta: number;
  /** Days elapsed in the current 7-day cycle (0–7). */
  dayElapsed: number;
}

export interface GitBranchInfo {
  name: string;
  current: boolean;
  upstream?: string;
  hash: string;
  committedAt?: string;
}

export interface NativeGitBranchesReply {
  current?: string;
  detached: boolean;
  changed: number;
  branches: GitBranchInfo[];
  workspacePath: string;
}

// ── Components ZeroG adds to Antigravity's own window (enhanced mode) ─────

/** Keyboard actions the in-window components offer; each can carry one shortcut. */
export const NATIVE_KEY_ACTIONS = ['palette', 'quickActions', 'focusInput', 'prevTurn', 'nextTurn', 'toggleCompact'] as const;

export type NativeKeyAction = (typeof NATIVE_KEY_ACTIONS)[number];

export interface NativeUi {
  /** Context ring, quota, last-call speed and draft size beside Antigravity's input box. */
  inputBar: boolean;
  /** ZeroG's sections in Antigravity's overview panel; the ov* switches pick which. */
  overview: boolean;
  /** 上下文: usage by kind, free space, turns left. */
  ovContext: boolean;
  /** 任务: the latest run — what the agent is doing, its plan, the steps so far. */
  ovTask: boolean;
  /** Model, tokens and cost on each of Antigravity's own subagent rows. */
  ovSubagents: boolean;
  /** After switching conversations, open the panel again when it was open. */
  ovKeepOpen: boolean;
  /** Keep the right overview panel pinned even when the Antigravity window gets narrow. */
  ovPinNarrow: boolean;
  /** One line under the input box: workspace, Git branch, turns, steps, tokens, cost, duration. */
  footer: boolean;
  /** Run time, approval wait, background tasks and ZeroG groups on sidebar conversations. */
  sidebar: boolean;
  /** Show compact creation date (MM/DD) before each sidebar conversation title. */
  sidebarDate: boolean;
  /** Pin a live "Active" monitor group at the top of the sidebar for running/waiting sessions. */
  sidebarActiveGroup: boolean;
  /** Default visible conversations per sidebar project (0 = show all). */
  sidebarProjectLimit: number;
  /** Custom context ceiling target (0 = model native max, or 256000 / 500000 / 1000000). */
  contextTarget: number;
  /** Warn when a running response produces no stream/step activity for this many seconds (0 = off). */
  stallAlertSec: number;
  /** Automatically expand collapsed thinking blocks once in the main conversation. */
  autoExpandThinking: boolean;
  /** Automatically collapse completed MCP tool cards once in the main conversation. */
  autoCollapseMcp: boolean;
  /** Built-in theme preset applied inside Antigravity's window. */
  themePreset: NativeThemePreset;
  /** Custom primary accent color (#rrggbb) or empty for native. */
  accentColor: string;
  /** Custom border radius override in px (-1 = native, 0–20). */
  borderRadius: number;
  /** Custom CSS injected at the end of ZeroG's stylesheet inside Antigravity. */
  customCss: string;
  /** What the agent did (commands, edits, failures) on each collapsed "worked for" row. */
  turnSummary: boolean;
  /** A thin rail beside the conversation: one mark per turn, failures and big edits stand out; click to jump. */
  turnRail: boolean;
  /** Remaining quota next to each model in Antigravity's model menu. */
  modelQuota: boolean;
  /** Quick actions for the open conversation in the title bar. */
  quickActions: boolean;
  /** Today's usage in the title bar: calls, tokens, estimated cost, the last 7 days. */
  todayUsage: boolean;
  /** The number of unread conversations at the start of the window title (taskbar, Alt+Tab). */
  titleUnread: boolean;
  /** Right-click a file in a reply: show it in the file manager, copy its path, put it in the message. */
  fileMenu: boolean;
  /** A long paste into the input box is saved as a file in the workspace and the message gets its path. */
  pasteToFile: boolean;
  /** ZeroG command palette inside Antigravity's window. */
  palette: boolean;
  /** A quiet line under each finished reply: model, tokens, cache hits and cost of that turn's calls. */
  replyStats: boolean;
  /** The selected model's remaining quota, traced along the input box's edge. */
  quotaHalo: boolean;
  /** one = the window with the least left; two = the 5-hour window on the edge, the weekly one just outside. */
  haloRings: 'one' | 'two';
  /** A light along the input box's edge while the agent works; amber while it waits for approval. */
  runGlow: boolean;
  /** A soft sheen over running conversations in the sidebar; amber while one waits for approval. */
  rowGlow: boolean;
  /** While a sidebar row has its comet, Antigravity's own loading dots on that row are hidden. */
  rowGlowHideSpinner: boolean;
  /** A small particle orb under the input box that takes the shape of what the agent is doing. */
  phaseOrb: boolean;
  /** How strongly the running effects show: light = the comet alone, bold = two comets and a stronger glow. */
  effectLevel: EffectLevel;
  /** Colours of the running effects and the orb. */
  effectPalette: EffectPalette;
  /** Speed of the comet in percent, 50–200. */
  effectSpeed: number;
  /** native = Antigravity's own spacing. */
  density: 'native' | 'compact';
  /** CSS font-family for interface and conversation text; empty = Antigravity's. */
  fontFamily: string;
  /**
   * Weight of ordinary text, 100–900; 0 = Antigravity's (350 for its own font; 400 once another font is
   * picked, since other fonts are drawn for 400). Bold and headings keep their own weights.
   */
  fontWeight: number;
  /** Conversation text size in px; 0 = Antigravity's. */
  fontSize: number;
  /** CSS font-family for code; empty = Antigravity's. */
  codeFont: string;
  userMessage: 'native' | 'accent' | 'wide';
  /** "Mod+Shift+K" style; Mod is Ctrl, or ⌘ on macOS. Empty = no shortcut. */
  shortcuts: Record<NativeKeyAction, string>;
}

export const DEFAULT_NATIVE_SHORTCUTS: Record<NativeKeyAction, string> = {
  palette: 'Mod+Shift+K',
  quickActions: 'Mod+Shift+L',
  focusInput: '',
  prevTurn: 'Alt+ArrowUp',
  nextTurn: 'Alt+ArrowDown',
  toggleCompact: '',
};

/** Components on, typography left to Antigravity until the user changes it. */
export const DEFAULT_NATIVE_UI: NativeUi = {
  inputBar: true,
  overview: true,
  ovContext: true,
  ovTask: true,
  ovSubagents: true,
  ovKeepOpen: true,
  ovPinNarrow: false,
  runGlow: true,
  rowGlow: true,
  rowGlowHideSpinner: true,
  phaseOrb: true,
  effectLevel: 'standard',
  effectPalette: 'orbit',
  effectSpeed: 100,
  footer: true,
  sidebar: true,
  sidebarDate: true,
  sidebarActiveGroup: true,
  sidebarProjectLimit: 0,
  contextTarget: 0,
  stallAlertSec: 60,
  autoExpandThinking: false,
  autoCollapseMcp: false,
  themePreset: 'native',
  accentColor: '',
  borderRadius: -1,
  customCss: '',
  turnSummary: true,
  turnRail: true,
  modelQuota: true,
  quickActions: true,
  todayUsage: true,
  titleUnread: true,
  fileMenu: true,
  pasteToFile: false,
  palette: true,
  replyStats: true,
  quotaHalo: true,
  haloRings: 'one',
  density: 'native',
  fontFamily: '',
  fontWeight: 0,
  fontSize: 0,
  codeFont: '',
  userMessage: 'native',
  shortcuts: DEFAULT_NATIVE_SHORTCUTS,
};

export interface NativeQuotaGroup {
  name: string;
  models: string[];
  buckets: NativeQuotaBucket[];
}

/** One quota bucket in the window's feed: official remaining and reset, plus ZeroG's estimates. */
export interface NativeQuotaBucket {
  window: string;
  remaining: number;
  resetAt?: string;
  /** Fitted pace over the current cycle (estimated); absent while readings are too few. */
  pace?: { perHour: number; low: number; high: number; points: number; spanHours: number };
  /** As QuotaBucketReport.forecast; absent until forecastIn is used up. */
  forecast?: { emptyAt?: string; earliest?: string; latest?: string; beforeReset: boolean; remainingAtReset?: number };
  /** 7-day uniform-pace reference for weekly buckets. */
  weeklyRef?: WeeklyPaceRef;
}

export interface NativeRowState {
  state: AgentState;
  /** When the current run started, or when the step awaiting approval was reached. */
  since?: string;
  steps: number;
  /** The agent's own plan (update_steps), when it keeps one. */
  plan?: { done: number; total: number };
  current?: { kind?: ToolKind; target?: string };
  background: number;
  /** Subagents of this conversation running right now, from Antigravity's own list; absent when none. */
  subagents?: number;
}

export interface NativeTurnSummary {
  index: number;
  /** First characters of the user's message, to find it on the page. */
  key: string;
  /** The turn's user message and its last step, numbered as Antigravity numbers steps on the page (data-step-index). */
  step: number;
  endStep: number;
  steps: number;
  tools: Partial<Record<ToolKind, number>>;
  errors: number;
  durationMs?: number;
  /** The turn's model calls; absent when it made none. */
  usage?: NativeTurnUsage;
}

/** One turn's model calls: official token counts and timings; the cost is an estimate from the price table. */
export interface NativeTurnUsage {
  calls: number;
  input: number;
  cacheRead: number;
  output: number;
  /** Extra attempts Antigravity made after failed calls. */
  retries: number;
  /** Models by number of calls, most used first. */
  models: { label: string; calls: number }[];
  /** Only when every call has a price. */
  cost?: { amount: number; currency: CurrencyCode };
  /** Medians over the turn's calls that were long enough to time. */
  tps?: number;
  ttftMs?: number;
}

/** One model call of a conversation, for the charts in the window (asked for when a card opens). */
export interface NativeCall {
  /** Number of the call in the conversation, from 1. */
  n: number;
  step: number;
  at?: string;
  model: string;
  input: number;
  cacheRead: number;
  output: number;
  /** Output speed; absent when the stream was too short to time. */
  tps?: number;
  ttftMs?: number;
  retries: number;
}

export interface NativeCallsReply {
  /** The latest calls, oldest first (at most MAX_NATIVE_CALLS). */
  calls: NativeCall[];
  /** Calls in the whole conversation. */
  total: number;
}

export const MAX_NATIVE_CALLS = 2000;

/** What the in-window components show; pushed by ZeroG whenever it changes. */
export interface NativeFeed {
  at: string;
  quota: NativeQuotaGroup[] | null;
  /** Rows to mark in Antigravity's sidebar, by conversation id (running and waiting ones only). */
  rows: Record<string, NativeRowState>;
  /** Group colour of conversations the user put in a ZeroG group. */
  groups: Record<string, { name: string; color: number }>;
  /** Creation timestamps (ISO) for sidebar conversations, by id. */
  dates?: Record<string, string>;
  /** Titles for running/waiting sidebar conversations, by id. */
  titles?: Record<string, string>;
  conversation: NativeConversationFeed | null;
  /** One-click switching, where the Windows Credential Manager is there; absent otherwise. */
  accounts?: NativeAccounts | null;
  /**
   * Conversations Antigravity counts as unread (marked unread, or changed since the user last opened
   * them), idle, listed in the sidebar, other than the one open in this window. Absent when unknown.
   */
  unread?: number;
  /** A newer ZeroG for the title bar; absent when there is none, or the user put it off or skipped it. */
  update?: NativeUpdate;
}

export interface NativeUpdate {
  /** The newer version; for "updated", the version now running. */
  version: string;
  /** The version running now. */
  current: string;
  /**
   * available: found, not installed. updating: being installed; ZeroG restarts into it by itself.
   * ready: installed, a restart of the ZeroG service finishes it. updated: just switched to it.
   */
  state: 'available' | 'updating' | 'ready' | 'updated';
  /** One click can install it here: an installed copy, a package for this system, not rolled back before. */
  installable: boolean;
  /** Download progress, 0–1, while updating. */
  progress?: number;
  /** Why the last attempt failed (technical, English). */
  error?: string;
  /** What kind of failure that was, for a line in the window's language. */
  errorCode?: string;
  /** While updating: the step under way. */
  stage?: 'download' | 'verify' | 'install' | 'restart';
  /** While downloading: seconds left, when known. */
  eta?: number;
  channel?: 'stable' | 'beta';
  importance?: 'normal' | 'important' | 'critical';
  /** Package size in bytes. */
  size?: number;
  /** The release's checksum list is signed (and checked against ZeroG's key before installing). */
  signed?: boolean;
  publishedAt?: string;
  /** The first entries of the release notes (for "updated", of the version now running). */
  notes?: NativeNote[];
  /** How many entries the notes have in all. */
  noteCount?: number;
}

export type NativeNoteKind = 'added' | 'changed' | 'fixed' | 'security' | 'removed';

/** One entry of a release's notes, shortened to its lead. */
export interface NativeNote {
  kind: NativeNoteKind;
  text: string;
}

/** Today's usage for the title bar, from the same records as the Usage page. */
export interface NativeTodayReply {
  today: { calls: number; input: number; cacheRead: number; output: number };
  /** Estimated cost of today's calls; absent when no price table applies. */
  cost?: { amount: number; currency: CurrencyCode };
  /** Some of today's calls are of a model without a price: the cost leaves them out. */
  partial: boolean;
  /** Tokens per day, oldest first, the last entry today (local dates). */
  days: Array<{ date: string; tokens: number; calls: number }>;
  at: string;
}

/** An account the window can switch to: its sign-in is saved. */
export interface NativeAccountPick {
  id: string;
  /** The user's note, else the masked address. */
  label: string;
  plan?: string;
  /** Last quota reading while it was signed in (official values, possibly old). */
  quota?: { at: string; groups: AccountQuotaSnap[] };
}

export interface NativeAccounts {
  /** Label of the signed-in account. */
  current?: string;
  /** Other accounts with a saved sign-in. */
  others: NativeAccountPick[];
  /** A switch is under way. */
  busy: boolean;
}

/**
 * Turns left before the context fills, estimated from the conversation's own
 * recent turns (see contextRunway). An estimate, never an official figure.
 */
export interface ContextRunway {
  /** Median turns left; absent until enough complete turns were seen. */
  turns?: number;
  /** Range from the 25th–75th percentile of per-turn growth. */
  low?: number;
  high?: number;
  /** Median context growth per turn, in tokens (0 while too few samples). */
  perTurn: number;
  /** Turns the estimate is based on. */
  samples: number;
  /** Further usable turns needed before there is an estimate (set only while `turns` is absent). */
  needed?: number;
  remaining: number;
  limit: number;
  /** 'compaction': the size at which this conversation last compacted; 'max': the model's window. */
  limitSource: 'max' | 'compaction';
}

export interface NativeConversationFeed {
  id: string;
  title: string;
  state: AgentState;
  stepCount: number;
  turns: number;
  createdAt?: string;
  modifiedAt?: string;
  context?: {
    used: number;
    max: number;
    /** User-selected target ceiling (256K / 500K / 1M) when overriding the model's native max. */
    target?: number;
    /** Original model context max when overridden by `target`. */
    nativeMax?: number;
    utilization: number;
    severity: ContextSeverity;
    callsUntilFull?: number;
    runway?: ContextRunway;
    compactions: number;
    model?: string;
    source: DataTier;
    /** Antigravity's own token groups (CHAT_MESSAGES, TOOLS, SYSTEM_PROMPT, …) of the latest call. */
    parts?: { type: string; tokens: number }[];
    /** Time of the model call the figures come from. */
    at?: string;
  };
  /** Latest step/activity timestamp for stream-stall detection. */
  lastActivityAt?: string;
  tokens?: { input: number; output: number; cacheRead: number; calls: number };
  cost?: { amount: number; currency: CurrencyCode };
  /** Median output speed of the last few calls long enough to time (see recentSpeed). */
  speed?: { tps: number; samples: number; ttftMs?: number; at?: string; model?: string };
  workspace?: { path: string; name: string };
  git?: { branch?: string; detached: boolean; ahead?: number; behind?: number; changed: number; conflicts: number } | { error: string };
  marks: { starred: boolean; pinned: boolean };
  summaries: NativeTurnSummary[];
  /** The latest run, from the conversation's steps; absent before the first message. */
  task?: NativeTaskFeed;
}

/** The conversation's latest run: everything after the user's last message, from Antigravity's step records. */
export interface NativeTaskFeed {
  /** The user's message that started the run. */
  step: number;
  startedAt?: string;
  /** Time of the run's last step (the run's end once it stopped). */
  lastAt?: string;
  /** Steps after the message. */
  steps: number;
  tools: Partial<Record<ToolKind, number>>;
  /** Tool steps that failed (an error, or a command with a non-zero exit code). */
  errors: number;
  /** The plan as the agent last wrote it during this run (update_steps); absent when it wrote none. */
  plan?: { items: PlanItem[]; done: number; total: number };
  /** The step in progress while the agent runs or waits. */
  current?: { kind?: ToolKind; target?: string; since?: string; waiting: boolean };
  /** The run's tool steps in order, the latest MAX_TASK_TRAIL of them. */
  trail: NativeTrailStep[];
  /** Tool steps before the first one in trail. */
  earlier: number;
  background: number;
}

export interface NativeTrailStep {
  step: number;
  kind: ToolKind;
  state: 'done' | 'error' | 'running' | 'waiting' | 'cancelled';
  /** File, command or query, shortened. */
  target?: string;
  ms?: number;
}

export const MAX_TASK_TRAIL = 48;

/** A subagent's model calls (official token counts; the cost is an estimate from the price table). */
export interface NativeSubagentStats {
  id: string;
  calls: number;
  input: number;
  cacheRead: number;
  output: number;
  retries: number;
  models: { label: string; calls: number }[];
  cost?: { amount: number; currency: CurrencyCode };
  tps?: number;
  ttftMs?: number;
  /** Its context window at its latest call. */
  context?: { used: number; max: number; utilization: number; severity: ContextSeverity };
  /** Time of its latest call. */
  at?: string;
}

export interface NativeSubagentsReply {
  /** The subagents asked for that belong to the conversation and made calls. */
  items: NativeSubagentStats[];
}

export const MAX_SUBAGENT_ASK = 24;
