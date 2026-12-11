// Shared by the native package builders (windows.mjs, macos.mjs, linux.mjs). They build nothing:
// each one wraps the universal zip that scripts/release.mjs left in release/, so the release
// workflow builds that zip once and every system packs the very same bytes. Afterwards
// `node scripts/release.mjs --sums` lists and signs the new file with the others.
//
// --try (every builder): after building, install from the package into a throw-away profile
// (HOME, USERPROFILE and the ZEROG_* folders point into a temp folder) and check that ZeroG landed
// there. CI does this on every pull request; nobody's real Antigravity profile is touched.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PRODUCT, root, updateRepo, version } from '../lib.mjs';

export { PRODUCT, root, updateRepo, version };
export const releaseDir = join(root, 'release');
export const top = `${PRODUCT}-v${version}`;
export const zipName = `${top}-universal.zip`;
export const zipPath = join(releaseDir, zipName);
export const tryInstall = process.argv.includes('--try');

/** @typedef {import('node:child_process').ExecFileSyncOptions} ExecFileSyncOptions */

/** @param {string} tag */
export const logger = (tag) => /** @param {string} msg */ (msg) => console.log(`[package:${tag}] ${msg}`);
/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {ExecFileSyncOptions} [opts]
 */
export const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });
/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {ExecFileSyncOptions} [opts]
 */
export const capture = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], ...opts }).toString();
/** @param {string} label */
export const tempDir = (label) => mkdtempSync(join(tmpdir(), `zerog-${label}-`));
/** @param {string} path */
export const remove = (path) => rmSync(path, { recursive: true, force: true, maxRetries: 3 });
/**
 * A source file from packaging/, with the line endings the target system needs.
 * @param {string} rel
 * @param {string} [eol]
 */
export const packagingFile = (rel, eol = '\n') => Buffer.from(readFileSync(join(root, 'packaging', ...rel.split('/')), 'utf8').replace(/\r?\n/g, eol));

export function releaseZip() {
  if (!existsSync(zipPath)) throw new Error(`release/${zipName} is missing: run "pnpm release" or "node scripts/release.mjs --zip" first`);
  return readFileSync(zipPath);
}

/**
 * Unpacks the release zip into dir with the updater's own zip reader, keeping executable bits; returns the release folder.
 * @param {string} dir
 */
export async function unpackRelease(dir) {
  const esbuild = await import('esbuild');
  const tools = tempDir('package-tools');
  /** @type {typeof import('../../src/update/zip.js').readZip} */
  let readZip;
  try {
    await esbuild.build({
      stdin: { contents: "export { readZip } from './src/update/zip.ts';", resolveDir: root, loader: 'ts' },
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: join(tools, 'tools.mjs'),
      logLevel: 'warning',
    });
    ({ readZip } = await import(pathToFileURL(join(tools, 'tools.mjs')).href));
  } finally {
    remove(tools);
  }
  for (const e of readZip(releaseZip())) {
    if (e.dir) continue;
    const dest = join(dir, ...e.name.split('/'));
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, e.read());
    if (process.platform !== 'win32') chmodSync(dest, (e.mode ?? 0o644) & 0o111 ? 0o755 : 0o644);
  }
  const folder = join(dir, top);
  for (const need of ['install.sh', 'uninstall.sh', 'Install ZeroG.cmd', 'Install ZeroG.command', 'dist/zerog/zerog-manifest.json']) {
    if (!existsSync(join(folder, ...need.split('/')))) throw new Error(`${zipName} has no ${top}/${need}`);
  }
  return folder;
}

/** A throw-away home with an empty Antigravity profile, for --try. */
export function throwawayProfile() {
  const home = tempDir('package-try');
  const gemini = join(home, '.gemini');
  mkdirSync(join(gemini, 'config', 'plugins'), { recursive: true });
  mkdirSync(join(gemini, 'antigravity'), { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    ZEROG_GEMINI_DIR: gemini,
    ZEROG_BACKUP_DIR: join(home, 'backups'),
    ZEROG_NATIVE_STATE_DIR: join(home, 'native'),
  };
  const manifest = join(gemini, 'config', 'plugins', 'zerog', 'zerog-manifest.json');
  return {
    home,
    env,
    /** The installed plugin's version, or null. */
    installed: () => (existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).version : null),
    remove: () => remove(home),
  };
}

/**
 * Runs main() and turns a failure into one clear line and exit code 1.
 * @param {string} tag
 * @param {(say: (msg: string) => void) => Promise<void>} fn
 */
export async function main(tag, fn) {
  try {
    await fn(logger(tag));
  } catch (error) {
    console.error(`[package:${tag}] FAILED: ${/** @type {Error} */ (error).message}`);
    process.exit(1);
  }
}
