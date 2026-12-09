// Types for the parts of scripts/lib.mjs that tests use.
import type { BuildOptions, Plugin } from 'esbuild';

export const root: string;
export const version: string;

/** Folder next to server.mjs with one JSON file per Antigravity translation table. */
export const NATIVE_TABLES_DIR: string;

/** esbuild plugin: the translation tables as files next to the output, read when first used. */
export function nativeTablesAsFiles(): Plugin;

export function serverBuildOptions(outfile: string): BuildOptions;

/** Import id of the in-window components as source. */
export const ENHANCE_RUNTIME_ID: 'virtual:zerog-enhance-runtime';

/** The in-window components bundled into one function expression `function (config) {…}`, and the files it was made of. */
export function bundleEnhanceRuntime(esbuild: typeof import('esbuild')): Promise<{ source: string; inputs: string[] }>;

/** esbuild plugin that serves `virtual:zerog-enhance-runtime`. */
export function enhanceRuntimeAsSource(): Plugin;
