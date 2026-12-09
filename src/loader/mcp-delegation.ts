// ZeroG Delegation MCP boot loader: sidecars/hub/mcp-delegation.mjs of the installed plugin.
//
// Antigravity starts this server from plugin/mcp_config.json (and external MCP clients
// can point at this same stable file) to invoke custom LLM providers and local CLI agents
// through the running ZeroG sidecar. Follows active.json read-only across in-app updates.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEGACY, listSlots, readPointer, SLOTS_DIR } from '../update/slots.js';

const hubDir = dirname(fileURLToPath(import.meta.url));
const ENTRY = join('bin', 'zerog-delegation-mcp.mjs');

function pickSlot(): string {
  const pointer = readPointer(hubDir);
  if (pointer && pointer.version !== LEGACY) {
    const entry = join(hubDir, SLOTS_DIR, pointer.version, ENTRY);
    if (existsSync(entry)) return pointer.version;
  }
  for (const version of listSlots(hubDir)) {
    if (existsSync(join(hubDir, SLOTS_DIR, version, ENTRY))) return version;
  }
  throw new Error(`No ZeroG delegation MCP slot found under ${join(hubDir, SLOTS_DIR)}`);
}

async function boot(): Promise<void> {
  const version = pickSlot();
  const slotDir = join(hubDir, SLOTS_DIR, version);
  process.env.ZEROG_HUB_DIR = hubDir;
  process.env.ZEROG_SLOT = version;
  process.env.ZEROG_SLOT_DIR = slotDir;
  await import(pathToFileURL(join(slotDir, ENTRY)).href);
}

boot().catch((error) => {
  console.error('[zerog-delegation-mcp] fatal:', error);
  process.exit(1);
});
