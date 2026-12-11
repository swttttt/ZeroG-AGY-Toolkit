// Agent Bridge for Antigravity's own agents.
//
// Everything shown in the Agent Command Center comes from the host's step
// history (GetCascadeTrajectorySteps) and run status; nothing is inferred
// from guesses. Step histories are large, so each conversation is read once
// and afterwards only from its first unfinished step (the host supports an
// offset), and only a compact, content-free copy is kept in memory.
import type { HostAdapter } from '../host/adapter.js';
import type { RawStep } from '../host/schemas.js';
import type {
  AgentDetail,
  AgentError,
  AgentRun,
  AgentState,
  AgentSummary,
  BackgroundTaskInfo,
  SessionSummary,
  ToolCallRecord,
} from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';
import { compactStep, isOpenStep, isToolStep, type CompactStep } from './steps.js';

/** Gaps longer than this split activity into separate spans (the agent was waiting). */
export const IDLE_GAP_MS = 3 * 60_000;
const MAX_CACHED = 60;

interface Entry {
  key: string;
  steps: CompactStep[];
  firstOpen: number;
  usedAt: number;
}

type Interval = [number, number];

const ms = (iso: string | undefined): number | undefined => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : undefined;
};

function interval(s: CompactStep, now: number): Interval | undefined {
  const start = ms(s.startedAt) ?? ms(s.createdAt);
  if (start === undefined) return undefined;
  const open = isOpenStep(s);
  const end = ms(s.completedAt) ?? (open ? now : start);
  return [start, Math.max(start, end)];
}

/** Merges step intervals into activity spans; gaps over IDLE_GAP_MS separate them. */
export function activitySpans(steps: readonly CompactStep[], now: number): Interval[] {
  const list = steps.map((s) => interval(s, now)).filter((i): i is Interval => Boolean(i)).sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [a, b] of list) {
    const last = out.at(-1);
    if (last && a - last[1] <= IDLE_GAP_MS) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Run status from the host; a running agent with a step held for approval is "waiting". */
export function agentState(session: SessionSummary, steps?: readonly CompactStep[]): AgentState {
  if (!session.running) return 'idle';
  return steps?.some((s) => s.state === 'waiting') ? 'waiting' : 'running';
}

const isError = (s: CompactStep) => s.state === 'error' || (s.exitCode !== undefined && s.exitCode !== 0);

export interface SummaryOptions {
  from: number;
  to: number;
  now: number;
  tokens?: AgentSummary['tokens'];
}

/** The tool step in progress, or the last finished one when none is open. */
export function currentTool(steps: readonly CompactStep[]): CompactStep | undefined {
  const tools = steps.filter(isToolStep);
  return [...tools].reverse().find(isOpenStep) ?? tools.at(-1);
}

export function summarize(session: SessionSummary, steps: readonly CompactStep[], opts: SummaryOptions): AgentSummary {
  const spans = activitySpans(steps, opts.now);
  const tools = steps.filter(isToolStep);
  const last = currentTool(steps);
  const planStep = [...steps].reverse().find((s) => s.plan);
  const plan = planStep?.plan;
  const background = new Set(steps.filter((s) => s.movedToBackgroundAt && s.taskId).map((s) => s.taskId));

  return {
    id: session.id,
    title: session.title,
    workspace: session.workspaces[0],
    status: session.status,
    state: agentState(session, steps),
    startedAt: spans.length ? new Date(spans[0]![0]).toISOString() : session.createdAt,
    lastActivityAt: spans.length ? new Date(spans.at(-1)![1]).toISOString() : session.modifiedAt,
    activeMs: spans.reduce((sum, [a, b]) => sum + (b - a), 0),
    steps: steps.length,
    toolCalls: tools.length,
    modelCalls: steps.filter((s) => s.model).length,
    errors: steps.filter(isError).length,
    cancelled: steps.filter((s) => s.state === 'cancelled').length,
    current: last ? { tool: last.tool, kind: last.kind, target: last.target, since: last.startedAt ?? last.createdAt, state: last.state } : undefined,
    plan: plan ? { items: plan, done: plan.filter((p) => p.status === 'done').length, total: plan.length } : undefined,
    tokens: opts.tokens,
    spans: spans
      .filter(([a, b]) => b >= opts.from && a <= opts.to)
      .map(([a, b]) => [new Date(Math.max(a, opts.from)).toISOString(), new Date(Math.min(b, opts.to)).toISOString()]),
    rootId: session.rootId,
    backgroundTasks: background.size,
  };
}

export function toolRecords(steps: readonly CompactStep[]): ToolCallRecord[] {
  return steps.filter(isToolStep).map((s) => {
    const start = ms(s.startedAt) ?? ms(s.createdAt);
    const end = ms(s.completedAt);
    return {
      index: s.index,
      tool: s.tool!,
      kind: s.kind ?? 'other',
      target: s.target,
      state: s.state,
      startedAt: s.startedAt ?? s.createdAt,
      endedAt: s.completedAt,
      durationMs: start !== undefined && end !== undefined && end >= start ? end - start : undefined,
      exitCode: s.exitCode,
      backgroundTaskId: s.movedToBackgroundAt ? s.taskId : undefined,
      executionId: s.executionId,
    };
  });
}

export function errorRecords(steps: readonly CompactStep[]): AgentError[] {
  return steps.filter((s) => isError(s) || s.state === 'cancelled').map((s) => ({
    index: s.index,
    at: s.completedAt ?? s.startedAt ?? s.createdAt,
    tool: s.tool ?? s.type.toLowerCase(),
    kind: s.state === 'cancelled' ? 'cancelled' : s.state === 'error' ? 'error' : 'exit',
    exitCode: s.exitCode,
    message: s.errorMessage,
  }));
}

/** Groups steps into executions (one per request the agent worked on). */
export function runRecords(steps: readonly CompactStep[], running: boolean, now: number): AgentRun[] {
  const runs: Array<AgentRun & { _steps: CompactStep[] }> = [];
  let prompt: string | undefined;
  for (const s of steps) {
    if (s.type === 'USER_INPUT' && s.prompt) prompt = s.prompt;
    if (!s.executionId) continue;
    let run = runs.at(-1);
    if (!run || run.executionId !== s.executionId) {
      run = { executionId: s.executionId, prompt, durationMs: 0, steps: 0, toolCalls: 0, modelCalls: 0, errors: 0, state: 'done', _steps: [] };
      runs.push(run);
      prompt = undefined;
    }
    run._steps.push(s);
  }
  return runs.map(({ _steps, ...run }, i) => {
    const spans = activitySpans(_steps, now);
    const lastStep = _steps.at(-1);
    const open = _steps.some(isOpenStep);
    return {
      ...run,
      startedAt: spans.length ? new Date(spans[0]![0]).toISOString() : undefined,
      endedAt: spans.length && !(open && running) ? new Date(spans.at(-1)![1]).toISOString() : undefined,
      durationMs: spans.reduce((sum, [a, b]) => sum + (b - a), 0),
      steps: _steps.length,
      toolCalls: _steps.filter(isToolStep).length,
      modelCalls: _steps.filter((s) => s.model).length,
      errors: _steps.filter(isError).length,
      state: open && running && i === runs.length - 1 ? 'running' : lastStep?.state === 'cancelled' ? 'cancelled' : lastStep?.state === 'error' ? 'error' : 'done',
    };
  });
}

export function backgroundFrom(steps: readonly CompactStep[], sessionId: string): BackgroundTaskInfo[] {
  const byId = new Map<string, BackgroundTaskInfo>();
  for (const s of steps) {
    if (!s.taskId || !s.movedToBackgroundAt) continue;
    byId.set(s.taskId, {
      id: s.taskId,
      sessionId,
      title: s.taskTitle,
      command: s.target,
      startedAt: s.movedToBackgroundAt,
      state: s.state,
    });
  }
  return [...byId.values()];
}

export function tokensBySession(records: readonly GenerationRecord[]): Map<string, NonNullable<AgentSummary['tokens']>> {
  const map = new Map<string, NonNullable<AgentSummary['tokens']>>();
  for (const r of records) {
    const t = map.get(r.sessionId) ?? { input: 0, output: 0, cacheRead: 0, calls: 0 };
    t.input += r.input;
    t.output += r.output;
    t.cacheRead += r.cacheRead;
    t.calls += 1;
    map.set(r.sessionId, t);
  }
  return map;
}

export class AgentTracker {
  private cache = new Map<string, Entry>();
  private inflight = new Map<string, Promise<CompactStep[]>>();

  constructor(private readonly adapter: HostAdapter) {}

  /** Steps of one conversation, reading only what changed since the last call. */
  async steps(session: SessionSummary): Promise<CompactStep[]> {
    const key = `${session.stepCount}|${session.modifiedAt ?? ''}|${session.status}`;
    const hit = this.cache.get(session.id);
    if (hit && hit.key === key) {
      hit.usedAt = Date.now();
      return hit.steps;
    }
    let pending = this.inflight.get(session.id);
    if (!pending) {
      pending = this.load(session, key, hit).finally(() => this.inflight.delete(session.id));
      this.inflight.set(session.id, pending);
    }
    return pending;
  }

  private async load(session: SessionSummary, key: string, prev: Entry | undefined): Promise<CompactStep[]> {
    // A conversation rewound to an earlier step has fewer steps than we hold: start over.
    const rewound = prev && session.stepCount > 0 && session.stepCount < prev.steps.length;
    const base = prev && !rewound ? prev : undefined;
    const offset = base ? base.firstOpen : 0;
    const raw: RawStep[] = await this.adapter.steps(session.id, offset);
    const fresh = raw.map((r, k) => compactStep(r, offset + k));
    const steps = base ? [...base.steps.slice(0, offset), ...fresh] : fresh;
    const open = steps.findIndex(isOpenStep);
    this.cache.set(session.id, { key, steps, firstOpen: open < 0 ? steps.length : open, usedAt: Date.now() });
    this.evict();
    return steps;
  }

  private evict(): void {
    if (this.cache.size <= MAX_CACHED) return;
    const oldest = [...this.cache.entries()].sort((a, b) => a[1].usedAt - b[1].usedAt).slice(0, this.cache.size - MAX_CACHED);
    for (const [id] of oldest) this.cache.delete(id);
  }

  /** Builds the full detail for one conversation. */
  async detail(session: SessionSummary, all: readonly SessionSummary[], tokens: AgentSummary['tokens'], now = Date.now()): Promise<AgentDetail> {
    const steps = await this.steps(session);
    return {
      summary: summarize(session, steps, { from: 0, to: now, now, tokens }),
      tools: toolRecords(steps),
      errors: errorRecords(steps),
      runs: runRecords(steps, session.running, now),
      background: backgroundFrom(steps, session.id),
      children: all.filter((s) => s.rootId === session.id).map((s) => ({ id: s.id, title: s.title, state: agentState(s) })),
      source: 'official',
    };
  }
}
