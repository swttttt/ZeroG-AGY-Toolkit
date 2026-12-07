import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { locations, removeLinuxLauncher, removeMacLauncher } from '../src/installer/lib';
import {
  appleScriptString,
  DEBUG_FLAG,
  findAntigravityApp,
  lastRelaunch,
  launcherScript,
  LINUX_DESKTOP_MARK,
  LINUX_RELAUNCH_SCRIPT,
  linuxDesktopEntry,
  LinuxLauncher,
  MAC_LAUNCHER_MARK,
  MAC_LAUNCHER_NAME,
  MAC_RELAUNCH_SCRIPT,
  macAppBundle,
  MacLauncher,
  relaunchEnhanced,
  relaunchLinux,
  relaunchMac,
  type CommandRunner,
} from '../src/native/launch';
import { MacAutoRelaunch } from '../src/native/auto';
import { createLogger } from '../src/server/logger';
import { ActionLog } from '../src/server/store/actions';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeAction } from '../src/shared/api';

/**
 * macOS launch support, run on any platform: the system tools (osacompile, plutil, open) are
 * stand-ins that record their arguments and touch only a temporary home folder.
 */

const APP = '/Applications/Antigravity.app';

describe('macOS: finding Antigravity.app', () => {
  it('takes the outermost .app of a path, not a helper app inside it', () => {
    expect(macAppBundle(`${APP}/Contents/MacOS/Electron`)).toBe(APP);
    expect(macAppBundle(`${APP}/Contents/Frameworks/Antigravity Helper (Renderer).app/Contents/MacOS/x`)).toBe(APP);
    expect(macAppBundle(APP)).toBe(APP);
    expect(macAppBundle('/usr/local/bin/node')).toBeNull();
  });

  it('prefers an explicit path, then the bundle it runs from, then the Applications folders', async () => {
    const none = () => false;
    expect(await findAntigravityApp({ ZEROG_ANTIGRAVITY_APP: '/x/Y.app' }, '/Users/u', none, '/usr/bin/node')).toBe('/x/Y.app');
    expect(await findAntigravityApp({}, '/Users/u', none, '/Volumes/Apps/Antigravity.app/Contents/MacOS/Electron')).toBe('/Volumes/Apps/Antigravity.app');
    // Another app's bundle (an editor running the tests, say) is not Antigravity.
    expect(await findAntigravityApp({}, '/Users/u', none, '/Applications/Other.app/Contents/MacOS/Other')).toBeNull();
    expect(await findAntigravityApp({}, '/Users/u', (p) => p === APP, '/usr/bin/node')).toBe(APP);
    expect(await findAntigravityApp({}, '/Users/u', (p) => p === join('/Users/u', 'Applications', 'Antigravity.app'), '/usr/bin/node')).toBe(join('/Users/u', 'Applications', 'Antigravity.app'));
  });
});

describe('macOS: the launcher script', () => {
  it('quotes the app path as an AppleScript string and passes only the flag', () => {
    expect(appleScriptString('a "b" \\c')).toBe('"a \\"b\\" \\\\c"');
    const lines = launcherScript('/Applications/My "Anti" gravity.app');
    expect(lines.join('\n')).toContain('quoted form of "/Applications/My \\"Anti\\" gravity.app"');
    expect(lines.at(-1)).toContain(`--args ${DEBUG_FLAG}`);
    expect(lines.every((l) => !/[\r\n]/.test(l))).toBe(true);
  });

  it('the relaunch helper is a plain sh script with LF line endings that never kills processes', () => {
    expect(MAC_RELAUNCH_SCRIPT.startsWith('#!/bin/sh\n')).toBe(true);
    expect(MAC_RELAUNCH_SCRIPT).not.toContain('\r');
    expect(MAC_RELAUNCH_SCRIPT).not.toMatch(/\bkill(all)?\b|pkill/);
    // Quits the way the user would, and opens the app again only once it is gone.
    expect(MAC_RELAUNCH_SCRIPT).toContain('to quit');
    expect(MAC_RELAUNCH_SCRIPT).toMatch(/if running; then log "aborted/);
  });
});

describe('macOS: the "Antigravity (ZeroG)" launcher', () => {
  let home: string;
  let app: string;
  let calls: { file: string; args: string[] }[];
  let icon: string;
  let failCompile: boolean;

  const run: CommandRunner = async (file, args) => {
    calls.push({ file, args });
    if (file === '/usr/bin/osacompile') {
      if (failCompile) throw new Error('osacompile: syntax error');
      const out = args[args.indexOf('-o') + 1]!;
      await mkdir(join(out, 'Contents', 'Resources'), { recursive: true });
      await writeFile(join(out, 'Contents', 'Resources', 'applet.icns'), 'default icon');
      return '';
    }
    if (file === '/usr/bin/plutil') {
      const key = args[1];
      if (key === 'CFBundleIconFile') return `${icon}\n`;
      if (key === 'CFBundleIdentifier') return 'com.google.antigravity\n';
    }
    throw new Error(`unexpected command ${file}`);
  };

  const launcher = (found: string | null = app) => new MacLauncher({ home, run, findApp: async () => found });
  const target = () => join(home, 'Applications', MAC_LAUNCHER_NAME);

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'zerog-mac-'));
    app = join(home, 'Apps', 'Antigravity.app');
    await mkdir(join(app, 'Contents', 'Resources'), { recursive: true });
    await writeFile(join(app, 'Contents', 'Resources', 'Antigravity.icns'), 'antigravity icon');
    calls = [];
    icon = 'Antigravity';
    failCompile = false;
  });
  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it('is listed as not created until the user asks, and is never created on its own', async () => {
    const l = launcher();
    expect(await l.list()).toEqual([{ path: target(), kind: 'launcher', target: app, arguments: DEBUG_FLAG, enhanced: false }]);
    expect(await l.ensure()).toEqual([]);
    expect(await l.managed()).toEqual([]);
    expect(existsSync(target())).toBe(false);
    expect(calls).toEqual([]);
  });

  it('creates the launcher with Antigravity’s icon and a ZeroG marker, then lists it as ZeroG’s', async () => {
    const l = launcher();
    expect(await l.apply()).toEqual([{ path: target(), ok: true, changed: true }]);
    const compile = calls.find((c) => c.file === '/usr/bin/osacompile')!;
    expect(compile.args.filter((a, i) => compile.args[i - 1] === '-e')).toEqual(launcherScript(app));
    expect(await readFile(join(target(), 'Contents', 'Resources', 'applet.icns'), 'utf8')).toBe('antigravity icon');
    const mark = JSON.parse(await readFile(join(target(), 'Contents', 'Resources', MAC_LAUNCHER_MARK), 'utf8'));
    expect(mark).toMatchObject({ by: 'ZeroG-AGY Toolkit', app, flag: DEBUG_FLAG });
    expect((await l.list())[0]!.enhanced).toBe(true);
    expect(await l.managed()).toHaveLength(1);
    // Built beside the final place and renamed in: nothing else is left in ~/Applications.
    expect(await readdir(join(home, 'Applications'))).toEqual([MAC_LAUNCHER_NAME]);
    // Antigravity's own app is only read.
    expect(await readdir(join(app, 'Contents', 'Resources'))).toEqual(['Antigravity.icns']);
  });

  it('still creates the launcher when the icon cannot be used, and says so', async () => {
    icon = 'Missing.icns';
    expect(await launcher().apply()).toEqual([{ path: target(), ok: true, changed: true, note: 'icon' }]);
    expect(await readFile(join(target(), 'Contents', 'Resources', 'applet.icns'), 'utf8')).toBe('default icon');
    // An icon name that tries to leave the Resources folder is not followed.
    await launcher().restore();
    icon = '../../../../secret';
    expect((await launcher().apply())[0]!.note).toBe('icon');
  });

  it('a failed build leaves nothing behind', async () => {
    failCompile = true;
    const [r] = await launcher().apply();
    expect(r).toMatchObject({ ok: false, changed: false, error: 'osacompile: syntax error' });
    expect(await readdir(join(home, 'Applications'))).toEqual([]);
  });

  it('never replaces or removes an app of the same name that ZeroG did not make', async () => {
    await mkdir(join(target(), 'Contents'), { recursive: true });
    await writeFile(join(target(), 'Contents', 'Info.plist'), 'theirs');
    const l = launcher();
    await expect(l.apply()).rejects.toThrow(/not made by ZeroG/);
    expect(await l.restore()).toEqual([{ path: target(), ok: false, changed: false, error: 'not made by ZeroG; left alone' }]);
    expect(await readFile(join(target(), 'Contents', 'Info.plist'), 'utf8')).toBe('theirs');
  });

  it('re-creating replaces ZeroG’s own launcher, and restore deletes only it', async () => {
    const l = launcher();
    await l.apply();
    expect((await l.apply())[0]!.ok).toBe(true);
    expect(await l.restore()).toEqual([{ path: target(), ok: true, changed: true }]);
    expect(existsSync(target())).toBe(false);
    expect(await l.restore()).toEqual([]);
    expect(existsSync(app)).toBe(true);
  });

  it('refuses to create a launcher when Antigravity.app is not found', async () => {
    await expect(launcher(null).apply()).rejects.toThrow(/Antigravity\.app was not found/);
    expect(existsSync(join(home, 'Applications'))).toBe(false);
  });

  it('refresh rebuilds ZeroG’s launcher only when its flags changed, and never makes one', async () => {
    let extra: string[] = [];
    const l = new MacLauncher({ home, run, findApp: async () => app, extraFlags: () => ({ args: extra }) });
    expect(await l.refresh()).toEqual([]);
    expect(existsSync(target())).toBe(false);
    await l.apply();
    const compiles = () => calls.filter((c) => c.file === '/usr/bin/osacompile');
    expect(compiles()).toHaveLength(1);
    expect(await l.refresh()).toEqual([]);
    expect(compiles()).toHaveLength(1);

    extra = ['--proxy-server=http://127.0.0.1:20002'];
    expect(await l.refresh()).toEqual([{ path: target(), ok: true, changed: true }]);
    expect(compiles()).toHaveLength(2);
    expect(compiles()[1]!.args.join(' ')).toContain(`--args ${DEBUG_FLAG} --proxy-server=http://127.0.0.1:20002`);
    const mark = JSON.parse(await readFile(join(target(), 'Contents', 'Resources', MAC_LAUNCHER_MARK), 'utf8'));
    expect(mark).toMatchObject({ args: [DEBUG_FLAG, '--proxy-server=http://127.0.0.1:20002'], forceHttp1: false });
    expect(await l.refresh()).toEqual([]);
  });

  it('refresh rebuilds a launcher an older ZeroG made, whose marker does not say which flags it has', async () => {
    const l = new MacLauncher({ home, run, findApp: async () => app, extraFlags: () => ({ args: [] }) });
    await l.apply();
    const markFile = join(target(), 'Contents', 'Resources', MAC_LAUNCHER_MARK);
    await writeFile(markFile, JSON.stringify({ by: 'ZeroG-AGY Toolkit', app, flag: DEBUG_FLAG, at: '2026-12-01T00:00:00.000Z' }));
    expect(await l.refresh()).toEqual([{ path: target(), ok: true, changed: true }]);
    expect(JSON.parse(await readFile(markFile, 'utf8'))).toMatchObject({ args: [DEBUG_FLAG] });
  });

  it('the uninstaller removes ZeroG’s launcher and leaves anyone else’s', async () => {
    const loc = locations({ ZEROG_GEMINI_DIR: join(home, '.gemini') }, home);
    expect(loc.launcher).toBe(target());
    const log = () => {};
    await launcher().apply();
    expect(await removeMacLauncher({ loc, log, platform: 'win32' })).toBe(false);
    expect(existsSync(target())).toBe(true);
    expect(await removeMacLauncher({ loc, log, platform: 'darwin' })).toBe(true);
    expect(existsSync(target())).toBe(false);
    await mkdir(join(target(), 'Contents'), { recursive: true });
    expect(await removeMacLauncher({ loc, log, platform: 'darwin' })).toBe(false);
    expect(existsSync(target())).toBe(true);
  });
});

describe('macOS: relaunch', () => {
  let state: string;
  beforeEach(async () => {
    state = await mkdtemp(join(tmpdir(), 'zerog-relaunch-'));
  });
  afterEach(async () => {
    await rm(state, { recursive: true, force: true });
  });

  it('starts the helper detached through /bin/sh with the app, its bundle id and a clean environment', async () => {
    const spawned: { file: string; args: string[]; opts: { detached?: boolean; env?: NodeJS.ProcessEnv } }[] = [];
    const spawnFn = ((file: string, args: string[], opts: { detached?: boolean; env?: NodeJS.ProcessEnv }) => {
      spawned.push({ file, args, opts });
      return { unref() {} };
    }) as unknown as typeof import('node:child_process').spawn;
    const run: CommandRunner = async (file, args) => {
      expect(file).toBe('/usr/bin/plutil');
      expect(args.at(-1)).toBe(join(APP, 'Contents', 'Info.plist'));
      return 'com.google.antigravity\n';
    };
    process.env.ELECTRON_RUN_AS_NODE = '1';
    try {
      await relaunchMac(APP, state, { run, spawnFn });
    } finally {
      delete process.env.ELECTRON_RUN_AS_NODE;
    }
    expect(spawned).toHaveLength(1);
    const [s] = spawned;
    const script = join(state, 'relaunch.sh');
    expect(s!.file).toBe('/bin/sh');
    expect(s!.args).toEqual([script, join(state, 'relaunch.log'), APP, 'com.google.antigravity', 'Antigravity', DEBUG_FLAG]);
    expect(s!.opts.detached).toBe(true);
    expect(s!.opts.env?.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(await readFile(script, 'utf8')).toBe(MAC_RELAUNCH_SCRIPT);
  });

  it('falls back to the app name when the bundle id cannot be read, and refuses odd paths', async () => {
    const args: string[][] = [];
    const spawnFn = ((_: string, a: string[]) => (args.push(a), { unref() {} })) as unknown as typeof import('node:child_process').spawn;
    await relaunchMac(APP, state, { run: async () => Promise.reject(new Error('no plutil')), spawnFn });
    expect(args[0]!.slice(3, 5)).toEqual(['', 'Antigravity']);
    await expect(relaunchMac('/Applications/A\nB.app', state, { spawnFn })).rejects.toThrow(/line break/);
  });

  it('reads the helper’s log in the same format as on Windows', async () => {
    await writeFile(join(state, 'relaunch.log'), '2026-12-06T10:00:00Z start\n2026-12-06T10:00:01Z asked Antigravity to quit\n2026-12-06T10:00:04Z launched\n');
    expect(await lastRelaunch(state)).toEqual({ at: '2026-12-06T10:00:04Z', line: 'launched' });
  });

  it('is not offered on other systems', async () => {
    await expect(relaunchEnhanced('/opt/antigravity', state, 'freebsd')).rejects.toThrow(/Windows, macOS and Linux/);
  });

  it('passes proxy flags and HTTP/1.1 env into macOS relaunch and launcher script', async () => {
    const spawned: { args: string[]; env?: NodeJS.ProcessEnv }[] = [];
    const spawnFn = ((_: string, args: string[], opts: { env?: NodeJS.ProcessEnv }) => {
      spawned.push({ args, env: opts.env });
      return { unref() {} };
    }) as unknown as typeof import('node:child_process').spawn;
    await relaunchMac(APP, state, {
      run: async () => 'com.google.antigravity\n',
      spawnFn,
      extraArgs: ['--proxy-server=http://127.0.0.1:7890', '--disable-http2'],
      extraEnv: { GODEBUG: 'http2client=0' },
    });
    expect(spawned[0]!.args.slice(-3)).toEqual([DEBUG_FLAG, '--proxy-server=http://127.0.0.1:7890', '--disable-http2']);
    expect(spawned[0]!.env?.GODEBUG).toBe('http2client=0');

    const lines = launcherScript(APP, ['--proxy-server=http://127.0.0.1:7890', '--disable-http2'], true);
    expect(lines.join('\n')).toContain('GODEBUG=http2client=0 /usr/bin/open -a ');
    expect(lines.join('\n')).toContain('--proxy-server=http://127.0.0.1:7890 --disable-http2');
  });

  it('supports Linux relaunch and XDG .desktop launcher creation/removal', async () => {
    const spawned: { file: string; args: string[]; env?: NodeJS.ProcessEnv }[] = [];
    const spawnFn = ((file: string, args: string[], opts: { env?: NodeJS.ProcessEnv }) => {
      spawned.push({ file, args, env: opts.env });
      return { unref() {} };
    }) as unknown as typeof import('node:child_process').spawn;
    await relaunchLinux('/usr/bin/antigravity', state, {
      spawnFn,
      extraArgs: ['--proxy-server=socks5://127.0.0.1:10808'],
      extraEnv: { GODEBUG: 'http2client=0' },
    });
    expect(spawned[0]!.file).toBe('/bin/sh');
    expect(spawned[0]!.args.slice(2)).toEqual(['/usr/bin/antigravity', DEBUG_FLAG, '--proxy-server=socks5://127.0.0.1:10808']);
    expect(spawned[0]!.env?.GODEBUG).toBe('http2client=0');
    expect(await readFile(join(state, 'relaunch.sh'), 'utf8')).toBe(LINUX_RELAUNCH_SCRIPT);

    const desktop = linuxDesktopEntry('/usr/bin/antigravity', ['--proxy-server=http://127.0.0.1:7890', '--disable-http2'], true);
    expect(desktop).toContain(LINUX_DESKTOP_MARK);
    expect(desktop).toContain('Exec=env GODEBUG=http2client=0 "/usr/bin/antigravity" --remote-debugging-port=0 --proxy-server=http://127.0.0.1:7890 --disable-http2 %U');

    const launcher = new LinuxLauncher({
      env: { XDG_DATA_HOME: state },
      findExe: async () => '/usr/bin/antigravity',
      extraFlags: () => ({ args: ['--proxy-server=http://127.0.0.1:7890'], forceHttp1: true }),
    });
    expect((await launcher.list())[0]!.enhanced).toBe(false);
    const applied = await launcher.apply();
    expect(applied[0]!.ok).toBe(true);
    expect((await launcher.list())[0]!.enhanced).toBe(true);
    expect(await readFile(launcher.path, 'utf8')).toContain('--proxy-server=http://127.0.0.1:7890');
    const restored = await launcher.restore();
    expect(restored[0]!.ok).toBe(true);
    expect((await launcher.list())[0]!.enhanced).toBe(false);
  });

  it('refresh rewrites ZeroG’s .desktop launcher to the current flags and leaves anyone else’s', async () => {
    let extra = ['--proxy-server=http://127.0.0.1:20001'];
    const launcher = new LinuxLauncher({ env: { XDG_DATA_HOME: state }, findExe: async () => '/usr/bin/antigravity', extraFlags: () => ({ args: extra }) });
    expect(await launcher.refresh()).toEqual([]);
    expect(existsSync(launcher.path)).toBe(false);
    await launcher.apply();
    expect(await launcher.refresh()).toEqual([]);
    extra = ['--proxy-server=http://127.0.0.1:20002'];
    expect(await launcher.refresh()).toEqual([{ path: launcher.path, ok: true, changed: true }]);
    expect(await readFile(launcher.path, 'utf8')).toContain(`"/usr/bin/antigravity" ${DEBUG_FLAG} --proxy-server=http://127.0.0.1:20002 %U`);
    // The executable comes from the launcher itself when Antigravity is not found right now.
    const offline = new LinuxLauncher({ env: { XDG_DATA_HOME: state }, findExe: async () => null, extraFlags: () => ({ args: [] }) });
    expect(await offline.refresh()).toEqual([{ path: launcher.path, ok: true, changed: true }]);
    expect(await readFile(launcher.path, 'utf8')).toContain(`Exec="/usr/bin/antigravity" ${DEBUG_FLAG} %U`);
    await writeFile(launcher.path, '[Desktop Entry]\nExec=theirs\n');
    expect(await launcher.refresh()).toEqual([]);
    expect(await readFile(launcher.path, 'utf8')).toBe('[Desktop Entry]\nExec=theirs\n');
  });

  it('the uninstaller removes ZeroG’s .desktop launcher (XDG_DATA_HOME too) and leaves anyone else’s', async () => {
    const home = join(state, 'home');
    expect(locations({}, home).linuxLauncher).toBe(join(home, '.local', 'share', 'applications', 'antigravity-zerog.desktop'));
    const loc = locations({ XDG_DATA_HOME: join(state, 'xdg') }, home);
    expect(loc.linuxLauncher).toBe(join(state, 'xdg', 'applications', 'antigravity-zerog.desktop'));
    const launcher = new LinuxLauncher({ env: { XDG_DATA_HOME: join(state, 'xdg') }, findExe: async () => '/usr/bin/antigravity' });
    await launcher.apply();
    const log = () => {};
    expect(await removeLinuxLauncher({ loc, log, platform: 'win32' })).toBe(false);
    expect(existsSync(loc.linuxLauncher)).toBe(true);
    expect(await removeLinuxLauncher({ loc, log, platform: 'linux' })).toBe(true);
    expect(existsSync(loc.linuxLauncher)).toBe(false);
    expect(await removeLinuxLauncher({ loc, log, platform: 'linux' })).toBe(false);
    await writeFile(loc.linuxLauncher, '[Desktop Entry]\nExec=theirs\n');
    expect(await removeLinuxLauncher({ loc, log, platform: 'linux' })).toBe(false);
    expect(await readFile(loc.linuxLauncher, 'utf8')).toBe('[Desktop Entry]\nExec=theirs\n');
  });

  it('auto-relaunches macOS cold start once, respects running tasks and anti-loop cooldown', async () => {
    const log = createLogger('error');
    const actions = new ActionLog<NativeAction>(join(state, 'actions.jsonl'));
    let now = 1_700_000_000_000;
    let endpointState: 'missing' | 'ok' = 'missing';
    let running = false;
    let relaunched = 0;
    let enabled = true;

    const auto = new MacAutoRelaunch({
      stateDir: state,
      platform: 'darwin',
      bridge: {
        safeMode: false,
        status: async () => ({ endpoint: { state: endpointState } }) as Awaited<ReturnType<import('../src/native/bridge').NativeBridge['status']>>,
      },
      settings: () => ({ ...DEFAULT_SETTINGS, nativeTranslate: true, nativeAutoRelaunchMac: enabled }),
      sessions: async () => (running ? [{ id: '1', title: 't', status: 'running', running: true, stepCount: 1, updatedAt: '', createdAt: '', workspaces: [], source: 'rpc' }] : []),
      actions,
      log,
      now: () => now,
      findApp: async () => APP,
      relaunch: async () => {
        relaunched++;
      },
    });

    running = true;
    expect(await auto.check()).toBe('busy');
    expect(relaunched).toBe(0);

    running = false;
    expect(await auto.check()).toBe('relaunch');
    expect(relaunched).toBe(1);

    now += 60_000;
    expect(await auto.check()).toBe('cooldown');
    expect(relaunched).toBe(1);

    endpointState = 'ok';
    expect(await auto.check()).toBe('ok');

    enabled = false;
    endpointState = 'missing';
    expect(await auto.check()).toBe('off');
  });
});
