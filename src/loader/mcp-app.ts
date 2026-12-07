// ZeroG MCP App boot loader: sidecars/hub/mcp-app.mjs of the installed plugin.
//
// Antigravity starts this server from plugin/mcp_config.json to provide the
// native left-sidebar full-page ZeroG panel (MCP App `global` entrypoint).
// Like main.mjs, it follows active.json read-only so in-app updates and
// rollbacks keep the MCP App in sync with the running ZeroG version slot.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEGACY, listSlots, readPointer, SLOTS_DIR } from '../update/slots.js';

const hubDir = dirname(fileURLToPath(import.meta.url));
const MCP_APP_ENTRY = join('bin', 'zerog-mcp-app.mjs');

function pickSlot(): string {
  const pointer = readPointer(hubDir);
  if (pointer && pointer.version !== LEGACY) {
    const entry = join(hubDir, SLOTS_DIR, pointer.version, MCP_APP_ENTRY);
    if (existsSync(entry)) return pointer.version;
  }
  for (const version of listSlots(hubDir)) {
    if (existsSync(join(hubDir, SLOTS_DIR, version, MCP_APP_ENTRY))) return version;
  }
  throw new Error(`No ZeroG MCP App slot found under ${join(hubDir, SLOTS_DIR)}`);
}

async function boot(): Promise<void> {
  const version = pickSlot();
  const slotDir = join(hubDir, SLOTS_DIR, version);
  process.env.ZEROG_HUB_DIR = hubDir;
  process.env.ZEROG_SLOT = version;
  process.env.ZEROG_SLOT_DIR = slotDir;
  await import(pathToFileURL(join(slotDir, MCP_APP_ENTRY)).href);
}

boot().catch((error) => {
  console.error('[zerog-mcp-app] fatal:', error);
  process.exit(1);
});
