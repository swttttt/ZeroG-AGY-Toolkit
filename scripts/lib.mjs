import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const override = process.env.ZEROG_BUILD_VERSION;
if (override && !SEMVER.test(override)) throw new Error(`ZEROG_BUILD_VERSION is not a semantic version: ${override}`);
/** The version being built: package.json, or ZEROG_BUILD_VERSION for test builds of a "next" version. */
export const version = override || pkg.version;

/** owner/name of the official GitHub repository, read from package.json "repository". */
export function repoSlug(p = pkg) {
  const url = typeof p.repository === 'string' ? p.repository : p.repository?.url;
  const m = /github\.com[/:]([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?$/.exec(url ?? '');
  return m ? m[1] : '';
}
export const updateRepo = repoSlug();

/**
 * Public key releases are signed with (Ed25519, PEM). From ZEROG_UPDATE_PUBKEY, or
 * keys/update-signing.pub in the repository. Empty: the build checks SHA-256 only.
 */
export function updatePublicKey() {
  if (process.env.ZEROG_UPDATE_PUBKEY) return process.env.ZEROG_UPDATE_PUBKEY.replace(/\\n/g, '\n');
  const file = join(root, 'keys', 'update-signing.pub');
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

export function defines() {
  return {
    __ZEROG_VERSION__: JSON.stringify(version),
    __ZEROG_UPDATE_REPO__: JSON.stringify(updateRepo),
    __ZEROG_UPDATE_PUBKEY__: JSON.stringify(updatePublicKey()),
  };
}

const node = (entry, outfile) => ({
  entryPoints: [join(root, entry)],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  legalComments: 'none',
  define: defines(),
  logLevel: 'warning',
});

/** esbuild options for the sidecar server: one self-contained ESM file. */
export function serverBuildOptions(outfile) {
  return { ...node('src/server/main.ts', outfile), sourcemap: 'linked' };
}

/** The boot loader (sidecars/hub/main.mjs): picks the version slot and imports it. */
export function loaderBuildOptions(outfile) {
  return { ...node('src/loader/main.ts', outfile), minifySyntax: true };
}

/** The MCP App boot loader (sidecars/hub/mcp-app.mjs): follows active.json into the slot's MCP App server. */
export function mcpAppLoaderBuildOptions(outfile) {
  return { ...node('src/loader/mcp-app.ts', outfile), minifySyntax: true };
}

/** The Delegation MCP boot loader (sidecars/hub/mcp-delegation.mjs): follows active.json into the slot's delegation MCP server. */
export function mcpDelegationLoaderBuildOptions(outfile) {
  return { ...node('src/loader/mcp-delegation.ts', outfile), minifySyntax: true };
}

/**
 * The command-line programs (app/<version>/bin/zerog.mjs, zerog-mcp.mjs). The modules
 * run nothing when imported (tests); __ZEROG_CLI_ENTRY__ makes the build start its program.
 */
const program = (entry, name, outfile) => {
  const base = node(entry, outfile);
  return { ...base, define: { ...base.define, __ZEROG_CLI_ENTRY__: JSON.stringify(name) }, minifySyntax: true };
};

/** `zerog`: the command line (src/cli/zerog.ts). */
export function cliBuildOptions(outfile) {
  return program('src/cli/zerog.ts', 'zerog', outfile);
}

/** `zerog-mcp`: the MCP server over stdio (src/cli/mcp.ts). */
export function mcpBuildOptions(outfile) {
  return program('src/cli/mcp.ts', 'mcp', outfile);
}

/** `zerog-mcp-app`: native Antigravity MCP App server for the left-sidebar global view. */
export function mcpAppBuildOptions(outfile) {
  return program('src/cli/mcp-app.ts', 'mcp-app', outfile);
}

/** `zerog-delegation-mcp`: opt-in multi-agent & custom-model delegation MCP server. */
export function mcpDelegationBuildOptions(outfile) {
  return program('src/cli/mcp-delegation.ts', 'mcp-delegation', outfile);
}

/** The installer behind install.ps1 / install.sh (dist/installer/zerog-install.mjs). */
export function installerBuildOptions(outfile) {
  // zod and friends are CommonJS-free ESM; `require` is still provided for any bundled dependency that asks.
  return { ...node('src/installer/cli.ts', outfile), minifySyntax: true, banner: { js: "import { createRequire as __zgRequire } from 'node:module'; const require = __zgRequire(import.meta.url);" } };
}

export const PLUGIN_DIR_NAME = 'zerog';
export const SIDECAR_ID = 'hub';
export const PRODUCT = 'ZeroG-AGY-Toolkit';
