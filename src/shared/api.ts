import type { UpdateSettings } from './update.js';
/**
 * Contract between the ZeroG sidecar server and the UI.
 * Plain types only: the server validates host data with zod before it ever
 * reaches these shapes, so the UI can trust them.
 */
import type { EffectLevel, EffectPalette } from './comet.js';

/** Where a number came from. Shown next to every metric in the UI. */
export type DataTier = 'official' | 'parsed' | 'estimated';

export type ConnectionSource = 'sidecar-env' | 'daemon-file' | 'none';

export interface HostConnection {
  connected: boolean;
  source: ConnectionSource;
  lsVersion?: string;
  /** Machine-readable reason when not connected. */
  error?: 'not-found' | 'unreachable' | 'timeout' | 'incompatible' | 'unknown';
  errorDetail?: string;
  checkedAt: string;
}

export interface MetaResponse {
  name: 'ZeroG-AGY-Toolkit';
  version: string;
  mode: 'sidecar' | 'standalone';
  platform: string;
  nodeVersion: string;
  dataDir: string;
  appDataDir: string;
  host: HostConnection;
  startedAt: string;
}

export interface Account {
  name: string;
  email: string;
  planName?: string;
  tierName?: string;
  tierId?: string;
  /** e.g. TEAMS_TIER_PRO, as the host names it. */
  teamsTier?: string;
  avatarDataUrl?: string;
  /** What the plan allows, as the host reports it. */
  features?: AccountFeatures;
}

export interface AccountFeatures {
  webSearch?: boolean;
  browser?: boolean;
  background?: boolean;
  mcp?: boolean;
  autoRunCommands?: boolean;
  knowledgeBase?: boolean;
}

/** From the host's GetAuthStatus: whether its Google sign-in is still valid. */
export interface AuthStatus {
  valid: boolean;
  scopes: number;
}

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

export interface QuotaBucket {
  id: string;
  label: string;
  /** "5h", "weekly", or whatever the host reports. */
  window: string;
  /** 0..1 — the host only reports a fraction, never absolute numbers. */
  remainingFraction: number;
  resetTime?: string;
}

export interface QuotaGroup {
  name: string;
  description?: string;
  buckets: QuotaBucket[];
}

export interface ModelInfo {
  id: string;
  label: string;
  provider?: string;
  maxContextTokens?: number;
  maxOutputTokens?: number;
  supportsThinking?: boolean;
  supportsImages?: boolean;
  recommended?: boolean;
  remainingFraction?: number;
  resetTime?: string;
}

export interface SidecarInfo {
  id: string;
  name: string;
  status: string;
  running: boolean;
  bundled: boolean;
  startedAt?: string;
}

export interface HostSnapshot {
  connection: HostConnection;
  account: Account | null;
  auth?: AuthStatus | null;
  quota: QuotaGroup[] | null;
  models: ModelInfo[];
  sidecars: SidecarInfo[];
  fetchedAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  status: string;
  running: boolean;
  stepCount: number;
  createdAt?: string;
  modifiedAt?: string;
  lastUserInputAt?: string;
  workspaces: string[];
  projectId?: string;
  /** Root conversation when another agent started this one (loaded conversations only). */
  rootId?: string;
  /** Conversation this one was forked from (loaded conversations only). */
  forkParentId?: string;
}

export interface SessionsResponse {
  sessions: SessionSummary[];
  source: DataTier;
  fetchedAt: string;
}

export interface SearchHit {
  id: string;
  title: string;
  workspace?: string;
  snippet?: string;
  /** Step the full-text match came from, when the host reports one. */
  matchedStepIndex?: number;
  matchSource?: 'user' | 'agent' | 'title' | 'other';
  modifiedAt?: string;
}

export interface SearchResponse {
  query: string;
  hits: SearchHit[];
  source: DataTier;
}

export interface TokenTotals {
  input: number;
  cacheRead: number;
  output: number;
  thinking: number;
  calls: number;
}

/**
 * The "tokens" figure everywhere in ZeroG: new prompt tokens plus output (thinking included).
 * Cache reads stay out of it and are always shown on their own: every call reads the whole
 * conversation again from the cache, so they grow with each call (a long conversation reads
 * tens of millions) and make up nine tenths of any sum that includes them, at a tenth of the price.
 */
export const tokensUsed = (t: { input: number; output: number }): number => t.input + t.output;

export interface UsageDay extends TokenTotals {
  date: string; // YYYY-MM-DD in the server's local time zone
}

export interface UsageByKey extends TokenTotals {
  key: string;
  label: string;
  ttftMedianMs?: number;
  /** First token + streaming, median over calls that report both. */
  responseMedianMs?: number;
  /** Output tokens per second while streaming, median over calls. */
  outputTps?: number;
  /** Calls that needed at least one retry, and the retries they took. */
  retriedCalls: number;
  retries: number;
  estimatedCostUsd?: number;
  /** A conversation from another computer (multi-device usage): nothing to open here. */
  remote?: boolean;
}

export interface LatencyStats {
  ttftP50Ms?: number;
  ttftP90Ms?: number;
  streamP50Ms?: number;
  /** Whole response time (first token + streaming), over calls that report both. */
  responseP50Ms?: number;
  responseP90Ms?: number;
  /** Output tokens per second of streaming, median over calls. */
  outputTps?: number;
}

/** A time bucket of usage; `start` is the bucket's first instant (local time). */
export interface UsageBucket extends TokenTotals {
  key: string;
  start: string;
}

/**
 * From the host's retry records on calls that produced a response. Calls that
 * failed for good are not in the host's generation list, so this is the share
 * of answered calls that needed no retry, not an overall success rate.
 */
export interface ReliabilityStats {
  calls: number;
  retriedCalls: number;
  retries: number;
  firstTryRate?: number;
}

/** Context compactions: a call whose checkpoint index is higher than the previous call's. */
export interface CompactionStats {
  total: number;
  sessions: number;
  events: { sessionId: string; title: string; time?: string; checkpoint: number; contextBefore?: number; contextAfter?: number }[];
}

export type InsightSeverity = 'info' | 'notice' | 'warn';

/** A finding from local analysis. Always tier "estimated"; `basis` says how it was computed. */
export interface UsageInsight {
  id: 'spike' | 'cache-drop' | 'speed-drop' | 'speed-rise' | 'ttft-rise' | 'heavy-session';
  severity: InsightSeverity;
  /** i18n key + params for the finding and for its basis. */
  key: string;
  params: Record<string, string | number>;
  basisKey: string;
  basisParams: Record<string, string | number>;
  sessionId?: string;
}

/** Linear trend of daily tokens, projected forward. Estimated, never official. */
export interface UsageForecast {
  method: 'linear-daily';
  /** Complete days fitted (today, still in progress, is left out). */
  basisDays: number;
  activeDays: number;
  horizonDays: number;
  expected: number;
  low: number;
  high: number;
  /** Change in tokens per day per day, from the fitted line. */
  slopePerDay: number;
  /** Coefficient of determination of the fit, 0..1. */
  r2: number;
  meanPerDay: number;
}

export interface UsageSeries {
  /** Last 48 hours, one bucket per local hour. */
  hourly: UsageBucket[];
  /** Calls and tokens by local hour of day (0–23) over the range. */
  hourOfDay: UsageBucket[];
  /** Weeks start on Monday. */
  weekly: UsageBucket[];
  monthly: UsageBucket[];
  yearly: UsageBucket[];
}

/** Time ranges of the usage page; quota-* follow Antigravity's own quota cycles. */
export type UsageRange = 'today' | '24h' | 'yesterday' | 'week' | 'month' | '7d' | '30d' | '90d' | '365d' | 'all' | 'quota-weekly' | 'quota-5h' | 'custom';

/** A quota window's current cycle: one window length before the reset Antigravity reports. */
export interface UsageQuotaCycle {
  window: string;
  start: string;
  reset: string;
}

/** Cross-filters of the usage page; a missing key means "all". account "" = not known. */
export interface UsageFilters {
  model?: string;
  workspace?: string;
  session?: string;
  account?: string;
  /** Device id from the shared usage folder. */
  device?: string;
}

export interface UsageFacet {
  key: string;
  label: string;
  calls: number;
  tokens: number;
}

export interface UsageFacets {
  models: UsageFacet[];
  workspaces: UsageFacet[];
  /** Inferred from ZeroG's sign-in log; key "" = calls with no known account. */
  accounts: UsageFacet[];
  /** Only while multi-device usage is on: this computer first, then the others. */
  devices: UsageFacet[];
}

export type UsageRequestFlag = 'retried' | 'cacheDrop' | 'compaction';
export type UsageRequestSort = 'time' | 'tokens' | 'output' | 'ttft' | 'cost';

/** One model call, as Antigravity recorded it, with flags derived from its conversation. */
export interface UsageRequest {
  sessionId: string;
  title: string;
  workspace: string;
  ordinal: number;
  stepIndex: number;
  time?: string;
  /** No transcript time: `time` is the conversation's last change (an upper bound). */
  timeFromSession: boolean;
  model: string;
  modelLabel?: string;
  input: number;
  cacheRead: number;
  output: number;
  thinking: number;
  cacheHit?: number;
  /** The previous call of the same conversation, for the cache-drop basis. */
  prevCacheHit?: number;
  ttftMs?: number;
  streamMs?: number;
  outputTps?: number;
  contextUsed: number;
  contextMax: number;
  retries: number;
  checkpoint: number;
  /** The checkpoint index rose over the previous call: the context was compacted. */
  compaction: boolean;
  cacheDrop: boolean;
  /** Account signed in at the time, from ZeroG's sign-in log (inferred). */
  account?: string;
  /** Device the call was made on, while multi-device usage is on. */
  device?: string;
  /** Read from another computer's usage file: there is no conversation to open here. */
  remote?: boolean;
  /** Name of that computer. */
  deviceName?: string;
  costUsd?: number;
}

export interface UsageRequestsResponse {
  range: UsageRange;
  from: string;
  to: string;
  filters: UsageFilters;
  sessionTitle?: string;
  /** Calls matching range and filters, before the flag filter; and how many carry each flag. */
  counts: { calls: number; retried: number; cacheDrop: number; compaction: number };
  /** Rows after the flag filter, before paging. */
  total: number;
  offset: number;
  limit: number;
  rows: UsageRequest[];
  /** First moment ZeroG's sign-in log covers (accounts before it are unknown). */
  accountsSince?: string;
  generatedAt: string;
}

export interface UsageReport {
  /** Set by /api/usage: the range, filters and what can be picked. */
  range?: UsageRange;
  filters?: UsageFilters;
  facets?: UsageFacets;
  cycles?: UsageQuotaCycle[];
  sessionTitle?: string;
  accountsSince?: string;
  /** Calls in the range and filters that carry each request flag. */
  requestFlags?: { retried: number; cacheDrop: number; compaction: number };
  days: number;
  from: string;
  to: string;
  totals: TokenTotals;
  today: TokenTotals;
  cacheHitRate?: number;
  latency: LatencyStats;
  daily: UsageDay[];
  series: UsageSeries;
  reliability: ReliabilityStats;
  compactions: CompactionStats;
  insights: UsageInsight[];
  forecast?: UsageForecast;
  /** The most recent completed call in the range (the host reports no in-flight token counts). */
  lastCall?: { time: string; model: string; modelLabel?: string; output: number; ttftMs?: number; streamMs?: number; outputTps?: number };
  byModel: UsageByKey[];
  bySession: UsageByKey[];
  byWorkspace: UsageByKey[];
  /** Only while multi-device usage is on. */
  byDevice?: UsageByKey[];
  /** This computer's device id, while multi-device usage is on. */
  localDevice?: string;
  estimatedCostUsd?: number;
  /** Models seen without a configured price — cost is incomplete for them. */
  unpricedModels: string[];
  sessionsScanned: number;
  sessionsFailed: number;
  sources: { tokens: DataTier; timestamps: DataTier; cost: DataTier };
  generatedAt: string;
}

export interface ContextGroup {
  name: string;
  type: string;
  tokens: number;
  children: { name: string; tokens: number }[];
}

export interface ContextPoint {
  index: number;
  stepIndex: number;
  time?: string;
  used: number;
  max: number;
  /** Share of this call's prompt served from the cache (official usage). */
  cacheHit?: number;
}

/**
 * What the conversation part of the context is made of. Each message in the
 * host's breakdown is tied to a step; the step's own type says which part it is.
 */
export type ContextPart = 'user' | 'assistant' | 'files' | 'tools' | 'system' | 'checkpoint' | 'other';

export interface ContextCompaction {
  index: number;
  stepIndex: number;
  time?: string;
  checkpoint: number;
  before: number;
  after: number;
}

export type ContextSeverity = 'ok' | 'notice' | 'warn' | 'critical';

export interface ContextAdvice {
  id: string;
  severity: ContextSeverity;
  /** i18n key + params; the UI renders the text in the selected language. */
  key: string;
  params?: Record<string, string | number>;
}

export interface ContextReport {
  session: SessionSummary;
  model?: string;
  used: number;
  max: number;
  utilization: number;
  groups: ContextGroup[];
  series: ContextPoint[];
  heaviestMessages: { name: string; tokens: number; stepIndex?: number; part?: ContextPart; tool?: string; target?: string }[];
  /** Tokens per part; `attributed` is false when the steps could not be read and tool output stays in "other". */
  composition?: { parts: Record<ContextPart, number>; attributed: boolean };
  cache: { overall?: number; recent?: number };
  /** Compactions found in this conversation, oldest first. */
  compactions: ContextCompaction[];
  /** Same as compactions.length (kept for older UI code). */
  checkpoints: number;
  generations: number;
  avgGrowthPerCall: number;
  callsUntilFull?: number;
  /** Turns left, from the conversation's own turns; absent when its turns could not be read. */
  runway?: ContextRunway;
  health: { score: number; severity: ContextSeverity };
  advice: ContextAdvice[];
  source: DataTier;
  generatedAt: string;
}

export type ThemeMode = 'system' | 'dark' | 'light';
export type MotionMode = 'full' | 'reduced' | 'off';
export type Density = 'comfortable' | 'compact';

export const LOCALES = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'ru', 'it', 'vi', 'tr', 'pl', 'cs', 'ar', 'id', 'th'] as const;
/** Languages written right to left: the panel turns its layout around for them. */
export const RTL_LOCALES: readonly Locale[] = ['ar'];
export type Locale = (typeof LOCALES)[number];
/** Languages with a built-in translation of Antigravity's own interface (src/native/i18n), in LOCALES order. */
export const NATIVE_TRANSLATION_LOCALES: readonly Locale[] = ['zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'ru', 'vi', 'tr', 'th'];

export interface PriceRule {
  /** Matched against the model id, case-insensitive; `*` is a wildcard. */
  pattern: string;
  inputPerMTok: number;
  outputPerMTok: number;
  cacheReadPerMTok: number;
  /** Higher rates for the whole call once its prompt (input + cache read) is above `above` tokens. */
  longContext?: { above: number; inputPerMTok: number; outputPerMTok: number; cacheReadPerMTok: number };
}

/** Where cost estimates take their prices from. */
export type PricingSource = 'preset' | 'custom';
/** Built-in prices: what applies today (launch prices while they last), or the regular list price. */
export type PricingMode = 'current' | 'standard';

export interface PresetPrice {
  inputPerMTok: number;
  outputPerMTok: number;
  cacheReadPerMTok: number;
}

/** One model of ZeroG's built-in price list, as the provider publishes it. */
export interface PresetModel {
  /** Display name. */
  label: string;
  /** Model id patterns as Antigravity reports them. */
  patterns: string[];
  provider: 'google' | 'anthropic';
  standard: PresetPrice;
  /** A lower launch price the provider has announced, valid through `until` (inclusive, provider's date). */
  launch?: PresetPrice & { until: string };
  longContext?: PresetPrice & { above: number };
  /** Why a pattern maps to this model when the id alone does not say so. */
  basis?: 'host-label';
}

export interface PricingPresetInfo {
  /** Day the prices were read from the providers' pages. */
  checkedAt: string;
  sources: { provider: PresetModel['provider']; url: string }[];
  models: PresetModel[];
}

/**
 * Settings that belong to this computer: the folder shared with the user's other computers,
 * this computer's name in it, and when exchange rates were last fetched. Never exported,
 * imported or reset.
 */
export const LOCAL_SETTINGS = ['shareDir', 'shareDeviceName', 'fxFetchedAt', 'proxy', 'sshUsageHosts', 'ai'] as const;
/** The `format` of a file written by 导出设置. */
export const SETTINGS_FILE_FORMAT = 'zerog-settings';

export type SettingsBackupReason = 'import' | 'reset' | 'restore';
/** A copy of the settings taken before an import, a reset or a restore replaced them. */
export interface SettingsBackup {
  id: string;
  at: string;
  reason: SettingsBackupReason;
}
/** A setting from a file that was not taken: this computer's own, unknown to this version, or not a valid value. */
export interface SettingsSkip {
  key: string;
  reason: 'local' | 'unknown' | 'invalid';
}
/** What importing a file would change; keys are settings names, `nativeUi.x` for window options. */
export interface SettingsImportPreview {
  changed: string[];
  skipped: SettingsSkip[];
  exportedAt?: string;
  /** The ZeroG version that wrote the file. */
  app?: string;
}
export interface SettingsChangeResult {
  settings: Settings;
  changed: string[];
  skipped: SettingsSkip[];
  /** The copy taken first; null when nothing changed and nothing was saved. */
  backup: SettingsBackup | null;
}
/** A settings pull (shared folder or SSH host) without apply: what it would change. */
export interface SettingsPullPreview {
  /** The SSH host it was read from; absent for the shared folder. */
  host?: string;
  preview: SettingsImportPreview;
  /** Sent back as `expect` with apply, so only the file that was shown is taken. */
  digest: string;
}
/** A settings pull with apply. */
export type SettingsPullResult = SettingsChangeResult & { applied: true; host?: string };

export interface Settings {
  /** The interface language in use: the system's while languageFollowsSystem is on. */
  language: Locale;
  /** Use the computer's display language (English when ZeroG does not have it); picking a language turns this off. */
  languageFollowsSystem: boolean;
  theme: ThemeMode;
  motion: MotionMode;
  density: Density;
  pricing: PriceRule[];
  pricingNote: string;
  /** preset: ZeroG's built-in list (sources and date shown); custom: the table above. */
  pricingSource: PricingSource;
  pricingMode: PricingMode;
  /** In-panel notices when an Antigravity task finishes or waits for approval. */
  taskNotify: TaskNotify;
  /** Experimental: translate Antigravity's own interface into the interface language (needs Antigravity's debug port). */
  nativeTranslate: boolean;
  /** Remember Antigravity UI texts that have no translation yet, to add them to the custom dictionary (kept in the window only). */
  nativeCollectMisses: boolean;
  /** Plugin rule: short progress updates while the agent works (off by default). */
  agentRuleProgress: boolean;
  /** Plugin rule: batch independent searches and reads, read only what is needed (off by default). */
  agentRuleEfficientIO: boolean;
  /** Currency for cost estimates; any currency other than USD needs a rate in fxRates. */
  currency: Currency;
  /** Units of each currency per US dollar, each with where it came from. */
  fxRates: Partial<Record<CurrencyCode, FxRate>>;
  /** Fetch the ECB reference rates once a day (off unless the user turns it on). */
  fxAuto: boolean;
  /** Last successful ECB fetch (ISO time), '' when never. */
  fxFetchedAt: string;
  /** Folder for multi-device usage files ("" = off). */
  shareDir: string;
  /** This computer's name in other devices' usage ("" = the computer name). */
  shareDeviceName: string;
  /** Whether conversation titles go into this device's usage file. */
  shareTitles: boolean;
  dashboard: DashboardLayout;
  quotaAlerts: QuotaAlerts;
  systemNotify: SystemNotify;
  /** Local search index of conversations (commands, paths, code, messages). */
  sessionIndex: boolean;
  /** Components ZeroG adds to Antigravity's own window (needs enhanced mode). */
  nativeUi: NativeUi;
  /** In-app updates from the official GitHub releases. */
  updates: UpdateSettings;
  /** Reading the quota of saved accounts that are not signed in, through Antigravity's official CLI (agy). */
  accountRefresh: AccountRefreshSettings;
  /** What happens when the signed-in account runs low and a saved account has more left. */
  accountAutoSwitch: AccountAutoSwitchSettings;
  /** The tray (Windows) / menu bar (macOS) / notification area (Linux) icon, which stays after Antigravity closes. */
  tray: TraySettings;
  /** Standalone global proxy (without TUN) applied when launching Antigravity and its shortcuts. */
  proxy: ProxySettings;
  /** macOS: on a cold start without a debug port, automatically relaunch Antigravity once with enhanced-mode flags (anti-loop protected). */
  nativeAutoRelaunchMac: boolean;
  /** Quota view filter: all model groups, or side-by-side Gemini 5h/Weekly dual windows only. */
  quotaView: QuotaViewMode;
  /** Include local `agy` CLI usage and safety-precheck model calls in unified Usage totals. */
  includeCliUsage: boolean;
  /** SSH host aliases/targets whose cached remote sessions & usage merge into Usage. */
  sshUsageHosts: string[];
  /** Optional M6 AI helpers, custom LLM providers (OpenAI / Responses / Anthropic / Gemini) and external subagents. */
  ai: AiSettings;
}

export type AiProtocol = 'openai' | 'openai-responses' | 'anthropic' | 'gemini';

export interface AiProviderConfig {
  id: string;
  name: string;
  protocol: AiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  enabled: boolean;
}

export interface AiProviderSummary {
  id: string;
  name: string;
  protocol: AiProtocol;
  baseUrl: string;
  model: string;
  enabled: boolean;
  hasKey: boolean;
  maskedKey: string;
}

export interface CustomCliAgentConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  enabled: boolean;
}

export interface CustomCliAgentSummary extends CustomCliAgentConfig {
  available: boolean;
  resolvedPath?: string;
}

export interface AiSettings {
  defaultProviderId: string;
  translateThinking: boolean;
  translateTitles: boolean;
  tabComplete: boolean;
  promptEnhance: boolean;
  providers: AiProviderConfig[];
  /** Opt-in: lets Antigravity delegate tasks to configured custom models & local CLI agents via ZeroG MCP. */
  allowMcpDelegation?: boolean;
  /** Opt-in: lets external MCP clients (Claude Code, Codex, scripts) delegate tasks to local `agy` CLI via ZeroG. */
  allowExternalToAgy?: boolean;
  /** User-defined local CLI agent profiles (prompts always go on stdin, never through a shell). */
  customClis?: CustomCliAgentConfig[];
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  defaultProviderId: '',
  translateThinking: false,
  translateTitles: false,
  tabComplete: false,
  promptEnhance: false,
  providers: [],
  allowMcpDelegation: false,
  allowExternalToAgy: false,
  customClis: [],
};

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiChatResponse {
  text: string;
  model: string;
  providerId: string;
  providerName: string;
  latencyMs: number;
  usage?: { input?: number; output?: number };
}

export interface AiTestResult {
  ok: boolean;
  latencyMs?: number;
  model?: string;
  reply?: string;
  error?: string;
  checkedAt: string;
}

export interface ExternalCliInfo {
  available: boolean;
  path?: string;
}

export interface DiscoveredModel {
  id: string;
  label: string;
  isDefault?: boolean;
  hidden?: boolean;
  source: 'live' | 'cache' | 'config' | 'builtin';
}

export interface CliModelsResult {
  target: BuiltinCliTarget;
  available: boolean;
  defaultModel?: string;
  configuredModel?: string;
  models: DiscoveredModel[];
  source: 'live' | 'cache' | 'config' | 'builtin' | 'none';
  fetchedAt: string;
  error?: string;
}

export interface ProviderModelsResult {
  models: DiscoveredModel[];
  fetchedAt: string;
  error?: string;
}

export type BuiltinCliTarget = 'codex' | 'claude' | 'gemini' | 'agy';
export type ExternalSubagentTarget = BuiltinCliTarget | 'custom' | 'provider';

export interface ExternalCliDetectionMap {
  codex: ExternalCliInfo;
  claude: ExternalCliInfo;
  gemini: ExternalCliInfo;
  agy: ExternalCliInfo;
}

export interface ExternalSubagentRun {
  id: string;
  target: ExternalSubagentTarget;
  providerId?: string;
  providerName?: string;
  cliId?: string;
  cliName?: string;
  model?: string;
  prompt: string;
  cwd?: string;
  source?: 'ui' | 'mcp';
  depth?: number;
  status: 'running' | 'done' | 'error' | 'cancelled';
  startedAt: string;
  finishedAt?: string;
  exitCode?: number;
  usage?: { input?: number; output?: number };
  output: string;
  error?: string;
}

export interface DelegationMcpConfigSnippet {
  mcpServers: {
    'zerog-delegation': {
      command: string;
      args: string[];
      env?: Record<string, string>;
    };
  };
}

export interface AiStatusResponse {
  defaultProviderId: string;
  translateThinking: boolean;
  translateTitles: boolean;
  tabComplete: boolean;
  promptEnhance: boolean;
  allowMcpDelegation: boolean;
  allowExternalToAgy: boolean;
  providers: AiProviderSummary[];
  customClis: CustomCliAgentSummary[];
  clis: { codex: ExternalCliInfo; claude: ExternalCliInfo; gemini?: ExternalCliInfo; agy?: ExternalCliInfo };
  allClis: ExternalCliDetectionMap;
  recentRuns: ExternalSubagentRun[];
  delegationMcpConfig?: DelegationMcpConfigSnippet;
}

export interface DelegationTargetsResponse {
  allowMcpDelegation: boolean;
  allowExternalToAgy: boolean;
  defaultProviderId: string;
  providers: AiProviderSummary[];
  clis: ExternalCliDetectionMap;
  cliModels?: Partial<Record<BuiltinCliTarget, CliModelsResult>>;
  customClis: CustomCliAgentSummary[];
  activeRuns: ExternalSubagentRun[];
}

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

export interface ProxySettings {
  enabled: boolean;
  /** http://, https://, socks5:// or socks5h:// (optional username:password@host:port). */
  url: string;
  /** Pass --disable-http2 (and GODEBUG=http2client=0) when launching Antigravity. */
  forceHttp1: boolean;
}

export interface DetectedProxy {
  url: string;
  protocol: 'http' | 'socks5';
  port: number;
  source: 'port' | 'system' | 'env';
  label: string;
}

export interface ProxyTestResult {
  ok: boolean;
  proxyReachable: boolean;
  latencyMs?: number;
  targetStatus?: number;
  targetUrl: string;
  forceHttp1: boolean;
  usedRelay: boolean;
  error?: string;
  checkedAt: string;
}

export interface ProxyStatusResponse {
  enabled: boolean;
  /** Password redacted when present (http://user:•••@host:port). */
  url: string;
  hasAuth: boolean;
  forceHttp1: boolean;
  relay: {
    running: boolean;
    url: string | null;
    /** The loopback port it listens on; kept across starts so launch flags stay valid. */
    port: number | null;
    /** Since this ZeroG service started: the kept port was taken by another program and the relay moved. */
    moved?: { from: number; to: number; at: string };
    error?: string;
  };
  effectiveProxyUrl: string | null;
  launchArgs: string[];
  detected: DetectedProxy[];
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

export interface TraySettings {
  enabled: boolean;
}

export const CURRENCIES = ['USD', 'EUR', 'CNY', 'JPY', 'GBP', 'KRW', 'HKD', 'TWD', 'SGD', 'AUD', 'CAD', 'CHF', 'INR', 'BRL', 'RUB', 'MXN'] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];
/** Display currency; US dollars unless the user picks another (the official prices are in US dollars). */
export type Currency = CurrencyCode;
/** The European Central Bank publishes no reference rate for these; their rate is typed in. */
export const ECB_MISSING: readonly CurrencyCode[] = ['TWD', 'RUB'];

/** One exchange rate: typed in by the user, or the European Central Bank reference rate of `date`. */
export interface FxRate {
  rate: number;
  source: 'manual' | 'ecb';
  date?: string;
}

/** The currency the user asked for, whether or not it has a rate yet. */
export const wantedCurrency = (s: Pick<Settings, 'currency'>): CurrencyCode => s.currency;

/** The currency a cost is shown in: the wanted one when it has a rate, else US dollars. */
export function displayCurrency(s: Pick<Settings, 'currency' | 'fxRates'>): CurrencyCode {
  const want = wantedCurrency(s);
  return want === 'USD' || (s.fxRates[want]?.rate ?? 0) > 0 ? want : 'USD';
}

/** A USD estimate in the display currency. */
export function convertUsd(usd: number, s: Pick<Settings, 'currency' | 'fxRates'>): { amount: number; currency: CurrencyCode } {
  const currency = displayCurrency(s);
  return { amount: currency === 'USD' ? usd : usd * (s.fxRates[currency]?.rate ?? 1), currency };
}

/** A font family installed on this computer, from its files' own headers. */
export interface FontFamilyInfo {
  /** The name CSS finds it by: the font's own English family name. */
  family: string;
  /** The family's name in other languages, from the font itself, by language tag (zh-CN: 微软雅黑). */
  local?: Record<string, string>;
  /** Every upright face is fixed-pitch. */
  mono: boolean;
  /** Covers Chinese, Japanese or Korean. */
  cjk: boolean;
  /** Weights the upright faces have, ascending; a variable font adds the standard weights in its range. */
  weights: number[];
  /** A variable font's weight range. */
  variable?: [number, number];
  italic: boolean;
}

/** Response of GET /api/fonts. */
export interface FontsResponse {
  fonts: FontFamilyInfo[];
  /** Font files found and read. */
  files: number;
  /** Files that could not be read as fonts. */
  skipped: number;
  ms: number;
  platform: string;
  scannedAt: string;
}

/** Response of POST /api/fx/refresh. */
export interface FxRefreshResponse {
  date: string;
  fetchedAt: string;
  updated: CurrencyCode[];
  /** Currencies the ECB does not publish; their typed-in rates were kept. */
  kept: CurrencyCode[];
}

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

export const DASHBOARD_CARDS = ['quota', 'tokens', 'perf', 'trend', 'context', 'workspace', 'activity', 'models', 'available', 'recent', 'system'] as const;
export type DashboardCardId = (typeof DASHBOARD_CARDS)[number];

export interface DashboardLayout {
  /** Card order; ids missing here are appended in their default place. */
  order: DashboardCardId[];
  hidden: DashboardCardId[];
  /** compact = every card at its smallest useful size. */
  layout: 'detailed' | 'compact';
}

export type TaskNotify = 'all' | 'approval' | 'off';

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

// ── Agent Command Center (Antigravity agents only) ────────────────────────

/**
 * From the host's run status and step statuses; never guessed from timing.
 * waiting = the run is active but a step is held for the user's approval.
 */
export type AgentState = 'running' | 'waiting' | 'idle';
/** waiting = held for the user's approval in Antigravity (step status WAITING). */
export type StepState = 'done' | 'running' | 'waiting' | 'pending' | 'cancelled' | 'error';
export type ToolKind = 'command' | 'read' | 'edit' | 'search' | 'browser' | 'mcp' | 'plan' | 'other';

export interface ToolCallRecord {
  /** Step index inside the conversation. */
  index: number;
  /** Tool name exactly as Antigravity records it (run_command, read_file…). */
  tool: string;
  kind: ToolKind;
  /** Command line, file path or query; truncated, shown locally, never stored. */
  target?: string;
  state: StepState;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  exitCode?: number;
  /** Set when the command was moved to a background task. */
  backgroundTaskId?: string;
  executionId?: string;
}

export interface AgentError {
  index: number;
  at?: string;
  tool?: string;
  kind: 'error' | 'cancelled' | 'exit';
  exitCode?: number;
  message?: string;
}

export interface PlanItem {
  title: string;
  status: 'done' | 'active' | 'pending';
}

/** One execution: everything the agent did for one request. */
export interface AgentRun {
  executionId: string;
  prompt?: string;
  startedAt?: string;
  endedAt?: string;
  durationMs: number;
  steps: number;
  toolCalls: number;
  modelCalls: number;
  errors: number;
  state: 'running' | 'done' | 'cancelled' | 'error';
}

export interface BackgroundTaskInfo {
  id: string;
  sessionId: string;
  title?: string;
  command?: string;
  startedAt?: string;
  state: StepState;
}

export interface AgentSummary {
  id: string;
  title: string;
  workspace?: string;
  /** Host run status, e.g. RUNNING or IDLE. */
  status: string;
  state: AgentState;
  startedAt?: string;
  lastActivityAt?: string;
  /** Sum of the agent's active spans (gaps over 3 minutes are idle). */
  activeMs: number;
  steps: number;
  toolCalls: number;
  modelCalls: number;
  errors: number;
  cancelled: number;
  /** The step in progress, or the last finished one when idle. */
  current?: { tool?: string; kind?: ToolKind; target?: string; since?: string; state: StepState };
  /** Progress from the agent's own task plan (update_steps), when it keeps one. */
  plan?: { items: PlanItem[]; done: number; total: number };
  tokens?: { input: number; output: number; cacheRead: number; calls: number };
  /** Activity spans inside the requested window, for the timeline. */
  spans: Array<[string, string]>;
  /** Root conversation when this one was started by another agent. */
  rootId?: string;
  backgroundTasks: number;
}

export interface McpServerInfo {
  name: string;
  status: 'ready' | 'pending' | 'error' | 'disabled' | 'unknown';
  tools: number;
  toolErrors: number;
  error?: string;
  version?: string;
}

export interface AgentsResponse {
  agents: AgentSummary[];
  window: { from: string; to: string; hours: number };
  totals: { running: number; active: number; toolCalls: number; errors: number; activeMs: number };
  /** null when the host did not answer the MCP query. */
  mcp: { servers: McpServerInfo[]; loading: boolean } | null;
  background: BackgroundTaskInfo[];
  /** Conversations whose step history could not be read this time. */
  failed: number;
  source: DataTier;
  fetchedAt: string;
}

export interface AgentDetail {
  summary: AgentSummary;
  tools: ToolCallRecord[];
  errors: AgentError[];
  runs: AgentRun[];
  background: BackgroundTaskInfo[];
  children: Array<{ id: string; title: string; state: AgentState }>;
  source: DataTier;
}

export interface AgentAction {
  id: string;
  at: string;
  action: 'stop' | 'stop-tree' | 'star' | 'unstar' | 'pin' | 'unpin' | 'archive' | 'unarchive' | 'fork';
  sessionId: string;
  title?: string;
  ok: boolean;
  detail?: string;
}

export interface AgentActionsResponse {
  actions: AgentAction[];
}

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

// ── Workspace & attention (Dashboard) ─────────────────────────────────────

/** Read from the local `git` CLI (read-only). */
export interface GitStatus {
  branch?: string;
  detached: boolean;
  upstream?: string;
  ahead?: number;
  behind?: number;
  staged: number;
  unstaged: number;
  untracked: number;
  conflicts: number;
  /** Lines added / removed in the working tree and index against HEAD. */
  added: number;
  removed: number;
  lastCommit?: { hash: string; subject: string; time: string };
}

export interface WorkspaceSummary {
  path: string;
  name: string;
  sessions: number;
  running: number;
  lastActiveAt?: string;
}

export interface WorkspaceResponse {
  /** The running conversation's workspace, else the most recent one. */
  current?: WorkspaceSummary & {
    exists: boolean;
    /** Antigravity only gave the workspace's name, not its folder. */
    nameOnly?: boolean;
    /** When the folder is not a repository: repositories directly inside it. */
    childRepos?: string[];
    git: GitStatus | null;
    gitError?: 'not-installed' | 'not-repo' | 'timeout' | 'failed';
    gitErrorDetail?: string;
  };
  recent: WorkspaceSummary[];
  fetchedAt: string;
}

// ── Projects ─────────────────────────────────────────────────────────────

export interface ProjectCommit {
  /** The repository inside a container folder the commit belongs to. */
  repo?: string;
  hash: string;
  time: string;
  subject: string;
  added: number;
  removed: number;
  files: number;
}

/** One project over the report window. Tokens and cost come from the conversations' own call logs. */
export interface ProjectStats {
  days: number;
  sessions: number;
  calls: number;
  input: number;
  cache: number;
  output: number;
  /** Estimated from the price table; absent when no call could be priced. */
  cost?: number;
  /** Some calls used a model without a price. */
  unpriced: boolean;
  activeDays: number;
  /** Git figures, absent when the folder is not a readable repository. */
  commits?: number;
  added?: number;
  removed?: number;
}

export interface ProjectSession {
  id: string;
  title: string;
  running: boolean;
  status: string;
  steps: number;
  lastActiveAt?: string;
  /** Tokens of the calls made inside the window. */
  tokens: number;
  calls: number;
}

export interface ProjectDay {
  day: string;
  tokens: number;
  sessions: { id: string; title: string; tokens: number }[];
  commits: ProjectCommit[];
}

export interface ProjectsResponse {
  projects: WorkspaceSummary[];
  fetchedAt: string;
}

export interface ProjectDetail {
  project: WorkspaceSummary & { exists: boolean; nameOnly?: boolean };
  git: GitStatus | null;
  gitError?: 'not-installed' | 'not-repo' | 'timeout' | 'failed';
  /** Whose commits the figures count: the repository's configured author, or everyone when none is set ('mixed' across several repositories). */
  commitsBy?: 'you' | 'all' | 'mixed';
  /** When the folder is not a repository itself: the repositories directly inside it. */
  repos?: { name: string; branch?: string; detached?: boolean; changes: number; error?: 'not-installed' | 'not-repo' | 'timeout' | 'failed' }[];
  stats: ProjectStats;
  sessions: ProjectSession[];
  timeline: ProjectDay[];
  fetchedAt: string;
}

export type AttentionSeverity = 'critical' | 'warn' | 'notice' | 'info';

/** Something on the Dashboard worth the user's attention right now. */
export interface AttentionItem {
  id: string;
  severity: AttentionSeverity;
  key: string;
  params: Record<string, string | number>;
  /** UI route that resolves it, e.g. "#/tasks". */
  href?: string;
  tier: DataTier;
}

export interface AttentionResponse {
  items: AttentionItem[];
  /** Checks that could not run (host offline, a read failed). */
  skipped: string[];
  generatedAt: string;
}

// ── Quota intelligence ────────────────────────────────────────────────────

/** One bucket's reading in a snapshot. `remaining` is the host's own fraction. */
export interface QuotaSample {
  key: string;
  group: string;
  label: string;
  window: string;
  remaining: number;
  resetTime?: string;
}

export interface QuotaSnapshot {
  at: string;
  /** Short hash of the account, so series of different accounts never mix. Never the address itself. */
  account?: string;
  samples: QuotaSample[];
}

/** Consumption pace from recorded snapshots: fraction of the bucket per hour. */
export interface QuotaPace {
  perHour: number;
  /** 95 % band of the fitted slope. */
  low: number;
  high: number;
  points: number;
  spanHours: number;
}

export interface QuotaBucketReport {
  key: string;
  group: string;
  label: string;
  window: string;
  remaining: number;
  resetTime?: string;
  /** Recorded readings in the analysis window; fewer than 3 means no pace yet. */
  observed: number;
  pace?: QuotaPace;
  /** At this pace: when it runs out (with the band) and what is left at reset. */
  forecast?: { emptyAt?: string; earliest?: string; latest?: string; beforeReset: boolean; remainingAtReset?: number };
  /** Hours of readings still needed before there is a forecast (see forecastMinHours). */
  forecastIn?: number;
  /** Highest pace that still lasts until the reset. */
  sustainablePerHour?: number;
  /** Tokens the group's models used per 1 % of this bucket (estimated). */
  efficiency?: { tokens: number; consumed: number; tokensPerPct: number };
  /** Weekly or daily buckets: what can be spent per day until the reset. */
  budget?: { perDay: number; tokensPerDay?: number; days: number };
  /** 7-day uniform-pace reference for weekly buckets. */
  weeklyRef?: WeeklyPaceRef;
}

export interface QuotaRecovery {
  key: string;
  group: string;
  label: string;
  window: string;
  at: string;
  from: number;
  to: number;
}

export interface QuotaPlanItem {
  id: string;
  severity: InsightSeverity;
  key: string;
  params: Record<string, string | number>;
}

export interface QuotaReport {
  buckets: QuotaBucketReport[];
  /** Remaining over time per bucket, oldest first: [epoch ms, fraction]. */
  history: { key: string; points: [number, number][] }[];
  recoveries: QuotaRecovery[];
  plan: QuotaPlanItem[];
  snapshots: QuotaSnapshot[];
  tracking: { since?: string; count: number; intervalMin: number };
  sources: { remaining: DataTier; history: DataTier; forecast: DataTier };
  generatedAt: string;
}

export interface QuotaAlerts {
  /** Warn when a bucket's remaining fraction is at or below this. */
  lowAt: number;
  /** Tell the user when a bucket that was low or empty is reset. */
  notifyRecovered: boolean;
}

/**
 * System notifications ZeroG adds while no Antigravity window is in front.
 * Approval requests and finished tasks are Antigravity's own notifications
 * (its "Enable notifications for agent" setting); ZeroG does not repeat them.
 */
export interface SystemNotify {
  /** A quota bucket drops to the alert threshold, or is refilled (follows quotaAlerts). */
  quota: boolean;
  /** A running conversation's context reaches CONTEXT_NOTIFY_AT. */
  context: boolean;
}

/** Context use at which a running conversation counts as nearly full (the critical band). */
export const CONTEXT_NOTIFY_AT = 0.85;

export type SystemNotice =
  | { kind: 'quota-low' | 'quota-recovered'; group: string; window: string; remaining: number }
  | { kind: 'context'; sessionId: string; title: string; utilization: number }
  | { kind: 'update'; version: string }
  /** The signed-in account runs low and a saved account still has quota (accountAutoSwitch "suggest"). */
  | { kind: 'account-suggest'; to: string; group: string; remaining: number }
  | { kind: 'test' };

/**
 * shown: handed to the system; focused: a window was in front, so nothing was shown;
 * no-window: no Antigravity window attached; off: in-window components are off;
 * denied: Antigravity has no notification permission.
 */
export type SystemNotifyResult = 'shown' | 'focused' | 'no-window' | 'off' | 'denied' | 'failed';

export interface SystemNotifyTestResponse {
  result: SystemNotifyResult;
}

// ── Session Explorer ──────────────────────────────────────────────────────

/** Antigravity's own marks on a conversation (its annotations). */
export interface SessionMarks {
  starred: boolean;
  pinned: boolean;
  archived: boolean;
  /** Last time the conversation was opened in Antigravity. */
  viewedAt?: string;
  /** Tags set inside Antigravity (read-only in ZeroG). */
  nativeTags: string[];
}

export interface SessionGroup {
  id: string;
  name: string;
  /** Categorical series slot, 1..8. */
  color: number;
}

export interface ExplorerSession extends SessionSummary {
  marks: SessionMarks;
  /** ZeroG tags (stored by ZeroG only). */
  tags: string[];
  groupId?: string;
  /** Last time it was opened in ZeroG. */
  visitedAt?: string;
  /** Models seen in this conversation's calls (local records). */
  models: string[];
  indexed: boolean;
  /** Step of the parent conversation this branch was made at (branches made in ZeroG). */
  forkStep?: number;
}

export interface IndexStatus {
  enabled: boolean;
  sessions: number;
  indexed: number;
  /** Changed since they were indexed. */
  stale: number;
  building: boolean;
  updatedAt?: string;
  bytes: number;
  error?: string;
}

export interface ExplorerResponse {
  sessions: ExplorerSession[];
  groups: SessionGroup[];
  /** Every ZeroG tag in use, most used first. */
  tags: string[];
  index: IndexStatus;
  /** What the host supports, checked against its answers. */
  capabilities: { nativeMarks: boolean; fork: boolean; markdown: boolean };
  fetchedAt: string;
}

export type FindKind = 'message' | 'reply' | 'command' | 'path' | 'code';

export interface FindHit {
  sessionId: string;
  title: string;
  kind: FindKind;
  step: number;
  at?: string;
  /** Excerpt around the first match; `ranges` are match offsets inside it. */
  text: string;
  ranges: [number, number][];
  /** Language of a code block, or read/edit/search for a path. */
  extra?: string;
}

export interface FindResponse {
  query: string;
  hits: FindHit[];
  total: number;
  truncated: boolean;
  index: IndexStatus;
}

export interface SessionTurn {
  index: number;
  step: number;
  endStep: number;
  at?: string;
  prompt: string;
  reply?: string;
  steps: number;
  tools: Partial<Record<ToolKind, number>>;
  durationMs?: number;
}

export interface TurnsResponse {
  sessionId: string;
  turns: SessionTurn[];
  source: DataTier;
}

export interface SessionMetaPatch {
  ids: string[];
  starred?: boolean;
  pinned?: boolean;
  archived?: boolean;
  addTags?: string[];
  removeTags?: string[];
  /** null removes the conversation from its group. */
  groupId?: string | null;
  /** Archiving hides conversations in Antigravity: the UI sends this only after the user confirmed. */
  confirm?: boolean;
}

export interface MetaPatchResult {
  updated: string[];
  failed: { id: string; error: string }[];
}

export interface ForkResult {
  newId: string;
  step: number;
  workspace?: string;
  warnings: string[];
}

// ── Prompt library ──────────────────────────────────────────────────────

export const PROMPT_SCENES = ['frontend', 'backend', 'uiux', 'bugfix', 'review', 'performance', 'security', 'refactor', 'testing', 'docs'] as const;
export type PromptScene = (typeof PROMPT_SCENES)[number];
/** Variables ZeroG fills in itself, from the conversation or the project. */
export const PROMPT_AUTO_VARIABLES = ['project', 'branch', 'date'] as const;

export interface PromptTemplate {
  id: string;
  title: string;
  body: string;
  scene?: PromptScene;
  /** Folder of the project this template belongs to; absent = every project. */
  project?: string;
  /** Shipped with ZeroG: cannot be edited or deleted, only copied. */
  builtin: boolean;
  favorite: boolean;
  uses: number;
  lastUsedAt?: string;
  updatedAt?: string;
  /** `{{name}}` placeholders in the body, in order, without repeats. */
  variables: string[];
}

export interface PromptsResponse {
  templates: PromptTemplate[];
  /** Projects a template can belong to: folders Antigravity reported. */
  projects: { path: string; name: string }[];
  /** Values for the automatic variables, from the most recent conversation. */
  context: { project?: string; projectPath?: string; branch?: string };
}

export interface PromptSaveRequest {
  id?: string;
  title: string;
  body: string;
  scene?: PromptScene | null;
  project?: string | null;
}

/** A prompt the user wrote in a past conversation (from the session index). */
export interface PromptHistoryItem {
  text: string;
  sessionId: string;
  title: string;
  at?: string;
  /** How many times the same text was sent. */
  count: number;
}

export interface PromptHistoryResponse {
  items: PromptHistoryItem[];
  total: number;
  /** The session index is off, so there is nothing to search. */
  indexOff: boolean;
  /** Conversations read so far, out of all of them. */
  indexed: number;
  sessions: number;
}

export interface PromptInsertResult {
  inserted: boolean;
  /** no-window: ZeroG is not attached to an Antigravity window; off: in-window components are off; no-input: no input box on screen. */
  reason?: 'no-window' | 'off' | 'no-input' | 'failed';
}

export type { EffectLevel, EffectPalette };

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
  /** Extra Antigravity arguments, each `--flag` or `--flag=value`. */
  args: string[];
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
}

export interface InstanceStopResponse {
  ok: true;
  /** Processes whose window was asked to close (Windows) or that got SIGTERM (macOS, Linux); 0 on Windows when no window could be asked. */
  asked: number;
  pids: number[];
}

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
