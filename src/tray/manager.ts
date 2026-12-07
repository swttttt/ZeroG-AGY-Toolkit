import { spawn } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import { mkdir, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { startDetachedScript } from '../native/launch.js';
import { writeFileAtomic } from '../server/store/atomic.js';
import { LINUX_SCRIPT_ID, LINUX_SCRIPT_NAME, LINUX_TEXT_NAME, linuxText, linuxTrayScript, ringSvg } from './linux.js';
import { MAC_SCRIPT_ID, MAC_SCRIPT_NAME, macTrayScript } from './mac.js';
import { DEFAULT_TRAY_LABELS, trayStateKey, type TrayState } from './state.js';
import { WIN_SCRIPT_ID, WIN_SCRIPT_NAME, windowsTrayScript } from './win.js';

/**
 * Starts, stops and feeds the tray / menu-bar helper. The helper is a separate process that
 * outlives Antigravity (started through Explorer on Windows, in its own session elsewhere, with
 * none of Antigravity's or ZeroG's environment), so the tray stays after Antigravity is closed and
 * shows the last figures ZeroG published.
 *
 * Files, all in <stateDir>:
 *   tray-state.json     what the helper shows (publish)
 *   tray/tray-*.{ps1,js,sh}  the helper script; deleting it makes the helper quit
 *   tray/helper.json    written by the helper: pid, script id, heartbeat every 30 s
 *   tray/stop           ZeroG asks the helper to quit (checked every 2 s)
 *   tray/quit.json      the user chose "Quit tray" in its menu
 *   tray/linux.txt      Linux only: the menus, rendered here (a shell cannot read JSON)
 */

export type TrayUnsupportedReason = 'platform' | 'no-yad' | 'no-osascript' | 'path';
export type TrayStartResult = 'started' | 'running' | 'unsupported' | 'user-quit' | 'busy' | 'failed';

export interface TrayLog {
  info(scope: string, message: string): void;
  warn(scope: string, message: string): void;
}

/** Starts the helper program; tests pass a stand-in. Must not wait for the helper to exit. */
export type TraySpawn = (file: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) => unknown;

export interface TrayManagerOptions {
  /** ~/.zerog */
  stateDir: string;
  platform?: NodeJS.Platform;
  spawn?: TraySpawn;
  log: TrayLog;
  env?: NodeJS.ProcessEnv;
  /** Finds a program on PATH (Linux: yad). */
  which?: (name: string) => string | null;
  /** Whether a process exists. */
  alive?: (pid: number) => boolean;
  /** Ends a process (a helper that did not quit when asked). */
  kill?: (pid: number) => void;
  now?: () => number;
  /** How long stop() waits for the helper to quit before it ends the process. */
  stopWaitMs?: number;
}

export interface TrayHelperInfo {
  pid: number;
  platform?: string;
  script?: string;
  started?: string;
  beat?: string;
}

export interface TrayStatus {
  supported: boolean;
  reason?: TrayUnsupportedReason;
  platform: string;
  running: boolean;
  pid?: number;
  startedAt?: string;
  beatAt?: string;
  /** The running helper is an older version (it is replaced on the next start). */
  outdated?: boolean;
  /** The user chose "Quit tray" since this ZeroG started: start() leaves it off unless forced. */
  userQuit: boolean;
  /** Last time publish() wrote the state file. */
  lastPublish?: string;
  stateFile: string;
}

export const TRAY_STATE_FILE = 'tray-state.json';
export const TRAY_DIR = 'tray';
/** The helper beats every 30 s; a heartbeat older than this means it is gone (or the pid was reused). */
const STALE_MS = 3 * 60_000;
/** After a launch the helper has this long to write helper.json before another start launches again. */
const LAUNCH_GRACE_MS = 20_000;
const LOCK_STALE_MS = 30_000;
/** An unchanged state is written again after this, to keep its time stamps true. */
export const REFRESH_MS = 5 * 60_000;
const POWERSHELL = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/** The environment for a helper that outlives Antigravity: nothing of Antigravity's or ZeroG's own. */
export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!/^(ELECTRON_|ANTIGRAVITY_|ZEROG_|VSCODE_)/i.test(k)) out[k] = v;
  return out;
}

function onPath(name: string, env: NodeJS.ProcessEnv): string | null {
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const file = join(dir, name);
    try {
      accessSync(file, constants.X_OK);
      return file;
    } catch {
      // not here
    }
  }
  return null;
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class TrayManager {
  readonly supported: boolean;
  readonly reason?: TrayUnsupportedReason;
  readonly platform: NodeJS.Platform;
  readonly stateDir: string;
  /** <stateDir>/tray */
  readonly dir: string;
  readonly stateFile: string;
  private readonly helperFile: string;
  private readonly stopFile: string;
  private readonly quitFile: string;
  private readonly lockFile: string;
  private readonly log: TrayLog;
  private readonly env: NodeJS.ProcessEnv;
  private readonly spawnFn?: TraySpawn;
  private readonly alive: (pid: number) => boolean;
  private readonly kill: (pid: number) => void;
  private readonly now: () => number;
  private readonly stopWaitMs: number;
  /** When this manager (this ZeroG session) started: a "Quit tray" after it is respected. */
  private readonly since: number;
  private starting: Promise<TrayStartResult> | null = null;
  private publishing: Promise<boolean> = Promise.resolve(false);
  private lastKey: string | null | undefined;
  private lastState: TrayState | null = null;
  private lastPublishAt: string | undefined;
  private lastWriteAt = Number.NaN;
  private launchedAt = 0;

  constructor(opts: TrayManagerOptions) {
    this.platform = opts.platform ?? process.platform;
    this.stateDir = opts.stateDir;
    this.dir = join(opts.stateDir, TRAY_DIR);
    this.stateFile = join(opts.stateDir, TRAY_STATE_FILE);
    this.helperFile = join(this.dir, 'helper.json');
    this.stopFile = join(this.dir, 'stop');
    this.quitFile = join(this.dir, 'quit.json');
    this.lockFile = join(this.dir, 'start.lock');
    this.log = opts.log;
    this.env = opts.env ?? process.env;
    this.spawnFn = opts.spawn;
    this.alive = opts.alive ?? processAlive;
    this.kill = opts.kill ?? ((pid) => process.kill(pid));
    this.now = opts.now ?? Date.now;
    this.stopWaitMs = opts.stopWaitMs ?? 6_000;
    this.since = this.now();
    const which = opts.which ?? ((name: string) => onPath(name, this.env));
    let reason: TrayUnsupportedReason | undefined;
    if (/[\r\n\0]/.test(this.dir)) reason = 'path';
    else if (this.platform === 'win32') reason = /"|\\$/.test(this.dir) ? 'path' : undefined;
    else if (this.platform === 'darwin') reason = opts.which ? (which('osascript') ? undefined : 'no-osascript') : existsSync('/usr/bin/osascript') ? undefined : 'no-osascript';
    else if (this.platform === 'linux') reason = which('yad') ? undefined : 'no-yad';
    else reason = 'platform';
    this.supported = !reason;
    if (reason) this.reason = reason;
  }

  /** The id of the helper code this ZeroG writes; a helper running other code is replaced. */
  get scriptId(): string {
    return this.platform === 'win32' ? WIN_SCRIPT_ID : this.platform === 'darwin' ? MAC_SCRIPT_ID : LINUX_SCRIPT_ID;
  }

  get scriptFile(): string {
    return join(this.dir, this.platform === 'win32' ? WIN_SCRIPT_NAME : this.platform === 'darwin' ? MAC_SCRIPT_NAME : LINUX_SCRIPT_NAME);
  }

  /**
   * Makes sure one helper runs. Does nothing when a live helper of this version runs, or when
   * the user quit the tray from its menu during this ZeroG session (unless `force`: the user
   * turned it on again).
   */
  start(opts: { force?: boolean } = {}): Promise<TrayStartResult> {
    if (!this.supported) return Promise.resolve('unsupported');
    if (this.starting) return this.starting;
    const run = this.doStart(opts.force === true)
      .catch((error: Error) => {
        this.log.warn('tray', `tray helper did not start: ${error.message}`);
        return 'failed' as const;
      })
      .finally(() => {
        this.starting = null;
      });
    this.starting = run;
    return run;
  }

  private async doStart(force: boolean): Promise<TrayStartResult> {
    await mkdir(this.dir, { recursive: true });
    const quit = await this.readJson<{ at?: unknown }>(this.quitFile);
    if (quit) {
      const at = Date.parse(String(quit.at));
      if (!force && Number.isFinite(at) && at >= this.since) return 'user-quit';
      await rm(this.quitFile, { force: true });
    }
    if (!(await this.lock())) return 'busy';
    try {
      const helper = await this.helper();
      if (helper && this.live(helper)) {
        if (helper.script === this.scriptId && !existsSync(this.stopFile)) return 'running';
        // ZeroG was updated (other helper code), or the helper is on its way out: let it go first.
        await this.stopHelper(helper);
      } else if (this.launchedAt && this.now() - this.launchedAt < LAUNCH_GRACE_MS && !existsSync(this.stopFile)) {
        return 'running';
      }
      await rm(this.stopFile, { force: true });
      await this.launch();
      this.launchedAt = this.now();
      this.log.info('tray', 'tray helper started');
      return 'started';
    } catch (error) {
      this.log.warn('tray', `tray helper did not start: ${(error as Error).message}`);
      return 'failed';
    } finally {
      await rm(this.lockFile, { force: true }).catch(() => {});
    }
  }

  /** Asks the helper to quit (the stop flag), and ends it if it has not after a few seconds. */
  async stop(): Promise<void> {
    await this.starting?.catch(() => {});
    if (!this.supported && !existsSync(this.dir)) return;
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.stopFile, `${JSON.stringify({ at: new Date(this.now()).toISOString() })}\n`);
    this.launchedAt = 0;
    const helper = await this.helper();
    if (helper) await this.waitOrKill(helper);
  }

  async status(): Promise<TrayStatus> {
    const helper = this.supported ? await this.helper() : null;
    const running = !!helper && this.live(helper);
    const quit = await this.readJson<{ at?: unknown }>(this.quitFile);
    const quitAt = Date.parse(String(quit?.at));
    return {
      supported: this.supported,
      ...(this.reason ? { reason: this.reason } : {}),
      platform: this.platform,
      running,
      ...(running && helper
        ? { pid: helper.pid, ...(helper.started ? { startedAt: helper.started } : {}), ...(helper.beat ? { beatAt: helper.beat } : {}), ...(helper.script !== this.scriptId ? { outdated: true } : {}) }
        : {}),
      userQuit: Number.isFinite(quitAt) && quitAt >= this.since,
      ...(this.lastPublishAt ? { lastPublish: this.lastPublishAt } : {}),
      stateFile: this.stateFile,
    };
  }

  /**
   * Writes tray-state.json (atomically) when what it shows changed; time stamps alone do not
   * count, except that an unchanged state is written again after REFRESH_MS, so that once
   * Antigravity is closed the helper can say how old the last figures are to within that.
   * Returns whether it wrote. Calls are applied in order.
   */
  publish(state: TrayState): Promise<boolean> {
    const next = this.publishing.catch(() => false).then(() => this.doPublish(state));
    this.publishing = next;
    return next;
  }

  private async doPublish(state: TrayState): Promise<boolean> {
    const key = trayStateKey(state);
    if (this.lastKey === undefined) {
      // First publish since ZeroG started: the file may already say the same.
      try {
        const old = JSON.parse(await readFile(this.stateFile, 'utf8')) as TrayState;
        this.lastKey = trayStateKey(old);
        this.lastWriteAt = Date.parse(old.at);
      } catch {
        this.lastKey = null;
      }
    }
    this.lastState = state;
    const at = Date.parse(state.at);
    if (key === this.lastKey && !(at - this.lastWriteAt >= REFRESH_MS)) return false;
    await writeFileAtomic(this.stateFile, `${JSON.stringify(state)}\n`);
    this.lastKey = key;
    this.lastWriteAt = at;
    this.lastPublishAt = state.at;
    if (this.platform === 'linux' && this.supported) await this.writeLinux(state).catch((error: Error) => this.log.warn('tray', `linux menu: ${error.message}`));
    return true;
  }

  // ── internals ─────────────────────────────────────────────────────────

  private async readJson<T>(file: string): Promise<T | null> {
    try {
      const value = JSON.parse(await readFile(file, 'utf8')) as unknown;
      return value && typeof value === 'object' ? (value as T) : null;
    } catch {
      return null;
    }
  }

  private async helper(): Promise<TrayHelperInfo | null> {
    const h = await this.readJson<Partial<TrayHelperInfo>>(this.helperFile);
    if (!h || typeof h.pid !== 'number' || !Number.isInteger(h.pid) || h.pid <= 0) return null;
    return {
      pid: h.pid,
      ...(typeof h.platform === 'string' ? { platform: h.platform } : {}),
      ...(typeof h.script === 'string' ? { script: h.script } : {}),
      ...(typeof h.started === 'string' ? { started: h.started } : {}),
      ...(typeof h.beat === 'string' ? { beat: h.beat } : {}),
    };
  }

  /** The process exists and beat recently: an old helper.json with a reused pid does not count. */
  private live(h: TrayHelperInfo): boolean {
    const beat = Date.parse(h.beat ?? '');
    return Number.isFinite(beat) && this.now() - beat < STALE_MS && this.alive(h.pid);
  }

  /** Only one start at a time, across ZeroG processes too. */
  private async lock(): Promise<boolean> {
    for (let i = 0; i < 2; i++) {
      try {
        const handle = await open(this.lockFile, 'wx');
        await handle.writeFile(String(process.pid));
        await handle.close();
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        const age = await stat(this.lockFile).then((s) => this.now() - s.mtimeMs, () => 0);
        if (age < LOCK_STALE_MS) return false;
        await rm(this.lockFile, { force: true });
      }
    }
    return false;
  }

  private async stopHelper(helper: TrayHelperInfo): Promise<void> {
    await writeFile(this.stopFile, `${JSON.stringify({ at: new Date(this.now()).toISOString() })}\n`);
    await this.waitOrKill(helper);
  }

  private async waitOrKill(helper: TrayHelperInfo): Promise<void> {
    const deadline = Date.now() + this.stopWaitMs;
    while (Date.now() < deadline) {
      if (!this.alive(helper.pid)) return;
      await sleep(200);
    }
    // Ended by force only while its heartbeat is recent: never a process that merely reuses the pid.
    if (this.live(helper)) {
      try {
        this.kill(helper.pid);
        this.log.info('tray', 'tray helper did not quit in time and was ended');
      } catch {
        // already gone
      }
    }
    const now = await this.helper();
    if (now?.pid === helper.pid) await rm(this.helperFile, { force: true });
  }

  private async writeScripts(): Promise<{ file: string; text: string }> {
    await mkdir(this.dir, { recursive: true });
    const labels = this.lastState?.labels ?? DEFAULT_TRAY_LABELS;
    let text: string;
    if (this.platform === 'win32') text = `\ufeff${windowsTrayScript({ dir: this.dir, labels })}`;
    else if (this.platform === 'darwin') text = macTrayScript({ dir: this.dir, root: this.stateDir, labels });
    else {
      text = linuxTrayScript({ dir: this.dir, root: this.stateDir });
      await this.writeLinux(this.lastState);
    }
    await writeFileAtomic(this.scriptFile, text);
    return { file: this.scriptFile, text };
  }

  private async writeLinux(state: TrayState | null): Promise<void> {
    const ring = ringSvg(state?.quota?.lowest ? state.quota.lowest.remaining : null);
    const icon = join(this.dir, ring.name);
    if (!existsSync(icon)) await writeFileAtomic(icon, ring.svg);
    await writeFileAtomic(join(this.dir, LINUX_TEXT_NAME), linuxText(state, { icon, now: this.now() }));
    for (const name of await readdir(this.dir).catch(() => [] as string[])) {
      if (/^ring-.*\.svg$/.test(name) && name !== ring.name) await rm(join(this.dir, name), { force: true }).catch(() => {});
    }
  }

  private async launch(): Promise<void> {
    const script = await this.writeScripts();
    const env = cleanEnv(this.env);
    const cwd = this.dir;
    let file: string;
    let args: string[];
    if (this.platform === 'win32') {
      file = POWERSHELL;
      args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script.file];
    } else if (this.platform === 'darwin') {
      file = '/usr/bin/osascript';
      args = ['-l', 'JavaScript', script.file];
    } else {
      file = '/bin/sh';
      args = [script.file, 'run'];
    }
    if (this.spawnFn) {
      await this.spawnFn(file, args, { cwd, env });
      return;
    }
    if (this.platform === 'win32') {
      // Through Explorer, like the relaunch and switch helpers: out of Antigravity's process tree and environment.
      await startDetachedScript(this.dir, WIN_SCRIPT_NAME.replace(/\.ps1$/, ''), script.text.replace(/^\ufeff/, ''), {});
      return;
    }
    // Its own session (detached), so it is not ended along with Antigravity's processes.
    const child = spawn(file, args, { cwd, env, detached: true, stdio: 'ignore' });
    child.on('error', (error) => this.log.warn('tray', `tray helper: ${error.message}`));
    child.unref();
  }
}
