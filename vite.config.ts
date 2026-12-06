import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
/** Test builds of a "next" version set ZEROG_BUILD_VERSION (see scripts/lib.mjs). */
const version = process.env.ZEROG_BUILD_VERSION || pkg.version;

export default defineConfig({
  root: `${root}ui`,
  base: './',
  publicDir: `${root}ui/public`,
  plugins: [react()],
  define: { __ZEROG_VERSION__: JSON.stringify(version) },
  build: {
    // The UI belongs to this version's slot (scripts/build.mjs).
    outDir: `${root}dist/zerog/sidecars/hub/app/${version}/ui`,
    emptyOutDir: true,
    target: 'chrome120',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    assetsDir: 'assets',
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
