import { HttpError, type Handler } from './http.js';
import { json } from './route-util.js';
import type { ProxyManager } from './proxy.js';

export function registerProxyRoutes(routes: Map<string, Handler>, proxy: ProxyManager): void {
  routes.set('GET /api/proxy', async () => json(await proxy.status()));

  routes.set('POST /api/proxy/detect', async () => {
    const detected = await proxy.detect();
    return json({ detected });
  });

  routes.set('POST /api/proxy/test', async ({ body }) => {
    const input = (await body()) as { url?: unknown; forceHttp1?: unknown } | undefined;
    if (input?.url !== undefined && typeof input.url !== 'string') throw new HttpError(400, 'url must be a string', 'bad_param');
    if (input?.forceHttp1 !== undefined && typeof input.forceHttp1 !== 'boolean') throw new HttpError(400, 'forceHttp1 must be a boolean', 'bad_param');
    return json(await proxy.test(input?.url, input?.forceHttp1));
  });
}
