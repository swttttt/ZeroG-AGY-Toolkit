import { z } from 'zod';
import type { Handler } from './http.js';
import { json, parseBody } from './route-util.js';
import type { ProxyManager } from './proxy.js';

/** Without a url: the proxy in use. */
const TestBody = z.object({ url: z.string().optional(), forceHttp1: z.boolean().optional() });

export function registerProxyRoutes(routes: Map<string, Handler>, proxy: ProxyManager): void {
  routes.set('GET /api/proxy', async () => json(await proxy.status()));

  routes.set('POST /api/proxy/detect', async () => {
    const detected = await proxy.detect();
    return json({ detected });
  });

  routes.set('POST /api/proxy/test', async ({ body }) => {
    // A body that does not fit keeps the answer this route always gave for a bad value.
    const input = parseBody(TestBody, await body(), 'bad_param');
    return json(await proxy.test(input.url, input.forceHttp1));
  });
}
