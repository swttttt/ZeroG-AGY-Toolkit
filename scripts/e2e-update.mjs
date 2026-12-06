// End-to-end test of the in-app updater with real builds and real processes.
//
// Nothing of the user's is touched: a throw-away home folder holds the
// Antigravity profile, ZeroG's data, backups and downloads. GitHub Releases is
// stood in for by a loopback server (the updater accepts a loopback feed only
// through ZEROG_UPDATE_TEST_FEED, which an installed ZeroG never sets), and
// Antigravity by a small host that starts the sidecar like Antigravity does,
// restarts it when it exits (restart_policy "always") and answers the
// ManageSidecar RESTART call of its language server.
//
// Scenarios, in order, on one installation:
//   1. update to the next version: check → download → verify → back up → install → restart → confirmed
//   2. ZeroG's settings and Antigravity's own files survive the update
//   3. manual rollback to the previous version
//   4. a package whose SHA-256 does not match is refused and deleted
//   5. a new version that cannot even be loaded is undone by the boot loader at once
//   6. a new version that keeps crashing after start is undone after its probation starts
//   7. a version that had to be rolled back is never offered for automatic installation again
//   8. no downgrade: an older release is never offered
//
//   pnpm e2e              builds the current and the next version first
//   pnpm e2e --keep       keep the temporary folder for inspection
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { freePort } from './boot.mjs';
import { PRODUCT, root, version as current } from './lib.mjs';

const keep = process.argv.includes('--keep');
const t0 = Date.now();
const say = (msg) => console.log(`[e2e ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s] ${msg}`);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

const [maj, min, pat] = current.split(/[.-]/).map(Number);
const next = `${maj}.${min}.${pat + 1}`;
const broken = `${maj}.${min}.${pat + 2}`; // cannot be loaded at all
const crashing = `${maj}.${min}.${pat + 3}`; // loads, then exits: never becomes healthy
const older = `${maj}.${min}.${Math.max(0, pat - 1)}-old`;

const work = mkdtempSync(join(tmpdir(), 'zerog-e2e-'));
const feedDir = join(work, 'feed');
mkdirSync(feedDir, { recursive: true });

// ── tools: the updater's own zip code, compiled from source ─────────────────
const toolsDir = join(work, 'tools');
await esbuild.build({
  stdin: { contents: "export { writeZip, readZip } from './src/update/zip.ts';", resolveDir: root, loader: 'ts' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: join(toolsDir, 'tools.mjs'),
  logLevel: 'warning',
});
const { writeZip, readZip } = await import(pathToFileURL(join(toolsDir, 'tools.mjs')).href);

const run = (cmd, args, env = {}) => execFileSync(cmd, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } }).toString();

// ── 1. builds: the next version as a release, then the current one ─────────
say(`building ${next} (the update) and packaging it as a release`);
run(process.execPath, ['scripts/build.mjs'], { ZEROG_BUILD_VERSION: next });
run(process.execPath, ['scripts/release.mjs'], { ZEROG_BUILD_VERSION: next });
const nextZipName = `${PRODUCT}-v${next}-universal.zip`;
const nextZip = readFileSync(join(root, 'release', nextZipName));
// The test release is not a real one: it does not stay in release/.
for (const name of [nextZipName, 'SHA256SUMS.txt', 'SHA256SUMS.txt.sig', 'release.json']) rmSync(join(root, 'release', name), { force: true });

/** A copy of the next release relabelled as another version, with its server replaced. */
function variant(ver, serverSource) {
  const out = [];
  const oldTop = `${PRODUCT}-v${next}/`;
  const newTop = `${PRODUCT}-v${ver}/`;
  const pluginPrefix = `${newTop}dist/orbitx/`;
  let manifest = null;
  for (const e of readZip(nextZip)) {
    if (e.dir) continue;
    let name = e.name.replace(oldTop, newTop).replace(`/app/${next}/`, `/app/${ver}/`);
    let data = e.read();
    if (name === `${pluginPrefix}orbitx-manifest.json`) {
      manifest = JSON.parse(data.toString());
      continue;
    }
    if (name === `${pluginPrefix}plugin.json`) data = Buffer.from(data.toString().replace(`"version": "${next}"`, `"version": "${ver}"`).replace(`"version":"${next}"`, `"version":"${ver}"`));
    if (name === `${pluginPrefix}sidecars/hub/app/${ver}/server.mjs`) data = Buffer.from(serverSource);
    out.push({ path: name, data, exec: name.endsWith('.sh') });
  }
  const files = {};
  for (const f of out) if (f.path.startsWith(pluginPrefix)) files[f.path.slice(pluginPrefix.length)] = sha(f.data);
  out.push({ path: `${pluginPrefix}orbitx-manifest.json`, data: Buffer.from(JSON.stringify({ ...manifest, version: ver, files }, null, 2)) });
  return writeZip(out);
}

const brokenZip = variant(broken, "throw new Error('e2e: this build cannot be loaded');\n");
const crashingZip = variant(crashing, "console.error('e2e: starting and crashing');\nsetTimeout(() => process.exit(1), 300);\n");

say(`building ${current} (installed first)`);
run(process.execPath, ['scripts/build.mjs']);

// ── 2. the release feed (GitHub stand-in) ───────────────────────────────────
const feedPort = await freePort();
const feedBase = `http://127.0.0.1:${feedPort}`;
const REPO = 'zerog-e2e/ZeroG-AGY-Toolkit';
const published = new Map(); // version → { zip, sums, prerelease }
let etag = 1;
const hits = [];
function publish(ver, zip, { checksum, prerelease = false } = {}) {
  const name = `${PRODUCT}-v${ver}-universal.zip`;
  published.set(ver, { zip, name, sums: Buffer.from(`${checksum ?? sha(zip)}  ${name}\n`), prerelease });
  etag++;
}
function unpublish(ver) {
  published.delete(ver);
  etag++;
}
const feed = createServer((req, res) => {
  hits.push(req.url);
  if (req.url === `/repos/${REPO}/releases?per_page=30`) {
    if (req.headers['if-none-match'] === `"${etag}"`) {
      res.writeHead(304);
      return res.end();
    }
    const list = [...published].map(([ver, p]) => ({
      tag_name: `v${ver}`,
      name: `${PRODUCT} v${ver}`,
      body: `## v${ver}\n\n- end-to-end test release\n`,
      draft: false,
      prerelease: p.prerelease,
      published_at: new Date().toISOString(),
      html_url: `https://github.com/${REPO}/releases/tag/v${ver}`,
      assets: [
        { name: p.name, size: p.zip.length, browser_download_url: `${feedBase}/dl/v${ver}/${p.name}`, state: 'uploaded' },
        { name: 'SHA256SUMS.txt', size: p.sums.length, browser_download_url: `${feedBase}/dl/v${ver}/SHA256SUMS.txt`, state: 'uploaded' },
      ],
    }));
    res.writeHead(200, { 'content-type': 'application/json', etag: `"${etag}"` });
    return res.end(JSON.stringify(list));
  }
  const m = /^\/dl\/v([^/]+)\/(.+)$/.exec(req.url ?? '');
  const p = m && published.get(m[1]);
  if (p) {
    const body = m[2] === 'SHA256SUMS.txt' ? p.sums : m[2] === p.name ? p.zip : null;
    if (body) {
      res.writeHead(200, { 'content-length': body.length, 'content-type': 'application/octet-stream' });
      return res.end(body);
    }
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => feed.listen(feedPort, '127.0.0.1', r));

// ── 3. a throw-away profile, and ZeroG installed into it ────────────────────
const home = join(work, 'home');
const gemini = join(home, '.gemini');
const pluginsDir = join(gemini, 'config', 'plugins');
const plugin = join(pluginsDir, 'orbitx');
const hub = join(plugin, 'sidecars', 'hub');
const appData = join(gemini, 'antigravity');
const dataDir = join(appData, 'sidecar_data', 'orbitx', 'hub', 'data');
mkdirSync(join(pluginsDir, 'someone-else'), { recursive: true });
writeFileSync(join(pluginsDir, 'someone-else', 'plugin.json'), '{"name":"someone-else"}');
writeFileSync(join(gemini, 'config', 'config.json'), '{"plugins":{"orbitx":{"enabled":true}}}');
mkdirSync(join(appData, 'conversations'), { recursive: true });
writeFileSync(join(appData, 'conversations', 'chat.pb'), 'a conversation');
const untouchable = () => [join(pluginsDir, 'someone-else', 'plugin.json'), join(gemini, 'config', 'config.json'), join(appData, 'conversations', 'chat.pb')].map((f) => sha(readFileSync(f))).join();
const before = untouchable();
const homeEnv = { HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') };

say(`installing ${current} with the installer`);
const installOut = run(process.execPath, [join(root, 'dist', 'installer', 'zerog-install.mjs'), 'install'], homeEnv);
assert(/installed/.test(installOut), `installer output: ${installOut}`);

// ── 4. the host: starts the sidecar like Antigravity, restarts it like Antigravity ──
const port = await freePort();
const lsPort = await freePort();
const uiToken = randomBytes(16).toString('hex');
const csrf = randomBytes(16).toString('hex');
const sidecarEnv = JSON.parse(readFileSync(join(hub, 'sidecar.json'), 'utf8')).env ?? {};
let child = null;
let stopping = false;
let starts = 0;
let output = '';
function startSidecar() {
  starts++;
  child = spawn(process.execPath, [join(hub, 'main.mjs')], {
    cwd: hub,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      ...sidecarEnv,
      ...homeEnv,
      ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
      ANTIGRAVITY_SIDECAR_UI_TOKEN: uiToken,
      ANTIGRAVITY_SIDECAR_APP_DATA_DIR: appData,
      ANTIGRAVITY_EXECUTABLE_DATA_DIR: dataDir,
      ANTIGRAVITY_LS_ADDRESS: `127.0.0.1:${lsPort}`,
      ANTIGRAVITY_CSRF_TOKEN: csrf,
      ORBITX_NATIVE_AUTO_SHORTCUTS: '0',
      ORBITX_NATIVE_STATE_DIR: join(home, '.orbitx', 'native'),
      ZEROG_UPDATE_TEST_FEED: feedBase,
      ZEROG_UPDATE_TEST_REPO: REPO,
    },
  });
  const me = child;
  me.stdout.on('data', (d) => (output += d));
  me.stderr.on('data', (d) => (output += d));
  me.once('exit', () => {
    // restart_policy "always"; Antigravity waits a moment between attempts.
    if (!stopping && child === me) setTimeout(startSidecar, 400);
  });
}
const ls = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    if (req.url !== '/exa.language_server_pb.LanguageServerService/ManageSidecar' || req.headers['x-codeium-csrf-token'] !== csrf) {
      res.writeHead(404);
      return res.end();
    }
    const call = JSON.parse(body || '{}');
    if (call.sidecarId !== 'orbitx/hub' || call.action !== 'SIDECAR_ACTION_RESTART') {
      res.writeHead(400);
      return res.end('{}');
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
    // Like the language server: stop the sidecar, start it again.
    setTimeout(() => {
      const old = child;
      child = null;
      old?.once('exit', () => setTimeout(startSidecar, 200));
      old?.kill();
    }, 100);
  });
});
await new Promise((r) => ls.listen(lsPort, '127.0.0.1', r));

const base = `http://127.0.0.1:${port}`;
async function api(method, path, body) {
  // The API takes JSON bodies only, also for calls without parameters.
  if (method === 'POST' && body === undefined) body = {};
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'X-Sidecar-Token': uiToken, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`${method} ${path} → HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
async function until(what, fn, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (error) {
      last = error.message;
    }
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${what} (last: ${typeof last === 'string' ? last : JSON.stringify(last)?.slice(0, 300)})`);
}
const runningVersion = () => api('GET', '/api/meta').then((m) => m.version);
const waitForVersion = (v) => until(`ZeroG ${v} to answer`, async () => (await runningVersion()) === v);
const pointer = () => JSON.parse(readFileSync(join(hub, 'active.json'), 'utf8'));
const settledStatus = () => until('the update to finish', async () => {
  const s = await api('GET', '/api/update');
  return ['ready', 'failed', 'available', 'up-to-date', 'downloaded', 'idle'].includes(s.phase) ? s : null;
});

let failed = null;
try {
  startSidecar();
  await waitForVersion(current);
  say(`${current} is running (start ${starts})`);

  // ZeroG's own settings: changed now, must survive every switch below.
  const settings = await api('GET', '/api/settings');
  const marker = settings.updates.intervalHours === 12 ? 24 : 12;
  await api('POST', '/api/settings', { updates: { ...settings.updates, intervalHours: marker } });

  // ── scenario 8 first: nothing newer → up to date; an older release is never offered
  publish(older, nextZip);
  let st = await api('POST', '/api/update/check');
  assert(st.phase === 'up-to-date' && st.available === null, `older release offered: ${JSON.stringify(st.available)}`);
  unpublish(older);
  say(`no downgrade: ${older} is not offered`);

  // ── scenario 1: a real update
  publish(next, nextZip);
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === next && st.available.installable, `update not found: ${JSON.stringify(st.available)}`);
  say(`found ${next} (${st.available.size} bytes, checksum published: ${st.available.checksum})`);
  await api('POST', '/api/update/start');
  st = await settledStatus();
  assert(st.phase === 'ready', `update did not get ready: ${JSON.stringify(st.error)}`);
  assert(st.steps.every((s) => s.state === 'done'), `steps: ${JSON.stringify(st.steps)}`);
  assert(pointer().version === next && pointer().state === 'pending', `pointer: ${JSON.stringify(pointer())}`);
  assert(existsSync(join(hub, 'app', current, 'server.mjs')), 'the running version was removed');
  assert(readdirSync(join(home, '.orbitx', 'backups')).some((n) => n.startsWith('orbitx-')), 'no plugin backup');
  say(`${next} installed next to ${current}; restarting the ZeroG service through the host`);
  const reload = await api('POST', '/api/update/reload');
  assert(reload.restart.via === 'host' && reload.restart.ok, `restart: ${JSON.stringify(reload.restart)}`);
  await waitForVersion(next);
  st = await until('the new version to confirm itself', async () => {
    const s = await api('GET', '/api/update');
    return s.notice?.kind === 'updated' ? s : null;
  });
  assert(pointer().state === 'ok', 'pointer not confirmed');
  let history = (await api('GET', '/api/update/history')).entries;
  assert(history[0].to === next && history[0].result === 'success' && history[0].checksum === 'ok', `history: ${JSON.stringify(history[0])}`);
  assert(st.rollbackTo === current, `rollbackTo: ${st.rollbackTo}`);
  await api('POST', '/api/update/ack', { id: st.notice.id });
  say(`${next} runs and confirmed itself; history: ${history[0].result}`);

  // ── scenario 2: data survived
  assert((await api('GET', '/api/settings')).updates.intervalHours === marker, 'ZeroG settings were lost');
  assert(untouchable() === before, "Antigravity's files or another plugin were changed");
  say('ZeroG settings, conversations, config.json and other plugins unchanged');

  // ── scenario 3: manual rollback
  await api('POST', '/api/update/rollback');
  await waitForVersion(current);
  await until('the rollback to be recorded', async () => (await api('GET', '/api/update/history')).entries[0]?.result === 'success');
  history = (await api('GET', '/api/update/history')).entries;
  assert(history[0].source === 'rollback' && history[0].to === current, `history: ${JSON.stringify(history[0])}`);
  assert((await api('GET', '/api/settings')).updates.intervalHours === marker, 'settings lost on rollback');
  say(`rolled back to ${current} on request`);

  // ── scenario 4: damaged download
  publish(next, nextZip, { checksum: 'f'.repeat(64) });
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === next, 'update not offered again');
  await api('POST', '/api/update/start');
  st = await settledStatus();
  assert(st.phase === 'failed' && st.error?.code === 'checksum', `expected a checksum failure: ${JSON.stringify(st.error)}`);
  assert(!existsSync(join(home, '.orbitx', 'updates', next, `${PRODUCT}-v${next}-universal.zip`)), 'the damaged download was kept');
  assert(pointer().version === current, 'switched despite a bad checksum');
  await api('POST', '/api/update/ack', { id: 'none' });
  unpublish(next);
  say('a package with the wrong SHA-256 was refused and deleted');

  // ── scenario 5: a version that cannot be loaded
  publish(broken, brokenZip);
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === broken, `expected ${broken}: ${JSON.stringify(st.available)}`);
  await api('POST', '/api/update/start');
  st = await settledStatus();
  assert(st.phase === 'ready', `broken build did not install: ${JSON.stringify(st.error)}`);
  const startsBefore = starts;
  await api('POST', '/api/update/reload');
  await until('a restart', async () => starts > startsBefore);
  await waitForVersion(current);
  st = await until('the rollback notice', async () => {
    const s = await api('GET', '/api/update');
    return s.notice?.kind === 'rolled-back' ? s : null;
  });
  assert(st.notice.from === broken && st.notice.reason === 'load_failed', `notice: ${JSON.stringify(st.notice)}`);
  history = (await api('GET', '/api/update/history')).entries;
  assert(history[0].to === broken && history[0].result === 'rolled-back', `history: ${JSON.stringify(history[0])}`);
  await api('POST', '/api/update/ack', { id: st.notice.id });
  say(`${broken} could not be loaded; the boot loader went back to ${current} in the same start`);

  // ── scenario 7: never automatically again
  await api('POST', '/api/settings', { updates: { ...(await api('GET', '/api/settings')).updates, notifyBeforeDownload: false, autoApply: true } });
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === broken && st.available.failedBefore === true, `failedBefore: ${JSON.stringify(st.available)}`);
  await sleep(1500);
  st = await api('GET', '/api/update');
  assert(!['downloading', 'verifying', 'ready', 'downloaded'].includes(st.phase), `a failed version was installed automatically: ${st.phase}`);
  await api('POST', '/api/settings', { updates: { ...(await api('GET', '/api/settings')).updates, notifyBeforeDownload: true, autoApply: false } });
  unpublish(broken);
  say(`${broken} is offered, but no longer installed automatically`);

  // ── scenario 6: a version that crashes after starting
  publish(crashing, crashingZip);
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === crashing, `expected ${crashing}`);
  await api('POST', '/api/update/start');
  st = await settledStatus();
  assert(st.phase === 'ready', `crashing build did not install: ${JSON.stringify(st.error)}`);
  const startsBefore2 = starts;
  await api('POST', '/api/update/reload');
  await until('the probation starts', async () => starts >= startsBefore2 + 3, 90_000);
  await waitForVersion(current);
  st = await until('the rollback notice', async () => {
    const s = await api('GET', '/api/update');
    return s.notice?.kind === 'rolled-back' ? s : null;
  });
  assert(st.notice.from === crashing && st.notice.reason === 'start_failed', `notice: ${JSON.stringify(st.notice)}`);
  say(`${crashing} kept crashing; after ${starts - startsBefore2} starts the boot loader went back to ${current}`);

  assert((await api('GET', '/api/settings')).updates.intervalHours === marker, 'settings lost');
  assert(untouchable() === before, "Antigravity's files or another plugin were changed");
  say(`all scenarios passed (${starts} sidecar starts, ${hits.length} feed requests)`);
} catch (error) {
  failed = error;
} finally {
  stopping = true;
  const last = child;
  child = null;
  if (last) {
    last.kill();
    await new Promise((r) => {
      last.once('exit', r);
      setTimeout(r, 3000).unref();
    });
  }
  await new Promise((r) => feed.close(() => r()));
  await new Promise((r) => ls.close(() => r()));
  if (failed || keep) console.log(`[e2e] files kept in ${work}`);
  else rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
if (failed) {
  console.error(`\n[e2e] FAILED: ${failed.message}\n--- sidecar output (last 3000 chars) ---\n${output.slice(-3000)}`);
  process.exit(1);
}
