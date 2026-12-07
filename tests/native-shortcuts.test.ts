import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { restoreShortcuts } from '../src/installer/lib';
import { DEBUG_FLAG, planShortcut, removeLastFlag, ShortcutManager, runPowerShell, zerogAddedFlags } from '../src/native/launch';

/**
 * Real .lnk files and the real PowerShell scripts, but in temporary folders:
 * the user's own Desktop and Start menu are never scanned or changed here.
 */
describe.runIf(process.platform === 'win32')('enhanced-mode shortcuts (Windows)', () => {
  let dir: string;
  let desk: string;
  let menu: string;
  let manager: ShortcutManager;

  const args = async (path: string) => JSON.parse(await runPowerShell("$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json; ConvertTo-Json ([string](New-Object -ComObject WScript.Shell).CreateShortcut($in).Arguments)", path)) as string;

  beforeAll(async () => {
    // Long form: PowerShell reports full user-folder names, tmpdir() may give the 8.3 form.
    dir = await realpath(await mkdtemp(join(tmpdir(), 'zerog-lnk-')));
    desk = join(dir, 'Desktop');
    menu = join(dir, 'Programs');
    await mkdir(desk);
    await mkdir(join(menu, 'Google'), { recursive: true });
    const exe = join(dir, 'app', 'Antigravity.exe');
    await mkdir(join(dir, 'app'));
    await writeFile(exe, '');
    await writeFile(join(dir, 'app', 'Other.exe'), '');
    await runPowerShell(
      `$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json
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
      "$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json; $l = (New-Object -ComObject WScript.Shell).CreateShortcut($in); $l.Arguments = '--profile home'; $l.Save(); '[]'",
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
    await runPowerShell("$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json; $l = (New-Object -ComObject WScript.Shell).CreateShortcut($in); $l.Arguments = ''; $l.Save(); '[]'", join(desk, 'Antigravity.lnk'));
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

describe('shortcut flags: what ZeroG adds, it takes back exactly', () => {
  const proxy = ['--proxy-server=http://127.0.0.1:20001', '--disable-http2'];

  it('removes only the last whole occurrence of a flag', () => {
    expect(removeLastFlag('--remote-debugging-port=0', DEBUG_FLAG)).toBe('');
    expect(removeLastFlag('--profile work --remote-debugging-port=0 --x', DEBUG_FLAG)).toBe('--profile work --x');
    expect(removeLastFlag('--remote-debugging-port=01', DEBUG_FLAG)).toBe('--remote-debugging-port=01');
    expect(removeLastFlag('--disable-http2 --a --disable-http2', '--disable-http2')).toBe('--disable-http2 --a');
    expect(removeLastFlag('--user-data-dir="C:\\My  Data" --disable-http2', '--disable-http2')).toBe('--user-data-dir="C:\\My  Data"');
  });

  it('adds the proxy flags to a shortcut that is already in enhanced mode', () => {
    const entry = { path: 'a.lnk', original: '', backup: null, at: '', added: [DEBUG_FLAG] };
    expect(planShortcut(DEBUG_FLAG, entry, [DEBUG_FLAG, ...proxy])).toEqual({ args: `${DEBUG_FLAG} ${proxy.join(' ')}`, added: [DEBUG_FLAG, ...proxy] });
    // One the user put in enhanced mode by hand gets the proxy flags, and only those count as ZeroG's.
    expect(planShortcut(`--profile w ${DEBUG_FLAG}`, undefined, [DEBUG_FLAG, ...proxy])).toEqual({ args: `--profile w ${DEBUG_FLAG} ${proxy.join(' ')}`, added: proxy });
  });

  it('replaces its own flags when the proxy changes and drops them when it is turned off', () => {
    const entry = { path: 'a.lnk', original: '--profile w', backup: null, at: '', added: [DEBUG_FLAG, ...proxy] };
    const current = `--profile w ${DEBUG_FLAG} ${proxy.join(' ')}`;
    expect(planShortcut(current, entry, [DEBUG_FLAG, '--proxy-server=http://127.0.0.1:20002'])).toEqual({
      args: `--profile w ${DEBUG_FLAG} --proxy-server=http://127.0.0.1:20002`,
      added: [DEBUG_FLAG, '--proxy-server=http://127.0.0.1:20002'],
    });
    expect(planShortcut(current, entry, [DEBUG_FLAG])).toEqual({ args: `--profile w ${DEBUG_FLAG}`, added: [DEBUG_FLAG] });
  });

  it('never doubles a flag the user had, nor overrides their own debugging port', () => {
    expect(planShortcut('--disable-http2', undefined, [DEBUG_FLAG, ...proxy])).toEqual({ args: `--disable-http2 ${DEBUG_FLAG} ${proxy[0]}`, added: [DEBUG_FLAG, proxy[0]] });
    expect(planShortcut('--remote-debugging-port=9222', undefined, [DEBUG_FLAG])).toEqual({ args: '--remote-debugging-port=9222', added: [] });
  });

  it('reads what an older ZeroG added from the arguments it recorded before changing the shortcut', () => {
    const legacy = { path: 'a.lnk', original: '--profile w --disable-http2', backup: null, at: '' };
    expect(zerogAddedFlags(legacy, `--profile w --disable-http2 ${DEBUG_FLAG} --proxy-server=http://127.0.0.1:5555`)).toEqual([DEBUG_FLAG, '--proxy-server=http://127.0.0.1:5555']);
    expect(zerogAddedFlags(undefined, `${DEBUG_FLAG} --proxy-server=http://127.0.0.1:5555`)).toEqual([]);
  });
});

describe.runIf(process.platform === 'win32')('proxy flags on enhanced-mode shortcuts (Windows)', () => {
  let dir: string;
  let desk: string;
  let state: string;
  let extra: string[] = [];
  let manager: ShortcutManager;
  const lnk = (name: string) => join(desk, `${name}.lnk`);
  const args = async (path: string) => JSON.parse(await runPowerShell("$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json; ConvertTo-Json ([string](New-Object -ComObject WScript.Shell).CreateShortcut($in).Arguments)", path)) as string;
  const make = (items: { path: string; args: string }[]) =>
    runPowerShell(
      `$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json
$sh = New-Object -ComObject WScript.Shell
foreach ($x in @($in.items)) { $l = $sh.CreateShortcut($x.path); $l.TargetPath = $in.target; $l.Arguments = $x.args; $l.Save() }
'[]'`,
      { target: join(dir, 'app', 'Antigravity.exe'), items },
    );
  const backups = async () => (await readdir(join(state, 'shortcut-backups')).catch(() => [])).length;

  beforeAll(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'zerog-lnk-proxy-')));
    desk = join(dir, 'Desktop');
    state = join(dir, 'state');
    await mkdir(desk);
    await mkdir(join(dir, 'app'));
    await writeFile(join(dir, 'app', 'Antigravity.exe'), '');
    manager = new ShortcutManager(state, [{ kind: 'desktop', path: desk }], () => ({ args: extra }));
  }, 30_000);
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('adds, updates and removes the proxy flags on shortcuts already in enhanced mode, and restores them exactly', async () => {
    await make([
      { path: lnk('Plain'), args: '' },
      { path: lnk('Profile'), args: '--profile work' },
      { path: lnk('Own'), args: DEBUG_FLAG },
      { path: lnk('Http1'), args: '--disable-http2' },
    ]);
    extra = [];
    await manager.apply();
    expect(await args(lnk('Plain'))).toBe(DEBUG_FLAG);
    expect(await args(lnk('Own'))).toBe(DEBUG_FLAG);
    expect(await backups()).toBe(3);

    // The proxy is turned on after the shortcuts were already in enhanced mode.
    extra = ['--proxy-server=http://127.0.0.1:20001', '--disable-http2'];
    expect((await manager.apply()).filter((r) => r.changed)).toHaveLength(4);
    expect(await args(lnk('Plain'))).toBe(`${DEBUG_FLAG} --proxy-server=http://127.0.0.1:20001 --disable-http2`);
    expect(await args(lnk('Profile'))).toBe(`--profile work ${DEBUG_FLAG} --proxy-server=http://127.0.0.1:20001 --disable-http2`);
    expect(await args(lnk('Own'))).toBe(`${DEBUG_FLAG} --proxy-server=http://127.0.0.1:20001 --disable-http2`);
    expect(await args(lnk('Http1'))).toBe(`--disable-http2 ${DEBUG_FLAG} --proxy-server=http://127.0.0.1:20001`);

    // The relay moved: refresh rewrites only ZeroG's shortcuts, without another backup of those it already had.
    extra = ['--proxy-server=http://127.0.0.1:20002'];
    await make([{ path: lnk('New'), args: '' }]);
    expect((await manager.refresh()).filter((r) => r.changed)).toHaveLength(4);
    expect(await args(lnk('Plain'))).toBe(`${DEBUG_FLAG} --proxy-server=http://127.0.0.1:20002`);
    expect(await args(lnk('Http1'))).toBe(`--disable-http2 ${DEBUG_FLAG} --proxy-server=http://127.0.0.1:20002`);
    expect(await args(lnk('New'))).toBe('');
    expect(await backups()).toBe(4);
    expect(await manager.refresh()).toEqual([]);

    const restored = await manager.restore();
    expect(restored.filter((r) => r.ok && r.changed)).toHaveLength(4);
    expect(await args(lnk('Plain'))).toBe('');
    expect(await args(lnk('Profile'))).toBe('--profile work');
    expect(await args(lnk('Own'))).toBe(DEBUG_FLAG);
    expect(await args(lnk('Http1'))).toBe('--disable-http2');
    expect(await manager.managed()).toEqual([]);
  }, 90_000);

  it('the uninstaller takes back the proxy flags an older ZeroG added, with its own copy of the restore script', async () => {
    await make([{ path: lnk('Old'), args: `--profile work ${DEBUG_FLAG} --proxy-server=http://127.0.0.1:5555 --disable-http2` }]);
    await writeFile(
      join(state, 'shortcuts.json'),
      JSON.stringify({ version: 1, flag: DEBUG_FLAG, declined: false, shortcuts: [{ path: lnk('Old'), original: '--profile work', backup: null, at: '2026-12-01T00:00:00.000Z' }] }),
    );
    // What 0.6.2 left on disk: a script that removed only the debugging flag.
    await writeFile(join(state, 'restore-shortcuts.ps1'), "param([string]$Manifest)\n'[]'\n");
    const res = await restoreShortcuts({ loc: { native: state } as never, log: () => {}, platform: 'win32' });
    expect(res).toEqual({ restored: 1, failed: 0 });
    expect(await args(lnk('Old'))).toBe('--profile work');
  }, 60_000);
});
