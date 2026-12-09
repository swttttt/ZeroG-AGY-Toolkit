import react from '@vitejs/plugin-react';
import * as esbuildApi from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { bundleEnhanceRuntime, ENHANCE_RUNTIME_ID } from './scripts/lib.mjs';

const esbuild = esbuildApi.build;

const root = fileURLToPath(new URL('.', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
/** Test builds of a "next" version set ZEROG_BUILD_VERSION (see scripts/lib.mjs). */
const version = process.env.ZEROG_BUILD_VERSION || pkg.version;

/*
 * Inside Antigravity the panel is served through a gateway in front of the
 * sidecar (plugin://zerog--hub-<port> → 127.0.0.1:<gateway> → the sidecar).
 * The gateway lets a request through with the frame's token: the page's own
 * request carries it in the URL and gets a cookie back, and the rest of the
 * page's requests carry that cookie. But Antigravity's plugin:// handler sends
 * the cookie only with requests that have no Origin header, and module
 * scripts, `crossorigin` stylesheets and import() always have one: they were
 * all turned away (401) and the panel stayed black. So the panel is one
 * classic deferred script and a plain stylesheet, and the other languages
 * are JSON files the page fetches (fetch() of its own origin sends no Origin
 * on a GET, and adds the token besides: ui/src/lib/api.ts).
 */
const localesDir = `${root}ui/src/i18n/locales`;
/** Every language but the base one, which is part of the script (ui/src/i18n). */
const fetchedLocales = readdirSync(localesDir)
  .filter((f) => f.endsWith('.ts') && f !== 'zh-CN.ts')
  .map((f) => f.slice(0, -'.ts'.length));
const localeFile = /^\/locales\/([\w-]+)\.json$/;

/** index.html loads the script and the stylesheet without CORS, and fails the build if anything else would. */
function classicPanel(): Plugin {
  return {
    name: 'zerog:classic-panel',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const out = html.replace(/<script type="module" crossorigin src=/g, '<script defer src=').replace(/ crossorigin(?=[\s>])/g, '');
        if (/type="module"|crossorigin|modulepreload/.test(out)) {
          throw new Error(`index.html would load part of the panel with CORS, which Antigravity's gateway turns away:\n${out}`);
        }
        return out;
      },
    },
  };
}

/** Each language but the base one as locales/<locale>.json: written by the build, served by the dev server. */
function localeFiles(): Plugin {
  const messagesOf = async (locale: string): Promise<unknown> => {
    const built = await esbuild({ entryPoints: [`${localesDir}/${locale}.ts`], bundle: true, write: false, format: 'esm', platform: 'neutral', logLevel: 'silent' });
    const mod = (await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0]!.text).toString('base64')}`)) as { messages?: unknown };
    if (!mod.messages || typeof mod.messages !== 'object') throw new Error(`${locale}.ts exports no messages`);
    return mod.messages;
  };
  return {
    name: 'zerog:locale-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const locale = localeFile.exec((req.url ?? '').split('?')[0]!)?.[1];
        if (!locale || !fetchedLocales.includes(locale)) return next();
        server
          .ssrLoadModule(`${localesDir}/${locale}.ts`)
          .then((mod) => {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(mod.messages));
          })
          .catch(next);
      });
    },
    async generateBundle() {
      for (const locale of fetchedLocales) {
        this.emitFile({ type: 'asset', fileName: `locales/${locale}.json`, source: JSON.stringify(await messagesOf(locale)) });
      }
    },
  };
}

/**
 * `virtual:zerog-enhance-runtime` for the tests: the in-window components bundled the same way
 * the server build bundles them, so the tests that evaluate enhanceSource() run what ships.
 */
function enhanceRuntimeSource(): Plugin {
  const resolved = `\0${ENHANCE_RUNTIME_ID}`;
  return {
    name: 'zerog:enhance-runtime',
    resolveId: (id) => (id === ENHANCE_RUNTIME_ID ? resolved : null),
    async load(id) {
      if (id !== resolved) return null;
      const { source, inputs } = await bundleEnhanceRuntime(esbuildApi);
      for (const file of inputs) this.addWatchFile(file);
      return `export default ${JSON.stringify(source)};`;
    },
  };
}

export default defineConfig({
  root: `${root}ui`,
  base: './',
  publicDir: `${root}ui/public`,
  plugins: [react(), classicPanel(), localeFiles(), enhanceRuntimeSource()],
  define: { __ZEROG_VERSION__: JSON.stringify(version) },
  build: {
    // The UI belongs to this version's slot (scripts/build.mjs).
    outDir: `${root}dist/zerog/sidecars/hub/app/${version}/ui`,
    emptyOutDir: true,
    target: 'chrome120',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    assetsDir: 'assets',
    // One classic script (see above): no module preloads, and an IIFE has no chunks, so an import() is folded into the script.
    modulePreload: false,
    // Its stylesheet stays a file of its own, linked from index.html (an IIFE build would otherwise put it in the script).
    cssCodeSplit: false,
    rolldownOptions: { output: { format: 'iife' } },
  },
  server: { strictPort: true },
  test: {
    root,
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Hosted CI runners (windows-2022 especially) are several times slower than a desktop; PowerShell alone can take seconds to start.
    testTimeout: 30_000,
  },
});
