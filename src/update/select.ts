// Which release, if any, this installation should move to, and which files of
// it to download. Pure functions: everything here is decided from the release
// list, the running version, the channel and the platform.
import type { ReleaseAsset, ReleaseInfo } from './github.js';
import { channelOf, compareSemver, parseSemver } from './semver.js';

export type UpdateChannel = 'stable' | 'beta';
export type Importance = 'normal' | 'important' | 'critical';

export const PRODUCT = 'ZeroG-AGY-Toolkit';
export const CHECKSUMS_FILE = 'SHA256SUMS.txt';
export const SIGNATURE_FILE = 'SHA256SUMS.txt.sig';

/** Release package names: ZeroG-AGY-Toolkit-v1.2.0-universal.zip, or -Windows-x64.zip and friends. */
export const PLATFORM_LABEL: Partial<Record<NodeJS.Platform, string>> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };

export function packageName(version: string, target = 'universal'): string {
  return `${PRODUCT}-v${version}-${target}.zip`;
}

export interface Candidate {
  release: ReleaseInfo;
  /** The package for this computer, or null when the release has none. */
  asset: ReleaseAsset | null;
  checksums: ReleaseAsset | null;
  signature: ReleaseAsset | null;
  channel: UpdateChannel;
  importance: Importance;
}

/** A release is beta when GitHub marks it pre-release or its version has a pre-release part. */
export const releaseChannel = (r: ReleaseInfo): UpdateChannel => (r.prerelease || channelOf(r.version) === 'beta' ? 'beta' : 'stable');

/**
 * Importance comes from the release notes: a line `Importance: critical` (or important), or a
 * [security] tag in the title. Anything else is a normal update.
 */
export function importanceOf(r: ReleaseInfo): Importance {
  const text = `${r.name}\n${r.notes}`;
  const m = /^\s*(?:importance|severity)\s*[:：]\s*(critical|important|normal)\b/im.exec(text);
  if (m) return m[1]!.toLowerCase() as Importance;
  if (/\[security\]/i.test(r.name)) return 'critical';
  return 'normal';
}

export function pickAsset(r: ReleaseInfo, platform: NodeJS.Platform, arch: string): ReleaseAsset | null {
  const label = PLATFORM_LABEL[platform];
  const names = [...(label ? [packageName(r.version, `${label}-${arch}`)] : []), packageName(r.version, 'universal')];
  for (const name of names) {
    const hit = r.assets.find((a) => a.name === name);
    if (hit) return hit;
  }
  return null;
}

export interface SelectOptions {
  current: string;
  channel: UpdateChannel;
  platform: NodeJS.Platform;
  arch: string;
  /** Versions the user chose to skip. */
  skipped?: readonly string[];
}

/**
 * The newest release above the running version on the user's channel. Stable users never see a
 * pre-release; beta users see both. An older or equal version is never an update.
 */
export function selectUpdate(releases: readonly ReleaseInfo[], opts: SelectOptions): Candidate | null {
  const current = parseSemver(opts.current);
  if (!current) return null;
  const eligible = releases
    .filter((r) => parseSemver(r.version) && compareSemver(r.version, current) > 0)
    .filter((r) => opts.channel === 'beta' || releaseChannel(r) === 'stable')
    .filter((r) => !opts.skipped?.includes(r.version))
    .sort((a, b) => compareSemver(b.version, a.version));
  const release = eligible[0];
  if (!release) return null;
  const find = (name: string) => release.assets.find((a) => a.name === name) ?? null;
  const asset = pickAsset(release, opts.platform, opts.arch);
  return {
    release,
    asset,
    checksums: find(CHECKSUMS_FILE) ?? (asset ? find(`${asset.name}.sha256`) : null),
    signature: find(SIGNATURE_FILE),
    channel: releaseChannel(release),
    importance: importanceOf(release),
  };
}
