import { buildContextReport } from '../../core/context.js';
import { contextRunway } from '../../core/runway.js';
import { extractTurns } from '../../core/session-extract.js';
import { isSessionId } from '../../host/paths.js';
import { normaliseGenerations } from '../../telemetry/generations.js';
import { HttpError } from '../http.js';
import { hostError, json } from '../route-util.js';
import type { RouteContext } from './types.js';

export function registerContextRoutes({ deps, routes, services }: RouteContext): void {
  const { adapter, settings, log } = deps;

  routes.set('GET /api/context', async ({ url }) => {
    const list = await services.loadSessions();
    const requested = url.searchParams.get('session');
    if (requested && !isSessionId(requested)) throw new HttpError(400, 'session must be a conversation id', 'bad_param');
    const session = requested ? list.find((s) => s.id === requested) : (list.find((s) => s.running) ?? list[0]);
    if (!session) throw new HttpError(404, 'no session', 'no_session');
    try {
      const [{ metadata, stepTimes }, steps] = await Promise.all([
        // The same reading the window and the attention list use for this conversation.
        services.contexts.read(session, session.running ? 2000 : 15_000),
        // Steps only label tool output (files vs other tools); the report stands without them.
        services.tracker.steps(session).catch((error) => {
          log.warn('context', `steps for ${session.id.slice(0, 8)}: ${(error as Error).message}`);
          return undefined;
        }),
      ]);
      const report = buildContextReport(session, metadata, stepTimes, steps && new Map(steps.map((st) => [st.index, st])));
      if (!report) throw new HttpError(404, 'this session has no context data yet', 'no_context');
      // Turns left, the same estimate the input bar shows; the report stands without it.
      const index = deps.explorer?.index;
      const turns = await (settings.get().sessionIndex && index ? index.ensure(session).then((e) => e.turns) : adapter.steps(session.id, 0).then((raw) => extractTurns(raw))).catch(() => null);
      const runway = turns?.length
        ? contextRunway(normaliseGenerations(session.id, metadata, stepTimes), turns, { used: report.used, max: report.max, lastCompactionAt: report.compactions.at(-1)?.before, running: session.running })
        : undefined;
      return json(runway ? { ...report, runway } : report);
    } catch (error) {
      throw hostError(error);
    }
  });
}
