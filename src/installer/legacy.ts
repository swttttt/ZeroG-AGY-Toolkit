// One-time move from the plugin ID ZeroG used before 0.4.0. This file is the
// only place that still knows the old name: it finds an earlier install in the
// same Antigravity profile, copies its settings, records and enhanced-mode state
// to the new places (never over anything that exists), and after a successful
// install moves what is left into <.zerog>/legacy. Nothing is deleted.
//
// The earlier build must never keep running next to ZeroG: both would draw into the same window
// components and keep rebuilding each other's, which shows as the running effects flashing.
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rename, rm, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Locations, Log } from './lib.js';

const OLD = 'orbitx';
/** The earlier build's plugin.json, renamed so Antigravity no longer loads it while its folder cannot move yet. */
const RETIRED = 'plugin.json.retired';

export interface Legacy {
  plugin: string;
  data: string;
  home: string;
}

export function legacyOf(loc: Locations): Legacy {
  return { plugin: join(loc.pluginsDir, OLD), data: join(loc.appData, 'sidecar_data', OLD), home: join(loc.home, `.${OLD}`) };
}

/** Only the earlier ZeroG build: its plugin.json name and build manifest, nothing that merely shares the folder name. */
async function isOldPlugin(dir: string): Promise<boolean> {
  if (!existsSync(join(dir, `${OLD}-manifest.json`))) return false;
  for (const file of ['plugin.json', RETIRED]) {
    try {
      const plugin = JSON.parse(await readFile(join(dir, file), 'utf8')) as { name?: string };
      if (plugin.name === OLD) return true;
    } catch {
      // Not there, or not this build's: try the other name.
    }
  }
  return false;
}

/** The earlier plugin's folder while it is still in Antigravity's plugin folder, for the doctor. */
export async function legacyLeft(old: Legacy): Promise<string | null> {
  return (await isOldPlugin(old.plugin)) ? old.plugin : null;
}

/** Is there an install from before the rename in this Antigravity profile? (~/.orbitx alone does not count.) */
export async function hasLegacy(old: Legacy): Promise<boolean> {
  return (await isOldPlugin(old.plugin)) || existsSync(old.data);
}

/** Before the first install under the new ID: copy settings, records and enhanced-mode state over. */
export async function carryOver(loc: Locations, old: Legacy, log: Log): Promise<void> {
  if (existsSync(old.data) && !existsSync(loc.data)) {
    await cp(old.data, loc.data, { recursive: true });
    log(`Settings and records carried over from the earlier install → ${loc.data}`);
  }
  const native = join(old.home, 'native');
  if (existsSync(native) && !existsSync(loc.native)) {
    // The shortcut manifest and its restore script: without them ZeroG could not undo its shortcut changes.
    await cp(native, loc.native, { recursive: true });
    log('Enhanced-mode state (changed shortcuts and how to undo them) carried over.');
  }
}

const IN_USE = new Set(['EPERM', 'EBUSY', 'EACCES']);

export async function move(from: string, to: string): Promise<void> {
  try {
    await rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    await cp(from, to, { recursive: true });
    await rm(from, { recursive: true, force: true });
  }
}

/**
 * After a successful install: moves the earlier plugin folder, its data and its backups into
 * <.zerog>/legacy/<time>. A plugin folder Antigravity is still running from cannot move: its
 * plugin.json is renamed so Antigravity does not load it again, the folder and its data stay, and
 * the user is told how to finish.
 */
export async function retire(loc: Locations, old: Legacy, log: Log, mover: typeof move = move): Promise<'moved' | 'in-use'> {
  const dest = join(dirname(loc.backups), 'legacy', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
  if (await isOldPlugin(old.plugin)) {
    await mkdir(dest, { recursive: true });
    try {
      await mover(old.plugin, join(dest, 'plugin'));
    } catch (error) {
      if (!IN_USE.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
      await rmdir(dest).catch(() => {});
      const manifest = join(old.plugin, 'plugin.json');
      const parked = existsSync(manifest) ? await rename(manifest, join(old.plugin, RETIRED)).then(() => true, () => false) : existsSync(join(old.plugin, RETIRED));
      log(
        [
          `The earlier install is still running from ${old.plugin}, so it could not be moved yet.`,
          parked ? 'Its plugin.json was set aside, so Antigravity does not load it again on its next start.' : 'Turn its sidecar off in Antigravity → Customizations.',
          'Until Antigravity restarts, both copies draw into its window and the running effects can flicker.',
          'Restart Antigravity, then run the installer again to move it out of the way.',
        ].join(' '),
      );
      return 'in-use';
    }
  }
  for (const [from, name] of [
    [old.data, 'data'],
    [old.home, 'home'],
  ] as const) {
    if (!existsSync(from)) continue;
    await mkdir(dest, { recursive: true });
    await move(from, join(dest, name)).catch((error: Error) => log(`Could not move ${from}: ${error.message}`));
  }
  log(`The earlier install (plugin, data and backups) was moved to ${dest}; delete that folder once ZeroG runs as you expect.`);
  return 'moved';
}
