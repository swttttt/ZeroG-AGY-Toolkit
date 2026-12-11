// Pins the Homebrew cask (Casks/zerog-agy-toolkit.rb) to one published release: its version, and the
// SHA-256 of ZeroG-AGY-Toolkit-v<version>-universal.zip as that release's SHA256SUMS.txt lists it,
// taken only once the list's Ed25519 signature (SHA256SUMS.txt.sig) verifies with the project's
// public key. Homebrew then refuses any other bytes, so a first install through it is as authentic
// as an in-app update. The list and the signature are read and checked exactly like the in-app
// updater does (src/update/verify.ts), with Node's own modules only: no node_modules needed.
//
// A maintainer runs it after the release workflow has published the version, then commits the
// cask on main (CONTRIBUTING.md, Releases). Betas are not offered through Homebrew.
//
//   node scripts/cask.mjs 0.6.9
import { createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pkg, PRODUCT, root, updateRepo } from './lib.mjs';

export const CASK_FILE = join(root, 'Casks', 'zerog-agy-toolkit.rb');
const SUMS = 'SHA256SUMS.txt';
const SIG = 'SHA256SUMS.txt.sig';
/** Both files are a few hundred bytes; anything far larger is not them. */
const MAX_BYTES = 1024 * 1024;

/** The package the cask installs, named from the cask's own `version` (Ruby interpolation). */
export const caskUrl = (repo = updateRepo) => `https://github.com/${repo}/releases/download/v#{version}/${PRODUCT}-v#{version}-universal.zip`;

/** Lines of `sha256sum` output ("<hex>  <name>" or "<hex> *<name>"), as src/update/verify.ts reads them. */
export function parseChecksums(text) {
  const out = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(\S.*?)\s*$/.exec(line.trim());
    if (m) out.set(m[2], m[1].toLowerCase());
  }
  return out;
}

/** Ed25519 over the exact bytes of the list, signature in base64, as src/update/verify.ts checks it. */
export function verifySignature(message, signatureBase64, publicKeyPem) {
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

/** The cask text with `version` and `sha256` set; refuses a cask whose url does not follow them. */
export function pinCask(text, version, sha256) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`not a stable version: ${version} (betas are not offered through Homebrew)`);
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`not a SHA-256: ${sha256}`);
  if (!text.includes(`url "${caskUrl()}"`)) throw new Error(`the cask must download ${caskUrl()}, so that version and sha256 describe the same file`);
  const out = text.replace(/^([ \t]*)version[ \t].*$/m, `$1version "${version}"`).replace(/^([ \t]*)sha256[ \t].*$/m, `$1sha256 "${sha256}"`);
  if (!out.includes(`version "${version}"`) || !out.includes(`sha256 "${sha256}"`)) throw new Error('the cask has no version or sha256 line to set');
  return out;
}

/** x.y.z against package.json's version (which may be a beta): the cask never runs ahead of the code. */
function aheadOfPackage(version) {
  const parse = (v) => /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(v);
  const a = parse(version);
  const b = parse(pkg.version);
  if (!a || !b) return true;
  for (let i = 1; i <= 3; i++) if (Number(a[i]) !== Number(b[i])) return Number(a[i]) > Number(b[i]);
  return !!b[4];
}

async function fetchSmall(url) {
  const res = await fetch(url, { headers: { 'User-Agent': `${PRODUCT}-cask` }, redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > MAX_BYTES) throw new Error(`${url}: unexpectedly large (${data.length} bytes)`);
  return data;
}

async function main(arg) {
  const version = (arg ?? '').replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('usage: node scripts/cask.mjs <X.Y.Z> (a published stable release)');
  if (aheadOfPackage(version)) throw new Error(`${version} is newer than package.json (${pkg.version})`);
  // While a key rotation runs, releases are signed with the previous key (scripts/release.mjs); the
  // release workflow checks the published signature against the same file.
  const previous = join(root, 'keys', 'update-signing.previous.pub');
  const keyFile = existsSync(previous) ? previous : join(root, 'keys', 'update-signing.pub');
  const publicPem = readFileSync(keyFile, 'utf8');
  const base = `https://github.com/${updateRepo}/releases/download/v${version}`;
  const sums = await fetchSmall(`${base}/${SUMS}`);
  const sig = await fetchSmall(`${base}/${SIG}`);
  if (!verifySignature(sums, sig.toString('utf8'), publicPem)) throw new Error(`${SIG} of v${version} does not verify with ${keyFile}: the cask was left as it was`);
  const zip = `${PRODUCT}-v${version}-universal.zip`;
  const sha256 = parseChecksums(sums.toString('utf8')).get(zip);
  if (!sha256) throw new Error(`${SUMS} of v${version} lists no ${zip}`);
  writeFileSync(CASK_FILE, pinCask(readFileSync(CASK_FILE, 'utf8'), version, sha256));
  console.log(`[cask] ${SUMS} of v${version}: signature verified with ${keyFile}`);
  console.log(`[cask] Casks/zerog-agy-toolkit.rb -> ${version}, sha256 ${sha256} (${zip}); commit it on main`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch((error) => {
    console.error(`[cask] FAILED: ${error.message}`);
    process.exit(1);
  });
}
