// Opens a downloaded release package and returns the plugin it carries, after
// checking every file against the build's own SHA-256 manifest. Files that the
// manifest does not list are refused, so nothing can ride along unnoticed.
import { readFile } from 'node:fs/promises';
import { parseSemver } from './semver.js';
import { sha256 } from './verify.js';
import { readZip, ZipError } from './zip.js';

/** Name of the per-file checksum list every build carries (kept from the plugin's first versions). */
export const BUILD_MANIFEST = 'orbitx-manifest.json';
export const PLUGIN_ID = 'orbitx';

export interface BuildManifest {
  name: string;
  version: string;
  builtAt?: string;
  /** 2: the server lives in sidecars/hub/app/<version>/ behind the boot loader. */
  layout?: number;
  files: Record<string, string>;
}

export interface PluginPackage {
  version: string;
  manifest: BuildManifest;
  /** Plugin-relative path → content, every one checked against the manifest. */
  files: Map<string, Buffer>;
  /** Plugin-relative paths to mark executable on macOS and Linux. */
  executable: Set<string>;
  bytes: number;
}

export function parseManifest(raw: unknown): BuildManifest {
  const m = raw as Partial<BuildManifest> | null;
  if (!m || m.name !== PLUGIN_ID || typeof m.version !== 'string' || !parseSemver(m.version) || !m.files || typeof m.files !== 'object') {
    throw new ZipError('the package has no valid ZeroG build manifest');
  }
  for (const [rel, hash] of Object.entries(m.files)) {
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash) || rel.includes('..') || rel.startsWith('/') || rel.includes('\\')) {
      throw new ZipError(`bad manifest entry: ${rel}`);
    }
  }
  return m as BuildManifest;
}

/** Reads the plugin out of a release zip held in memory. */
export function readPluginPackage(zip: Buffer): PluginPackage {
  const entries = readZip(zip).filter((e) => !e.dir);
  // Every release has one top folder (ZeroG-AGY-Toolkit-vX.Y.Z/); the plugin sits in dist/orbitx under it.
  const tops = new Set(entries.map((e) => e.name.split('/')[0]));
  if (tops.size !== 1) throw new ZipError('unexpected package layout');
  const prefix = `${[...tops][0]}/dist/${PLUGIN_ID}/`;
  const plugin = entries.filter((e) => e.name.startsWith(prefix));
  const manifestEntry = plugin.find((e) => e.name === prefix + BUILD_MANIFEST);
  if (!manifestEntry) throw new ZipError('the package has no ZeroG build manifest');
  let manifest: BuildManifest;
  try {
    manifest = parseManifest(JSON.parse(manifestEntry.read().toString('utf8')));
  } catch (error) {
    throw error instanceof ZipError ? error : new ZipError('the build manifest is not valid JSON');
  }
  const files = new Map<string, Buffer>();
  const executable = new Set<string>();
  let bytes = 0;
  for (const e of plugin) {
    const rel = e.name.slice(prefix.length);
    if (rel === BUILD_MANIFEST) continue;
    const expected = manifest.files[rel];
    if (!expected) throw new ZipError(`file not listed in the build manifest: ${rel}`);
    const data = e.read();
    if (sha256(data) !== expected) throw new ZipError(`checksum mismatch: ${rel}`);
    files.set(rel, data);
    if (e.mode && e.mode & 0o111) executable.add(rel);
    bytes += data.length;
  }
  for (const rel of Object.keys(manifest.files)) {
    if (!files.has(rel)) throw new ZipError(`file missing from the package: ${rel}`);
  }
  files.set(BUILD_MANIFEST, Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
  return { version: parseSemver(manifest.version)!.version, manifest, files, executable, bytes };
}

export async function openPluginPackage(path: string): Promise<PluginPackage> {
  return readPluginPackage(await readFile(path));
}
