// Types for scripts/lib.mjs, for the tests and for the other scripts (tsconfig.scripts.json):
// both see this file instead of the module itself, so every export is listed here.
import type { BuildOptions, Plugin } from 'esbuild';

export const root: string;
export const pkg: { version: string; repository?: string | { url?: string }; engines?: { node?: string } };
export const version: string;

/**
 * The time a build records: SOURCE_DATE_EPOCH (seconds) when set, else the time of the last
 * commit in `dir`, else now. Throws when SOURCE_DATE_EPOCH is not a whole number.
 */
export function buildTime(env?: NodeJS.ProcessEnv, dir?: string): Date;

/** owner/name of the official GitHub repository, read from package.json "repository". */
export function repoSlug(p?: { repository?: string | { url?: string } }): string;
export const updateRepo: string;

/** Public key releases are signed with (Ed25519, PEM), or '' when none is configured. */
export function updatePublicKey(): string;

/** The build-time constants (__ZEROG_VERSION__, __ZEROG_UPDATE_REPO__, __ZEROG_UPDATE_PUBKEY__). */
export function defines(): Record<string, string>;

/** Folder next to server.mjs with one JSON file per Antigravity translation table. */
export const NATIVE_TABLES_DIR: string;

/** esbuild plugin: the translation tables as files next to the output, read when first used. */
export function nativeTablesAsFiles(): Plugin;

/** Import id of the in-window components as source. */
export const ENHANCE_RUNTIME_ID: 'virtual:zerog-enhance-runtime';

/** The in-window components bundled into one function expression `function (config) {…}`, and the files it was made of. */
export function bundleEnhanceRuntime(esbuild: typeof import('esbuild')): Promise<{ source: string; inputs: string[] }>;

/** esbuild plugin that serves `virtual:zerog-enhance-runtime`. */
export function enhanceRuntimeAsSource(): Plugin;

export function serverBuildOptions(outfile: string): BuildOptions;
export function loaderBuildOptions(outfile: string): BuildOptions;
export function mcpAppLoaderBuildOptions(outfile: string): BuildOptions;
export function mcpDelegationLoaderBuildOptions(outfile: string): BuildOptions;
export function cliBuildOptions(outfile: string): BuildOptions;
export function mcpBuildOptions(outfile: string): BuildOptions;
export function mcpAppBuildOptions(outfile: string): BuildOptions;
export function mcpDelegationBuildOptions(outfile: string): BuildOptions;
export function installerBuildOptions(outfile: string): BuildOptions;

export const PLUGIN_DIR_NAME: string;
export const SIDECAR_ID: string;
export const PRODUCT: string;
