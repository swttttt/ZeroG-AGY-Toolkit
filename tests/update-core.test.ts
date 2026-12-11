// The updater's building blocks: versions, the release feed, choosing a release,
// downloading, the package format and its checks. No network: GitHub is a fake
// fetch, downloads come from a loopback server.
import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { download, DownloadError, isAllowedDownloadUrl, type DownloadProgress } from '../src/update/download';
import { fetchReleases, FeedError, isAllowedApiBase, isRepoSlug, type ReleaseInfo } from '../src/update/github';
import { readPluginPackage } from '../src/update/package';
import { importanceOf, packageName, pickAsset, selectUpdate } from '../src/update/select';
import { channelOf, compareSemver, isNewer, parseSemver } from '../src/update/semver';
import { parseChecksums, sha256, verifySignature } from '../src/update/verify';
import { isSafeEntryName, readZip, writeZip, ZipError } from '../src/update/zip';

describe('semver', () => {
  it('parses tags with and without "v", and rejects anything else', () => {
    expect(parseSemver('v1.2.3')).toMatchObject({ major: 1, minor: 2, patch: 3, pre: [], version: '1.2.3' });
    expect(parseSemver('1.2.3-beta.2+build.7')).toMatchObject({ pre: ['beta', 2], build: 'build.7', version: '1.2.3-beta.2' });
    for (const bad of ['1.2', '01.2.3', '1.2.3-', '1.2.3-01', 'latest', '', ' v', 'v1.2.3.4', 42]) expect(parseSemver(bad)).toBeNull();
  });

  it('orders by SemVer 2.0 precedence', () => {
    const sorted = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.1.0', '2.0.0'];
    for (let i = 1; i < sorted.length; i++) expect(compareSemver(sorted[i - 1]!, sorted[i]!), `${sorted[i - 1]} < ${sorted[i]}`).toBe(-1);
    expect(compareSemver('1.0.0+a', '1.0.0+b')).toBe(0);
    expect(isNewer('1.10.0', '1.9.9')).toBe(true);
    expect(isNewer('1.0.0-rc.1', '1.0.0')).toBe(false);
    expect(() => compareSemver('x', '1.0.0')).toThrow();
  });

  it('puts pre-releases on the beta channel', () => {
    expect(channelOf('1.2.0')).toBe('stable');
    expect(channelOf('1.2.0-rc.1')).toBe('beta');
  });
});

// ── release feed ────────────────────────────────────────────────────────────

const ghRelease = (tag: string, extra: Partial<Record<string, unknown>> = {}) => ({
  tag_name: tag,
  name: `ZeroG ${tag}`,
  body: 'notes',
  draft: false,
  prerelease: false,
  published_at: '2026-11-01T00:00:00Z',
  html_url: `https://github.com/o/r/releases/tag/${tag}`,
  assets: [
    { name: packageName(tag.replace(/^v/, '')), size: 100, browser_download_url: `https://github.com/o/r/releases/download/${tag}/${packageName(tag.replace(/^v/, ''))}`, state: 'uploaded' },
    { name: 'SHA256SUMS.txt', size: 10, browser_download_url: `https://github.com/o/r/releases/download/${tag}/SHA256SUMS.txt` },
  ],
  ...extra,
});

function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: (init.headers ?? {}) as Record<string, string> });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('release feed', () => {
  it('accepts only owner/repo slugs and the official API (or a loopback test feed)', () => {
    expect(isRepoSlug('owner/ZeroG-AGY-Toolkit')).toBe(true);
    for (const bad of ['owner', 'owner/', '/repo', 'a/b/c', 'own er/repo', 'owner/..', '-x/repo']) expect(isRepoSlug(bad)).toBe(false);
    expect(isAllowedApiBase('https://api.github.com')).toBe(true);
    expect(isAllowedApiBase('http://127.0.0.1:8080')).toBe(true);
    expect(isAllowedApiBase('http://api.github.com')).toBe(false);
    expect(isAllowedApiBase('https://api.github.com.evil.example')).toBe(false);
    expect(isAllowedApiBase('https://mirror.example.com')).toBe(false);
  });

  it('reads formal releases, skipping drafts, odd tags and assets still uploading', async () => {
    const { impl, calls } = fakeFetch(
      () =>
        new Response(
          JSON.stringify([
            ghRelease('v1.2.0'),
            ghRelease('v1.3.0', { draft: true }),
            ghRelease('nightly'),
            ghRelease('v1.2.1-beta.1', { prerelease: true, assets: [{ name: 'x.zip', size: 1, browser_download_url: 'https://github.com/x.zip', state: 'new' }] }),
          ]),
          { status: 200, headers: { etag: '"abc"' } },
        ),
    );
    const res = await fetchReleases({ repo: 'o/r', fetchImpl: impl });
    expect(calls[0]!.url).toBe('https://api.github.com/repos/o/r/releases?per_page=30');
    expect(calls[0]!.headers['User-Agent']).toBe('ZeroG-AGY-Toolkit-Updater');
    expect(res.releases.map((r) => r.version)).toEqual(['1.2.0', '1.2.1-beta.1']);
    expect(res.releases[1]!.assets).toEqual([]);
    expect(res.cache.etag).toBe('"abc"');
  });

  it('asks with If-None-Match and reuses the cached list on 304', async () => {
    const cached: ReleaseInfo[] = [{ tag: 'v1.0.0', version: '1.0.0', name: 'v1.0.0', notes: '', prerelease: false, publishedAt: null, htmlUrl: 'https://github.com/o/r', assets: [] }];
    const { impl, calls } = fakeFetch(() => new Response(null, { status: 304 }));
    const res = await fetchReleases({ repo: 'o/r', fetchImpl: impl }, { etag: '"abc"', releases: cached });
    expect(calls[0]!.headers['If-None-Match']).toBe('"abc"');
    expect(res).toMatchObject({ notModified: true, releases: cached });
  });

  it('reports rate limits with the time to retry, and other failures by kind', async () => {
    const reset = Math.floor(Date.now() / 1000) + 600;
    const limited = fakeFetch(() => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } }));
    await expect(fetchReleases({ repo: 'o/r', fetchImpl: limited.impl })).rejects.toMatchObject({ code: 'rate_limited', retryAt: reset * 1000 });
    const missing = fakeFetch(() => new Response('{}', { status: 404 }));
    await expect(fetchReleases({ repo: 'o/r', fetchImpl: missing.impl })).rejects.toMatchObject({ code: 'not_found' });
    const offline = fakeFetch(() => Promise.reject(new TypeError('fetch failed')));
    await expect(fetchReleases({ repo: 'o/r', fetchImpl: offline.impl })).rejects.toMatchObject({ code: 'offline' });
    const garbage = fakeFetch(() => new Response('{"not":"a list"}', { status: 200 }));
    await expect(fetchReleases({ repo: 'o/r', fetchImpl: garbage.impl })).rejects.toMatchObject({ code: 'bad_response' });
    await expect(fetchReleases({ repo: 'o/r', apiBase: 'https://mirror.example.com', fetchImpl: missing.impl })).rejects.toBeInstanceOf(FeedError);
  });
});

// ── choosing a release ──────────────────────────────────────────────────────

const rel = (version: string, opts: { prerelease?: boolean; assets?: string[]; name?: string; notes?: string } = {}): ReleaseInfo => ({
  tag: `v${version}`,
  version,
  name: opts.name ?? `v${version}`,
  notes: opts.notes ?? '',
  prerelease: opts.prerelease ?? false,
  publishedAt: null,
  htmlUrl: `https://github.com/o/r/releases/tag/v${version}`,
  assets: (opts.assets ?? [packageName(version), 'SHA256SUMS.txt']).map((name) => ({ name, size: 1, url: `https://github.com/o/r/releases/download/v${version}/${name}` })),
});

describe('choosing an update', () => {
  const base = { platform: 'win32' as const, arch: 'x64' };
  const feed = [rel('1.0.0'), rel('1.1.0'), rel('1.2.0-beta.1', { prerelease: true }), rel('0.9.0')];

  it('offers stable users only formal releases, beta users both', () => {
    expect(selectUpdate(feed, { ...base, current: '1.0.0', channel: 'stable' })?.release.version).toBe('1.1.0');
    expect(selectUpdate(feed, { ...base, current: '1.0.0', channel: 'beta' })?.release.version).toBe('1.2.0-beta.1');
    // A pre-release version is beta even if GitHub's flag was forgotten.
    expect(selectUpdate([rel('2.0.0-rc.1')], { ...base, current: '1.0.0', channel: 'stable' })).toBeNull();
  });

  it('never offers the same or an older version, nor a skipped one', () => {
    expect(selectUpdate(feed, { ...base, current: '1.1.0', channel: 'stable' })).toBeNull();
    expect(selectUpdate(feed, { ...base, current: '2.0.0', channel: 'beta' })).toBeNull();
    expect(selectUpdate(feed, { ...base, current: '1.0.0', channel: 'stable', skipped: ['1.1.0'] })).toBeNull();
    expect(selectUpdate(feed, { ...base, current: 'not-a-version', channel: 'stable' })).toBeNull();
  });

  it('prefers a package for this system, falls back to the universal one', () => {
    const r = rel('1.1.0', { assets: [packageName('1.1.0'), packageName('1.1.0', 'Windows-x64'), packageName('1.1.0', 'Linux-arm64')] });
    expect(pickAsset(r, 'win32', 'x64')?.name).toBe('ZeroG-AGY-Toolkit-v1.1.0-Windows-x64.zip');
    expect(pickAsset(r, 'linux', 'x64')?.name).toBe('ZeroG-AGY-Toolkit-v1.1.0-universal.zip');
    expect(pickAsset(r, 'linux', 'arm64')?.name).toBe('ZeroG-AGY-Toolkit-v1.1.0-Linux-arm64.zip');
    const none = selectUpdate([rel('1.1.0', { assets: ['source.zip'] })], { ...base, current: '1.0.0', channel: 'stable' });
    expect(none).toMatchObject({ asset: null, checksums: null });
  });

  it('reads the importance from the release notes or a [security] title', () => {
    expect(importanceOf(rel('1.1.0', { notes: 'Fixes\nImportance: critical\n' }))).toBe('critical');
    expect(importanceOf(rel('1.1.0', { notes: 'severity: important' }))).toBe('important');
    expect(importanceOf(rel('1.1.0', { name: 'v1.1.0 [security]' }))).toBe('critical');
    expect(importanceOf(rel('1.1.0'))).toBe('normal');
  });
});

// ── checksums and signatures ────────────────────────────────────────────────

describe('integrity checks', () => {
  it('reads sha256sum output', () => {
    const a = 'a'.repeat(64);
    const b = 'B'.repeat(64);
    const sums = parseChecksums(`${a}  ZeroG.zip\r\n${b} *release.json\n# comment\nnot a line\n`);
    expect(sums.get('ZeroG.zip')).toBe(a);
    expect(sums.get('release.json')).toBe('b'.repeat(64));
    expect(sums.size).toBe(2);
  });

  it('accepts an Ed25519 signature only from the matching key', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const msg = Buffer.from('checksums');
    const sig = sign(null, msg, privateKey).toString('base64');
    expect(verifySignature(msg, sig, pem)).toBe(true);
    expect(verifySignature(Buffer.from('checksumz'), sig, pem)).toBe(false);
    expect(verifySignature(msg, sig, other)).toBe(false);
    expect(verifySignature(msg, 'garbage', pem)).toBe(false);
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ type: 'spki', format: 'pem' }).toString();
    expect(verifySignature(msg, sig, rsa)).toBe(false);
  });
});

// ── zip ─────────────────────────────────────────────────────────────────────

/** Swaps a name inside a zip (same length) to build archives writeZip itself refuses to make. */
const rename = (zip: Buffer, from: string, to: string): Buffer => {
  expect(from.length).toBe(to.length);
  const out = Buffer.from(zip);
  let at = out.indexOf(from);
  while (at >= 0) {
    out.write(to, at, 'utf8');
    at = out.indexOf(from, at + 1);
  }
  return out;
};

describe('zip', () => {
  it('round-trips files, modes and UTF-8 names', () => {
    const zip = writeZip([
      { path: 'top/a.txt', data: Buffer.from('hello') },
      { path: 'top/bin/run.sh', data: Buffer.from('#!/bin/sh\n'), exec: true },
      { path: 'top/文档.md', data: Buffer.from('中文') },
    ]);
    const entries = readZip(zip);
    expect(entries.map((e) => e.name)).toEqual(['top/a.txt', 'top/bin/run.sh', 'top/文档.md']);
    expect(entries[0]!.read().toString()).toBe('hello');
    expect(entries[1]!.mode).toBe(0o755);
    expect(entries[2]!.read().toString()).toBe('中文');
  });

  it('refuses paths that would leave the target folder (zip slip)', () => {
    for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:/x', 'a\\b', 'a/./b', 'con:x', 'trailing.', '']) expect(isSafeEntryName(bad), bad).toBe(false);
    expect(() => writeZip([{ path: '../evil.txt', data: Buffer.from('x') }])).toThrow(ZipError);
    const crafted = rename(writeZip([{ path: 'aa/evil.txt', data: Buffer.from('x') }]), 'aa/evil.txt', '../evil.txt');
    expect(() => readZip(crafted)).toThrow(/unsafe path/);
  });

  it('refuses Windows device names, with or without an extension, in any part of the path', () => {
    for (const bad of ['CON', 'con', 'top/PRN', 'AUX/x.js', 'nul.txt', 'top/NUL.tar.gz', 'com1', 'COM9.log', 'lpt1', 'LPT3.txt', 'com0', 'COM¹.txt', 'lpt²', 'conin$', 'CONOUT$.x', 'nul .txt', 'con.', 'aux ']) {
      expect(isSafeEntryName(bad), bad).toBe(false);
    }
    // Only the device name itself: longer names that start the same are ordinary files.
    for (const good of ['console.log', 'top/connect.js', 'auxiliary/x', 'nullable.ts', 'com10', 'lpt10.txt', 'comet.js', 'top/a.con', 'x.nul']) expect(isSafeEntryName(good), good).toBe(true);
    expect(() => writeZip([{ path: 'top/nul.txt', data: Buffer.from('x') }])).toThrow(ZipError);
    const crafted = rename(writeZip([{ path: 'top/abc.js', data: Buffer.from('x') }]), 'top/abc.js', 'top/AUX.js');
    expect(() => readZip(crafted)).toThrow(/unsafe path/);
  });

  it('treats names that differ only in case or Unicode composition as the same file', () => {
    // "é" composed (U+00E9) and decomposed (e + U+0301): two names in the zip, one file on macOS.
    const composed = 'top/café.txt';
    const decomposed = 'top/café.txt';
    const pair = (a: string, b: string) => writeZip([{ path: a, data: Buffer.from('1') }, { path: b, data: Buffer.from('2') }]);
    expect(() => readZip(pair(composed, decomposed))).toThrow(/duplicate entry/);
    expect(() => readZip(pair('top/CAFÉ.txt', decomposed))).toThrow(/duplicate entry/);
    // Different names stay different.
    expect(readZip(pair(composed, 'top/cafe.txt'))).toHaveLength(2);
  });

  it('refuses archive bombs, duplicates, corrupt data and non-zips', () => {
    const bomb = writeZip([{ path: 'zeros.bin', data: Buffer.alloc(4 * 1024 * 1024) }]);
    expect(() => readZip(bomb)).toThrow(/compression ratio/);
    expect(() => readZip(writeZip([{ path: 'big.txt', data: Buffer.from('x'.repeat(2000)) }]), { maxEntries: 10, maxEntryBytes: 1000, maxTotalBytes: 10_000, maxRatio: 1e9 })).toThrow(/too large/);
    const dupe = rename(writeZip([{ path: 'A.txt', data: Buffer.from('1') }, { path: 'b.txt', data: Buffer.from('2') }]), 'b.txt', 'a.txt');
    expect(() => readZip(dupe)).toThrow(/duplicate/);
    const zip = writeZip([{ path: 'a.txt', data: Buffer.from('hello world, hello world') }]);
    const corrupt = Buffer.from(zip);
    corrupt[35] = corrupt[35]! ^ 0xff; // inside the deflated data
    expect(() => readZip(corrupt)[0]!.read()).toThrow(ZipError);
    expect(() => readZip(Buffer.from('not a zip at all, not at all, really not'))).toThrow(/not a zip/);
  });
});

// ── the package ─────────────────────────────────────────────────────────────

function buildPackage(version: string, tweak?: (files: { path: string; data: Buffer }[], manifest: Record<string, string>) => void) {
  const top = `ZeroG-AGY-Toolkit-v${version}`;
  const plugin: Record<string, string> = {
    'plugin.json': JSON.stringify({ name: 'zerog', version }),
    'sidecars/hub/main.mjs': '// loader',
    [`sidecars/hub/app/${version}/server.mjs`]: `// ${version}`,
  };
  const manifest: Record<string, string> = {};
  const files = Object.entries(plugin).map(([rel, body]) => {
    manifest[rel] = sha256(body);
    return { path: `${top}/dist/zerog/${rel}`, data: Buffer.from(body) };
  });
  tweak?.(files, manifest);
  files.push({ path: `${top}/dist/zerog/zerog-manifest.json`, data: Buffer.from(JSON.stringify({ name: 'zerog', version, layout: 2, files: manifest })) });
  files.push({ path: `${top}/install.sh`, data: Buffer.from('#!/bin/sh') });
  return writeZip(files);
}

describe('release package', () => {
  it('returns the plugin with every file checked against the build manifest', () => {
    const pkg = readPluginPackage(buildPackage('1.2.0'));
    expect(pkg.version).toBe('1.2.0');
    expect([...pkg.files.keys()].sort()).toEqual(['plugin.json', 'sidecars/hub/app/1.2.0/server.mjs', 'sidecars/hub/main.mjs', 'zerog-manifest.json']);
  });

  it('refuses tampered, extra or missing files', () => {
    expect(() => readPluginPackage(buildPackage('1.2.0', (files) => (files[1]!.data = Buffer.from('// evil'))))).toThrow(/checksum mismatch/);
    expect(() => readPluginPackage(buildPackage('1.2.0', (files) => files.push({ path: 'ZeroG-AGY-Toolkit-v1.2.0/dist/zerog/extra.js', data: Buffer.from('x') })))).toThrow(/not listed/);
    expect(() => readPluginPackage(buildPackage('1.2.0', (_f, m) => (m['missing.js'] = sha256('x'))))).toThrow(/missing/);
    expect(() => readPluginPackage(buildPackage('1.2.0', (_f, m) => (m['../escape.js'] = sha256('x'))))).toThrow(/bad manifest entry/);
    expect(() => readPluginPackage(writeZip([{ path: 'a/x', data: Buffer.from('1') }, { path: 'b/y', data: Buffer.from('2') }]))).toThrow(/layout/);
  });
});

// ── downloads ───────────────────────────────────────────────────────────────

describe('download', () => {
  const body = Buffer.alloc(300_000, 7);
  for (let i = 0; i < body.length; i++) body[i] = i % 251;
  let server: Server;
  let base = '';
  let lastRange: string | undefined;

  beforeAll(async () => {
    server = createServer((req, res) => {
      lastRange = req.headers.range;
      if (req.url === '/redirect-out') {
        res.writeHead(302, { location: 'https://evil.example.com/pkg.zip' });
        return res.end();
      }
      if (req.url === '/redirect-in') {
        res.writeHead(302, { location: '/pkg.zip' });
        return res.end();
      }
      if (req.url === '/pkg.zip') {
        const m = /^bytes=(\d+)-$/.exec(req.headers.range ?? '');
        if (m) {
          const from = Number(m[1]);
          res.writeHead(206, { 'content-length': body.length - from, 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` });
          return res.end(body.subarray(from));
        }
        res.writeHead(200, { 'content-length': body.length });
        return res.end(body);
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('allows only https to GitHub hosts, loopback only for the test feed', () => {
    expect(isAllowedDownloadUrl('https://github.com/o/r/releases/download/v1/x.zip')).toBe(true);
    expect(isAllowedDownloadUrl('https://objects.githubusercontent.com/x')).toBe(true);
    expect(isAllowedDownloadUrl('http://github.com/x')).toBe(false);
    expect(isAllowedDownloadUrl('https://user:pw@github.com/x')).toBe(false);
    expect(isAllowedDownloadUrl('https://github.com.evil.example/x')).toBe(false);
    expect(isAllowedDownloadUrl(`${base}/pkg.zip`)).toBe(false);
    expect(isAllowedDownloadUrl(`${base}/pkg.zip`, true)).toBe(true);
  });

  it('downloads with real progress and renames only when complete', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-dl-'));
    const dest = join(dir, 'pkg.zip');
    const seen: DownloadProgress[] = [];
    const res = await download({ url: `${base}/redirect-in`, dest, expectedSize: body.length, allowLoopback: true, onProgress: (p) => seen.push(p) });
    expect(res).toEqual({ bytes: body.length, resumed: false });
    expect(readFileSync(dest).equals(body)).toBe(true);
    expect(existsSync(`${dest}.part`)).toBe(false);
    const last = seen.at(-1)!;
    expect(last).toMatchObject({ bytes: body.length, total: body.length });
  });

  it('continues an interrupted download with a range request', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-dl-'));
    const dest = join(dir, 'pkg.zip');
    writeFileSync(`${dest}.part`, body.subarray(0, 120_000));
    const res = await download({ url: `${base}/pkg.zip`, dest, expectedSize: body.length, allowLoopback: true });
    expect(lastRange).toBe('bytes=120000-');
    expect(res).toEqual({ bytes: body.length, resumed: true });
    expect(readFileSync(dest).equals(body)).toBe(true);
  });

  it('refuses redirects away from GitHub, wrong sizes and oversized files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-dl-'));
    await expect(download({ url: `${base}/redirect-out`, dest: join(dir, 'a.zip'), allowLoopback: true })).rejects.toMatchObject({ code: 'blocked_host' });
    await expect(download({ url: `${base}/pkg.zip`, dest: join(dir, 'b.zip'), expectedSize: 10, allowLoopback: true })).rejects.toMatchObject({ code: 'size_mismatch' });
    expect(existsSync(join(dir, 'b.zip'))).toBe(false);
    expect(existsSync(join(dir, 'b.zip.part'))).toBe(false);
    await expect(download({ url: `${base}/pkg.zip`, dest: join(dir, 'c.zip'), maxBytes: 1000, allowLoopback: true })).rejects.toBeInstanceOf(DownloadError);
    await expect(download({ url: `${base}/missing`, dest: join(dir, 'd.zip'), allowLoopback: true })).rejects.toMatchObject({ code: 'http' });
    await expect(download({ url: 'https://example.com/pkg.zip', dest: join(dir, 'e.zip') })).rejects.toMatchObject({ code: 'blocked_host' });
  });

  it('can be cancelled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-dl-'));
    const ctl = new AbortController();
    ctl.abort();
    await expect(download({ url: `${base}/pkg.zip`, dest: join(dir, 'x.zip'), allowLoopback: true, signal: ctl.signal })).rejects.toMatchObject({ code: 'aborted' });
  });
});
