import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { ConnectionSource } from '../shared/api.js';

export interface LsEndpoint {
  /** host:port of the language server's plain-HTTP Connect endpoint. */
  address: string;
  csrfToken: string;
  source: Exclude<ConnectionSource, 'none'>;
  lsVersion?: string;
  pid?: number;
}

const HubFile = z.object({
  pid: z.number().int().positive(),
  httpPort: z.number().int().min(1).max(65535),
  lsVersion: z.string().optional(),
  csrfToken: z.string().min(8),
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Finds the language server.
 *
 * 1. Inside a sidecar the host injects ANTIGRAVITY_LS_ADDRESS and
 *    ANTIGRAVITY_CSRF_TOKEN — the supported path.
 * 2. Standalone (development, diagnostics) we read the daemon hub files the
 *    host writes to <appData>/daemon and keep the newest one whose process is
 *    alive. The token stays in memory and is only sent to 127.0.0.1.
 */
export function discoverLanguageServer(
  appDataDir: string,
  env: NodeJS.ProcessEnv = process.env,
  alive: (pid: number) => boolean = isAlive,
): LsEndpoint | null {
  const address = env.ANTIGRAVITY_LS_ADDRESS?.trim();
  const csrf = env.ANTIGRAVITY_CSRF_TOKEN?.trim();
  if (address && csrf) {
    return { address: address.replace(/^https?:\/\//, ''), csrfToken: csrf, source: 'sidecar-env' };
  }

  const daemonDir = join(appDataDir, 'daemon');
  let entries: { file: string; mtime: number }[];
  try {
    entries = readdirSync(daemonDir)
      .filter((name) => /^hub_\d+\.json$/.test(name))
      .map((name) => {
        const file = join(daemonDir, name);
        return { file, mtime: statSync(file).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    return null;
  }

  for (const { file } of entries.slice(0, 20)) {
    try {
      const parsed = HubFile.safeParse(JSON.parse(readFileSync(file, 'utf8')));
      if (!parsed.success || !alive(parsed.data.pid)) continue;
      return {
        address: `127.0.0.1:${parsed.data.httpPort}`,
        csrfToken: parsed.data.csrfToken,
        source: 'daemon-file',
        lsVersion: parsed.data.lsVersion,
        pid: parsed.data.pid,
      };
    } catch {
      // A half-written hub file: try the next one.
    }
  }
  return null;
}
