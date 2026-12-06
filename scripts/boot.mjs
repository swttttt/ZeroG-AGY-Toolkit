// Boots a built ZeroG sidecar folder the way Antigravity does (host-assigned
// port, UI token, its own data folders in the environment) with an empty
// Antigravity profile, so it runs without Antigravity and touches nothing of
// the user's. Pure Node: smoke.mjs, bench.mjs and the installer's post-install
// check all use it.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer()
      .once('error', reject)
      .listen(0, '127.0.0.1', () => {
        const { port } = s.address();
        s.close(() => resolve(port));
      });
  });

/**
 * Starts `<sidecarDir>/main.mjs` and waits until it answers. Returns the base
 * URL, the token, the throw-away folders and stop(); stop() also removes them.
 */
export async function bootSidecar(sidecarDir, { timeoutMs = 8000, entry = 'main.mjs', env: extraEnv = {} } = {}) {
  const main = join(sidecarDir, entry);
  if (!existsSync(main)) throw new Error(`no sidecar at ${main}`);
  const port = await freePort();
  const token = randomBytes(16).toString('hex');
  const appData = mkdtempSync(join(tmpdir(), 'zerog-boot-app-'));
  const dataDir = mkdtempSync(join(tmpdir(), 'zerog-boot-data-'));
  const sidecarJson = JSON.parse(readFileSync(join(sidecarDir, 'sidecar.json'), 'utf8'));
  const started = performance.now();
  const child = spawn(process.execPath, [main], {
    cwd: sidecarDir,
    // A version slot is started directly (installer check): its folder is the working directory.
    ...(entry !== 'main.mjs' ? { cwd: join(main, '..') } : {}),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      // install.sh may run on the Electron runtime inside Antigravity.app; without this the check would open a window.
      ...(process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: process.env.ELECTRON_RUN_AS_NODE } : {}),
      ...sidecarJson.env,
      ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
      ANTIGRAVITY_SIDECAR_UI_TOKEN: token,
      ANTIGRAVITY_SIDECAR_APP_DATA_DIR: appData,
      ANTIGRAVITY_EXECUTABLE_DATA_DIR: dataDir,
      HOME: appData,
      USERPROFILE: appData,
      APPDATA: join(appData, 'Roaming'),
      // A throw-away profile: no enhanced-mode shortcuts are set up from here.
      ORBITX_NATIVE_AUTO_SHORTCUTS: '0',
      ORBITX_NATIVE_STATE_DIR: join(appData, 'native'),
      ...extraEnv,
    },
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  let exited = null;
  child.once('exit', (code) => (exited = code ?? -1));

  const base = `http://127.0.0.1:${port}`;
  const stop = async () => {
    if (exited === null) {
      child.kill();
      await new Promise((r) => {
        child.once('exit', r);
        setTimeout(r, 2000).unref();
      });
    }
    for (const dir of [appData, dataDir]) {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        // Windows may still hold a file for a moment; the temp folder is cleaned up later anyway.
      }
    }
  };

  const until = Date.now() + timeoutMs;
  let up = false;
  while (!up && exited === null && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 50));
    up = await fetch(`${base}/`, { signal: AbortSignal.timeout(1000) }).then(
      () => true,
      () => false,
    );
  }
  const startupMs = Math.round(performance.now() - started);
  if (!up) {
    await stop();
    throw new Error(`the sidecar did not start${exited !== null ? ` (exit code ${exited})` : ''}: ${output.slice(-600)}`);
  }
  return { base, token, port, dataDir, appData, child, startupMs, output: () => output, stop };
}
