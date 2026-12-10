import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findAntigravityExe } from '../../native/launch.js';
import { registerAccountRoutes } from '../account-routes.js';
import { AccountSwitcher } from '../account-switch.js';
import { AutoSwitch } from '../auto-switch.js';
import { registerSshRoutes } from '../ssh-routes.js';
import type { AccountBook } from '../store/accounts.js';
import { registerWslRoutes } from '../wsl-routes.js';
import type { RouteContext } from './types.js';

/**
 * Accounts and what moves a sign-in elsewhere: switching (with the window's restart), low-quota
 * automatic switching, and copying a saved sign-in to SSH hosts and WSL distros.
 */
export function registerAccountArea({ deps, routes, services }: RouteContext, book: AccountBook): void {
  const { adapter, settings, log } = deps;
  const { host, loadSessions } = services;
  const native = deps.native;
  const vault = native && deps.vault?.supported ? deps.vault : undefined;
  const switcher =
    vault && native
      ? new AccountSwitcher({
          vault,
          stateDir: native.stateDir,
          host,
          sessions: loadSessions,
          exe: () => findAntigravityExe(native.env),
          enhanced: async () => (await native.bridge.status()).endpoint.state === 'ok',
          log,
          proxyFor: (id) => book.list().find((a) => a.id === id)?.proxy,
          ...(deps.serverFile ? { serverFile: deps.serverFile } : {}),
          ...(deps.hostWatch ? { gate: () => deps.hostWatch!.gate(), allowHost: () => deps.hostWatch!.allowSwitch() } : {}),
        })
      : undefined;
  // A switch survives the restart it causes: pick it up again.
  switcher?.watch();
  const auto =
    vault && native && switcher
      ? new AutoSwitch({
          accounts: book,
          settings: () => settings.get(),
          saved: async () => (await vault.list()).saved,
          running: async () => (await loadSessions()).filter((s) => s.running).length,
          start: (to) => switcher.start({ mode: 'switch', to }),
          notify: (notice) => native.bridge.notify([notice]),
          log,
        })
      : undefined;
  if (deps.hooks && auto) deps.hooks.autoSwitch = auto;
  /** A saved sign-in as text, through a private temporary file that is removed straight after. */
  const payloadFor = vault
    ? async (id: string): Promise<string | null> => {
        const dir = await mkdtemp(join(tmpdir(), 'zerog-ssh-'));
        try {
          const file = join(dir, 'token');
          return (await vault.exportTo(id, file)) ? (await readFile(file, 'utf8')).trim() : null;
        } finally {
          await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
        }
      }
    : undefined;
  if (deps.ssh) {
    registerSshRoutes(routes, {
      sync: deps.ssh,
      ...(payloadFor ? { payloadFor, currentAccountId: () => book.activeId } : {}),
      ...(deps.sshRemote ? { remote: deps.sshRemote } : {}),
      settings,
      version: deps.version,
      // A host's copy read again is new usage: the usage views read it at once, not after their cache.
      onRemoteChange: () => services.usage.invalidate(),
    });
  }
  registerWslRoutes(routes, {
    payloadFor: payloadFor ?? (async () => null),
    currentAccountId: () => book.activeId,
  });
  const accountRoutes = registerAccountRoutes(routes, {
    adapter,
    accounts: book,
    host,
    sessions: loadSessions,
    settings: () => settings.get(),
    ...(vault ? { vault } : {}),
    ...(switcher ? { switcher } : {}),
    ...(vault && deps.agy ? { agy: deps.agy } : {}),
    ...(auto ? { auto } : {}),
    ...(switcher && deps.hostWatch ? { gate: () => deps.hostWatch!.gate() } : {}),
  });
  if (deps.hooks) deps.hooks.accountsBody = accountRoutes.body;
}
