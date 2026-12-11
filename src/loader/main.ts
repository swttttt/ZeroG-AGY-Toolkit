// ZeroG boot loader: sidecars/hub/main.mjs of the installed plugin.
//
// Antigravity starts this file. It picks the version slot to run
// (sidecars/hub/app/<version>/server.mjs) from active.json and imports it.
// A freshly updated slot is on probation: if it fails to start twice, or
// cannot even be loaded, the previous slot runs instead, with the files and
// data it had. This file must stay small and dependency-free, so that it keeps
// working whatever any single version does.
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chooseSlot, LEGACY, readPointer, revertPointer, SLOT_ENTRY, SLOTS_DIR } from '../update/slots.js';

const hubDir = dirname(fileURLToPath(import.meta.url));
const pluginDir = join(hubDir, '..', '..');
const dataDir = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR || process.env.ZEROG_DATA_DIR || '';
const opts = { pluginDir, ...(dataDir ? { dataDir } : {}) };

const entry = (version: string) =>
  version === LEGACY
    ? // The pre-0.4 server was put back in place of this loader: load that file fresh.
      `${pathToFileURL(join(hubDir, 'main.mjs')).href}?legacy=${Date.now()}`
    : pathToFileURL(join(hubDir, SLOTS_DIR, version, SLOT_ENTRY)).href;

async function boot(): Promise<void> {
  const choice = chooseSlot(hubDir, opts);
  if (choice.recovered) console.error(`[zerog] an update stopped while replacing files outside its slot; put back: ${choice.recovered.join(', ')}`);
  if (choice.reverted) console.error(`[zerog] ${choice.reverted.from} did not start correctly (${choice.reverted.reason}); running ${choice.reverted.to}`);
  process.env.ZEROG_HUB_DIR = hubDir;
  process.env.ZEROG_SLOT = choice.version;
  try {
    await import(entry(choice.version));
  } catch (error) {
    // The slot could not even be loaded (missing or broken file). A pending slot is undone now.
    const pointer = readPointer(hubDir);
    if (pointer?.state === 'pending' && pointer.version === choice.version) {
      console.error(`[zerog] ${choice.version} could not be loaded: ${(error as Error).message}`);
      const back = revertPointer(hubDir, pointer, 'load_failed', opts);
      if (back) {
        process.env.ZEROG_SLOT = back.version;
        await import(entry(back.version));
        return;
      }
    }
    throw error;
  }
}

boot().catch((error) => {
  console.error('[zerog] fatal:', error);
  process.exit(1);
});
