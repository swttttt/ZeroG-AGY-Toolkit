import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Handler } from '../src/server/http';
import { registerInstanceRoutes, type InstanceInfo, type InstancesResponse } from '../src/server/instance-routes';
import {
  ALLOWED_INSTANCE_ARGS,
  cleanInstanceArgs,
  cleanInstanceEnv,
  cleanInstanceName,
  instanceEnv,
  InstanceError,
  InstanceManager,
  isInside,
  launchCommand,
  matchInstance,
  MAX_INSTANCE_ARGS,
  splitInstanceArgs,
  type InstanceSpawnOptions,
} from '../src/server/instances';

/**
 * Extra Antigravity instances, run on any platform: process listing, spawning and signals are
 * stand-ins that record what they were asked; only a temporary home folder is touched.
 */

const EXE: Record<string, string> = {
  win32: 'C:\\Program Files\\Antigravity\\Antigravity.exe',
  darwin: '/Applications/Antigravity.app',
  linux: '/usr/share/antigravity/antigravity',
};
const WIN_EXE = '"C:\\Program Files\\Antigravity\\Antigravity.exe"';
const MAC_BIN = '/Applications/Antigravity.app/Contents/MacOS/Electron';

class FakeChild extends EventEmitter {
  unref(): void {}
}

let home: string;
let root: string;
let spawned: { file: string; args: string[]; options: InstanceSpawnOptions }[];
let ran: { file: string; args: string[]; env?: Record<string, string> }[];
let killed: { pid: number; signal: string }[];
let procs: { pid: number; cmd: string }[];
let failList: boolean;

const decode = (args: string[]) => Buffer.from(args.at(-1)!, 'base64').toString('utf16le');

function manager(platform: NodeJS.Platform, opts: { exe?: string | null; env?: NodeJS.ProcessEnv } = {}): InstanceManager {
  return new InstanceManager({
    home,
    platform,
    exe: async () => (opts.exe === undefined ? EXE[platform]! : opts.exe),
    spawn: (file, args, options) => {
      spawned.push({ file, args: [...args], options });
      const child = new FakeChild();
      setImmediate(() => {
        child.emit('spawn');
        child.emit('exit', 0);
      });
      return child;
    },
    run: async (file, args, env) => {
      ran.push({ file, args, ...(env ? { env } : {}) });
      if (failList) throw new Error('process list unavailable');
      if (/powershell\.exe$/i.test(file)) {
        const script = decode(args);
        if (script.includes('CloseMainWindow')) return JSON.stringify({ asked: (JSON.parse(env!.ZEROG_PS_INPUT!) as { pids: number[] }).pids.length });
        expect(script).toContain("Name='Antigravity.exe'");
        return `${JSON.stringify(procs.map((p) => ({ pid: p.pid, cmd: p.cmd })))}\n`;
      }
      return `${procs.map((p) => `  ${p.pid} ${p.cmd}`).join('\n')}\n`;
    },
    kill: (pid, signal) => void killed.push({ pid, signal }),
    now: () => new Date('2026-12-07T10:00:00.000Z'),
    env: opts.env ?? { PATH: '/usr/bin', ELECTRON_RUN_AS_NODE: '1', ANTIGRAVITY_SIDECAR_UI_TOKEN: 'secret' },
    processTtlMs: 0,
  });
}

async function folder(...parts: string[]): Promise<string> {
  const dir = join(home, ...parts);
  await mkdir(dir, { recursive: true });
  return dir;
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'zerog-instances-'));
  root = join(home, '.zerog', 'instances');
  spawned = [];
  ran = [];
  killed = [];
  procs = [];
  failList = false;
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe('instance names', () => {
  it.each([
    ['  Work  ', 'Work'],
    ['../../evil', '_.._evil'],
    ['..\\..\\evil', '_.._evil'],
    ['Client: A/B', 'Client_ A_B'],
    ['a\u0000b\u202ec\u200bd', 'a b c d'],
    ['😀'.repeat(40), '😀'.repeat(40)],
  ])('%j → %j', (input, out) => {
    expect(cleanInstanceName(input)).toBe(out);
  });

  it.each(['', '   ', '..', '\u202e', 'x'.repeat(41), 42, null])('refuses %j', (input) => {
    expect(() => cleanInstanceName(input)).toThrow(InstanceError);
  });

  it('never builds the data folder from the name', async () => {
    const m = manager('win32');
    const a = await m.create({ name: '../../../evil' });
    expect(a.name).toBe('_.._.._evil');
    expect(a.id).toMatch(/^[0-9a-f]{8}$/);
    expect(a.dataDir).toBe(join(root, a.id));
    expect(dirname(a.dataDir)).toBe(root);
    expect(a.ownData).toBe(true);
    await expect(m.create({ name: '_.._.._EVIL' })).rejects.toMatchObject({ status: 409, code: 'name_taken' });
  });
});

describe('extra arguments', () => {
  it('accepts the listed flags, with the values each takes', () => {
    const ok = ['--disable-gpu', '--proxy-server=http://127.0.0.1:8080', '--extensions-dir=C:\\Ext\\work', ' --lang=de '];
    expect(cleanInstanceArgs(ok)).toEqual(['--disable-gpu', '--proxy-server=http://127.0.0.1:8080', '--extensions-dir=C:\\Ext\\work', '--lang=de']);
    expect(cleanInstanceArgs(undefined)).toEqual([]);
    const more = ['--extensions-dir=/home/u/ext', '--locale=zh-CN', '--force-device-scale-factor=1.25', '--ozone-platform-hint=auto', '--disable-extensions', '--profile=Work', '--log=warn', '--proxy-bypass-list=<local>;*.example.com'];
    expect(cleanInstanceArgs(more)).toEqual(more);
    // Chromium reads switch names without regard to case on Windows; so does the check.
    expect(cleanInstanceArgs(['--Disable-GPU'])).toEqual(['--Disable-GPU']);
  });

  it('lists what it accepts, as the panel shows it', () => {
    expect(ALLOWED_INSTANCE_ARGS).toContain('--disable-gpu');
    expect(ALLOWED_INSTANCE_ARGS).toContain('--extensions-dir=…');
    expect(ALLOWED_INSTANCE_ARGS).toContain('--proxy-server=…');
    expect(ALLOWED_INSTANCE_ARGS.some((a) => /sandbox|inspect|debugging|cmd-prefix|launcher|certificate|load-extension|js-flags|resolver|user-data-dir/.test(a))).toBe(false);
  });

  it.each([
    ['not a flag', 'foo'],
    ['one dash', '-x'],
    ['a bare --', '--'],
    ['a slash switch', '/flag'],
    ['a line break', '--a\nb'],
    ['a NUL', '--a=\u0000'],
    ['a double quote', '--a=b"c'],
  ])('refuses %s as malformed', (_, arg) => {
    expect(() => cleanInstanceArgs([arg])).toThrow(expect.objectContaining({ code: 'bad_param' }));
  });

  it.each([
    ['the managed data folder', '--user-data-dir=/elsewhere'],
    ['the managed data folder in other case', '--User-Data-Dir=/elsewhere'],
    ['a process type', '--type=renderer'],
    ['a program run before every renderer', '--renderer-cmd-prefix=calc.exe'],
    ['a program run as the GPU process', '--gpu-launcher=/tmp/x'],
    ['a program run before every utility process', '--utility-cmd-prefix=x'],
    ['no sandbox', '--no-sandbox'],
    ['no GPU sandbox', '--disable-gpu-sandbox'],
    ['no Chromium sandbox', '--disable-chromium-sandbox'],
    ['no certificate checks', '--ignore-certificate-errors'],
    ['no certificate checks for some keys', '--ignore-certificate-errors-spki-list=abc'],
    ['an unpacked extension', '--load-extension=/tmp/ext'],
    ['a Node inspector', '--inspect=9229'],
    ['an extension inspector', '--inspect-brk-extensions=9333'],
    ['a debugging port', '--remote-debugging-port=9222'],
    ['a debugging pipe', '--remote-debugging-pipe'],
    ['a debugging port on every interface', '--remote-debugging-address=0.0.0.0'],
    ['debugging from any web page', '--remote-allow-origins=*'],
    ['V8 flags', '--js-flags=--allow-natives-syntax'],
    ['rewritten DNS answers', '--host-resolver-rules=MAP * 127.0.0.1'],
    ['no same-origin policy', '--disable-web-security'],
    ['no workspace trust', '--disable-workspace-trust'],
    ['proposed extension APIs', '--enable-proposed-api'],
    ['a value on a switch', '--disable-gpu=1'],
    ['a switch with no value where one is needed', '--extensions-dir'],
    ['extensions from a network share', '--extensions-dir=\\\\attacker.example\\share\\ext'],
    ['extensions from a relative folder', '--extensions-dir=ext'],
    ['a proxy with credentials', '--proxy-server=http://user:pass@127.0.0.1:8080'],
    ['a value outside the choices', '--ozone-platform=headless'],
    ['a language that is not a tag', '--lang=../../x'],
  ])('refuses %s as not allowed', (_, arg) => {
    expect(() => cleanInstanceArgs([arg])).toThrow(expect.objectContaining({ status: 400, code: 'arg_not_allowed' }));
  });

  it('says which argument is refused and what is accepted', () => {
    expect(() => cleanInstanceArgs(['--renderer-cmd-prefix=x'])).toThrow(/--renderer-cmd-prefix is not one of the arguments an instance takes \(--disable-gpu /);
    expect(() => cleanInstanceArgs(['--extensions-dir=\\\\host\\share'])).toThrow(/not a network share/);
  });

  it('refuses more than 8, and anything but a list of text', () => {
    const eight = ['--disable-gpu', '--disable-lcd-text', '--disable-extensions', '--new-window', '--verbose', '--skip-welcome', '--disable-http2', '--lang=de'];
    expect(() => cleanInstanceArgs([...eight, '--disable-updates'])).toThrow(/at most 8/);
    expect(cleanInstanceArgs(eight)).toHaveLength(MAX_INSTANCE_ARGS);
    expect(() => cleanInstanceArgs('--disable-gpu')).toThrow(InstanceError);
    expect(() => cleanInstanceArgs([5])).toThrow(InstanceError);
  });

  it('never passes an argument it does not take, even one stored before', () => {
    expect(splitInstanceArgs(['--disable-gpu', '--no-sandbox', '--lang=de'])).toEqual({ passed: ['--disable-gpu', '--lang=de'], refused: ['--no-sandbox'] });
    const { args } = launchCommand('linux', EXE.linux!, { dataDir: '/d', args: ['--disable-gpu', '--renderer-cmd-prefix=x'] }, {}, '/home/u');
    expect(args).toEqual(['--user-data-dir=/d', '--disable-gpu']);
  });
});

describe('proxy variables', () => {
  it('keeps proxy URLs and a host list, upper-cases names, drops empty values', () => {
    expect(
      cleanInstanceEnv({ https_proxy: 'http://127.0.0.1:7890', ALL_PROXY: 'socks5://127.0.0.1:1080', NO_PROXY: ' localhost, 127.0.0.1 ,.corp.example,[::1] ', HTTP_PROXY: '  ' }),
    ).toEqual({ HTTPS_PROXY: 'http://127.0.0.1:7890', ALL_PROXY: 'socks5://127.0.0.1:1080', NO_PROXY: 'localhost,127.0.0.1,.corp.example,[::1]' });
    expect(cleanInstanceEnv(undefined)).toEqual({});
  });

  it.each([
    ['another variable', { PATH: '/tmp' }],
    ['an Electron variable', { ELECTRON_RUN_AS_NODE: '1' }],
    ['a non-proxy scheme', { HTTPS_PROXY: 'ftp://proxy:21' }],
    ['a file URL', { HTTP_PROXY: 'file:///etc/passwd' }],
    ['a script URL', { HTTP_PROXY: 'javascript:alert(1)' }],
    ['no scheme', { HTTPS_PROXY: 'localhost:8080' }],
    ['not a URL', { HTTPS_PROXY: 'not a url' }],
    ['a password (would be stored as plain text)', { HTTPS_PROXY: 'http://user:pw@proxy:8080' }],
    ['a path', { HTTPS_PROXY: 'http://proxy:8080/x' }],
    ['a query', { HTTPS_PROXY: 'http://proxy:8080/?a=1' }],
    ['a line break', { HTTPS_PROXY: 'http://proxy:8080\nX=1' }],
    ['spaces in NO_PROXY', { NO_PROXY: 'a b' }],
    ['shell characters in NO_PROXY', { NO_PROXY: 'x;rm -rf ~' }],
    ['a number', { HTTPS_PROXY: 8080 }],
  ])('refuses %s', (_, env) => {
    expect(() => cleanInstanceEnv(env)).toThrow(InstanceError);
  });
});

describe('workspace and data folder', () => {
  it('needs an existing absolute folder as the workspace', async () => {
    const m = manager('linux');
    await expect(m.create({ name: 'a', workspace: 'relative/project' })).rejects.toMatchObject({ code: 'bad_param' });
    await expect(m.create({ name: 'b', workspace: '--inspect' })).rejects.toMatchObject({ code: 'bad_param' });
    await expect(m.create({ name: 'c', workspace: join(home, 'missing') })).rejects.toMatchObject({ code: 'workspace_missing' });
    const ws = await folder('project');
    expect((await m.create({ name: 'd', workspace: ws })).workspace).toBe(ws);
  });

  it('accepts a chosen data folder only when it is new, empty or already a profile', async () => {
    const m = manager('win32', { env: { APPDATA: join(home, 'AppData', 'Roaming') } });
    const busy = await folder('Documents');
    await writeFile(join(busy, 'thesis.docx'), 'x');
    await expect(m.create({ name: 'a', dataDir: busy })).rejects.toThrow(/new, empty, or an existing Antigravity profile/);
    await expect(m.create({ name: 'a', dataDir: 'relative' })).rejects.toMatchObject({ code: 'bad_param' });
    await expect(m.create({ name: 'a', dataDir: home })).rejects.toMatchObject({ code: 'bad_param' });
    await expect(m.create({ name: 'a', dataDir: join(home, 'AppData', 'Roaming', 'Antigravity') })).rejects.toThrow(/Antigravity's own profile/);
    await expect(m.create({ name: 'a', dataDir: join(home, 'AppData', 'Roaming') })).rejects.toThrow(/Antigravity's own profile/);
    await expect(m.create({ name: 'a', dataDir: root })).rejects.toMatchObject({ code: 'bad_param' });
    await expect(m.create({ name: 'a', dataDir: join(root, '.trash-x-12345678', 'p') })).rejects.toThrow(/trash/);

    const fresh = await m.create({ name: 'fresh', dataDir: join(home, 'Profiles', 'work') });
    expect(fresh.dataDir).toBe(join(home, 'Profiles', 'work'));
    expect(fresh.ownData).toBe(false);
    await expect(m.create({ name: 'nested', dataDir: join(home, 'Profiles', 'work', 'inner') })).rejects.toMatchObject({ code: 'data_dir_taken' });
    await expect(m.create({ name: 'above', dataDir: join(home, 'Profiles') })).rejects.toMatchObject({ code: 'data_dir_taken' });

    const profile = await folder('OldProfile');
    await writeFile(join(profile, 'Local State'), '{}');
    expect((await m.create({ name: 'old', dataDir: profile })).dataDir).toBe(profile);
    expect((await m.create({ name: 'empty', dataDir: await folder('Empty') })).ownData).toBe(false);
  });

  it('keeps the data folder fixed after creation', async () => {
    const m = manager('linux');
    const a = await m.create({ name: 'a' });
    await expect(m.update(a.id, { dataDir: join(home, 'x') })).rejects.toThrow(/cannot be changed/);
    const b = await m.update(a.id, { name: 'renamed', args: ['--disable-gpu'], env: { HTTPS_PROXY: 'http://127.0.0.1:1' } });
    expect(b).toMatchObject({ name: 'renamed', dataDir: a.dataDir, args: ['--disable-gpu'], env: { HTTPS_PROXY: 'http://127.0.0.1:1' } });
    expect(await m.update(a.id, { args: [], env: {}, workspace: null })).toMatchObject({ args: [], env: {} });
  });
});

describe('launching', () => {
  async function prepared(platform: NodeJS.Platform) {
    const m = manager(platform);
    const ws = await folder('my project');
    const a = await m.create({ name: 'Work', args: ['--disable-gpu'], workspace: ws, env: { HTTPS_PROXY: 'http://127.0.0.1:7890' } });
    return { m, ws, a };
  }

  it('Windows: runs Antigravity.exe with its data folder, the extra arguments, then the workspace', async () => {
    const { m, ws, a } = await prepared('win32');
    expect(await m.launch(a.id)).toEqual({ alreadyRunning: false });
    expect(spawned).toHaveLength(1);
    const call = spawned[0]!;
    expect(call.file).toBe(EXE.win32);
    expect(call.args).toEqual([`--user-data-dir=${a.dataDir}`, '--disable-gpu', ws]);
    expect(call.options).toMatchObject({ detached: true, stdio: 'ignore', cwd: dirname(EXE.win32!) });
    expect(call.options.env.HTTPS_PROXY).toBe('http://127.0.0.1:7890');
    expect(call.options.env.https_proxy).toBeUndefined();
    expect(existsSync(a.dataDir)).toBe(true);
    const listed = (await m.list()).instances[0]!;
    expect(listed.lastLaunchedAt).toBe('2026-12-07T10:00:00.000Z');
  });

  it('macOS: opens a new copy of the app bundle with the arguments after --args', async () => {
    const { m, ws, a } = await prepared('darwin');
    await m.launch(a.id);
    expect(spawned[0]!.file).toBe('/usr/bin/open');
    expect(spawned[0]!.args).toEqual(['-n', '-a', EXE.darwin, '--env', 'HTTPS_PROXY=http://127.0.0.1:7890', '--args', `--user-data-dir=${a.dataDir}`, '--disable-gpu', ws]);
    expect(spawned[0]!.options).toMatchObject({ detached: true, stdio: 'ignore' });
  });

  it('Linux: runs the binary directly', async () => {
    const { m, ws, a } = await prepared('linux');
    await m.launch(a.id);
    expect(spawned[0]!.file).toBe(EXE.linux);
    expect(spawned[0]!.args).toEqual([`--user-data-dir=${a.dataDir}`, '--disable-gpu', ws]);
    expect(spawned[0]!.options.env.https_proxy).toBe('http://127.0.0.1:7890');
  });

  it('never passes on the environment Antigravity started ZeroG with', async () => {
    const { m, a } = await prepared('win32');
    await m.launch(a.id);
    const env = spawned[0]!.options.env;
    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(env.ANTIGRAVITY_SIDECAR_UI_TOKEN).toBeUndefined();
    expect(env.PATH).toBe('/usr/bin');
  });

  it('says so when Antigravity or the workspace is missing, and starts nothing', async () => {
    const ws = await folder('gone');
    const m = manager('win32', { exe: null });
    const a = await m.create({ name: 'a', workspace: ws });
    await expect(m.launch(a.id)).rejects.toMatchObject({ status: 503, code: 'no_antigravity' });
    const m2 = manager('win32');
    await rm(ws, { recursive: true });
    await expect(m2.launch(a.id)).rejects.toMatchObject({ status: 409, code: 'workspace_missing' });
    await expect(m2.launch('ffffffff')).rejects.toMatchObject({ status: 404, code: 'not_found' });
    await expect(m2.launch('../etc')).rejects.toMatchObject({ status: 400 });
    expect(spawned).toHaveLength(0);
  });

  it('reports a launch while the instance already runs (Antigravity hands it to that window)', async () => {
    const m = manager('linux');
    const a = await m.create({ name: 'a' });
    procs = [{ pid: 7, cmd: `${EXE.linux} --user-data-dir=${a.dataDir}` }];
    expect(await m.launch(a.id)).toEqual({ alreadyRunning: true });
  });
});

describe('the environment of a new instance', () => {
  const base = {
    PATH: '/usr/bin',
    HOME: '/home/u',
    ELECTRON_RUN_AS_NODE: '1',
    electron_no_attach_console: '1',
    ANTIGRAVITY_SIDECAR_UI_TOKEN: 't',
    ZEROG_PS_INPUT: '{}',
    VSCODE_PID: '42',
    Vscode_Cwd: '/x',
    https_proxy: 'http://old:1',
  };

  it('drops Electron, Antigravity, ZeroG and editor variables in any case', () => {
    expect(instanceEnv(base, undefined, 'linux')).toEqual({ PATH: '/usr/bin', HOME: '/home/u', https_proxy: 'http://old:1' });
  });

  it('replaces an inherited proxy in either spelling', () => {
    expect(instanceEnv(base, { HTTPS_PROXY: 'http://new:2' }, 'linux')).toEqual({ PATH: '/usr/bin', HOME: '/home/u', HTTPS_PROXY: 'http://new:2', https_proxy: 'http://new:2' });
    // Windows names are case-insensitive: one spelling only.
    expect(instanceEnv(base, { HTTPS_PROXY: 'http://new:2' }, 'win32')).toEqual({ PATH: '/usr/bin', HOME: '/home/u', HTTPS_PROXY: 'http://new:2' });
  });
});

describe('running detection', () => {
  const DIR = 'C:\\Users\\Me\\.zerog\\instances\\abcd1234';

  it('Windows: the main process with exactly this data folder, ignoring case and slash direction', () => {
    const list = [
      { pid: 10, command: `${WIN_EXE} --user-data-dir=${DIR.toUpperCase()} --disable-gpu` },
      { pid: 11, command: `${WIN_EXE} --type=renderer --user-data-dir=${DIR} --lang=en` },
      { pid: 12, command: `${WIN_EXE} "--type=gpu-process" --user-data-dir=${DIR}` },
      { pid: 13, command: `${WIN_EXE} --user-data-dir=${DIR}0` },
      { pid: 14, command: `${WIN_EXE} --user-data-dir=${DIR}-old` },
      { pid: 15, command: WIN_EXE },
      { pid: 16, command: `${WIN_EXE} "--user-data-dir=${DIR.replace(/\\/g, '/')}" "D:\\my project"` },
      { pid: 17, command: `${WIN_EXE} --some-dir=x--user-data-dir=${DIR}` },
    ];
    expect(matchInstance(list, DIR, 'win32')).toEqual([10, 16]);
  });

  it('macOS: only the app binary, not its helpers and not `open`', () => {
    const dir = '/Users/me/.zerog/instances/abcd1234';
    const list = [
      { pid: 101, command: `${MAC_BIN} --user-data-dir=${dir} --disable-gpu` },
      { pid: 102, command: `/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper (Renderer).app/Contents/MacOS/Antigravity Helper (Renderer) --type=renderer --user-data-dir=${dir}` },
      { pid: 103, command: `/usr/bin/open -n -a /Applications/Antigravity.app --args --user-data-dir=${dir}` },
      { pid: 104, command: MAC_BIN },
      { pid: 105, command: `${MAC_BIN} --user-data-dir=${dir}-old` },
      { pid: 106, command: `${MAC_BIN} --user-data-dir=${dir.toUpperCase()}` },
    ];
    expect(matchInstance(list, dir, 'darwin')).toEqual([101]);
  });

  it('Linux: the Antigravity binary with this data folder', () => {
    const dir = '/home/me/.zerog/instances/abcd1234';
    const list = [
      { pid: 201, command: `/usr/share/antigravity/antigravity --user-data-dir=${dir} /home/me/project` },
      { pid: 202, command: `/usr/share/antigravity/antigravity --type=zygote --user-data-dir=${dir}` },
      { pid: 203, command: `/usr/bin/code --user-data-dir=${dir}` },
    ];
    expect(matchInstance(list, dir, 'linux')).toEqual([201]);
  });

  it('list() marks running instances; a failed process list shows as unavailable', async () => {
    const m = manager('win32');
    const a = await m.create({ name: 'a' });
    const b = await m.create({ name: 'b' });
    expect(ran).toHaveLength(0);
    procs = [{ pid: 31, cmd: `${WIN_EXE} --user-data-dir=${a.dataDir}` }];
    const list = await m.list();
    expect(list.processes).toBe('ok');
    expect(list.instances.map((i) => [i.name, i.running, i.pids])).toEqual([
      ['a', true, [31]],
      ['b', false, []],
    ]);
    expect(b.running).toBe(false);
    expect(ran[0]!.file).toMatch(/powershell\.exe$/i);
    failList = true;
    const down = await m.list();
    expect(down.processes).toBe('unavailable');
    expect(down.instances.every((i) => !i.running)).toBe(true);
  });

  it('macOS and Linux read ps without cutting long lines', async () => {
    for (const platform of ['darwin', 'linux'] as const) {
      ran = [];
      const m = manager(platform);
      await m.create({ name: platform });
      await m.list();
      expect(ran[0]!.args[0]).toBe('-ww');
      expect(ran[0]!.args.at(-1)).toMatch(/^pid=,(command|args)=$/);
    }
  });
});

describe('closing an instance', () => {
  it('Windows: asks the main window of its main process to close, pids passed outside the script', async () => {
    const m = manager('win32');
    const a = await m.create({ name: 'a' });
    procs = [
      { pid: 41, cmd: `${WIN_EXE} --user-data-dir=${a.dataDir}` },
      { pid: 42, cmd: `${WIN_EXE} --type=renderer --user-data-dir=${a.dataDir}` },
      { pid: 43, cmd: WIN_EXE },
    ];
    expect(await m.stop(a.id)).toEqual({ asked: 1, pids: [41] });
    const close = ran.find((r) => decode(r.args).includes('CloseMainWindow'))!;
    expect(JSON.parse(close.env!.ZEROG_PS_INPUT!)).toEqual({ pids: [41] });
    expect(decode(close.args)).not.toContain('41');
    expect(killed).toHaveLength(0);
  });

  it('macOS / Linux: SIGTERM to the main process only', async () => {
    const m = manager('darwin');
    const a = await m.create({ name: 'a' });
    procs = [
      { pid: 51, cmd: `${MAC_BIN} --user-data-dir=${a.dataDir}` },
      { pid: 52, cmd: `/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper --type=utility --user-data-dir=${a.dataDir}` },
      { pid: 53, cmd: MAC_BIN },
    ];
    expect(await m.stop(a.id)).toEqual({ asked: 1, pids: [51] });
    expect(killed).toEqual([{ pid: 51, signal: 'SIGTERM' }]);
  });

  it('refuses when it is not running', async () => {
    const m = manager('linux');
    const a = await m.create({ name: 'a' });
    procs = [{ pid: 1, cmd: `${EXE.linux}` }];
    await expect(m.stop(a.id)).rejects.toMatchObject({ status: 409, code: 'not_running' });
    expect(killed).toHaveLength(0);
  });
});

describe('removing an instance', () => {
  it('refuses while it runs and leaves its data alone', async () => {
    const m = manager('win32');
    const a = await m.create({ name: 'a' });
    await m.launch(a.id);
    await writeFile(join(a.dataDir, 'Local State'), '{}');
    procs = [{ pid: 61, cmd: `${WIN_EXE} --user-data-dir=${a.dataDir}` }];
    await expect(m.remove(a.id, { deleteData: true })).rejects.toMatchObject({ status: 409, code: 'running' });
    await expect(m.remove(a.id, { deleteData: false })).rejects.toMatchObject({ code: 'running' });
    expect(existsSync(join(a.dataDir, 'Local State'))).toBe(true);
    expect((await m.list()).instances).toHaveLength(1);
  });

  it('moves its data folder to a trash folder inside ~/.zerog/instances', async () => {
    const m = manager('linux');
    const a = await m.create({ name: 'a' });
    await m.launch(a.id);
    await writeFile(join(a.dataDir, 'Local State'), '{"keep":true}');
    const result = await m.remove(a.id, { deleteData: true });
    expect(result.data).toBe('trashed');
    expect(dirname(result.trash!)).toBe(root);
    expect(isInside(root, result.trash!)).toBe(true);
    expect(basename(result.trash!)).toBe(`.trash-2026-12-07T10-00-00-000Z-${a.id}`);
    expect(existsSync(a.dataDir)).toBe(false);
    expect(await readFile(join(result.trash!, 'Local State'), 'utf8')).toBe('{"keep":true}');
    expect((await m.list()).instances).toHaveLength(0);
  });

  it('keeps the data when not asked, and when it was never created', async () => {
    const m = manager('linux');
    const a = await m.create({ name: 'a' });
    const b = await m.create({ name: 'b' });
    await m.launch(a.id);
    expect(await m.remove(a.id, { deleteData: false })).toEqual({ data: 'kept' });
    expect(existsSync(a.dataDir)).toBe(true);
    expect(await m.remove(b.id, { deleteData: true })).toEqual({ data: 'missing' });
    expect(await readdir(root)).toEqual([a.id]);
  });

  it('never moves a data folder outside ~/.zerog/instances, even from a hand-edited file', async () => {
    const victim = await folder('victim');
    await writeFile(join(victim, 'important.txt'), 'x');
    const outside = await folder('Profiles', 'work');
    await mkdir(join(home, '.zerog'), { recursive: true });
    await writeFile(
      join(home, '.zerog', 'instances.json'),
      JSON.stringify({
        version: 1,
        instances: [
          { id: 'aaaaaaaa', name: 'escape', dataDir: join(root, '..', '..', 'victim'), createdAt: '2026-12-01T00:00:00.000Z' },
          { id: 'bbbbbbbb', name: 'custom', dataDir: outside, createdAt: '2026-12-01T00:00:00.000Z' },
        ],
      }),
    );
    const m = manager('linux');
    expect(await m.remove('aaaaaaaa', { deleteData: true })).toEqual({ data: 'outside' });
    expect(await m.remove('bbbbbbbb', { deleteData: true })).toEqual({ data: 'outside' });
    expect(existsSync(join(victim, 'important.txt'))).toBe(true);
    expect(existsSync(outside)).toBe(true);
  });

  it('without a process list it keeps the data but may still forget the instance', async () => {
    const m = manager('win32');
    const a = await m.create({ name: 'a' });
    await m.launch(a.id);
    failList = true;
    await expect(m.remove(a.id, { deleteData: true })).rejects.toMatchObject({ status: 503, code: 'process_list_failed' });
    expect(existsSync(a.dataDir)).toBe(true);
    expect(await m.remove(a.id, { deleteData: false })).toEqual({ data: 'kept' });
  });
});

describe('the instances file', () => {
  const file = () => join(home, '.zerog', 'instances.json');

  it('is version 1 and read back by a new manager', async () => {
    const ws = await folder('p');
    const a = await manager('linux').create({ name: 'Work', args: ['--disable-gpu'], workspace: ws, env: { NO_PROXY: 'localhost' } });
    const saved = JSON.parse(await readFile(file(), 'utf8')) as { version: number; instances: unknown[] };
    expect(saved.version).toBe(1);
    expect(saved.instances).toEqual([{ id: a.id, name: 'Work', dataDir: a.dataDir, args: ['--disable-gpu'], workspace: ws, env: { NO_PROXY: 'localhost' }, createdAt: '2026-12-07T10:00:00.000Z' }]);
    expect((await manager('linux').list()).instances.map((i) => i.id)).toEqual([a.id]);
  });

  it('drops entries a hand edit made invalid', async () => {
    await mkdir(dirname(file()), { recursive: true });
    const good = { id: 'cccccccc', name: 'ok', dataDir: join(root, 'cccccccc'), createdAt: '2026-12-01T00:00:00.000Z' };
    await writeFile(
      file(),
      JSON.stringify({
        version: 1,
        instances: [
          good,
          { ...good, id: 'dddddddd', args: ['--a\nb'] },
          { ...good, id: 'eeeeeeee', env: { ELECTRON_RUN_AS_NODE: '1' } },
          { ...good, id: '../../x' },
          { ...good, id: 'ffffffff', dataDir: 'relative' },
          good,
        ],
      }),
    );
    expect((await manager('linux').list()).instances.map((i) => i.id)).toEqual(['cccccccc']);
  });

  it('keeps an instance saved with an argument no longer taken, reports it, and never passes it', async () => {
    await mkdir(dirname(file()), { recursive: true });
    const ws = await folder('p');
    const old = { id: 'dddddddd', name: 'old', dataDir: join(root, 'dddddddd'), args: ['--disable-gpu', '--inspect=9229', '--renderer-cmd-prefix=x'], workspace: ws, createdAt: '2026-12-01T00:00:00.000Z' };
    await writeFile(file(), JSON.stringify({ version: 1, instances: [old] }));
    const m = manager('linux');
    expect((await m.list()).instances[0]).toMatchObject({ id: 'dddddddd', args: ['--disable-gpu'], refusedArgs: ['--inspect=9229', '--renderer-cmd-prefix=x'] });
    expect(await m.launch('dddddddd')).toEqual({ alreadyRunning: false, skippedArgs: ['--inspect=9229', '--renderer-cmd-prefix=x'] });
    expect(spawned[0]!.args).toEqual([`--user-data-dir=${old.dataDir}`, '--disable-gpu', ws]);
    // Kept in the file until the user saves the instance's arguments again.
    expect((JSON.parse(await readFile(file(), 'utf8')) as { instances: { args: string[] }[] }).instances[0]!.args).toEqual(old.args);
    const saved = await m.update('dddddddd', { args: ['--disable-gpu'] });
    expect(saved.args).toEqual(['--disable-gpu']);
    expect(saved.refusedArgs).toBeUndefined();
    await expect(m.update('dddddddd', { args: ['--inspect=9229'] })).rejects.toMatchObject({ status: 400, code: 'arg_not_allowed' });
  });

  it('leaves a file from a newer ZeroG unchanged', async () => {
    await mkdir(dirname(file()), { recursive: true });
    const text = JSON.stringify({ version: 2, instances: [] });
    await writeFile(file(), text);
    await expect(manager('linux').create({ name: 'a' })).rejects.toMatchObject({ code: 'newer_file' });
    expect(await readFile(file(), 'utf8')).toBe(text);
  });
});

describe('routes', () => {
  function routesFor(m: InstanceManager) {
    const routes = new Map<string, Handler>();
    registerInstanceRoutes(routes, { manager: m });
    return async (key: string, body: unknown = {}) => {
      const [method, path] = key.split(' ') as [string, string];
      return (await routes.get(key)!({ url: new URL(`http://x${path}`), method, body: async () => body })) as { data: unknown; status: number };
    };
  }

  it('lists, creates, launches and closes', async () => {
    const call = routesFor(manager('linux'));
    const empty = (await call('GET /api/instances')).data as InstancesResponse;
    expect(empty).toEqual({ supported: true, antigravityFound: true, processes: 'ok', root, max: 20, allowedArgs: [...ALLOWED_INSTANCE_ARGS], instances: [] });
    const created = await call('POST /api/instances', { name: 'Work' });
    expect(created.status).toBe(201);
    const { id } = (created.data as { instance: InstanceInfo }).instance;
    expect((await call('POST /api/instances/launch', { id })).data).toEqual({ ok: true, alreadyRunning: false });
    procs = [{ pid: 9, cmd: `${EXE.linux} --user-data-dir=${join(root, id)}` }];
    expect(((await call('GET /api/instances')).data as InstancesResponse).instances[0]).toMatchObject({ id, running: true, pids: [9] });
    expect((await call('POST /api/instances/stop', { id, confirm: true })).data).toEqual({ ok: true, asked: 1, pids: [9] });
    expect((await call('POST /api/instances/update', { id, name: 'Renamed' })).data).toMatchObject({ instance: { id, name: 'Renamed' } });
  });

  it('needs confirm: true to remove or close, and maps errors to HTTP', async () => {
    const call = routesFor(manager('linux'));
    const { id } = ((await call('POST /api/instances', { name: 'Work' })).data as { instance: InstanceInfo }).instance;
    await expect(call('POST /api/instances/remove', { id, deleteData: true })).rejects.toMatchObject({ status: 400, code: 'confirm_required' });
    await expect(call('POST /api/instances/stop', { id })).rejects.toMatchObject({ status: 400, code: 'confirm_required' });
    await expect(call('POST /api/instances/stop', { id, confirm: true })).rejects.toMatchObject({ status: 409, code: 'not_running' });
    await expect(call('POST /api/instances/launch', { id: '12345678' })).rejects.toMatchObject({ status: 404, code: 'not_found' });
    await expect(call('POST /api/instances/launch', { id: 'ABC' })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/instances', { name: 'x', args: ['--inspect'] })).rejects.toMatchObject({ status: 400, code: 'arg_not_allowed' });
    await expect(call('POST /api/instances', { name: 'x', args: ['-x'] })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    await expect(call('POST /api/instances', [])).rejects.toMatchObject({ status: 400 });
    expect((await call('POST /api/instances/remove', { id, confirm: true })).data).toEqual({ ok: true, data: 'kept' });
  });
});
