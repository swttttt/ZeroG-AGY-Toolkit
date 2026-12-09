// Version slots of the installed plugin, shared by the boot loader, the
// in-app updater and the installer. Node built-ins only: the loader bundles
// this file and must start even when everything else is broken.
//
//   plugins/zerog/sidecars/hub/
//     main.mjs          boot loader (this logic): picks a slot and imports it
//     active.json       the pointer: which slot runs, and the one to fall back to
//     app/<version>/    one complete build per slot: server.mjs + native-i18n/ + ui/ + bin/
//     app/.root-<v>/    files outside the slot that an update replaced (for rollback)
//
// An update writes a new slot next to the running one (nothing that is in use
// is ever touched), then replaces active.json in one rename. A slot that has
// not yet proven it starts is "pending"; after MAX_PENDING_BOOTS starts that
// never reported healthy, the loader goes back to the previous slot by itself.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { compareSemver, isSemver } from './semver.js';

export const POINTER_FILE = 'active.json';
export const SLOTS_DIR = 'app';
export const SLOT_ENTRY = 'server.mjs';
/** Starts a pending slot gets before the loader gives up on it. */
export const MAX_PENDING_BOOTS = 2;
/** The plugin layout before 0.4.0: the server was sidecars/hub/main.mjs itself. */
export const LEGACY = 'legacy';
/** Inside a root backup: the files the update added, removed again on rollback. */
export const CREATED_LIST = '.created.json';

export interface SlotPointer {
  format: 1;
  /** The slot to run. */
  version: string;
  /** The slot to go back to if this one fails ("legacy": restore the pre-0.4 files). */
  previous?: string;
  /** pending: applied by an update, not yet proven to start. */
  state: 'ok' | 'pending';
  /** Starts of a pending slot so far. */
  attempts: number;
  updatedAt: string;
  /** The update-history entry this switch belongs to. */
  updateId?: string;
  /** When the update was applied (ISO); data files changed after this are suspect on rollback. */
  appliedAt?: string;
  /** Copy of ZeroG's data folder taken just before the switch. */
  dataBackup?: string;
  /** Folder (inside app/) holding the files outside the slot as they were before the switch. */
  rootBackup?: string;
  /** Set by the loader when it went back to `previous` on its own. */
  rolledBack?: { from: string; to: string; reason: string; at: string; updateId?: string };
}

const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** rename, retried for about two seconds while Windows reports the target busy. */
export function renameSyncWhenFree(from: string, to: string, tries = 10): void {
  for (let i = 0; ; i++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (!BUSY.has((error as NodeJS.ErrnoException).code ?? '') || i >= tries) throw error;
      sleepSync(20 * 2 ** Math.min(i, 4));
    }
  }
}

/** Write-then-rename: a crash leaves the old file or the new one, never half of one. */
export function writeFileAtomicSync(path: string, data: string | Buffer, mode = 0o644): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${Date.now().toString(36)}.tmp`;
  writeFileSync(tmp, data, { mode });
  try {
    renameSyncWhenFree(tmp, path);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

export function readPointer(hubDir: string): SlotPointer | null {
  try {
    const raw = JSON.parse(readFileSync(join(hubDir, POINTER_FILE), 'utf8')) as Partial<SlotPointer>;
    if (raw?.format !== 1 || typeof raw.version !== 'string' || (raw.state !== 'ok' && raw.state !== 'pending')) return null;
    return {
      ...raw,
      format: 1,
      version: raw.version,
      state: raw.state,
      attempts: Number.isInteger(raw.attempts) && (raw.attempts as number) >= 0 ? (raw.attempts as number) : 0,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export function writePointer(hubDir: string, pointer: SlotPointer): void {
  writeFileAtomicSync(join(hubDir, POINTER_FILE), `${JSON.stringify(pointer, null, 2)}\n`);
}

export const slotDir = (hubDir: string, version: string): string => join(hubDir, SLOTS_DIR, version);

export function hasSlot(hubDir: string, version: string | undefined): boolean {
  return !!version && isSemver(version) && existsSync(join(slotDir(hubDir, version), SLOT_ENTRY));
}

/** Complete slots on disk, newest first. Staging folders and backups (dot names) never count. */
export function listSlots(hubDir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(join(hubDir, SLOTS_DIR));
  } catch {
    return [];
  }
  return names.filter((n) => !n.startsWith('.') && hasSlot(hubDir, n)).sort((a, b) => compareSemver(b, a));
}

/** Puts the files an update replaced outside the slot back (plugin.json, the loader, sidecar.json…). */
export function restoreRootFiles(pluginDir: string, rootBackup: string): string[] {
  const restored: string[] = [];
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      if (!rel && name === CREATED_LIST) {
        // Files the update added (they did not exist before): take them away again.
        try {
          for (const added of JSON.parse(readFileSync(full, 'utf8')) as string[]) {
            if (typeof added === 'string' && !added.includes('..')) rmSync(join(pluginDir, ...added.split('/')), { force: true });
          }
        } catch {
          // An unreadable list only leaves extra files behind.
        }
        continue;
      }
      if (statSync(full).isDirectory()) walk(full, r);
      else {
        writeFileAtomicSync(join(pluginDir, ...r.split('/')), readFileSync(full));
        restored.push(r);
      }
    }
  };
  if (existsSync(rootBackup)) walk(rootBackup, '');
  return restored;
}

/**
 * Data files the failed version changed after it was applied go back to the copy taken before the
 * switch, so an old version never starts on data a newer one migrated. Untouched files stay as they are.
 */
export function restoreDataBackup(backupDir: string, dataDir: string, sinceMs: number): string[] {
  const restored: string[] = [];
  if (!existsSync(backupDir) || !dataDir) return restored;
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir)) {
      const src = join(dir, name);
      const dest = join(dataDir, rel, name);
      if (statSync(src).isDirectory()) {
        walk(src, join(rel, name));
        continue;
      }
      let changed = true;
      try {
        changed = statSync(dest).mtimeMs >= sinceMs;
      } catch {
        changed = true;
      }
      if (!changed) continue;
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(src, dest);
      restored.push(join(rel, name));
    }
  };
  walk(backupDir, '');
  return restored;
}

export interface SlotChoice {
  /** Slot to import; LEGACY means sidecars/hub/main.mjs was put back and should be imported again. */
  version: string;
  pointer: SlotPointer | null;
  /** Set when this start went back to the previous version. */
  reverted?: SlotPointer['rolledBack'];
}

export interface ChooseOptions {
  pluginDir?: string;
  dataDir?: string;
  now?: Date;
}

/**
 * Goes back to the previous slot: restores the replaced files outside the slot and, when the
 * failed version had time to change them, ZeroG's data files. Returns the new pointer.
 */
export function revertPointer(hubDir: string, pointer: SlotPointer, reason: string, opts: ChooseOptions = {}): SlotPointer | null {
  const now = (opts.now ?? new Date()).toISOString();
  const to = pointer.previous && (pointer.previous === LEGACY || hasSlot(hubDir, pointer.previous)) ? pointer.previous : listSlots(hubDir).find((v) => v !== pointer.version);
  if (!to) return null;
  const pluginDir = opts.pluginDir ?? join(hubDir, '..', '..');
  if (pointer.rootBackup) {
    try {
      restoreRootFiles(pluginDir, pointer.rootBackup);
    } catch {
      // The slot pointer below still sends the next start to the old version.
    }
  }
  if (pointer.dataBackup && opts.dataDir && pointer.appliedAt) {
    try {
      restoreDataBackup(pointer.dataBackup, opts.dataDir, Date.parse(pointer.appliedAt));
    } catch {
      // Data restore is best effort; the stores read field by field anyway.
    }
  }
  const rolledBack = { from: pointer.version, to, reason, at: now, ...(pointer.updateId ? { updateId: pointer.updateId } : {}) };
  if (to === LEGACY) {
    // The pre-0.4 server is back at sidecars/hub/main.mjs; no pointer is needed any more, but the
    // record of what happened stays for the next version that reads it.
    writePointer(hubDir, { format: 1, version: LEGACY, state: 'ok', attempts: 0, updatedAt: now, rolledBack });
    return readPointer(hubDir);
  }
  const next: SlotPointer = { format: 1, version: to, state: 'ok', attempts: 0, updatedAt: now, rolledBack };
  writePointer(hubDir, next);
  return next;
}

/**
 * The slot this start should run. A pending slot gets MAX_PENDING_BOOTS starts to report itself
 * healthy; after that, or when its files are missing, the previous slot runs instead.
 */
export function chooseSlot(hubDir: string, opts: ChooseOptions = {}): SlotChoice {
  let pointer = readPointer(hubDir);
  // A legacy pointer is only meaningful to the start that wrote it; read later, the loader is back.
  if (pointer?.version === LEGACY) pointer = null;
  if (pointer && !hasSlot(hubDir, pointer.version)) {
    const next = revertPointer(hubDir, pointer, 'missing', opts);
    if (next) return { version: next.version, pointer: next, reverted: next.rolledBack };
    pointer = null;
  }
  if (pointer?.state === 'pending') {
    if (pointer.attempts >= MAX_PENDING_BOOTS) {
      const next = revertPointer(hubDir, pointer, 'start_failed', opts);
      if (next) return { version: next.version, pointer: next, reverted: next.rolledBack };
    } else {
      pointer = { ...pointer, attempts: pointer.attempts + 1, updatedAt: (opts.now ?? new Date()).toISOString() };
      try {
        writePointer(hubDir, pointer);
      } catch {
        // A read-only plugin folder: run it anyway; the count just cannot grow.
      }
    }
  }
  if (pointer && hasSlot(hubDir, pointer.version)) return { version: pointer.version, pointer };
  const newest = listSlots(hubDir)[0];
  if (!newest) throw new Error(`no ZeroG build found in ${join(hubDir, SLOTS_DIR)}`);
  return { version: newest, pointer: null };
}

/** Called by a pending slot once it has started and checked itself: it becomes the slot to keep. */
export function markHealthy(hubDir: string, version: string, now = new Date()): SlotPointer | null {
  const pointer = readPointer(hubDir);
  if (!pointer || pointer.version !== version || pointer.state !== 'pending') return null;
  const next: SlotPointer = { ...pointer, state: 'ok', attempts: 0, updatedAt: now.toISOString() };
  writePointer(hubDir, next);
  return next;
}

/**
 * Once the running slot has proven itself, nothing is kept to go back to: the pointer forgets the
 * previous version and the files kept for restoring it, and every other slot and leftover goes.
 * (A full copy of the plugin folder stays in the backup folder for `install --restore`.)
 */
export function retirePrevious(hubDir: string, version: string, now = new Date()): string[] {
  const pointer = readPointer(hubDir);
  if (!pointer || pointer.version !== version || pointer.state !== 'ok') return [];
  if (pointer.previous || pointer.rootBackup || pointer.dataBackup) {
    const next: SlotPointer = { ...pointer, updatedAt: now.toISOString() };
    delete next.previous;
    delete next.rootBackup;
    delete next.dataBackup;
    try {
      writePointer(hubDir, next);
    } catch {
      // A read-only plugin folder: the old slot stays too (pruneSlots keeps the pointer's root backup).
      return [];
    }
  }
  return pruneSlots(hubDir, [version]);
}

/** Old slots and leftovers: keeps the slots named and the running pointer's root backup, nothing else. */
export function pruneSlots(hubDir: string, keep: readonly (string | undefined)[]): string[] {
  const removed: string[] = [];
  let names: string[];
  try {
    names = readdirSync(join(hubDir, SLOTS_DIR));
  } catch {
    return removed;
  }
  const wanted = new Set(keep.filter((v): v is string => !!v));
  const pointer = readPointer(hubDir);
  const rootKeep = pointer?.rootBackup ? pointer.rootBackup.split(/[\\/]/).pop() : undefined;
  for (const name of names) {
    if (wanted.has(name) || name === rootKeep) continue;
    // Staging folders of an update that never finished, root backups of older switches, old slots.
    if (name.startsWith('.staging-') || name.startsWith('.root-') || (isSemver(name) && !wanted.has(name))) {
      try {
        rmSync(join(hubDir, SLOTS_DIR, name), { recursive: true, force: true, maxRetries: 2 });
        removed.push(name);
      } catch {
        // In use or locked: next time.
      }
    }
  }
  return removed;
}
