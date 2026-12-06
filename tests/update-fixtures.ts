// Shared by the updater tests: an installed plugin folder and release packages
// built exactly like the real ones (top folder, dist/orbitx, build manifest).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256 } from '../src/update/verify';
import { writeZip, type ZipInput } from '../src/update/zip';

/** An installed plugin folder with the slot layout, as the installer leaves it, plus a data folder. */
export function installed(version: string, extra: Record<string, string> = {}) {
  const home = mkdtempSync(join(tmpdir(), 'zerog-update-'));
  const plugin = join(home, 'plugins', 'orbitx');
  const files: Record<string, string> = {
    'plugin.json': JSON.stringify({ name: 'orbitx', version }),
    'sidecars/hub/sidecar.json': '{"v":1}',
    'sidecars/hub/main.mjs': '// loader 1',
    [`sidecars/hub/app/${version}/server.mjs`]: `// server ${version}`,
    ...extra,
  };
  const manifest: Record<string, string> = {};
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(plugin, rel, '..'), { recursive: true });
    writeFileSync(join(plugin, rel), body);
    manifest[rel] = sha256(body);
  }
  writeFileSync(join(plugin, 'orbitx-manifest.json'), JSON.stringify({ name: 'orbitx', version, layout: 2, files: manifest }));
  const data = join(home, 'data');
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, 'settings.json'), '{"theme":"dark"}');
  return { home, plugin, hub: join(plugin, 'sidecars', 'hub'), data, backups: join(home, 'backups'), updates: join(home, 'updates') };
}

export interface ReleaseZipOptions {
  layout?: number;
  loader?: string;
  extra?: Record<string, string>;
  /** Version written into the build manifest, when it should differ from the release. */
  manifestVersion?: string;
}

/** A release package (zip) as GitHub would serve it. */
export function releaseZip(version: string, opts: ReleaseZipOptions = {}): Buffer {
  const top = `ZeroG-AGY-Toolkit-v${version}`;
  const v = opts.manifestVersion ?? version;
  const plugin: Record<string, string> = {
    'plugin.json': JSON.stringify({ name: 'orbitx', version: v }),
    'sidecars/hub/sidecar.json': '{"v":1}',
    'sidecars/hub/main.mjs': opts.loader ?? '// loader 2',
    [`sidecars/hub/app/${v}/server.mjs`]: `// server ${v}`,
    [`sidecars/hub/app/${v}/ui/index.html`]: `<p>${v}</p>`,
    ...opts.extra,
  };
  const manifest: Record<string, string> = {};
  const files: ZipInput[] = Object.entries(plugin).map(([rel, body]) => {
    manifest[rel] = sha256(body);
    return { path: `${top}/dist/orbitx/${rel}`, data: Buffer.from(body) };
  });
  files.push({ path: `${top}/dist/orbitx/orbitx-manifest.json`, data: Buffer.from(JSON.stringify({ name: 'orbitx', version: v, layout: opts.layout ?? 2, files: manifest })) });
  files.push({ path: `${top}/install.sh`, data: Buffer.from('#!/bin/sh\n'), exec: true });
  return writeZip(files);
}
