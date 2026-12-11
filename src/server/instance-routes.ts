import { z } from 'zod';
import { HttpError, type Handler, type Reply } from './http.js';
import { ALLOWED_INSTANCE_ARGS, InstanceError, MAX_INSTANCES, type InstanceManager } from './instances.js';
import { parseBody } from './route-util.js';

/**
 * Extra Antigravity instances: more Antigravity windows side by side, each with its own
 * `--user-data-dir` (settings, extensions state, open projects, window layout).
 * Since Antigravity 2.6 every instance shares the one Google sign-in (it lives in the system
 * credential store), so instances separate projects and settings, not accounts.
 */

import type { InstanceLaunchResponse, InstanceRemoveResponse, InstanceSavedResponse, InstancesResponse, InstanceStopResponse } from '../shared/api.js';

export type { InstanceCreateRequest, InstanceEnv, InstanceEnvKey, InstanceInfo, InstanceLaunchResponse, InstanceRemoveRequest, InstanceRemoveResponse, InstanceSavedResponse, InstancesResponse, InstanceStopResponse, InstanceUpdateRequest } from '../shared/api.js';

// ── Routes ────────────────────────────────────────────────────────────

export interface InstanceRouteDeps {
  manager: InstanceManager;
}

const json = (data: unknown, status = 200): Reply => ({ kind: 'json', data, status });
const ID = /^[0-9a-f]{8}$/;

// Request bodies. An instance's own fields (name, arguments, proxies, folders) are checked by the
// manager, which says what is wrong with each; the id's format and confirm by the handlers.
const Fields = z.record(z.string(), z.unknown());
const IdBody = z.looseObject({ id: z.string(), confirm: z.unknown().optional() });
const RemoveBody = IdBody.extend({ deleteData: z.boolean().optional() });
/** A body that does not fit keeps the answer these routes always gave for a bad value. */
const bodyOf = async <T>(schema: z.ZodType<T>, body: () => Promise<unknown>) => parseBody(schema, await body(), 'bad_param');

export function registerInstanceRoutes(routes: Map<string, Handler>, deps: InstanceRouteDeps): void {
  const { manager } = deps;

  const idOf = (input: { id: string }): string => {
    if (!ID.test(input.id)) throw new HttpError(400, 'id must be an instance id', 'bad_param');
    return input.id;
  };
  const confirmed = (input: { confirm?: unknown }, what: string) => {
    if (input.confirm !== true) throw new HttpError(400, `${what} needs confirm: true`, 'confirm_required');
  };
  const call = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof InstanceError) throw new HttpError(error.status, error.message, error.code);
      throw error;
    }
  };

  routes.set('GET /api/instances', async () => {
    const [list, exe] = await Promise.all([call(() => manager.list()), manager.antigravity().catch(() => null)]);
    const body: InstancesResponse = {
      supported: manager.supported,
      antigravityFound: !!exe,
      processes: list.processes,
      root: manager.root,
      max: MAX_INSTANCES,
      allowedArgs: [...ALLOWED_INSTANCE_ARGS],
      instances: list.instances,
    };
    return json(body);
  });

  routes.set('POST /api/instances', async ({ body }) => {
    const input = await bodyOf(Fields, body);
    const instance = await call(() => manager.create(input));
    return json({ instance } satisfies InstanceSavedResponse, 201);
  });

  routes.set('POST /api/instances/update', async ({ body }) => {
    const input = await bodyOf(IdBody, body);
    const id = idOf(input);
    const instance = await call(() => manager.update(id, input));
    return json({ instance } satisfies InstanceSavedResponse);
  });

  // Removing forgets the instance; with deleteData its folder goes to the trash (inside ~/.zerog/instances only).
  routes.set('POST /api/instances/remove', async ({ body }) => {
    const input = await bodyOf(RemoveBody, body);
    const id = idOf(input);
    confirmed(input, 'removing an instance');
    const result = await call(() => manager.remove(id, { deleteData: input.deleteData === true }));
    return json({ ok: true, ...result } satisfies InstanceRemoveResponse);
  });

  routes.set('POST /api/instances/launch', async ({ body }) => {
    const id = idOf(await bodyOf(IdBody, body));
    const result = await call(() => manager.launch(id));
    return json({ ok: true, ...result } satisfies InstanceLaunchResponse);
  });

  // Closes it the way the user would: unsaved-changes prompts still appear.
  routes.set('POST /api/instances/stop', async ({ body }) => {
    const input = await bodyOf(IdBody, body);
    const id = idOf(input);
    confirmed(input, 'closing an instance');
    const result = await call(() => manager.stop(id));
    return json({ ok: true, ...result } satisfies InstanceStopResponse);
  });
}
