// Turns raw Antigravity steps into small, content-free records.
//
// A step can carry megabytes (file contents, command output). Only the fields
// the Agent Command Center shows are kept: type, state, timing, tool name and
// a short target (command line / path / query). Nothing here is persisted.
import { hostEnums } from '../host/enums.js';
import type { RawStep } from '../host/schemas.js';
import type { PlanItem, StepState, ToolKind } from '../shared/api.js';

export interface CompactStep {
  index: number;
  type: string;
  state: StepState;
  createdAt?: string;
  startedAt?: string;
  completedAt?: string;
  executionId?: string;
  /** Tool steps only. */
  tool?: string;
  kind?: ToolKind;
  target?: string;
  exitCode?: number;
  taskId?: string;
  taskTitle?: string;
  movedToBackgroundAt?: string;
  /** Model turn (PLANNER_RESPONSE). */
  model?: boolean;
  /** User request text, truncated. */
  prompt?: string;
  plan?: PlanItem[];
  errorMessage?: string;
  /** Subagent conversations the step started or managed (invoke_subagent, manage_subagents). */
  children?: string[];
}

const TARGET_MAX = 240;
const PROMPT_MAX = 160;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

function clip(s: string | undefined, max: number): string | undefined {
  if (!s) return undefined;
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** Maps CORTEX_STEP_STATUS_* (verified against Antigravity 2.38) to ZeroG step states. */
export function stepState(status: string | undefined): StepState {
  const s = hostEnums.note('stepStatus', status);
  if (s === 'DONE' || s === 'COMPLETED' || s === 'CLEARED') return 'done';
  if (s === 'WAITING') return 'waiting';
  if (/CANCEL|HALTED|INTERRUPTED/.test(s)) return 'cancelled';
  if (/ERROR|FAIL|INVALID/.test(s)) return 'error';
  if (/RUNNING|GENERATING|EXECUTING|STREAMING/.test(s)) return 'running';
  return 'pending';
}

export const isOpenStep = (s: { state: StepState }) => s.state === 'running' || s.state === 'pending' || s.state === 'waiting';

export function toolKind(name: string, source?: string): ToolKind {
  const n = name.toLowerCase();
  if (/mcp/i.test(source ?? '') || n.startsWith('mcp_') || n.includes('__')) return 'mcp';
  if (/update_steps|update_focus|task_boundary|notify_user|plan/.test(n)) return 'plan';
  if (/command|terminal|shell|send_command_input|command_status/.test(n)) return 'command';
  if (/write|replace|edit|create_file|delete_file|code_action|apply/.test(n)) return 'edit';
  if (/grep|search|find|codebase/.test(n)) return 'search';
  if (/browser|url|web|screenshot|navigate|click/.test(n)) return 'browser';
  if (/read|view|list_dir|list_files|outline|open/.test(n)) return 'read';
  return 'other';
}

export function uriToDisplay(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  try {
    const path = decodeURIComponent(new URL(uri).pathname);
    return /^\/[a-zA-Z]:/.test(path) ? path.slice(1) : path;
  } catch {
    return uri;
  }
}

function parseArgs(json: string | undefined): Obj | undefined {
  if (!json) return undefined;
  try {
    return obj(JSON.parse(json));
  } catch {
    return undefined;
  }
}

/** The one argument that says what a tool call acted on. */
function targetFromArgs(args: Obj | undefined): string | undefined {
  if (!args) return undefined;
  for (const key of ['CommandLine', 'Command', 'command', 'AbsolutePath', 'Path', 'path', 'TargetFile', 'File', 'file_path', 'DirectoryPath', 'SearchPath', 'Query', 'query', 'SearchPattern', 'Pattern', 'Url', 'url']) {
    const v = str(args[key]);
    if (v) return uriToDisplay(v);
  }
  return undefined;
}

function planFrom(args: Obj | undefined): PlanItem[] | undefined {
  const steps = args?.steps;
  if (!Array.isArray(steps)) return undefined;
  const items: PlanItem[] = [];
  for (const raw of steps) {
    const s = obj(raw);
    const title = str(s?.title) ?? str(s?.description) ?? str(s?.name);
    if (!title) continue;
    const status = (str(s?.status) ?? '').toLowerCase();
    items.push({
      title: clip(title, 120)!,
      status: /complete|done|finish/.test(status) ? 'done' : /progress|active|running|current/.test(status) ? 'active' : 'pending',
    });
  }
  return items.length ? items : undefined;
}

const CONVERSATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Conversation ids of the subagents a step started (invokeSubagent.results) or managed (manage_subagents payload). */
function childIds(step: Obj, toolName: string | undefined): string[] | undefined {
  const ids = new Set<string>();
  const add = (v: unknown) => {
    const s = str(v);
    if (s && CONVERSATION_ID.test(s)) ids.add(s.toLowerCase());
  };
  const invoke = obj(step.invokeSubagent);
  if (invoke && Array.isArray(invoke.results)) for (const r of invoke.results) add(obj(r)?.conversationId);
  if (toolName && /subagent/i.test(toolName)) {
    const payload = obj(obj(obj(step.generic)?.result)?.payload);
    if (payload && Array.isArray(payload.conversationIds)) for (const v of payload.conversationIds) add(v);
    if (payload && Array.isArray(payload.subagents)) for (const v of payload.subagents) add(obj(v)?.conversationId);
  }
  return ids.size ? [...ids] : undefined;
}

function errorMessage(step: Obj): string | undefined {
  for (const holder of [step, obj(step.metadata)]) {
    const e = holder?.error;
    const text = str(e) ?? str(obj(e)?.userErrorMessage) ?? str(obj(e)?.shortError) ?? str(obj(e)?.message) ?? str(holder?.errorMessage);
    if (text) return clip(text, 300);
  }
  return undefined;
}

export function compactStep(raw: RawStep, index: number): CompactStep {
  const step = raw as Obj;
  const type = hostEnums.note('stepType', str(step.type)) || 'UNKNOWN';
  const meta = obj(step.metadata) ?? {};
  const out: CompactStep = {
    index,
    type,
    state: stepState(str(step.status)),
    createdAt: str(meta.createdAt),
    startedAt: str(meta.startedAt),
    completedAt: str(meta.completedAt),
    executionId: str(meta.executionId),
  };

  const call = obj(meta.toolCall);
  const toolName = str(call?.name);
  if (toolName) {
    const args = parseArgs(str(call?.argumentsJson));
    out.tool = toolName;
    out.kind = toolKind(toolName, str(meta.toolSource));
    out.target = clip(targetFromArgs(args), TARGET_MAX);
    if (toolName === 'update_steps') out.plan = planFrom(args);
  }

  const run = obj(step.runCommand);
  if (run) {
    out.target ??= clip(str(run.commandLine) ?? str(run.proposedCommandLine), TARGET_MAX);
    out.exitCode = num(run.exitCode);
  }
  const view = obj(step.viewFile);
  if (view) out.target ??= clip(uriToDisplay(str(view.absolutePathUri) ?? ''), TARGET_MAX);

  const task = obj(step.taskDetails);
  if (task) {
    out.taskId = str(task.id);
    out.taskTitle = clip(str(task.title) ?? str(task.description), 120);
    out.movedToBackgroundAt = str(task.movedToBackgroundAt);
  }

  const children = childIds(step, toolName);
  if (children) out.children = children;

  if (type === 'PLANNER_RESPONSE') out.model = true;
  if (type === 'USER_INPUT') out.prompt = clip(str(obj(step.userInput)?.userResponse), PROMPT_MAX);
  if (out.state === 'error' || out.state === 'cancelled') out.errorMessage = errorMessage(step);
  return out;
}

/** Tool steps are the ones the model asked for; host bookkeeping steps are not. */
export function isToolStep(s: CompactStep): boolean {
  return Boolean(s.tool);
}
