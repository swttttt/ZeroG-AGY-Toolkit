import { NATIVE_KEY_ACTIONS } from '../../../src/shared/api';
import type { MessageKey } from '../i18n';
import type { PageId } from '../lib/router';

/** The parts ZeroG adds to Antigravity's window, each with its own switch, in the order the page lists them. */
export const NATIVE_COMPONENTS = ['inputBar', 'quotaHalo', 'overview', 'runGlow', 'rowGlow', 'phaseOrb', 'footer', 'sidebar', 'turnSummary', 'replyStats', 'turnRail', 'modelQuota', 'quickActions', 'todayUsage', 'titleUnread', 'fileMenu', 'pasteToFile', 'autoExpandThinking', 'autoCollapseMcp', 'palette'] as const;
export type NativeComponent = (typeof NATIVE_COMPONENTS)[number];
/** The overview panel's own parts, each with a switch under 概览面板. */
export const OV_PARTS = ['ovContext', 'ovTask', 'ovSubagents', 'ovKeepOpen', 'ovPinNarrow'] as const;

export const SETTINGS_SECTIONS = ['appearance', 'native', 'network', 'ai', 'agent', 'pricing', 'privacy', 'updates', 'diagnostics', 'about'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** One setting (or one part of the settings page) that search can find and an import can name. */
export interface SettingEntry {
  /** Its mark on the page: data-setting="…". */
  id: string;
  section: SettingsSection;
  label: MessageKey;
  hint?: MessageKey;
  /** The card or group it sits in. */
  group?: MessageKey;
  /** The settings it holds: a setting's name, or nativeUi.x for an option in Antigravity's window. */
  keys?: readonly string[];
  /** Kept on another page. */
  page?: PageId;
}

const e = (section: SettingsSection, group: MessageKey | undefined, id: string, label: MessageKey, hint?: MessageKey, keys: readonly string[] = [id]): SettingEntry => ({
  id,
  section,
  label,
  ...(hint ? { hint } : {}),
  ...(group ? { group } : {}),
  keys,
});

/** Every setting, in the order the settings page shows them. */
export const SETTINGS_INDEX: readonly SettingEntry[] = [
  e('appearance', 'settings.appearance', 'language', 'settings.language', 'settings.languageHint'),
  e('appearance', 'settings.appearance', 'theme', 'settings.theme', 'settings.themeHint'),
  e('appearance', 'settings.appearance', 'motion', 'settings.motion', 'settings.motionHint'),
  e('appearance', 'settings.appearance', 'density', 'settings.density'),
  e('appearance', 'settings.notifications', 'taskNotify', 'settings.taskNotify', 'settings.taskNotifyHint'),
  e('appearance', 'settings.notifications', 'systemNotify', 'settings.systemNotify', 'settings.systemNotifyHint'),
  e('appearance', 'settings.notifications', 'tray', 'settings.tray', 'settings.trayHint'),

  e('native', 'native.translateTitle', 'nativeTranslate', 'native.translate', 'native.translateHint'),
  e('native', 'native.dictTitle', 'nativeCollectMisses', 'native.dictCollect', 'native.dictCollectHint'),
  ...NATIVE_COMPONENTS.flatMap((c): SettingEntry[] => {
    const own = e('native', 'native.components', `nativeUi.${c}`, `native.c_${c}` as MessageKey, `native.c_${c}Hint` as MessageKey);
    if (c === 'inputBar')
      return [
        own,
        e('native', 'native.c_inputBar', 'nativeUi.contextTarget', 'native.contextTarget', 'native.contextTargetHint'),
        e('native', 'native.c_inputBar', 'nativeUi.stallAlertSec', 'native.stallAlertSec', 'native.stallAlertSecHint'),
      ];
    if (c === 'sidebar')
      return [
        own,
        e('native', 'native.c_sidebar', 'nativeUi.sidebarDate', 'native.sidebarDate', 'native.sidebarDateHint'),
        e('native', 'native.c_sidebar', 'nativeUi.sidebarActiveGroup', 'native.sidebarActiveGroup', 'native.sidebarActiveGroupHint'),
        e('native', 'native.c_sidebar', 'nativeUi.sidebarProjectLimit', 'native.sidebarProjectLimit', 'native.sidebarProjectLimitHint'),
      ];
    if (c === 'overview') return [own, ...OV_PARTS.map((p) => e('native', 'native.c_overview', `nativeUi.${p}`, `native.${p}` as MessageKey, `native.${p}Hint` as MessageKey))];
    if (c === 'rowGlow') return [own, e('native', 'native.c_rowGlow', 'nativeUi.rowGlowHideSpinner', 'native.rowGlowHideSpinner', 'native.rowGlowHideSpinnerHint')];
    if (c === 'quotaHalo') return [own, e('native', 'native.c_quotaHalo', 'nativeUi.haloRings', 'native.haloRings', 'native.haloRingsHint')];
    return [own];
  }),
  e('native', 'native.motionTitle', 'nativeUi.effectLevel', 'native.fxLevel', 'native.fxLevelHint'),
  e('native', 'native.motionTitle', 'nativeUi.effectPalette', 'native.fxPalette', 'native.fxPaletteHint'),
  e('native', 'native.motionTitle', 'nativeUi.effectSpeed', 'native.fxSpeed', 'native.fxSpeedHint'),
  e('native', 'native.typography', 'nativeUi.density', 'native.density', 'native.densityHint'),
  e('native', 'native.typography', 'nativeUi.userMessage', 'native.userMessage', 'native.userMessageHint'),
  e('native', 'native.typography', 'nativeUi.fontSize', 'native.fontSize', 'native.fontSizeHint'),
  e('native', 'native.typography', 'nativeUi.fontFamily', 'native.fontFamily', 'native.fontFamilyHint', ['nativeUi.fontFamily', 'nativeUi.fontWeight']),
  e('native', 'native.typography', 'nativeUi.codeFont', 'native.codeFont', 'native.codeFontHint'),
  e('native', 'native.themeTitle', 'nativeUi.themePreset', 'native.themePreset', 'native.themePresetHint'),
  e('native', 'native.themeTitle', 'nativeUi.accentColor', 'native.accentColor', 'native.accentColorHint'),
  e('native', 'native.themeTitle', 'nativeUi.borderRadius', 'native.borderRadius', 'native.borderRadiusHint'),
  e('native', 'native.themeTitle', 'nativeUi.customCss', 'native.customCss', 'native.customCssHint'),
  ...NATIVE_KEY_ACTIONS.map((a) => e('native', 'native.keysTitle', `nativeUi.shortcuts.${a}`, `native.k_${a}` as MessageKey, 'native.keysHint')),
  e('native', 'native.launchTitle', 'relaunch', 'native.relaunch', 'native.relaunchHint', []),
  e('native', 'native.launchTitle', 'nativeAutoRelaunchMac', 'native.macAutoRelaunch', 'native.macAutoRelaunchHint'),
  e('native', 'native.launchTitle', 'launcher', 'native.launcher', 'native.launcherHint', []),
  e('native', 'native.launchTitle', 'desktopShortcuts', 'native.shortcuts', 'native.shortcutsHint', []),
  e('native', 'native.launchTitle', 'manual', 'native.manual', 'native.manualHint', []),

  e('network', 'settings.proxyTitle', 'proxy.enabled', 'settings.proxyEnabled', 'settings.proxyEnabledHint', ['proxy']),
  e('network', 'settings.proxyTitle', 'proxy.url', 'settings.proxyUrl', 'settings.proxyUrlHint', []),
  e('network', 'settings.proxyTitle', 'proxy.forceHttp1', 'settings.proxyForceHttp1', 'settings.proxyForceHttp1Hint', []),
  e('network', 'settings.proxyTitle', 'proxy.launch', 'settings.proxyLaunchTitle', 'settings.proxyLaunchHint', []),

  e('ai', 'settings.aiProvidersTitle', 'ai.providers', 'settings.aiProvidersTitle', 'settings.aiProvidersIntro', ['ai']),
  e('ai', 'settings.aiDelegationTitle', 'ai.allowMcpDelegation', 'settings.aiAllowMcpDelegation', 'settings.aiAllowMcpDelegationHint', []),
  e('ai', 'settings.aiDelegationTitle', 'ai.allowExternalToAgy', 'settings.aiAllowExternalToAgy', 'settings.aiAllowExternalToAgyHint', []),
  e('ai', 'settings.aiCustomClisTitle', 'ai.customClis', 'settings.aiCustomClisTitle', 'settings.aiCustomClisIntro', []),
  e('ai', 'settings.aiFeaturesTitle', 'ai.translateThinking', 'settings.aiTranslateThinking', 'settings.aiTranslateThinkingHint', []),
  e('ai', 'settings.aiFeaturesTitle', 'ai.translateTitles', 'settings.aiTranslateTitles', 'settings.aiTranslateTitlesHint', []),
  e('ai', 'settings.aiFeaturesTitle', 'ai.tabComplete', 'settings.aiTabComplete', 'settings.aiTabCompleteHint', []),
  e('ai', 'settings.aiFeaturesTitle', 'ai.promptEnhance', 'settings.aiPromptEnhance', 'settings.aiPromptEnhanceHint', []),
  e('ai', 'settings.aiSubagentsTitle', 'ai.subagents', 'settings.aiSubagentsTitle', 'settings.aiSubagentsIntro', []),

  e('agent', 'settings.rulesTitle', 'agentRuleProgress', 'settings.rule_progressUpdates', 'settings.rule_progressUpdatesHint'),
  e('agent', 'settings.rulesTitle', 'agentRuleEfficientIO', 'settings.rule_efficientIO', 'settings.rule_efficientIOHint'),
  e('agent', 'settings.cliTitle', 'cli', 'settings.cliTitle', 'settings.cliIntro', []),

  e('pricing', 'settings.currency', 'currency', 'settings.currencyShow', undefined),
  e('pricing', 'settings.currency', 'fxRates', 'settings.keyFxRates', undefined),
  e('pricing', 'settings.currency', 'fxAuto', 'settings.fxAuto', 'settings.fxAutoHint'),
  e('pricing', 'settings.pricingSourceTitle', 'pricingSource', 'settings.pricingSourceTitle', undefined),
  e('pricing', 'settings.pricingSourceTitle', 'pricingMode', 'settings.pricingMode', undefined),
  e('pricing', undefined, 'pricing', 'settings.pricingSourceCustom', 'settings.pricingDesc', ['pricing', 'pricingNote']),

  e('privacy', 'settings.privacy', 'sessionIndex', 'settings.sessionIndex', 'settings.sessionIndexHint'),
  e('privacy', 'settings.privacy', 'dataDir', 'settings.dataDir', undefined, []),
  e('privacy', 'settings.shareTitle', 'shareDir', 'settings.shareFolder', undefined, []),
  e('privacy', 'settings.shareTitle', 'shareDeviceName', 'settings.shareName', 'settings.shareNameHint', []),
  e('privacy', 'settings.shareTitle', 'shareTitles', 'settings.shareTitles', 'settings.shareTitlesHint'),
  e('privacy', 'settings.cliUsageTitle', 'includeCliUsage', 'settings.cliUsage', 'settings.cliUsageHint'),
  e('privacy', 'settings.sshRemoteTitle', 'sshUsageHosts', 'settings.sshRemoteHost', 'settings.sshRemoteIntro'),
  e('privacy', 'settings.backupTitle', 'exportSettings', 'settings.exportSettings', 'settings.exportSettingsHint', []),
  e('privacy', 'settings.backupTitle', 'importSettings', 'settings.importSettings', 'settings.importSettingsHint', []),
  e('privacy', 'settings.backupTitle', 'resetSettings', 'settings.resetSettings', 'settings.resetSettingsHint', []),
  e('privacy', 'settings.backupTitle', 'backups', 'settings.backups', 'settings.backupsHint', []),

  e('updates', 'update.settingsTitle', 'updates.autoCheck', 'update.autoCheck', 'update.autoCheckHint', ['updates']),
  e('updates', 'update.settingsTitle', 'updates.channel', 'update.channel', 'update.channelHint', []),
  e('updates', 'update.settingsTitle', 'updates.intervalHours', 'update.interval', undefined, []),
  e('updates', 'update.settingsTitle', 'updates.notifyBeforeDownload', 'update.notifyBeforeDownload', 'update.notifyBeforeDownloadHint', []),
  e('updates', 'update.settingsTitle', 'updates.autoApply', 'update.autoApply', 'update.autoApplyHint', []),
  e('updates', 'update.settingsTitle', 'updates.autoRollback', 'update.autoRollback', 'update.autoRollbackHint', []),
  e('updates', undefined, 'updateStatus', 'update.checkNow', 'update.subtitle', []),
  e('updates', undefined, 'updateHistory', 'update.history', undefined, []),

  e('diagnostics', 'settings.diagnostics', 'diagnostics', 'settings.diagnostics', 'settings.diagnosticsHint', []),
  e('diagnostics', 'settings.diagnostics', 'exportDiag', 'settings.exportDiag', 'settings.exportDiagHint', []),
  e('diagnostics', undefined, 'compat', 'settings.compat', 'settings.compatHint', []),
  e('diagnostics', undefined, 'perf', 'settings.perf', 'settings.perfHint', []),
  e('diagnostics', undefined, 'logs', 'settings.logs', undefined, []),
  e('about', undefined, 'about', 'settings.about', undefined, []),

  // Kept where they are used.
  { id: 'quotaAlerts', section: 'appearance', label: 'quota.alerts', hint: 'quota.alertsHint', keys: ['quotaAlerts'], page: 'quota' },
  { id: 'quotaView', section: 'appearance', label: 'quota.viewMode', keys: ['quotaView'], page: 'quota' },
  { id: 'dashboard', section: 'appearance', label: 'settings.keyDashboard', keys: ['dashboard'], page: 'dashboard' },
  { id: 'accountRefresh', section: 'privacy', label: 'accounts.bgRefresh', hint: 'accounts.bgRefreshHint', keys: ['accountRefresh'], page: 'accounts' },
  { id: 'accountAutoSwitch', section: 'appearance', label: 'accounts.autoMode', hint: 'accounts.autoModeHint', keys: ['accountAutoSwitch'], page: 'accounts' },
];

/** The entry that names a setting changed by an import or a reset. */
export function entryForKey(key: string): SettingEntry | undefined {
  return SETTINGS_INDEX.find((x) => x.keys?.includes(key));
}

/** Lower case, no width or accent differences, so "Font", "ｆｏｎｔ" and "font" match. */
export function fold(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Entries whose words hold every word of the query. The label counts most, then the group,
 * then the hint; ties keep page order.
 */
export function searchSettings<T extends { label: string; hint: string; group: string; section: string }>(items: readonly T[], query: string): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { item: T; score: number; at: number }[] = [];
  items.forEach((item, at) => {
    const label = fold(item.label);
    const group = fold(`${item.group} ${item.section}`);
    const hint = fold(item.hint);
    let score = 0;
    for (const w of words) {
      if (label.startsWith(w)) score += 6;
      else if (label.includes(w)) score += 4;
      else if (group.includes(w)) score += 2;
      else if (hint.includes(w)) score += 1;
      else return;
    }
    scored.push({ item, score, at });
  });
  return scored.sort((a, b) => b.score - a.score || a.at - b.at).map((s) => s.item);
}
