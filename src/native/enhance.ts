import { createHash } from 'node:crypto';
// The components bundled for Antigravity's window (scripts/lib.mjs, bundleEnhanceRuntime).
import ENHANCE_RUNTIME from 'virtual:zerog-enhance-runtime';
import type { Settings } from '../shared/api.js';
import { HOST_ANCHORS } from '../shared/host-anchors.js';
import type { EnhanceConfig } from './enhance-runtime.js';
import { ENHANCE_STRINGS } from './enhance-strings.js';

/** DOM roots injected by other window-enhancing plugins that ZeroG's observer should ignore. */
export const EXTERNAL_PLUGIN_ROOTS = ['[data-zg-ext-root]', '[data-agy-powertools-root]', '[data-agy-beta-root]', '[data-agy-management-page]'] as const;

/** Name of the CDP binding ZeroG adds to its own world in Antigravity's window. */
export const ENHANCE_BINDING = '__zerogSend';

/** Identifies the component code: a window keeps its components only while this matches. */
export const ENHANCE_HASH = createHash('sha256').update(ENHANCE_RUNTIME).digest('hex').slice(0, 10);

/** True when at least one in-window component or typography option is on. */
export function enhanceWanted(settings: Settings): boolean {
  const u = settings.nativeUi;
  const ai = settings.ai;
  const aiActive = ai.providers.some((p) => p.enabled) && (ai.translateThinking || ai.translateTitles || ai.tabComplete || ai.promptEnhance);
  return (
    u.inputBar ||
    u.overview ||
    u.footer ||
    u.sidebar ||
    u.turnSummary ||
    u.turnRail ||
    u.modelQuota ||
    u.quickActions ||
    u.todayUsage ||
    u.titleUnread ||
    u.fileMenu ||
    u.pasteToFile ||
    u.palette ||
    u.replyStats ||
    u.quotaHalo ||
    u.runGlow ||
    u.rowGlow ||
    u.phaseOrb ||
    u.density !== 'native' ||
    u.fontFamily !== '' ||
    u.fontWeight !== 0 ||
    u.codeFont !== '' ||
    u.fontSize !== 0 ||
    u.userMessage !== 'native' ||
    u.autoExpandThinking ||
    u.autoCollapseMcp ||
    u.themePreset !== 'native' ||
    u.accentColor !== '' ||
    u.borderRadius >= 0 ||
    u.customCss.trim() !== '' ||
    aiActive
  );
}

/** The component config for the current settings, or null when nothing should run. */
export function enhanceConfig(settings: Settings, version: string, platform: NodeJS.Platform = process.platform): EnhanceConfig | null {
  if (!enhanceWanted(settings)) return null;
  const u = settings.nativeUi;
  return {
    version: `${version}+${ENHANCE_HASH}`,
    lang: settings.language,
    mac: platform === 'darwin',
    binding: ENHANCE_BINDING,
    quotaView: settings.quotaView,
    features: {
      inputBar: u.inputBar,
      overview: u.overview,
      runGlow: u.runGlow,
      rowGlow: u.rowGlow,
      phaseOrb: u.phaseOrb,
      footer: u.footer,
      sidebar: u.sidebar,
      turnSummary: u.turnSummary,
      turnRail: u.turnRail,
      modelQuota: u.modelQuota,
      quickActions: u.quickActions,
      todayUsage: u.todayUsage,
      titleUnread: u.titleUnread,
      fileMenu: u.fileMenu,
      pasteToFile: u.pasteToFile,
      palette: u.palette,
      replyStats: u.replyStats,
      quotaHalo: u.quotaHalo,
      autoExpandThinking: u.autoExpandThinking,
      autoCollapseMcp: u.autoCollapseMcp,
    },
    halo: { rings: u.haloRings },
    ov: { context: u.ovContext, task: u.ovTask, subagents: u.ovSubagents, keepOpen: u.ovKeepOpen, pinNarrow: u.ovPinNarrow },
    sidebar: { showDate: u.sidebarDate, activeGroup: u.sidebarActiveGroup, projectLimit: u.sidebarProjectLimit },
    contextTarget: u.contextTarget,
    stallAlertSec: u.stallAlertSec,
    ai: {
      enabled: settings.ai.providers.some((p) => p.enabled),
      translateThinking: settings.ai.translateThinking,
      translateTitles: settings.ai.translateTitles,
      tabComplete: settings.ai.tabComplete,
      promptEnhance: settings.ai.promptEnhance,
    },
    style: {
      density: u.density,
      fontFamily: u.fontFamily,
      fontWeight: u.fontWeight,
      fontSize: u.fontSize,
      codeFont: u.codeFont,
      userMessage: u.userMessage,
      themePreset: u.themePreset,
      accentColor: u.accentColor,
      borderRadius: u.borderRadius,
      customCss: u.customCss,
    },
    effects: { level: u.effectLevel, palette: u.effectPalette, speed: u.effectSpeed, hideSpinner: u.rowGlowHideSpinner },
    shortcuts: { ...u.shortcuts },
    strings: { ...ENHANCE_STRINGS[settings.language] },
    anchors: HOST_ANCHORS.map(({ id, selector, vars }) => ({ id, selector, ...(vars ? { vars } : {}) })),
    ignoreRoots: [...EXTERNAL_PLUGIN_ROOTS],
  };
}

/** What the bridge evaluates in Antigravity's window: the bundled components, called with the config. */
export function enhanceSource(config: EnhanceConfig): string {
  return `(${ENHANCE_RUNTIME})(${JSON.stringify(config)})`;
}
