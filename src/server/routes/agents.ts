import { z } from 'zod';
import { compactStep, type CompactStep } from '../../agents/steps.js';
import { agentState, backgroundFrom, currentTool, summarize, tokensBySession } from '../../agents/tracker.js';
import { isSessionId } from '../../host/paths.js';
import type { AgentActionsResponse, AgentStateInfo, AgentStatesResponse, AgentsResponse, BackgroundTaskInfo, CliInfo, SessionSummary } from '../../shared/api.js';
import { HttpError } from '../http.js';
import { hostError, intParam, json, memo, parseBody } from '../route-util.js';
import { mapSettled } from '../../core/concurrency.js';
import type { RouteContext } from './types.js';

const StopBody = z.object({
  sessionId: z.string().optional(),
  tree: z.boolean().optional(),
  // Checked below, so a missing confirmation keeps its own answer.
  confirm: z.unknown().optional(),
});

/** Agent Command Center. */
export function registerAgentRoutes({ deps, routes, services }: RouteContext): void {
  const { adapter, telemetry, actions, log } = deps;
  const { tracker, settled } = services;

  const mcp = memo(10_000, () => adapter.mcpServers());
  const hostBackground = memo(4000, async (): Promise<BackgroundTaskInfo[]> =>
    (await adapter.backgroundTasks()).map((raw) => {
      const s = compactStep(raw, 0);
      const id = s.taskId ?? '';
      return { id, sessionId: id.split('/')[0] ?? '', title: s.taskTitle, command: s.target, startedAt: s.movedToBackgroundAt ?? s.startedAt, state: s.state };
    }),
  );

  /** The conversations a window covers: those running, and those active in it. */
  const trackedSince = async (from: number) => (await services.loadSessions()).filter((s) => s.running || Date.parse(s.modifiedAt ?? '') >= from || Date.parse(s.lastUserInputAt ?? '') >= from);
  const readSteps = (tracked: SessionSummary[]) => mapSettled(tracked, 2, (s) => tracker.steps(s));

  /** Background tasks: the host's live list plus the open ones seen in tracked conversations. */
  const openBackground = (tracked: SessionSummary[], stepLists: (CompactStep[] | Error | undefined)[], host: BackgroundTaskInfo[] | null) => {
    const background = new Map<string, BackgroundTaskInfo>();
    for (const [i, s] of tracked.entries()) {
      const steps = stepLists[i];
      if (steps && !(steps instanceof Error)) for (const b of backgroundFrom(steps, s.id)) if (b.state === 'running' || b.state === 'pending' || b.state === 'waiting') background.set(b.id, b);
    }
    for (const b of host ?? []) if (b.id) background.set(b.id, b);
    return [...background.values()];
  };

  routes.set('GET /api/agents', async ({ url }) => {
    const hours = intParam(url, 'hours', 24, 1, 168);
    const now = Date.now();
    const from = now - hours * 3_600_000;
    const tracked = await trackedSince(from);
    const [stepLists, usage, mcpState, bg] = await Promise.all([
      readSteps(tracked),
      telemetry.records(tracked).catch(() => ({ records: [], scanned: 0, failed: tracked.length })),
      settled(mcp(), 'mcp'),
      settled(hostBackground(), 'background tasks'),
    ]);
    const tokens = tokensBySession(usage.records);
    let failed = 0;
    const agents = tracked.flatMap((s, i) => {
      const steps = stepLists[i];
      if (steps instanceof Error) {
        failed++;
        log.warn('agents', `steps for ${s.id.slice(0, 8)}: ${steps.message}`);
        return [];
      }
      return [summarize(s, steps!, { from, to: now, now, tokens: tokens.get(s.id) })];
    });
    // Running first, then most recent activity.
    agents.sort((a, b) => Number(b.state !== 'idle') - Number(a.state !== 'idle') || (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? ''));
    const inWindow = (iso?: string) => {
      const t = Date.parse(iso ?? '');
      return Number.isFinite(t) && t >= from;
    };
    let toolCalls = 0;
    let errors = 0;
    for (const steps of stepLists) {
      if (!steps || steps instanceof Error) continue;
      for (const st of steps) {
        if (!inWindow(st.startedAt ?? st.createdAt)) continue;
        if (st.tool) toolCalls++;
        if (st.state === 'error' || (st.exitCode !== undefined && st.exitCode !== 0)) errors++;
      }
    }
    const data: AgentsResponse = {
      agents,
      window: { from: new Date(from).toISOString(), to: new Date(now).toISOString(), hours },
      totals: {
        running: agents.filter((a) => a.state !== 'idle').length,
        active: agents.filter((a) => a.spans.length > 0).length,
        toolCalls,
        errors,
        activeMs: agents.reduce((sum, a) => sum + a.spans.reduce((t, [x, y]) => t + (Date.parse(y) - Date.parse(x)), 0), 0),
      },
      mcp: mcpState,
      background: openBackground(tracked, stepLists, bg),
      failed,
      source: 'official',
      fetchedAt: new Date(now).toISOString(),
    };
    return json(data);
  });

  // What the task notices poll on every page of the panel: each conversation's state and the open
  // background tasks. The step histories come from the tracker's cache as for the Task Center; the
  // token counts, MCP servers, timeline and statistics are left out.
  routes.set('GET /api/agents/states', async ({ url }) => {
    const hours = intParam(url, 'hours', 24, 1, 168);
    const now = Date.now();
    const tracked = await trackedSince(now - hours * 3_600_000);
    const [stepLists, bg] = await Promise.all([readSteps(tracked), settled(hostBackground(), 'background tasks')]);
    const agents: AgentStateInfo[] = [];
    for (const [i, s] of tracked.entries()) {
      const steps = stepLists[i];
      if (!steps || steps instanceof Error) continue;
      const current = currentTool(steps);
      agents.push({ id: s.id, title: s.title, state: agentState(s, steps), ...(current ? { current: { state: current.state } } : {}) });
    }
    const data: AgentStatesResponse = { agents, background: openBackground(tracked, stepLists, bg), fetchedAt: new Date(now).toISOString() };
    return json(data);
  });

  routes.set('GET /api/agents/session', async ({ url }) => {
    const id = url.searchParams.get('id') ?? '';
    if (!isSessionId(id)) throw new HttpError(400, 'id must be a conversation id', 'bad_param');
    const list = await services.loadSessions();
    const session = list.find((s) => s.id === id);
    if (!session) throw new HttpError(404, 'conversation not found', 'no_session');
    try {
      const usage = await telemetry.records([session]).catch(() => ({ records: [] }));
      return json(await tracker.detail(session, list, tokensBySession(usage.records).get(id)));
    } catch (error) {
      throw hostError(error);
    }
  });

  routes.set('POST /api/agents/stop', async ({ body }) => {
    const input = parseBody(StopBody, await body(), 'bad_param');
    const sessionId = input.sessionId ?? '';
    if (!isSessionId(sessionId)) throw new HttpError(400, 'sessionId must be a conversation id', 'bad_param');
    // The UI only sends this after the user confirmed in a dialog.
    if (input.confirm !== true) throw new HttpError(400, 'stopping an agent needs confirm: true', 'confirm_required');
    const tree = input.tree === true;
    const session = (await services.loadSessions()).find((s) => s.id === sessionId);
    if (!session) throw new HttpError(404, 'conversation not found', 'no_session');
    if (!session.running) throw new HttpError(409, 'this agent is not running', 'not_running');
    try {
      if (tree) await adapter.stopTree(sessionId);
      else await adapter.cancel(sessionId);
    } catch (error) {
      await actions.record({ action: tree ? 'stop-tree' : 'stop', sessionId, title: session.title, ok: false, detail: (error as Error).message.slice(0, 200) });
      log.warn('agents', `stop ${sessionId.slice(0, 8)} failed: ${(error as Error).message}`);
      throw hostError(error);
    }
    const action = await actions.record({ action: tree ? 'stop-tree' : 'stop', sessionId, title: session.title, ok: true });
    log.info('agents', `stopped ${sessionId.slice(0, 8)}${tree ? ' (tree)' : ''}`);
    return json(action);
  });

  // Where the `zerog` command line and MCP server are, for the settings page to show and copy.
  routes.set('GET /api/cli', async () => {
    const r = deps.cli?.() ?? null;
    const body: CliInfo = r ? { installed: true, dir: r.dir, cli: r.cli, mcp: r.mcp, mcpConfig: JSON.stringify(r.mcpConfig, null, 2) } : { installed: false };
    return json(body);
  });

  routes.set('GET /api/agents/actions', async () => {
    const data: AgentActionsResponse = { actions: await actions.list(50) };
    return json(data);
  });
}
