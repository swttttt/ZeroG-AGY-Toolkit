import { createHash } from 'node:crypto';
import type { Settings } from '../shared/api.js';
import { HOST_ANCHORS } from '../shared/host-anchors.js';
import { createCometEngine } from '../shared/comet.js';
import { nativeEnhance, type EnhanceConfig } from './enhance-runtime.js';
import { ENHANCE_STRINGS } from './enhance-strings.js';

/** Name of the CDP binding ZeroG adds to its own world in Antigravity's window. */
export const ENHANCE_BINDING = '__zerogSend';

/** Identifies the component code: a window keeps its components only while this matches. */
export const ENHANCE_HASH = createHash('sha256').update(nativeEnhance.toString()).update(createCometEngine.toString()).digest('hex').slice(0, 10);

/** True when at least one in-window component or typography option is on. */
export function enhanceWanted(settings: Settings): boolean {
  const u = settings.nativeUi;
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
    u.userMessage !== 'native'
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
    },
    halo: { rings: u.haloRings },
    ov: { context: u.ovContext, task: u.ovTask, subagents: u.ovSubagents, keepOpen: u.ovKeepOpen },
    style: { density: u.density, fontFamily: u.fontFamily, fontWeight: u.fontWeight, fontSize: u.fontSize, codeFont: u.codeFont, userMessage: u.userMessage },
    effects: { level: u.effectLevel, palette: u.effectPalette, speed: u.effectSpeed, hideSpinner: u.rowGlowHideSpinner },
    shortcuts: { ...u.shortcuts },
    strings: { ...ENHANCE_STRINGS[settings.language] },
    anchors: HOST_ANCHORS.map(({ id, selector, vars }) => ({ id, selector, ...(vars ? { vars } : {}) })),
  };
}

export function enhanceSource(config: EnhanceConfig): string {
  // The comet engine travels as a second argument: both functions are self-contained source.
  return `(${nativeEnhance.toString()})(${JSON.stringify(config)}, ${createCometEngine.toString()})`;
}
