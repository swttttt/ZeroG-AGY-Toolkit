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
// Signatures are checked for real: every build here carries the public half of a throw-away
// Ed25519 key pair made for this run (ZEROG_UPDATE_PUBKEY), and scripts/release.mjs signs the
// release with its private half (ZEROG_SIGNING_KEY), so no secret is needed. dist/ is put back
// as it was afterwards: the test builds in it carry the throw-away key.
//
// Scenarios, in order, on one installation:
//   1. "update now": check → download → verify → back up → install → restarts by itself → confirmed
//   2. ZeroG's settings and Antigravity's own files survive the update
//   3. once confirmed, the old version stays as the only way back (and one full backup)
//   4. a package whose SHA-256 does not match is refused and deleted
//   9. a release without a signature is listed, but cannot be installed
//  10. a release signed with another key is refused
//   5. a new version that cannot even be loaded is undone by the boot loader at once
//   6. a new version that keeps crashing after start is undone after its probation starts
//   7. a version that had to be rolled back is never offered for automatic installation again
//  11. after the failed updates the way back is still there: back by hand, and the newer slot goes
//   8. no downgrade: an older release is never offered
//
//   pnpm e2e              builds the current and the next version first
//   pnpm e2e --keep       keep the temporary folder for inspection
import { execFileSync, spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';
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
// Published only to be refused before it is installed (after scenario 1 the next version is the
// one running, so it is no longer an update).
const refused = `${maj}.${min}.${pat + 4}`;
const older = `${maj}.${min}.${Math.max(0, pat - 1)}-old`;

const work = mkdtempSync(join(tmpdir(), 'zerog-e2e-'));
const feedDir = join(work, 'feed');
mkdirSync(feedDir, { recursive: true });

// ── signing: a throw-away Ed25519 key pair for this run, and somebody else's ──
const pem = (key, type) => key.export({ type, format: 'pem' }).toString();
const releaseKeys = generateKeyPairSync('ed25519');
const otherKeys = generateKeyPairSync('ed25519');
const keyEnv = { ZEROG_UPDATE_PUBKEY: pem(releaseKeys.publicKey, 'spki') };
const signSums = (sums, key) => Buffer.from(`${sign(null, sums, key).toString('base64')}\n`);

// The builds below replace dist/; what was there comes back when this script ends.
const distDir = join(root, 'dist');
const distBefore = existsSync(distDir) ? mkdtempSync(join(tmpdir(), 'zerog-e2e-dist-')) : null;
if (distBefore) cpSync(distDir, distBefore, { recursive: true });
process.once('exit', () => {
  rmSync(distDir, { recursive: true, force: true, maxRetries: 3 });
  if (!distBefore) return;
  cpSync(distBefore, distDir, { recursive: true });
  rmSync(distBefore, { recursive: true, force: true, maxRetries: 3 });
});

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
say(`building ${next} (the update) and packaging it as a signed release`);
run(process.execPath, ['scripts/build.mjs'], { ZEROG_BUILD_VERSION: next, ...keyEnv });
run(process.execPath, ['scripts/release.mjs'], { ZEROG_BUILD_VERSION: next, ...keyEnv, ZEROG_SIGNING_KEY: pem(releaseKeys.privateKey, 'pkcs8'), ZEROG_ALLOW_UNSIGNED: '0' });
const nextZipName = `${PRODUCT}-v${next}-universal.zip`;
const nextZip = readFileSync(join(root, 'release', nextZipName));
// The checksum list and signature exactly as scripts/release.mjs wrote them: the updater checks those.
const nextSums = readFileSync(join(root, 'release', 'SHA256SUMS.txt'));
const nextSig = readFileSync(join(root, 'release', 'SHA256SUMS.txt.sig'));
assert(verify(null, nextSums, releaseKeys.publicKey, Buffer.from(nextSig.toString().trim(), 'base64')), 'release.mjs did not sign with ZEROG_SIGNING_KEY');
assert(JSON.parse(readFileSync(join(root, 'release', 'release.json'), 'utf8')).signed === true, 'release.json does not say "signed": true');
// The test release is not a real one: it does not stay in release/.
for (const name of [nextZipName, `${PRODUCT}-universal.zip`, 'SHA256SUMS.txt', 'SHA256SUMS.txt.sig', 'release.json']) rmSync(join(root, 'release', name), { force: true });

/** A copy of the next release relabelled as another version, with its server replaced. */
function variant(ver, serverSource) {
  const out = [];
  const oldTop = `${PRODUCT}-v${next}/`;
  const newTop = `${PRODUCT}-v${ver}/`;
  const pluginPrefix = `${newTop}dist/zerog/`;
  let manifest = null;
  for (const e of readZip(nextZip)) {
    if (e.dir) continue;
    let name = e.name.replace(oldTop, newTop).replace(`/app/${next}/`, `/app/${ver}/`);
    let data = e.read();
    if (name === `${pluginPrefix}zerog-manifest.json`) {
      manifest = JSON.parse(data.toString());
      continue;
    }
    if (name === `${pluginPrefix}plugin.json`) data = Buffer.from(data.toString().replace(`"version": "${next}"`, `"version": "${ver}"`).replace(`"version":"${next}"`, `"version":"${ver}"`));
    if (name === `${pluginPrefix}sidecars/hub/app/${ver}/server.mjs`) data = Buffer.from(serverSource);
    out.push({ path: name, data, exec: name.endsWith('.sh') });
  }
  const files = {};
  for (const f of out) if (f.path.startsWith(pluginPrefix)) files[f.path.slice(pluginPrefix.length)] = sha(f.data);
  out.push({ path: `${pluginPrefix}zerog-manifest.json`, data: Buffer.from(JSON.stringify({ ...manifest, version: ver, files }, null, 2)) });
  return writeZip(out);
}

const brokenZip = variant(broken, "throw new Error('e2e: this build cannot be loaded');\n");
const crashingZip = variant(crashing, "console.error('e2e: starting and crashing');\nsetTimeout(() => process.exit(1), 300);\n");
const refusedZip = variant(refused, "throw new Error('e2e: this build is never installed');\n");

say(`building ${current} (installed first)`);
run(process.execPath, ['scripts/build.mjs'], keyEnv);

// ── 2. the release feed (GitHub stand-in) ───────────────────────────────────
const feedPort = await freePort();
const feedBase = `http://127.0.0.1:${feedPort}`;
const REPO = 'zerog-e2e/ZeroG-AGY-Toolkit';
const published = new Map(); // version → { zip, name, sums, sig, prerelease }
let etag = 1;
const hits = [];
/** A release in the feed. Its checksum list is signed with the run's key, another key, or (key: null) not at all. */
function publish(ver, zip, { checksum, prerelease = false, sums, sig, key = releaseKeys.privateKey } = {}) {
  const name = `${PRODUCT}-v${ver}-universal.zip`;
  const list = sums ?? Buffer.from(`${checksum ?? sha(zip)}  ${name}\n`);
  published.set(ver, { zip, name, sums: list, sig: sig ?? (key ? signSums(list, key) : null), prerelease });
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
        ...(p.sig ? [{ name: 'SHA256SUMS.txt.sig', size: p.sig.length, browser_download_url: `${feedBase}/dl/v${ver}/SHA256SUMS.txt.sig`, state: 'uploaded' }] : []),
      ],
    }));
    res.writeHead(200, { 'content-type': 'application/json', etag: `"${etag}"` });
    return res.end(JSON.stringify(list));
  }
  const m = /^\/dl\/v([^/]+)\/(.+)$/.exec(req.url ?? '');
  const p = m && published.get(m[1]);
  if (p) {
    const body = m[2] === 'SHA256SUMS.txt' ? p.sums : m[2] === 'SHA256SUMS.txt.sig' ? p.sig : m[2] === p.name ? p.zip : null;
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
const plugin = join(pluginsDir, 'zerog');
const hub = join(plugin, 'sidecars', 'hub');
const appData = join(gemini, 'antigravity');
const dataDir = join(appData, 'sidecar_data', 'zerog', 'hub', 'data');
mkdirSync(join(pluginsDir, 'someone-else'), { recursive: true });
writeFileSync(join(pluginsDir, 'someone-else', 'plugin.json'), '{"name":"someone-else"}');
writeFileSync(join(gemini, 'config', 'config.json'), '{"plugins":{"zerog":{"enabled":true}}}');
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
/** RESTART calls the host answered: how ZeroG restarts itself after "update now". */
let lsRestarts = 0;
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
      ZEROG_NATIVE_AUTO_SHORTCUTS: '0',
      ZEROG_NATIVE_STATE_DIR: join(home, '.zerog', 'native'),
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
    if (call.sidecarId !== 'zerog/hub' || call.action !== 'SIDECAR_ACTION_RESTART') {
      res.writeHead(400);
      return res.end('{}');
    }
    lsRestarts++;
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
const waitForVersion = (v, timeoutMs) => until(`ZeroG ${v} to answer`, async () => (await runningVersion()) === v, timeoutMs);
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

  // ── scenario 1: a real update, signed by scripts/release.mjs
  publish(next, nextZip, { sums: nextSums, sig: nextSig });
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === next && st.available.installable && st.available.signed, `update not found: ${JSON.stringify(st.available)}`);
  say(`found ${next} (${st.available.size} bytes, checksum published: ${st.available.checksum})`);
  const lsBefore1 = lsRestarts;
  st = await api('POST', '/api/update/start');
  assert(st.restartTo === next, `restartTo: ${st.restartTo}`);
  say(`"update now" for ${next}: no second click, the ZeroG service restarts into it by itself`);
  await waitForVersion(next, 120_000);
  assert(lsRestarts === lsBefore1 + 1, `restarts through the host: ${lsRestarts - lsBefore1}`);
  st = await until('the new version to confirm itself', async () => {
    const s = await api('GET', '/api/update');
    return s.notice?.kind === 'updated' ? s : null;
  });
  assert(pointer().state === 'ok', 'pointer not confirmed');
  let history = (await api('GET', '/api/update/history')).entries;
  assert(history[0].to === next && history[0].result === 'success' && history[0].checksum === 'ok' && history[0].signature === 'ok', `history: ${JSON.stringify(history[0])}`);
  await api('POST', '/api/update/ack', { id: st.notice.id });
  say(`${next} runs and confirmed itself; history: ${history[0].result}`);

  // ── scenario 3: one version kept to go back to
  const slots = () => readdirSync(join(hub, 'app')).filter((n) => !n.startsWith('.')).sort().join();
  assert(slots() === [current, next].sort().join(), `slots: ${slots()}`);
  assert(pointer().previous === current && pointer().rootBackup && existsSync(pointer().rootBackup), `pointer: ${JSON.stringify(pointer())}`);
  assert((await api('GET', '/api/update')).rollbackTo === current, 'no rollback offered');
  const backups = readdirSync(join(home, '.zerog', 'backups'));
  assert(backups.filter((n) => n.startsWith('zerog-')).length === 1, `plugin backups: ${backups.join()}`);
  assert(backups.filter((n) => n.startsWith('data-')).length <= 1, `data backups: ${backups.join()}`);
  say(`${current} stays as the way back, with what a rollback needs; one full backup stays`);

  // ── scenario 2: data survived
  assert((await api('GET', '/api/settings')).updates.intervalHours === marker, 'ZeroG settings were lost');
  assert(untouchable() === before, "Antigravity's files or another plugin were changed");
  say('ZeroG settings, conversations, config.json and other plugins unchanged');

  // ── scenario 4: damaged download
  publish(refused, refusedZip, { checksum: 'f'.repeat(64) });
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === refused, 'the damaged release was not offered');
  await api('POST', '/api/update/start');
  st = await settledStatus();
  assert(st.phase === 'failed' && st.error?.code === 'checksum', `expected a checksum failure: ${JSON.stringify(st.error)}`);
  assert(!existsSync(join(home, '.zerog', 'updates', refused, `${PRODUCT}-v${refused}-universal.zip`)), 'the damaged download was kept');
  assert(pointer().version === next, 'switched despite a bad checksum');
  await api('POST', '/api/update/ack', { id: 'none' });
  unpublish(refused);
  say('a package with the wrong SHA-256 was refused and deleted');

  // ── scenario 9: no signature
  publish(refused, refusedZip, { key: null });
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === refused && !st.available.installable && st.available.blocker === 'no-signature', `unsigned release: ${JSON.stringify(st.available)}`);
  unpublish(refused);
  say('a release without a signature is listed, but cannot be installed');

  // ── scenario 10: signed, but with another key
  publish(refused, refusedZip, { key: otherKeys.privateKey });
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === refused && st.available.installable, `expected ${refused}: ${JSON.stringify(st.available)}`);
  await api('POST', '/api/update/start');
  st = await settledStatus();
  assert(st.phase === 'failed' && st.error?.code === 'signature', `expected a signature failure: ${JSON.stringify(st.error)}`);
  assert(pointer().version === next, 'switched despite a signature from another key');
  history = (await api('GET', '/api/update/history')).entries;
  assert(history[0].to === refused && history[0].result === 'failed' && history[0].signature === 'failed', `history: ${JSON.stringify(history[0])}`);
  await api('POST', '/api/update/ack', { id: 'none' });
  unpublish(refused);
  say('a release signed with another key was refused');

  // ── scenario 5: a version that cannot be loaded
  publish(broken, brokenZip);
  st = await api('POST', '/api/update/check');
  assert(st.available?.version === broken, `expected ${broken}: ${JSON.stringify(st.available)}`);
  const lsBefore = lsRestarts;
  await api('POST', '/api/update/start');
  await until('the restart into the broken build', async () => lsRestarts > lsBefore, 120_000);
  await waitForVersion(next, 120_000);
  st = await until('the rollback notice', async () => {
    const s = await api('GET', '/api/update');
    return s.notice?.kind === 'rolled-back' ? s : null;
  });
  assert(st.notice.from === broken && st.notice.reason === 'load_failed', `notice: ${JSON.stringify(st.notice)}`);
  history = (await api('GET', '/api/update/history')).entries;
  assert(history[0].to === broken && history[0].result === 'rolled-back', `history: ${JSON.stringify(history[0])}`);
  await api('POST', '/api/update/ack', { id: st.notice.id });
  say(`${broken} could not be loaded; the boot loader went back to ${next} in the same start`);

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
  const startsBefore2 = starts;
  await api('POST', '/api/update/start');
  await until('the probation starts', async () => starts >= startsBefore2 + 3, 150_000);
  await waitForVersion(next, 120_000);
  st = await until('the rollback notice', async () => {
    const s = await api('GET', '/api/update');
    return s.notice?.kind === 'rolled-back' ? s : null;
  });
  assert(st.notice.from === crashing && st.notice.reason === 'start_failed', `notice: ${JSON.stringify(st.notice)}`);
  await api('POST', '/api/update/ack', { id: st.notice.id });
  say(`${crashing} kept crashing; after ${starts - startsBefore2} starts the boot loader went back to ${next}`);

  // ── scenario 11: the failed updates did not cost the way back; back by hand
  await until(`the failed versions to be removed`, async () => slots() === [current, next].sort().join());
  st = await api('GET', '/api/update');
  assert(st.rollbackTo === current, `rollbackTo after the failed updates: ${st.rollbackTo}`);
  const lsBefore3 = lsRestarts;
  await api('POST', '/api/update/rollback');
  await waitForVersion(current, 120_000);
  assert(lsRestarts === lsBefore3 + 1, `restarts through the host: ${lsRestarts - lsBefore3}`);
  assert(pointer().version === current && pointer().rolledBack?.reason === 'manual', `pointer: ${JSON.stringify(pointer())}`);
  await until(`${next} to be removed`, async () => slots() === current);
  st = await api('GET', '/api/update');
  assert(st.rollbackTo === null && st.skipped.includes(next), `after the rollback: rollbackTo ${st.rollbackTo}, skipped ${st.skipped}`);
  history = (await api('GET', '/api/update/history')).entries;
  assert(history[0].source === 'rollback' && history[0].from === next && history[0].to === current && history[0].result === 'success', `history: ${JSON.stringify(history[0])}`);
  say(`back to ${current} by hand; ${next} is removed and skipped`);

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
