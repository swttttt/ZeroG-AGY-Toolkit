import type { DataTier } from './host.js';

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

/** One conversation as the task notices see it. */
export interface AgentStateInfo {
  id: string;
  title: string;
  state: AgentState;
  /** The tool step in progress, or the last finished one when idle (as AgentSummary.current). */
  current?: { state: StepState };
}

/**
 * GET /api/agents/states: what the task notices poll on every page, each conversation's state and
 * the open background tasks, without the Task Center's statistics, timeline, tokens and MCP servers.
 */
export interface AgentStatesResponse {
  agents: AgentStateInfo[];
  background: BackgroundTaskInfo[];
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
