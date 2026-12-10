import type { MetaResponse, SearchResponse, SessionsResponse } from '../../shared/api.js';
import { HttpError } from '../http.js';
import { hostError, json } from '../route-util.js';
import type { RouteContext } from './types.js';

/** The server itself, the host's reading and its conversation list. */
export function registerHostRoutes({ deps, routes, services }: RouteContext): void {
  const { adapter } = deps;

  routes.set('GET /api/meta', async () => {
    const meta: MetaResponse = {
      name: 'ZeroG-AGY-Toolkit',
      version: deps.version,
      mode: adapter.mode,
      platform: process.platform,
      nodeVersion: process.version,
      dataDir: deps.paths.dataDir,
      appDataDir: deps.paths.appDataDir,
      host: await adapter.connection(),
      startedAt: deps.startedAt,
    };
    return json(meta);
  });

  routes.set('GET /api/host', async () => json(await services.host()));

  routes.set('GET /api/sessions', async () => {
    const data: SessionsResponse = { sessions: await services.loadSessions(), source: 'official', fetchedAt: new Date().toISOString() };
    return json(data);
  });

  routes.set('GET /api/search', async ({ url }) => {
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
    if (!q) throw new HttpError(400, 'q is required', 'bad_param');
    try {
      const data: SearchResponse = { query: q, hits: await adapter.search(q), source: 'official' };
      return json(data);
    } catch (error) {
      throw hostError(error);
    }
  });
}
