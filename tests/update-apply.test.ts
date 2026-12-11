// Installing an update next to the running version, the boot loader's choice of
// version, and every way back: failed starts, missing files, manual rollback.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPackage, rollbackSlot, runningSlot, verifySlot } from '../src/update/apply';
import { readPluginPackage, type PluginPackage } from '../src/update/package';
import { chooseSlot, LEGACY, markHealthy, MAX_PENDING_BOOTS, pruneSlots, readPointer, readRootJournal, retireOlder, ROOT_JOURNAL, writePointer, writeRootJournal } from '../src/update/slots';
import { sha256 } from '../src/update/verify';
import { writeZip } from '../src/update/zip';

const T0 = new Date('2026-12-01T10:00:00Z');

/** An installed plugin folder with the slot layout, as the installer leaves it. */
function installed(version: string, extra: Record<string, string> = {}) {
  const home = mkdtempSync(join(tmpdir(), 'zerog-apply-'));
  const plugin = join(home, 'plugins', 'zerog');
  const files: Record<string, string> = {
    'plugin.json': JSON.stringify({ name: 'zerog', version }),
    'sidecars/hub/sidecar.json': '{"v":1}',
    'sidecars/hub/main.mjs': '// loader 1',
    [`sidecars/hub/app/${version}/server.mjs`]: `// server ${version}`,
    ...extra,
  };
  const manifest: Record<string, string> = {};
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(plugin, rel, '..'), { recursive: true });
    writeFileSync(join(plugin, rel), body);
    manifest[rel] = sha256(body);
  }
  writeFileSync(join(plugin, 'zerog-manifest.json'), JSON.stringify({ name: 'zerog', version, layout: 2, files: manifest }));
  const data = join(home, 'data');
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, 'settings.json'), '{"theme":"dark"}');
  return { home, plugin, hub: join(plugin, 'sidecars', 'hub'), data, backups: join(home, 'backups') };
}

/** A release package as GitHub would serve it, read the way the updater reads it. */
function release(version: string, opts: { layout?: number; loader?: string; extra?: Record<string, string> } = {}): PluginPackage {
  const top = `ZeroG-AGY-Toolkit-v${version}`;
  const plugin: Record<string, string> = {
    'plugin.json': JSON.stringify({ name: 'zerog', version }),
    'sidecars/hub/sidecar.json': '{"v":1}',
    'sidecars/hub/main.mjs': opts.loader ?? '// loader 2',
    [`sidecars/hub/app/${version}/server.mjs`]: `// server ${version}`,
    [`sidecars/hub/app/${version}/ui/index.html`]: `<p>${version}</p>`,
    ...opts.extra,
  };
  const manifest: Record<string, string> = {};
  const files = Object.entries(plugin).map(([rel, body]) => {
    manifest[rel] = sha256(body);
    return { path: `${top}/dist/zerog/${rel}`, data: Buffer.from(body) };
  });
  files.push({ path: `${top}/dist/zerog/zerog-manifest.json`, data: Buffer.from(JSON.stringify({ name: 'zerog', version, layout: opts.layout ?? 2, files: manifest })) });
  return readPluginPackage(writeZip(files));
}

const read = (dir: string, rel: string) => readFileSync(join(dir, ...rel.split('/')), 'utf8');
const plenty = async () => 10 * 1024 ** 3;

describe('applying an update', () => {
  it('writes the new version as its own slot and switches on the next start, with backups', async () => {
    const p = installed('1.0.0');
    const stages: string[] = [];
    const res = await applyPackage({ pluginDir: p.plugin, pkg: release('1.1.0', { extra: { 'assets/new.txt': 'new' } }), updateId: 'u1', dataDir: p.data, backupRoot: p.backups, now: T0, diskFree: plenty, onStage: (s) => stages.push(s) });
    expect(stages).toEqual(['backup', 'apply']);
    expect(res).toMatchObject({ from: '1.0.0', version: '1.1.0' });
    // Running slot untouched, new slot complete.
    expect(read(p.hub, 'app/1.0.0/server.mjs')).toBe('// server 1.0.0');
    expect(read(p.hub, 'app/1.1.0/ui/index.html')).toBe('<p>1.1.0</p>');
    // Files outside the slot replaced, the old ones kept.
    expect(read(p.plugin, 'sidecars/hub/main.mjs')).toBe('// loader 2');
    expect(read(res.rootBackup!, 'sidecars/hub/main.mjs')).toBe('// loader 1');
    // The loader first, so whichever loader starts next knows the journal of an unfinished swap.
    expect(res.replaced[0]).toBe('sidecars/hub/main.mjs');
    expect(res.replaced.sort()).toEqual(['assets/new.txt', 'plugin.json', 'sidecars/hub/main.mjs', 'zerog-manifest.json']);
    expect(readRootJournal(p.hub)).toBeNull();
    // Full backups of the plugin and of ZeroG's data.
    expect(read(res.pluginBackup, 'sidecars/hub/app/1.0.0/server.mjs')).toBe('// server 1.0.0');
    expect(read(res.dataBackup!, 'settings.json')).toBe('{"theme":"dark"}');
    expect(readPointer(p.hub)).toMatchObject({ version: '1.1.0', previous: '1.0.0', state: 'pending', attempts: 0, updateId: 'u1' });
    expect(await verifySlot(p.plugin, '1.1.0')).toEqual([]);
    expect(readdirSync(join(p.hub, 'app')).filter((n) => n.startsWith('.staging'))).toEqual([]);
  });

  it('refuses older versions, foreign folders, packages without slots and a full disk', async () => {
    const p = installed('1.1.0');
    const base = { pluginDir: p.plugin, updateId: 'u', backupRoot: p.backups, diskFree: plenty };
    await expect(applyPackage({ ...base, pkg: release('1.0.0') })).rejects.toMatchObject({ code: 'downgrade' });
    await expect(applyPackage({ ...base, pkg: release('1.1.0') })).rejects.toMatchObject({ code: 'downgrade' });
    await expect(applyPackage({ ...base, pkg: release('1.2.0', { layout: 1 }) })).rejects.toMatchObject({ code: 'bad_package' });
    await expect(applyPackage({ ...base, pkg: release('1.2.0'), diskFree: async () => 1024 })).rejects.toMatchObject({ code: 'disk_space' });
    writeFileSync(join(p.plugin, 'plugin.json'), '{"name":"someone-else"}');
    await expect(applyPackage({ ...base, pkg: release('1.2.0') })).rejects.toMatchObject({ code: 'not_zerog' });
    // Nothing was switched by any of them.
    expect(readPointer(p.hub)).toBeNull();
    expect(existsSync(join(p.hub, 'app', '1.2.0'))).toBe(false);
  });

  it('leaves the running version as it was when the switch fails', async () => {
    const p = installed('1.0.0');
    await expect(
      applyPackage({
        pluginDir: p.plugin,
        pkg: release('1.1.0', { extra: { 'assets/new.txt': 'new' } }),
        updateId: 'u',
        backupRoot: p.backups,
        diskFree: plenty,
        beforeSwitch: () => {
          throw new Error('power cut');
        },
      }),
    ).rejects.toMatchObject({ code: 'write_failed' });
    expect(read(p.plugin, 'plugin.json')).toContain('1.0.0');
    expect(read(p.plugin, 'sidecars/hub/main.mjs')).toBe('// loader 1');
    expect(existsSync(join(p.plugin, 'assets', 'new.txt'))).toBe(false);
    // The running version is pinned: the unfinished slot is never started.
    expect(readPointer(p.hub)).toMatchObject({ version: '1.0.0', state: 'ok' });
    // Put back in the same run: no journal and no copies are left for the next start.
    expect(readRootJournal(p.hub)).toBeNull();
    expect(readdirSync(join(p.hub, 'app')).filter((n) => n.startsWith('.'))).toEqual([]);
    expect(chooseSlot(p.hub).version).toBe('1.0.0');
  });

  it('puts the files outside the slot back at the next start when ZeroG stopped while replacing them', async () => {
    const p = installed('1.0.0');
    let stopped!: () => void;
    const atSwitch = new Promise<void>((resolve) => {
      stopped = resolve;
    });
    // ZeroG goes down right before the switch: nothing after this point ever runs.
    void applyPackage({
      pluginDir: p.plugin,
      pkg: release('1.1.0', { extra: { 'assets/new.txt': 'new' } }),
      updateId: 'u-stop',
      backupRoot: p.backups,
      diskFree: plenty,
      beforeSwitch: () => {
        stopped();
        return new Promise<void>(() => {});
      },
    });
    await atSwitch;
    expect(readPointer(p.hub)).toMatchObject({ version: '1.0.0', state: 'ok' });
    expect(read(p.plugin, 'sidecars/hub/main.mjs')).toBe('// loader 2');
    // Had it stopped one file earlier, the folder would hold a mix of both versions.
    writeFileSync(join(p.plugin, 'plugin.json'), JSON.stringify({ name: 'zerog', version: '1.0.0' }));
    const journal = readRootJournal(p.hub)!;
    expect(journal).toMatchObject({ format: 1, updateId: 'u-stop', rootBackup: expect.stringMatching(/^\.root-1\.0\.0-/) });
    // A cleanup in between (the running version's start-up) keeps the copies the journal still needs.
    pruneSlots(p.hub, ['1.0.0']);
    expect(existsSync(join(p.hub, 'app', journal.rootBackup))).toBe(true);

    // The next start: the loader puts every file back before it picks the slot.
    const next = chooseSlot(p.hub, { pluginDir: p.plugin });
    expect(next.version).toBe('1.0.0');
    expect(next.recovered?.sort()).toEqual(['plugin.json', 'sidecars/hub/main.mjs', 'zerog-manifest.json']);
    expect(read(p.plugin, 'sidecars/hub/main.mjs')).toBe('// loader 1');
    expect(read(p.plugin, 'plugin.json')).toContain('"1.0.0"');
    expect(existsSync(join(p.plugin, 'assets', 'new.txt'))).toBe(false);
    expect(await verifySlot(p.plugin, '1.0.0')).toEqual([]);
    // Only then are the journal and the copies removed; the start after that has nothing to do.
    expect(readRootJournal(p.hub)).toBeNull();
    expect(readdirSync(join(p.hub, 'app')).filter((n) => n.startsWith('.'))).toEqual([]);
    expect(chooseSlot(p.hub, { pluginDir: p.plugin }).recovered).toBeUndefined();
  });

  it('keeps the new files when ZeroG stopped after the switch, before the journal was removed', async () => {
    const p = installed('1.0.0');
    const res = await applyPackage({ pluginDir: p.plugin, pkg: release('1.1.0'), updateId: 'u-done', backupRoot: p.backups, diskFree: plenty });
    // A finished update leaves no journal.
    expect(existsSync(join(p.hub, 'app', ROOT_JOURNAL))).toBe(false);
    writeRootJournal(p.hub, { format: 1, updateId: 'u-done', rootBackup: basename(res.rootBackup!), at: T0.toISOString() });
    const next = chooseSlot(p.hub, { pluginDir: p.plugin });
    // The pointer names that update: the switch happened, so nothing is put back.
    expect(next).toMatchObject({ version: '1.1.0' });
    expect(next.recovered).toBeUndefined();
    expect(read(p.plugin, 'sidecars/hub/main.mjs')).toBe('// loader 2');
    expect(readRootJournal(p.hub)).toBeNull();
    // The copies stay with the pointer, for a rollback.
    expect(existsSync(res.rootBackup!)).toBe(true);
  });

  it('drops a damaged journal without touching any file', () => {
    const p = installed('1.0.0');
    writeFileSync(join(p.hub, 'app', ROOT_JOURNAL), JSON.stringify({ format: 1, updateId: 'x', rootBackup: '../../../elsewhere' }));
    expect(readRootJournal(p.hub)).toBeNull();
    expect(chooseSlot(p.hub, { pluginDir: p.plugin })).toMatchObject({ version: '1.0.0' });
    expect(existsSync(join(p.hub, 'app', ROOT_JOURNAL))).toBe(false);
    expect(read(p.plugin, 'sidecars/hub/main.mjs')).toBe('// loader 1');
  });

  it('repairs the same version in place for the installer', async () => {
    const p = installed('1.0.0');
    writeFileSync(join(p.hub, 'app', '1.0.0', 'server.mjs'), 'corrupted');
    const pkg = release('1.0.0');
    await applyPackage({ pluginDir: p.plugin, pkg, updateId: 'repair', backupRoot: p.backups, allowSame: true, diskFree: plenty });
    expect(read(p.hub, 'app/1.0.0/server.mjs')).toBe('// server 1.0.0');
  });
});

describe('boot loader choice', () => {
  it('runs the newest slot without a pointer and ignores leftovers', () => {
    const p = installed('1.0.0');
    mkdirSync(join(p.hub, 'app', '.staging-2.0.0-abcd'), { recursive: true });
    mkdirSync(join(p.hub, 'app', 'not-a-version'), { recursive: true });
    expect(chooseSlot(p.hub)).toMatchObject({ version: '1.0.0', pointer: null });
    expect(runningSlot(p.plugin)).toBe('1.0.0');
  });

  it('gives a new version a limited number of starts to prove itself, then goes back', async () => {
    const p = installed('1.0.0');
    await applyPackage({ pluginDir: p.plugin, pkg: release('1.1.0'), updateId: 'u2', dataDir: p.data, backupRoot: p.backups, now: T0, diskFree: plenty });
    // The new version migrates a data file, then never reports itself healthy.
    writeFileSync(join(p.data, 'settings.json'), '{"theme":"dark","migrated":true}');
    writeFileSync(join(p.data, 'untouched.json'), 'old');
    utimesSync(join(p.data, 'untouched.json'), new Date(T0.getTime() - 60_000), new Date(T0.getTime() - 60_000));
    for (let i = 1; i <= MAX_PENDING_BOOTS; i++) {
      const c = chooseSlot(p.hub, { pluginDir: p.plugin, dataDir: p.data });
      expect(c.version).toBe('1.1.0');
      expect(c.pointer?.attempts).toBe(i);
    }
    const back = chooseSlot(p.hub, { pluginDir: p.plugin, dataDir: p.data, now: new Date(T0.getTime() + 60_000) });
    expect(back).toMatchObject({ version: '1.0.0', reverted: { from: '1.1.0', to: '1.0.0', reason: 'start_failed', updateId: 'u2' } });
    expect(readPointer(p.hub)).toMatchObject({ version: '1.0.0', state: 'ok' });
    // Files outside the slot and the migrated data are back as they were.
    expect(read(p.plugin, 'plugin.json')).toContain('"1.0.0"');
    expect(read(p.plugin, 'sidecars/hub/main.mjs')).toBe('// loader 1');
    expect(read(p.data, 'settings.json')).toBe('{"theme":"dark"}');
    expect(read(p.data, 'untouched.json')).toBe('old');
  });

  it('keeps a version that reported itself healthy', async () => {
    const p = installed('1.0.0');
    await applyPackage({ pluginDir: p.plugin, pkg: release('1.1.0'), updateId: 'u', backupRoot: p.backups, diskFree: plenty });
    chooseSlot(p.hub);
    expect(markHealthy(p.hub, '1.1.0')).toMatchObject({ state: 'ok', attempts: 0 });
    expect(markHealthy(p.hub, '1.1.0')).toBeNull();
    for (let i = 0; i < 5; i++) expect(chooseSlot(p.hub).version).toBe('1.1.0');
  });

  it('goes back when the new slot is missing from disk', async () => {
    const p = installed('1.0.0');
    await applyPackage({ pluginDir: p.plugin, pkg: release('1.1.0'), updateId: 'u', backupRoot: p.backups, diskFree: plenty });
    const { rmSync } = await import('node:fs');
    rmSync(join(p.hub, 'app', '1.1.0'), { recursive: true });
    expect(chooseSlot(p.hub, { pluginDir: p.plugin })).toMatchObject({ version: '1.0.0', reverted: { reason: 'missing' } });
  });

  it('ignores a legacy pointer once the loader is back', () => {
    const p = installed('1.0.0');
    writePointer(p.hub, { format: 1, version: LEGACY, state: 'ok', attempts: 0, updatedAt: T0.toISOString() });
    expect(chooseSlot(p.hub).version).toBe('1.0.0');
  });
});

describe('rollback and cleanup', () => {
  it('goes back to the previous version on request, removing files the update added', async () => {
    const p = installed('1.0.0');
    await applyPackage({ pluginDir: p.plugin, pkg: release('1.1.0', { extra: { 'assets/new.txt': 'new' } }), updateId: 'u', backupRoot: p.backups, diskFree: plenty });
    markHealthy(p.hub, '1.1.0');
    const back = rollbackSlot(p.plugin, 'manual');
    expect(back).toMatchObject({ version: '1.0.0', rolledBack: { from: '1.1.0', reason: 'manual' } });
    expect(read(p.plugin, 'plugin.json')).toContain('"1.0.0"');
    expect(existsSync(join(p.plugin, 'assets', 'new.txt'))).toBe(false);
    expect(chooseSlot(p.hub).version).toBe('1.0.0');
  });

  it('has nothing to roll back to on a fresh install', () => {
    const p = installed('1.0.0');
    expect(rollbackSlot(p.plugin, 'manual')).toBeNull();
  });

  it('prunes old slots and leftovers but keeps the running and previous ones', async () => {
    const p = installed('1.0.0');
    await applyPackage({ pluginDir: p.plugin, pkg: release('1.1.0'), updateId: 'a', backupRoot: p.backups, diskFree: plenty });
    markHealthy(p.hub, '1.1.0');
    await applyPackage({ pluginDir: p.plugin, pkg: release('1.2.0'), updateId: 'b', backupRoot: p.backups, diskFree: plenty, now: new Date(Date.now() + 1000) });
    markHealthy(p.hub, '1.2.0');
    mkdirSync(join(p.hub, 'app', '.staging-9.9.9-dead'), { recursive: true });
    const removed = pruneSlots(p.hub, ['1.2.0', readPointer(p.hub)?.previous]);
    expect(removed).toContain('1.0.0');
    expect(removed).toContain('.staging-9.9.9-dead');
    const left = readdirSync(join(p.hub, 'app'));
    expect(left).toContain('1.1.0');
    expect(left).toContain('1.2.0');
    // The root backup of the current switch stays, for a rollback.
    expect(left.filter((n) => n.startsWith('.root-'))).toHaveLength(1);
  });

  it('keeps one version to go back to once the new one has proven itself, until the next one has', async () => {
    const p = installed('1.0.0');
    const base = { pluginDir: p.plugin, dataDir: p.data, backupRoot: p.backups, diskFree: plenty };
    await applyPackage({ ...base, pkg: release('1.1.0'), updateId: 'a', now: T0 });
    markHealthy(p.hub, '1.1.0');
    expect(retireOlder(p.hub, '1.1.0')).toEqual([]);
    const first = readPointer(p.hub)!;
    expect(first).toMatchObject({ version: '1.1.0', state: 'ok', previous: '1.0.0', updateId: 'a' });
    expect(existsSync(first.rootBackup!) && existsSync(first.dataBackup!)).toBe(true);

    await applyPackage({ ...base, pkg: release('1.2.0', { loader: '// loader 3' }), updateId: 'b', now: new Date(T0.getTime() + 60_000) });
    // On probation, 1.1.0's own way back rides along, and nothing is removed yet.
    expect(readPointer(p.hub)).toMatchObject({ version: '1.2.0', previous: '1.1.0', state: 'pending', before: { previous: '1.0.0', rootBackup: first.rootBackup, dataBackup: first.dataBackup, appliedAt: first.appliedAt, updateId: 'a' } });
    expect(retireOlder(p.hub, '1.2.0')).toEqual([]);
    // Its data copy is kept next to the new one.
    expect(readdirSync(p.backups).filter((n) => n.startsWith('data-'))).toHaveLength(2);

    markHealthy(p.hub, '1.2.0');
    expect(readPointer(p.hub)).not.toHaveProperty('before');
    const removed = retireOlder(p.hub, '1.2.0');
    expect(removed).toContain('1.0.0');
    expect(removed).toContain(basename(first.rootBackup!));
    expect(readdirSync(join(p.hub, 'app')).filter((n) => !n.startsWith('.'))).toEqual(['1.1.0', '1.2.0']);
    // The way back is to 1.1.0, with the files outside the slot as 1.1.0 had them.
    expect(rollbackSlot(p.plugin, 'manual', p.data)).toMatchObject({ version: '1.1.0', rolledBack: { from: '1.2.0', reason: 'manual' } });
    expect(read(p.plugin, 'sidecars/hub/main.mjs')).toBe('// loader 2');
    expect(read(p.plugin, 'plugin.json')).toContain('"1.1.0"');
    expect(readPointer(p.hub)).not.toHaveProperty('previous');
  });

  it('an undone update brings back the way back it replaced, as far as it is still on disk', async () => {
    const p = installed('1.0.0');
    const base = { pluginDir: p.plugin, dataDir: p.data, backupRoot: p.backups, diskFree: plenty };
    await applyPackage({ ...base, pkg: release('1.1.0'), updateId: 'a', now: T0 });
    markHealthy(p.hub, '1.1.0');
    const first = readPointer(p.hub)!;
    await applyPackage({ ...base, pkg: release('1.2.0'), updateId: 'b', now: new Date(T0.getTime() + 60_000) });
    const pending = readPointer(p.hub)!;

    // Undone (its start-up check failed): back on 1.1.0 with 1.0.0 to go back to, as before the update.
    expect(rollbackSlot(p.plugin, 'validation_failed', p.data)).toMatchObject({ version: '1.1.0', previous: '1.0.0', rootBackup: first.rootBackup, dataBackup: first.dataBackup, appliedAt: first.appliedAt, updateId: 'a', rolledBack: { from: '1.2.0', updateId: 'b' } });
    expect(readPointer(p.hub)).not.toHaveProperty('before');

    // A copy that is gone is left out; without the slot to go back to, there is no way back at all.
    writePointer(p.hub, pending);
    rmSync(first.dataBackup!, { recursive: true });
    const back = rollbackSlot(p.plugin, 'start_failed', p.data)!;
    expect(back).toMatchObject({ version: '1.1.0', previous: '1.0.0', rootBackup: first.rootBackup });
    expect(back).not.toHaveProperty('dataBackup');
    writePointer(p.hub, pending);
    rmSync(join(p.hub, 'app', '1.0.0'), { recursive: true });
    expect(rollbackSlot(p.plugin, 'start_failed', p.data)).not.toHaveProperty('previous');
    // A damaged one gives nothing either.
    writePointer(p.hub, { ...pending, before: { previous: '../../elsewhere' } });
    expect(rollbackSlot(p.plugin, 'start_failed', p.data)).not.toHaveProperty('previous');
  });
});
