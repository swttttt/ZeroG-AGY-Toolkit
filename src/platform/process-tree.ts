import { spawn, type ChildProcess } from 'node:child_process';
import { win32 } from 'node:path';

/**
 * Ending a program together with everything it started. An agent CLI is often a wrapper (a .cmd,
 * a Node launcher) around the real program, which starts its own tools in turn; killing only the
 * process ZeroG started leaves the rest running, still working on the user's files.
 *
 *   treeSpawnOptions()  → spawn options that let killProcessTree reach the children later
 *   killProcessTree()   → ends the program and its children
 */

export interface ProcessTreeOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  /** Tests: stand-ins for starting taskkill and for signalling a process group. */
  spawnFn?: typeof spawn;
  kill?: (pid: number, signal: NodeJS.Signals) => void;
  /** How long a program has to end on SIGTERM before it and its group get SIGKILL. */
  graceMs?: number;
}

/**
 * On macOS and Linux the program leads a process group of its own, so one signal reaches every
 * process it starts. On Windows there are no groups: taskkill follows parent ids instead.
 */
export function treeSpawnOptions(platform: NodeJS.Platform = process.platform): { detached?: true } {
  return platform === 'win32' ? {} : { detached: true };
}

const running = (child: ChildProcess) => (child.exitCode ?? null) === null && (child.signalCode ?? null) === null;

/** Ends `child` and the processes it started; started with treeSpawnOptions() for the latter. */
export function killProcessTree(child: ChildProcess, opts: ProcessTreeOptions = {}): void {
  const platform = opts.platform ?? process.platform;
  const pid = child.pid;
  if (!pid) {
    child.kill();
    return;
  }
  if (platform === 'win32') {
    // Parent ids are gone once the program has ended, so its children can no longer be found.
    if (!running(child)) return;
    const env = opts.env ?? process.env;
    const taskkill = win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'taskkill.exe');
    try {
      const killer = (opts.spawnFn ?? spawn)(taskkill, ['/T', '/F', '/PID', String(pid)], { windowsHide: true, stdio: 'ignore' });
      // Not started or refused: at least the program itself ends.
      killer.on('error', () => child.kill());
      killer.on('exit', (code) => {
        if (code !== 0 && running(child)) child.kill();
      });
    } catch {
      child.kill();
    }
    return;
  }
  const kill = opts.kill ?? ((p: number, s: NodeJS.Signals) => process.kill(p, s));
  try {
    kill(-pid, 'SIGTERM');
  } catch {
    // Not a group leader (started without treeSpawnOptions) or already gone: the program alone,
    // forced as well when it is still there after the grace period.
    child.kill();
    const timer = setTimeout(() => {
      if (running(child)) child.kill('SIGKILL');
    }, opts.graceMs ?? 5000);
    timer.unref?.();
    return;
  }
  // A program that ignores SIGTERM (or a child of it that does) still ends.
  const timer = setTimeout(() => {
    try {
      kill(-pid, 'SIGKILL');
    } catch {
      // Every process in the group has ended.
    }
  }, opts.graceMs ?? 5000);
  timer.unref?.();
}
