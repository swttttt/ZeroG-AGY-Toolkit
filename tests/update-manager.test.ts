// The update manager end to end, with GitHub replaced by a fake fetch: checking,
// notifying once, downloading with checks, installing next to the running
// version, confirming after the restart, and every way it can go back.
import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PlatformAdapter, RestartResult } from '../src/platform/adapter';
import type { Logger } from '../src/server/logger';
import { DEFAULT_UPDATE_SETTINGS, type UpdatePhase, type UpdateRelease, type UpdateSettings } from '../src/shared/update';
import { UpdateHistory } from '../src/update/history';
import { UpdateManager, type UpdateManagerOptions } from '../src/update/manager';
import { packageName } from '../src/update/select';
import { chooseSlot, readPointer } from '../src/update/slots';
import { sha256 } from '../src/update/verify';
import { installed, releaseZip } from './update-fixtures';

const REPO = 'zerog-test/ZeroG-AGY-Toolkit';
const API = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
const dl = (tag: string, name: string) => `https://github.com/${REPO}/releases/download/${tag}/${name}`;
const log: Logger = { debug() {}, info() {}, warn() {}, error() {}, recent: () => [] };

interface Published {
  version: string;
  prerelease?: boolean;
  zip?: Buffer;
  /** Override the checksum line for the package. */
  checksum?: string;
  /** Sign SHA256SUMS.txt with this key. */
  signWith?: import('node:crypto').KeyObject;
  draft?: boolean;
  /** Publish a release.json bringing these translated leads. */
  highlights?: Record<string, string[]>;
}

/** A fake GitHub: the releases API plus the release download URLs. */
function github(published: Published[]) {
  const files = new Map<string, Buffer>();
  const hits = new Map<string, number>();
  let fail: ((url: string) => Response | Promise<Response>) | null = null;
  const list = published.map((p) => {
    const tag = `v${p.version}`;
    const zip = p.zip ?? releaseZip(p.version);
    const name = packageName(p.version);
    const sums = `${p.checksum ?? sha256(zip)}  ${name}\n`;
    files.set(dl(tag, name), zip);
    files.set(dl(tag, 'SHA256SUMS.txt'), Buffer.from(sums));
    const assets = [
      { name, size: zip.length, browser_download_url: dl(tag, name), state: 'uploaded' },
      { name: 'SHA256SUMS.txt', size: sums.length, browser_download_url: dl(tag, 'SHA256SUMS.txt'), state: 'uploaded' },
    ];
    if (p.highlights) {
      const meta = Buffer.from(JSON.stringify({ name: 'ZeroG-AGY-Toolkit', version: p.version, highlights: p.highlights }));
      files.set(dl(tag, 'release.json'), meta);
      assets.push({ name: 'release.json', size: meta.length, browser_download_url: dl(tag, 'release.json'), state: 'uploaded' });
    }
    if (p.signWith) {
      const sig = Buffer.from(`${sign(null, Buffer.from(sums), p.signWith).toString('base64')}\n`);
      files.set(dl(tag, 'SHA256SUMS.txt.sig'), sig);
      assets.push({ name: 'SHA256SUMS.txt.sig', size: sig.length, browser_download_url: dl(tag, 'SHA256SUMS.txt.sig'), state: 'uploaded' });
    }
    return { tag_name: tag, name: `ZeroG-AGY-Toolkit ${tag}`, body: `## ${tag}\n- changes`, draft: !!p.draft, prerelease: !!p.prerelease, published_at: '2026-12-01T00:00:00Z', html_url: `https://github.com/${REPO}/releases/tag/${tag}`, assets };
  });
  const impl = (async (url: string, init: RequestInit = {}) => {
    hits.set(url, (hits.get(url) ?? 0) + 1);
    if (fail) return fail(url);
    if (url === API) {
      const headers = (init.headers ?? {}) as Record<string, string>;
      if (headers['If-None-Match'] === '"v1"') return new Response(null, { status: 304 });
      return new Response(JSON.stringify(list), { status: 200, headers: { etag: '"v1"' } });
    }
    const body = files.get(url);
    return body ? new Response(new Uint8Array(body), { status: 200 }) : new Response('not found', { status: 404 });
  }) as unknown as typeof fetch;
  return {
    impl,
    hits,
    failWith(f: typeof fail) {
      fail = f;
    },
  };
}

function setup(o: { version: string; feed: ReturnType<typeof github>; settings?: Partial<UpdateSettings>; publicKey?: string | null; dir?: ReturnType<typeof installed>; extra?: Partial<UpdateManagerOptions>; clock?: { t: number } }) {
  const p = o.dir ?? installed(o.version);
  let settings: UpdateSettings = { ...DEFAULT_UPDATE_SETTINGS, ...o.settings };
  const restarts: string[] = [];
  const notified: UpdateRelease[] = [];
  const adapter: PlatformAdapter = {
    info: { os: 'windows', platform: 'win32', arch: 'x64', osRelease: '10.0.26200', node: process.versions.node, label: 'Windows 11 · x64', support: 'verified' },
    getInstallPath: () => p.plugin,
    getDataPath: () => p.data,
    getBackupPath: () => p.backups,
    getUpdatePath: () => p.updates,
    freeBytes: async () => 50 * 1024 ** 3,
    restartService: async (): Promise<RestartResult> => {
      restarts.push(readPointer(p.hub)?.version ?? 'none');
      return { via: 'host', ok: true };
    },
  };
  const m = new UpdateManager({
    version: o.version,
    repo: REPO,
    publicKey: o.publicKey ?? null,
    dataDir: p.data,
    adapter,
    settings: () => settings,
    log,
    hubDir: p.hub,
    history: new UpdateHistory(p.data),
    fetchImpl: o.feed.impl,
    settleMs: 0,
    selfCheck: async () => {},
    onAvailable: (r) => notified.push(r),
    ...(o.clock ? { now: () => new Date(o.clock!.t) } : {}),
    ...o.extra,
  });
  return {
    p,
    m,
    restarts,
    notified,
    setSettings(next: Partial<UpdateSettings>) {
      settings = { ...settings, ...next };
    },
  };
}

const BUSY: UpdatePhase[] = ['checking', 'downloading', 'verifying', 'backing-up', 'applying', 'validating', 'reloading', 'rolling-back'];
async function settled(m: UpdateManager): Promise<void> {
  const until = Date.now() + 15_000;
  // A job may start a tick later than the call that queued it, and may do I/O before it reports a busy phase:
  // wait for the job itself as well, so a slow machine cannot end the wait early.
  await new Promise((r) => setTimeout(r, 20));
  const pending = () => (m as unknown as { job: Promise<unknown> | null }).job !== null;
  while (BUSY.includes(m.status().phase) || pending()) {
    if (Date.now() > until) throw new Error(`still ${m.status().phase}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('checking for updates', () => {
  it('finds the newest formal release, notifies once per version, and uses the cache when nothing changed', async () => {
    const feed = github([{ version: '1.0.0' }, { version: '1.1.0' }, { version: '1.2.0-beta.1', prerelease: true }, { version: '1.3.0', draft: true }]);
    const { m, notified } = setup({ version: '1.0.0', feed });
    await m.load();
    const st = await m.check(true);
    expect(st.phase).toBe('available');
    expect(st.available).toMatchObject({ version: '1.1.0', channel: 'stable', installable: true, checksum: true, signed: false, asset: 'ZeroG-AGY-Toolkit-v1.1.0-universal.zip' });
    await m.check(false);
    expect(notified.map((r) => r.version)).toEqual(['1.1.0']);
    expect(feed.hits.get(API)).toBe(2);
  });

  it('offers pre-releases on the beta channel only', async () => {
    const feed = github([{ version: '1.1.0' }, { version: '1.2.0-beta.1', prerelease: true }]);
    const env = setup({ version: '1.0.0', feed, settings: { channel: 'beta' } });
    await env.m.load();
    expect((await env.m.check(true)).available?.version).toBe('1.2.0-beta.1');
    env.setSettings({ channel: 'stable' });
    expect((await env.m.check(true)).available?.version).toBe('1.1.0');
  });

  it('reports "up to date" and never offers an older version', async () => {
    const feed = github([{ version: '0.9.0' }, { version: '1.0.0' }]);
    const { m } = setup({ version: '1.0.0', feed });
    await m.load();
    expect(await m.check(true)).toMatchObject({ phase: 'up-to-date', available: null });
  });

  it('backs off quietly after failures and respects GitHub rate limits', async () => {
    const clock = { t: Date.parse('2026-12-06T12:00:00Z') };
    const feed = github([]);
    const { m } = setup({ version: '1.0.0', feed, clock });
    await m.load();
    feed.failWith(() => Promise.reject(new TypeError('fetch failed')));
    let st = await m.check(false);
    expect(st.lastCheckError?.code).toBe('offline');
    expect(Date.parse(st.nextCheckAt!) - clock.t).toBe(5 * 60_000);
    st = await m.check(false);
    expect(Date.parse(st.nextCheckAt!) - clock.t).toBe(10 * 60_000);
    const reset = Math.floor(clock.t / 1000) + 3600;
    feed.failWith(() => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } }));
    st = await m.check(false);
    expect(st.lastCheckError?.code).toBe('rate_limited');
    expect(Date.parse(st.nextCheckAt!)).toBe(reset * 1000);
    feed.failWith(null);
    st = await m.check(true);
    expect(st.lastCheckError).toBeNull();
  });

  it('remembers skipped versions, until the user checks by hand', async () => {
    const feed = github([{ version: '1.1.0' }]);
    const { m } = setup({ version: '1.0.0', feed });
    await m.load();
    await m.check(true);
    expect(m.skip('1.1.0').available).toBeNull();
    expect((await m.check(false)).available).toBeNull();
    expect((await m.check(true)).available?.version).toBe('1.1.0');
  });

  it('gives Antigravity’s title bar the version found, except while it is put off or skipped', async () => {
    const clock = { t: Date.parse('2026-12-06T12:00:00Z') };
    const feed = github([{ version: '1.1.0' }]);
    const { m } = setup({ version: '1.0.0', feed, clock });
    await m.load();
    expect(m.forWindow()).toBeNull();
    await m.check(false);
    // With what the card shows about it: the channel, the size, when it came out, and the release notes' entries.
    const offer = {
      version: '1.1.0',
      current: '1.0.0',
      state: 'available',
      installable: true,
      channel: 'stable',
      importance: 'normal',
      size: expect.any(Number),
      signed: false,
      publishedAt: '2026-12-01T00:00:00Z',
      notes: [{ kind: 'changed', text: 'changes' }],
      noteCount: 1,
    };
    expect(m.forWindow()).toEqual(offer);
    m.later('1.1.0');
    expect(m.forWindow()).toBeNull();
    clock.t += 25 * 3_600_000;
    expect(m.forWindow()).toEqual(offer);
    m.skip('1.1.0');
    expect(m.forWindow()).toBeNull();
    // Looking by hand lists it in the panel again, but a skipped version stays out of the title bar.
    await m.check(true);
    expect(m.forWindow()).toBeNull();
  });

  it('shows what is new in the interface language when the release brings it', async () => {
    const feed = github([{ version: '1.1.0', highlights: { 'zh-CN': ['改动'], 'ja': ['変更'], xx: ['?'] } }]);
    let lang = 'zh-CN';
    const env = setup({ version: '1.0.0', feed, extra: { language: () => lang } });
    await env.m.load();
    await env.m.check(false);
    // As written until release.json has been read in the background, then in Chinese.
    expect(env.m.forWindow()?.notes).toEqual([{ kind: 'changed', text: 'changes' }]);
    const until = Date.now() + 2000;
    while (env.m.forWindow()?.notes?.[0]?.text !== '改动' && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
    expect(env.m.forWindow()).toMatchObject({ notes: [{ kind: 'changed', text: '改动' }], noteCount: 1 });
    lang = 'ja';
    expect(env.m.forWindow()?.notes).toEqual([{ kind: 'changed', text: '変更' }]);
    // A language the release does not bring, and English, read the notes as written.
    lang = 'ko';
    expect(env.m.forWindow()?.notes).toEqual([{ kind: 'changed', text: 'changes' }]);
    lang = 'en';
    expect(env.m.forWindow()?.notes).toEqual([{ kind: 'changed', text: 'changes' }]);
    // Read once, kept with the update state (only ZeroG's languages), so a restart does not ask again.
    expect(feed.hits.get(dl('v1.1.0', 'release.json'))).toBe(1);
    // The card uses them as soon as they are read; the state file is written a moment later.
    const savedHighlights = () => {
      try {
        return JSON.parse(readFileSync(join(env.p.data, 'update-state.json'), 'utf8')).highlights;
      } catch {
        return undefined;
      }
    };
    const saveBy = Date.now() + 5000;
    while (!savedHighlights() && Date.now() < saveBy) await new Promise((r) => setTimeout(r, 10));
    expect(savedHighlights()).toEqual({ '1.1.0': { 'zh-CN': ['改动'], ja: ['変更'] } });
    lang = 'zh-CN';
    const next = setup({ version: '1.0.0', feed, dir: env.p, extra: { language: () => lang } });
    await next.m.load();
    await next.m.check(false);
    expect(next.m.forWindow()?.notes).toEqual([{ kind: 'changed', text: '改动' }]);
    expect(feed.hits.get(dl('v1.1.0', 'release.json'))).toBe(1);
  });

  it('never reads release.json for English, nor for a release without one', async () => {
    const feed = github([{ version: '1.1.0', highlights: { 'zh-CN': ['改动'] } }]);
    const en = setup({ version: '1.0.0', feed, extra: { language: () => 'en' } });
    await en.m.load();
    await en.m.check(false);
    expect(en.m.forWindow()?.notes).toEqual([{ kind: 'changed', text: 'changes' }]);
    const plain = github([{ version: '1.1.0' }]);
    const zh = setup({ version: '1.0.0', feed: plain, extra: { language: () => 'zh-CN' } });
    await zh.m.load();
    await zh.m.check(false);
    expect(zh.m.forWindow()?.notes).toEqual([{ kind: 'changed', text: 'changes' }]);
    await new Promise((r) => setTimeout(r, 50));
    expect(feed.hits.get(dl('v1.1.0', 'release.json'))).toBeUndefined();
    expect(zh.m.forWindow()?.notes).toEqual([{ kind: 'changed', text: 'changes' }]);
  });

  it('checks hourly by default, and again at start-up whatever the interval, so a restart does not hide a release', async () => {
    expect(DEFAULT_UPDATE_SETTINGS.intervalHours).toBe(1);
    const clock = { t: Date.parse('2026-12-06T12:00:00Z') };
    const feed = github([{ version: '1.1.0' }]);
    const first = setup({ version: '1.0.0', feed, clock });
    await first.m.load();
    await first.m.check(false);
    // Antigravity restarts ten minutes later: a new manager on the same data, well within the interval.
    clock.t += 10 * 60_000;
    const next = setup({ version: '1.0.0', feed, clock, dir: first.p, extra: { startupDelayMs: 0, tickMs: 3_600_000 } });
    await next.m.load();
    expect(next.m.forWindow()).toBeNull();
    next.m.start();
    const until = Date.now() + 5000;
    while (!next.m.forWindow() && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
    next.m.stop();
    expect(next.m.forWindow()).toMatchObject({ version: '1.1.0', state: 'available' });
    expect(feed.hits.get(API)).toBe(2);
    // The first check already notified for this version: the restart does not notify again.
    expect(next.notified).toEqual([]);
  });

  it('cannot install from a development copy', async () => {
    const feed = github([{ version: '1.1.0' }]);
    const { m } = setup({ version: '1.0.0', feed, extra: { hubDir: null } });
    await m.load();
    await m.check(true);
    expect(m.status()).toMatchObject({ canApply: false, applyBlocked: 'dev' });
    expect(m.startUpdate().error?.code).toBe('unsupported');
  });
});

describe('installing an update', () => {
  it('downloads, verifies, backs up and installs; the restart confirms it', async () => {
    const feed = github([{ version: '1.1.0' }]);
    const env = setup({ version: '1.0.0', feed });
    await env.m.load();
    await env.m.check(true);
    env.m.startUpdate();
    await settled(env.m);
    const st = env.m.status();
    expect(st.error).toBeNull();
    expect(st).toMatchObject({ phase: 'ready', ready: { version: '1.1.0' }, progress: null });
    // Antigravity's title bar keeps pointing at it until the restart.
    expect(env.m.forWindow()).toMatchObject({ version: '1.1.0', current: '1.0.0', state: 'ready', installable: true, notes: [{ kind: 'changed', text: 'changes' }] });
    expect(env.m.forWindow()).not.toHaveProperty('stage');
    expect(st.steps.map((s) => `${s.id}:${s.state}`)).toEqual(['prepare:done', 'download:done', 'verify:done', 'backup:done', 'apply:done', 'validate:done']);
    expect(readPointer(env.p.hub)).toMatchObject({ version: '1.1.0', previous: '1.0.0', state: 'pending' });
    const [entry] = env.m.history();
    expect(entry).toMatchObject({ from: '1.0.0', to: '1.1.0', source: 'github', result: 'pending', checksum: 'ok', signature: 'unsigned' });
    // The running version's files are untouched and a full backup exists.
    expect(readFileSync(join(env.p.hub, 'app', '1.0.0', 'server.mjs'), 'utf8')).toBe('// server 1.0.0');
    expect(readdirSync(env.p.backups).some((n) => n.startsWith('zerog-'))).toBe(true);

    expect(await env.m.reload()).toEqual({ via: 'host', ok: true });
    expect(env.restarts).toEqual(['1.1.0']);

    // The restart: the loader starts the pending version, whose own manager confirms it.
    expect(chooseSlot(env.p.hub).version).toBe('1.1.0');
    const next = setup({ version: '1.1.0', feed, dir: env.p });
    await next.m.load();
    await next.m.reconcile();
    expect(readPointer(env.p.hub)).toMatchObject({ version: '1.1.0', state: 'ok' });
    expect(next.m.history()[0]).toMatchObject({ id: entry!.id, result: 'success' });
    expect(next.m.status()).toMatchObject({ notice: { kind: 'updated', from: '1.0.0', to: '1.1.0' }, rollbackTo: null });
    // Confirmed: the old version and what was kept to go back to it are gone; one full backup stays.
    expect(existsSync(join(env.p.hub, 'app', '1.0.0'))).toBe(false);
    expect(readdirSync(join(env.p.hub, 'app'))).toEqual(['1.1.0']);
    expect(readPointer(env.p.hub)).not.toHaveProperty('previous');
    expect(readdirSync(env.p.backups).filter((n) => n.startsWith('zerog-'))).toHaveLength(1);
    // Antigravity's window says it is done, for a little while, with what is new from the release list it kept.
    expect(next.m.forWindow()).toEqual({
      version: '1.1.0',
      current: '1.1.0',
      state: 'updated',
      installable: false,
      publishedAt: '2026-12-01T00:00:00Z',
      notes: [{ kind: 'changed', text: 'changes' }],
      noteCount: 1,
    });
    // The download is removed once installed.
    expect(existsSync(join(env.p.updates, '1.1.0'))).toBe(false);
  });

  it('"update now" installs and then restarts into the new version by itself', async () => {
    const feed = github([{ version: '1.1.0' }]);
    const env = setup({ version: '1.0.0', feed });
    await env.m.load();
    await env.m.check(true);
    // Put off earlier: asking now still installs it, and the window shows it going.
    env.m.later('1.1.0');
    expect(env.m.forWindow()).toBeNull();
    const st = await env.m.updateNow();
    expect(st.restartTo).toBe('1.1.0');
    expect(env.m.forWindow()).toMatchObject({ version: '1.1.0', current: '1.0.0', state: 'updating' });
    const until = Date.now() + 15_000;
    while (!env.restarts.length && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
    // No second click: the ZeroG service restarts once the new version is installed and checked.
    expect(env.restarts).toEqual(['1.1.0']);
    expect(env.m.status()).toMatchObject({ phase: 'reloading', restartTo: '1.1.0', error: null, ready: { version: '1.1.0' } });
    expect(env.m.forWindow()).toMatchObject({ state: 'updating', stage: 'restart', progress: 1 });
    expect(readPointer(env.p.hub)).toMatchObject({ version: '1.1.0', state: 'pending' });
  });

  it('"update now" on a version installed in the background only restarts into it', async () => {
    const feed = github([{ version: '1.1.0' }]);
    const env = setup({ version: '1.0.0', feed });
    await env.m.load();
    await env.m.check(true);
    env.m.startUpdate();
    await settled(env.m);
    expect(env.m.status()).toMatchObject({ phase: 'ready', restartTo: null });
    expect(env.restarts).toEqual([]);
    await env.m.updateNow();
    expect(env.restarts).toEqual(['1.1.0']);
    expect(env.m.history()).toHaveLength(1);
  });

  it('refuses a package whose SHA-256 does not match, and deletes it', async () => {
    const feed = github([{ version: '1.1.0', checksum: 'f'.repeat(64) }]);
    const env = setup({ version: '1.0.0', feed });
    await env.m.load();
    await env.m.check(true);
    env.m.startUpdate();
    await settled(env.m);
    expect(env.m.status()).toMatchObject({ phase: 'failed', error: { code: 'checksum', step: 'verify' } });
    // The window says why, by its code, and offers to try again: the next download may be whole.
    expect(env.m.forWindow()).toMatchObject({ state: 'available', installable: true, errorCode: 'checksum', error: expect.stringContaining('SHA-256') });
    expect(env.m.history()[0]).toMatchObject({ result: 'failed', checksum: 'failed' });
    expect(existsSync(join(env.p.updates, '1.1.0', packageName('1.1.0')))).toBe(false);
    expect(readPointer(env.p.hub)).toBeNull();
    expect(readFileSync(join(env.p.plugin, 'plugin.json'), 'utf8')).toContain('"1.0.0"');
  });

  it('refuses a package that holds another version than its release says', async () => {
    const feed = github([{ version: '1.1.0', zip: releaseZip('1.1.0', { manifestVersion: '0.1.0' }) }]);
    const env = setup({ version: '1.0.0', feed });
    await env.m.load();
    await env.m.check(true);
    env.m.startUpdate();
    await settled(env.m);
    expect(env.m.status().error?.code).toBe('bad_package');
    expect(readPointer(env.p.hub)).toBeNull();
  });

  it('checks the Ed25519 signature when the build carries a signing key', async () => {
    const key = generateKeyPairSync('ed25519');
    const pem = key.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const signed = setup({ version: '1.0.0', feed: github([{ version: '1.1.0', signWith: key.privateKey }]), publicKey: pem });
    await signed.m.load();
    await signed.m.check(true);
    signed.m.startUpdate();
    await settled(signed.m);
    expect(signed.m.status().phase).toBe('ready');
    expect(signed.m.history()[0]).toMatchObject({ signature: 'ok' });
    expect(signed.m.forWindow()).toMatchObject({ state: 'ready', signed: true });

    const forged = setup({ version: '1.0.0', feed: github([{ version: '1.1.0', signWith: generateKeyPairSync('ed25519').privateKey }]), publicKey: pem });
    await forged.m.load();
    await forged.m.check(true);
    forged.m.startUpdate();
    await settled(forged.m);
    expect(forged.m.status().error?.code).toBe('signature');
    expect(readPointer(forged.p.hub)).toBeNull();

    const unsigned = setup({ version: '1.0.0', feed: github([{ version: '1.1.0' }]), publicKey: pem });
    await unsigned.m.load();
    expect((await unsigned.m.check(true)).available).toMatchObject({ installable: false, blocker: 'no-signature' });
  });

  it('downloads in the background when allowed, and installs from that download', async () => {
    const feed = github([{ version: '1.1.0' }]);
    const env = setup({ version: '1.0.0', feed, settings: { notifyBeforeDownload: false } });
    await env.m.load();
    await env.m.check(false);
    await settled(env.m);
    expect(env.m.status().phase).toBe('downloaded');
    expect(readPointer(env.p.hub)).toBeNull();
    env.m.startUpdate();
    await settled(env.m);
    expect(env.m.status().phase).toBe('ready');
    expect(feed.hits.get(dl('v1.1.0', packageName('1.1.0')))).toBe(1);
  });
});

describe('after a restart', () => {
  async function updatedTo110() {
    const feed = github([{ version: '1.1.0' }]);
    const env = setup({ version: '1.0.0', feed });
    await env.m.load();
    await env.m.check(true);
    env.m.startUpdate();
    await settled(env.m);
    expect(env.m.status().phase).toBe('ready');
    return { env, feed };
  }

  it('goes back on its own when the new version fails its start-up check', async () => {
    const { env, feed } = await updatedTo110();
    const next = setup({
      version: '1.1.0',
      feed,
      dir: env.p,
      extra: {
        selfCheck: async () => {
          throw new Error('/api/meta answered 500');
        },
      },
    });
    await next.m.load();
    await next.m.reconcile();
    expect(readPointer(env.p.hub)).toMatchObject({ version: '1.0.0', rolledBack: { from: '1.1.0', reason: 'validation_failed' } });
    expect(next.restarts).toEqual(['1.0.0']);
    // The old version, started again, records what happened and tells the user.
    const back = setup({ version: '1.0.0', feed, dir: env.p });
    await back.m.load();
    await back.m.reconcile();
    expect(back.m.history()[0]).toMatchObject({ result: 'rolled-back', rolledBack: true });
    expect(back.m.status()).toMatchObject({ phase: 'failed', notice: { kind: 'rolled-back', from: '1.1.0', to: '1.0.0' }, error: { code: 'start_failed', rolledBack: true } });
    // Still offered, marked, and never installed in the background again.
    back.setSettings({ notifyBeforeDownload: false, autoApply: true });
    expect((await back.m.check(true)).available).toMatchObject({ version: '1.1.0', failedBefore: true });
    await settled(back.m);
    expect(back.m.status().phase).not.toBe('ready');
    expect(readPointer(env.p.hub)?.version).toBe('1.0.0');
  });

  it('records a rollback the boot loader made because the new version would not start', async () => {
    const { env, feed } = await updatedTo110();
    // Two starts without reporting healthy, then the loader goes back.
    chooseSlot(env.p.hub, { pluginDir: env.p.plugin });
    chooseSlot(env.p.hub, { pluginDir: env.p.plugin });
    expect(chooseSlot(env.p.hub, { pluginDir: env.p.plugin, dataDir: env.p.data }).version).toBe('1.0.0');
    const back = setup({ version: '1.0.0', feed, dir: env.p });
    await back.m.load();
    await back.m.reconcile();
    expect(back.m.history()[0]).toMatchObject({ result: 'rolled-back', error: 'start_failed' });
    expect(back.m.status().notice).toMatchObject({ kind: 'rolled-back' });
    back.m.acknowledge(back.m.status().notice!.id);
    expect(back.m.status()).toMatchObject({ notice: null, phase: 'idle' });
  });

  it('keeps nothing to go back to once the new version has proven itself', async () => {
    const { env, feed } = await updatedTo110();
    const before = readPointer(env.p.hub)!;
    expect(before).toMatchObject({ version: '1.1.0', previous: '1.0.0', state: 'pending' });
    expect(before.rootBackup && existsSync(before.rootBackup)).toBe(true);
    const next = setup({ version: '1.1.0', feed, dir: env.p });
    await next.m.load();
    await next.m.reconcile();
    const after = readPointer(env.p.hub)!;
    expect(after).toMatchObject({ version: '1.1.0', state: 'ok' });
    expect(after.previous).toBeUndefined();
    expect(after.rootBackup).toBeUndefined();
    expect(after.dataBackup).toBeUndefined();
    expect(existsSync(before.rootBackup!)).toBe(false);
    expect(next.m.status().rollbackTo).toBeNull();
    // Nothing for a rollback by hand to go back to.
    await next.m.rollback();
    expect(next.restarts).toEqual([]);
    expect(readPointer(env.p.hub)).toMatchObject({ version: '1.1.0', state: 'ok' });
  });

  it('marks an attempt that never finished as failed', async () => {
    const feed = github([]);
    const env = setup({ version: '1.0.0', feed });
    await env.m.load();
    const history = new UpdateHistory(env.p.data);
    await history.load();
    await history.add({ id: 'stale', at: '2026-12-01T00:00:00Z', from: '1.0.0', to: '1.1.0', channel: 'stable', source: 'github', result: 'pending', checksum: 'ok', signature: 'unsigned', rolledBack: false });
    const again = setup({ version: '1.0.0', feed, dir: env.p });
    await again.m.load();
    await again.m.reconcile();
    expect(again.m.history()[0]).toMatchObject({ id: 'stale', result: 'failed', error: expect.stringMatching(/interrupted/) });
  });

  it('keeps only the running version on disk once it has proven itself', async () => {
    const { env, feed } = await updatedTo110();
    const next = setup({ version: '1.1.0', feed, dir: env.p });
    await next.m.load();
    await next.m.reconcile();
    expect(readdirSync(join(env.p.hub, 'app'))).toEqual(['1.1.0']);
  });
});
