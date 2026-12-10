import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AccountSwitchJob, HostGate, HostSnapshot, SessionSummary } from '../shared/api.js';
import { cleanEnv, plistValue, startDetachedScript } from '../native/launch.js';
import { ACCOUNT_ID, parseSwitchLog, SWITCH_SCRIPT, WindowsVault, type AccountVault, type SwitchLog } from './account-vault.js';
import { POSIX_SWITCH_SCRIPT, PosixVault, type PosixTargets } from './vault-posix.js';
import { HttpError } from './http.js';
import type { Logger } from './logger.js';
import { accountId } from './store/accounts.js';
import { writeFileAtomic } from './store/atomic.js';

/** The script has this long to log its start before the job counts as never started. */
const START_MS = 45_000;
/** Closing (save prompts included) may take two minutes; after that the job is stale. */
const LAUNCH_MS = 4 * 60_000;
/** After Antigravity is back, the chosen account should be signed in within this. */
const VERIFY_MS = 2 * 60_000;
/** Adding an account waits this long for the user to sign in. */
const ADD_MS = 30 * 60_000;

interface StoredJob extends AccountSwitchJob {
  v: 1;
  exe: string;
  flag: boolean;
  launch: boolean;
  /** The chosen account's own proxy, applied when Antigravity starts again. */
  proxy?: string;
  // Windows: the Credential Manager entries the PowerShell script works on.
  active?: string;
  prefix?: string;
  backup?: string;
  scopeFile?: string;
  /** macOS and Linux: where the sign-ins are, for the switch step the script runs. */
  posix?: { targets: PosixTargets; store: 'keychain' | 'secret-service' | 'file' };
}

export interface SwitcherDeps {
  vault: AccountVault;
  stateDir: string;
  host: () => Promise<HostSnapshot>;
  sessions: () => Promise<SessionSummary[]>;
  exe: () => Promise<string | null>;
  /** Whether Antigravity runs in enhanced mode now: it comes back the same way. */
  enhanced: () => Promise<boolean>;
  log: Logger;
  /** Tests run the script themselves. */
  start?: (jobFile: string, logFile: string) => Promise<void>;
  now?: () => number;
  /** The proxy an account goes through (Accounts → its card), applied when ZeroG starts Antigravity for it. */
  proxyFor?: (id: string) => string | undefined;
  /** macOS and Linux: the runtime and server file that run the switch step once Antigravity has closed. */
  runtime?: string;
  serverFile?: string;
  platform?: NodeJS.Platform;
  /**
   * Whether the running Antigravity version is cleared for switching (server/host-check.ts);
   * without it every version is. `allowHost` records the user's go-ahead for this version.
   */
  gate?: () => Promise<HostGate>;
  allowHost?: () => Promise<unknown>;
}

export interface StartOptions {
  mode: 'switch' | 'add' | 'restore';
  to?: string;
  /** The user saw the running tasks and wants to go on. */
  force?: boolean;
  /** The user was told this Antigravity version is not cleared for switching and allows it. */
  allowHost?: boolean;
}

const FINAL = new Set<AccountSwitchJob['state']>(['done', 'aborted', 'failed', 'mismatch', 'expired']);

export class AccountSwitcher {
  private job: StoredJob | null | undefined;
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking: Promise<AccountSwitchJob | null> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: SwitcherDeps) {
    this.now = deps.now ?? Date.now;
  }

  private get jobFile() {
    return join(this.deps.stateDir, 'account-switch.json');
  }
  private get logFile() {
    return join(this.deps.stateDir, 'account-switch.log');
  }

  private async load(): Promise<StoredJob | null> {
    if (this.job !== undefined) return this.job;
    try {
      const raw = JSON.parse((await readFile(this.jobFile, 'utf8')).replace(/^﻿/, '')) as StoredJob;
      this.job = raw && raw.v === 1 && typeof raw.id === 'string' ? raw : null;
    } catch {
      this.job = null;
    }
    return this.job;
  }

  private async save(job: StoredJob): Promise<void> {
    this.job = job;
    await writeFileAtomic(this.jobFile, JSON.stringify(job, null, 2));
  }

  private view(job: StoredJob | null): AccountSwitchJob | null {
    if (!job) return null;
    const { id, mode, from, to, state, at, reason, launchedAt, finishedAt, rolledBack } = job;
    return { id, mode, from, to, state, at, ...(reason ? { reason } : {}), ...(launchedAt ? { launchedAt } : {}), ...(finishedAt ? { finishedAt } : {}), ...(rolledBack ? { rolledBack } : {}) };
  }

  /** Keeps checking while a job is open (after a restart too: call once at start). */
  watch(): void {
    if (this.timer) return;
    // A check that fails (the job file cannot be written, say) is tried again on the next tick;
    // unhandled, the rejection would end the service.
    this.timer = setInterval(() => void this.tick().catch((error) => this.deps.log.warn('accounts', `switch check failed: ${(error as Error).message}`)), 3000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** A fresh reading: waits for a check already under way, then looks again. */
  async status(): Promise<AccountSwitchJob | null> {
    if (this.ticking) await this.ticking.catch(() => null);
    return this.tick();
  }

  /** Moves the open job on from what the script logged and who is signed in now. */
  tick(): Promise<AccountSwitchJob | null> {
    this.ticking ??= this.advance().finally(() => (this.ticking = null));
    return this.ticking;
  }

  private async advance(): Promise<AccountSwitchJob | null> {
    const job = await this.load();
    if (!job || FINAL.has(job.state)) {
      this.stop();
      return this.view(job);
    }
    const text = await readFile(this.logFile, 'utf8').catch(() => '');
    const log = parseSwitchLog(text, job.id);
    const age = this.now() - Date.parse(job.at);
    const finish = async (state: AccountSwitchJob['state'], extra: Partial<StoredJob> = {}) => {
      await this.save({ ...job, ...extra, state, finishedAt: new Date(this.now()).toISOString() });
      this.deps.vault.invalidate();
      this.deps.log.info('accounts', `switch ${job.mode} ${state}${extra.reason ? ` (${extra.reason})` : ''}`);
      this.stop();
      return this.view(this.job!);
    };
    if (log.aborted) return finish('aborted', { reason: log.aborted });
    if (log.failed) return finish('failed', { reason: log.failed, rolledBack: log.rolledBack });
    if (!log.launchedAt) {
      if (!log.started && age > START_MS) return finish('failed', { reason: 'not-started' });
      if (age > LAUNCH_MS) return finish('failed', { reason: 'no-launch' });
      const state = log.closed ? 'swapping' : log.started ? 'closing' : 'starting';
      if (state !== job.state) await this.save({ ...job, state });
      return this.view(this.job!);
    }
    if (job.state !== 'verifying') await this.save({ ...job, state: 'verifying', launchedAt: log.launchedAt });
    return this.verify(this.job!, log, finish);
  }

  private async verify(job: StoredJob, log: SwitchLog, finish: (state: AccountSwitchJob['state'], extra?: Partial<StoredJob>) => Promise<AccountSwitchJob | null>): Promise<AccountSwitchJob | null> {
    const since = this.now() - Date.parse(job.launchedAt ?? log.launchedAt ?? job.at);
    let snap: HostSnapshot | null = null;
    try {
      snap = await this.deps.host();
    } catch {
      snap = null;
    }
    const connected = Boolean(snap?.connection.connected);
    const id = connected && snap?.account ? (accountId(snap.account) ?? null) : null;
    if (job.mode === 'add') {
      if (id && id !== job.from) {
        // The user signed in with a new account: keep its sign-in for one-click switching, as asked.
        const saved = await this.deps.vault.save(id).catch(() => 'failed' as const);
        return finish('done', { to: id, ...(saved !== 'saved' ? { reason: `save-${saved}` } : {}) });
      }
      if (id && id === job.from && since > 15_000) return finish('done', { to: id, reason: 'same-account' });
      if (since > ADD_MS) return finish('expired');
      return this.view(job);
    }
    const want = job.mode === 'restore' ? (log.restored ?? job.to) : job.to;
    if (id && (want ? id === want : true)) return finish('done', { to: id });
    // Antigravity is up but somebody else (or nobody) is signed in: the user can go back with one click.
    if (connected && since > VERIFY_MS) return finish('mismatch', { reason: id ? 'other-account' : 'signed-out' });
    return this.view(job);
  }

  /** macOS and Linux: the shell script, in its own session so it outlives Antigravity and this sidecar. */
  private async startPosix(job: StoredJob, platform: NodeJS.Platform): Promise<void> {
    const script = join(this.deps.stateDir, 'account-switch.sh');
    await writeFileAtomic(script, POSIX_SWITCH_SCRIPT);
    await chmod(script, 0o700);
    const mac = platform === 'darwin';
    const appId = mac ? await plistValue(job.exe, 'CFBundleIdentifier').catch(() => '') : '';
    const appExe = mac ? await plistValue(job.exe, 'CFBundleExecutable').catch(() => '') : '';
    const args = [script, this.logFile, job.id, job.mode, this.deps.runtime ?? process.execPath, this.deps.serverFile!, this.jobFile, mac ? 'app' : 'bin', job.exe, appId, appExe, job.flag ? '1' : '0', job.launch ? '1' : '0', job.proxy ?? ''];
    if (args.some((a) => /[\r\n]/.test(a))) throw new Error('a path contains a line break');
    const child = spawn('/bin/sh', args, { detached: true, stdio: 'ignore', env: cleanEnv(process.env) });
    child.unref();
  }

  /** Starts a switch; Antigravity closes within seconds, so the caller must have asked the user first. */
  async start(opts: StartOptions): Promise<AccountSwitchJob> {
    const { vault } = this.deps;
    if (!vault.supported) throw new HttpError(501, 'one-click switching is not available on this system', 'unsupported');
    const platform = this.deps.platform ?? process.platform;
    if (platform !== 'win32' && !this.deps.start && !this.deps.serverFile) throw new HttpError(501, 'switching needs the installed ZeroG', 'unsupported');
    const open = await this.tick();
    if (open && !FINAL.has(open.state) && this.now() - Date.parse(open.at) < LAUNCH_MS + VERIFY_MS) throw new HttpError(409, 'a switch is already under way', 'busy');
    const snap = await this.deps.host();
    const from = snap.account ? (accountId(snap.account) ?? null) : null;
    let to: string | null = null;
    if (opts.mode === 'switch') {
      if (typeof opts.to !== 'string' || !ACCOUNT_ID.test(opts.to)) throw new HttpError(400, 'to must be an account id', 'bad_param');
      if (opts.to === from) throw new HttpError(409, 'that account is already signed in', 'same_account');
      if (!(await vault.list(0)).saved.includes(opts.to)) throw new HttpError(404, 'no saved sign-in for that account', 'not_saved');
      to = opts.to;
    } else if (opts.mode === 'restore') {
      if (!(await vault.list(0)).backup) throw new HttpError(404, 'there is no earlier sign-in to go back to', 'no_backup');
    }
    // Switching rewrites Antigravity's sign-in: on a version nobody has cleared, ask first.
    // Automatic switching never passes allowHost, so it waits for a check or the user.
    if (this.deps.gate) {
      const gate = await this.deps.gate();
      if (!gate.allowed && opts.allowHost !== true) {
        throw new HttpError(409, `account switching is not cleared for Antigravity ${gate.version ?? '(unknown version)'}${gate.problems.length ? `: ${gate.problems.join(', ')}` : ''}`, 'host_unverified');
      }
      if (!gate.allowed) await this.deps.allowHost?.();
    }
    const running = (await this.deps.sessions().catch(() => [] as SessionSummary[])).filter((s) => s.running);
    if (running.length && opts.force !== true) {
      throw new HttpError(409, `${running.length} task(s) are running`, 'tasks_running');
    }
    const exe = await this.deps.exe();
    if (!exe) throw new HttpError(404, 'Antigravity was not found', 'no_exe');
    const proxy = to ? this.deps.proxyFor?.(to) : undefined;
    const job: StoredJob = {
      v: 1,
      id: randomUUID().slice(0, 8),
      mode: opts.mode,
      from,
      to,
      state: 'starting',
      at: new Date(this.now()).toISOString(),
      exe,
      flag: await this.deps.enhanced().catch(() => false),
      launch: true,
      ...(proxy ? { proxy } : {}),
      // Windows: the Credential Manager targets the script reads; elsewhere the keyring and files.
      ...(vault instanceof PosixVault ? { posix: { targets: vault.targets, store: vault.kind } } : 'targets' in vault ? (vault as WindowsVault).targets : {}),
    };
    await this.save(job);
    try {
      if (this.deps.start) await this.deps.start(this.jobFile, this.logFile);
      else if (platform === 'win32') await startDetachedScript(this.deps.stateDir, 'account-switch', SWITCH_SCRIPT, { Job: this.jobFile, Log: this.logFile });
      else await this.startPosix(job, platform);
    } catch (error) {
      await this.save({ ...job, state: 'failed', reason: 'not-started', finishedAt: new Date(this.now()).toISOString() });
      throw new HttpError(500, (error as Error).message, 'switch_failed');
    }
    this.deps.log.info('accounts', `switch ${job.mode} started${running.length ? ` with ${running.length} running task(s) confirmed` : ''}`);
    this.watch();
    return this.view(job)!;
  }
}
