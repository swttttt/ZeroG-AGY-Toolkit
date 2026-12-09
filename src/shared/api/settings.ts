// ZeroG's settings and what goes with them: languages, prices, the settings file, the dashboard layout.
import type { UpdateSettings } from '../update.js';
import type { AccountAutoSwitchSettings, AccountRefreshSettings } from './accounts.js';
import type { AiSettings } from './ai.js';
import type { Currency, CurrencyCode, FxRate } from './money.js';
import type { ProxySettings } from './proxy.js';
import type { QuotaAlerts, SystemNotify } from './quota.js';
import type { NativeUi, QuotaViewMode } from './window.js';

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

export interface TraySettings {
  enabled: boolean;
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
