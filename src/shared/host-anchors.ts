/**
 * The parts of Antigravity's window the in-window components attach to. They
 * are not a public interface: an Antigravity update can rename or remove any
 * of them, so the components report which ones they have seen and the
 * compatibility check compares that per Antigravity version.
 *
 * Several only exist while something is open (the model menu, the overview
 * pane, a conversation), so "not seen yet" is normal until the user opens it.
 */
export interface HostAnchor {
  id: HostAnchorId;
  selector: string;
  /** settings.nativeUi switches that stop working without it. */
  features: string[];
}

export type HostAnchorId =
  | 'composer'
  | 'composerSurface'
  | 'modelTrigger'
  | 'permissionsTrigger'
  | 'modelMenu'
  | 'sidebarRow'
  | 'newConversation'
  | 'overviewPanel'
  | 'overviewToggle'
  | 'subagentRow'
  | 'userMessage'
  | 'workedFor'
  | 'replyStep'
  | 'chatViewport'
  | 'titlebarToolbar';

export const HOST_ANCHORS: HostAnchor[] = [
  { id: 'composer', selector: '[data-testid="agent-input-box"]', features: ['inputBar', 'footer', 'runGlow', 'phaseOrb'] },
  { id: 'composerSurface', selector: '[data-testid="agent-input-box"] .surface-composer', features: ['runGlow', 'quotaHalo'] },
  { id: 'modelTrigger', selector: '[data-testid="model-selector-trigger"]', features: ['inputBar', 'quotaHalo'] },
  { id: 'permissionsTrigger', selector: '[data-testid="permissions-selector-trigger"]', features: ['inputBar'] },
  { id: 'modelMenu', selector: '[data-testid="model-selector-panel"]', features: ['modelQuota'] },
  { id: 'sidebarRow', selector: '[data-testid="conversation-row-sidebar"][data-cascade-id]', features: ['sidebar', 'rowGlow', 'palette'] },
  { id: 'newConversation', selector: '[data-testid="new-conversation-button"]', features: ['palette'] },
  { id: 'overviewPanel', selector: '[data-testid="overview-panel"]', features: ['overview'] },
  // The title-bar button that shows the overview; aria-pressed says whether it is open (Antigravity 2.38).
  { id: 'overviewToggle', selector: '[data-testid="toggle-overview-panel"]', features: ['overview'] },
  // A row of the overview's 子智能体 section, carrying the subagent's conversation id.
  { id: 'subagentRow', selector: '[data-testid="subagent-node"][data-cascade-id]', features: ['overview'] },
  { id: 'userMessage', selector: '[data-testid="user-message"]', features: ['turnRail', 'turnSummary'] },
  { id: 'workedFor', selector: '[data-testid="worked-for-collapsible"]', features: ['turnSummary'] },
  // Each agent message is a block numbered with its step (Antigravity 2.38: data-step-index on the planner response).
  { id: 'replyStep', selector: '[data-step-index]', features: ['replyStats'] },
  { id: 'chatViewport', selector: '[data-testid="autoscroll-viewport"]', features: ['turnRail'] },
  { id: 'titlebarToolbar', selector: '[data-testid="pane-titlebar-toolbar"]', features: ['quickActions'] },
];

export const HOST_ANCHOR_IDS = new Set<string>(HOST_ANCHORS.map((a) => a.id));

/** The Antigravity version ZeroG's in-window components were last checked against by hand. */
export const VERIFIED_HOST_VERSION = '2.38.0';

/** "Antigravity/2.38.0 Chrome/…" → "2.38.0". */
export function hostVersionOf(browser: string | null | undefined): string | null {
  return (browser && /\bAntigravity\/([\w.-]+)/.exec(browser)?.[1]) || null;
}
