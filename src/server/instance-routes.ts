import { HttpError, type Handler, type Reply } from './http.js';
import { InstanceError, MAX_INSTANCES, type InstanceManager } from './instances.js';

/**
 * Extra Antigravity instances: more Antigravity windows side by side, each with its own
 * `--user-data-dir` (settings, extensions state, open projects, window layout).
 * Since Antigravity 2.6 every instance shares the one Google sign-in (it lives in the system
 * credential store), so instances separate projects and settings, not accounts.
 */

import type { InstanceCreateRequest, InstanceInfo, InstanceLaunchResponse, InstanceRemoveResponse, InstanceSavedResponse, InstancesResponse, InstanceStopResponse, InstanceUpdateRequest } from '../shared/api.js';

export type { InstanceCreateRequest, InstanceEnv, InstanceEnvKey, InstanceInfo, InstanceLaunchResponse, InstanceRemoveRequest, InstanceRemoveResponse, InstanceSavedResponse, InstancesResponse, InstanceStopResponse, InstanceUpdateRequest } from '../shared/api.js';

// ── Routes ────────────────────────────────────────────────────────────

export interface InstanceRouteDeps {
  manager: InstanceManager;
}

const json = (data: unknown, status = 200): Reply => ({ kind: 'json', data, status });
const ID = /^[0-9a-f]{8}$/;

export function registerInstanceRoutes(routes: Map<string, Handler>, deps: InstanceRouteDeps): void {
  const { manager } = deps;

  const object = async (body: () => Promise<unknown>): Promise<Record<string, unknown>> => {
    const value = await body();
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'the body must be a JSON object', 'bad_param');
    return value as Record<string, unknown>;
  };
  const idOf = (input: Record<string, unknown>): string => {
    if (typeof input.id !== 'string' || !ID.test(input.id)) throw new HttpError(400, 'id must be an instance id', 'bad_param');
    return input.id;
  };
  const confirmed = (input: Record<string, unknown>, what: string) => {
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
      instances: list.instances,
    };
    return json(body);
  });

  routes.set('POST /api/instances', async ({ body }) => {
    const input = await object(body);
    const instance = await call(() => manager.create(input));
    return json({ instance } satisfies InstanceSavedResponse, 201);
  });

  routes.set('POST /api/instances/update', async ({ body }) => {
    const input = await object(body);
    const id = idOf(input);
    const instance = await call(() => manager.update(id, input));
    return json({ instance } satisfies InstanceSavedResponse);
  });

  // Removing forgets the instance; with deleteData its folder goes to the trash (inside ~/.zerog/instances only).
  routes.set('POST /api/instances/remove', async ({ body }) => {
    const input = await object(body);
    const id = idOf(input);
    confirmed(input, 'removing an instance');
    const result = await call(() => manager.remove(id, { deleteData: input.deleteData === true }));
    return json({ ok: true, ...result } satisfies InstanceRemoveResponse);
  });

  routes.set('POST /api/instances/launch', async ({ body }) => {
    const id = idOf(await object(body));
    const result = await call(() => manager.launch(id));
    return json({ ok: true, ...result } satisfies InstanceLaunchResponse);
  });

  // Closes it the way the user would: unsaved-changes prompts still appear.
  routes.set('POST /api/instances/stop', async ({ body }) => {
    const input = await object(body);
    const id = idOf(input);
    confirmed(input, 'closing an instance');
    const result = await call(() => manager.stop(id));
    return json({ ok: true, ...result } satisfies InstanceStopResponse);
  });
}
