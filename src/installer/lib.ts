// Install, update in place, roll back, uninstall and diagnose: the logic
// behind install.ps1 / install.sh / uninstall.*, bundled into one file
// (dist/installer/zerog-install.mjs) that needs nothing but Node.js or
// Antigravity's own runtime. The in-app updater uses the same slot code.
//
// Safety rules:
// - never edit Antigravity's config.json or install folder;
// - never touch conversations, brain/ or any other plugin;
// - replacing or removing ZeroG always leaves a restorable backup;
// - a plugin folder in use is never moved: the new version goes into its own
//   slot next to the running one and the ZeroG service is asked to restart.
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { bootSidecar } from '../../scripts/boot.mjs';
import { enumValue, hostRpcUrl } from '../host/contract.js';
import { discoverLanguageServer } from '../host/discovery.js';
import { hostRestartSidecar, SIDECAR_ID } from '../platform/adapter.js';
import { detectPlatform } from '../platform/detect.js';
import { carryOver, hasLegacy, legacyLeft, legacyOf, retire } from './legacy.js';
import { applyPackage, hubDirOf, rollbackSlot, runningSlot } from '../update/apply.js';
import { BUILD_MANIFEST, parseManifest, PLUGIN_ID, type PluginPackage } from '../update/package.js';
import { listSlots, readPointer } from '../update/slots.js';
import { folderTag } from '../server/settings-key.js';
import { createPosixVault, detectStore, type SecretStore, ZG_SERVICE } from '../server/vault-posix.js';
import { LINUX_DESKTOP_MARK, LINUX_DESKTOP_NAME, SHORTCUT_RESTORE_SCRIPT } from '../native/launch.js';
import { TrayManager, TRAY_DIR, TRAY_STATE_FILE } from '../tray/manager.js';

export const PLUGIN_NAME = PLUGIN_ID;
export const PRODUCT = 'ZeroG-AGY-Toolkit';
const KEEP_BACKUPS = 3;

export type Log = (message: string) => void;

export interface Locations {
  home: string;
  geminiDir: string;
  configDir: string;
  pluginsDir: string;
  target: string;
  staging: string;
  backups: string;
  /** ZeroG's data folder root (sidecar_data/zerog). */
  data: string;
  /** The sidecar's own data folder (sidecar_data/zerog/hub/data). */
  sidecarData: string;
  appData: string;
  native: string;
  launcher: string;
  /** Linux: the enhanced-mode .desktop launcher ZeroG creates when asked (src/native/launch.ts LinuxLauncher). */
  linuxLauncher: string;
  /** ~/.zerog: the tray helper, the `zerog` command-line launchers and the endpoint file they read. */
  zerog: string;
}

export function locations(env: NodeJS.ProcessEnv = process.env, home = homedir()): Locations {
  const geminiDir = env.ZEROG_GEMINI_DIR || join(home, '.gemini');
  const configDir = join(geminiDir, 'config');
  const pluginsDir = join(configDir, 'plugins');
  const appData = join(geminiDir, 'antigravity');
  const data = join(appData, 'sidecar_data', PLUGIN_NAME);
  return {
    home,
    geminiDir,
    configDir,
    pluginsDir,
    target: join(pluginsDir, PLUGIN_NAME),
    // Outside plugins/: Antigravity loads every folder in there as a plugin.
    staging: join(configDir, `.${PLUGIN_NAME}-staging-${process.pid}`),
    backups: env.ZEROG_BACKUP_DIR || join(home, '.zerog', 'backups'),
    data,
    sidecarData: join(data, 'hub', 'data'),
    appData,
    // Enhanced-mode shortcut manifest and its restore script (written by the sidecar).
    native: env.ZEROG_NATIVE_STATE_DIR || join(home, '.zerog', 'native'),
    // macOS: the enhanced-mode launcher app ZeroG creates when asked (src/native/launch.ts MacLauncher).
    launcher: join(home, 'Applications', 'Antigravity (ZeroG).app'),
    // Where LinuxLauncher puts it: $XDG_DATA_HOME/applications, else ~/.local/share/applications.
    linuxLauncher: join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'applications', LINUX_DESKTOP_NAME),
    zerog: join(home, '.zerog'),
  };
}

async function readJson<T = unknown>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

/** True only for a folder that is unmistakably a ZeroG plugin. */
export async function isZerogPlugin(dir: string): Promise<boolean> {
  return (await readJson<{ name?: string }>(join(dir, 'plugin.json')))?.name === PLUGIN_NAME;
}

export interface Manifest {
  name: string;
  version: string;
  layout?: number;
  files: Record<string, string>;
}

export async function verifyBuild(dir: string): Promise<Manifest> {
  const manifest = await readJson<Manifest>(join(dir, BUILD_MANIFEST));
  if (!manifest?.files) throw new Error(`no build manifest in ${dir} — run "pnpm build" first`);
  for (const [rel, hash] of Object.entries(manifest.files)) {
    const data = await readFile(join(dir, ...rel.split('/'))).catch(() => null);
    if (!data) throw new Error(`build is incomplete: ${rel} is missing`);
    if (createHash('sha256').update(data).digest('hex') !== hash) throw new Error(`build is corrupt: ${rel} does not match its checksum`);
  }
  return manifest;
}

/** A built plugin folder as a package for the slot installer (every file checked). */
export async function packageFromDir(dir: string): Promise<PluginPackage> {
  const manifest = parseManifest(await readJson(join(dir, BUILD_MANIFEST)));
  await verifyBuild(dir);
  const files = new Map<string, Buffer>();
  let bytes = 0;
  for (const rel of Object.keys(manifest.files)) {
    const data = await readFile(join(dir, ...rel.split('/')));
    files.set(rel, data);
    bytes += data.length;
  }
  files.set(BUILD_MANIFEST, await readFile(join(dir, BUILD_MANIFEST)));
  return { version: manifest.version, manifest, files, executable: new Set(), bytes };
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23);
}

async function pruneBackups(dir: string): Promise<void> {
  const entries = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.startsWith(`${PLUGIN_NAME}-`)).sort();
  for (const old of entries.slice(0, Math.max(0, entries.length - KEEP_BACKUPS))) await rm(join(dir, old), { recursive: true, force: true });
}

const IN_USE = new Set(['EPERM', 'EBUSY', 'EACCES']);

export class InstallError extends Error {
  constructor(
    readonly code: 'IN_USE' | 'VERIFY_FAILED' | 'NOT_FOUND' | 'FOREIGN' | 'NO_BACKUP' | 'BAD_BUILD',
    message: string,
  ) {
    super(message);
    this.name = 'InstallError';
  }
}

function inUseError(loc: Locations, error: unknown): unknown {
  if (!IN_USE.has((error as NodeJS.ErrnoException)?.code ?? '')) return error;
  return new InstallError(
    'IN_USE',
    `The installed ${PRODUCT} (${loc.target}) is in use by Antigravity, so it was left untouched.\n` +
      'Quit Antigravity (or turn off the ZeroG sidecar in Customizations), then run this again.',
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** How long a rename is retried while Windows reports the folder in use. */
const RENAME_WAIT_MS = 1500;

/** Renames, retrying briefly while Windows still reports the folder in use (antivirus, a process just exiting). */
async function renameWhenFree(from: string, to: string, waitMs = RENAME_WAIT_MS): Promise<void> {
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!IN_USE.has((error as NodeJS.ErrnoException)?.code ?? '') || Date.now() >= until) throw error;
      await sleep(40);
    }
  }
}

/** Moves the installed plugin into the backup folder. Returns the backup path. */
async function backupInstalled(loc: Locations, reason: string, waitMs = RENAME_WAIT_MS): Promise<string> {
  const manifest = await readJson<{ version?: string }>(join(loc.target, 'plugin.json'));
  await mkdir(loc.backups, { recursive: true });
  const dest = join(loc.backups, `${PLUGIN_NAME}-${stamp()}-${manifest?.version ?? 'unknown'}-${reason}`);
  try {
    await renameWhenFree(loc.target, dest, waitMs);
  } catch (error) {
    // Different volume: copy, then remove.
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw inUseError(loc, error);
    await cp(loc.target, dest, { recursive: true });
    await rm(loc.target, { recursive: true, force: true });
  }
  return dest;
}

/**
 * Starts the installed copy once in a throw-away profile (its own port, token and empty
 * folders: nothing of the user's is read or written) and checks that it answers with the
 * version it was built as. `entry` starts one version slot directly instead of the loader.
 */
export async function verifyInstalled(target: string, version: string, entry?: string): Promise<void> {
  const sidecar = await bootSidecar(join(target, 'sidecars', 'hub'), { timeoutMs: 20_000, ...(entry ? { entry } : {}) });
  try {
    const res = await fetch(`${sidecar.base}/api/meta`, { headers: { 'X-Sidecar-Token': sidecar.token } });
    const meta = res.ok ? ((await res.json()) as { version?: string }) : null;
    if (meta?.version !== version) throw new Error(`it answered ${res.status} with version ${meta?.version ?? 'none'}, expected ${version}`);
  } finally {
    await sidecar.stop();
  }
}

// ── Antigravity: is the ZeroG service running, and restart it ─────────────

export interface ServiceState {
  /** Antigravity's language server answered. */
  host: boolean;
  status: string | null;
  running: boolean;
}

export async function serviceState(loc: Locations, fetchImpl: typeof fetch = fetch): Promise<ServiceState> {
  const ls = discoverLanguageServer(loc.appData, {});
  if (!ls) return { host: false, status: null, running: false };
  try {
    const res = await fetchImpl(hostRpcUrl(ls.address, 'GetSidecars'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-codeium-csrf-token': ls.csrfToken },
      body: '{}',
      signal: AbortSignal.timeout(5000),
    });
    const body = (await res.json()) as { sidecars?: { sidecarId?: string; status?: string }[] };
    const own = body.sidecars?.find((s) => s.sidecarId === SIDECAR_ID);
    const status = own?.status === undefined ? null : enumValue('sidecarStatus', own.status);
    return { host: true, status, running: status === 'RUNNING' };
  } catch {
    return { host: false, status: null, running: false };
  }
}

/** Asks Antigravity to restart the ZeroG sidecar (its own restart, as in Customizations). */
export async function restartService(loc: Locations, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const ls = discoverLanguageServer(loc.appData, {});
  if (!ls) return false;
  return (await hostRestartSidecar(ls, fetchImpl)).ok;
}

/** Waits until the switched version has started and confirmed itself (active.json state ok). */
export async function waitForSwitch(target: string, version: string, timeoutMs = 90_000): Promise<'ok' | 'rolled-back' | 'timeout'> {
  const hub = hubDirOf(target);
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const p = readPointer(hub);
    if (p?.version === version && p.state === 'ok') return 'ok';
    if (p?.rolledBack?.from === version) return 'rolled-back';
    await sleep(500);
  }
  return 'timeout';
}

// ── install ───────────────────────────────────────────────────────────────

export interface InstallOptions {
  source: string;
  loc?: Locations;
  log?: Log;
  beforeSwap?: () => Promise<void>;
  verify?: (target: string, version: string, entry?: string) => Promise<void>;
  /** Restart the running ZeroG service after an in-place install (default: ask Antigravity when it runs). */
  restart?: (loc: Locations) => Promise<boolean>;
  /** Whether the ZeroG service runs now; decides if a restart is needed. */
  service?: (loc: Locations) => Promise<ServiceState>;
  /** How long to wait for the restarted service to confirm the new version. */
  waitMs?: number;
}

export interface InstallResult {
  version: string;
  target: string;
  backup?: string;
  /** 'fresh': first install; 'swap': the folder was replaced; 'slot': installed next to the running version. */
  mode: 'fresh' | 'swap' | 'slot';
  /** For an in-place install: whether the running service switched already. */
  switched?: 'ok' | 'rolled-back' | 'timeout' | 'next-start';
}

/**
 * `beforeSwap` runs after the new copy is staged and verified, right before the installed folder
 * is moved aside. `verify(target, version)` runs once the new copy is in place; if it throws, the
 * new copy is removed and the previous version is put back. A folder Windows will not move (the
 * sidecar runs from it) gets the new version as a slot instead, when the build supports it.
 */
export async function install(opts: InstallOptions): Promise<InstallResult> {
  const loc = opts.loc ?? locations();
  const log = opts.log ?? console.log;
  if (!existsSync(loc.pluginsDir)) {
    throw new InstallError('NOT_FOUND', `Antigravity plugin folder not found: ${loc.pluginsDir}\nStart Antigravity once, or set ZEROG_GEMINI_DIR if your profile lives elsewhere.`);
  }
  const manifest = await verifyBuild(opts.source).catch((error: Error) => {
    throw new InstallError('BAD_BUILD', error.message);
  });

  if (existsSync(loc.target) && !(await isZerogPlugin(loc.target))) {
    throw new InstallError('FOREIGN', `${loc.target} exists but is not a ${PRODUCT} plugin; refusing to touch it.`);
  }
  const existed = existsSync(loc.target);
  // An install from before the plugin was renamed: its settings and records come along once.
  const old = legacyOf(loc);
  const legacy = await hasLegacy(old);
  if (legacy && !existed) await carryOver(loc, old, log);

  // Stage a full copy first; only a complete copy is ever moved into place.
  await rm(loc.staging, { recursive: true, force: true });
  await cp(opts.source, loc.staging, { recursive: true });
  await verifyBuild(loc.staging);

  let backup: string | undefined;
  try {
    if (opts.beforeSwap) await opts.beforeSwap();
    if (existed) backup = await backupInstalled(loc, 'replaced');
  } catch (error) {
    // Nothing was replaced; do not leave the staged copy in Antigravity's config folder.
    await rm(loc.staging, { recursive: true, force: true });
    if (error instanceof InstallError && error.code === 'IN_USE' && (manifest.layout ?? 1) >= 2) {
      log('The installed copy is in use by Antigravity: installing the new version next to it instead.');
      const slot = await installSlot({ ...opts, loc, log }, manifest.version);
      if (legacy) await retire(loc, old, log);
      return slot;
    }
    throw error;
  }
  try {
    // The copy was just written and checked: a virus scanner or the indexer may still hold a file in it.
    await renameWhenFree(loc.staging, loc.target);
  } catch (error) {
    if (backup) await renameWhenFree(backup, loc.target).catch(() => {});
    await rm(loc.staging, { recursive: true, force: true });
    throw error;
  }
  if (opts.verify) {
    try {
      await opts.verify(loc.target, manifest.version);
    } catch (error) {
      // Only ZeroG's own freshly copied files are removed; the previous version comes back as it was.
      await rm(loc.target, { recursive: true, force: true, maxRetries: 3 });
      if (backup) await renameWhenFree(backup, loc.target);
      throw new InstallError('VERIFY_FAILED', `${PRODUCT} ${manifest.version} did not start after installing (${(error as Error).message}). ${backup ? 'The previous version was put back.' : 'Nothing is installed.'}`);
    }
  }
  await pruneBackups(loc.backups);

  log(`${PRODUCT} ${manifest.version} installed → ${loc.target}${opts.verify ? ' (started once and answered)' : ''}`);
  if (backup) log(`Previous version backed up → ${backup}`);
  const result: InstallResult = { version: manifest.version, target: loc.target, ...(backup ? { backup } : {}), mode: existed ? 'swap' : 'fresh' };
  if (existed) {
    // On macOS and Linux the folder moves even while the old service runs from it: restart it.
    const state = await (opts.service ?? serviceState)(loc);
    if (state.running) {
      const restarted = await (opts.restart ?? restartService)(loc);
      log(restarted ? 'Asked Antigravity to restart the ZeroG service.' : 'Restart the ZeroG sidecar in Antigravity (Customizations) to load the new version.');
    }
  }
  if (legacy) await retire(loc, old, log);
  return result;
}

/** In-place install next to a running version: new slot, switch, restart the ZeroG service, confirm. */
async function installSlot(opts: InstallOptions & { loc: Locations; log: Log }, version: string): Promise<InstallResult> {
  const { loc, log } = opts;
  const pkg = await packageFromDir(opts.source);
  // The slot alone is started in a throw-away profile first: a build that cannot start never gets switched to.
  if (opts.verify) {
    const probe = join(loc.configDir, `.${PLUGIN_NAME}-probe-${randomBytes(4).toString('hex')}`);
    try {
      await cp(opts.source, probe, { recursive: true });
      await opts.verify(probe, version, `app/${version}/server.mjs`);
    } catch (error) {
      throw new InstallError('VERIFY_FAILED', `${PRODUCT} ${version} did not start in a test run (${(error as Error).message}); the installed version was left as it was.`);
    } finally {
      await rm(probe, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
  }
  const result = await applyPackage({
    pluginDir: loc.target,
    pkg,
    updateId: `install-${stamp()}`,
    dataDir: loc.sidecarData,
    backupRoot: loc.backups,
    allowSame: true,
    log: (m) => log(`  ${m}`),
  });
  log(`${PRODUCT} ${version} installed next to ${result.from} in ${loc.target}`);
  log(`Backup of the previous version → ${result.pluginBackup}`);
  const state = await (opts.service ?? serviceState)(loc);
  if (!state.running) {
    log('The ZeroG service is not running now; the new version starts the next time Antigravity starts it.');
    return { version, target: loc.target, backup: result.pluginBackup, mode: 'slot', switched: 'next-start' };
  }
  const restarted = await (opts.restart ?? restartService)(loc);
  if (!restarted) {
    log('Could not ask Antigravity to restart the ZeroG service. Restart the ZeroG sidecar in Customizations (or restart Antigravity) to finish.');
    return { version, target: loc.target, backup: result.pluginBackup, mode: 'slot', switched: 'next-start' };
  }
  log('Asked Antigravity to restart the ZeroG service; waiting for the new version to confirm…');
  const switched = await waitForSwitch(loc.target, version, opts.waitMs ?? 90_000);
  if (switched === 'ok') log(`The ZeroG service now runs ${version}.`);
  else if (switched === 'rolled-back') log(`${version} did not start correctly; the previous version was restored automatically.`);
  else log('The ZeroG service has not confirmed the new version yet; check Customizations → ZeroG sidecar.');
  return { version, target: loc.target, backup: result.pluginBackup, mode: 'slot', switched };
}

// ── rollback, uninstall ───────────────────────────────────────────────────

/** Back to the version that ran before the last in-place update, then restart the service. */
export async function rollback(opts: { loc?: Locations; log?: Log; restart?: (loc: Locations) => Promise<boolean> } = {}): Promise<string | null> {
  const loc = opts.loc ?? locations();
  const log = opts.log ?? console.log;
  if (!(await isZerogPlugin(loc.target))) throw new InstallError('NOT_FOUND', `${PRODUCT} is not installed at ${loc.target}`);
  // The data stays as it is now (as for the panel's rollback); `--restore` brings back a full copy.
  const pointer = rollbackSlot(loc.target, 'manual');
  if (!pointer) return null;
  log(`Switched back to ${pointer.version}.`);
  const restarted = await (opts.restart ?? restartService)(loc);
  log(restarted ? 'Asked Antigravity to restart the ZeroG service.' : 'Restart the ZeroG sidecar in Antigravity (or Antigravity itself) to run it.');
  return pointer.version;
}

/** macOS: deletes the "Antigravity (ZeroG)" launcher, but only when its marker says ZeroG made it. */
export async function removeMacLauncher({ loc = locations(), log = console.log as Log, platform = process.platform } = {}): Promise<boolean> {
  if (platform !== 'darwin' || !existsSync(loc.launcher)) return false;
  const mark = await readJson<{ by?: string }>(join(loc.launcher, 'Contents', 'Resources', 'zerog-launcher.json'));
  // The marker value predates the hyphenated product name and is kept so older launchers are recognised.
  if (mark?.by !== 'ZeroG-AGY Toolkit') {
    log(`${loc.launcher} was not made by ZeroG; it was left alone.`);
    return false;
  }
  try {
    await rm(loc.launcher, { recursive: true, force: true });
    log(`Removed the enhanced-mode launcher ${loc.launcher}; Antigravity itself is unchanged.`);
    return true;
  } catch (error) {
    log(`Could not remove ${loc.launcher}: ${(error as Error).message}. Delete it in Finder if you no longer want it.`);
    return false;
  }
}

/** Linux: deletes the "Antigravity (ZeroG)" .desktop launcher, but only when it carries ZeroG's mark. */
export async function removeLinuxLauncher({ loc = locations(), log = console.log as Log, platform = process.platform } = {}): Promise<boolean> {
  if (platform !== 'linux' || !existsSync(loc.linuxLauncher)) return false;
  const text = await readFile(loc.linuxLauncher, 'utf8').catch(() => '');
  if (!text.includes(LINUX_DESKTOP_MARK)) {
    log(`${loc.linuxLauncher} was not made by ZeroG; it was left alone.`);
    return false;
  }
  try {
    await rm(loc.linuxLauncher, { force: true });
    log(`Removed the enhanced-mode launcher ${loc.linuxLauncher}; Antigravity itself is unchanged.`);
    return true;
  } catch (error) {
    log(`Could not remove ${loc.linuxLauncher}: ${(error as Error).message}. Delete it yourself if you no longer want it.`);
    return false;
  }
}

/**
 * Takes the flags ZeroG added (enhanced mode, the standalone proxy) back off Antigravity's
 * shortcuts (Windows). Runs this version's restore script, written over the one an earlier
 * version left, so flags an older ZeroG added come off too.
 */
export async function restoreShortcuts({ loc = locations(), log = console.log as Log, platform = process.platform } = {}): Promise<{ restored: number; failed: number }> {
  const script = join(loc.native, 'restore-shortcuts.ps1');
  const manifest = join(loc.native, 'shortcuts.json');
  if (platform !== 'win32' || !existsSync(manifest)) return { restored: 0, failed: 0 };
  try {
    await writeFile(script, `﻿${SHORTCUT_RESTORE_SCRIPT}`);
  } catch (error) {
    if (!existsSync(script)) {
      log(`Could not restore Antigravity shortcuts: ${(error as Error).message}`);
      return { restored: 0, failed: 1 };
    }
  }
  const shell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const out = await new Promise<string | null>((resolve) => {
    execFile(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Manifest', manifest], { windowsHide: true, timeout: 30_000 }, (error, stdout) =>
      resolve(error ? null : String(stdout)),
    );
  });
  let results: { changed?: boolean; ok?: boolean }[] | null;
  try {
    results = JSON.parse(String(out ?? '').trim() || '[]') as { changed?: boolean; ok?: boolean }[];
  } catch {
    results = null;
  }
  if (!Array.isArray(results)) {
    log(`Could not restore Antigravity shortcuts automatically; run: powershell -File "${script}" -Manifest "${manifest}"`);
    return { restored: 0, failed: 1 };
  }
  const restored = results.filter((r) => r.changed).length;
  const failed = results.filter((r) => !r.ok).length;
  if (restored) log(`Antigravity shortcuts restored: ${restored}`);
  if (failed) log(`${failed} shortcut(s) could not be restored; run: powershell -File "${script}" -Manifest "${manifest}"`);
  return { restored, failed };
}

type CmdRunner = (args: string[]) => Promise<string>;
const cmdkey: CmdRunner = (args) =>
  new Promise((resolve, reject) => execFile('cmdkey.exe', args, { windowsHide: true, timeout: 15_000 }, (error, stdout) => (error ? reject(error) : resolve(String(stdout)))));

/** Deletes the sign-ins ZeroG saved for one-click switching; Antigravity's own entry stays. */
export async function forgetSavedSignIns({ run = cmdkey, log = console.log as Log } = {}): Promise<number> {
  if (process.platform !== 'win32' && run === cmdkey) {
    if (process.platform !== 'darwin' && process.platform !== 'linux') return 0;
    // macOS Keychain / Linux keyring entries "zerog-agy", or ~/.zerog/vault where there is no keyring.
    const vault = await createPosixVault();
    const removed = await vault.purge();
    if (removed) log(`Removed ${removed} sign-in(s) ZeroG had saved (${vault.kind === 'keychain' ? 'macOS Keychain' : vault.kind === 'secret-service' ? 'system keyring' : '~/.zerog/vault'}); Antigravity's own sign-in is unchanged.`);
    return removed;
  }
  const text = await run(['/list']);
  const targets = [...new Set([...text.matchAll(/zerog-agy:(?:acct:[0-9a-f]{12}|backup)(?![0-9a-z:-])/g)].map((m) => m[0]))];
  let removed = 0;
  for (const target of targets) {
    try {
      await run([`/delete:${target}`]);
      removed++;
    } catch (error) {
      log(`Could not remove the saved sign-in ${target}: ${(error as Error).message}`);
    }
  }
  if (removed) log(`Removed ${removed} sign-in(s) ZeroG had saved in the Windows Credential Manager; Antigravity's own sign-in is unchanged.`);
  return removed;
}

/**
 * With --remove-data: the keys that sealed the AI provider keys and proxy password in the
 * settings being deleted (src/server/settings-key.ts). A key belongs to one data folder; only
 * the two inside ZeroG's data folder go (the installed copy's and a standalone run's), so a
 * development copy or an instance elsewhere keeps its own.
 */
export async function forgetSettingsKeys({
  loc,
  run = cmdkey,
  store,
  log = console.log as Log,
  platform = process.platform,
}: { loc: Locations; run?: CmdRunner; store?: SecretStore | null; log?: Log; platform?: NodeJS.Platform }): Promise<number> {
  const tags = [...new Set([loc.sidecarData, join(loc.data, 'standalone', 'data')].map((dir) => folderTag(dir, platform)))];
  let removed = 0;
  if (platform === 'win32') {
    const text = await run(['/list']);
    for (const tag of tags) {
      const target = `zerog-agy:settings-key:${tag}`;
      if (!new RegExp(`target=${target}(?![0-9a-z:-])`).test(text)) continue;
      try {
        await run([`/delete:${target}`]);
        removed++;
      } catch (error) {
        log(`Could not remove the settings key ${target}: ${(error as Error).message}`);
      }
    }
  } else if (platform === 'darwin' || platform === 'linux') {
    const keyring = store === undefined ? await detectStore(platform) : store;
    if (!keyring) return 0;
    for (const tag of tags) if (await keyring.delete(ZG_SERVICE, `settings-key-${tag}`).catch(() => false)) removed++;
  }
  if (removed) log('Removed the key that protected the AI provider keys and proxy password in the deleted settings.');
  return removed;
}

/**
 * What ZeroG put in ~/.zerog beside its backups: the tray / menu-bar icon (asked to quit first, as
 * it keeps running after Antigravity closes), its state, and the `zerog` command-line launchers,
 * which would point at the removed plugin.
 */
export async function removeCompanions({ loc, log = console.log as Log, tray = true }: { loc: Locations; log?: Log; tray?: boolean }): Promise<void> {
  const trayDir = join(loc.zerog, TRAY_DIR);
  if (tray && existsSync(trayDir)) {
    const quiet = { info: () => {}, warn: (_s: string, m: string) => log(`Tray icon: ${m}`) };
    await new TrayManager({ stateDir: loc.zerog, log: quiet }).stop().catch((error: Error) => log(`The tray icon was not closed: ${error.message}`));
  }
  let removed = false;
  for (const path of [trayDir, join(loc.zerog, TRAY_STATE_FILE), join(loc.zerog, 'bin')]) {
    if (!existsSync(path)) continue;
    await rm(path, { recursive: true, force: true, maxRetries: 3 }).catch((error: Error) => log(`Not removed: ${path} (${error.message})`));
    removed = true;
  }
  if (removed) log('Removed the tray icon and the zerog command-line launchers.');
}

export async function uninstall(
  opts: { loc?: Locations; removeData?: boolean; log?: Log; signIns?: { run?: CmdRunner } | null; platform?: NodeJS.Platform } = {},
): Promise<{ removed: boolean; backup?: string }> {
  const loc = opts.loc ?? locations();
  const log = opts.log ?? console.log;
  const platform = opts.platform ?? process.platform;
  if (!existsSync(loc.target)) {
    log(`${PRODUCT} is not installed (${loc.target} does not exist).`);
    return { removed: false };
  }
  if (!(await isZerogPlugin(loc.target))) {
    throw new InstallError('FOREIGN', `${loc.target} is not a ${PRODUCT} plugin; refusing to touch it.`);
  }
  const backup = await backupInstalled(loc, 'uninstalled');
  await pruneBackups(loc.backups);
  // Antigravity must start normally again once ZeroG is gone.
  await restoreShortcuts({ loc, log, platform });
  await removeMacLauncher({ loc, log, platform });
  await removeLinuxLauncher({ loc, log, platform });
  await removeCompanions({ loc, log });
  if (opts.signIns) await forgetSavedSignIns({ ...opts.signIns, log }).catch((error: Error) => log(`Saved sign-ins were not removed: ${error.message}`));
  log(`${PRODUCT} removed from ${loc.target}`);
  log(`A copy was kept at ${backup} (restore with: install.ps1 -Restore  /  ./install.sh --restore)`);

  if (opts.removeData && existsSync(loc.data)) {
    // Only ZeroG's own settings and caches. Conversations live elsewhere and are never touched.
    if (opts.signIns) await forgetSettingsKeys({ loc, ...opts.signIns, log, platform }).catch((error: Error) => log(`The settings key was not removed: ${error.message}`));
    await rm(loc.data, { recursive: true, force: true });
    log(`ZeroG data removed: ${loc.data}`);
  } else if (existsSync(loc.data)) {
    log(`ZeroG settings and cache kept at ${loc.data} (pass --remove-data to delete them).`);
  }
  log('Your Antigravity conversations, settings and other plugins were not touched.');
  return { removed: true, backup };
}

export async function latestBackup(loc: Locations = locations()): Promise<string | undefined> {
  const entries = (await readdir(loc.backups).catch(() => [] as string[])).filter((n) => n.startsWith(`${PLUGIN_NAME}-`)).sort();
  const last = entries.at(-1);
  if (!last) return undefined;
  const dir = join(loc.backups, last);
  return (await stat(dir)).isDirectory() && (await isZerogPlugin(dir)) ? dir : undefined;
}

// ── doctor ────────────────────────────────────────────────────────────────

export interface DoctorReport {
  product: string;
  platform: ReturnType<typeof detectPlatform>;
  node: string;
  runtime: 'node' | 'antigravity';
  paths: { plugins: string; target: string; data: string; backups: string };
  antigravityProfile: boolean;
  installed: { version: string | null; slot: string | null; slots: string[]; pointer: ReturnType<typeof readPointer> } | null;
  service: ServiceState;
  backups: string[];
  problems: string[];
}

export async function doctor(loc: Locations = locations()): Promise<DoctorReport> {
  const platform = detectPlatform();
  const problems: string[] = [];
  const profile = existsSync(loc.pluginsDir);
  if (!profile) problems.push(`Antigravity profile not found (${loc.pluginsDir}); start Antigravity once on this system.`);
  if (platform.support === 'unsupported') problems.push(`${platform.label} is not supported.`);
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13)) problems.push(`Node.js ${process.versions.node} is older than 22.13.`);
  let installed: DoctorReport['installed'] = null;
  if (await isZerogPlugin(loc.target)) {
    const hub = hubDirOf(loc.target);
    const version = (await readJson<{ version?: string }>(join(loc.target, 'plugin.json')))?.version ?? null;
    installed = { version, slot: runningSlot(loc.target), slots: listSlots(hub), pointer: readPointer(hub) };
    if (installed.pointer?.state === 'pending') problems.push(`Version ${installed.pointer.version} is waiting for its first start (restart the ZeroG service).`);
    try {
      await verifyBuild(loc.target);
    } catch (error) {
      problems.push(`Installed files do not match their manifest: ${(error as Error).message}`);
    }
  } else if (existsSync(loc.target)) problems.push(`${loc.target} exists but is not ZeroG.`);
  const service = await serviceState(loc);
  if (installed && service.host && !service.running) problems.push(`The ZeroG sidecar is ${service.status ?? 'not listed'}: turn it on in Antigravity → Customizations.`);
  const left = await legacyLeft(legacyOf(loc));
  if (left) problems.push(`An earlier ZeroG install is still in ${left}; while Antigravity runs it next to this one, the running effects flicker. Restart Antigravity (ZeroG moves it out of the way when it starts), or close Antigravity and run the installer again.`);
  const backups = (await readdir(loc.backups).catch(() => [] as string[])).filter((n) => n.startsWith(`${PLUGIN_NAME}-`)).sort().reverse();
  return {
    product: PRODUCT,
    platform,
    node: process.versions.node,
    runtime: process.env.ELECTRON_RUN_AS_NODE ? 'antigravity' : 'node',
    paths: { plugins: loc.pluginsDir, target: loc.target, data: loc.data, backups: loc.backups },
    antigravityProfile: profile,
    installed,
    service,
    backups,
    problems,
  };
}

export const ENABLE_HINT = [
  'Next step — enable it in Antigravity (ZeroG never edits Antigravity settings for you):',
  '  1. Open Antigravity → Customizations (or open customization://zerog).',
  `  2. Turn on the ${PRODUCT} plugin, then its "${PRODUCT}" sidecar.`,
  '  3. Open the ZeroG panel from the auxiliary pane.',
].join('\n');

/** Paths shown to people use ~ for the home folder. */
export const tilde = (p: string, home = homedir()): string => (p.startsWith(home) ? `~${sep}${relative(home, p)}` : p);
