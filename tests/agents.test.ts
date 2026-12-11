import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { compactStep, isOpenStep, stepState, toolKind } from '../src/agents/steps';
import { activitySpans, agentState, AgentTracker, errorRecords, IDLE_GAP_MS, runRecords, summarize } from '../src/agents/tracker';
import type { HostAdapter } from '../src/host/adapter';
import type { RawStep } from '../src/host/schemas';
import type { AgentsResponse, AgentStatesResponse } from '../src/shared/api';
import { HttpError } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import { ActionLog } from '../src/server/store/actions';
import { SESSION_ID, session } from './helpers';

const T0 = Date.parse('2026-12-05T10:00:00.000Z');
const iso = (ms: number) => new Date(T0 + ms).toISOString();

function raw(over: { type?: string; status?: string; start?: number; end?: number; exec?: string; tool?: string; args?: object; extra?: object } = {}): RawStep {
  return {
    type: `CORTEX_STEP_TYPE_${over.type ?? 'RUN_COMMAND'}`,
    status: `CORTEX_STEP_STATUS_${over.status ?? 'DONE'}`,
    metadata: {
      createdAt: over.start !== undefined ? iso(over.start) : undefined,
      startedAt: over.start !== undefined ? iso(over.start) : undefined,
      completedAt: over.end !== undefined ? iso(over.end) : undefined,
      executionId: over.exec,
      toolCall: over.tool ? { name: over.tool, argumentsJson: JSON.stringify(over.args ?? {}) } : undefined,
    },
    ...over.extra,
  } as RawStep;
}

describe('step parsing', () => {
  it('maps every host status, including approval waits', () => {
    expect(stepState('CORTEX_STEP_STATUS_DONE')).toBe('done');
    expect(stepState('CORTEX_STEP_STATUS_CLEARED')).toBe('done');
    expect(stepState('CORTEX_STEP_STATUS_WAITING')).toBe('waiting');
    expect(stepState('CORTEX_STEP_STATUS_RUNNING')).toBe('running');
    expect(stepState('CORTEX_STEP_STATUS_GENERATING')).toBe('running');
    expect(stepState('CORTEX_STEP_STATUS_CANCELED')).toBe('cancelled');
    expect(stepState('CORTEX_STEP_STATUS_HALTED')).toBe('cancelled');
    expect(stepState('CORTEX_STEP_STATUS_INTERRUPTED')).toBe('cancelled');
    expect(stepState('CORTEX_STEP_STATUS_ERROR')).toBe('error');
    expect(stepState('CORTEX_STEP_STATUS_INVALID')).toBe('error');
    expect(stepState('CORTEX_STEP_STATUS_QUEUED')).toBe('pending');
    expect(stepState(undefined)).toBe('pending');
    expect(isOpenStep({ state: 'waiting' })).toBe(true);
    expect(isOpenStep({ state: 'done' })).toBe(false);
  });

  it('classifies tools', () => {
    expect(toolKind('run_command')).toBe('command');
    expect(toolKind('read_file')).toBe('read');
    expect(toolKind('replace_file_content')).toBe('edit');
    expect(toolKind('grep_search')).toBe('search');
    expect(toolKind('update_steps')).toBe('plan');
    expect(toolKind('browser_navigate')).toBe('browser');
    expect(toolKind('github__create_issue')).toBe('mcp');
    expect(toolKind('anything', 'MCP')).toBe('mcp');
    expect(toolKind('mystery')).toBe('other');
  });

  it('keeps only a short target and never step content', () => {
    const long = 'x'.repeat(500);
    const s = compactStep(
      raw({ tool: 'run_command', args: { CommandLine: `echo ${long}` }, extra: { runCommand: { exitCode: '2', combinedOutput: 'SECRET OUTPUT' } } }),
      3,
    );
    expect(s.index).toBe(3);
    expect(s.kind).toBe('command');
    expect(s.exitCode).toBe(2);
    expect(s.target!.length).toBeLessThanOrEqual(240);
    expect(JSON.stringify(s)).not.toContain('SECRET OUTPUT');
  });

  it('turns file URIs into paths and parses plans', () => {
    expect(compactStep(raw({ tool: 'view_file', args: { AbsolutePath: 'file:///d%3A/work/a%20b.ts' } }), 0).target).toBe('d:/work/a b.ts');
    const plan = compactStep(
      raw({ tool: 'update_steps', args: { steps: [{ title: 'Read', status: 'completed' }, { title: 'Fix', status: 'in_progress' }, { title: 'Test' }, { status: 'done' }] } }),
      0,
    ).plan;
    expect(plan).toEqual([
      { title: 'Read', status: 'done' },
      { title: 'Fix', status: 'active' },
      { title: 'Test', status: 'pending' },
    ]);
  });

  it('reads the conversation ids of the subagents a step started or managed, and nothing else', () => {
    const A = 'AAAAAAAA-1111-4222-8333-444444444444';
    const B = 'bbbbbbbb-1111-4222-8333-444444444444';
    const started = compactStep(raw({ type: 'INVOKE_SUBAGENT', tool: 'invoke_subagent', extra: { invokeSubagent: { subagents: [{ role: 'r' }], results: [{ conversationId: A, logAbsoluteUri: 'file:///x' }, { conversationId: 'not-an-id' }] } } }), 0);
    expect(started.children).toEqual([A.toLowerCase()]);
    const managed = compactStep(raw({ type: 'GENERIC', tool: 'manage_subagents', extra: { generic: { result: { payload: { conversationIds: [A], subagents: [{ conversationId: B, stepIndex: 3 }] } } } } }), 0);
    expect(managed.children).toEqual([A.toLowerCase(), B]);
    // Ids in another tool's payload are not subagents.
    expect(compactStep(raw({ type: 'GENERIC', tool: 'list_conversations', extra: { generic: { result: { payload: { conversationIds: [A] } } } } }), 0).children).toBeUndefined();
  });

  it('records background tasks and errors', () => {
    const s = compactStep(raw({ status: 'ERROR', extra: { taskDetails: { id: 't1', title: 'dev server', movedToBackgroundAt: iso(0) }, error: { userErrorMessage: 'boom' } } }), 0);
    expect(s).toMatchObject({ taskId: 't1', taskTitle: 'dev server', movedToBackgroundAt: iso(0), state: 'error', errorMessage: 'boom' });
  });
});

describe('tracker', () => {
  const steps = [
    raw({ type: 'USER_INPUT', start: 0, end: 0, extra: { userInput: { userResponse: 'please fix the build' } } }),
    raw({ type: 'PLANNER_RESPONSE', start: 1000, end: 2000, exec: 'e1' }),
    raw({ tool: 'run_command', start: 2000, end: 5000, exec: 'e1', args: { CommandLine: 'pnpm test' }, extra: { runCommand: { exitCode: 1 } } }),
    raw({ tool: 'read_file', start: 5000 + IDLE_GAP_MS + 1, end: 5000 + IDLE_GAP_MS + 2000, exec: 'e2' }),
    raw({ tool: 'run_command', status: 'WAITING', start: 5000 + IDLE_GAP_MS + 3000, exec: 'e2' }),
  ].map(compactStep);
  const now = T0 + 5000 + IDLE_GAP_MS + 10_000;

  it('splits activity at gaps over the idle threshold', () => {
    const spans = activitySpans(steps, now);
    expect(spans).toHaveLength(2);
    expect(spans[0]).toEqual([T0, T0 + 5000]);
    expect(spans[1]![1]).toBe(now); // the waiting step is still open
  });

  it('reports a running agent with a held step as waiting', () => {
    expect(agentState(session({ running: true }), steps)).toBe('waiting');
    expect(agentState(session({ running: true }), steps.slice(0, 4))).toBe('running');
    expect(agentState(session({ running: false }), steps)).toBe('idle');
  });

  it('summarises without inventing progress', () => {
    const s = summarize(session({ running: true }), steps, { from: 0, to: now, now });
    expect(s).toMatchObject({ state: 'waiting', steps: 5, toolCalls: 3, modelCalls: 1, errors: 1, cancelled: 0 });
    expect(s.current).toMatchObject({ tool: 'run_command', state: 'waiting' });
    expect(s.plan).toBeUndefined();
  });

  it('groups runs by execution and keeps the prompt', () => {
    const runs = runRecords(steps, true, now);
    expect(runs.map((r) => [r.executionId, r.state, r.toolCalls])).toEqual([
      ['e1', 'done', 1],
      ['e2', 'running', 2],
    ]);
    expect(runs[0]!.prompt).toBe('please fix the build');
    expect(runs[1]!.endedAt).toBeUndefined();
  });

  it('lists non-zero exits as failures', () => {
    expect(errorRecords(steps)).toEqual([expect.objectContaining({ index: 2, kind: 'exit', exitCode: 1, tool: 'run_command' })]);
  });

  it('reads only from the first open step on later calls, and starts over after a rewind', async () => {
    let host: RawStep[] = [raw({ start: 0, end: 1000 }), raw({ status: 'RUNNING', start: 1000 })];
    const calls: number[] = [];
    const adapter = { steps: vi.fn(async (_id: string, offset: number) => (calls.push(offset), host.slice(offset))) } as unknown as HostAdapter;
    const tracker = new AgentTracker(adapter);

    expect((await tracker.steps(session({ stepCount: 2, running: true }))).map((s) => s.state)).toEqual(['done', 'running']);
    // Unchanged: served from cache.
    await tracker.steps(session({ stepCount: 2, running: true }));
    expect(calls).toEqual([0]);

    host = [host[0]!, raw({ start: 1000, end: 2000 }), raw({ start: 2000, end: 3000 })];
    expect((await tracker.steps(session({ stepCount: 3, running: false, modifiedAt: iso(3000) }))).map((s) => s.index)).toEqual([0, 1, 2]);
    expect(calls).toEqual([0, 1]);

    host = [raw({ start: 0, end: 500 })];
    expect(await tracker.steps(session({ stepCount: 1, modifiedAt: iso(4000) }))).toHaveLength(1);
    expect(calls).toEqual([0, 1, 0]);
  });
});

describe('stop route', () => {
  const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });

  function setup(running: boolean) {
    const adapter = {
      sessions: vi.fn(async () => [session({ running })]),
      cancel: vi.fn(async () => {}),
      stopTree: vi.fn(async () => {}),
    };
    const dir = mkdtempSync(join(tmpdir(), 'zerog-actions-'));
    const actions = new ActionLog(dir);
    const routes = createRoutes({ adapter, actions, log: quiet, telemetry: {}, settings: {}, paths: {}, version: 't', startedAt: iso(0) } as unknown as RouteDeps);
    const stop = (body: unknown) => routes.get('POST /api/agents/stop')!({ url: new URL('http://x/api/agents/stop'), method: 'POST', body: async () => body });
    return { adapter, actions, stop };
  }

  const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: HttpError) => `${e.status} ${e.code}`);

  it('refuses without an explicit confirmation', async () => {
    const { adapter, stop } = setup(true);
    expect(await code(stop({ sessionId: SESSION_ID }))).toBe('400 confirm_required');
    expect(await code(stop({ sessionId: 'nope', confirm: true }))).toBe('400 bad_param');
    expect(adapter.cancel).not.toHaveBeenCalled();
  });

  it('refuses when the agent is not running', async () => {
    const { adapter, stop } = setup(false);
    expect(await code(stop({ sessionId: SESSION_ID, confirm: true }))).toBe('409 not_running');
    expect(adapter.cancel).not.toHaveBeenCalled();
  });

  it('calls the official stop and records it', async () => {
    const { adapter, actions, stop } = setup(true);
    await stop({ sessionId: SESSION_ID, confirm: true });
    await stop({ sessionId: SESSION_ID, confirm: true, tree: true });
    expect(adapter.cancel).toHaveBeenCalledWith(SESSION_ID);
    expect(adapter.stopTree).toHaveBeenCalledWith(SESSION_ID);
    const log = await actions.list();
    expect(log.map((a) => [a.action, a.ok])).toEqual([
      ['stop-tree', true],
      ['stop', true],
    ]);
  });

  it('records a failed stop', async () => {
    const { adapter, actions, stop } = setup(true);
    adapter.cancel.mockRejectedValueOnce(new Error('host said no'));
    expect(await code(stop({ sessionId: SESSION_ID, confirm: true }))).not.toBe('ok');
    expect((await actions.list())[0]).toMatchObject({ action: 'stop', ok: false, detail: 'host said no' });
  });
});

describe('agent states route', () => {
  const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
  const WAITS = SESSION_ID;
  const FAILED = '22222222-3333-4444-8555-666666666666';
  const OLD = '33333333-4444-4555-8666-777777777777';

  it('gives each conversation of the window its state and the open background tasks, and reads no tokens or MCP servers', async () => {
    const recent = new Date(Date.now() - 60_000).toISOString();
    const history: Record<string, RawStep[]> = {
      // A command moved to the background (still running), then one held for approval.
      [WAITS]: [raw({ tool: 'run_command', status: 'RUNNING', start: 0, extra: { taskDetails: { id: `${WAITS}/1`, title: 'dev server', movedToBackgroundAt: iso(500) } } }), raw({ tool: 'run_command', status: 'WAITING', start: 2000 })],
      [FAILED]: [raw({ tool: 'read_file', start: 0, end: 1000 }), raw({ tool: 'run_command', status: 'ERROR', start: 1000, end: 2000 }), raw({ type: 'PLANNER_RESPONSE', start: 2000, end: 3000 })],
    };
    const adapter = {
      sessions: vi.fn(async () => [
        session({ id: WAITS, title: 'Waits', running: true, status: 'RUNNING', stepCount: 2, modifiedAt: recent }),
        session({ id: FAILED, title: 'Failed', stepCount: 3, modifiedAt: recent }),
        session({ id: OLD, title: 'Old', modifiedAt: '2020-01-01T00:00:00.000Z' }),
      ]),
      steps: vi.fn(async (id: string) => history[id] ?? []),
      backgroundTasks: vi.fn(async () => []),
      mcpServers: vi.fn(async () => []),
    };
    const telemetry = { records: vi.fn(async () => ({ records: [], scanned: 0, failed: 0 })) };
    const dir = mkdtempSync(join(tmpdir(), 'zerog-actions-'));
    const routes = createRoutes({ adapter, actions: new ActionLog(dir), log: quiet, telemetry, settings: {}, paths: {}, version: 't', startedAt: iso(0) } as unknown as RouteDeps);
    const res = (await routes.get('GET /api/agents/states')!({ url: new URL('http://x/api/agents/states'), method: 'GET', body: async () => undefined })) as { data: AgentStatesResponse };
    expect(res.data.agents).toEqual([
      { id: WAITS, title: 'Waits', state: 'waiting', current: { state: 'waiting' } },
      { id: FAILED, title: 'Failed', state: 'idle', current: { state: 'error' } },
    ]);
    expect(res.data.background).toEqual([expect.objectContaining({ id: `${WAITS}/1`, sessionId: WAITS, title: 'dev server', state: 'running' })]);
    expect(adapter.steps.mock.calls.map(([id]) => id).sort(), 'only the conversations of the window').toEqual([WAITS, FAILED].sort());
    expect(telemetry.records).not.toHaveBeenCalled();
    expect(adapter.mcpServers).not.toHaveBeenCalled();
    // The Task Center's own data agrees on every state and background task.
    const full = (await routes.get('GET /api/agents')!({ url: new URL('http://x/api/agents'), method: 'GET', body: async () => undefined })) as { data: AgentsResponse };
    expect(full.data.agents.map((a) => ({ id: a.id, title: a.title, state: a.state, current: { state: a.current?.state } }))).toEqual(res.data.agents);
    expect(full.data.background).toEqual(res.data.background);
  });
});

describe('task notices', async () => {
  const { taskNotices, taskSnapshot } = await import('../ui/src/lib/task-notices');
  type Data = Parameters<typeof taskSnapshot>[0];
  const agent = (id: string, state: 'running' | 'waiting' | 'idle', current?: 'done' | 'error') =>
    ({ id, title: `T-${id}`, state, current: current ? { state: current } : undefined }) as Data['agents'][number];
  const data = (agents: Data['agents'], background: Data['background'] = []) => ({ agents, background }) as Data;
  const diff = (a: Data, b: Data, mode: 'all' | 'approval' | 'off' = 'all') => taskNotices(taskSnapshot(a), b, taskSnapshot(b), mode).map((n) => `${n.kind}:${n.title}`);

  it('reports approval waits, finished runs and finished background tasks', () => {
    const bg = { id: 'b1', sessionId: 'a', title: 'dev server', state: 'running' } as Data['background'][number];
    const before = data([agent('a', 'running'), agent('b', 'running'), agent('c', 'idle')], [bg]);
    const after = data([agent('a', 'waiting'), agent('b', 'idle', 'error'), agent('c', 'idle')]);
    expect(diff(before, after)).toEqual(['waiting:T-a', 'done:T-b', 'background:dev server']);
    expect(taskNotices(taskSnapshot(before), after, taskSnapshot(after), 'all')[1]).toMatchObject({ failed: true });
  });

  it('only reports approvals in approval mode, and nothing when off', () => {
    const before = data([agent('a', 'running'), agent('b', 'running')]);
    const after = data([agent('a', 'waiting'), agent('b', 'idle')]);
    expect(diff(before, after, 'approval')).toEqual(['waiting:T-a']);
    expect(diff(before, after, 'off')).toEqual([]);
  });

  it('does not repeat a notice or invent one for conversations it never saw running', () => {
    const waiting = data([agent('a', 'waiting')]);
    expect(diff(waiting, waiting)).toEqual([]);
    expect(diff(data([]), data([agent('x', 'idle')]))).toEqual([]);
    expect(diff(data([]), data([agent('x', 'waiting')]))).toEqual(['waiting:T-x']);
  });
});
