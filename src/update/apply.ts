// Puts a verified package into an installed plugin folder without touching
// anything that is in use: the new build goes into its own slot, the few files
// outside the slot are swapped one atomic rename at a time (with the previous
// copies kept, and a journal that has the next start undo a swap that stopped
// half-way), and the switch itself is the single rename of active.json.
// The previous version stays on disk, so going back is another pointer flip; it
// stays after the new one has proven itself too, until the next update does.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { renameWhenFree } from '../server/store/atomic.js';
import { BUILD_MANIFEST, PLUGIN_ID, type PluginPackage } from './package.js';
import { compareSemver, isSemver, parseSemver } from './semver.js';
import { clearRootJournal, CREATED_LIST, hasSlot, LEGACY, listSlots, readPointer, restoreRootFiles, revertPointer, SLOTS_DIR, SLOT_ENTRY, writeFileAtomicSync, writePointer, writeRootJournal, type SlotPointer, type WayBack } from './slots.js';
import { sha256 } from './verify.js';

export const HUB = 'sidecars/hub';
export const SLOT_PREFIX = `${HUB}/${SLOTS_DIR}/`;
/** The boot loader Antigravity starts (src/loader/main.ts). */
const LOADER = `${HUB}/main.mjs`;
/** Full copies of the plugin folder and of ZeroG's data kept in the backup folder: the latest of each. */
export const KEEP_PLUGIN_BACKUPS = 1;
export const KEEP_DATA_BACKUPS = 1;
/** Data files above this size (caches) are not copied into the pre-update backup. */
const DATA_FILE_LIMIT = 32 * 1024 * 1024;

export class ApplyError extends Error {
  constructor(
    readonly code: 'not_installed' | 'not_zerog' | 'downgrade' | 'disk_space' | 'bad_package' | 'in_use' | 'write_failed',
    message: string,
  ) {
    super(message);
    this.name = 'ApplyError';
  }
}

export const hubDirOf = (pluginDir: string): string => join(pluginDir, ...HUB.split('/'));

/** The version the plugin folder runs now: its slot, or "legacy" for the pre-0.4 layout. */
export function runningSlot(pluginDir: string): string | null {
  const hub = hubDirOf(pluginDir);
  const pointer = readPointer(hub);
  if (pointer && pointer.version !== LEGACY && hasSlot(hub, pointer.version)) return pointer.version;
  const newest = listSlots(hub)[0];
  if (newest) return newest;
  return existsSync(join(hub, 'main.mjs')) ? LEGACY : null;
}

export async function readPluginVersion(pluginDir: string): Promise<string | null> {
  try {
    const m = JSON.parse(await readFile(join(pluginDir, 'plugin.json'), 'utf8')) as { name?: string; version?: string };
    return m.name === PLUGIN_ID && typeof m.version === 'string' ? m.version : null;
  } catch {
    return null;
  }
}

/** Free bytes on the volume holding `dir`, or null when the system does not say. */
export async function freeBytes(dir: string): Promise<number | null> {
  try {
    const s = await statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

const stamp = (d: Date) => d.toISOString().replace(/[:.]/g, '-').slice(0, 23);

/** Keeps the newest `keep` folders named `prefix…` in `dir`, and `spare` whatever its age. */
async function prune(dir: string, prefix: string, keep: number, spare?: string): Promise<void> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.startsWith(prefix) && n !== spare).sort();
  for (const old of names.slice(0, Math.max(0, names.length - keep))) await rm(join(dir, old), { recursive: true, force: true }).catch(() => {});
}

/** A full copy of the installed plugin folder, named like the installer's own backups so `install --restore` finds it. */
export async function backupPluginFolder(pluginDir: string, backupRoot: string, version: string, reason: string, now = new Date()): Promise<string> {
  await mkdir(backupRoot, { recursive: true });
  const dest = join(backupRoot, `${PLUGIN_ID}-${stamp(now)}-${version}-${reason}`);
  await cp(pluginDir, dest, {
    recursive: true,
    // Leftovers of an unfinished update are not worth keeping.
    filter: (src) => !/[\\/]\.staging-[^\\/]*$/.test(src),
  });
  await prune(backupRoot, `${PLUGIN_ID}-`, KEEP_PLUGIN_BACKUPS);
  return dest;
}

/**
 * ZeroG's own settings and records (not caches), copied before a switch so a rollback can bring them
 * back. Only the newest copy is kept, and `spare` (the copy the way back to the version before
 * still names).
 */
export async function backupDataFolder(dataDir: string, backupRoot: string, version: string, now = new Date(), spare?: string): Promise<string | null> {
  if (!dataDir || !existsSync(dataDir)) return null;
  const dest = join(backupRoot, `data-${stamp(now)}-${version}`);
  await mkdir(dest, { recursive: true });
  const walk = async (from: string, to: string, depth: number) => {
    for (const entry of await readdir(from, { withFileTypes: true })) {
      const src = join(from, entry.name);
      if (entry.isDirectory()) {
        if (depth < 2 && entry.name !== 'cache') await walk(src, join(to, entry.name), depth + 1);
        continue;
      }
      if (!entry.isFile() || entry.name.endsWith('.tmp')) continue;
      if ((await stat(src)).size > DATA_FILE_LIMIT) continue;
      await mkdir(to, { recursive: true });
      await cp(src, join(to, entry.name));
    }
  };
  await walk(dataDir, dest, 0);
  await prune(backupRoot, 'data-', KEEP_DATA_BACKUPS, spare ? basename(spare) : undefined);
  return dest;
}

export interface ApplyOptions {
  pluginDir: string;
  pkg: PluginPackage;
  updateId: string;
  /** ZeroG's data folder; copied before the switch. */
  dataDir?: string;
  /** Where full copies go (~/.zerog/backups). */
  backupRoot: string;
  /** Allow putting the same version in again (the installer's repair); never an older one. */
  allowSame?: boolean;
  now?: Date;
  log?: (message: string) => void;
  /** Free space of a folder; replaced in tests. */
  diskFree?: (dir: string) => Promise<number | null>;
  /** Told when the backups are done and the new files start to be written. */
  onStage?: (stage: 'backup' | 'apply') => void;
  /** Test hook: runs after everything is in place, right before the switch. */
  beforeSwitch?: () => void | Promise<void>;
}

export interface ApplyResult {
  from: string;
  version: string;
  slotDir: string;
  pointer: SlotPointer;
  pluginBackup: string;
  dataBackup: string | null;
  rootBackup: string | null;
  /** Files outside the slot that were replaced or added. */
  replaced: string[];
}

function isOwnPlugin(raw: string): boolean {
  try {
    return (JSON.parse(raw) as { name?: string }).name === PLUGIN_ID;
  } catch {
    return false;
  }
}

/**
 * Installs `pkg` as a new slot of the plugin in `pluginDir` and switches to it on the next start.
 * Nothing in use is replaced: the running slot stays, and the files outside the slot are written
 * by rename. Throws before the switch on any problem, leaving the running version as it was.
 */
export async function applyPackage(opts: ApplyOptions): Promise<ApplyResult> {
  const { pluginDir, pkg } = opts;
  const now = opts.now ?? new Date();
  const log = opts.log ?? (() => {});
  const pluginJson = await readFile(join(pluginDir, 'plugin.json'), 'utf8').catch(() => null);
  if (pluginJson === null) throw new ApplyError('not_installed', `ZeroG is not installed at ${pluginDir}`);
  if (!isOwnPlugin(pluginJson)) throw new ApplyError('not_zerog', `${pluginDir} is not a ZeroG plugin folder; refusing to touch it`);
  if ((pkg.manifest.layout ?? 1) < 2 || !pkg.files.has(`${SLOT_PREFIX}${pkg.version}/${SLOT_ENTRY}`) || !pkg.files.has(LOADER)) {
    throw new ApplyError('bad_package', 'this package cannot be applied in place (no version slot)');
  }
  const hub = hubDirOf(pluginDir);
  const from = runningSlot(pluginDir);
  if (!from) throw new ApplyError('not_installed', `no ZeroG build found in ${pluginDir}`);
  const installed = from === LEGACY ? await readPluginVersion(pluginDir) : from;
  if (installed && isSemver(installed)) {
    const cmp = compareSemver(pkg.version, installed);
    if (cmp < 0 || (cmp === 0 && !opts.allowSame)) throw new ApplyError('downgrade', `version ${pkg.version} is not newer than the installed ${installed}`);
  }

  // The running version's own way back (to the version before it): if this update is undone, it
  // comes back with that version (revertPointer), so its data copy is not pruned below either.
  const outgoing = readPointer(hub);
  const before: WayBack | null =
    from !== LEGACY && from !== pkg.version && outgoing?.version === from && outgoing.state === 'ok' && outgoing.previous
      ? {
          previous: outgoing.previous,
          ...(outgoing.rootBackup ? { rootBackup: outgoing.rootBackup } : {}),
          ...(outgoing.dataBackup ? { dataBackup: outgoing.dataBackup } : {}),
          ...(outgoing.appliedAt ? { appliedAt: outgoing.appliedAt } : {}),
          ...(outgoing.updateId ? { updateId: outgoing.updateId } : {}),
        }
      : null;

  const need = pkg.bytes * 3 + 16 * 1024 * 1024;
  const free = await (opts.diskFree ?? freeBytes)(pluginDir);
  if (free !== null && free < need) throw new ApplyError('disk_space', `not enough free disk space: ${Math.round(free / 1048576)} MiB free, ${Math.round(need / 1048576)} MiB needed`);

  // 1. Backups first: the whole plugin folder, and ZeroG's data.
  opts.onStage?.('backup');
  const pluginBackup = await backupPluginFolder(pluginDir, opts.backupRoot, installed ?? from, 'update', now);
  log(`backup of the installed plugin: ${pluginBackup}`);
  const dataBackup = opts.dataDir ? await backupDataFolder(opts.dataDir, opts.backupRoot, installed ?? from, now, before?.dataBackup) : null;
  if (dataBackup) log(`backup of ZeroG data: ${dataBackup}`);

  opts.onStage?.('apply');
  // A build installed without a pointer runs its newest slot; pin the running one first, so a new
  // slot that is on disk but not yet switched to can never be started by accident.
  if (from !== LEGACY && !readPointer(hub)) writePointer(hub, { format: 1, version: from, state: 'ok', attempts: 0, updatedAt: now.toISOString() });
  // 2. The new slot, written to a staging folder and checked from disk before it gets its name.
  const slotPrefix = `${SLOT_PREFIX}${pkg.version}/`;
  const slotDir = join(hub, SLOTS_DIR, pkg.version);
  const sameSlot = from === pkg.version;
  const posix = process.platform !== 'win32';
  if (!sameSlot) {
    const staging = join(hub, SLOTS_DIR, `.staging-${pkg.version}-${randomBytes(4).toString('hex')}`);
    try {
      for (const [rel, data] of pkg.files) {
        if (!rel.startsWith(slotPrefix)) continue;
        const dest = join(staging, ...rel.slice(slotPrefix.length).split('/'));
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, data, { mode: posix && pkg.executable.has(rel) ? 0o755 : 0o644 });
      }
      for (const [rel, hash] of Object.entries(pkg.manifest.files)) {
        if (!rel.startsWith(slotPrefix)) continue;
        const onDisk = await readFile(join(staging, ...rel.slice(slotPrefix.length).split('/')));
        if (sha256(onDisk) !== hash) throw new ApplyError('write_failed', `written file does not match: ${rel}`);
      }
      if (existsSync(slotDir)) await rm(slotDir, { recursive: true, force: true, maxRetries: 3 });
      // Just written: on Windows a virus scanner or the search indexer often still has a file in
      // it open, and the folder cannot be renamed for a moment.
      await renameWhenFree(staging, slotDir);
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => {});
      if (error instanceof ApplyError) throw error;
      throw new ApplyError('write_failed', `could not write the new version: ${(error as Error).message}`);
    }
  } else {
    // Same version again: repair whatever no longer matches, file by file.
    for (const [rel, data] of pkg.files) {
      if (!rel.startsWith(slotPrefix)) continue;
      const dest = join(slotDir, ...rel.slice(slotPrefix.length).split('/'));
      const current = await readFile(dest).catch(() => null);
      if (!current || !current.equals(data)) writeFileAtomicSync(dest, data);
    }
  }
  log(`version ${pkg.version} written to ${slotDir}`);

  // 3. Files outside the slot. First a copy of every file that changes and the list of new ones,
  //    then the journal, then one rename per file. If ZeroG stops half-way, the journal is still
  //    there at the next start and the loader puts the copies back (recoverRootFiles), so the
  //    folder is never left with a mix of two versions. The loader itself goes first: from then
  //    on, whichever loader starts next knows the journal.
  const rootBackup = join(hub, SLOTS_DIR, `.root-${installed ?? from}-${stamp(now)}`);
  const replaced: string[] = [];
  const created: string[] = [];
  try {
    const changes: [string, Buffer][] = [];
    for (const [rel, data] of pkg.files) {
      if (rel.startsWith(SLOT_PREFIX)) continue;
      const current = await readFile(join(pluginDir, ...rel.split('/'))).catch(() => null);
      if (current?.equals(data)) continue;
      if (current) {
        const keep = join(rootBackup, ...rel.split('/'));
        await mkdir(dirname(keep), { recursive: true });
        await writeFile(keep, current);
      } else created.push(rel);
      if (rel === LOADER) changes.unshift([rel, data]);
      else changes.push([rel, data]);
    }
    if (created.length) {
      await mkdir(rootBackup, { recursive: true });
      await writeFile(join(rootBackup, CREATED_LIST), JSON.stringify(created));
    }
    if (changes.length) writeRootJournal(hub, { format: 1, updateId: opts.updateId, rootBackup: basename(rootBackup), at: now.toISOString() });
    for (const [rel, data] of changes) {
      writeFileAtomicSync(join(pluginDir, ...rel.split('/')), data, posix && pkg.executable.has(rel) ? 0o755 : 0o644);
      replaced.push(rel);
    }
  } catch (error) {
    // Put back what was already replaced; the running version keeps running either way.
    await undoRootFiles(hub, pluginDir, rootBackup, created);
    const code = (error as NodeJS.ErrnoException).code;
    throw new ApplyError(code && ['EBUSY', 'EPERM', 'EACCES'].includes(code) ? 'in_use' : 'write_failed', `could not replace plugin files: ${(error as Error).message}`);
  }
  log(`${replaced.length} file(s) outside the slot updated`);

  // 4. The switch: one rename. The next start runs the new slot, on probation.
  const pointer: SlotPointer = {
    format: 1,
    version: pkg.version,
    previous: sameSlot ? readPointer(hub)?.previous : from,
    state: 'pending',
    attempts: 0,
    updatedAt: now.toISOString(),
    updateId: opts.updateId,
    appliedAt: now.toISOString(),
    ...(dataBackup ? { dataBackup } : {}),
    ...(existsSync(rootBackup) ? { rootBackup } : {}),
    ...(before ? { before } : {}),
  };
  try {
    await opts.beforeSwitch?.();
    writePointer(hub, pointer);
  } catch (error) {
    await undoRootFiles(hub, pluginDir, rootBackup, created);
    throw error instanceof ApplyError ? error : new ApplyError('write_failed', `could not switch to the new version: ${(error as Error).message}`);
  }
  // Switched: the pointer now names this update and its copies, so the journal has done its job
  // (one left behind is recognised by that name and only removed).
  try {
    clearRootJournal(hub);
  } catch {
    // the next start removes it
  }
  log(`switched to ${pkg.version} (takes effect when the ZeroG service restarts)`);
  return { from, version: pkg.version, slotDir, pointer, pluginBackup, dataBackup, rootBackup: existsSync(rootBackup) ? rootBackup : null, replaced };
}

/** Puts the files outside the slot back as they were before an update that did not finish. */
async function undoRootFiles(hub: string, pluginDir: string, rootBackup: string, created: readonly string[]): Promise<void> {
  try {
    if (existsSync(rootBackup)) restoreRootFiles(pluginDir, rootBackup);
    for (const rel of created) await rm(join(pluginDir, ...rel.split('/')), { force: true });
    // Only once the files are back: first the journal, then the copies it names.
    clearRootJournal(hub);
    await rm(rootBackup, { recursive: true, force: true });
  } catch {
    // best effort: the pointer still names the running version, and a journal left behind has
    // the next start put the files back
  }
}

/** Goes back to the version that ran before the last switch. Takes effect on the next start. */
export function rollbackSlot(pluginDir: string, reason: string, dataDir?: string, now = new Date()): SlotPointer | null {
  const hub = hubDirOf(pluginDir);
  const pointer = readPointer(hub);
  if (!pointer) return null;
  return revertPointer(hub, pointer, reason, { pluginDir, ...(dataDir ? { dataDir } : {}), now });
}

/** The manifest of the installed build, rewritten to match what is on disk after a switch. */
export async function readInstalledManifest(pluginDir: string): Promise<{ version: string; files: Record<string, string> } | null> {
  try {
    const m = JSON.parse(await readFile(join(pluginDir, BUILD_MANIFEST), 'utf8')) as { version?: string; files?: Record<string, string> };
    return m.version && m.files && parseSemver(m.version) ? { version: m.version, files: m.files } : null;
  } catch {
    return null;
  }
}

/** Every file of one slot checked against the installed manifest. Returns the paths that do not match. */
export async function verifySlot(pluginDir: string, version: string): Promise<string[]> {
  const manifest = await readInstalledManifest(pluginDir);
  if (!manifest) return [BUILD_MANIFEST];
  const prefix = `${SLOT_PREFIX}${version}/`;
  const bad: string[] = [];
  let count = 0;
  for (const [rel, hash] of Object.entries(manifest.files)) {
    if (!rel.startsWith(prefix)) continue;
    count++;
    const data = await readFile(join(pluginDir, ...rel.split('/'))).catch(() => null);
    if (!data || sha256(data) !== hash) bad.push(rel);
  }
  return count ? bad : [`${prefix}${SLOT_ENTRY}`];
}
