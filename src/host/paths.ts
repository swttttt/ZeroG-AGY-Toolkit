import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export interface HostPaths {
  /** ~/.gemini/antigravity — conversations, brain, daemon, sidecar_data. */
  appDataDir: string;
  /** ~/.gemini/config — plugins, sidecars, config.json. */
  configDir: string;
  /** Where ZeroG keeps its own state. Never inside the host's data. */
  dataDir: string;
}

/**
 * Resolves the host and ZeroG directories. Inside Antigravity the host tells
 * us the data dir (ANTIGRAVITY_EXECUTABLE_DATA_DIR); standalone runs must pass
 * ZEROG_DATA_DIR so dev data never mixes with an installed copy.
 */
export function resolvePaths(env: NodeJS.ProcessEnv = process.env, home = homedir()): HostPaths {
  const gemini = join(home, '.gemini');
  const explicitApp = env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR;
  const appDataDir = explicitApp && isAbsolute(explicitApp) ? explicitApp : join(gemini, 'antigravity');
  const configDir = join(gemini, 'config');
  const dataDir =
    env.ANTIGRAVITY_EXECUTABLE_DATA_DIR ||
    env.ZEROG_DATA_DIR ||
    join(appDataDir, 'sidecar_data', 'zerog', 'standalone', 'data');
  return { appDataDir, configDir, dataDir };
}

export function transcriptPath(appDataDir: string, sessionId: string): string {
  return join(appDataDir, 'brain', sessionId, '.system_generated', 'logs', 'transcript.jsonl');
}

/** Where the host stores every conversation, subagents included, as `<id>.db`. */
export function conversationsDir(appDataDir: string): string {
  return join(appDataDir, 'conversations');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Session ids reach file paths, so only canonical UUIDs are accepted. */
export function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** file:///d%3A/Projects/X → d:/Projects/X (display only). */
export function uriToPath(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  try {
    let p = decodeURIComponent(new URL(uri).pathname);
    if (/^\/[a-zA-Z]:/.test(p)) p = p.slice(1);
    return p;
  } catch {
    return uri;
  }
}

/**
 * Antigravity's conversation index names a workspace by its folder name only, while loaded
 * conversations carry the full path, so one project could show up twice. The resolver
 * remembers every full path it has seen; a bare name that is the folder name of exactly
 * one of them becomes that path. Two folders with the same name stay a bare name.
 */
export class WorkspaceNames {
  private byName = new Map<string, Map<string, string>>();

  learn(paths: readonly string[]): void {
    for (const path of paths) {
      const name = folderOf(path);
      if (!name || name === path) continue;
      let known = this.byName.get(name.toLowerCase());
      if (!known) this.byName.set(name.toLowerCase(), (known = new Map()));
      // Windows paths come back with either drive-letter case.
      if (!known.has(path.toLowerCase())) known.set(path.toLowerCase(), path);
    }
  }

  resolve(name: string): string {
    if (/[\\/]/.test(name)) return name;
    const known = this.byName.get(name.toLowerCase());
    return known?.size === 1 ? [...known.values()][0]! : name;
  }
}

const folderOf = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
