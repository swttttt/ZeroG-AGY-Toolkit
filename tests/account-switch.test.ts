import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountSwitcher } from '../src/server/account-switch';
import { WindowsVault, parseSwitchLog, type AccountVault, SWITCH_SCRIPT, VAULT_LIB, type VaultTargets } from '../src/server/account-vault';
import { HttpError } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import { accountHash } from '../src/server/store/quota-history';
import { runPowerShell } from '../src/native/launch';
import type { HostGate, HostSnapshot, SessionSummary } from '../src/shared/api';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const ALICE = 'alice@example.com';
const BOB = 'bob@example.com';
const A = accountHash(ALICE)!;
const B = accountHash(BOB)!;

describe('switch log', () => {
  it('reads only its own job and each step', () => {
    const text = [
      '2026-12-06T10:00:00.0000000+08:00 other123 failed: missing',
      '2026-12-06T10:00:01.0000000+08:00 job1 start switch',
      '2026-12-06T10:00:04.0000000+08:00 job1 closed',
      `2026-12-06T10:00:05.0000000+08:00 job1 saved ${B}`,
      `2026-12-06T10:00:05.5000000+08:00 job1 swapped ${A}`,
      '2026-12-06T10:00:06.0000000+08:00 job1 launched',
    ].join('\r\n');
    const log = parseSwitchLog(`\ufeff${text}`, 'job1');
    expect(log).toMatchObject({ started: true, closed: true, saved: B, swapped: A, launchedAt: '2026-12-06T10:00:06.0000000+08:00', rolledBack: false });
    expect(log.failed).toBeUndefined();
    expect(parseSwitchLog(text, 'other123').failed).toBe('missing');
  });
});

// ── The switch controller, with a stand-in vault ──────────────────────────

class FakeVault {
  supported = true;
  targets: VaultTargets = { active: 't:active', prefix: 't:acct:', backup: 't:backup', scopeFile: 'x' };
  saved = new Set<string>([A]);
  backup = true;
  saves: string[] = [];
  async list() {
    return { saved: [...this.saved], backup: this.backup };
  }
  invalidate() {}
  async save(id: string) {
    this.saves.push(id);
    this.saved.add(id);
    return 'saved' as const;
  }
}

function snapshot(email: string | null, connected = true): HostSnapshot {
  return {
    connection: connected ? { connected: true, source: 'test' } : { connected: false, error: 'down' },
    account: email ? { name: email.split('@')[0]!, email } : null,
    quota: [],
    models: [],
    sidecars: [],
    fetchedAt: new Date().toISOString(),
  } as unknown as HostSnapshot;
}

describe('account switcher', () => {
  let dir: string;
  let clock: number;
  let who: HostSnapshot;
  let running: SessionSummary[];
  let started: string[];
  let vault: FakeVault;
  const make = () =>
    new AccountSwitcher({
      vault: vault as unknown as AccountVault,
      stateDir: dir,
      host: async () => who,
      sessions: async () => running,
      exe: async () => 'C:\\Apps\\Antigravity\\Antigravity.exe',
      enhanced: async () => true,
      log: quiet,
      start: async (jobFile) => {
        started.push(jobFile);
      },
      now: () => clock,
    });
  const logLine = (job: string, msg: string) => writeFileSync(join(dir, 'account-switch.log'), `${new Date(clock).toISOString()} ${job} ${msg}\r\n`, { flag: 'a' });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'zg-switch-'));
    clock = Date.parse('2026-12-06T10:00:00Z');
    who = snapshot(BOB);
    running = [];
    started = [];
    vault = new FakeVault();
  });

  it('asks again when tasks are running, then switches and confirms the new account after the restart', async () => {
    running = [{ id: 's1', title: 'Refactor', running: true } as SessionSummary];
    const sw = make();
    const refused = await sw.start({ mode: 'switch', to: A }).catch((e) => e);
    expect(refused).toBeInstanceOf(HttpError);
    expect((refused as HttpError).code).toBe('tasks_running');
    expect(started).toHaveLength(0);

    const job = await sw.start({ mode: 'switch', to: A, force: true });
    sw.stop();
    expect(job).toMatchObject({ mode: 'switch', from: B, to: A, state: 'starting' });
    expect(started).toHaveLength(1);
    // The job file is what the script reads: targets and Antigravity, no secrets.
    const stored = JSON.parse(readFileSync(started[0]!, 'utf8'));
    expect(stored).toMatchObject({ exe: 'C:\\Apps\\Antigravity\\Antigravity.exe', flag: true, launch: true, active: 't:active', prefix: 't:acct:' });

    // A second request while this one runs is refused.
    expect(((await sw.start({ mode: 'switch', to: A, force: true }).catch((e) => e)) as HttpError).code).toBe('busy');

    logLine(job.id, 'start switch');
    expect((await sw.status())!.state).toBe('closing');
    logLine(job.id, 'closed');
    logLine(job.id, `saved ${B}`);
    logLine(job.id, `swapped ${A}`);
    logLine(job.id, 'launched');
    // A new sidecar after the restart picks the job up from disk.
    const after = make();
    who = snapshot(null, false);
    expect((await after.status())!.state).toBe('verifying');
    who = snapshot(ALICE);
    clock += 20_000;
    const done = (await after.status())!;
    expect(done).toMatchObject({ state: 'done', to: A });
    expect(done.finishedAt).toBeTruthy();
    after.stop();
  });

  it('holds back on an Antigravity version not cleared for switching until the user allows it there', async () => {
    let gate: HostGate = { version: '2.40.0', allowed: false, reason: 'failed', problems: ['credential'] };
    const allowed: string[] = [];
    const sw = new AccountSwitcher({
      vault: vault as unknown as AccountVault,
      stateDir: dir,
      host: async () => who,
      sessions: async () => running,
      exe: async () => 'C:\\Apps\\Antigravity\\Antigravity.exe',
      enhanced: async () => true,
      log: quiet,
      start: async (jobFile) => {
        started.push(jobFile);
      },
      now: () => clock,
      gate: async () => gate,
      allowHost: async () => {
        allowed.push(gate.version!);
        gate = { ...gate, allowed: true, reason: 'user' };
      },
    });
    // What automatic switching does: no allowHost, so it is refused and nothing starts.
    const refused = (await sw.start({ mode: 'switch', to: A }).catch((e) => e)) as HttpError;
    expect(refused.code).toBe('host_unverified');
    expect(refused.message).toMatch(/2\.40\.0: credential/);
    expect(started).toHaveLength(0);
    // The user ticked the box: the go-ahead is recorded for this version, then the switch runs.
    await sw.start({ mode: 'switch', to: A, allowHost: true });
    sw.stop();
    expect(allowed).toEqual(['2.40.0']);
    expect(started).toHaveLength(1);
  });

  it('reports a script that rolled back, and one that never started', async () => {
    const sw = make();
    const job = await sw.start({ mode: 'switch', to: A });
    sw.stop();
    logLine(job.id, 'start switch');
    logLine(job.id, 'closed');
    logLine(job.id, 'failed: not-written');
    logLine(job.id, 'rolled-back');
    logLine(job.id, 'launched');
    expect(await sw.status()).toMatchObject({ state: 'failed', reason: 'not-written', rolledBack: true });

    const again = await sw.start({ mode: 'switch', to: A });
    sw.stop();
    clock += 60_000;
    expect(await sw.status()).toMatchObject({ id: again.id, state: 'failed', reason: 'not-started' });
  });

  it('says so when Antigravity comes back with another account', async () => {
    const sw = make();
    const job = await sw.start({ mode: 'switch', to: A });
    sw.stop();
    logLine(job.id, 'start switch');
    logLine(job.id, 'launched');
    who = snapshot(null);
    clock += 30_000;
    expect((await sw.status())!.state).toBe('verifying');
    clock += 3 * 60_000;
    expect(await sw.status()).toMatchObject({ state: 'mismatch', reason: 'signed-out' });
  });

  it('keeps the sign-in of an account added through Antigravity’s own sign-in', async () => {
    const sw = make();
    const job = await sw.start({ mode: 'add' });
    sw.stop();
    expect(job).toMatchObject({ mode: 'add', from: B, to: null });
    logLine(job.id, 'start add');
    logLine(job.id, 'closed');
    logLine(job.id, 'cleared');
    logLine(job.id, 'launched');
    who = snapshot(null);
    clock += 60_000;
    expect((await sw.status())!.state).toBe('verifying');
    const carol = 'carol@example.com';
    who = snapshot(carol);
    expect(await sw.status()).toMatchObject({ state: 'done', to: accountHash(carol) });
    expect(vault.saves).toEqual([accountHash(carol)]);
  });

  it('refuses what it cannot do', async () => {
    const sw = make();
    const code = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as HttpError).code;
    expect(await code(sw.start({ mode: 'switch', to: B }))).toBe('same_account');
    expect(await code(sw.start({ mode: 'switch', to: 'abcdefabcdef' }))).toBe('not_saved');
    expect(await code(sw.start({ mode: 'switch', to: 'nope' }))).toBe('bad_param');
    vault.backup = false;
    expect(await code(sw.start({ mode: 'restore' }))).toBe('no_backup');
    expect(started).toHaveLength(0);
  });
});

// ── The real Credential Manager, with throwaway test entries only ────────

describe.runIf(process.platform === 'win32')('saved sign-ins in the Windows Credential Manager', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zg-vault-'));
  const targets: VaultTargets = { active: 'zerog-agy-test:active', prefix: 'zerog-agy-test:acct:', backup: 'zerog-agy-test:backup', scopeFile: join(dir, 'credential-user-scope') };
  const vault = new WindowsVault(targets);
  const fake = (email: string, token: string) => JSON.stringify({ token: { access_token: token, refresh_token: `${token}-r`, expiry: '2026-12-06T12:00:00Z' }, auth_method: 'consumer', id_token_email: email });
  /** Puts a fake sign-in where the test's "Antigravity" keeps it. */
  const signIn = (email: string | null, scope: string | null) =>
    runPowerShell(
      `$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json
$Active = $in.active; $Prefix = $in.prefix; $Backup = $in.backup; $ScopeFile = $in.scopeFile
${VAULT_LIB}
if ($in.blob) { [ZgVault]::Write($Active, 'antigravity', [Text.Encoding]::UTF8.GetBytes([string]$in.blob), 2, $null) } else { [void][ZgVault]::Delete($Active) }
'[]'`,
      { ...targets, blob: email ? fake(email, email.slice(0, 3)) : '' },
      30_000,
    ).then(() => {
      if (scope === null) rmSync(targets.scopeFile, { force: true });
      else writeFileSync(targets.scopeFile, scope);
    });
  const runScript = (job: Record<string, unknown>) => {
    const jobFile = join(dir, 'job.json');
    const script = join(dir, 'switch.ps1');
    const log = join(dir, 'switch.log');
    writeFileSync(jobFile, JSON.stringify({ v: 1, exe: join(dir, 'NoSuchApp', 'Antigravity.exe'), flag: false, launch: false, ...targets, ...job }));
    writeFileSync(script, `\ufeff${SWITCH_SCRIPT}`);
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Job', jobFile, '-Log', log], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
    return { status: r.status, log: parseSwitchLog(readFileSync(log, 'utf8'), String(job.id)) };
  };

  afterAll(async () => {
    await vault.purge().catch(() => 0);
    await signIn(null, null).catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  });

  it('saves only the account that is signed in, and lists saved ones by id', async () => {
    await signIn(BOB, 'u-bob');
    expect(await vault.activeId()).toBe(B);
    expect(await vault.save(A)).toBe('mismatch');
    expect(await vault.save(B)).toBe('saved');
    expect((await vault.list(0)).saved).toEqual([B]);
  }, 60_000);

  it('switches: keeps the current sign-in, puts the saved one in place with its scope', async () => {
    await signIn(ALICE, 'u-alice');
    expect(await vault.save(A)).toBe('saved');
    await signIn(BOB, 'u-bob2');
    const r = runScript({ id: 'tsw1', mode: 'switch', to: A });
    expect(r.status).toBe(0);
    expect(r.log).toMatchObject({ closed: true, saved: B, swapped: A, rolledBack: false });
    expect(r.log.launchedAt).toBeTruthy();
    expect(await vault.activeId()).toBe(A);
    expect(readFileSync(targets.scopeFile, 'utf8')).toBe('u-alice');
    // Bob's sign-in as it was at the switch (scope included) is kept to come back to.
    const back = runScript({ id: 'tsw2', mode: 'switch', to: B });
    expect(back.log.swapped).toBe(B);
    expect(await vault.activeId()).toBe(B);
    expect(readFileSync(targets.scopeFile, 'utf8')).toBe('u-bob2');
  }, 90_000);

  it('rolls back when the chosen sign-in is not there, and can add an account and go back', async () => {
    const missing = runScript({ id: 'tsw3', mode: 'switch', to: 'abcdefabcdef' });
    expect(missing.log).toMatchObject({ failed: 'missing', rolledBack: true });
    expect(await vault.activeId()).toBe(B);
    expect(readFileSync(targets.scopeFile, 'utf8')).toBe('u-bob2');

    const add = runScript({ id: 'tsw4', mode: 'add' });
    expect(add.log).toMatchObject({ cleared: true, saved: B });
    expect(await vault.activeId()).toBeUndefined();
    expect(existsSync(targets.scopeFile)).toBe(false);
    expect((await vault.list(0)).backup).toBe(true);

    const restore = runScript({ id: 'tsw5', mode: 'restore' });
    expect(restore.log.restored).toBe(B);
    expect(await vault.activeId()).toBe(B);
    expect(readFileSync(targets.scopeFile, 'utf8')).toBe('u-bob2');
  }, 90_000);

  it('removes only its own entries', async () => {
    expect(await vault.purge()).toBe(3); // Alice, Bob and the backup
    expect(await vault.list(0)).toEqual({ saved: [], backup: false });
    expect(await vault.activeId()).toBe(B);
  }, 60_000);
});
