import { HttpError, type Handler } from './http.js';
import { json } from './route-util.js';
import { inspectWsl, isValidDistroName, restartWslServer, restoreWslCredentials, syncWslCredentials, type WslDeps } from '../platform/wsl.js';

export interface WslRouteDeps {
  payloadFor: (accountId: string) => Promise<string | null>;
  currentAccountId: () => string | null;
  wslDeps?: WslDeps;
}

const ACCOUNT_ID = /^[0-9a-f]{12}$/;

export function registerWslRoutes(routes: Map<string, Handler>, deps: WslRouteDeps): void {
  const confirmed = (input: { confirm?: unknown } | undefined, what: string) => {
    if (input?.confirm !== true) throw new HttpError(400, `${what} needs confirm: true`, 'confirm_required');
  };

  routes.set('GET /api/wsl/status', async () => json(await inspectWsl(deps.wslDeps)));

  routes.set('POST /api/wsl/sync-auth', async ({ body }) => {
    const input = (await body()) as { distro?: unknown; account?: unknown; alsoCli?: unknown; confirm?: unknown } | undefined;
    if (!isValidDistroName(input?.distro)) throw new HttpError(400, 'invalid WSL distro name', 'bad_param');
    confirmed(input, 'syncing isolated sign-in to WSL2');
    const account = typeof input?.account === 'string' && ACCOUNT_ID.test(input.account) ? input.account : deps.currentAccountId();
    if (!account) throw new HttpError(409, 'no account is signed in; choose one', 'no_account');
    const payload = await deps.payloadFor(account);
    if (!payload) throw new HttpError(404, 'that account has no saved sign-in', 'no_signin');
    return json(await syncWslCredentials({ distro: input.distro, payload, alsoCli: input?.alsoCli === true }, deps.wslDeps));
  });

  routes.set('POST /api/wsl/restore-auth', async ({ body }) => {
    const input = (await body()) as { distro?: unknown; confirm?: unknown } | undefined;
    if (!isValidDistroName(input?.distro)) throw new HttpError(400, 'invalid WSL distro name', 'bad_param');
    confirmed(input, 'restoring sign-in in WSL2');
    return json(await restoreWslCredentials(input.distro, deps.wslDeps));
  });

  // Stops the Antigravity server in the distro (it does not start it again): the next window that connects starts a fresh one.
  routes.set('POST /api/wsl/restart-server', async ({ body }) => {
    const input = (await body()) as { distro?: unknown; confirm?: unknown } | undefined;
    if (!isValidDistroName(input?.distro)) throw new HttpError(400, 'invalid WSL distro name', 'bad_param');
    confirmed(input, 'stopping the Antigravity server inside WSL2');
    return json(await restartWslServer(input.distro, deps.wslDeps));
  });
}
