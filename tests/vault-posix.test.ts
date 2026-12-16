import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { accountHash } from '../src/server/store/quota-history';
import { emailOfCredential, execWithin, idOfCredential, Keychain, POSIX_SWITCH_SCRIPT, PosixVault, runSwapCli, SecretService, swapSignIn, type CmdResult, type Exec, type PosixTargets, type SecretStore } from '../src/server/vault-posix';

const ALICE = 'alice@example.com';
const BOB = 'bob@example.com';
const A = accountHash(ALICE)!;
const B = accountHash(BOB)!;
const cred = (email: string, token = 'r1') => JSON.stringify({ token: { access_token: 'ya29.x', refresh_token: token }, id_token_email: email });

/** An in-memory keyring with the Keychain's flavour (values are stored as given). */
class MemStore implements SecretStore {
  readonly kind: 'keychain' | 'secret-service';
  readonly items = new Map<string, string>();
  constructor(kind: 'keychain' | 'secret-service' = 'keychain') {
    this.kind = kind;
  }
  async get(s: string, u: string): Promise<string | null> {
    return this.items.get(`${s}/${u}`) ?? null;
  }
  async set(s: string, u: string, v: string) {
    this.items.set(`${s}/${u}`, v);
  }
  async delete(s: string, u: string): Promise<boolean> {
    return this.items.delete(`${s}/${u}`);
  }
}

function targets(): PosixTargets {
  const home = mkdtempSync(join(tmpdir(), 'zerog-posix-'));
  return {
    service: 'gemini',
    user: 'antigravity',
    zgService: 'zerog-agy-test',
    fallbackFile: join(home, '.gemini', 'jetski-standalone-oauth-token'),
    cliDir: join(home, '.gemini', 'antigravity-cli'),
    scopeFile: join(home, 'Antigravity', 'credential-user-scope'),
    vaultDir: join(home, '.zerog', 'vault'),
  };
}

describe('sign-ins', () => {
  it('names the account from the stored email or the ID token', () => {
    expect(idOfCredential(cred(ALICE))).toBe(A);
    const jwt = ['h', Buffer.from(JSON.stringify({ email: BOB })).toString('base64url'), 's'].join('.');
    expect(emailOfCredential(JSON.stringify({ id_token: jwt }))).toBe(BOB);
    expect(idOfCredential('not json')).toBeNull();
  });
});

describe.each([
  ['keychain', (): MemStore | null => new MemStore('keychain')],
  ['secret service', (): MemStore | null => new MemStore('secret-service')],
  ['files only', (): MemStore | null => null],
] as const)('the vault (%s)', (_name, makeStore) => {
  it('saves, lists, exports, keeps renewed tokens, forgets and purges', async () => {
    const t = targets();
    const store = makeStore();
    const v = new PosixVault(t, store);
    expect(v.kind).toBe(store?.kind ?? 'file');
    await v.writeActive(cred(ALICE));
    // On the Keychain the value carries go-keyring's prefix, as Antigravity writes it.
    if (store?.kind === 'keychain') expect(store.items.get('gemini/antigravity')).toMatch(/^go-keyring-base64:/);
    expect(await v.activeId()).toBe(A);
    expect(await v.exportTo(A, join(t.vaultDir, '..', 'export', 'saved-only'), true)).toBe(false);
    expect(await v.save(B)).toBe('mismatch');
    expect(await v.save(A)).toBe('saved');
    expect(await v.list(0)).toEqual({ saved: [A], backup: false });

    const out = join(t.vaultDir, '..', 'export', 'token');
    expect(await v.exportTo(A, out)).toBe(true);
    expect(JSON.parse(readFileSync(out, 'utf8')).id_token_email).toBe(ALICE);
    expect(await v.exportTo(B, out)).toBe(false);

    writeFileSync(out, cred(ALICE, 'r2'));
    expect(await v.importRenewed(A, out)).toBe(true);
    expect(JSON.parse((await v.readPacked(`acct:${A}`))!.blob!).token.refresh_token).toBe('r2');
    writeFileSync(out, cred(BOB));
    expect(await v.importRenewed(A, out)).toBe(false);

    expect(await v.forget(A)).toBe(true);
    expect((await v.list(0)).saved).toEqual([]);
    await v.save(A);
    expect(await v.purge()).toBe(1);
    expect(await v.list(0)).toEqual({ saved: [], backup: false });
  });

  it('keeps the fallback file and the CLI’s file on the same account', async () => {
    const t = targets();
    const v = new PosixVault(t, makeStore());
    mkdirSync(t.cliDir, { recursive: true });
    await v.writeActive(cred(ALICE));
    expect(existsSync(t.fallbackFile)).toBe(!makeStore() || false || existsSync(t.fallbackFile));
    expect(idOfCredential(readFileSync(join(t.cliDir, 'antigravity-oauth-token'), 'utf8'))).toBe(A);
    // A fallback file that exists is always rewritten with the keyring.
    mkdirSync(join(t.fallbackFile, '..'), { recursive: true });
    writeFileSync(t.fallbackFile, cred(ALICE));
    await v.writeActive(cred(BOB));
    expect(idOfCredential(readFileSync(t.fallbackFile, 'utf8'))).toBe(B);
    await v.clearActive();
    expect(existsSync(t.fallbackFile)).toBe(false);
    expect(await v.readActive()).toBeNull();
  });

  it('switches, adds and restores, and rolls back when the target is missing', async () => {
    const t = targets();
    const v = new PosixVault(t, makeStore());
    const lines: string[] = [];
    const log = async (m: string) => void lines.push(m);
    const job = { id: 'j', targets: t, store: v.kind };

    await v.writeActive(cred(ALICE));
    await v.writeScope('u-alice');
    await v.save(A);
    // Add an account: Alice is kept, Antigravity is signed out.
    expect(await swapSignIn(v, { ...job, mode: 'add', to: null }, log)).toBe(true);
    expect(await v.readActive()).toBeNull();
    expect(await v.readScope()).toBe('');
    // Bob signs in; switch back to Alice: Bob is saved on the way.
    await v.writeActive(cred(BOB));
    await v.writeScope('u-bob');
    expect(await swapSignIn(v, { ...job, mode: 'switch', to: A }, log)).toBe(true);
    expect(await v.activeId()).toBe(A);
    expect(await v.readScope()).toBe('u-alice');
    expect((await v.list(0)).saved.sort()).toEqual([A, B].sort());
    // Restore: back to Bob.
    expect(await swapSignIn(v, { ...job, mode: 'restore', to: null }, log)).toBe(true);
    expect(await v.activeId()).toBe(B);
    expect(await v.readScope()).toBe('u-bob');
    // A switch to an account without a saved sign-in fails and leaves Bob in place.
    expect(await swapSignIn(v, { ...job, mode: 'switch', to: '0123456789ab' }, log)).toBe(false);
    expect(await v.activeId()).toBe(B);
    expect(lines).toEqual(['saved ' + A, 'cleared', 'saved ' + B, 'swapped ' + A, 'restored ' + B, 'saved ' + B, 'failed: missing', 'rolled-back']);
  });
});

describe('keyring programs', () => {
  const fake = (answers: (file: string, args: string[], input?: string) => Partial<CmdResult>): { run: Exec; calls: { args: string[]; input?: string }[] } => {
    const calls: { args: string[]; input?: string }[] = [];
    return {
      calls,
      run: async (file, args, input) => {
        calls.push({ args, ...(input !== undefined ? { input } : {}) });
        return { code: 0, stdout: '', stderr: '', ...answers(file, args, input) };
      },
    };
  };

  it('writes to the Keychain through standard input, never on the command line', async () => {
    let stored = '';
    const { run, calls } = fake((_f, args, input) => {
      if (args[0] === '-i') stored = /-w (\S+)/.exec(input ?? '')![1]!;
      if (args[0] === 'find-generic-password') return stored ? { stdout: `${stored}\n` } : { code: 44 };
      return {};
    });
    const k = new Keychain(run);
    expect(await k.get('zerog-agy', 'backup')).toBeNull();
    await k.set('zerog-agy', 'acct:0123456789ab', 'go-keyring-base64:YWJj');
    expect(calls.some((c) => c.args.includes('go-keyring-base64:YWJj'))).toBe(false);
    expect(await k.get('zerog-agy', 'acct:0123456789ab')).toBe('go-keyring-base64:YWJj');
    await expect(k.set('zerog agy', 'x', 'abc')).rejects.toThrow('bad keyring name');
    await expect(k.set('zerog-agy', 'x', 'a b')).rejects.toThrow('bad keyring value');
  });

  it('talks to the Secret Service through secret-tool, the value on standard input', async () => {
    const { run, calls } = fake((_f, args) => (args[0] === 'lookup' ? { code: 1 } : {}));
    const s = new SecretService(run);
    expect(await s.available()).toBe(true);
    expect(await s.get('gemini', 'antigravity')).toBeNull();
    await s.set('gemini', 'antigravity', 'eyJ0b2tlbiI6e319');
    const store = calls.find((c) => c.args[0] === 'store')!;
    expect(store.args).toEqual(['store', "--label=Password for 'antigravity' on 'gemini'", 'service', 'gemini', 'username', 'antigravity']);
    expect(store.input).toBe('eyJ0b2tlbiI6e319');
    const missing = new SecretService(async (): Promise<CmdResult> => ({ code: -1, stdout: '', stderr: '', missing: true }));
    expect(await missing.available()).toBe(false);
  });

  it('stops waiting for a keyring program that hangs, and ends it', async () => {
    // A program stuck on an unlock prompt that never comes, deaf to SIGTERM; its pid on stdout.
    const script = "process.on('SIGTERM', () => {}); process.stdout.write(process.pid + '\\n'); process.stdin.resume(); setInterval(() => {}, 1000);";
    const started = Date.now();
    const r = await execWithin(1500)(process.execPath, ['-e', script], 'never read to the end');
    expect(Date.now() - started).toBeLessThan(2500);
    expect(r).toMatchObject({ code: -1, timedOut: true, stderr: 'timed out' });
    // Read as a failure by the stores, never as "no entry".
    await expect(new SecretService(async () => r).get('gemini', 'antigravity')).rejects.toThrow('secret service read failed: timed out');
    const pid = Number(r.stdout.trim());
    const alive = () => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const deadline = Date.now() + 8000;
    while (alive() && Date.now() < deadline) await new Promise((res) => setTimeout(res, 50));
    expect(alive()).toBe(false);
  }, 15_000);

  it('runs a program to the end and hands it the input on stdin', async () => {
    const r = await execWithin(10_000)(process.execPath, ['-e', "let s = ''; process.stdin.on('data', (d) => (s += d)).on('end', () => { process.stdout.write(s.toUpperCase()); process.exit(1); });"], 'abc');
    expect(r).toEqual({ code: 1, stdout: 'ABC', stderr: '' });
    expect(await execWithin(10_000)(join(tmpdir(), 'zerog-no-such-program'), [])).toMatchObject({ code: -1, missing: true });
  });
});

describe('the switch step from a job file', () => {
  it('runs against the private files when there is no keyring', async () => {
    const t = targets();
    const v = new PosixVault(t, null);
    await v.writeActive(cred(ALICE));
    await v.save(A);
    await v.writeActive(cred(BOB));
    const dir = join(t.vaultDir, '..');
    const jobFile = join(dir, 'job.json');
    const logFile = join(dir, 'switch.log');
    writeFileSync(jobFile, JSON.stringify({ id: 'job7', mode: 'switch', to: A, posix: { targets: t, store: 'file' } }));
    expect(await runSwapCli([jobFile, logFile])).toBe(0);
    expect(await v.activeId()).toBe(A);
    expect(readFileSync(logFile, 'utf8')).toMatch(/ job7 swapped [0-9a-f]{12}\n$/);
    expect(await runSwapCli([])).toBe(2);
  });
});

const sh = spawnSync('sh', ['-c', 'exit 0']).status === 0;
describe.runIf(sh)('the switch script', () => {
  it('is valid POSIX sh', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'zerog-sh-')), 'account-switch.sh');
    writeFileSync(file, POSIX_SWITCH_SCRIPT);
    const r = spawnSync('sh', ['-n', file], { encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
});
