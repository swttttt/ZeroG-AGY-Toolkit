import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AccountSwitchJob, HostSnapshot, SessionSummary } from '../shared/api.js';
import { startDetachedScript } from '../native/launch.js';
import { ACCOUNT_ID, parseSwitchLog, SWITCH_SCRIPT, type AccountVault, type SwitchLog } from './account-vault.js';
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
  active: string;
  prefix: string;
  backup: string;
  scopeFile: string;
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
}

export interface StartOptions {
  mode: 'switch' | 'add' | 'restore';
  to?: string;
  /** The user saw the running tasks and wants to go on. */
  force?: boolean;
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
    this.timer = setInterval(() => void this.tick(), 3000);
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

  /** Starts a switch; Antigravity closes within seconds, so the caller must have asked the user first. */
  async start(opts: StartOptions): Promise<AccountSwitchJob> {
    const { vault } = this.deps;
    if (!vault.supported) throw new HttpError(501, 'one-click switching needs Windows', 'unsupported');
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
    const running = (await this.deps.sessions().catch(() => [] as SessionSummary[])).filter((s) => s.running);
    if (running.length && opts.force !== true) {
      throw new HttpError(409, `${running.length} task(s) are running`, 'tasks_running');
    }
    const exe = await this.deps.exe();
    if (!exe) throw new HttpError(404, 'Antigravity.exe was not found', 'no_exe');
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
      ...vault.targets,
    };
    await this.save(job);
    try {
      if (this.deps.start) await this.deps.start(this.jobFile, this.logFile);
      else await startDetachedScript(this.deps.stateDir, 'account-switch', SWITCH_SCRIPT, { Job: this.jobFile, Log: this.logFile });
    } catch (error) {
      await this.save({ ...job, state: 'failed', reason: 'not-started', finishedAt: new Date(this.now()).toISOString() });
      throw new HttpError(500, (error as Error).message, 'switch_failed');
    }
    this.deps.log.info('accounts', `switch ${job.mode} started${running.length ? ` with ${running.length} running task(s) confirmed` : ''}`);
    this.watch();
    return this.view(job)!;
  }
}
