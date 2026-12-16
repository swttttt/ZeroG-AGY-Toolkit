import { closeSync, mkdtempSync, openSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AgyError, AgyQuota, agyEnv, agyIdentity, classifyAgy, findAgy, parseAgyUsage, parseAgyVersion, runAgy, versionOk, type AgyRunner, type DesktopReader } from '../src/server/agy-quota';
import type { AccountVault } from '../src/server/account-vault';
import { createLogger } from '../src/server/logger';
import { AccountBook } from '../src/server/store/accounts';
import { accountHash } from '../src/server/store/quota-history';
import type { Account, QuotaGroup } from '../src/shared/api';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const ALICE: Account = { name: 'Alice', email: 'alice@example.com' };
const BOB: Account = { name: 'Bob', email: 'bob@example.com' };
const A = accountHash(ALICE.email)!;
const B = accountHash(BOB.email)!;

const usage = (fraction: number) =>
  JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Pro',
            description: 'Gemini 3 Pro',
            buckets: [
              { id: 'g5', name: '5h', window: '5h', remaining_fraction: fraction, reset_time: '2026-12-07T12:00:00Z' },
              { id: 'gw', name: 'weekly', window: 'weekly', remaining_fraction: 0.8 },
              { id: 'off', window: '5h', remaining_fraction: 0.1, disabled: true },
            ],
          },
          { name: 'Empty', buckets: [] },
        ],
      },
    },
  });

const logFor = (email: string, file = true) =>
  [
    'I1207 10:00:00.000 composite_token_storage.go:42] ' + (file ? 'Using file-based token storage' : 'Using keyring token storage'),
    `I1207 10:00:01.000 server_oauth.go:211] applyAuthResult: email=${email} tier=pro`,
  ].join('\n');

describe('agy output', () => {
  it('turns `agy usage --json` into quota groups and skips disabled or empty buckets', () => {
    const groups = parseAgyUsage(usage(0.42));
    expect(groups).toEqual([
      {
        name: 'Gemini Pro',
        description: 'Gemini 3 Pro',
        buckets: [
          { id: 'g5', label: '5h', window: '5h', remainingFraction: 0.42, resetTime: '2026-12-07T12:00:00Z' },
          { id: 'gw', label: 'weekly', window: 'weekly', remainingFraction: 0.8 },
        ],
      },
    ]);
    for (const bad of ['not json', JSON.stringify({ status: 'ERROR' }), JSON.stringify({ status: 'SUCCESS', command: { name: 'credits', data: {} } }), JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [] } } })]) {
      expect(() => parseAgyUsage(bad)).toThrow(AgyError);
    }
  });

  it('names the failure from agy’s error text', () => {
    expect(classifyAgy(JSON.stringify({ status: 'ERROR', error: 'oauth2: "invalid_grant" "Token has been expired or revoked."' }), '')).toBe('invalid-grant');
    expect(classifyAgy('', 'Error: your current account is not eligible for antigravity, because it is not currently available in your location')).toBe('region');
    expect(classifyAgy('', 'You are not logged into Antigravity')).toBe('auth-required');
    expect(classifyAgy('', 'SUBSCRIPTION_REQUIRED')).toBe('subscription-required');
    expect(classifyAgy('', 'please verify your account')).toBe('verification-required');
    expect(classifyAgy('', 'boom')).toBe('failed');
  });

  it('reads who agy signed in as, and whether it used the profile file', () => {
    expect(agyIdentity(logFor('alice@example.com'))).toEqual({ email: 'alice@example.com', fileStorage: true });
    expect(agyIdentity(logFor('alice@example.com', false))).toEqual({ email: 'alice@example.com', fileStorage: false });
    expect(agyIdentity('nothing here')).toBeNull();
  });

  it('checks the version and finds the program', () => {
    expect(parseAgyVersion('agy version 1.5.30 (abc)')).toEqual([1, 5, 30]);
    expect(versionOk([1, 5, 22])).toBe(true);
    expect(versionOk([1, 6, 0])).toBe(true);
    expect(versionOk([1, 5, 21])).toBe(false);
    expect(versionOk([0, 9, 99])).toBe(false);
    const win = findAgy({ LOCALAPPDATA: 'C:\\L', PATH: '' }, 'win32', 'C:\\Users\\x', (p) => p === join('C:\\L', 'agy', 'bin', 'agy.exe'));
    expect(win).toBe(join('C:\\L', 'agy', 'bin', 'agy.exe'));
    expect(findAgy({ PATH: '/usr/bin:/opt/agy' }, 'linux', '/home/x', (p) => p === join('/opt/agy', 'agy'))).toBe(join('/opt/agy', 'agy'));
    expect(findAgy({ PATH: '' }, 'darwin', '/Users/x', () => false)).toBeNull();
  });

  it('gives agy a private home, no keys of the user’s own and the account’s proxy', () => {
    const env = agyEnv({ PATH: '/bin', GEMINI_API_KEY: 'k', GOOGLE_APPLICATION_CREDENTIALS: '/c.json', ANTIGRAVITY_SIDECAR_UI_TOKEN: 't', ZEROG_PORT: '1', HTTPS_PROXY: 'http://old' }, '/tmp/h', 'socks5://127.0.0.1:1080');
    expect(env.PATH).toBe('/bin');
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.GOOGLE_APPLICATION_CREDENTIALS).toBeUndefined();
    expect(env.ANTIGRAVITY_SIDECAR_UI_TOKEN).toBeUndefined();
    expect(env.ZEROG_PORT).toBeUndefined();
    expect(env).toMatchObject({ HOME: '/tmp/h', USERPROFILE: '/tmp/h', GEMINI_HOME: join('/tmp/h', '.gemini'), AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', AGY_CLI_NONINTERACTIVE_HEADLESS: '1', AGY_CLI_DISABLE_AUTO_UPDATE: 'true', HTTPS_PROXY: 'socks5://127.0.0.1:1080', ALL_PROXY: 'socks5://127.0.0.1:1080' });
  });
});

describe('reading a saved account through the desktop service or agy', () => {
  async function setup(opts: { desktop?: DesktopReader; extra?: string; email?: string; file?: boolean; exit?: number; stdout?: string; stderr?: string; saved?: boolean; version?: string; installed?: boolean; hangHoldingLogMs?: number } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-agy-'));
    const accounts = new AccountBook(dir);
    await accounts.load();
    const q: QuotaGroup[] = [{ name: 'Gemini Pro', buckets: [{ id: 'g5', label: '5h', window: '5h', remainingFraction: 0.9 }] }];
    accounts.observe({ connected: true, account: ALICE, auth: null, quota: q });
    accounts.observe({ connected: true, account: BOB, auth: null, quota: q });
    accounts.update(A, { proxy: 'http://127.0.0.1:7890' });
    const exported: string[] = [];
    const imported: string[] = [];
    const vault = {
      supported: true,
      kind: 'file',
      exportTo: async (id: string, file: string, savedOnly?: boolean) => {
        expect(savedOnly).toBe(true);
        exported.push(id);
        if (opts.saved === false) return false;
        mkdirSync(join(file, '..'), { recursive: true });
        writeFileSync(file, '{"token":{"refresh_token":"r"}}');
        return true;
      },
      importRenewed: async (id: string) => {
        imported.push(id);
        return true;
      },
      list: async () => ({ saved: opts.extra ? [A, B, opts.extra] : [A, B], backup: false }),
    } as unknown as AccountVault;
    const calls: { args: string[]; env: NodeJS.ProcessEnv; home: string }[] = [];
    const run: AgyRunner = async (_bin, args, o) => {
      calls.push({ args, env: o.env, home: o.cwd });
      if (args[0] === '--version') return { code: 0, stdout: opts.version ?? 'agy 1.5.30', stderr: '', timedOut: false };
      // agy writes its log into the profile it was given.
      const profile = join(o.env.GEMINI_HOME!, 'antigravity-cli');
      mkdirSync(profile, { recursive: true });
      writeFileSync(join(profile, 'cli.log'), logFor(opts.email ?? ALICE.email!, opts.file ?? true));
      if (opts.hangHoldingLogMs !== undefined) {
        // An agy that did not finish in time and is still ending: its log stays open a moment longer.
        const fd = openSync(join(profile, 'cli.log'), 'r');
        setTimeout(() => closeSync(fd), opts.hangHoldingLogMs);
        return { code: null, stdout: '', stderr: '', timedOut: true };
      }
      return { code: opts.exit ?? 0, stdout: opts.stdout ?? usage(0.42), stderr: opts.stderr ?? '', timedOut: false };
    };
    const bin = join(dir, 'agy');
    if (opts.installed !== false) writeFileSync(bin, 'fake');
    const agy = new AgyQuota({ vault, accounts, log: quiet, run, desktop: async () => opts.desktop ?? null, find: () => (existsSync(bin) ? bin : null), tmpRoot: dir });
    return { agy, accounts, exported, imported, calls, bin };
  }

  it.each([true, false])('uses the desktop service without even probing the CLI (installed: %s)', async (installed) => {
    const homes: string[] = [];
    const { agy, accounts, calls, exported, imported, bin } = await setup({
      installed,
      desktop: async ({ home, id, env }) => {
        homes.push(home);
        expect(id).toBe(A);
        expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:7890');
        expect(env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE).toBe('1');
        expect(existsSync(join(home, '.gemini', 'jetski-standalone-oauth-token'))).toBe(true);
        expect(existsSync(join(home, '.gemini', 'antigravity-cli'))).toBe(false);
        return parseAgyUsage(usage(0.26));
      },
    });
    await agy.status(false);
    expect((await agy.refresh(A)).ok).toBe(true);
    expect(await agy.refreshAll(B)).toEqual({ read: 1 });
    expect(calls).toEqual([]);
    expect(exported).toEqual([A, A]);
    expect(imported).toEqual([A, A]);
    expect(new Set(homes).size).toBe(2);
    expect(homes.some((home) => existsSync(home))).toBe(false);
    expect(accounts.list().find((a) => a.id === A)?.quota?.source).toBe('desktop');
    await accounts.flush();
    const reloaded = new AccountBook(join(bin, '..'));
    await reloaded.load();
    expect(reloaded.list().find((a) => a.id === A)?.quota).toMatchObject({ source: 'desktop', groups: [{ remaining: 0.26 }] });
  });

  it('uses a new isolated profile for the CLI fallback when the desktop service fails', async () => {
    let primary = '';
    const { agy, accounts, calls, exported, imported } = await setup({ desktop: async ({ home }) => {
      primary = home;
      throw new AgyError('bad-response');
    } });
    expect((await agy.refresh(A)).ok).toBe(true);
    expect(calls.map((c) => c.args[0])).toEqual(['--version', 'usage']);
    expect(calls[1]!.home).not.toBe(primary);
    expect(existsSync(primary)).toBe(false);
    expect(exported).toEqual([A, A]);
    expect(imported).toEqual([A]);
    expect(accounts.list().find((a) => a.id === A)?.quota?.source).toBe('agy');
  });

  it.each(['identity-mismatch', 'invalid-grant', 'auth-required', 'verification-required', 'subscription-required', 'region'] as const)('stops on %s without retrying the account or replacing the last reading', async (code) => {
    const { agy, accounts, calls, imported } = await setup({ desktop: async () => { throw new AgyError(code); } });
    const before = accounts.list().find((a) => a.id === A)?.quota;
    expect(await agy.refresh(A)).toEqual({ ok: false, code });
    expect(accounts.list().find((a) => a.id === A)?.quota).toEqual(before);
    expect(calls).toEqual([]);
    expect(imported).toEqual([]);
  });

  it('continues the batch without agy and keeps the real failure code', async () => {
    const extra = accountHash('other@example.com')!;
    const { agy, calls, imported, exported } = await setup({ installed: false, extra, desktop: async ({ id }) => {
      if (id === A) throw new AgyError('timeout');
      return parseAgyUsage(usage(0.5));
    } });
    expect(await agy.refreshAll(B)).toEqual({ read: 1, code: 'timeout' });
    expect(calls).toEqual([]);
    expect(exported).toEqual([A, extra]);
    expect(imported).toEqual([extra]);
  });

  it('reports missing agy when there is no desktop service and reads the account once agy is installed', async () => {
    const { agy, calls, bin, exported } = await setup({ installed: false });
    expect(await agy.refreshAll(B)).toEqual({ read: 0, code: 'cli-missing' });
    expect(await agy.refresh(A)).toEqual({ ok: false, code: 'cli-missing' });
    expect(calls).toEqual([]);
    expect(exported).toEqual([]);
    writeFileSync(bin, 'installed');
    expect(await agy.refreshAll(B)).toEqual({ read: 1 });
    expect(exported).toEqual([A]);
  });

  it('retries a failed version probe and notices an upgrade at the same path without restarting', async () => {
    const opts = { version: '' };
    const { agy, calls, bin, accounts, exported } = await setup(opts);
    expect(await agy.refresh(A)).toEqual({ ok: false, code: 'cli-version' });
    opts.version = 'agy 1.5.21';
    expect(await agy.status()).toMatchObject({ version: '1.5.21', supported: false });
    expect(await agy.refreshAll(B)).toEqual({ read: 0, code: 'cli-outdated' });
    expect(calls).toHaveLength(2);
    expect(exported).toEqual([]);
    expect(accounts.list().find((a) => a.id === A)!.refreshError).toBeUndefined();
    opts.version = 'agy 1.5.32';
    writeFileSync(bin, 'updated');
    expect((await agy.refresh(A)).ok).toBe(true);
    expect(await agy.status()).toMatchObject({ version: '1.5.32', supported: true });
    expect(calls.filter((c) => c.args[0] === '--version')).toHaveLength(3);
  });

  it('records the reading, keeps renewed tokens, uses the proxy and removes the private home', async () => {
    const { agy, accounts, imported, calls } = await setup();
    const r = await agy.refresh(A);
    expect(r.ok).toBe(true);
    const rec = accounts.list().find((a) => a.id === A)!;
    expect(rec.quota).toMatchObject({ source: 'agy', groups: [{ name: 'Gemini Pro', remaining: 0.42 }] });
    expect(rec.refreshError).toBeUndefined();
    expect(imported).toEqual([A]);
    const usageCall = calls.find((c) => c.args[0] === 'usage')!;
    expect(usageCall.args).toEqual(['usage', '--json']);
    expect(usageCall.env.HTTPS_PROXY).toBe('http://127.0.0.1:7890');
    expect(existsSync(usageCall.home)).toBe(false);
  });

  it('drops a reading of another account', async () => {
    const { agy, accounts, imported } = await setup({ email: BOB.email });
    expect(await agy.refresh(A)).toEqual({ ok: false, code: 'identity-mismatch' });
    expect(accounts.list().find((a) => a.id === A)!.refreshError?.code).toBe('identity-mismatch');
    expect(imported).toEqual([]);
  });

  it('drops a reading made from the system keyring instead of the profile', async () => {
    const { agy } = await setup({ file: false });
    expect(await agy.refresh(A)).toEqual({ ok: false, code: 'identity-mismatch' });
  });

  it('records why it failed', async () => {
    const { agy, accounts } = await setup({ exit: 1, stdout: JSON.stringify({ status: 'ERROR', error: 'invalid_grant' }) });
    expect(await agy.refresh(A)).toEqual({ ok: false, code: 'invalid-grant' });
    expect(accounts.list().find((a) => a.id === A)!.refreshError?.code).toBe('invalid-grant');
  });

  it('refuses an old agy and accounts without a saved sign-in', async () => {
    const old = await setup({ version: 'agy 1.5.10' });
    expect(await old.agy.refresh(A)).toEqual({ ok: false, code: 'cli-outdated' });
    // Missing or outdated tools are not the account's fault: nothing is recorded on it.
    expect(old.accounts.list().find((a) => a.id === A)!.refreshError).toBeUndefined();
    const unsaved = await setup({ saved: false });
    expect(await unsaved.agy.refresh(A)).toEqual({ ok: false, code: 'not-saved' });
  });

  it('gives up on an agy that does not finish: the refresh is free again, and the sign-in and home are gone', async () => {
    const { agy, accounts, calls } = await setup({ hangHoldingLogMs: 300 });
    expect(await agy.refresh(A)).toEqual({ ok: false, code: 'timeout' });
    expect(accounts.list().find((a) => a.id === A)!.refreshError?.code).toBe('timeout');
    expect((await agy.status()).running).toBeNull();
    const home = calls.find((c) => c.args[0] === 'usage')!.home;
    expect(existsSync(join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'))).toBe(false);
    expect(existsSync(home)).toBe(false);
  });

  it('reads every saved account but the signed-in one', async () => {
    const { agy, exported } = await setup();
    // Bob is signed in (observed last): only Alice is read.
    expect(await agy.refreshAll(B)).toEqual({ read: 1 });
    expect(exported).toEqual([A]);
    expect(agy.lastRunAt).not.toBeNull();
  });
});

describe('running agy', () => {
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  it('settles once the time is up and ends agy, also one that ignores SIGTERM', async () => {
    const script = "process.on('SIGTERM', () => {}); process.stdout.write(process.pid + '\\n'); setInterval(() => {}, 1000);";
    const started = Date.now();
    const r = await runAgy(process.execPath, ['-e', script], { cwd: tmpdir(), env: process.env, timeoutMs: 1500 });
    // Settled at the limit, not when (or if) the program ends.
    expect(Date.now() - started).toBeLessThan(2500);
    expect(r).toMatchObject({ code: null, timedOut: true });
    const pid = Number(r.stdout.trim());
    expect(pid).toBeGreaterThan(0);
    const deadline = Date.now() + 8000;
    while (alive(pid) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 50));
    expect(alive(pid)).toBe(false);
  }, 15_000);

  it('reports what a program that finishes said', async () => {
    const r = await runAgy(process.execPath, ['-e', "process.stdout.write('agy 1.5.30'); process.exit(3)"], { cwd: tmpdir(), env: process.env, timeoutMs: 10_000 });
    expect(r).toEqual({ code: 3, stdout: 'agy 1.5.30', stderr: '', timedOut: false });
  });
});

describe('account proxies', () => {
  it('accepts plain proxies and turns away credentials and other schemes', async () => {
    const { cleanProxy } = await import('../src/server/store/accounts');
    expect(cleanProxy('socks5://127.0.0.1:1080/')).toBe('socks5://127.0.0.1:1080');
    expect(cleanProxy('  ')).toBeUndefined();
    expect(cleanProxy('http://user:secret@127.0.0.1:8080')).toBeNull();
    expect(cleanProxy('http://user@127.0.0.1:8080')).toBeNull();
    expect(cleanProxy('ftp://127.0.0.1:21')).toBeNull();
    expect(cleanProxy('http://127.0.0.1:8080/$(x)')).toBeNull();
  });
});
