/**
 * Everything outside Antigravity's window that ZeroG relies on: the language
 * server's methods, the families of status values it sends, and the folders
 * and sign-in entries ZeroG reads. None of it is a public interface, so it is
 * kept in one place:
 *
 *   - the code takes its method names and prefixes from here (a method that is
 *     not listed does not type-check; tests/host-contract.test.ts catches the rest),
 *   - after Antigravity updates, the host check (server/host-check.ts) probes the
 *     read-only methods, folders and the sign-in, and holds back account
 *     switching on an unverified version until they pass,
 *   - `pnpm compat:scan` looks for every name in a new Antigravity before anyone
 *     has to use it.
 *
 * The parts of the window are in shared/host-anchors.ts.
 */

export const HOST_SERVICE = 'exa.language_server_pb.LanguageServerService';

export interface HostRpc {
  method: string;
  /** Changes something in Antigravity (a conversation, a sidecar), rather than only reading. */
  writes: boolean;
  /** Called by the host check after an update: read-only and cheap. */
  probe?: boolean;
}

export const HOST_RPC = [
  { method: 'GetUserStatus', writes: false, probe: true },
  { method: 'GetAuthStatus', writes: false, probe: true },
  { method: 'RetrieveUserQuotaSummary', writes: false, probe: true },
  { method: 'GetAvailableModels', writes: false, probe: true },
  { method: 'SearchConversations', writes: false, probe: true },
  { method: 'GetAllCascadeTrajectories', writes: false, probe: true },
  { method: 'GetSidecars', writes: false, probe: true },
  { method: 'GetMcpServerStates', writes: false, probe: true },
  { method: 'GetAllPlugins', writes: false },
  { method: 'ListBackgroundTasks', writes: false },
  { method: 'GetCascadeTrajectoryGeneratorMetadata', writes: false },
  { method: 'GetCascadeTrajectorySteps', writes: false },
  { method: 'ConvertTrajectoryToMarkdown', writes: false },
  { method: 'CancelCascadeInvocation', writes: true },
  { method: 'ForceStopCascadeTree', writes: true },
  { method: 'UpdateConversationAnnotations', writes: true },
  { method: 'ForkConversation', writes: true },
  { method: 'ManageSidecar', writes: true },
] as const satisfies readonly HostRpc[];

export type HostRpcMethod = (typeof HOST_RPC)[number]['method'];

/** http://<address>/<service>/<method>; the address may come with or without a scheme. */
export function hostRpcUrl(address: string, method: HostRpcMethod): string {
  return `http://${address.replace(/^https?:\/\//, '')}/${HOST_SERVICE}/${method}`;
}

/**
 * The language server also serves Antigravity's window at "/", with the app's
 * version in window.__APP_CONFIG__ (Antigravity 2.38). That is how ZeroG knows
 * the running version without being attached to the window.
 */
export const HOST_APP_PAGE = '/';

/** `…"appVersion":"2.38.0"…` → "2.38.0". */
export function appVersionOf(html: string): string | null {
  return /"appVersion"\s*:\s*"([\w.+-]{1,40})"/.exec(html.slice(0, 32_768))?.[1] ?? null;
}

/**
 * Families of values the language server sends as strings. ZeroG maps the ones
 * it knows; a value an update adds falls through to a default (a step shows as
 * pending, a status as unknown), so every value is recorded per Antigravity
 * version and new ones are listed in the compatibility check.
 */
export const HOST_ENUMS = {
  stepStatus: 'CORTEX_STEP_STATUS_',
  stepType: 'CORTEX_STEP_TYPE_',
  memoryTrigger: 'CORTEX_MEMORY_TRIGGER_',
  runStatus: 'CASCADE_RUN_STATUS_',
  modelProvider: 'MODEL_PROVIDER_',
  sidecarStatus: 'SIDECAR_STATUS_',
  mcpStatus: 'MCP_SERVER_STATUS_',
  matchSource: 'MATCH_SOURCE_',
  tokenType: 'TOKEN_TYPE_',
  apiProvider: 'API_PROVIDER_',
} as const;

export type HostEnumKind = keyof typeof HOST_ENUMS;

/**
 * Values ZeroG names one by one (without their prefix). The rest are matched
 * by pattern (…ERROR…, …RUNNING…) or only shown. If an update drops one of
 * these, a mapping goes quiet, so the scan reports it.
 */
export const HOST_ENUM_VALUES: Partial<Record<HostEnumKind, readonly string[]>> = {
  // COMPLETED is also mapped to done, as a safeguard: 2.38 has no such value.
  stepStatus: ['DONE', 'CLEARED', 'WAITING'],
  stepType: ['USER_INPUT', 'PLANNER_RESPONSE', 'SYSTEM_MESSAGE', 'CHECKPOINT', 'ERROR_MESSAGE'],
  tokenType: ['CHAT_MESSAGES'],
  sidecarStatus: ['RUNNING'],
  mcpStatus: ['READY', 'PENDING', 'ERROR'],
  matchSource: ['AGENT', 'USER'],
};

/** Values ZeroG sends in requests. */
export const HOST_REQUEST_VALUES = ['SIDECAR_ACTION_RESTART', 'FORK_TARGET_CURRENT_WORKSPACE'] as const;

/** Removes the family prefix: CORTEX_STEP_STATUS_DONE → DONE. */
export function enumValue(kind: HostEnumKind, raw: string | undefined): string {
  const prefix = HOST_ENUMS[kind];
  return raw?.startsWith(prefix) ? raw.slice(prefix.length) : (raw ?? '');
}

/** Where a host path starts. */
export type HostPathBase = 'appData' | 'config' | 'userData';

export interface HostPath {
  id: string;
  base: HostPathBase;
  /** Relative to the base; <…> marks a part that varies. */
  path: string;
  /** Only on these systems. */
  platforms?: NodeJS.Platform[];
  /** Only read when ZeroG runs outside Antigravity (development, the installer). */
  standalone?: boolean;
}

/**
 * appData = ~/.gemini/antigravity, config = ~/.gemini/config,
 * userData = Antigravity's Electron folder (%APPDATA%\Antigravity, ~/Library/Application Support/Antigravity, ~/.config/Antigravity).
 */
export const HOST_PATHS = [
  { id: 'brain', base: 'appData', path: 'brain' },
  { id: 'transcript', base: 'appData', path: 'brain/<conversation>/.system_generated/logs/transcript.jsonl' },
  { id: 'daemon', base: 'appData', path: 'daemon/hub_<pid>.json', standalone: true },
  { id: 'plugins', base: 'config', path: 'plugins' },
  { id: 'devtools', base: 'userData', path: 'DevToolsActivePort' },
  { id: 'scope', base: 'userData', path: 'credential-user-scope', platforms: ['win32'] },
] as const satisfies readonly HostPath[];

export type HostPathId = (typeof HOST_PATHS)[number]['id'];

/** Antigravity's own sign-in entry, per credential store. ZeroG only ever reads it, except when switching accounts. */
export const HOST_CREDENTIALS = {
  /** Windows Credential Manager target. */
  windows: 'gemini:antigravity',
} as const;

/**
 * Selectors the window translation never touches, because what is inside is
 * written by the user or the agent (messages, code, file names). If one of
 * them is renamed, text there could be translated by mistake, so they are
 * part of the contract too (runtime.ts keeps its own copy; the test compares).
 * A selector list names one area as different Antigravity versions call it;
 * the scan wants one of them found.
 */
const COMMON_GUARDS = [
  '[data-markdown-root]',
  '[data-testid="planner-response-text"]',
  '[data-testid="user-message-bubble"]',
  '[data-testid="user-message-content"]',
  '[data-testid="user-message-document-chip"]',
  '[data-testid="agent-message-bubble"]',
  '[data-testid="transcript-line-text"]',
  '[data-testid^="voice-transcript"]',
  '[data-testid="live-transcript"]',
  '[data-testid="vcs-commit-message"]',
  // A terminal tab: Antigravity 2.38 named it …terminal-surface, 2.39 terminal-tab-surface.
  '[data-testid*="terminal-surface"],[data-testid="terminal-tab-surface"]',
  '[data-testid="standalone-terminal-view"]',
  '[data-testid*="diff"]',
  '[data-testid*="file-viewer"]',
  '[data-testid="file-title-name"]',
  '[data-testid^="file-tree-node"]',
  '[data-project-label]',
  '[data-testid="breadcrumb-segment"]',
  '[data-testid="sidebar-agent-hover-card-title"]',
  '[data-testid="subagent-tab-header-title"]',
  '[data-testid="side-question-tab-header-title"]',
  '[data-testid="doc-row-title"]',
  '[data-testid="coordinator-card-title"]',
  '[data-testid="coordinator-hover-card-title"]',
  // Conversation titles: links to a conversation, the picker's entries, sidebar rows.
  'a[href^="/c/"]',
  '[data-testid^="fastpick-item-"]',
  '[data-testid^="conversation-row"]',
] as const;

// 2.40 removed the teammate threads and session references. Keep protecting both
// in older windows, without treating unrelated elements as renamed versions.
export const THREAD_GUARDS = ['[data-testid="teammate-message-bubble"]', '[data-testid="session-ref-title"]'] as const;
export const AGY_240_GUARDS = [
  '[data-queued-msg-id] > :first-child',
  '[data-testid="queued-message-drag-overlay"]',
  '[data-testid^="project-invite-row-"] span.truncate:first-child',
] as const;
export const HOST_TEXT_GUARDS = [
  ...COMMON_GUARDS,
  ...THREAD_GUARDS,
  ...AGY_240_GUARDS,
  '[data-testid="side-question-question"] > :not(:first-child)',
  '[data-testid="side-question-followup-user"]',
] as const;
