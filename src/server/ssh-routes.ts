import { z } from 'zod';
import { HttpError, type Handler, type Reply } from './http.js';
import { parseBody, settingsFile, settingsPullReply, updateSettings } from './route-util.js';
import { parseTarget, SshSyncError, type SshErrorCode, type SshHost, type SshRestoreResult, type SshStopResult, type SshSyncLogEntry, type SshSyncResult, type SshSyncService } from './ssh-sync.js';
import type { SshRemoteService } from './ssh-remote.js';
import { exportSettings, type SettingsStore } from './store/settings.js';

/**
 * Sign-in sync to SSH hosts. Everything that changes a remote machine needs `confirm: true`;
 * the sign-in itself never leaves the server side (payloadFor → ssh's stdin), and the
 * replies carry only paths, counts and states.
 */

export interface SshRouteDeps {
  sync: SshSyncService;
  /** The saved sign-in (Antigravity's token JSON) of a ZeroG account, or null when none is saved. */
  payloadFor?: (accountId: string) => Promise<string | null>;
  /** The signed-in ZeroG account, the default for a sync. */
  currentAccountId?: () => string | null;
  /** Zero-install SSH remote sessions/usage collector and cross-device settings sync. */
  remote?: SshRemoteService;
  settings?: SettingsStore;
  version?: string;
  /** Called when a host's copy of sessions and usage was read again or forgotten. */
  onRemoteChange?: () => void;
}

export interface SshHostsResponse {
  /** Whether the ssh program was found. */
  ssh: boolean;
  hosts: SshHost[];
}

export interface SshLogResponse {
  /** Newest first. */
  entries: SshSyncLogEntry[];
}

export type SshSyncResponse = SshSyncResult & { ok: true; account: string };
export type SshRestoreResponse = SshRestoreResult & { ok: true };
export type SshStopResponse = SshStopResult & { ok: true };

const json = (data: unknown, status = 200): Reply => ({ kind: 'json', data, status });
const ID = /^[0-9a-f]{12}$/;

// The host, given or not, is checked by hostOf (its own answer, bad_host); confirm by confirmed (confirm_required).
const HostField = z.unknown().optional();
const HostBody = z.object({ host: HostField });
const HostConfirmBody = z.object({ host: HostField, confirm: z.unknown().optional() });
const SyncBody = z.object({
  host: HostField,
  account: z.string().regex(ID, 'must be an account id').nullish(),
  alsoCli: z.boolean().optional(),
  confirm: z.unknown().optional(),
});
const PullBody = z.object({ host: HostField, apply: z.boolean().optional(), expect: z.string().optional() });
/** A body that does not fit keeps the answer these routes always gave for a bad value. */
const body = <T>(schema: z.ZodType<T>, raw: unknown) => parseBody(schema, raw, 'bad_param');

const STATUS: Record<SshErrorCode, number> = {
  bad_host: 400,
  bad_payload: 409,
  busy: 409,
  no_backup: 404,
  no_ssh: 501,
  auth: 502,
  hostkey: 502,
  unreachable: 502,
  remote: 502,
  timeout: 504,
};

/** SshSyncError → HttpError with the same code (its message is already cleaned of tokens). */
function httpError(error: unknown): unknown {
  if (error instanceof SshSyncError) return new HttpError(STATUS[error.code], error.message, error.code);
  return error;
}

async function guarded<T>(act: () => Promise<T>): Promise<T> {
  try {
    return await act();
  } catch (error) {
    throw httpError(error);
  }
}

export function registerSshRoutes(routes: Map<string, Handler>, deps: SshRouteDeps): void {
  const { sync } = deps;

  const hostOf = (value: unknown): string => {
    if (!parseTarget(value)) throw new HttpError(400, 'host must be an ssh config alias or [user@]host[:port] (letters, digits, . _ -)', 'bad_host');
    return value as string;
  };
  const confirmed = (input: { confirm?: unknown } | undefined, what: string) => {
    if (input?.confirm !== true) throw new HttpError(400, `${what} needs confirm: true`, 'confirm_required');
  };

  routes.set('GET /api/ssh/hosts', async () => {
    const body: SshHostsResponse = { ssh: sync.available(), hosts: await sync.hosts().catch(() => []) };
    return json(body);
  });

  routes.set('GET /api/ssh/log', async () => {
    const body: SshLogResponse = { entries: await sync.history(100) };
    return json(body);
  });

  // Writes the chosen account's sign-in on the host (Antigravity's file; the CLI's too when asked).
  if (deps.payloadFor && deps.currentAccountId) {
    const payloadFor = deps.payloadFor;
    const currentAccountId = deps.currentAccountId;
    routes.set('POST /api/ssh/sync', async (ctx) => {
      const input = body(SyncBody, await ctx.body());
      const host = hostOf(input.host);
      confirmed(input, 'writing a sign-in to an ssh host');
      const account = typeof input.account === 'string' ? input.account : currentAccountId();
      if (!account || !ID.test(account)) throw new HttpError(409, 'no account is signed in; choose one', 'no_account');
      let payload: string | null;
      try {
        payload = await payloadFor(account);
      } catch {
        throw new HttpError(500, 'the saved sign-in could not be read', 'signin_unreadable');
      }
      if (!payload) throw new HttpError(404, 'that account has no saved sign-in', 'no_signin');
      const result = await guarded(() => sync.sync({ host, accountId: account, payload, alsoCli: input.alsoCli === true }));
      const reply: SshSyncResponse = { ok: true, account, ...result };
      return json(reply);
    });
  }

  // Puts the host's sign-in files back as they were before the last sync.
  routes.set('POST /api/ssh/restore', async (ctx) => {
    const input = body(HostConfirmBody, await ctx.body());
    const host = hostOf(input.host);
    confirmed(input, 'restoring the sign-in on an ssh host');
    const reply: SshRestoreResponse = { ok: true, ...(await guarded(() => sync.restore({ host }))) };
    return json(reply);
  });

  // Stops this user's Antigravity server on the host, so the next connection starts one with the new sign-in.
  routes.set('POST /api/ssh/stop-server', async (ctx) => {
    const input = body(HostConfirmBody, await ctx.body());
    const host = hostOf(input.host);
    confirmed(input, 'stopping the Antigravity server on an ssh host');
    const reply: SshStopResponse = { ok: true, ...(await guarded(() => sync.stopServer({ host }))) };
    return json(reply);
  });

  // Zero-install remote sessions/usage inspection & cross-device settings sync over SSH.
  if (deps.remote) {
    const remote = deps.remote;
    routes.set('GET /api/ssh/remote', async () => {
      const configuredHosts = deps.settings?.get().sshUsageHosts ?? [];
      return json({ ssh: remote.available(), configuredHosts, hosts: await remote.listCached(configuredHosts) });
    });

    routes.set('POST /api/ssh/remote/pull', async (ctx) => {
      const host = hostOf(body(HostBody, await ctx.body()).host);
      const result = await guarded(() => remote.pullHost(host));
      deps.onRemoteChange?.();
      return json(result);
    });

    routes.set('POST /api/ssh/remote/pull-all', async () => {
      const hosts = deps.settings?.get().sshUsageHosts ?? [];
      const results = await Promise.all(
        hosts.map(async (host) => {
          try {
            return await remote.pullHost(host);
          } catch (error) {
            return { ok: false, host, error: (error as Error).message };
          }
        }),
      );
      if (hosts.length) deps.onRemoteChange?.();
      return json({ results });
    });

    /** Forgets a host: out of the configured list, and the sessions and usage cached from it deleted. Nothing on the host changes. */
    routes.set('POST /api/ssh/remote/remove', async (ctx) => {
      const host = hostOf(body(HostBody, await ctx.body()).host);
      const configured = deps.settings?.get().sshUsageHosts ?? [];
      if (deps.settings && configured.includes(host)) await updateSettings(deps.settings, { sshUsageHosts: configured.filter((h) => h !== host) });
      const removed = await remote.removeCache(host);
      deps.onRemoteChange?.();
      return json({ ok: true, host, removed });
    });

    routes.set('GET /api/ssh/remote/sessions', async ({ url }) => {
      const host = hostOf(url.searchParams.get('host'));
      const snap = await remote.cachedSnapshot(host);
      return json({ host, fetchedAt: snap?.fetchedAt ?? null, source: snap?.source ?? null, sessions: snap?.sessions ?? [] });
    });

    if (deps.settings) {
      const settings = deps.settings;
      const version = deps.version ?? '0.5.0';

      routes.set('POST /api/ssh/settings/push', async (ctx) => {
        const input = body(HostConfirmBody, await ctx.body());
        const host = hostOf(input.host);
        confirmed(input, 'pushing settings to an ssh host');
        const exported = exportSettings(settings.get(), version);
        return json(await guarded(() => remote.pushSettings(host, exported)));
      });

      // Without apply: what the host's file would change, and its digest. With apply and that digest: takes it.
      routes.set('POST /api/ssh/settings/pull', async (ctx) => {
        const input = body(PullBody, await ctx.body());
        const host = hostOf(input.host);
        const file = await guarded(() => remote.pullSettings(host));
        return json({ host, ...(await settingsFile(() => settingsPullReply(settings, file, input))) });
      });
    }
  }
}
