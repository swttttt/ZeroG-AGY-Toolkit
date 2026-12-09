// Boots the built sidecar exactly as Antigravity would (port + token + data
// dirs in the environment) and checks the contract end to end. No Antigravity
// is needed: the app-data dir is empty, so the host must report "not
// connected" gracefully instead of crashing.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { bootSidecar } from './boot.mjs';
import { NATIVE_TABLES_DIR, pkg, PLUGIN_DIR_NAME, root, SIDECAR_ID } from './lib.mjs';

const sidecarDir = join(root, 'dist', PLUGIN_DIR_NAME, 'sidecars', SIDECAR_ID);
if (!existsSync(join(sidecarDir, 'main.mjs'))) {
  console.error('dist is missing — run "pnpm build" first');
  process.exit(1);
}

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures.push(name);
};

// What the build writes, before anything runs.
const slot = join(sidecarDir, 'app', pkg.version);
const size = (file) => (existsSync(file) ? statSync(file).size : 0);
const kib = (bytes) => `${Math.round(bytes / 1024)} KiB`;
/**
 * Size budgets, with room for ordinary growth, so a change that makes the service or the panel
 * much heavier fails here instead of going unnoticed (docs/performance.md). server.mjs was
 * 6.7 MB while it carried every translation table; it is about 2.7 MB without them.
 */
const BUDGETS = [
  ['server.mjs', 3.5 * 1024 * 1024, [join(slot, 'server.mjs')]],
  ['panel script', 1024 * 1024, readdirOr(join(slot, 'ui', 'assets')).filter((f) => f.endsWith('.js')).map((f) => join(slot, 'ui', 'assets', f))],
  ['panel stylesheet', 192 * 1024, readdirOr(join(slot, 'ui', 'assets')).filter((f) => f.endsWith('.css')).map((f) => join(slot, 'ui', 'assets', f))],
  ['each command-line program', 128 * 1024, readdirOr(join(slot, 'bin')).map((f) => join(slot, 'bin', f))],
];
function readdirOr(dir) {
  return existsSync(dir) ? readdirSync(dir) : [];
}
for (const [what, max, files] of BUDGETS) {
  const biggest = Math.max(0, ...files.map(size));
  check(`${what} within its size budget (${kib(biggest)} of ${kib(max)})`, files.length > 0 && biggest > 0 && biggest <= max, files.length ? `${kib(biggest)} > ${kib(max)}` : 'not built');
}
const tableDir = join(slot, NATIVE_TABLES_DIR);
const tableFiles = readdirOr(tableDir).filter((f) => f.endsWith('.json'));
check(`Antigravity translation tables are files next to server.mjs (${tableFiles.length})`, tableFiles.length >= 10, tableDir);
for (const f of tableFiles) {
  let table = null;
  try {
    table = JSON.parse(readFileSync(join(tableDir, f), 'utf8'));
  } catch {
    // reported below
  }
  check(`translation table ${f} parses and is complete in shape`, Object.keys(table?.dict ?? {}).length > 1000 && Object.keys(table?.templates ?? {}).length > 0 && typeof table?.units?.s === 'string');
}

let sidecar;
try {
  sidecar = await bootSidecar(sidecarDir).catch((error) => {
    check('server starts on the host-assigned port', false, error.message);
    throw error;
  });
  check(`server starts on the host-assigned port (${sidecar.startupMs} ms)`, true);
  const { base, token, dataDir } = sidecar;

  const index = await fetch(`${base}/`);
  const html = await index.text();
  check('serves the UI', index.status === 200 && html.includes('<div id="root">'));
  check('UI has a content security policy', (index.headers.get('content-security-policy') ?? '').includes("script-src 'self'"));
  const assets = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => m[1]);
  check('index references bundled assets', assets.length >= 2, html);
  for (const a of assets) check(`asset ${a}`, (await fetch(`${base}/${a}`)).status === 200);
  // Antigravity's gateway turns away any request of the page that carries an Origin header (vite.config.ts).
  check('UI loads without CORS requests (no module script, crossorigin or modulepreload)', !/type="module"|crossorigin|modulepreload/.test(html), html);
  const script = assets.find((a) => a.endsWith('.js'));
  const code = script ? await fetch(`${base}/${script}`).then((r) => r.text()) : '';
  check('UI script is a classic script that imports nothing', /^\(function\(\)\{/.test(code) && !/\bimport\(|\bimport\.meta\b/.test(code), code.slice(0, 120));
  const en = await fetch(`${base}/locales/en.json`);
  const enMessages = en.status === 200 ? await en.json() : null;
  check('UI languages are JSON files next to the page', en.headers.get('content-type')?.startsWith('application/json') && typeof enMessages?.common?.refresh === 'string', `${en.status}`);

  check('API refuses requests without the token', (await fetch(`${base}/api/meta`)).status === 401);
  const h = { 'X-Sidecar-Token': token };
  const meta = await fetch(`${base}/api/meta`, { headers: h }).then((r) => r.json());
  check('meta reports version and sidecar mode', meta.version === pkg.version && meta.mode === 'sidecar', JSON.stringify(meta));
  check('host is reported as not connected, without crashing', meta.host?.connected === false, JSON.stringify(meta.host));

  const host = await fetch(`${base}/api/host`, { headers: h });
  check('host snapshot answers', host.status === 200);
  const sessions = await fetch(`${base}/api/sessions`, { headers: h });
  const body = await sessions.json();
  check('sessions fail with a typed host error', sessions.status === 503 && String(body.code).startsWith('host_'), JSON.stringify(body));

  const saved = await fetch(`${base}/api/settings`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'en' }) });
  check('settings save', saved.status === 200);
  const file = JSON.parse(readFileSync(join(dataDir, 'settings.json'), 'utf8'));
  check('settings persisted in the sidecar data dir', file.settings?.language === 'en' && file.settings?.theme === 'system');
  const rejected = await fetch(`${base}/api/settings`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: 'x' }) });
  check('unknown settings are rejected', rejected.status === 400);
  const diag = await fetch(`${base}/api/diagnostics`, { headers: h }).then((r) => r.json());
  check('diagnostics report compatibility and measured performance', Array.isArray(diag.compat?.anchors) && diag.perf?.server?.rssMb > 0, JSON.stringify(diag).slice(0, 300));
  check('the throw-away sidecar stays away from any real Antigravity window', diag.perf?.windows?.length === 0, JSON.stringify(diag.perf?.windows));
  const bundle = await fetch(`${base}/api/diagnostics/export`, { headers: h });
  const bundleText = await bundle.text();
  check('diagnostics export downloads as a file without the token', bundle.status === 200 && /attachment/.test(bundle.headers.get('content-disposition') ?? '') && !bundleText.includes(token));
  check('no secrets in the log', !sidecar.output().includes(token));
} catch (error) {
  if (sidecar) check('smoke run', false, String(error));
} finally {
  await sidecar?.stop();
}

if (failures.length) {
  console.error(`\n${failures.length} smoke check(s) failed`);
  process.exit(1);
}
console.log('\nsmoke test passed');
