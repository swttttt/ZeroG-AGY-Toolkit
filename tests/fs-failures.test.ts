// What the file system does wrong now and then, played back: a full disk in the middle of a
// write, and a folder that cannot be renamed for a moment right after it was written (on Windows
// a virus scanner or the search indexer still has a file in it open).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { install, locations } from '../src/installer/lib';
import { writeFileAtomic } from '../src/server/store/atomic';
import { applyPackage } from '../src/update/apply';
import { readPluginPackage } from '../src/update/package';
import { readPointer } from '../src/update/slots';
import { installed, releaseZip } from './update-fixtures';

const fault = vi.hoisted(() => ({
  /** Renames whose source matches fail with EPERM, this many times. */
  rename: { match: null as RegExp | null, times: 0, failed: 0 },
  /** Writes through a file handle fail with ENOSPC. */
  diskFull: false,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  const error = (code: string, what: string) => Object.assign(new Error(`${code}: ${what}`), { code });
  return {
    ...real,
    rename: async (from: string, to: string) => {
      const r = fault.rename;
      if (r.match?.test(String(from)) && r.times > 0) {
        r.times--;
        r.failed++;
        throw error('EPERM', `operation not permitted, rename '${from}' -> '${to}'`);
      }
      return real.rename(from, to);
    },
    open: async (...args: Parameters<typeof real.open>) => {
      const handle = await real.open(...args);
      if (!fault.diskFull) return handle;
      return {
        writeFile: async () => {
          throw error('ENOSPC', 'no space left on device, write');
        },
        sync: () => handle.sync(),
        close: () => handle.close(),
      };
    },
  };
});

afterEach(() => {
  fault.rename = { match: null, times: 0, failed: 0 };
  fault.diskFull = false;
});

describe('a write that fails', () => {
  it('leaves no temporary file behind, and the file as it was', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-full-'));
    const file = join(dir, 'usage-records.json');
    await writeFileAtomic(file, '{"v":1}');
    fault.diskFull = true;
    // A cache that retries every few seconds on a full disk: each attempt cleans up after itself.
    for (let i = 0; i < 3; i++) await expect(writeFileAtomic(file, '{"v":2}')).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(readdirSync(dir)).toEqual(['usage-records.json']);
    expect(readFileSync(file, 'utf8')).toBe('{"v":1}');
  });

  it('removes the temporary file when the rename keeps failing too', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-locked-'));
    const file = join(dir, 'settings.json');
    fault.rename = { match: /settings\.json\.\d+\.[0-9a-f]{8}\.tmp$/, times: 100, failed: 0 };
    await expect(writeFileAtomic(file, '{}')).rejects.toMatchObject({ code: 'EPERM' });
    expect(fault.rename.failed).toBeGreaterThan(1);
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('renaming a folder that was just written', () => {
  it('the new version slot of an update is renamed once the folder is free', async () => {
    const p = installed('1.0.0');
    fault.rename = { match: /[\\/]\.staging-1\.1\.0-[0-9a-f]+$/, times: 3, failed: 0 };
    const res = await applyPackage({ pluginDir: p.plugin, pkg: readPluginPackage(releaseZip('1.1.0')), updateId: 'u', backupRoot: p.backups, diskFree: async () => 10 * 1024 ** 3 });
    expect(fault.rename.failed).toBe(3);
    expect(res.version).toBe('1.1.0');
    expect(readFileSync(join(p.hub, 'app', '1.1.0', 'server.mjs'), 'utf8')).toBe('// server 1.1.0');
    expect(readdirSync(join(p.hub, 'app')).filter((n) => n.startsWith('.staging'))).toEqual([]);
    expect(readPointer(p.hub)).toMatchObject({ version: '1.1.0', state: 'pending' });
  });

  it('an update whose slot folder stays busy is refused, and leaves nothing behind', async () => {
    const p = installed('1.0.0');
    fault.rename = { match: /[\\/]\.staging-1\.1\.0-[0-9a-f]+$/, times: 1000, failed: 0 };
    await expect(applyPackage({ pluginDir: p.plugin, pkg: readPluginPackage(releaseZip('1.1.0')), updateId: 'u', backupRoot: p.backups, diskFree: async () => 10 * 1024 ** 3 })).rejects.toMatchObject({
      code: 'write_failed',
    });
    expect(readdirSync(join(p.hub, 'app'))).toEqual(['1.0.0']);
    expect(readPointer(p.hub)).toMatchObject({ version: '1.0.0', state: 'ok' });
  }, 15_000);

  it('the installer moves the staged copy into place once the folder is free', async () => {
    const home = mkdtempSync(join(tmpdir(), 'zerog-home-'));
    const gemini = join(home, '.gemini');
    mkdirSync(join(gemini, 'config', 'plugins'), { recursive: true });
    const loc = locations({ ZEROG_GEMINI_DIR: gemini, ZEROG_BACKUP_DIR: join(home, 'backups') }, home);
    const build = (version: string) => {
      const dir = mkdtempSync(join(tmpdir(), 'zerog-build-'));
      const files: Record<string, string> = { 'plugin.json': JSON.stringify({ name: 'zerog', version }), 'sidecars/hub/main.mjs': `// v${version}`, 'sidecars/hub/sidecar.json': '{}' };
      const manifest: Record<string, string> = {};
      for (const [rel, body] of Object.entries(files)) {
        mkdirSync(join(dir, rel, '..'), { recursive: true });
        writeFileSync(join(dir, rel), body);
        manifest[rel] = createHash('sha256').update(body).digest('hex');
      }
      writeFileSync(join(dir, 'zerog-manifest.json'), JSON.stringify({ name: 'zerog', version, files: manifest }));
      return dir;
    };
    // Antigravity is not running: nothing to restart.
    const service = async () => ({ host: false, status: null, running: false });
    const staged = new RegExp(`[\\\\/]\\.zerog-staging-${process.pid}$`);
    fault.rename = { match: staged, times: 3, failed: 0 };
    await install({ source: build('1.0.0'), loc, log: () => {}, service });
    expect(fault.rename.failed).toBe(3);
    expect(JSON.parse(readFileSync(join(loc.target, 'plugin.json'), 'utf8')).version).toBe('1.0.0');

    // Over an installed copy: busy for a moment, then in place; the previous copy is in the backups.
    fault.rename = { match: staged, times: 2, failed: 0 };
    const res = await install({ source: build('1.1.0'), loc, log: () => {}, service });
    expect(fault.rename.failed).toBe(2);
    expect(JSON.parse(readFileSync(join(loc.target, 'plugin.json'), 'utf8')).version).toBe('1.1.0');
    expect(res.backup && existsSync(res.backup)).toBe(true);
    expect(existsSync(loc.staging)).toBe(false);

    // Busy for good: the previous version is put back where it was.
    fault.rename = { match: staged, times: 10_000, failed: 0 };
    await expect(install({ source: build('1.2.0'), loc, log: () => {}, service })).rejects.toMatchObject({ code: 'EPERM' });
    expect(JSON.parse(readFileSync(join(loc.target, 'plugin.json'), 'utf8')).version).toBe('1.1.0');
    expect(existsSync(loc.staging)).toBe(false);
  }, 20_000);
});
