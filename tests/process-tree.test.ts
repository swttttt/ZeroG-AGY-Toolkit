import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { killProcessTree, treeSpawnOptions } from '../src/platform/process-tree';
import { ExternalSubagentManager } from '../src/server/external-agent';
import { createLogger } from '../src/server/logger';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });

function fakeChild(pid?: number) {
  const child = new EventEmitter() as EventEmitter & { pid?: number; exitCode: number | null; signalCode: string | null; kill: ReturnType<typeof vi.fn> };
  child.pid = pid;
  child.exitCode = null;
  child.signalCode = null;
  child.kill = vi.fn();
  return child;
}

function fakeKiller(exitCode: number | 'error') {
  const calls: Array<{ file: string; args: string[] }> = [];
  const spawnFn = ((file: string, args: string[]) => {
    calls.push({ file, args });
    const k = new EventEmitter();
    setImmediate(() => (exitCode === 'error' ? k.emit('error', new Error('ENOENT')) : k.emit('exit', exitCode)));
    return k;
  }) as unknown as typeof spawn;
  return { calls, spawnFn };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('ending a program with everything it started', () => {
  it('starts the program in a group of its own outside Windows', () => {
    expect(treeSpawnOptions('win32')).toEqual({});
    expect(treeSpawnOptions('linux')).toEqual({ detached: true });
    expect(treeSpawnOptions('darwin')).toEqual({ detached: true });
  });

  it('uses taskkill /T /F on Windows, with the arguments as an array', async () => {
    const child = fakeChild(4242);
    const { calls, spawnFn } = fakeKiller(0);
    killProcessTree(child as unknown as ChildProcess, { platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, spawnFn });
    expect(calls).toEqual([{ file: 'C:\\Windows\\System32\\taskkill.exe', args: ['/T', '/F', '/PID', '4242'] }]);
    await new Promise((r) => setImmediate(r));
    expect(child.kill).not.toHaveBeenCalled();
  });

  it('ends the program itself when taskkill cannot', async () => {
    for (const outcome of [128, 'error'] as const) {
      const child = fakeChild(4242);
      killProcessTree(child as unknown as ChildProcess, { platform: 'win32', env: {}, spawnFn: fakeKiller(outcome).spawnFn });
      await vi.waitFor(() => expect(child.kill, String(outcome)).toHaveBeenCalled());
    }
  });

  it('signals the whole group elsewhere, then forces it after a grace period', () => {
    vi.useFakeTimers();
    try {
      const child = fakeChild(777);
      const kill = vi.fn();
      killProcessTree(child as unknown as ChildProcess, { platform: 'linux', kill, graceMs: 10 });
      expect(kill).toHaveBeenCalledWith(-777, 'SIGTERM');
      vi.advanceTimersByTime(10);
      expect(kill).toHaveBeenCalledWith(-777, 'SIGKILL');
      expect(child.kill).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to the program alone when it leads no group, or never started', () => {
    const child = fakeChild(778);
    killProcessTree(child as unknown as ChildProcess, {
      platform: 'darwin',
      kill: () => {
        throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
      },
    });
    expect(child.kill).toHaveBeenCalled();
    const never = fakeChild(undefined);
    killProcessTree(never as unknown as ChildProcess, { platform: 'win32' });
    expect(never.kill).toHaveBeenCalled();
  });

  it('forces the program alone too when it outlives the grace period, unless it has ended', () => {
    const noGroup = () => {
      throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
    };
    // Fake timers: both grace periods have run out once the clock moves, however slow the machine.
    vi.useFakeTimers();
    try {
      const stubborn = fakeChild(779);
      killProcessTree(stubborn as unknown as ChildProcess, { platform: 'linux', kill: noGroup, graceMs: 10 });
      const ended = fakeChild(780);
      killProcessTree(ended as unknown as ChildProcess, { platform: 'linux', kill: noGroup, graceMs: 10 });
      ended.exitCode = 0;
      vi.advanceTimersByTime(10);
      expect(stubborn.kill.mock.calls).toEqual([[], ['SIGKILL']]);
      expect(ended.kill.mock.calls).toEqual([[]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('really ends a grandchild on this system', async () => {
    // A parent that starts a long-running child of its own and prints its pid.
    const script = `const { spawn } = require('node:child_process');
const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
process.stdout.write(String(c.pid) + '\\n');
setInterval(() => {}, 1000);`;
    const parent = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, ...treeSpawnOptions() });
    const grandchild = await new Promise<number>((resolve, reject) => {
      let out = '';
      parent.stdout!.on('data', (d: Buffer) => {
        out += d.toString();
        if (out.includes('\n')) resolve(Number(out.trim()));
      });
      parent.on('error', reject);
    });
    expect(alive(grandchild)).toBe(true);
    const closed = new Promise((r) => parent.on('close', r));
    killProcessTree(parent);
    await closed;
    const deadline = Date.now() + 8000;
    while (alive(grandchild) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    expect(alive(grandchild)).toBe(false);
  }, 15_000);
});

describe('external subagents', () => {
  it('end the whole CLI tree on cancel and on timeout', async () => {
    const spawned: Array<{ file: string; args: string[] }> = [];
    const children: ReturnType<typeof fakeChild>[] = [];
    const spawnFn = ((file: string, args: string[]) => {
      spawned.push({ file, args });
      if (/taskkill/i.test(file)) {
        const k = new EventEmitter();
        setImmediate(() => {
          k.emit('exit', 0);
          const target = children.find((c) => String(c.pid) === args[3]);
          target?.emit('close', 1);
        });
        return k;
      }
      const child = Object.assign(fakeChild(5000 + children.length), { stdin: new PassThrough(), stdout: new EventEmitter(), stderr: new EventEmitter() });
      children.push(child);
      return child;
    }) as unknown as typeof spawn;
    const mgr = new ExternalSubagentManager({
      log: quiet,
      platform: 'win32',
      env: { SystemRoot: 'C:\\Windows', Path: 'C:\\tools' },
      exists: (p) => /gemini\.exe$/i.test(p),
      spawnFn,
    });
    const run = mgr.start({ target: 'gemini', prompt: 'look around' });
    expect(mgr.cancel(run.id)).toBe(true);
    expect(spawned.at(-1)).toEqual({ file: 'C:\\Windows\\System32\\taskkill.exe', args: ['/T', '/F', '/PID', '5000'] });

    const timed = await mgr.run({ target: 'gemini', prompt: 'slow', timeoutMs: 30 });
    expect(timed.status).toBe('error');
    expect(timed.error).toMatch(/timed out/);
    expect(spawned.at(-1)).toEqual({ file: 'C:\\Windows\\System32\\taskkill.exe', args: ['/T', '/F', '/PID', '5001'] });
  });
});
