import { z } from 'zod';
import type { UpdateHistoryResponse } from '../shared/update.js';
import { HttpError, type Handler } from '../server/http.js';
import { json } from '../server/route-util.js';
import type { UpdateManager } from './manager.js';
import { isSemver } from './semver.js';

const Version = z.string().max(64).refine(isSemver, 'not a version');

async function input<T extends z.ZodType>(body: () => Promise<unknown>, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await body());
  if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), 'bad_param');
  return parsed.data;
}

export function registerUpdateRoutes(routes: Map<string, Handler>, manager: UpdateManager): void {
  routes.set('GET /api/update', async () => json(manager.status()));
  routes.set('POST /api/update/check', async () => json(await manager.check(true)));
  // "Update now": installs, then restarts the ZeroG service into the new version by itself.
  routes.set('POST /api/update/start', async () => json(manager.startUpdate({ restart: true })));
  routes.set('POST /api/update/cancel', async () => json(manager.cancel()));
  routes.set('POST /api/update/reload', async () => {
    const restart = await manager.reload();
    return json({ restart, status: manager.status() });
  });
  routes.set('POST /api/update/snooze', async ({ body }) => {
    const { version, hours } = await input(body, z.object({ version: Version, hours: z.number().int().min(1).max(720).default(24) }).strict());
    return json(manager.snooze(version, hours));
  });
  routes.set('POST /api/update/skip', async ({ body }) => {
    const { version } = await input(body, z.object({ version: Version }).strict());
    return json(manager.skip(version));
  });
  routes.set('POST /api/update/ack', async ({ body }) => {
    const { id } = await input(body, z.object({ id: z.string().min(1).max(200) }).strict());
    return json(manager.acknowledge(id));
  });
  routes.set('POST /api/update/rollback', async () => json(await manager.rollback()));
  routes.set('GET /api/update/history', async () => {
    const data: UpdateHistoryResponse = { entries: manager.history() };
    return json(data);
  });
}
