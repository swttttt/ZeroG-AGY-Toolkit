import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** @type {{ version: string, repository?: string | { url?: string }, engines?: { node?: string } }} */
export const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const override = process.env.ZEROG_BUILD_VERSION;
if (override && !SEMVER.test(override)) throw new Error(`ZEROG_BUILD_VERSION is not a semantic version: ${override}`);
/** The version being built: package.json, or ZEROG_BUILD_VERSION for test builds of a "next" version. */
export const version = override || pkg.version;

/**
 * The time a build records: "builtAt" in zerog-manifest.json and release.json, and every timestamp
 * in the release zip. Building the same commit again gives the same bytes, so anyone can rebuild a
 * release and compare. SOURCE_DATE_EPOCH (seconds, the reproducible-builds convention) when set,
 * else the time of the last commit, else now (a source tree without git history).
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string} [dir] the source tree
 * @returns {Date}
 */
export function buildTime(env = process.env, dir = root) {
  const epoch = env.SOURCE_DATE_EPOCH;
  if (epoch) {
    if (!/^\d+$/.test(epoch)) throw new Error(`SOURCE_DATE_EPOCH is not a number of seconds: ${epoch}`);
    return new Date(Number(epoch) * 1000);
  }
  if (existsSync(join(dir, '.git'))) {
    try {
      const committed = execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (/^\d+$/.test(committed)) return new Date(Number(committed) * 1000);
    } catch {
      // No git program, or no commit yet: now.
    }
  }
  return new Date();
}

/**
 * owner/name of the official GitHub repository, read from package.json "repository".
 * @param {{ repository?: string | { url?: string } }} [p]
 */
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

/** Folder next to server.mjs with one JSON file per language table (see nativeTablesAsFiles). */
export const NATIVE_TABLES_DIR = 'native-i18n';
const tablesSrc = join(root, 'src', 'native', 'i18n', 'tables');

/**
 * The Antigravity translation tables besides Chinese (src/native/i18n/tables/<lang>.ts) are
 * most of the server's code, yet a user needs one language at most. In the server build they
 * become `native-i18n/<lang>.json` next to server.mjs, and tables/index.ts becomes a module
 * that reads a language's file the first time it is used. Source runs (tests, i18n:native,
 * compat:scan) keep importing the TypeScript tables.
 */
export function nativeTablesAsFiles() {
  /** Tables evaluated from source, keyed by a signature of the table files. */
  let cached = null;
  const signature = () =>
    readdirSync(tablesSrc)
      .sort()
      .map((f) => {
        const s = statSync(join(tablesSrc, f));
        return `${f}:${s.size}:${s.mtimeMs}`;
      })
      .join('|');
  const evaluate = async (esbuild) => {
    const sig = signature();
    if (cached?.sig === sig) return cached;
    const built = await esbuild.build({ entryPoints: [join(tablesSrc, 'index.ts')], bundle: true, write: false, format: 'esm', platform: 'neutral', logLevel: 'silent' });
    const mod = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
    const tables = Object.fromEntries(Object.entries(mod.NATIVE_TABLES).map(([lang, make]) => [lang, make()]));
    cached = { sig, tables, written: new Set() };
    return cached;
  };
  return {
    name: 'zerog:native-tables-as-files',
    setup(build) {
      const watchFiles = () => readdirSync(tablesSrc).map((f) => join(tablesSrc, f));
      build.onLoad({ filter: /[\\/]src[\\/]native[\\/]i18n[\\/]tables[\\/]index\.ts$/ }, async () => {
        const { tables } = await evaluate(build.esbuild);
        const langs = Object.keys(tables);
        const contents = [
          "import { readFileSync } from 'node:fs';",
          'const failed = new Set();',
          'const read = (lang) => () => {',
          '  if (failed.has(lang)) return undefined;',
          '  try {',
          `    return JSON.parse(readFileSync(new URL(\`./${NATIVE_TABLES_DIR}/\${lang}.json\`, import.meta.url), 'utf8'));`,
          '  } catch (error) {',
          '    failed.add(lang);',
          '    console.error(`[zerog] the Antigravity translation table ${lang} could not be read: ${error.message}`);',
          '    return undefined;',
          '  }',
          '};',
          `export const NATIVE_TABLES = { ${langs.map((l) => `${JSON.stringify(l)}: read(${JSON.stringify(l)})`).join(', ')} };`,
        ].join('\n');
        return { contents, loader: 'js', watchFiles: watchFiles() };
      });
      build.onEnd(async (result) => {
        if (result.errors.length || build.initialOptions.write === false) return;
        const state = await evaluate(build.esbuild);
        const dir = join(dirname(build.initialOptions.outfile), NATIVE_TABLES_DIR);
        if (state.written.has(dir) && existsSync(dir)) return;
        rmSync(dir, { recursive: true, force: true });
        mkdirSync(dir, { recursive: true });
        for (const [lang, table] of Object.entries(state.tables)) writeFileSync(join(dir, `${lang}.json`), JSON.stringify(table));
        state.written.add(dir);
      });
    },
  };
}

/** Import id under which the server (and the tests) get the in-window components as source. */
export const ENHANCE_RUNTIME_ID = 'virtual:zerog-enhance-runtime';

/**
 * The in-window components, src/native/enhance-runtime.ts with everything it imports and the
 * comet engine, bundled into one function expression `function (config) {…}`. The bridge sends
 * `(<source>)(<config>)` to Antigravity's window, where nothing else of ZeroG exists, so the
 * components can be split into modules like any other code. `inputs`: the files it was made of.
 */
export async function bundleEnhanceRuntime(esbuild) {
  const result = await esbuild.build({
    stdin: {
      contents: "export { nativeEnhance } from './enhance-runtime.ts';\nexport { createCometEngine } from '../shared/comet.ts';\n",
      resolveDir: join(root, 'src', 'native'),
      sourcefile: 'enhance-entry.ts',
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: '__zgEnhance',
    // Antigravity's window: Chromium, and no Node.js (a node: import fails the build).
    platform: 'browser',
    target: 'chrome120',
    minifySyntax: true,
    legalComments: 'none',
    metafile: true,
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text.trim();
  return {
    source: `function (config) {\n${code}\nreturn __zgEnhance.nativeEnhance(config, __zgEnhance.createCometEngine);\n}`,
    // The entry above is not a file of its own.
    inputs: Object.keys(result.metafile.inputs)
      .map((f) => join(root, f))
      .filter((f) => existsSync(f)),
  };
}

/** esbuild plugin: `import source from 'virtual:zerog-enhance-runtime'` (see bundleEnhanceRuntime). */
export function enhanceRuntimeAsSource() {
  return {
    name: 'zerog:enhance-runtime',
    setup(build) {
      build.onResolve({ filter: /^virtual:zerog-enhance-runtime$/ }, (args) => ({ path: args.path, namespace: 'zerog-enhance-runtime' }));
      build.onLoad({ filter: /.*/, namespace: 'zerog-enhance-runtime' }, async () => {
        const { source, inputs } = await bundleEnhanceRuntime(build.esbuild);
        return { contents: `export default ${JSON.stringify(source)};`, loader: 'js', watchFiles: inputs };
      });
    },
  };
}

/** esbuild options for the sidecar server: one ESM file, plus the translation tables as files. */
export function serverBuildOptions(outfile) {
  return { ...node('src/server/main.ts', outfile), sourcemap: 'linked', plugins: [nativeTablesAsFiles(), enhanceRuntimeAsSource()] };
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
