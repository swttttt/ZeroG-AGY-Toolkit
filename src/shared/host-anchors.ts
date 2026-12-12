/**
 * The parts of Antigravity's window the in-window components attach to. They
 * are not a public interface: an Antigravity update can rename or remove any
 * of them, so the components report which ones they have seen and the
 * compatibility check compares that per Antigravity version.
 *
 * Every `data-testid`, `agy-` class and theme variable the components use must
 * be listed here (tests/host-contract.test.ts fails otherwise), so a renamed
 * part always shows up as "not seen since the update" instead of a component
 * quietly doing nothing. `pnpm compat:scan` looks for each of them in a new
 * Antigravity before anyone has to open it.
 *
 * Several only exist while something is open (the model menu, the overview
 * pane, a conversation), so "not seen yet" is normal until the user opens it.
 */
export interface HostAnchor {
  id: HostAnchorId;
  selector: string;
  /** First Antigravity version that ships this part, for scans of earlier releases. */
  since?: string;
  /** Theme variables that must resolve on the selected element as well. */
  vars?: string[];
  /** settings.nativeUi options that stop working without it. */
  features: string[];
}

export type HostAnchorId =
  | 'composer'
  | 'composerSurface'
  | 'modelTrigger'
  | 'permissionsTrigger'
  | 'modelMenu'
  | 'modelEffort'
  | 'modelPicker'
  | 'modelPickerQuota'
  | 'sidebarRow'
  | 'rowSpinner'
  | 'newConversation'
  | 'overviewPanel'
  | 'overviewToggle'
  | 'overviewRow'
  | 'overviewLabel'
  | 'subagentRow'
  | 'userMessage'
  | 'userMessageText'
  | 'userInputStep'
  | 'userBubble'
  | 'workedFor'
  | 'turnCards'
  | 'replyStep'
  | 'replyText'
  | 'loadOlder'
  | 'chatViewport'
  | 'titlebarToolbar'
  | 'sidecarFrame'
  | 'keycap'
  | 'fontRoot'
  | 'theme';

/** Theme colours the components read without a fallback of their own. */
export const HOST_THEME_VARS = [
  '--border',
  '--card',
  '--card-border',
  '--error',
  '--foreground',
  '--muted-foreground',
  '--primary',
  '--secondary',
  '--warning',
] as const;

export const HOST_ANCHORS: HostAnchor[] = [
  { id: 'composer', selector: '[data-testid="agent-input-box"]', features: ['inputBar', 'footer', 'runGlow', 'phaseOrb'] },
  { id: 'composerSurface', selector: '[data-testid="agent-input-box"] .surface-composer', features: ['runGlow', 'quotaHalo'] },
  { id: 'modelTrigger', selector: '[data-testid="model-selector-trigger"]', features: ['inputBar', 'quotaHalo'] },
  { id: 'permissionsTrigger', selector: '[data-testid="permissions-selector-trigger"]', features: ['inputBar'] },
  { id: 'modelMenu', selector: '[data-testid="model-selector-panel"]', features: ['modelQuota'] },
  // One row per model family in the open model menu, with the family's name inside (Antigravity 2.38).
  { id: 'modelEffort', selector: '[data-testid="model-selector-effort-group-row"][data-model-base] [data-testid="model-selector-effort-group"]', features: ['modelQuota'] },
  { id: 'modelPicker', since: '2.40.0', selector: '[data-testid="model-selector-picker-row"][data-model-label] [data-testid="model-selector-row-label"]', features: ['modelQuota'] },
  { id: 'modelPickerQuota', since: '2.40.0', selector: '[data-testid="model-selector-picker-quota"]', features: ['modelQuota'] },
  { id: 'sidebarRow', selector: '[data-testid="conversation-row-sidebar"][data-cascade-id]', features: ['sidebar', 'rowGlow', 'palette'] },
  // Antigravity's loading dots on a running conversation's row: only there while one runs.
  { id: 'rowSpinner', selector: '[data-testid="conversation-row-sidebar"] [data-testid="status-loading-spinner"]', features: ['rowGlowHideSpinner'] },
  { id: 'newConversation', selector: '[data-testid="new-conversation-button"]', features: ['palette'] },
  { id: 'overviewPanel', selector: '[data-testid="overview-panel"]', features: ['overview'] },
  // The title-bar button that shows the overview; aria-pressed says whether it is open (Antigravity 2.38).
  { id: 'overviewToggle', selector: '[data-testid="toggle-overview-panel"]', features: ['overview'] },
  // A section of the overview (子智能体, 后台任务…): ZeroG's sections are placed after them.
  { id: 'overviewRow', selector: '[data-testid="overview-panel"] [data-testid^="overview-panel-row-"]', features: ['overview'] },
  // A section heading: ZeroG's own headings copy its classes so they look and hover the same.
  { id: 'overviewLabel', selector: '[data-testid="overview-panel"] .agy-hover-label', features: ['overview'] },
  // A row of the overview's 子智能体 section, carrying the subagent's conversation id.
  { id: 'subagentRow', selector: '[data-testid="subagent-node"][data-cascade-id]', features: ['overview'] },
  { id: 'userMessage', selector: '[data-testid="user-message"]', features: ['turnRail', 'turnSummary'] },
  { id: 'userMessageText', selector: '[data-testid="user-message-content"]', features: ['turnRail', 'fontSize'] },
  { id: 'userInputStep', selector: '[data-testid="user-input-step"]', features: ['density', 'userMessage'] },
  { id: 'userBubble', selector: '.agy-user-bubble-frame .agy-user-bubble', features: ['userMessage'] },
  { id: 'workedFor', selector: '[data-testid="worked-for-collapsible"]', features: ['turnSummary', 'density'] },
  { id: 'turnCards', selector: '[data-testid="turn-cards-container"]', features: ['density'] },
  // Each agent message is a block numbered with its step (Antigravity 2.38: data-step-index on the planner response).
  { id: 'replyStep', selector: '[data-step-index]', features: ['replyStats'] },
  { id: 'replyText', selector: '[data-testid="planner-response-text"]', features: ['density', 'fontSize'] },
  // Only in a conversation longer than what Antigravity shows at first.
  { id: 'loadOlder', selector: '[data-testid="load-older-messages-button"]', features: ['turnRail'] },
  { id: 'chatViewport', selector: '[data-testid="autoscroll-viewport"]', features: ['turnRail'] },
  { id: 'titlebarToolbar', selector: '[data-testid="pane-titlebar-toolbar"]', features: ['quickActions'] },
  // A plugin pane; ZeroG's own says whether "opened in ZeroG" needs a pointer to the right-hand pane.
  { id: 'sidecarFrame', selector: 'iframe[data-testid="sidecar-iframe"]', features: ['palette', 'quickActions'] },
  // Antigravity's own shortcut keys, read so ZeroG can warn about a shortcut that clashes.
  { id: 'keycap', selector: '.agy-shortcut-keycap', features: [] },
  // Antigravity sets its font on body[data-agy-font]; a picked font has to beat that.
  { id: 'fontRoot', selector: 'body[data-agy-font]', features: ['fontFamily', 'fontWeight'] },
  { id: 'theme', selector: 'body', vars: [...HOST_THEME_VARS], features: [] },
];

export const HOST_ANCHOR_IDS = new Set<string>(HOST_ANCHORS.map((a) => a.id));

/**
 * Antigravity versions ZeroG has been checked against by hand, newest first.
 * Add a version here once `pnpm compat:scan` and a day of use found nothing.
 */
export const VERIFIED_HOST_VERSIONS: readonly string[] = ['2.38.0'];

/** The newest of them, shown as "checked by hand on …". */
export const VERIFIED_HOST_VERSION = VERIFIED_HOST_VERSIONS[0]!;

export const isVerifiedHost = (version: string | null | undefined): boolean => !!version && VERIFIED_HOST_VERSIONS.includes(version);

/** "Antigravity/2.38.0 Chrome/…" → "2.38.0". */
export function hostVersionOf(browser: string | null | undefined): string | null {
  return (browser && /\bAntigravity\/([\w.-]+)/.exec(browser)?.[1]) || null;
}
