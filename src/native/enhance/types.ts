// The configuration and the API of the in-window components (../enhance-runtime.ts).
import type { NativeEnhanceStats, NativeFeed, NativeThemePreset, QuotaViewMode, SystemNotice } from '../../shared/api.js';
import type { EffectLevel, EffectPalette } from '../../shared/comet.js';

export interface EnhanceFeatures {
  inputBar: boolean;
  footer: boolean;
  sidebar: boolean;
  turnSummary: boolean;
  turnRail: boolean;
  modelQuota: boolean;
  quickActions: boolean;
  todayUsage: boolean;
  titleUnread: boolean;
  fileMenu: boolean;
  pasteToFile: boolean;
  palette: boolean;
  overview: boolean;
  runGlow: boolean;
  rowGlow: boolean;
  phaseOrb: boolean;
  replyStats: boolean;
  quotaHalo: boolean;
  autoExpandThinking?: boolean;
  autoCollapseMcp?: boolean;
}

export interface EnhanceStyle {
  density: 'native' | 'compact';
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  codeFont: string;
  userMessage: 'native' | 'accent' | 'wide';
  themePreset?: NativeThemePreset;
  accentColor?: string;
  borderRadius?: number;
  customCss?: string;
}

export interface EnhanceConfig {
  version: string;
  /** BCP 47 tag for number and date formatting. */
  lang: string;
  mac: boolean;
  /** Name of the CDP binding ZeroG exposes in this world. */
  binding: string;
  quotaView?: QuotaViewMode;
  features: EnhanceFeatures;
  style: EnhanceStyle;
  /** action → "Mod+Shift+K"; empty = none. */
  shortcuts: Record<string, string>;
  strings: Record<string, string>;
  /** Parts of Antigravity's window to watch for (compatibility check); see shared/host-anchors. */
  anchors?: { id: string; selector: string; vars?: string[] }[];
  /** DOM roots injected by other window plugins that ZeroG's observer ignores. */
  ignoreRoots?: string[];
  /** How the running effects look; see shared/comet. */
  effects?: { level: EffectLevel; palette: EffectPalette; speed: number; hideSpinner?: boolean };
  /** Quota halo: one line (the window with the least left) or two (short window inside, long one outside). */
  halo?: { rings: 'one' | 'two' };
  /** Which of ZeroG's parts of the overview panel show (with features.overview on); all when absent. */
  ov?: { context: boolean; task: boolean; subagents: boolean; keepOpen: boolean; pinNarrow?: boolean };
  /** Extra sidebar presentation options (creation dates, active group, per-project visible cap). */
  sidebar?: { showDate: boolean; activeGroup: boolean; projectLimit: number };
  /** Context ceiling target override (0 = model max, or 256000 / 500000 / 1000000). */
  contextTarget?: number;
  /** Stream-stall alert silence threshold in seconds (0 = off). */
  stallAlertSec?: number;
  /** Optional M6 AI helpers (thinking/title translation, Tab prediction, prompt boost). */
  ai?: { enabled: boolean; translateThinking: boolean; translateTitles: boolean; tabComplete: boolean; promptEnhance: boolean };
}

/**
 * What the components report. `tripped` names the parts that switched themselves off after
 * repeated errors (null when none did); `off` lists those parts by name.
 */
export type EnhanceStats = NativeEnhanceStats;

export interface EnhanceApi {
  version: string;
  configure(cfg: EnhanceConfig): void;
  feed(feed: NativeFeed): void;
  reply(id: number, ok: boolean, data: unknown): void;
  /** Puts text at the end of the input box (never sends it): 'ok', 'no-input' or 'failed'. */
  insert(text: string): Promise<'ok' | 'no-input' | 'failed'>;
  /** Shows system notifications from this window; 'denied' when Antigravity may not notify. */
  notify(list: SystemNotice[]): 'shown' | 'denied' | 'failed';
  dispose(): void;
  stats(): EnhanceStats;
}
