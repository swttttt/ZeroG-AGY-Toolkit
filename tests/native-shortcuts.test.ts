import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { restoreShortcuts } from '../src/installer/lib';
import { ShortcutManager, runPowerShell } from '../src/native/launch';

/**
 * Real .lnk files and the real PowerShell scripts, but in temporary folders:
 * the user's own Desktop and Start menu are never scanned or changed here.
 */
describe.runIf(process.platform === 'win32')('enhanced-mode shortcuts (Windows)', () => {
  let dir: string;
  let desk: string;
  let menu: string;
  let manager: ShortcutManager;

  const args = async (path: string) => JSON.parse(await runPowerShell("$in = $env:ORBITX_PS_INPUT | ConvertFrom-Json; ConvertTo-Json ([string](New-Object -ComObject WScript.Shell).CreateShortcut($in).Arguments)", path)) as string;

  beforeAll(async () => {
    // Long form: PowerShell reports full user-folder names, tmpdir() may give the 8.3 form.
    dir = await realpath(await mkdtemp(join(tmpdir(), 'orbitx-lnk-')));
    desk = join(dir, 'Desktop');
    menu = join(dir, 'Programs');
    await mkdir(desk);
    await mkdir(join(menu, 'Google'), { recursive: true });
    const exe = join(dir, 'app', 'Antigravity.exe');
    await mkdir(join(dir, 'app'));
    await writeFile(exe, '');
    await writeFile(join(dir, 'app', 'Other.exe'), '');
    await runPowerShell(
      `$in = $env:ORBITX_PS_INPUT | ConvertFrom-Json
$sh = New-Object -ComObject WScript.Shell
foreach ($x in $in) { $l = $sh.CreateShortcut($x.path); $l.TargetPath = $x.target; $l.Arguments = $x.args; $l.Save() }
'[]'`,
      [
        { path: join(desk, 'Antigravity.lnk'), target: exe, args: '' },
        { path: join(menu, 'Google', 'Antigravity.lnk'), target: exe, args: '--profile work' },
        { path: join(desk, 'Other.lnk'), target: join(dir, 'app', 'Other.exe'), args: '' },
      ],
    );
    manager = new ShortcutManager(join(dir, 'state'), [
      { kind: 'desktop', path: desk },
      { kind: 'start-menu', path: menu },
    ]);
  }, 30_000);

  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('finds only Antigravity shortcuts, in nested folders too', async () => {
    const list = await manager.list(0);
    expect(list.map((s) => [s.kind, s.path, s.enhanced]).sort()).toEqual(
      [
        ['desktop', join(desk, 'Antigravity.lnk'), false],
        ['start-menu', join(menu, 'Google', 'Antigravity.lnk'), false],
      ].sort(),
    );
  }, 30_000);

  it('adds the flag with a backup, keeps other arguments, and restores exactly', async () => {
    const applied = await manager.apply();
    expect(applied.filter((r) => r.ok && r.changed)).toHaveLength(2);
    expect(await args(join(desk, 'Antigravity.lnk'))).toBe('--remote-debugging-port=0');
    expect(await args(join(menu, 'Google', 'Antigravity.lnk'))).toBe('--profile work --remote-debugging-port=0');
    expect(await args(join(desk, 'Other.lnk'))).toBe('');
    expect((await manager.list(0)).every((s) => s.enhanced)).toBe(true);

    const manifest = JSON.parse(await readFile(join(dir, 'state', 'shortcuts.json'), 'utf8')) as { shortcuts: { path: string; original: string; backup: string }[] };
    expect(manifest.shortcuts.map((m) => m.original).sort()).toEqual(['', '--profile work']);
    for (const m of manifest.shortcuts) expect(existsSync(m.backup)).toBe(true);
    // The uninstaller's restore script is in place before anything changed.
    expect(existsSync(join(dir, 'state', 'restore-shortcuts.ps1'))).toBe(true);

    // Nothing left to change: a second apply is a no-op.
    expect(await manager.apply()).toEqual([]);

    const restored = await manager.restore();
    expect(restored.filter((r) => r.ok && r.changed)).toHaveLength(2);
    expect(await args(join(desk, 'Antigravity.lnk'))).toBe('');
    expect(await args(join(menu, 'Google', 'Antigravity.lnk'))).toBe('--profile work');
    expect(await manager.managed()).toEqual([]);
    expect((await readdir(join(dir, 'state', 'shortcut-backups'))).length).toBe(2);
  }, 60_000);

  it('restore leaves a shortcut alone when the user already removed the flag', async () => {
    await manager.apply();
    await runPowerShell(
      "$in = $env:ORBITX_PS_INPUT | ConvertFrom-Json; $l = (New-Object -ComObject WScript.Shell).CreateShortcut($in); $l.Arguments = '--profile home'; $l.Save(); '[]'",
      join(menu, 'Google', 'Antigravity.lnk'),
    );
    const restored = await manager.restore();
    expect(restored.find((r) => r.path.endsWith(join('Google', 'Antigravity.lnk')))).toMatchObject({ ok: true, changed: false });
    expect(await args(join(menu, 'Google', 'Antigravity.lnk'))).toBe('--profile home');
    expect(await args(join(desk, 'Antigravity.lnk'))).toBe('');
  }, 60_000);

  it('after the user restored, automatic upkeep leaves the shortcuts alone until they opt in again', async () => {
    expect(await manager.declined()).toBe(true);
    expect(await manager.ensure()).toEqual([]);
    expect(await args(join(desk, 'Antigravity.lnk'))).toBe('');
    // Opting in again (the "use enhanced mode" button) turns the upkeep back on.
    expect((await manager.apply()).filter((r) => r.changed)).toHaveLength(2);
    expect(await manager.declined()).toBe(false);
    // An Antigravity update recreates a shortcut without the flag: upkeep puts it back.
    await runPowerShell("$in = $env:ORBITX_PS_INPUT | ConvertFrom-Json; $l = (New-Object -ComObject WScript.Shell).CreateShortcut($in); $l.Arguments = ''; $l.Save(); '[]'", join(desk, 'Antigravity.lnk'));
    expect((await manager.ensure()).filter((r) => r.changed).map((r) => r.path)).toEqual([join(desk, 'Antigravity.lnk')]);
    expect(await args(join(desk, 'Antigravity.lnk'))).toBe('--remote-debugging-port=0');
    await manager.restore();
  }, 60_000);

  it('the uninstaller restores them with the standalone script', async () => {
    await manager.apply();
    expect(await args(join(menu, 'Google', 'Antigravity.lnk'))).toContain('--remote-debugging-port=0');
    const lines: string[] = [];
    const res = await restoreShortcuts({ loc: { native: join(dir, 'state') } as never, log: (l: string) => lines.push(l) });
    expect(res).toEqual({ restored: 2, failed: 0 });
    expect(await args(join(desk, 'Antigravity.lnk'))).toBe('');
    expect(await args(join(menu, 'Google', 'Antigravity.lnk'))).toBe('--profile home');
    expect(lines.join('\n')).toContain('restored: 2');
  }, 60_000);
});
