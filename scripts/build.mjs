// Production build → dist/zerog, a self-contained Antigravity plugin folder
// with no node_modules, plus dist/installer/zerog-install.mjs.
//
//   dist/zerog/
//     plugin.json · assets/ · README.md · CHANGELOG.md · LICENSE
//     sidecars/hub/sidecar.json
//     sidecars/hub/main.mjs              boot loader: picks the version slot
//     sidecars/hub/app/<version>/        this version: server.mjs + native-i18n/ (translation tables) + ui/ + bin/ (zerog, zerog-mcp)
//     zerog-manifest.json               SHA-256 of every file (layout 2)
//
// The version slot lets an installed copy update itself in place: a new
// version is written next to the running one and switched to atomically.
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import * as esbuild from 'esbuild';
import { build as viteBuild } from 'vite';
import {
  buildTime,
  cliBuildOptions,
  installerBuildOptions,
  loaderBuildOptions,
  mcpAppBuildOptions,
  mcpAppLoaderBuildOptions,
  mcpBuildOptions,
  mcpDelegationBuildOptions,
  mcpDelegationLoaderBuildOptions,
  PLUGIN_DIR_NAME,
  root,
  serverBuildOptions,
  SIDECAR_ID,
  updateRepo,
  version,
} from './lib.mjs';

const out = join(root, 'dist', PLUGIN_DIR_NAME);
const sidecarDir = join(out, 'sidecars', SIDECAR_ID);
const slotDir = join(sidecarDir, 'app', version);
const started = Date.now();
// The last commit's time, not now: the same commit builds the same bytes (see buildTime in lib.mjs).
const builtAt = buildTime().toISOString();

await rm(out, { recursive: true, force: true });
await mkdir(slotDir, { recursive: true });

// 1. UI → sidecars/hub/app/<version>/ui (vite.config.ts reads the same version)
await viteBuild({ configFile: join(root, 'vite.config.ts'), logLevel: 'warn' });

// 2. Server → sidecars/hub/app/<version>/server.mjs (single file, Node built-ins only), and the
//    Antigravity translation tables beside it in native-i18n/<lang>.json, read when first used
await esbuild.build({ ...serverBuildOptions(join(slotDir, 'server.mjs')), sourcemap: false, minifySyntax: true });

// 2b. Command line, MCP server, native MCP App and Delegation MCP → sidecars/hub/app/<version>/bin/
await esbuild.build(cliBuildOptions(join(slotDir, 'bin', 'zerog.mjs')));
await esbuild.build(mcpBuildOptions(join(slotDir, 'bin', 'zerog-mcp.mjs')));
await esbuild.build(mcpAppBuildOptions(join(slotDir, 'bin', 'zerog-mcp-app.mjs')));
await esbuild.build(mcpDelegationBuildOptions(join(slotDir, 'bin', 'zerog-delegation-mcp.mjs')));

// 3. Boot loaders → sidecars/hub/main.mjs, mcp-app.mjs & mcp-delegation.mjs
await esbuild.build(loaderBuildOptions(join(sidecarDir, 'main.mjs')));
await esbuild.build(mcpAppLoaderBuildOptions(join(sidecarDir, 'mcp-app.mjs')));
await esbuild.build(mcpDelegationLoaderBuildOptions(join(sidecarDir, 'mcp-delegation.mjs')));

// 4. Manifests, stamped with the version
const plugin = JSON.parse(await readFile(join(root, 'plugin', 'plugin.json'), 'utf8'));
plugin.version = version;
await writeFile(join(out, 'plugin.json'), `${JSON.stringify(plugin, null, 2)}\n`);
await cp(join(root, 'plugin', 'mcp_config.json'), join(out, 'mcp_config.json'));

const sidecar = JSON.parse(await readFile(join(root, 'plugin', 'sidecars', SIDECAR_ID, 'sidecar.json'), 'utf8'));
sidecar.env = { ...sidecar.env, ZEROG_VERSION: version };
await writeFile(join(sidecarDir, 'sidecar.json'), `${JSON.stringify(sidecar, null, 2)}\n`);

await cp(join(root, 'plugin', 'assets'), join(out, 'assets'), { recursive: true });
await mkdir(join(out, 'plugins'), { recursive: true });
await cp(join(root, 'plugins', 'registry.json'), join(out, 'plugins', 'registry.json')).catch(() => {});
for (const doc of ['README.md', 'CHANGELOG.md', 'LICENSE']) {
  await cp(join(root, doc), join(out, doc)).catch(() => {});
}

// 5. Integrity manifest
/**
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}
// In the order of the forward-slash paths, so the manifest comes out the same on every system.
const files = (await walk(out)).map((file) => ({ file, rel: relative(out, file).split(sep).join('/') })).sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
/** @type {Record<string, string>} */
const entries = {};
let bytes = 0;
for (const { file, rel } of files) {
  const data = await readFile(file);
  bytes += (await stat(file)).size;
  entries[rel] = createHash('sha256').update(data).digest('hex');
}
await writeFile(join(out, 'zerog-manifest.json'), `${JSON.stringify({ name: 'zerog', version, layout: 2, builtAt, files: entries }, null, 2)}\n`);

// 6. Installer
await mkdir(join(root, 'dist', 'installer'), { recursive: true });
await esbuild.build(installerBuildOptions(join(root, 'dist', 'installer', 'zerog-install.mjs')));

console.log(
  `[zerog] built v${version} → ${relative(root, out)}  (${files.length} files, ${(bytes / 1024).toFixed(0)} KiB, ${Date.now() - started} ms)${updateRepo ? `  updates: github.com/${updateRepo}` : '  updates: no repository configured'}`,
);
