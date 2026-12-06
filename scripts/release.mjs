// Release assets for GitHub, in release/:
//
//   ZeroG-AGY-Toolkit-v<version>-universal.zip   the plugin (pure JavaScript, every OS and CPU)
//                                                plus the installer and its scripts
//   SHA256SUMS.txt                               sha256sum format; the in-app updater requires it
//   SHA256SUMS.txt.sig                           Ed25519 signature of SHA256SUMS.txt, when
//                                                ZEROG_SIGNING_KEY (PEM) is set
//   release.json                                 metadata (version, channel, size, platforms)
//
// Before anything is left behind, the zip goes through the same checks the
// in-app updater runs (layout, paths, every file against the build manifest),
// is unpacked, verified file by file, and the plugin is started from the copy.
//
//   pnpm release     (builds first)
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { bootSidecar } from './boot.mjs';
import { pkg, PLUGIN_DIR_NAME, PRODUCT, root, version } from './lib.mjs';

const top = `${PRODUCT}-v${version}`;
const zipName = `${top}-universal.zip`;
const outDir = join(root, 'release');
const zipPath = join(outDir, zipName);
const beta = version.includes('-');

// The checks the updater runs, compiled from its own source.
const tools = mkdtempSync(join(tmpdir(), 'zerog-release-tools-'));
await esbuild.build({
  stdin: { contents: "export { readPluginPackage } from './src/update/package.ts'; export { writeZip, readZip } from './src/update/zip.ts';", resolveDir: root, loader: 'ts' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: join(tools, 'tools.mjs'),
  logLevel: 'warning',
});
const { readPluginPackage, writeZip, readZip } = await import(pathToFileURL(join(tools, 'tools.mjs')).href);
rmSync(tools, { recursive: true, force: true });

const plugin = join(root, 'dist', PLUGIN_DIR_NAME);
const manifest = JSON.parse(readFileSync(join(plugin, 'orbitx-manifest.json'), 'utf8'));
if (manifest.version !== version) throw new Error(`dist/orbitx is version ${manifest.version}, expected ${version}: run "pnpm build"`);
if (manifest.layout !== 2) throw new Error('dist/orbitx has no version slot: run "pnpm build"');

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const posix = (p) => p.split(sep).join('/');

const files = [];
for (const file of walk(plugin).sort()) files.push({ path: `${top}/dist/${PLUGIN_DIR_NAME}/${posix(relative(plugin, file))}`, data: readFileSync(file) });
files.push({ path: `${top}/dist/installer/zerog-install.mjs`, data: readFileSync(join(root, 'dist', 'installer', 'zerog-install.mjs')) });
const extras = ['install.ps1', 'install.sh', 'uninstall.ps1', 'uninstall.sh', 'scripts/node.sh', 'README.md', 'README.en.md', 'CHANGELOG.md', 'LICENSE', 'docs/INSTALL.md', 'docs/INSTALL_AGENT.md', 'docs/UPDATE.md', 'docs/UNINSTALL.md', 'docs/TROUBLESHOOTING.md', 'docs/COMPATIBILITY.md'];
for (const rel of extras) {
  if (!existsSync(join(root, rel))) continue;
  // Shell scripts must have LF line endings on macOS and Linux, whatever the checkout used.
  const sh = rel.endsWith('.sh');
  const data = sh ? Buffer.from(readFileSync(join(root, rel), 'utf8').replace(/\r\n/g, '\n')) : readFileSync(join(root, rel));
  files.push({ path: `${top}/${rel}`, data, exec: sh });
}

mkdirSync(outDir, { recursive: true });
for (const old of readdirSync(outDir)) if (old.startsWith(`${PRODUCT}-v`) || ['SHA256SUMS.txt', 'SHA256SUMS.txt.sig', 'release.json'].includes(old)) rmSync(join(outDir, old), { force: true });

const archive = writeZip(files, new Date(manifest.builtAt));
writeFileSync(zipPath, archive);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const zipSha = sha(archive);

const meta = {
  name: PRODUCT,
  version,
  tag: `v${version}`,
  channel: beta ? 'beta' : 'stable',
  package: zipName,
  sha256: zipSha,
  bytes: archive.length,
  files: files.length,
  builtAt: manifest.builtAt,
  // Pure JavaScript: the same package serves every system and CPU Antigravity runs on.
  platforms: ['win32', 'darwin', 'linux'],
  arch: ['x64', 'arm64'],
  node: pkg.engines?.node ?? '>=22.13',
  pluginLayout: 2,
};
const metaText = `${JSON.stringify(meta, null, 2)}\n`;
writeFileSync(join(outDir, 'release.json'), metaText);
const sums = `${zipSha}  ${zipName}\n${sha(Buffer.from(metaText))}  release.json\n`;
writeFileSync(join(outDir, 'SHA256SUMS.txt'), sums);

let signed = false;
if (process.env.ZEROG_SIGNING_KEY) {
  const key = createPrivateKey(process.env.ZEROG_SIGNING_KEY.replace(/\\n/g, '\n'));
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('ZEROG_SIGNING_KEY must be an Ed25519 private key');
  writeFileSync(join(outDir, 'SHA256SUMS.txt.sig'), `${sign(null, Buffer.from(sums), key).toString('base64')}\n`);
  signed = true;
}

// ── self-test ────────────────────────────────────────────────────────────
// 1. What the in-app updater does with the download.
const pkgCheck = readPluginPackage(readFileSync(zipPath));
if (pkgCheck.version !== version) throw new Error(`the package reads as ${pkgCheck.version}`);
// 2. Unpack like a person would, verify every file, start the plugin from the copy.
const check = mkdtempSync(join(tmpdir(), 'zerog-release-'));
try {
  const entries = readZip(readFileSync(zipPath)).filter((e) => !e.dir);
  if (entries.length !== files.length) throw new Error(`zip holds ${entries.length} files, expected ${files.length}`);
  for (const e of entries) {
    const dest = join(check, ...e.name.split('/'));
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, e.read());
  }
  const unpacked = join(check, top, 'dist', PLUGIN_DIR_NAME);
  const m = JSON.parse(readFileSync(join(unpacked, 'orbitx-manifest.json'), 'utf8'));
  for (const [rel, hash] of Object.entries(m.files)) {
    if (sha(readFileSync(join(unpacked, ...rel.split('/')))) !== hash) throw new Error(`${rel}: checksum mismatch after unpacking`);
  }
  const sidecar = await bootSidecar(join(unpacked, 'sidecars', 'hub'), { timeoutMs: 20_000 });
  try {
    const res = await fetch(`${sidecar.base}/api/meta`, { headers: { 'X-Sidecar-Token': sidecar.token } });
    const body = res.ok ? await res.json() : null;
    if (body?.version !== version) throw new Error(`the unpacked plugin answered with version ${body?.version ?? 'none'}`);
  } finally {
    await sidecar.stop();
  }
} finally {
  rmSync(check, { recursive: true, force: true, maxRetries: 3 });
}

const kib = (n) => `${(n / 1024).toFixed(0)} KiB`;
console.log(`[release] ${relative(root, zipPath)}  ${kib(statSync(zipPath).size)}, ${files.length} files (${meta.channel})`);
console.log(`[release] sha256 ${zipSha}`);
console.log(`[release] SHA256SUMS.txt${signed ? ' + SHA256SUMS.txt.sig (Ed25519)' : ' (unsigned: set ZEROG_SIGNING_KEY to sign)'} · release.json`);
console.log('[release] self-test: updater checks passed, unpacked, every file matches, the plugin started and answered');
