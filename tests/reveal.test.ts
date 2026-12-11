import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openCommand, openInDefaultApp, openOrReveal, opensAsProgram, revealablePath, revealCommand, revealInFolder } from '../src/server/reveal';

/**
 * "Open in the default app" and "Show in folder" for file links in the window. Nothing is opened
 * here: the program that would be started is recorded by a stand-in.
 */

const FILE = { isFile: true, mode: 0o644 };
const DIR = { isFile: false, mode: 0o755 };

function recorder() {
  const started: { cmd: string; args: string[]; verbatim: boolean }[] = [];
  const spawn = (cmd: string, args: string[], options: { windowsVerbatimArguments: boolean }) => {
    started.push({ cmd, args, verbatim: options.windowsVerbatimArguments });
    return { on: () => undefined, unref: () => undefined };
  };
  return { started, spawn };
}

describe('paths handed to the file manager', () => {
  it('refuses network shares and device paths on every system, before anything touches them', async () => {
    for (const p of ['\\\\attacker.example\\share\\x.txt', '\\\\?\\UNC\\attacker.example\\share\\x.txt', '\\\\.\\pipe\\x', '\\\\?\\C:\\x.txt', '//attacker.example/share/x.txt']) {
      expect(revealablePath(p, 'win32'), p).toBe(false);
      await expect(openOrReveal(p, { platform: 'win32', spawn: recorder().spawn }), p).rejects.toThrow(/network share and device paths/);
      await expect(revealInFolder(p, 'win32'), p).rejects.toThrow(/network share and device paths/);
    }
    expect(revealablePath('//attacker.example/share/x.txt', 'linux')).toBe(false);
    expect(revealablePath('//attacker.example/share/x.txt', 'darwin')).toBe(false);
    await expect(openOrReveal('//attacker.example/share/x.txt', { platform: 'linux', spawn: recorder().spawn })).rejects.toThrow(/network share/);
  });

  it('takes Windows drive paths only, without an alternate data stream', () => {
    expect(revealablePath('C:\\work\\a.txt', 'win32')).toBe(true);
    for (const bad of ['C:\\work\\a.txt:evil.exe', 'C:\\work\\a.exe::$DATA', 'relative\\a.txt', '/home/u/a.txt']) expect(revealablePath(bad, 'win32'), bad).toBe(false);
    expect(revealablePath('/home/u/a.txt', 'linux')).toBe(true);
  });
});

describe('what opening a file would run', () => {
  it('Windows: programs, scripts, installers, shortcuts and files that point elsewhere', () => {
    for (const p of ['setup.exe', 'RUN.BAT', 'a.cmd', 'a.com', 'a.scr', 'a.ps1', 'a.vbs', 'a.js', 'a.wsf', 'a.hta', 'a.msi', 'a.msix', 'a.cpl', 'a.jar', 'a.py', 'a.sh', 'a.lnk', 'a.url', 'a.scf', 'a.library-ms', 'a.settingcontent-ms', 'a.reg', 'a.chm', 'a.rdp']) {
      expect(opensAsProgram(`C:\\work\\${p}`, FILE, 'win32', {}), p).toBe(true);
    }
    // Windows drops trailing dots and spaces from a name: "evil.exe." is evil.exe.
    expect(opensAsProgram('C:\\work\\evil.exe.', FILE, 'win32', {})).toBe(true);
    expect(opensAsProgram('C:\\work\\evil.exe . .', FILE, 'win32', {})).toBe(true);
    expect(opensAsProgram('C:\\work\\report.pdf.exe', FILE, 'win32', {})).toBe(true);
    // What PATHEXT adds on this computer counts too.
    expect(opensAsProgram('C:\\work\\a.foo', FILE, 'win32', { PATHEXT: '.COM;.EXE;.FOO' })).toBe(true);
    expect(opensAsProgram('C:\\work\\a.foo', FILE, 'win32', {})).toBe(false);
    for (const p of ['a.ts', 'a.md', 'a.txt', 'a.json', 'a.pdf', 'a.png', 'a.csv', 'a.docx', 'a.html', 'Makefile', 'src']) {
      expect(opensAsProgram(`C:\\work\\${p}`, FILE, 'win32', {}), p).toBe(false);
    }
  });

  it('macOS: app bundles, installers, Terminal and Python scripts, locations, and Unix executables', () => {
    expect(opensAsProgram('/Applications/Calculator.app', DIR, 'darwin', {})).toBe(true);
    expect(opensAsProgram('/Users/me/Foo.app/', DIR, 'darwin', {})).toBe(true);
    for (const p of ['run.command', 'run.tool', 'a.terminal', 'a.sh', 'a.zsh', 'a.py', 'a.pkg', 'a.jar', 'a.prefPane', 'a.workflow', 'a.webloc', 'a.fileloc', 'a.smbloc', 'a.exe']) {
      expect(opensAsProgram(`/Users/me/${p}`, FILE, 'darwin', {}), p).toBe(true);
    }
    expect(opensAsProgram('/Users/me/tool', { isFile: true, mode: 0o755 }, 'darwin', {})).toBe(true);
    for (const p of ['a.ts', 'a.js', 'a.md', 'a.pdf', 'a.json']) expect(opensAsProgram(`/Users/me/${p}`, FILE, 'darwin', {}), p).toBe(false);
    // A folder's x bit only lets it be listed.
    expect(opensAsProgram('/Users/me/src', DIR, 'darwin', {})).toBe(false);
  });

  it('Linux: launchers, packages, scripts, Windows programs (Wine) and anything with an executable bit', () => {
    for (const p of ['a.desktop', 'a.AppImage', 'a.run', 'a.sh', 'a.deb', 'a.rpm', 'a.flatpakref', 'a.jar', 'a.exe', 'a.lnk']) {
      expect(opensAsProgram(`/home/u/${p}`, FILE, 'linux', {}), p).toBe(true);
    }
    expect(opensAsProgram('/home/u/build', { isFile: true, mode: 0o700 }, 'linux', {})).toBe(true);
    expect(opensAsProgram('/home/u/notes.txt', { isFile: true, mode: 0o664 }, 'linux', {})).toBe(false);
    expect(opensAsProgram('/home/u/a.py', FILE, 'linux', {})).toBe(false);
    expect(opensAsProgram('/home/u/src', DIR, 'linux', {})).toBe(false);
  });
});

describe('opening a file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zerog-open-'));
  const doc = join(dir, 'notes.txt');
  const exe = join(dir, 'tool.exe');
  const script = join(dir, 'build.sh');
  writeFileSync(doc, 'notes');
  writeFileSync(exe, '');
  writeFileSync(script, 'echo hi\n');
  mkdirSync(join(dir, 'folder'));

  it('opens a document in the default app', async () => {
    const { started, spawn } = recorder();
    expect(await openOrReveal(doc, { spawn, env: {} })).toBe('opened');
    expect(started).toEqual([{ ...openCommand(doc), verbatim: false }]);
  });

  it('shows a program or a script in its folder instead, and says so', async () => {
    for (const file of [exe, script]) {
      const { started, spawn } = recorder();
      expect(await openOrReveal(file, { spawn, env: {} }), file).toBe('revealed');
      const reveal = revealCommand(file, false);
      expect(started, file).toEqual([{ cmd: reveal.cmd, args: reveal.args, verbatim: reveal.verbatim }]);
    }
  });

  it('opens a folder as a folder', async () => {
    const { started, spawn } = recorder();
    expect(await openOrReveal(join(dir, 'folder'), { spawn, env: {} })).toBe('opened');
    expect(started[0]!.args).toEqual(openCommand(join(dir, 'folder')).args);
  });

  it.skipIf(process.platform === 'win32')('looks at what a link points to, and at the executable bit', async () => {
    const link = join(dir, 'readme.md');
    symlinkSync(exe, link);
    const plain = join(dir, 'runme');
    writeFileSync(plain, '#!/bin/sh\n');
    chmodSync(plain, 0o755);
    for (const file of [link, plain]) {
      const { started, spawn } = recorder();
      expect(await openOrReveal(file, { spawn, env: {} }), file).toBe('revealed');
      expect(started[0]!.args).toEqual(revealCommand(file, false).args);
    }
  });

  it('says when the file is gone, and starts nothing', async () => {
    const { started, spawn } = recorder();
    expect(await openOrReveal(join(dir, 'gone.txt'), { spawn })).toBe('missing');
    expect(await openInDefaultApp(join(dir, 'gone.txt'))).toBe('missing');
    expect(started).toEqual([]);
  });
});
