import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startDetachedScript } from '../src/native/launch';

const fresh = () => mkdtempSync(join(tmpdir(), 'zerog-detached-'));

/** Stands in for runPowerShell: records the snippet and its input. */
function fakeRun(result: () => Promise<string> = () => Promise.resolve('[123]')) {
  const calls: { script: string; input: { file: string; args: string; cwd: string } }[] = [];
  const run = (script: string, input: unknown) => {
    calls.push({ script, input: input as (typeof calls)[number]['input'] });
    return result();
  };
  return { run, calls };
}

afterEach(() => vi.unstubAllEnvs());

describe('a script that outlives Antigravity', () => {
  it('is started hidden by Start-Process, with no shortcut and no hidden window style on its command line', async () => {
    const dir = fresh();
    const { run, calls } = fakeRun();
    await startDetachedScript(dir, 'account-switch', 'param([string]$Job)\n', { Job: 'C:\\a b\\job.json', Log: 'C:\\a b\\log.txt' }, run);

    expect(readFileSync(join(dir, 'account-switch.ps1'), 'utf8')).toBe('\ufeffparam([string]$Job)\n');
    expect(calls).toHaveLength(1);
    const { script, input } = calls[0]!;
    expect(input.file).toMatch(/powershell(\.exe)?$/i);
    expect(input.cwd).toBe(dir);
    expect(input.args).toBe(`-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${join(dir, 'account-switch.ps1')}" -Job "C:\\a b\\job.json" -Log "C:\\a b\\log.txt"`);
    expect(input.args).not.toMatch(/WindowStyle|Lnk/);
    expect(script).toMatch(/Start-Process -FilePath \$in\.file -ArgumentList \$in\.args -WorkingDirectory \$in\.cwd -WindowStyle Hidden/);
    // Antigravity's and ZeroG's own variables are dropped before the script starts.
    expect(script).toContain("'^(ELECTRON_|ANTIGRAVITY_|ZEROG_|VSCODE_)'");
    expect(readdirSync(dir).filter((f) => /\.lnk$/i.test(f))).toEqual([]);
  });

  it('removes the shortcuts earlier versions left for the same script, and nothing else', async () => {
    const dir = fresh();
    for (const f of ['account-switch-1796902932094.lnk', 'account-switch-1.LNK', 'relaunch-1796902932094.lnk', 'account-switch-x.lnk', 'notes.txt']) writeFileSync(join(dir, f), 'x');
    await startDetachedScript(dir, 'account-switch', '', {}, fakeRun().run);
    expect(readdirSync(dir).sort()).toEqual(['account-switch-x.lnk', 'account-switch.ps1', 'notes.txt', 'relaunch-1796902932094.lnk']);
  });

  it('refuses a value that could split into extra arguments, before writing or starting anything', async () => {
    const dir = fresh();
    for (const bad of ['C:\\a"b', 'C:\\a\nb', 'C:\\a\\']) {
      const { run, calls } = fakeRun();
      await expect(startDetachedScript(dir, 'relaunch', '', { Exe: bad }, run)).rejects.toThrow(/quote, a line break or a trailing backslash/);
      expect(calls).toHaveLength(0);
    }
    expect(existsSync(join(dir, 'relaunch.ps1'))).toBe(false);
  });

  it('passes on a failure to start', async () => {
    const { run } = fakeRun(() => Promise.reject(new Error('PowerShell exited with 1')));
    await expect(startDetachedScript(fresh(), 'relaunch', '', {}, run)).rejects.toThrow(/exited with 1/);
  });

  it.runIf(process.platform === 'win32')('runs the script on Windows after its starter has exited, without our variables', async () => {
    const dir = fresh();
    const out = join(dir, 'out.txt');
    vi.stubEnv('ELECTRON_RUN_AS_NODE', '1');
    await startDetachedScript(dir, 'probe', "param([string]$Out, [string]$Word)\nStart-Sleep -Milliseconds 500\n[IO.File]::WriteAllText($Out, $Word + ' ' + [bool]$env:ELECTRON_RUN_AS_NODE)\n", { Out: out, Word: 'ran' });
    // The starter has returned; the script it started is still to finish.
    expect(existsSync(out)).toBe(false);
    await vi.waitFor(() => expect(existsSync(out)).toBe(true), { timeout: 20_000, interval: 100 });
    await vi.waitFor(() => expect(readFileSync(out, 'utf8')).toBe('ran False'), { timeout: 5_000, interval: 100 });
  });

  it.runIf(process.platform === 'win32')('outlives the Node process whose child started it', async () => {
    const dir = fresh();
    const out = join(dir, 'out.txt');
    // The snippet and input the launcher hands to PowerShell, run from a Node process that exits
    // as soon as PowerShell returns: Node's job object then ends every child it started attached.
    const { run, calls } = fakeRun();
    await startDetachedScript(dir, 'probe', "param([string]$Out)\nStart-Sleep -Seconds 2\n[IO.File]::WriteAllText($Out, 'outlived')\n", { Out: out }, run);
    const { script, input } = calls[0]!;
    const code = `
      const { spawn } = require('node:child_process');
      const encoded = Buffer.from(process.env.ZG_SNIPPET, 'utf16le').toString('base64');
      const c = spawn(process.env.ZG_PS, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, stdio: 'ignore' });
      c.on('close', (status) => process.exit(status));`;
    const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, ZG_PS: input.file, ZG_SNIPPET: script, ZEROG_PS_INPUT: JSON.stringify(input) } });
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(out)).toBe(false);
    await vi.waitFor(() => expect(existsSync(out) && readFileSync(out, 'utf8')).toBe('outlived'), { timeout: 20_000, interval: 100 });
  });
});
