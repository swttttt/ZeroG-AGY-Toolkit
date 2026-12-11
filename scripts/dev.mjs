// Development: sidecar server (esbuild watch, auto-restart) + Vite UI with HMR.
// Runs standalone against the local Antigravity language server, read-only.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import * as esbuild from 'esbuild';
import { createServer } from 'vite';
import { root, serverBuildOptions } from './lib.mjs';

const API_PORT = Number(process.env.ZEROG_PORT || 47810);
const UI_PORT = Number(process.env.ZEROG_UI_PORT || 47811);
const outfile = join(root, '.dev', 'server.mjs');

/** @type {import('node:child_process').ChildProcess | undefined} */
let child;
const restart = () => {
  child?.kill();
  child = spawn(process.execPath, [outfile], {
    stdio: ['ignore', 'inherit', 'inherit'],
    // ZEROG_UI_PORT: the API takes requests from the Vite page's origin besides its own.
    env: { ...process.env, ZEROG_PORT: String(API_PORT), ZEROG_UI_PORT: String(UI_PORT), ZEROG_DATA_DIR: join(root, '.dev', 'data'), ZEROG_UI_DIR: join(root, '.dev', 'no-ui') },
  });
};

const serverOptions = serverBuildOptions(outfile);
const ctx = await esbuild.context({
  ...serverOptions,
  // After the build's own plugins, so the translation tables are written before the restart.
  plugins: [...(serverOptions.plugins ?? []), { name: 'restart', setup: (b) => b.onEnd((r) => { if (!r.errors.length) restart(); }) }],
});
await ctx.watch();

const vite = await createServer({
  configFile: join(root, 'vite.config.ts'),
  server: { port: UI_PORT, strictPort: true, host: '127.0.0.1', proxy: { '/api': `http://127.0.0.1:${API_PORT}`, '/preload.js': `http://127.0.0.1:${API_PORT}` } },
});
await vite.listen();
console.log(`[zerog] UI  http://127.0.0.1:${UI_PORT}/   API http://127.0.0.1:${API_PORT}/api/meta`);

const stop = async () => {
  child?.kill();
  await ctx.dispose();
  await vite.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
