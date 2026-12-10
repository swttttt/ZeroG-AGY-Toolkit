import { z } from 'zod';
import { HttpError, type Handler } from './http.js';
import { json, parseBody } from './route-util.js';
import { inspectWsl, isValidDistroName, restartWslServer, restoreWslCredentials, syncWslCredentials, type WslDeps } from '../platform/wsl.js';

export interface WslRouteDeps {
  payloadFor: (accountId: string) => Promise<string | null>;
  currentAccountId: () => string | null;
  wslDeps?: WslDeps;
}

const ACCOUNT_ID = /^[0-9a-f]{12}$/;

// The distro name is checked by isValidDistroName, confirm by confirmed (each with its own answer).
const DistroBody = z.object({ distro: z.string(), confirm: z.unknown().optional() });
const SyncBody = DistroBody.extend({ account: z.string().optional(), alsoCli: z.boolean().optional() });
/** A body that does not fit keeps the answer these routes always gave for a bad value. */
const body = <T>(schema: z.ZodType<T>, raw: unknown) => parseBody(schema, raw, 'bad_param');

export function registerWslRoutes(routes: Map<string, Handler>, deps: WslRouteDeps): void {
  const confirmed = (input: { confirm?: unknown }, what: string) => {
    if (input.confirm !== true) throw new HttpError(400, `${what} needs confirm: true`, 'confirm_required');
  };
  const distroOf = (input: { distro: string }): string => {
    if (!isValidDistroName(input.distro)) throw new HttpError(400, 'invalid WSL distro name', 'bad_param');
    return input.distro;
  };

  routes.set('GET /api/wsl/status', async () => json(await inspectWsl(deps.wslDeps)));

  routes.set('POST /api/wsl/sync-auth', async (ctx) => {
    const input = body(SyncBody, await ctx.body());
    const distro = distroOf(input);
    confirmed(input, 'syncing isolated sign-in to WSL2');
    // Not an account id: the signed-in account, as before.
    const account = input.account && ACCOUNT_ID.test(input.account) ? input.account : deps.currentAccountId();
    if (!account) throw new HttpError(409, 'no account is signed in; choose one', 'no_account');
    const payload = await deps.payloadFor(account);
    if (!payload) throw new HttpError(404, 'that account has no saved sign-in', 'no_signin');
    return json(await syncWslCredentials({ distro, payload, alsoCli: input.alsoCli === true }, deps.wslDeps));
  });

  routes.set('POST /api/wsl/restore-auth', async (ctx) => {
    const input = body(DistroBody, await ctx.body());
    const distro = distroOf(input);
    confirmed(input, 'restoring sign-in in WSL2');
    return json(await restoreWslCredentials(distro, deps.wslDeps));
  });

  // Stops the Antigravity server in the distro (it does not start it again): the next window that connects starts a fresh one.
  routes.set('POST /api/wsl/restart-server', async (ctx) => {
    const input = body(DistroBody, await ctx.body());
    const distro = distroOf(input);
    confirmed(input, 'stopping the Antigravity server inside WSL2');
    return json(await restartWslServer(distro, deps.wslDeps));
  });
}
