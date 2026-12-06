/**
 * Semantic Versioning 2.0.0: parsing and precedence, nothing else.
 * Release tags may carry a leading "v" (v1.2.0); build metadata (+abc) is kept
 * but never affects precedence, as the spec says.
 */
export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  /** Pre-release identifiers: numeric ones as numbers, the rest as strings. Empty for a release. */
  pre: (string | number)[];
  build: string;
  /** The canonical form without "v" and without build metadata. */
  version: string;
}

const NUM = '0|[1-9]\\d*';
const PRE_ID = `(?:${NUM}|\\d*[a-zA-Z-][0-9a-zA-Z-]*)`;
const RE = new RegExp(`^v?(${NUM})\\.(${NUM})\\.(${NUM})(?:-(${PRE_ID}(?:\\.${PRE_ID})*))?(?:\\+([0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*))?$`);

export function parseSemver(input: unknown): SemVer | null {
  if (typeof input !== 'string' || input.length > 128) return null;
  const m = RE.exec(input.trim());
  if (!m) return null;
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  const pre = m[4] ? m[4].split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [];
  const version = `${major}.${minor}.${patch}${m[4] ? `-${m[4]}` : ''}`;
  return { major, minor, patch, pre, build: m[5] ?? '', version };
}

export const isSemver = (input: unknown): boolean => parseSemver(input) !== null;

/** -1, 0 or 1 by SemVer precedence. Throws on a string that is not a version. */
export function compareSemver(a: string | SemVer, b: string | SemVer): -1 | 0 | 1 {
  const x = typeof a === 'string' ? parseSemver(a) : a;
  const y = typeof b === 'string' ? parseSemver(b) : b;
  if (!x || !y) throw new Error(`not a semantic version: ${!x ? String(a) : String(b)}`);
  for (const k of ['major', 'minor', 'patch'] as const) {
    if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  }
  // A version without pre-release identifiers ranks above one with them.
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pn = typeof p === 'number';
    const qn = typeof q === 'number';
    // Numeric identifiers rank below alphanumeric ones.
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

export const isNewer = (candidate: string, current: string): boolean => compareSemver(candidate, current) > 0;

/** 'beta' for any pre-release (beta, rc, alpha…), 'stable' otherwise. */
export function channelOf(version: string | SemVer): 'stable' | 'beta' {
  const v = typeof version === 'string' ? parseSemver(version) : version;
  return v && v.pre.length ? 'beta' : 'stable';
}
