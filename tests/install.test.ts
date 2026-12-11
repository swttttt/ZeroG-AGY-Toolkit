import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctor, install, InstallError, latestBackup, locations, rollback, uninstall, verifyInstalled } from '../src/installer/lib';
import { legacyOf, legacyWindow, retire, retireAtStart } from '../src/installer/legacy';
import { readPointer, writePointer } from '../src/update/slots';

const silent = () => {};
/** A program that stays in its working folder for a while, and says when it is running. */
const HOLD = "process.stdout.write('ready'); setTimeout(() => {}, 30000)";

/** A sidecar that answers like the real one: '/' and /api/meta with the given version (and checks the token). */
const answering = (version: string) => `import { createServer } from 'node:http';
createServer((req, res) => {
  if (req.url === '/api/meta') {
    if (req.headers['x-sidecar-token'] !== process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN) { res.writeHead(401); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ version: '${version}' }));
  }
  res.end('ok');
}).listen(Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT), '127.0.0.1');
`;

function fakeBuild(version: string, main = `// v${version}`) {
  const dir = mkdtempSync(join(tmpdir(), 'zerog-build-'));
  const files: Record<string, string> = {
    'plugin.json': JSON.stringify({ name: 'zerog', version }),
    'sidecars/hub/main.mjs': main,
    'sidecars/hub/sidecar.json': '{}',
  };
  const manifest: Record<string, string> = {};
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), body);
    manifest[rel] = createHash('sha256').update(body).digest('hex');
  }
  writeFileSync(join(dir, 'zerog-manifest.json'), JSON.stringify({ name: 'zerog', version, files: manifest }));
  return dir;
}

/** A build with the version-slot layout (0.4+): loader, app/<version>/server.mjs, manifest layout 2. */
function fakeSlotBuild(version: string, server = `// server ${version}`) {
  const dir = mkdtempSync(join(tmpdir(), 'zerog-build-'));
  const files: Record<string, string> = {
    'plugin.json': JSON.stringify({ name: 'zerog', version }),
    'sidecars/hub/main.mjs': '// loader',
    'sidecars/hub/sidecar.json': '{}',
    [`sidecars/hub/app/${version}/server.mjs`]: server,
    [`sidecars/hub/app/${version}/ui/index.html`]: `<title>${version}</title>`,
  };
  const manifest: Record<string, string> = {};
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), body);
    manifest[rel] = createHash('sha256').update(body).digest('hex');
  }
  writeFileSync(join(dir, 'zerog-manifest.json'), JSON.stringify({ name: 'zerog', version, layout: 2, files: manifest }));
  return dir;
}

const notRunning = async () => ({ host: false, status: null, running: false });
const inUse = async () => {
  throw new InstallError('IN_USE', 'in use');
};
const version = (dir: string) => JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8')).version as string;
const hub = (target: string) => join(target, 'sidecars', 'hub');

function profile() {
  const home = mkdtempSync(join(tmpdir(), 'zerog-home-'));
  const gemini = join(home, '.gemini');
  mkdirSync(join(gemini, 'config', 'plugins', 'other-plugin'), { recursive: true });
  writeFileSync(join(gemini, 'config', 'plugins', 'other-plugin', 'plugin.json'), '{"name":"other-plugin"}');
  writeFileSync(join(gemini, 'config', 'config.json'), '{"plugins":{}}');
  mkdirSync(join(gemini, 'antigravity', 'conversations'), { recursive: true });
  writeFileSync(join(gemini, 'antigravity', 'conversations', 'c.pb'), 'chat');
  const loc = locations({ ZEROG_GEMINI_DIR: gemini, ZEROG_BACKUP_DIR: join(home, 'backups') }, home);
  return { home, gemini, loc };
}

describe('installer', () => {
  it('installs a verified build and leaves everything else untouched', async () => {
    const { gemini, loc } = profile();
    await install({ source: fakeBuild('1.0.0'), loc, log: silent });
    expect(JSON.parse(readFileSync(join(loc.target, 'plugin.json'), 'utf8')).version).toBe('1.0.0');
    expect(readFileSync(join(gemini, 'config', 'config.json'), 'utf8')).toBe('{"plugins":{}}');
    expect(existsSync(join(gemini, 'config', 'plugins', 'other-plugin', 'plugin.json'))).toBe(true);
    expect(readdirSync(join(gemini, 'config')).filter((n) => n.includes('staging'))).toEqual([]);
  });

  it('backs up the previous version on upgrade and can restore it', async () => {
    const { loc } = profile();
    await install({ source: fakeBuild('1.0.0'), loc, log: silent });
    const res = await install({ source: fakeBuild('1.1.0'), loc, log: silent });
    expect(res.backup).toBeTruthy();
    expect(JSON.parse(readFileSync(join(loc.target, 'plugin.json'), 'utf8')).version).toBe('1.1.0');
    const backup = await latestBackup(loc);
    await install({ source: backup!, loc, log: silent });
    expect(JSON.parse(readFileSync(join(loc.target, 'plugin.json'), 'utf8')).version).toBe('1.0.0');
  });

  it('puts the previous version back when the new one does not start', async () => {
    const { loc } = profile();
    await install({ source: fakeBuild('1.0.0'), loc, log: silent });
    const failing = async () => {
      throw new Error('exit code 1');
    };
    await expect(install({ source: fakeBuild('2.0.0'), loc, log: silent, verify: failing })).rejects.toMatchObject({ code: 'VERIFY_FAILED', message: expect.stringMatching(/2\.0\.0 did not start.*previous version was put back/) });
    expect(JSON.parse(readFileSync(join(loc.target, 'plugin.json'), 'utf8')).version).toBe('1.0.0');
    // The failed copy is gone and is never offered by --restore.
    expect(readdirSync(loc.backups).some((n) => n.includes('2.0.0'))).toBe(false);
    expect(JSON.parse(readFileSync(join((await latestBackup(loc)) ?? loc.target, 'plugin.json'), 'utf8')).version).not.toBe('2.0.0');
  });

  it('carries an install from before the rename over once and moves the rest out of the way', async () => {
    const { home, gemini, loc } = profile();
    const OLD = 'orbitx';
    const oldPlugin = join(gemini, 'config', 'plugins', OLD);
    mkdirSync(oldPlugin, { recursive: true });
    writeFileSync(join(oldPlugin, 'plugin.json'), JSON.stringify({ name: OLD, version: '0.3.2' }));
    writeFileSync(join(oldPlugin, `${OLD}-manifest.json`), '{}');
    const oldData = join(gemini, 'antigravity', 'sidecar_data', OLD, 'hub', 'data');
    mkdirSync(oldData, { recursive: true });
    writeFileSync(join(oldData, 'settings.json'), '{"language":"zh-CN"}');
    mkdirSync(join(home, `.${OLD}`, 'native'), { recursive: true });
    writeFileSync(join(home, `.${OLD}`, 'native', 'shortcuts.json'), '{"entries":[1]}');

    const lines: string[] = [];
    await install({ source: fakeBuild('1.0.0'), loc, log: (l) => lines.push(l) });
    expect(readFileSync(join(loc.sidecarData, 'settings.json'), 'utf8')).toBe('{"language":"zh-CN"}');
    expect(readFileSync(join(loc.native, 'shortcuts.json'), 'utf8')).toBe('{"entries":[1]}');
    // Nothing of the earlier install is left in Antigravity's folders or the home folder, and nothing was deleted.
    expect(existsSync(oldPlugin)).toBe(false);
    expect(existsSync(join(gemini, 'antigravity', 'sidecar_data', OLD))).toBe(false);
    expect(existsSync(join(home, `.${OLD}`))).toBe(false);
    const [moved] = readdirSync(join(home, 'legacy'));
    expect(readdirSync(join(home, 'legacy', moved!)).sort()).toEqual(['data', 'home', 'plugin']);
    expect(existsSync(join(gemini, 'config', 'plugins', 'other-plugin', 'plugin.json'))).toBe(true);
    expect(lines.join('\n')).toMatch(/carried over/);

    // A second install finds nothing more to move.
    const again: string[] = [];
    await install({ source: fakeBuild('1.0.1'), loc, log: (l) => again.push(l) });
    expect(again.join('\n')).not.toMatch(/earlier install/);
  });

  it('leaves a folder that only shares the old name alone', async () => {
    const { gemini, loc } = profile();
    const other = join(gemini, 'config', 'plugins', 'orbitx');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, 'plugin.json'), '{"name":"orbitx"}');
    await install({ source: fakeBuild('1.0.0'), loc, log: silent });
    expect(readFileSync(join(other, 'plugin.json'), 'utf8')).toBe('{"name":"orbitx"}');
  });

  function oldInstall(gemini: string): string {
    const OLD = 'orbitx';
    const dir = join(gemini, 'config', 'plugins', OLD);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'plugin.json'), JSON.stringify({ name: OLD, version: '0.3.1' }));
    writeFileSync(join(dir, `${OLD}-manifest.json`), '{}');
    return dir;
  }

  it('sets aside an earlier install Antigravity still runs, so the two never run side by side again', async () => {
    const { gemini, loc } = profile();
    const oldPlugin = oldInstall(gemini);
    const problems = async () => (await doctor(loc)).problems.join(' ');
    expect(await problems()).toMatch(/earlier ZeroG install is still in .*flicker/);

    // Antigravity runs the earlier sidecar from its folder, so the folder cannot move.
    const busy = async () => {
      throw Object.assign(new Error('resource busy'), { code: 'EBUSY' });
    };
    const lines: string[] = [];
    expect(await retire(loc, legacyOf(loc), (l) => lines.push(l), busy)).toBe('in-use');
    // Antigravity finds no plugin.json there any more; the folder stays until it can move.
    expect(existsSync(join(oldPlugin, 'plugin.json'))).toBe(false);
    expect(existsSync(join(oldPlugin, 'plugin.json.retired'))).toBe(true);
    expect(lines.join(' ')).toMatch(/does not load it again.*Restart Antigravity/);

    // After a restart the next run still recognises it and moves it out of the way.
    expect(await problems()).toMatch(/earlier ZeroG install/);
    expect(await retire(loc, legacyOf(loc), silent)).toBe('moved');
    expect(existsSync(oldPlugin)).toBe(false);
    expect(await problems()).not.toMatch(/earlier ZeroG install/);
  });

  it.runIf(process.platform === 'win32')('sets aside the earlier plugin.json while a process runs from its folder', async () => {
    const { gemini, loc } = profile();
    const oldPlugin = oldInstall(gemini);
    const holder = spawn(process.execPath, ['-e', HOLD], { cwd: oldPlugin, stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      // Running from the folder (and so holding it) once it says so.
      await once(holder.stdout!, 'data');
      expect(await retire(loc, legacyOf(loc), silent)).toBe('in-use');
      expect(existsSync(join(oldPlugin, 'plugin.json.retired'))).toBe(true);
      expect(existsSync(join(oldPlugin, 'plugin.json'))).toBe(false);
    } finally {
      holder.kill();
    }
  });

  it('retires an earlier install when the sidecar starts, and says whether its sidecar may still run', async () => {
    const { home, gemini, loc } = profile();
    const lines: string[] = [];
    const log = (l: string) => lines.push(l);
    // Nothing earlier: nothing to keep out of the window.
    expect(await retireAtStart(loc.target, loc.appData, loc.backups, log, home)).toBe(false);
    const oldPlugin = oldInstall(gemini);
    expect(await retireAtStart(loc.target, loc.appData, loc.backups, log, home)).toBe(true);
    expect(existsSync(oldPlugin)).toBe(false);
    expect(lines.join(' ')).toMatch(/was moved to/);
    expect(await retireAtStart(loc.target, loc.appData, loc.backups, log, home)).toBe(false);
  });

  it('leaves nothing installed when a first install does not start', async () => {
    const { loc } = profile();
    await expect(install({ source: fakeBuild('1.0.0'), loc, log: silent, verify: async () => Promise.reject(new Error('no answer')) })).rejects.toMatchObject({ code: 'VERIFY_FAILED' });
    expect(existsSync(loc.target)).toBe(false);
  });

  it('checks an installed copy by starting it in a throw-away profile', async () => {
    const good = fakeBuild('1.0.0', answering('1.0.0'));
    await expect(verifyInstalled(good, '1.0.0')).resolves.toBeUndefined();
    await expect(verifyInstalled(good, '1.0.1')).rejects.toThrow(/version 1\.0\.0, expected 1\.0\.1/);
    await expect(verifyInstalled(fakeBuild('1.0.0', 'process.exit(3)'), '1.0.0')).rejects.toThrow(/did not start \(exit code 3\)/);
  }, 30_000);

  // Antigravity runs the sidecar from the plugin folder; Windows then refuses to move it.
  it.runIf(process.platform === 'win32')('leaves a plugin in use untouched and cleans up its staging copy', async () => {
    const { gemini, loc } = profile();
    await install({ source: fakeBuild('1.0.0'), loc, log: silent });
    const holder = spawn(process.execPath, ['-e', HOLD], { cwd: loc.target, stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      await once(holder.stdout!, 'data');
      await expect(install({ source: fakeBuild('1.1.0'), loc, log: silent })).rejects.toMatchObject({ code: 'IN_USE' });
      expect(JSON.parse(readFileSync(join(loc.target, 'plugin.json'), 'utf8')).version).toBe('1.0.0');
      expect(readdirSync(join(gemini, 'config')).filter((n) => n.includes('staging'))).toEqual([]);
    } finally {
      holder.kill();
    }
  });

  it('refuses a corrupted build', async () => {
    const { loc } = profile();
    const src = fakeBuild('1.0.0');
    writeFileSync(join(src, 'sidecars', 'hub', 'main.mjs'), 'tampered');
    await expect(install({ source: src, loc, log: silent })).rejects.toThrow(/checksum/);
    expect(existsSync(loc.target)).toBe(false);
  });

  it('refuses to overwrite a folder that is not ZeroG-AGY Toolkit', async () => {
    const { loc } = profile();
    mkdirSync(loc.target, { recursive: true });
    writeFileSync(join(loc.target, 'plugin.json'), '{"name":"someone-else"}');
    await expect(install({ source: fakeBuild('1.0.0'), loc, log: silent })).rejects.toThrow(/not a ZeroG-AGY-Toolkit plugin/);
    expect(JSON.parse(readFileSync(join(loc.target, 'plugin.json'), 'utf8')).name).toBe('someone-else');
  });

  it('fails clearly when Antigravity has never run', async () => {
    const home = mkdtempSync(join(tmpdir(), 'zerog-empty-'));
    const loc = locations({ ZEROG_GEMINI_DIR: join(home, '.gemini') }, home);
    await expect(install({ source: fakeBuild('1.0.0'), loc, log: silent })).rejects.toThrow(/plugin folder not found/);
  });
});

describe('installer: next to a running version (slots)', () => {
  it('installs the new version as a slot, keeps the running one, and can go back', async () => {
    const { loc } = profile();
    await install({ source: fakeSlotBuild('1.0.0'), loc, log: silent });
    const res = await install({ source: fakeSlotBuild('1.1.0'), loc, log: silent, beforeSwap: inUse, service: notRunning });
    expect(res).toMatchObject({ mode: 'slot', version: '1.1.0', switched: 'next-start' });
    expect(existsSync(join(hub(loc.target), 'app', '1.0.0', 'server.mjs'))).toBe(true);
    expect(readFileSync(join(hub(loc.target), 'app', '1.1.0', 'server.mjs'), 'utf8')).toBe('// server 1.1.0');
    expect(version(loc.target)).toBe('1.1.0');
    expect(readPointer(hub(loc.target))).toMatchObject({ version: '1.1.0', previous: '1.0.0', state: 'pending' });
    expect(res.backup && existsSync(join(res.backup, 'sidecars', 'hub', 'app', '1.0.0'))).toBe(true);
    // No staging leftovers anywhere.
    expect(readdirSync(join(hub(loc.target), 'app')).filter((n) => n.startsWith('.staging'))).toEqual([]);

    let restarted = false;
    const to = await rollback({
      loc,
      log: silent,
      restart: async () => {
        restarted = true;
        return true;
      },
    });
    expect(to).toBe('1.0.0');
    expect(restarted).toBe(true);
    expect(version(loc.target)).toBe('1.0.0');
    expect(readPointer(hub(loc.target))).toMatchObject({ version: '1.0.0' });
  });

  it('asks Antigravity to restart the service and waits for the new version to confirm', async () => {
    const { loc } = profile();
    await install({ source: fakeSlotBuild('1.0.0'), loc, log: silent });
    const res = await install({
      source: fakeSlotBuild('1.2.0'),
      loc,
      log: silent,
      beforeSwap: inUse,
      service: async () => ({ host: true, status: 'RUNNING', running: true }),
      // What the boot loader does once the new slot answered: the pointer becomes "ok".
      restart: async () => {
        const p = readPointer(hub(loc.target))!;
        setTimeout(() => writePointer(hub(loc.target), { ...p, state: 'ok' }), 300);
        return true;
      },
      waitMs: 10_000,
    });
    expect(res).toMatchObject({ mode: 'slot', switched: 'ok' });
  });

  it('never switches to a slot that fails its test run', async () => {
    const { loc } = profile();
    await install({ source: fakeSlotBuild('1.0.0'), loc, log: silent });
    const failing = async () => Promise.reject(new Error('no answer'));
    await expect(install({ source: fakeSlotBuild('1.1.0'), loc, log: silent, beforeSwap: inUse, verify: failing, service: notRunning })).rejects.toMatchObject({ code: 'VERIFY_FAILED', message: expect.stringMatching(/test run.*left as it was/) });
    expect(version(loc.target)).toBe('1.0.0');
    expect(readPointer(hub(loc.target))).toBeNull();
    expect(existsSync(join(hub(loc.target), 'app', '1.1.0'))).toBe(false);
    expect(readdirSync(loc.configDir).filter((n) => n.includes('probe') || n.includes('staging'))).toEqual([]);
  });

  it('refuses an older version next to a running one', async () => {
    const { loc } = profile();
    await install({ source: fakeSlotBuild('1.1.0'), loc, log: silent });
    await expect(install({ source: fakeSlotBuild('1.0.0'), loc, log: silent, beforeSwap: inUse, service: notRunning })).rejects.toThrow(/not newer/);
    expect(version(loc.target)).toBe('1.1.0');
  });

  it('starts a slot build through its loader entry in a throw-away profile', async () => {
    const dir = fakeSlotBuild('1.0.0', answering('1.0.0'));
    await expect(verifyInstalled(dir, '1.0.0', 'app/1.0.0/server.mjs')).resolves.toBeUndefined();
  }, 30_000);
});

describe('uninstaller', () => {
  it('removes only ZeroG, keeps a backup, and never touches conversations', async () => {
    const { gemini, loc } = profile();
    await install({ source: fakeBuild('1.0.0'), loc, log: silent });
    mkdirSync(loc.data, { recursive: true });
    writeFileSync(join(loc.data, 'settings.json'), '{}');
    // The tray icon's state and the command-line launchers go with the plugin; backups stay.
    mkdirSync(join(loc.zerog, 'bin'), { recursive: true });
    writeFileSync(join(loc.zerog, 'bin', 'zerog.cmd'), '@echo off');
    writeFileSync(join(loc.zerog, 'tray-state.json'), '{}');
    const res = await uninstall({ loc, log: silent });
    expect(res.removed).toBe(true);
    expect(existsSync(join(loc.zerog, 'bin'))).toBe(false);
    expect(existsSync(join(loc.zerog, 'tray-state.json'))).toBe(false);
    expect(existsSync(loc.target)).toBe(false);
    expect(res.backup && existsSync(res.backup)).toBe(true);
    expect(existsSync(join(loc.data, 'settings.json'))).toBe(true);
    expect(readFileSync(join(gemini, 'antigravity', 'conversations', 'c.pb'), 'utf8')).toBe('chat');
    expect(existsSync(join(gemini, 'config', 'plugins', 'other-plugin'))).toBe(true);
  });

  it('on Linux, removes the .desktop launcher ZeroG made', async () => {
    const { loc } = profile();
    await install({ source: fakeBuild('1.0.0'), loc, log: silent });
    mkdirSync(join(loc.linuxLauncher, '..'), { recursive: true });
    writeFileSync(loc.linuxLauncher, '# Written by ZeroG-AGY-Toolkit\n[Desktop Entry]\nExec="/usr/bin/antigravity" --remote-debugging-port=0 %U\n');
    await uninstall({ loc, log: silent, platform: 'linux' });
    expect(existsSync(loc.linuxLauncher)).toBe(false);
  });

  it('deletes ZeroG data only when asked', async () => {
    const { gemini, loc } = profile();
    await install({ source: fakeBuild('1.0.0'), loc, log: silent });
    mkdirSync(loc.data, { recursive: true });
    await uninstall({ loc, removeData: true, log: silent });
    expect(existsSync(loc.data)).toBe(false);
    expect(existsSync(join(gemini, 'antigravity', 'conversations', 'c.pb'))).toBe(true);
  });

  it('removes the sign-ins ZeroG saved, never Antigravity’s own', async () => {
    const { loc } = profile();
    await install({ source: fakeBuild('1.0.0'), loc, log: silent });
    const calls: string[][] = [];
    const listing = [
      'Currently stored credentials:',
      '    Target: LegacyGeneric:target=gemini:antigravity',
      '    Target: LegacyGeneric:target=zerog-agy:acct:0123456789ab',
      '    Target: LegacyGeneric:target=zerog-agy:acct:ba9876543210',
      '    Target: LegacyGeneric:target=zerog-agy:backup',
      '    Target: LegacyGeneric:target=zerog-agy:backupx',
    ].join('\r\n');
    const run = async (args: string[]) => {
      calls.push(args);
      return args[0] === '/list' ? listing : 'ok';
    };
    await uninstall({ loc, log: silent, signIns: { run } });
    expect(calls.slice(1)).toEqual([['/delete:zerog-agy:acct:0123456789ab'], ['/delete:zerog-agy:acct:ba9876543210'], ['/delete:zerog-agy:backup']]);
  });

  it('refuses to remove a foreign folder', async () => {
    const { loc } = profile();
    mkdirSync(loc.target, { recursive: true });
    writeFileSync(join(loc.target, 'plugin.json'), '{"name":"x"}');
    await expect(uninstall({ loc, log: silent })).rejects.toThrow(/not a ZeroG-AGY-Toolkit plugin/);
    expect(existsSync(loc.target)).toBe(true);
  });
});

describe('an earlier install running in the same window', () => {
  /** The earlier build's components as its sidecar injects them: the same version found is only reconfigured. */
  function inject(g: Record<string, unknown>, name: string, version: string, log: string[]) {
    const existing = g[name] as { version?: string; configure?: (c: unknown) => void; stats?: () => unknown } | undefined;
    if (existing && existing.version === version) {
      existing.configure?.({});
      return existing.stats?.();
    }
    const api = {
      version,
      configure: () => log.push(`${name} configure`),
      feed: () => log.push(`${name} feed`),
      stats: () => ({ active: true, renders: 7 }),
      dispose: () => {
        log.push(`${name} dispose`);
        if (g[name] === api) delete g[name];
      },
    };
    g[name] = api;
    log.push(`${name} start`);
    return api.stats();
  }

  it('stands its components down and keeps them down when its sidecar puts them back', () => {
    const { script } = legacyWindow();
    const g = globalThis as unknown as Record<string, unknown>;
    const names = [...script.matchAll(/__\w+(?:Enhance|Native)/g)].map((m) => m[0]);
    expect(names).toHaveLength(2);
    const log: string[] = [];
    try {
      for (const n of names) inject(g, n, '0.3.1', log);
      expect((0, eval)(script)).toEqual(names);
      expect(log.filter((l) => l.endsWith('dispose'))).toHaveLength(2);
      // Its sidecar checks for the global, feeds it, and injects the same version again: nothing starts.
      log.length = 0;
      for (const n of names) {
        expect(!!g[n]).toBe(true);
        (g[n] as { feed(x: unknown): void }).feed({});
        expect(inject(g, n, '0.3.1', log)).toMatchObject({ active: false, renders: 7, tripped: expect.stringMatching(/stood down/) });
      }
      expect(log).toEqual([]);
      // The stand-in is never a thenable, and a second pass finds nothing left to do.
      expect((g[names[0]!] as { then?: unknown }).then).toBeUndefined();
      expect((0, eval)(script)).toEqual([]);
    } finally {
      for (const n of names) delete g[n];
    }
  });
});
