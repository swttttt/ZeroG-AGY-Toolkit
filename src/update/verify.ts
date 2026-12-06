import { createHash, createPublicKey, verify as verifySig } from 'node:crypto';
import { createReadStream } from 'node:fs';

export const sha256 = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex');

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/**
 * Lines of `sha256sum` output ("<hex>  <name>" or "<hex> *<name>"), as published next to each
 * release. Names are compared exactly; anything that is not a checksum line is ignored.
 */
export function parseChecksums(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(\S.*?)\s*$/.exec(line.trim());
    if (m) out.set(m[2]!, m[1]!.toLowerCase());
  }
  return out;
}

/**
 * Ed25519 signature of the checksum file, made by the release workflow with the project's
 * private key. The public key is built into ZeroG; without one, releases are checked by
 * SHA-256 only and the UI says so.
 */
export function verifySignature(message: Buffer | string, signatureBase64: string, publicKeyPem: string): boolean {
  try {
    const key = createPublicKey(publicKeyPem);
    if (key.asymmetricKeyType !== 'ed25519') return false;
    const sig = Buffer.from(signatureBase64.trim(), 'base64');
    if (sig.length !== 64) return false;
    return verifySig(null, Buffer.isBuffer(message) ? message : Buffer.from(message), key, sig);
  } catch {
    return false;
  }
}

/** Constant-shape comparison of two hex digests. */
export const sameDigest = (a: string, b: string): boolean => a.length === 64 && a.toLowerCase() === b.toLowerCase();
