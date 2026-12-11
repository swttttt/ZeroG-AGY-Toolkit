// Release assets for GitHub, in release/:
//
//   ZeroG-AGY-Toolkit-v<version>-universal.zip   the plugin (pure JavaScript, every OS and CPU), the
//                                                installer and its scripts, and the double-click
//                                                installers "Install ZeroG.cmd" / "Install ZeroG.command"
//   ZeroG-AGY-Toolkit-universal.zip              the same bytes under a name that never changes, so
//                                                releases/latest/download/ finds it (one link that
//                                                always gets the newest; the Homebrew cask pins the
//                                                versioned zip and its checksum: scripts/cask.mjs)
//   ZeroG-AGY-Toolkit-v<version>-windows-setup.exe, -macos.dmg, -linux.deb
//                                                native packages around that zip, made on their own
//                                                systems by scripts/package/*.mjs (optional here)
//   release.json                                 metadata: version, channel, every asset, signed or not
//   SHA256SUMS.txt                               sha256sum format, every asset; the in-app updater requires it
//   SHA256SUMS.txt.sig                           Ed25519 signature of SHA256SUMS.txt (ZEROG_SIGNING_KEY, PEM)
//
// Signed by default. When a public key is configured (keys/update-signing.pub, or ZEROG_UPDATE_PUBKEY)
// every build carries it, and its updater installs only releases signed with the matching private
// key. So the checksums are not written without ZEROG_SIGNING_KEY, and that key must belong to the
// public key. ZEROG_ALLOW_UNSIGNED=1 lets a local or CI dry run finish unsigned, with a warning and
// "signed": false in release.json; such files must never be published. Key rotation: while
// keys/update-signing.previous.pub exists, the release is signed with that (old) key, which
// installed copies still trust, and builds carry the new one (docs/security.md, section 9).
//
// Before anything is left behind, the zip goes through the same checks the in-app updater runs
// (layout, paths, every file against the build manifest), is unpacked, verified file by file, and
// the plugin is started from the copy. The checksum list and its signature are checked again with
// the public key, the same way the updater checks them.
//
//   pnpm release                          build first, then all of it: zip, self-test, checksums, signature
//   node scripts/release.mjs --zip        only the zips and release.json, self-tested (no key needed)
//   node scripts/release.mjs --sums       only SHA256SUMS.txt and its signature, over every asset in
//                                         release/ (after the native packages were added); needs no
//                                         node_modules, so the signing job installs none
//   node scripts/release.mjs --check-key  only check that ZEROG_SIGNING_KEY belongs to the public key
import { createHash, createPrivateKey, createPublicKey, randomBytes, sign, verify } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pkg, PLUGIN_DIR_NAME, PRODUCT, root, SIDECAR_ID, updatePublicKey, version } from './lib.mjs';

/** @typedef {import('node:crypto').KeyObject} KeyObject */
/**
 * The key a release is signed with, checked against the public key installed copies trust.
 * @typedef {object} Signer
 * @property {KeyObject} key the private key (never printed)
 * @property {KeyObject} publicKey
 * @property {string} publicPem
 * @property {string} fingerprint
 * @property {string} [rotatesTo] a key rotation: the fingerprint of the new key this build carries
 */

/** @type {Record<string, 'zip' | 'sums' | 'check-key'>} */
const MODES = { '--zip': 'zip', '--sums': 'sums', '--check-key': 'check-key' };
const flags = process.argv.slice(2);
if (flags.length > 1 || flags.some((f) => !(f in MODES))) {
  console.error(`[release] usage: node scripts/release.mjs [${Object.keys(MODES).join(' | ')}]`);
  process.exit(2);
}
const mode = flags.length ? MODES[/** @type {string} */ (flags[0])] : 'all';

const top = `${PRODUCT}-v${version}`;
const zipName = `${top}-universal.zip`;
/** Same bytes as zipName; its name does not change between releases (releases/latest/download/). */
const stableZipName = `${PRODUCT}-universal.zip`;
/** Native packages, built by scripts/package/{windows,macos,linux}.mjs from the zip. */
const PACKAGES = [`${top}-windows-setup.exe`, `${top}-macos.dmg`, `${top}-linux.deb`];
const SUMS = 'SHA256SUMS.txt';
const SIG = 'SHA256SUMS.txt.sig';
const outDir = join(root, 'release');
const zipPath = join(outDir, zipName);
const beta = version.includes('-');

/** @param {string} msg */
const say = (msg) => console.log(`[release] ${msg}`);

/** docs/release-notes/<version>.json as release.json's "highlights", when the version has one. */
function releaseHighlights() {
  const file = join(root, 'docs', 'release-notes', `${version}.json`);
  if (!existsSync(file)) return {};
  const highlights = JSON.parse(readFileSync(file, 'utf8'));
  const ok = highlights && typeof highlights === 'object' && Object.values(highlights).every((v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s.trim()));
  if (!ok) throw new Error(`docs/release-notes/${version}.json must map each language to a list of non-empty lines`);
  return { highlights };
}
/** @param {Buffer | string} buf */
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
/** @param {number} n */
const kib = (n) => `${(n / 1024).toFixed(0)} KiB`;

// ── the signing key ─────────────────────────────────────────────────────────
/** The public key this build carries (and its updater will trust from now on). */
const publicPem = updatePublicKey().trim();
const publicSource = process.env.ZEROG_UPDATE_PUBKEY ? 'ZEROG_UPDATE_PUBKEY' : 'keys/update-signing.pub';
// Key rotation: while keys/update-signing.previous.pub exists, installed copies still trust that
// key, so this release is signed with its private key and brings them the new public key. Test
// builds with ZEROG_UPDATE_PUBKEY ignore the file. See docs/security.md, section 9.
const previousFile = join(root, 'keys', 'update-signing.previous.pub');
const rotating = !process.env.ZEROG_UPDATE_PUBKEY && existsSync(previousFile);
/** The public key installed copies check this release with: the signature must verify with it. */
const trustedPem = rotating ? readFileSync(previousFile, 'utf8').trim() : publicPem;
const trustedSource = rotating ? 'keys/update-signing.previous.pub' : publicSource;
const allowUnsigned = process.env.ZEROG_ALLOW_UNSIGNED === '1';
/** @param {KeyObject} publicKey */
const fingerprint = (publicKey) => `SHA256:${createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('base64').replace(/=+$/, '')}`;

/**
 * @param {string} pem
 * @param {string} source where the key came from, for the error message
 */
function readPublicKey(pem, source) {
  let key;
  try {
    key = createPublicKey(pem);
  } catch {
    throw new Error(`${source} is not a readable public key (PEM)`);
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error(`${source} is not an Ed25519 public key`);
  return key;
}

/**
 * The private key from ZEROG_SIGNING_KEY, proven to belong to the public key installed copies
 * trust (a test message signed with it must verify with that public key). Null when the release
 * may stay unsigned: no public key configured, or ZEROG_ALLOW_UNSIGNED=1. Never printed.
 * @returns {Signer | null}
 */
function signingKey() {
  const raw = process.env.ZEROG_SIGNING_KEY?.trim();
  if (!raw) {
    if (!trustedPem || allowUnsigned) return null;
    throw new Error(
      `ZEROG_SIGNING_KEY is not set. Installed copies trust the public key in ${trustedSource} and install only releases signed with its private key. ` +
        'Set ZEROG_SIGNING_KEY to that Ed25519 private key (PEM), or ZEROG_ALLOW_UNSIGNED=1 for a dry run that is never published.',
    );
  }
  let key;
  try {
    key = createPrivateKey(raw.replace(/\\n/g, '\n'));
  } catch {
    throw new Error('ZEROG_SIGNING_KEY is not a readable private key (expected Ed25519, PEM)');
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('ZEROG_SIGNING_KEY must be an Ed25519 private key');
  const publicKey = trustedPem ? readPublicKey(trustedPem, trustedSource) : createPublicKey(key);
  const probe = Buffer.from(`${PRODUCT} signing key check ${randomBytes(16).toString('hex')}`);
  if (!verify(null, probe, publicKey, sign(null, probe, key))) {
    throw new Error(`ZEROG_SIGNING_KEY does not belong to the public key in ${trustedSource}: every installed copy would refuse this release`);
  }
  /** @type {Signer} */
  const signer = { key, publicKey, publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(), fingerprint: fingerprint(publicKey) };
  if (rotating) {
    signer.rotatesTo = fingerprint(readPublicKey(publicPem, publicSource));
    if (signer.rotatesTo === signer.fingerprint) throw new Error('keys/update-signing.previous.pub is the same key as keys/update-signing.pub: delete it');
  }
  return signer;
}

function warnUnsigned() {
  if (!trustedPem) {
    say('unsigned: no public key is configured, so builds check SHA-256 only');
    return;
  }
  const bar = '!'.repeat(80);
  console.warn(
    [
      bar,
      '!! UNSIGNED RELEASE FILES (ZEROG_ALLOW_UNSIGNED=1, no ZEROG_SIGNING_KEY)',
      `!! Installed copies trust the public key in ${trustedSource}: their updater REFUSES these files.`,
      '!! Dry run only, never publish them. release.json says "signed": false.',
      bar,
    ].join('\n'),
  );
}

/**
 * The build in dist/ must carry the public key this release is signed for.
 * @param {string} plugin the built plugin folder
 */
function checkEmbeddedKey(plugin) {
  if (!publicPem) return;
  const body = publicPem
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('-----'))
    .join('');
  const server = join(plugin, 'sidecars', SIDECAR_ID, 'app', version, 'server.mjs');
  if (existsSync(server) && readFileSync(server, 'utf8').includes(body)) return;
  const msg = `dist/${PLUGIN_DIR_NAME} was not built with the public key from ${publicSource}: run "pnpm build" again (with the same ZEROG_UPDATE_PUBKEY, if set)`;
  if (!allowUnsigned) throw new Error(msg);
  console.warn(`[release] warning: ${msg}`);
}

// ── the updater's own code, compiled from its source ────────────────────────
/**
 * @typedef {object} UpdaterTools
 * @property {typeof import('../src/update/package.js').readPluginPackage} readPluginPackage
 * @property {typeof import('../src/update/zip.js').writeZip} writeZip
 * @property {typeof import('../src/update/zip.js').readZip} readZip
 */
/** @type {UpdaterTools | undefined} */
let tools;
/** @returns {Promise<UpdaterTools>} */
async function updaterTools() {
  if (tools) return tools;
  const esbuild = await import('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'zerog-release-tools-'));
  try {
    await esbuild.build({
      stdin: {
        contents: [
          "export { readPluginPackage } from './src/update/package.ts';",
          "export { writeZip, readZip } from './src/update/zip.ts';",
          "export { parseChecksums, verifySignature } from './src/update/verify.ts';",
        ].join('\n'),
        resolveDir: root,
        loader: 'ts',
      },
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: join(dir, 'tools.mjs'),
      logLevel: 'warning',
    });
    tools = /** @type {UpdaterTools} */ (await import(pathToFileURL(join(dir, 'tools.mjs')).href));
    return tools;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ── 1. the zip ──────────────────────────────────────────────────────────────
async function buildZip() {
  const { readPluginPackage, writeZip, readZip } = await updaterTools();
  const plugin = join(root, 'dist', PLUGIN_DIR_NAME);
  const manifest = JSON.parse(readFileSync(join(plugin, 'zerog-manifest.json'), 'utf8'));
  if (manifest.version !== version) throw new Error(`dist/zerog is version ${manifest.version}, expected ${version}: run "pnpm build"`);
  if (manifest.layout !== 2) throw new Error('dist/zerog has no version slot: run "pnpm build"');
  checkEmbeddedKey(plugin);

  /** @type {(dir: string) => string[]} */
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  /** @param {string} p */
  const posix = (p) => p.split(sep).join('/');
  /** @param {string} rel */
  const lf = (rel) => Buffer.from(readFileSync(join(root, rel), 'utf8').replace(/\r\n/g, '\n'));

  /** @type {{ path: string, data: Buffer, exec?: boolean }[]} */
  const files = [];
  // In the order of the forward-slash paths, so the zip comes out the same on every system.
  const pluginFiles = walk(plugin)
    .map((file) => ({ file, rel: posix(relative(plugin, file)) }))
    .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  for (const { file, rel } of pluginFiles) files.push({ path: `${top}/dist/${PLUGIN_DIR_NAME}/${rel}`, data: readFileSync(file) });
  files.push({ path: `${top}/dist/installer/zerog-install.mjs`, data: readFileSync(join(root, 'dist', 'installer', 'zerog-install.mjs')) });
  const extras = ['install.ps1', 'install.sh', 'uninstall.ps1', 'uninstall.sh', 'scripts/node.sh', 'README.md', 'README.en.md', 'CHANGELOG.md', 'LICENSE', 'docs/INSTALL.md', 'docs/INSTALL_AGENT.md', 'docs/UPDATE.md', 'docs/UNINSTALL.md', 'docs/TROUBLESHOOTING.md', 'docs/COMPATIBILITY.md', 'docs/EXTENSIONS.md'];
  for (const rel of extras) {
    if (!existsSync(join(root, rel))) continue;
    // Shell scripts must have LF line endings on macOS and Linux, whatever the checkout used.
    const sh = rel.endsWith('.sh');
    files.push({ path: `${top}/${rel}`, data: sh ? lf(rel) : readFileSync(join(root, rel)), exec: sh });
  }
  // Double-click installers at the top of the folder: CRLF for cmd.exe; LF and executable for Finder.
  files.push({ path: `${top}/Install ZeroG.cmd`, data: Buffer.from(readFileSync(join(root, 'packaging', 'Install ZeroG.cmd'), 'utf8').replace(/\r?\n/g, '\r\n')) });
  files.push({ path: `${top}/Install ZeroG.command`, data: lf('packaging/Install ZeroG.command'), exec: true });

  mkdirSync(outDir, { recursive: true });
  for (const old of readdirSync(outDir)) {
    if (old.startsWith(`${PRODUCT}-v`) || [stableZipName, SUMS, SIG, 'release.json'].includes(old)) rmSync(join(outDir, old), { force: true });
  }

  // Every entry carries the build's time ("builtAt": the commit's, see buildTime in lib.mjs). ZIP
  // keeps a local date and time with no zone, so the UTC fields are written: the same commit gives
  // the same zip in every time zone (the release runners use UTC anyway).
  const built = new Date(manifest.builtAt);
  const stamp = new Date(built.getUTCFullYear(), built.getUTCMonth(), built.getUTCDate(), built.getUTCHours(), built.getUTCMinutes(), built.getUTCSeconds());
  const archive = writeZip(files, stamp);
  writeFileSync(zipPath, archive);
  copyFileSync(zipPath, join(outDir, stableZipName));
  const meta = {
    name: PRODUCT,
    version,
    tag: `v${version}`,
    channel: beta ? 'beta' : 'stable',
    package: zipName,
    sha256: sha(archive),
    bytes: archive.length,
    files: files.length,
    builtAt: manifest.builtAt,
    // Pure JavaScript: the same package serves every system and CPU Antigravity runs on.
    platforms: ['win32', 'darwin', 'linux'],
    arch: ['x64', 'arm64'],
    node: pkg.engines?.node ?? '>=22.13',
    pluginLayout: 2,
    // The notes' entry leads in the other interface languages, for the update card in Antigravity's
    // window (tests/release-notes.test.ts checks them against CHANGELOG.md).
    ...releaseHighlights(),
  };
  writeFileSync(join(outDir, 'release.json'), `${JSON.stringify(meta, null, 2)}\n`);

  // Self-test 1: what the in-app updater does with the download.
  const pkgCheck = readPluginPackage(readFileSync(zipPath));
  if (pkgCheck.version !== version) throw new Error(`the package reads as ${pkgCheck.version}`);
  if (!readFileSync(join(outDir, stableZipName)).equals(archive)) throw new Error(`${stableZipName} differs from ${zipName}`);
  // Self-test 2: unpack like a person would, verify every file, start the plugin from the copy.
  const check = mkdtempSync(join(tmpdir(), 'zerog-release-'));
  try {
    const entries = readZip(readFileSync(zipPath)).filter((e) => !e.dir);
    if (entries.length !== files.length) throw new Error(`zip holds ${entries.length} files, expected ${files.length}`);
    for (const e of entries) {
      const dest = join(check, ...e.name.split('/'));
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, e.read());
    }
    const command = entries.find((e) => e.name === `${top}/Install ZeroG.command`);
    if (!command || !((command.mode ?? 0) & 0o100)) throw new Error('"Install ZeroG.command" is not executable in the zip');
    const unpacked = join(check, top, 'dist', PLUGIN_DIR_NAME);
    const m = JSON.parse(readFileSync(join(unpacked, 'zerog-manifest.json'), 'utf8'));
    for (const [rel, hash] of Object.entries(m.files)) {
      if (sha(readFileSync(join(unpacked, ...rel.split('/')))) !== hash) throw new Error(`${rel}: checksum mismatch after unpacking`);
    }
    const { bootSidecar } = await import('./boot.mjs');
    const sidecar = await bootSidecar(join(unpacked, 'sidecars', SIDECAR_ID), { timeoutMs: 20_000 });
    try {
      const res = await fetch(`${sidecar.base}/api/meta`, { headers: { 'X-Sidecar-Token': sidecar.token } });
      const body = res.ok ? /** @type {{ version?: string }} */ (await res.json()) : null;
      if (body?.version !== version) throw new Error(`the unpacked plugin answered with version ${body?.version ?? 'none'}`);
    } finally {
      await sidecar.stop();
    }
  } finally {
    rmSync(check, { recursive: true, force: true, maxRetries: 3 });
  }

  say(`${relative(root, zipPath)}  ${kib(archive.length)}, ${files.length} files (${meta.channel}); same bytes as ${stableZipName}`);
  say(`sha256 ${meta.sha256}`);
  say('self-test: updater checks passed, unpacked, every file matches, the plugin started and answered');
}

// ── 2. checksums and signature over every asset ─────────────────────────────
// This step holds the signing key, so it loads nothing from node_modules: the release workflow runs
// it in a job without dependencies, and no package (esbuild included) ever shares a process with
// the key. These two read the list and check the signature exactly like src/update/verify.ts does,
// with node:crypto only; tests/update-core.test.ts covers that module, and the workflow checks the
// published signature again with OpenSSL.
/**
 * @param {string} text
 * @returns {Map<string, string>} file name → SHA-256
 */
function parseChecksums(text) {
  const out = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(\S.*?)\s*$/.exec(line.trim());
    // Both groups always match.
    if (m) out.set(/** @type {string} */ (m[2]), /** @type {string} */ (m[1]).toLowerCase());
  }
  return out;
}
/**
 * @param {string} message
 * @param {string} signatureBase64
 * @param {string} publicKeyPem
 */
function verifySignature(message, signatureBase64, publicKeyPem) {
  try {
    const key = createPublicKey(publicKeyPem);
    if (key.asymmetricKeyType !== 'ed25519') return false;
    const sig = Buffer.from(signatureBase64.trim(), 'base64');
    if (sig.length !== 64) return false;
    return verify(null, Buffer.from(message), key, sig);
  } catch {
    return false;
  }
}

/** @param {Signer | null} signer */
async function writeSums(signer) {
  if (!existsSync(zipPath)) throw new Error(`release/${zipName} is missing: run "node scripts/release.mjs --zip" first`);
  const known = [zipName, stableZipName, ...PACKAGES];
  // Anything else with the product's name would look like part of this release.
  const stray = readdirSync(outDir).filter((n) => n.startsWith(`${PRODUCT}-`) && !known.includes(n));
  if (stray.length) throw new Error(`release/ holds files that are not assets of ${version}: ${stray.join(', ')} (remove them)`);
  const assets = known.filter((n) => existsSync(join(outDir, n)));
  if (!assets.includes(stableZipName)) throw new Error(`release/${stableZipName} is missing: run "node scripts/release.mjs --zip" again`);
  const data = new Map(assets.map((n) => [n, readFileSync(join(outDir, n))]));
  /** @param {string} name one of the assets */
  const bytesOf = (name) => /** @type {Buffer} */ (data.get(name));
  if (!bytesOf(stableZipName).equals(bytesOf(zipName))) throw new Error(`${stableZipName} differs from ${zipName}`);

  const meta = JSON.parse(readFileSync(join(outDir, 'release.json'), 'utf8'));
  if (meta.version !== version || meta.sha256 !== sha(bytesOf(zipName))) throw new Error('release.json does not describe the zip in release/: run "node scripts/release.mjs --zip" again');
  meta.assets = assets.map((name) => ({ name, bytes: bytesOf(name).length, sha256: sha(bytesOf(name)) }));
  meta.signed = !!signer;
  delete meta.signingKey;
  delete meta.nextSigningKey;
  if (signer) meta.signingKey = signer.fingerprint;
  // A rotation release: signed with the old key, it brings installed copies the new one.
  if (signer?.rotatesTo) meta.nextSigningKey = signer.rotatesTo;
  const metaText = Buffer.from(`${JSON.stringify(meta, null, 2)}\n`);
  writeFileSync(join(outDir, 'release.json'), metaText);

  const sums = Buffer.from([...assets.map((n) => `${sha(bytesOf(n))}  ${n}\n`), `${sha(metaText)}  release.json\n`].join(''));
  writeFileSync(join(outDir, SUMS), sums);
  rmSync(join(outDir, SIG), { force: true });
  if (signer) writeFileSync(join(outDir, SIG), `${sign(null, sums, signer.key).toString('base64')}\n`);

  // Self-test 3: read back like the updater does: every listed file, then the signature with the public key.
  const text = readFileSync(join(outDir, SUMS), 'utf8');
  const listed = parseChecksums(text);
  if (listed.size !== assets.length + 1) throw new Error(`${SUMS} lists ${listed.size} files, expected ${assets.length + 1}`);
  for (const [name, hash] of listed) {
    if (sha(readFileSync(join(outDir, name))) !== hash) throw new Error(`${SUMS}: ${name} does not match`);
  }
  if (signer && !verifySignature(text, readFileSync(join(outDir, SIG), 'utf8'), signer.publicPem)) throw new Error(`${SIG} does not verify with the public key`);

  for (const n of [...assets, 'release.json']) say(`${n.padEnd(52)} ${kib(statSync(join(outDir, n)).size).padStart(9)}`);
  say(signer ? `${SUMS} + ${SIG} (Ed25519, ${signer.fingerprint}): ${listed.size} files, signature verified with the public key in ${trustedSource}` : `${SUMS} (UNSIGNED): ${listed.size} files`);
  if (signer?.rotatesTo) say(`key rotation: signed with the key installed copies trust; this build carries the new key ${signer.rotatesTo}`);
}

// ── run ─────────────────────────────────────────────────────────────────────
try {
  if (mode === 'check-key') {
    if (!process.env.ZEROG_SIGNING_KEY?.trim()) throw new Error('ZEROG_SIGNING_KEY is not set');
    if (!trustedPem) throw new Error('no public key is configured (keys/update-signing.pub or ZEROG_UPDATE_PUBKEY)');
    // Not null: the key is set and a public key is configured (both checked above).
    const signer = /** @type {Signer} */ (signingKey());
    say(`ZEROG_SIGNING_KEY belongs to the public key in ${trustedSource} (${signer.fingerprint})`);
    if (signer.rotatesTo) say(`key rotation: builds will carry the new key in ${publicSource} (${signer.rotatesTo})`);
  } else {
    // Refuse at once, not after the self-test, when the release could not be signed.
    const signer = mode === 'zip' ? null : signingKey();
    if (mode !== 'zip' && !signer) warnUnsigned();
    if (mode !== 'sums') await buildZip();
    if (mode !== 'zip') await writeSums(signer);
    if (mode !== 'zip' && !signer) warnUnsigned();
  }
} catch (error) {
  console.error(`[release] FAILED: ${/** @type {Error} */ (error).message}`);
  process.exit(1);
}
