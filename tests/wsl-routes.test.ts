import { describe, expect, it, vi } from 'vitest';
import type { Handler, HttpError, Reply } from '../src/server/http';
import { registerWslRoutes, type WslRouteDeps } from '../src/server/wsl-routes';

const ACCOUNT = 'abcdef012345';
const LIST = Buffer.from('﻿  NAME            STATE           VERSION\r\n* Ubuntu-24.04    Running         2\r\n', 'utf16le');

function setup(o: Partial<WslRouteDeps> = {}) {
  const scripts: Array<{ args: string[]; input: string }> = [];
  // What wsl.exe would answer to each of ZeroG's scripts inside the distro.
  const runSh = vi.fn(async (_file: string, args: string[], opts: { input: string }) => {
    scripts.push({ args, input: opts.input });
    if (opts.input.includes('ZEROG_OP=sync')) return { code: 0, stdout: 'ZEROG-SSH {"ok":true,"written":["~/.gemini/token"],"server":"running"}\n', stderr: '', timedOut: false };
    if (opts.input.includes('ZEROG_OP=restore')) return { code: 0, stdout: 'ZEROG-SSH {"ok":true,"restored":["~/.gemini/token"],"server":"stopped"}\n', stderr: '', timedOut: false };
    return { code: 0, stdout: 'ZEROG-SSH {"ok":true,"stopped":1}\n', stderr: '', timedOut: false };
  });
  const payloadFor = vi.fn(async (id: string) => (id === ACCOUNT ? '{"access_token":"tok-secret"}' : null));
  const routes = new Map<string, Handler>();
  registerWslRoutes(routes, { payloadFor, currentAccountId: () => ACCOUNT, wslDeps: { platform: 'win32', runList: async () => ({ code: 0, stdout: LIST }), runSh }, ...o });
  const call = async (key: string, body?: unknown) => (await routes.get(key)!({ url: new URL(`http://127.0.0.1${key.split(' ')[1]}`), method: key.split(' ')[0]!, body: async () => body })) as Extract<Reply, { kind: 'json' }>;
  return { call, runSh, scripts, payloadFor };
}

describe('WSL routes', () => {
  it('list the distros', async () => {
    const { call } = setup();
    expect((await call('GET /api/wsl/status')).data).toMatchObject({ supported: true, mode: 'windows-host', distros: [{ name: 'Ubuntu-24.04', state: 'Running', version: 2, default: true }] });
  });

  it('copy the signed-in account’s sign-in into a distro through stdin, only when confirmed', async () => {
    const { call, scripts, payloadFor } = setup();
    await expect(call('POST /api/wsl/sync-auth', { distro: 'Ubuntu-24.04' })).rejects.toMatchObject({ status: 400, code: 'confirm_required' } satisfies Partial<HttpError>);
    const r = await call('POST /api/wsl/sync-auth', { distro: 'Ubuntu-24.04', confirm: true });
    expect(r.data).toEqual({ ok: true, distro: 'Ubuntu-24.04', written: ['~/.gemini/token'], server: 'running' });
    expect(payloadFor).toHaveBeenCalledWith(ACCOUNT);
    expect(scripts[0]!.args).toEqual(['-d', 'Ubuntu-24.04', '--', 'sh', '-s']);
    expect(scripts[0]!.args.join(' ')).not.toContain('tok-secret');
    expect(scripts[0]!.input).toContain('ZEROG_CLI=0');
    // Another saved account, and the agy CLI's copy as well.
    await expect(call('POST /api/wsl/sync-auth', { distro: 'Ubuntu-24.04', account: '0123456789ab', alsoCli: true, confirm: true })).rejects.toMatchObject({ status: 404, code: 'no_signin' });
    expect(payloadFor).toHaveBeenLastCalledWith('0123456789ab');
    // Not an account id: the signed-in one, as before.
    await call('POST /api/wsl/sync-auth', { distro: 'Ubuntu-24.04', account: 'me', alsoCli: true, confirm: true });
    expect(payloadFor).toHaveBeenLastCalledWith(ACCOUNT);
    expect(scripts.at(-1)!.input).toContain('ZEROG_CLI=1');
  });

  it('refuse without an account to copy', async () => {
    const { call, runSh } = setup({ currentAccountId: () => null });
    await expect(call('POST /api/wsl/sync-auth', { distro: 'Ubuntu-24.04', confirm: true })).rejects.toMatchObject({ status: 409, code: 'no_account' });
    expect(runSh).not.toHaveBeenCalled();
  });

  it('put the previous sign-in back and stop the distro’s server, each when confirmed', async () => {
    const { call } = setup();
    await expect(call('POST /api/wsl/restore-auth', { distro: 'Ubuntu-24.04' })).rejects.toMatchObject({ code: 'confirm_required' });
    await expect(call('POST /api/wsl/restart-server', { distro: 'Ubuntu-24.04', confirm: 'yes' })).rejects.toMatchObject({ code: 'confirm_required' });
    expect((await call('POST /api/wsl/restore-auth', { distro: 'Ubuntu-24.04', confirm: true })).data).toEqual({ ok: true, distro: 'Ubuntu-24.04', restored: ['~/.gemini/token'], server: 'stopped' });
    expect((await call('POST /api/wsl/restart-server', { distro: 'Ubuntu-24.04', confirm: true })).data).toEqual({ ok: true, distro: 'Ubuntu-24.04', stopped: 1 });
  });

  it('answer 400 bad_param for a distro name or body that does not fit, before running anything', async () => {
    const { call, runSh } = setup();
    for (const route of ['POST /api/wsl/sync-auth', 'POST /api/wsl/restore-auth', 'POST /api/wsl/restart-server']) {
      for (const body of [{ distro: 'bad distro;rm', confirm: true }, { distro: 42, confirm: true }, { confirm: true }, undefined, 'Ubuntu']) {
        await expect(call(route, body)).rejects.toMatchObject({ status: 400, code: 'bad_param' });
      }
    }
    await expect(call('POST /api/wsl/sync-auth', { distro: 'Ubuntu-24.04', alsoCli: 'yes', confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    expect(runSh).not.toHaveBeenCalled();
  });
});
