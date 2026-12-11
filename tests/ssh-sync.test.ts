import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Handler } from '../src/server/http';
import { registerSshRoutes, type SshRouteDeps } from '../src/server/ssh-routes';
import {
  REMOTE_SCRIPT,
  SshSync,
  SshSyncError,
  listHosts,
  parseTarget,
  redactSecrets,
  remoteInput,
  restoreSignIn,
  runProcess,
  sshArgs,
  sshEnv,
  stopRemoteServer,
  syncSignIn,
  type ProcessRunner,
  type RunResult,
  type SshSyncService,
} from '../src/server/ssh-sync';

// Test values only: shaped like Antigravity's sign-in file, not real tokens.
const PAYLOAD = JSON.stringify({
  token: { access_token: 'ya29.zerog-test-access', token_type: 'Bearer', refresh_token: '1//zerog-test-refresh', expiry: '2026-12-07T10:00:00Z' },
  auth_method: 'consumer',
});
const OLD = JSON.stringify({ token: { access_token: 'ya29.zerog-old-access', token_type: 'Bearer', refresh_token: '1//zerog-old-refresh', expiry: '2026-12-01T10:00:00Z' }, auth_method: 'consumer' });
const B64 = Buffer.from(PAYLOAD, 'utf8').toString('base64');

const tempHome = () => mkdtempSync(join(tmpdir(), 'zerog-ssh-'));
const read = (p: string) => readFileSync(p, 'utf8');

/** A runner that records what it was given and answers like ssh would. */
function recorder(answer: Partial<RunResult> = {}) {
  const calls: { file: string; args: string[]; input: string }[] = [];
  const run: ProcessRunner = async (file, args, opts) => {
    calls.push({ file, args, input: opts.input });
    return { code: 0, stdout: '', stderr: '', timedOut: false, ...answer };
  };
  return { calls, run };
}

const SYNC_OK = 'ZEROG-SSH {"v":1,"op":"sync","ok":true,"os":"Linux","written":["~/.gemini/jetski-standalone-oauth-token"],"backups":[],"cli":"skipped","server":"running"}';

describe('ssh config hosts', () => {
  it('reads Host aliases from the config and the files it includes, skipping patterns', async () => {
    const home = tempHome();
    const ssh = join(home, '.ssh');
    mkdirSync(join(ssh, 'config.d'), { recursive: true });
    writeFileSync(
      join(ssh, 'config'),
      [
        '# my machines',
        'Host alpha beta *.wild !neg gam?a',
        '  HostName alpha.example.net',
        '  User dev',
        '  Port 2222',
        'Include config.d/*',
        'Include ~/.ssh/extra.conf missing.conf',
        'Include config',
        'Host alpha',
        '  HostName other.example.net',
        'Match host x',
        '  User nobody',
        'Host="quoted" -oProxyCommand=calc a;b  # trailing comment ignored',
        '',
      ].join('\n'),
    );
    writeFileSync(join(ssh, 'config.d', 'b-two'), 'Host two\n  HostName 10.0.0.2\n');
    writeFileSync(join(ssh, 'config.d', 'a-one'), 'Host one\r\n  User ops\r\n');
    writeFileSync(join(ssh, 'config.d', '.hidden'), 'Host hidden\n');
    writeFileSync(join(ssh, 'extra.conf'), 'Host extra\n');

    const hosts = await listHosts(home);
    expect(hosts.map((h) => h.alias)).toEqual(['alpha', 'beta', 'one', 'two', 'extra', 'quoted']);
    expect(hosts[0]).toEqual({ alias: 'alpha', hostName: 'alpha.example.net', user: 'dev', port: 2222 });
    expect(hosts[1]).toEqual({ alias: 'beta', hostName: 'alpha.example.net', user: 'dev', port: 2222 });
    expect(hosts.find((h) => h.alias === 'one')).toEqual({ alias: 'one', user: 'ops' });
  });

  it('has no hosts without a config', async () => {
    expect(await listHosts(tempHome())).toEqual([]);
  });
});

describe('host validation', () => {
  it.each([
    ['alpha', 'alpha', undefined],
    ['dev@box.example.com', 'dev@box.example.com', undefined],
    ['dev@10.0.0.5:2222', 'dev@10.0.0.5', 2222],
    ['ops_1@[::1]:22', 'ops_1@::1', 22],
    ['my-box.lan', 'my-box.lan', undefined],
  ])('accepts %j', (input, destination, port) => {
    expect(parseTarget(input)).toEqual({ label: input, destination, ...(port !== undefined ? { port } : {}) });
  });

  it.each(['-oProxyCommand=calc', 'a;b', 'a b', 'host:0', 'host:65536', 'host:22:22', '$(id)', 'a|b', '`id`', 'user@-host', '-host', '.hidden', '', 'a\nb', 'x@y@z', 'a&b', "a'b", 'a"b', 'h%h'])('rejects %j', (input) => {
    expect(parseTarget(input)).toBeNull();
  });

  it('rejects what is not text', () => {
    expect(parseTarget(42)).toBeNull();
    expect(parseTarget(undefined)).toBeNull();
  });

  it('never starts ssh for an invalid host', async () => {
    const { calls, run } = recorder({ stdout: SYNC_OK });
    for (const host of ['-oProxyCommand=calc', 'a;b', 'a b']) {
      await expect(syncSignIn({ host, payload: PAYLOAD, alsoCli: false, run })).rejects.toMatchObject({ code: 'bad_host' });
    }
    expect(calls).toEqual([]);
  });

  it('ends ssh options with -- before the host', () => {
    expect(sshArgs(parseTarget('dev@box:2222')!)).toEqual([
      '-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ForwardAgent=no', '-o', 'ForwardX11=no', '-o', 'ClearAllForwardings=yes', '-o', 'PermitLocalCommand=no',
      '-p', '2222', '--', 'dev@box', 'sh', '-s',
    ]);
    expect(sshArgs(parseTarget('alpha')!).slice(-4)).toEqual(['--', 'alpha', 'sh', '-s']);
  });
});

describe('sending the sign-in', () => {
  it('keeps the sign-in off the command line and sends it base64 on stdin', async () => {
    const { calls, run } = recorder({ stdout: `Welcome to devbox\nlast login: yesterday\n${SYNC_OK}\n` });
    const r = await syncSignIn({ host: 'dev@box', payload: PAYLOAD, alsoCli: true, run, ssh: 'ssh-test' });
    expect(r).toEqual({ host: 'dev@box', written: ['~/.gemini/jetski-standalone-oauth-token'], backups: [], cli: 'skipped', server: 'running', os: 'Linux' });
    expect(calls).toHaveLength(1);
    const { file, args, input } = calls[0]!;
    expect(file).toBe('ssh-test');
    const argv = args.join(' ');
    for (const secret of ['ya29.', '1//', B64.slice(0, 40), 'zerog-test']) expect(argv).not.toContain(secret);
    // On stdin only as base64: no raw token, the payload variable before the one call at the end.
    expect(input).not.toContain('ya29.');
    expect(input).not.toContain('1//zerog');
    const lines = input.trimEnd().split('\n');
    expect(lines.slice(-2)).toEqual(['zerog_main </dev/null', 'exit $?']);
    const m = /\nZEROG_PAYLOAD='([A-Za-z0-9+/=\n]+)'\n/.exec(input);
    expect(m).not.toBeNull();
    expect(m![1]!.split('\n').every((l) => l.length <= 64)).toBe(true);
    expect(Buffer.from(m![1]!.replace(/\n/g, ''), 'base64').toString('utf8')).toBe(PAYLOAD);
    expect(input).toContain('\nZEROG_CLI=1\n');
  });

  it('only ever hands the payload to the shell builtin printf', () => {
    const uses = REMOTE_SCRIPT.split('\n').filter((l) => l.includes('ZEROG_PAYLOAD'));
    expect(uses).toHaveLength(1);
    expect(uses[0]).toMatch(/printf '%s\\n' "\$ZEROG_PAYLOAD" \| zerog_decode/);
    expect(remoteInput('restore')).toContain('\nZEROG_PAYLOAD=\n');
  });

  it('refuses a sign-in that is not the token JSON, without starting ssh', async () => {
    const { calls, run } = recorder({ stdout: SYNC_OK });
    for (const payload of ['', 'not json', '{}', '{"token":{}}']) {
      await expect(syncSignIn({ host: 'dev@box', payload, alsoCli: false, run })).rejects.toMatchObject({ code: 'bad_payload' });
    }
    expect(calls).toEqual([]);
  });

  it("keeps the sidecar's own variables out of ssh's environment", () => {
    expect(sshEnv({ PATH: '/usr/bin', SSH_AUTH_SOCK: '/tmp/agent', ANTIGRAVITY_SIDECAR_UI_TOKEN: 'x', ZEROG_DATA_DIR: 'y', ELECTRON_RUN_AS_NODE: '1' })).toEqual({ PATH: '/usr/bin', SSH_AUTH_SOCK: '/tmp/agent' });
  });

  it('reads the stop report', async () => {
    const { run } = recorder({ stdout: 'ZEROG-SSH {"v":1,"op":"stop","ok":true,"os":"Darwin","found":2,"stopped":2}\n' });
    expect(await stopRemoteServer({ host: 'mac', run })).toEqual({ host: 'mac', found: 2, stopped: 2, os: 'Darwin' });
  });
});

describe('error mapping', () => {
  const restoreFail = 'ZEROG-SSH {"v":1,"op":"restore","ok":false,"error":"no-backup","os":"Linux","restored":[],"server":"unknown"}';
  it.each<[string, Partial<RunResult>, string, string?]>([
    ['permission denied', { code: 255, stderr: 'dev@box: Permission denied (publickey,password).' }, 'auth'],
    ['host key unknown', { code: 255, stderr: 'No ED25519 host key is known for box and you have requested strict checking.\r\nHost key verification failed.\r\n' }, 'hostkey'],
    ['host key changed', { code: 255, stderr: '@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@' }, 'hostkey'],
    ['no such host', { code: 255, stderr: 'ssh: Could not resolve hostname box: Name or service not known' }, 'unreachable'],
    ['connect timeout', { code: 255, stderr: 'ssh: connect to host box port 22: Connection timed out' }, 'unreachable'],
    ['our timeout', { code: null, timedOut: true }, 'timeout'],
    ['no ssh', { code: null, error: 'ENOENT' }, 'no_ssh'],
    ['no sh on the host', { code: 127, stderr: 'bash: sh: command not found' }, 'remote', 'no-sh'],
    ['no result', { code: 0, stdout: 'hello\n' }, 'remote', 'no-result'],
    ['remote failure', { code: 3, stdout: 'ZEROG-SSH {"v":1,"op":"restore","ok":false,"error":"write-failed","os":"Linux","restored":[],"server":"unknown"}' }, 'remote', 'write-failed'],
    ['no backup', { code: 3, stdout: restoreFail }, 'no_backup', 'no-backup'],
    ['a report for another step', { code: 0, stdout: SYNC_OK }, 'remote', 'no-result'],
  ])('%s', async (_name, answer, code, reason) => {
    const { run } = recorder(answer);
    const error = await restoreSignIn({ host: 'dev@box', run }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SshSyncError);
    expect((error as SshSyncError).code).toBe(code);
    if (reason) expect((error as SshSyncError).reason).toBe(reason);
  });

  it('cleans token-shaped text out of error messages', async () => {
    const stderr = `debug1: ya29.a0SecretAccessValue_x 1//0gSecretRefreshValue eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJl ${B64.slice(0, 64)}\nPermission denied (publickey).`;
    const { run } = recorder({ code: 255, stderr });
    const error = (await syncSignIn({ host: 'dev@box', payload: PAYLOAD, alsoCli: false, run }).catch((e: unknown) => e)) as SshSyncError;
    expect(error.code).toBe('auth');
    for (const secret of ['a0SecretAccessValue', '0gSecretRefreshValue', 'eyJhbGciOiJSUzI1NiJ9', B64.slice(0, 64)]) expect(error.message).not.toContain(secret);
    expect(error.message).toContain('Permission denied');
  });
});

describe('running ssh', () => {
  it('settles once the time is up, even while something ssh started keeps its output open', async () => {
    // A ProxyCommand or ControlMaster stand-in: a child that inherits the output and outlives ssh.
    const script = `const { spawn } = require('node:child_process');
const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
process.stdout.write(process.pid + ' ' + c.pid + '\\n');
process.on('SIGTERM', () => {});
setInterval(() => {}, 1000);`;
    const started = Date.now();
    const r = await runProcess(process.execPath, ['-e', script], { input: '', timeoutMs: 1500 });
    expect(Date.now() - started).toBeLessThan(2500);
    expect(r).toMatchObject({ code: null, timedOut: true });
    const pids = r.stdout.trim().split(' ').map(Number);
    expect(pids).toHaveLength(2);
    const alive = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    // ssh itself always ends; its child too where the system can find it (taskkill /T on Windows).
    const deadline = Date.now() + 8000;
    while (alive(pids[0]!) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 50));
    expect(alive(pids[0]!)).toBe(false);
    if (process.platform === 'win32') {
      while (alive(pids[1]!) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 50));
      expect(alive(pids[1]!)).toBe(false);
    } else if (alive(pids[1]!)) process.kill(pids[1]!, 'SIGKILL');
  }, 15_000);
});

describe('redaction', () => {
  it('removes access tokens, refresh tokens, JWTs, token fields and long base64', () => {
    const text = redactSecrets(`a ya29.A0b-c_d.e b 1//0gAbCdEfGh c eyJhbGciOi.eyJzdWIiOi.sig d "refresh_token": "plainvalue" e ${'QUJD'.repeat(20)} f`);
    expect(text).toBe('a ya29.<redacted> b 1//<redacted> c <jwt> d "refresh_token": "<redacted>" e <redacted> f');
  });

  it('keeps ordinary text, paths and fingerprints', () => {
    const text = 'Host key for box: SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU at /home/dev/.ssh/known_hosts:3';
    expect(redactSecrets(text)).toBe(text);
  });
});

describe('the local sync log', () => {
  it('records host, account, time and result, never the sign-in', async () => {
    const home = tempHome();
    const { run } = recorder({ stdout: SYNC_OK });
    let tick = 0;
    const svc = new SshSync({ home, ssh: 'ssh-test', run, now: () => new Date(Date.UTC(2026, 11, 7, 10, 0, tick++)) });
    await svc.sync({ host: 'devbox', accountId: '0123456789ab', payload: PAYLOAD, alsoCli: false });
    const failing = new SshSync({ home, ssh: 'ssh-test', run: recorder({ code: 255, stderr: 'Permission denied (publickey).' }).run, now: () => new Date(Date.UTC(2026, 11, 7, 10, 1, 0)) });
    await expect(failing.sync({ host: 'devbox', accountId: '0123456789ab', payload: PAYLOAD, alsoCli: false })).rejects.toMatchObject({ code: 'auth' });

    const text = read(join(home, '.zerog', 'ssh-sync.json'));
    for (const secret of ['ya29.', '1//', 'zerog-test', B64.slice(0, 20)]) expect(text).not.toContain(secret);
    const entries = await svc.history();
    expect(entries).toEqual([
      { at: '2026-12-07T10:01:00.000Z', op: 'sync', host: 'devbox', account: '0123456789ab', ok: false, code: 'auth' },
      { at: '2026-12-07T10:00:00.000Z', op: 'sync', host: 'devbox', account: '0123456789ab', ok: true, files: 1, server: 'running' },
    ]);
  });

  it('runs one action per host at a time', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const run: ProcessRunner = async () => {
      await gate;
      return { code: 0, stdout: SYNC_OK, stderr: '', timedOut: false };
    };
    const svc = new SshSync({ home: tempHome(), ssh: 'ssh-test', run });
    const first = svc.sync({ host: 'devbox', accountId: '0123456789ab', payload: PAYLOAD, alsoCli: false });
    await expect(svc.sync({ host: 'devbox', accountId: '0123456789ab', payload: PAYLOAD, alsoCli: false })).rejects.toMatchObject({ code: 'busy' });
    release();
    await expect(first).resolves.toMatchObject({ host: 'devbox' });
  });
});

/** A POSIX sh to stand in for the remote: /bin/sh, or Git Bash's on Windows. */
function findSh(): string | null {
  if (process.platform !== 'win32') return existsSync('/bin/sh') ? '/bin/sh' : null;
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const candidates = [
    process.env.ZEROG_TEST_SH,
    join(programFiles, 'Git', 'usr', 'bin', 'sh.exe'),
    join(programFiles, 'Git', 'bin', 'sh.exe'),
    ...(process.env.PATH ?? process.env.Path ?? '').split(';').filter(Boolean).map((dir) => join(dir, 'sh.exe')),
  ];
  return candidates.find((p): p is string => !!p && existsSync(p)) ?? null;
}
const SH = findSh();

/** HOME as the shell sees it (Git Bash wants /c/… paths). */
const shPath = (p: string) => (process.platform === 'win32' ? p.replace(/^([A-Za-z]):/, (_m, d: string) => `/${d.toLowerCase()}`).replace(/\\/g, '/') : p);

/** The environment of the stand-in remote: a temp HOME, and the sh's own tools first on PATH (Git Bash keeps them next to sh). */
function shEnv(home: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(path|home)$/i.test(k)) env[k] = v;
  const path = process.env.PATH ?? process.env.Path ?? '';
  env.PATH = process.platform === 'win32' ? `${dirname(SH!)};${path}` : path;
  env.HOME = shPath(home);
  env.LC_ALL = 'C';
  return env;
}

/** A fake ssh: checks what ssh would get, then runs the remote side with a local `sh -s` and a temp HOME. */
function viaSh(home: string): ProcessRunner {
  return (_file, args, opts) => {
    expect(args.slice(-2)).toEqual(['sh', '-s']);
    expect(args.join(' ')).not.toContain('ya29.');
    return runProcess(SH!, ['-s'], { ...opts, timeoutMs: 25_000, env: shEnv(home) });
  };
}

describe.skipIf(!SH)('the remote script, run by a local sh', () => {
  it('writes the sign-in atomically with a backup, and restores it', async () => {
    const home = tempHome();
    const gemini = join(home, '.gemini');
    const main = join(gemini, 'jetski-standalone-oauth-token');
    const cli = join(gemini, 'antigravity-cli', 'antigravity-oauth-token');
    mkdirSync(join(gemini, 'antigravity-cli'), { recursive: true });
    writeFileSync(main, OLD);
    const run = viaSh(home);

    const first = await syncSignIn({ host: 'devbox', payload: PAYLOAD, alsoCli: true, run });
    expect(first.written).toEqual(['~/.gemini/jetski-standalone-oauth-token', '~/.gemini/antigravity-cli/antigravity-oauth-token']);
    expect(first.backups).toEqual(['~/.gemini/jetski-standalone-oauth-token.zerog-bak']);
    expect(first.cli).toBe('written');
    expect(['running', 'not-running', 'unknown']).toContain(first.server);
    expect(first.os).not.toBe('');
    expect(read(main)).toBe(PAYLOAD);
    expect(read(cli)).toBe(PAYLOAD);
    expect(read(`${main}.zerog-bak`)).toBe(OLD);
    expect(readdirSync(gemini).filter((n) => n.startsWith('.zerog-'))).toEqual([]);
    if (process.platform !== 'win32') {
      for (const f of [main, cli, `${main}.zerog-bak`]) expect(statSync(f).mode & 0o777).toBe(0o600);
    }

    // The same sign-in again: nothing to back up, the backup of the old one stays.
    const again = await syncSignIn({ host: 'devbox', payload: PAYLOAD, alsoCli: true, run });
    expect(again.backups).toEqual([]);
    expect(read(`${main}.zerog-bak`)).toBe(OLD);

    const restored = await restoreSignIn({ host: 'devbox', run });
    expect(restored.restored).toEqual(['~/.gemini/jetski-standalone-oauth-token']);
    expect(read(main)).toBe(OLD);
    expect(read(cli)).toBe(PAYLOAD);
  });

  it('creates ~/.gemini when missing and leaves a CLI that is not set up alone', async () => {
    const home = tempHome();
    const r = await syncSignIn({ host: 'devbox', payload: PAYLOAD, alsoCli: true, run: viaSh(home) });
    expect(r).toMatchObject({ written: ['~/.gemini/jetski-standalone-oauth-token'], backups: [], cli: 'absent' });
    expect(read(join(home, '.gemini', 'jetski-standalone-oauth-token'))).toBe(PAYLOAD);
    expect(existsSync(join(home, '.gemini', 'antigravity-cli'))).toBe(false);
    if (process.platform !== 'win32') expect(statSync(join(home, '.gemini')).mode & 0o777).toBe(0o700);
  });

  it('reports a missing backup and a missing home folder', async () => {
    const home = tempHome();
    await expect(restoreSignIn({ host: 'devbox', run: viaSh(home) })).rejects.toMatchObject({ code: 'no_backup' });
    await expect(syncSignIn({ host: 'devbox', payload: PAYLOAD, alsoCli: false, run: viaSh(join(home, 'nope')) })).rejects.toMatchObject({ code: 'remote', reason: 'no-home' });
    expect(existsSync(join(home, 'nope'))).toBe(false);
  });
});

describe('routes', () => {
  const RESULT = { host: 'devbox', written: ['~/.gemini/jetski-standalone-oauth-token'], backups: [], cli: 'skipped' as const, server: 'unknown' as const, os: 'Linux' };

  function setup(over: Partial<SshSyncService> = {}, deps: Partial<SshRouteDeps> = {}) {
    const calls: unknown[] = [];
    const payloads: string[] = [];
    const sync: SshSyncService = {
      available: () => true,
      hosts: async () => [{ alias: 'devbox' }],
      history: async () => [],
      sync: async (input) => {
        calls.push({ ...input, payload: input.payload === PAYLOAD ? '<payload>' : input.payload });
        return { ...RESULT, host: input.host };
      },
      restore: async ({ host }) => ({ host, restored: ['~/.gemini/jetski-standalone-oauth-token'], server: 'unknown', os: 'Linux' }),
      stopServer: async ({ host }) => ({ host, found: 1, stopped: 1, os: 'Linux' }),
      ...over,
    };
    const routes = new Map<string, Handler>();
    registerSshRoutes(routes, {
      sync,
      payloadFor: async (id) => {
        payloads.push(id);
        return id === '0123456789ab' || id === 'aaaaaaaaaaaa' ? PAYLOAD : null;
      },
      currentAccountId: () => '0123456789ab',
      ...deps,
    });
    const call = (key: string, body: unknown = {}) => routes.get(key)!({ url: new URL(`http://127.0.0.1${key.split(' ')[1]}`), method: key.split(' ')[0]!, body: async () => body });
    return { call, calls, payloads };
  }

  it('lists hosts and the log', async () => {
    const { call } = setup();
    expect(await call('GET /api/ssh/hosts')).toEqual({ kind: 'json', status: 200, data: { ssh: true, hosts: [{ alias: 'devbox' }] } });
    expect(await call('GET /api/ssh/log')).toEqual({ kind: 'json', status: 200, data: { entries: [] } });
  });

  it('syncs the signed-in account by default, and never returns the sign-in', async () => {
    const { call, calls, payloads } = setup();
    const reply = await call('POST /api/ssh/sync', { host: 'devbox', confirm: true });
    expect(reply).toEqual({ kind: 'json', status: 200, data: { ok: true, account: '0123456789ab', ...RESULT } });
    expect(JSON.stringify(reply)).not.toContain('ya29.');
    expect(payloads).toEqual(['0123456789ab']);
    expect(calls).toEqual([{ host: 'devbox', accountId: '0123456789ab', payload: '<payload>', alsoCli: false }]);
    await call('POST /api/ssh/sync', { host: 'dev@box:2222', account: 'aaaaaaaaaaaa', alsoCli: true, confirm: true });
    expect(calls[1]).toEqual({ host: 'dev@box:2222', accountId: 'aaaaaaaaaaaa', payload: '<payload>', alsoCli: true });
  });

  it('checks the request before touching anything', async () => {
    const { call, calls, payloads } = setup();
    await expect(call('POST /api/ssh/sync', { host: 'devbox' })).rejects.toMatchObject({ status: 400, code: 'confirm_required' });
    await expect(call('POST /api/ssh/sync', { host: '-oProxyCommand=calc', confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_host' });
    await expect(call('POST /api/ssh/sync', { host: 'a;b', confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_host' });
    await expect(call('POST /api/ssh/sync', { host: 'devbox', account: '../x', confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/ssh/sync', { host: 'devbox', alsoCli: 'yes', confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/ssh/sync', { host: 'devbox', account: 'bbbbbbbbbbbb', confirm: true })).rejects.toMatchObject({ status: 404, code: 'no_signin' });
    await expect(call('POST /api/ssh/restore', { host: 'devbox' })).rejects.toMatchObject({ status: 400, code: 'confirm_required' });
    await expect(call('POST /api/ssh/stop-server', { host: 'devbox', confirm: 'yes' })).rejects.toMatchObject({ status: 400, code: 'confirm_required' });
    expect(calls).toEqual([]);
    expect(payloads).toEqual(['bbbbbbbbbbbb']);
  });

  it('needs an account when none is signed in', async () => {
    const { call } = setup({}, { currentAccountId: () => null });
    await expect(call('POST /api/ssh/sync', { host: 'devbox', confirm: true })).rejects.toMatchObject({ status: 409, code: 'no_account' });
  });

  it('turns ssh failures into HTTP errors with the same code', async () => {
    const { call } = setup({
      sync: async () => {
        throw new SshSyncError('auth', 'ssh could not sign in to devbox: ya29.leaked-value');
      },
      restore: async () => {
        throw new SshSyncError('no_backup', 'there is no ZeroG backup of the sign-in on devbox', 'no-backup');
      },
      stopServer: async () => {
        throw new SshSyncError('timeout', 'devbox did not finish within 60 s');
      },
    });
    const error = await call('POST /api/ssh/sync', { host: 'devbox', confirm: true }).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, code: 'auth' });
    expect((error as Error).message).not.toContain('leaked-value');
    await expect(call('POST /api/ssh/restore', { host: 'devbox', confirm: true })).rejects.toMatchObject({ status: 404, code: 'no_backup' });
    await expect(call('POST /api/ssh/stop-server', { host: 'devbox', confirm: true })).rejects.toMatchObject({ status: 504, code: 'timeout' });
  });

  it('restores and stops the server when confirmed', async () => {
    const { call } = setup();
    expect((await call('POST /api/ssh/restore', { host: 'devbox', confirm: true })).data).toEqual({ ok: true, host: 'devbox', restored: ['~/.gemini/jetski-standalone-oauth-token'], server: 'unknown', os: 'Linux' });
    expect((await call('POST /api/ssh/stop-server', { host: 'devbox', confirm: true })).data).toEqual({ ok: true, host: 'devbox', found: 1, stopped: 1, os: 'Linux' });
  });
});
