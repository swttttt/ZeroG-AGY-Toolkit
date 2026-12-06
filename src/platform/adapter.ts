// The one place that knows where things live on each system and how to
// restart the ZeroG service there. Business code asks the adapter; it never
// branches on process.platform itself.
//
//   detectPlatform()   → info
//   getInstallPath()   → the installed plugin folder this process runs from
//   getDataPath()      → ZeroG's data folder (settings, records)
//   getBackupPath()    → full copies kept before installs, updates and uninstalls
//   getUpdatePath()    → downloads and unpacking, outside the plugin folder
//   freeBytes()        → space left on a volume
//   restartService()   → host-supported restart of the ZeroG sidecar
//
// downloadUpdate / verifyUpdate / applyUpdate / rollbackUpdate are the same on
// every system and live in src/update (manager.ts); they call into here for
// everything that differs.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { freeBytes } from '../update/apply.js';
import { detectPlatform, type PlatformInfo } from './detect.js';

export const SIDECAR_ID = 'zerog/hub';

export interface RestartResult {
  /** host: Antigravity was asked through its own API; exit: the process ends and Antigravity starts it again. */
  via: 'host' | 'exit' | 'none';
  ok: boolean;
  error?: string;
}

export interface PlatformAdapter {
  readonly info: PlatformInfo;
  getInstallPath(): string | null;
  getDataPath(): string;
  getBackupPath(): string;
  getUpdatePath(): string;
  freeBytes(dir: string): Promise<number | null>;
  /** Restart the ZeroG service so a switched version starts. Never restarts Antigravity itself. */
  restartService(): Promise<RestartResult>;
}

export interface AdapterOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
  /** The sidecar folder (sidecars/hub) this process was started from, when it is a sidecar. */
  hubDir?: string | null;
  dataDir: string;
  /** Configuration folder (~/.gemini/config) the plugin is expected in. */
  configDir: string;
  info?: PlatformInfo;
  fetchImpl?: typeof fetch;
  exit?: (code: number) => void;
}

// Compared through symlinks and short names: on macOS /var is /private/var, on Windows C:\Users\ADMINI~1 is C:\Users\Administrator.
const real = (p: string) => {
  try {
    return realpathSync.native(p);
  } catch {
    return resolve(p);
  }
};
const same = (a: string, b: string, win: boolean) => {
  const [x, y] = [real(a), real(b)];
  return win ? x.toLowerCase() === y.toLowerCase() : x === y;
};

/**
 * The installed plugin folder, only when this process is the sidecar Antigravity started from
 * <configDir>/plugins/<dir> and that folder is ZeroG's. Development and standalone servers get
 * null and never write into an installed copy. ZEROG_PLUGIN_DIR overrides it for tests.
 */
export function installedPluginDir(hubDir: string | null | undefined, configDir: string, env: NodeJS.ProcessEnv, win = process.platform === 'win32'): string | null {
  if (env.ZEROG_PLUGIN_DIR) return resolve(env.ZEROG_PLUGIN_DIR);
  if (!hubDir) return null;
  const dir = resolve(hubDir, '..', '..');
  if (!same(dirname(dir), resolve(configDir, 'plugins'), win)) return null;
  try {
    return (JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8')) as { name?: string }).name === 'zerog' ? dir : null;
  } catch {
    return null;
  }
}

/**
 * Asks Antigravity's language server to restart one of its sidecars (ManageSidecar with
 * SIDECAR_ACTION_RESTART, the call behind the restart button in Customizations).
 */
export async function hostRestartSidecar(endpoint: { address: string; csrfToken: string }, fetchImpl: typeof fetch = fetch, sidecarId = SIDECAR_ID): Promise<RestartResult> {
  try {
    const res = await fetchImpl(`http://${endpoint.address.replace(/^https?:\/\//, '')}/exa.language_server_pb.LanguageServerService/ManageSidecar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-codeium-csrf-token': endpoint.csrfToken },
      body: JSON.stringify({ sidecarId, action: 'SIDECAR_ACTION_RESTART' }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { via: 'host', ok: true };
    return { via: 'host', ok: false, error: `HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}` };
  } catch (error) {
    // The language server may close the connection as it stops this very process.
    const msg = (error as Error).message;
    return { via: 'host', ok: false, error: msg };
  }
}

export function createPlatformAdapter(opts: AdapterOptions): PlatformAdapter {
  const env = opts.env ?? process.env;
  const home = opts.home ?? homedir();
  const info = opts.info ?? detectPlatform({ env });
  const zerogHome = join(home, '.zerog');
  const plugin = installedPluginDir(opts.hubDir, opts.configDir, env, info.platform === 'win32');
  return {
    info,
    getInstallPath: () => plugin,
    getDataPath: () => opts.dataDir,
    getBackupPath: () => env.ZEROG_BACKUP_DIR || join(zerogHome, 'backups'),
    getUpdatePath: () => env.ZEROG_UPDATE_DIR || join(zerogHome, 'updates'),
    freeBytes: (dir) => freeBytes(existsSync(dir) ? dir : home),
    async restartService() {
      const address = env.ANTIGRAVITY_LS_ADDRESS?.trim();
      const csrf = env.ANTIGRAVITY_CSRF_TOKEN?.trim();
      if (!env.ANTIGRAVITY_SIDECAR_WEB_PORT) return { via: 'none', ok: false, error: 'not running as an Antigravity sidecar' };
      if (address && csrf) {
        const r = await hostRestartSidecar({ address, csrfToken: csrf }, opts.fetchImpl);
        if (r.ok) return r;
      }
      // No API (or it refused): end this process; restart_policy "always" brings it back.
      const exit = opts.exit ?? ((code: number) => process.exit(code));
      setTimeout(() => exit(75), 300).unref?.();
      return { via: 'exit', ok: true };
    },
  };
}
