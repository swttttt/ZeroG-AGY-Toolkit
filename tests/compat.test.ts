import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { HostAdapter } from '../src/host/adapter';
import { appVersionOf } from '../src/host/contract';
import { RpcError, RpcHealth } from '../src/host/ls-client';
import { HostWatch, runHostCheck } from '../src/server/host-check';
import { NativeBridge } from '../src/native/bridge';
import { createLogger } from '../src/server/logger';
import { ProcessMeter } from '../src/server/perf';
import { createRoutes, scrubHome, type RouteDeps } from '../src/server/routes';
import { CompatLog, switchGate } from '../src/server/store/compat';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import { HOST_ANCHORS, VERIFIED_HOST_VERSION, hostVersionOf } from '../src/shared/host-anchors';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {} });
const at = (min: number) => new Date(Date.UTC(2026, 11, 6, 2, min));
const state = (r: ReturnType<CompatLog['report']>, id: string) => r.anchors.find((a) => a.id === id);

describe('compatibility record', () => {
  it('reads the Antigravity version from the window', () => {
    expect(hostVersionOf('Antigravity/2.38.0 Chrome/152.0.1')).toBe('2.38.0');
    expect(hostVersionOf('Chrome/152')).toBeNull();
    expect(hostVersionOf(null)).toBeNull();
  });

  it('reports parts seen before an update but not since as missing, and never-seen ones as unseen', () => {
    const log = new CompatLog(null);
    log.seen('2.38.0', ['composer', 'modelMenu', 'sidebarRow'], at(0));
    log.seen('2.39.0', ['composer'], at(30));
    const r = log.report('2.39.0', []);
    expect(state(r, 'composer')).toMatchObject({ state: 'ok', seenIn: '2.39.0' });
    expect(state(r, 'modelMenu')).toMatchObject({ state: 'missing', seenIn: '2.38.0' });
    expect(state(r, 'overviewPanel')).toMatchObject({ state: 'unseen', seenIn: null });
    expect(r.host).toMatchObject({ version: '2.39.0', previous: '2.38.0', verified: VERIFIED_HOST_VERSION });
    expect(r.anchors).toHaveLength(HOST_ANCHORS.length);
  });

  it('ignores ids it does not know and keeps a bounded number of versions', () => {
    const log = new CompatLog(null);
    log.seen('2.38.0', ['composer', 'not-a-part', 42, '<script>'], at(0));
    for (let i = 0; i < 10; i++) log.observe(`3.${i}.0`, at(10 + i));
    const r = log.report('3.9.0', []);
    expect(r.anchors.map((a) => a.id)).not.toContain('not-a-part');
    // 2.38.0 is the oldest and fell off: nothing is reported as missing any more.
    expect(r.anchors.every((a) => a.state === 'unseen')).toBe(true);
  });

  it('persists only versions and part ids, atomically, and reads them back', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-compat-'));
    const log = new CompatLog(dir);
    log.seen('2.38.0', ['composer', 'userMessage'], at(0));
    await log.flush();
    const text = readFileSync(join(dir, 'compat.json'), 'utf8');
    expect(JSON.parse(text)).toEqual({ v: 1, hosts: { '2.38.0': { firstAt: at(0).toISOString(), lastAt: at(0).toISOString(), anchors: { composer: at(0).toISOString(), userMessage: at(0).toISOString() } } } });
    const again = new CompatLog(dir);
    await again.load();
    expect(state(again.report('2.38.0', []), 'userMessage')?.state).toBe('ok');
  });

  it('flags host API calls whose method or response shape changed, not ones that were just offline', () => {
    const h = new RpcHealth();
    h.record('GetUserStatus', null, at(0));
    h.record('GetUserStatus', new RpcError('schema', 'GetUserStatus', 'userStatus: expected object'), at(1));
    h.record('GetModels', new RpcError('timeout', 'GetModels', 'timed out'), at(1));
    h.record('GetMcp', new RpcError('unimplemented', 'GetMcp', 'HTTP 404'), at(2));
    const r = new CompatLog(null).report('2.38.0', h.list());
    expect(r.rpc.map((m) => [m.method, m.changed, m.calls, m.fails])).toEqual([
      ['GetMcp', true, 1, 1],
      ['GetModels', false, 1, 1],
      ['GetUserStatus', true, 2, 1],
    ]);
    h.record('GetUserStatus', null, at(3));
    expect(new CompatLog(null).report('2.38.0', h.list()).rpc.find((m) => m.method === 'GetUserStatus')?.changed).toBe(false);
  });

  it('records what the window reports under the running version', () => {
    const compat = { observe: vi.fn(), seen: vi.fn() };
    const bridge = new NativeBridge({ version: 't', dataDir: mkdtempSync(join(tmpdir(), 'zerog-compat-b-')), settings: () => DEFAULT_SETTINGS, log: quiet, env: {}, compat });
    const internals = bridge as unknown as { lastProbe: unknown; onBinding(page: unknown, params: unknown): void };
    internals.lastProbe = { state: 'ok', port: 1, browser: 'Antigravity/2.39.0 Chrome/152' };
    const page = { bindingCtx: 7 };
    internals.onBinding(page, { name: '__zerogSend', executionContextId: 7, payload: JSON.stringify({ op: 'anchors', ids: ['composer', 'modelMenu'] }) });
    expect(compat.seen).toHaveBeenCalledWith('2.39.0', ['composer', 'modelMenu']);
    // A message from a stale context is ignored.
    internals.onBinding(page, { name: '__zerogSend', executionContextId: 3, payload: JSON.stringify({ op: 'anchors', ids: ['userMessage'] }) });
    expect(compat.seen).toHaveBeenCalledTimes(1);
  });
});

describe('components removed from a window', () => {
  const setup = () => {
    const bridge = new NativeBridge({ version: 't', dataDir: mkdtempSync(join(tmpdir(), 'zerog-heal-')), settings: () => DEFAULT_SETTINGS, log: quiet, env: {} });
    const b = bridge as unknown as { heal(page: unknown, config: unknown): Promise<void>; evaluate: ReturnType<typeof vi.fn>; inject: ReturnType<typeof vi.fn> };
    const state = { present: { native: true, enhance: false } };
    b.evaluate = vi.fn(async () => state.present);
    b.inject = vi.fn(async () => {
      state.present = { native: true, enhance: true };
    });
    return { b, state };
  };

  it('are put back by the bridge that still runs there, at most every 30 s', async () => {
    const { b, state } = setup();
    const page = { session: { isOpen: true }, path: '/', scriptId: 's1', enhanceScriptId: 's2', healedAt: 0, bindingCtx: 5 };
    const config = { translate: {}, enhance: {} };
    await b.heal(page, config);
    expect(b.inject).toHaveBeenCalledTimes(1);
    expect(page.bindingCtx).toBeNull();
    // Present again: nothing to do.
    page.healedAt -= 31_000;
    await b.heal(page, config);
    expect(b.inject).toHaveBeenCalledTimes(1);
    // Removed again soon after: waits out the 30 s, then puts them back.
    state.present = { native: true, enhance: false };
    page.healedAt = Date.now();
    await b.heal(page, config);
    expect(b.inject).toHaveBeenCalledTimes(1);
    page.healedAt -= 31_000;
    await b.heal(page, config);
    expect(b.inject).toHaveBeenCalledTimes(2);
  });

  it('leaves windows alone where it never ran them, or that it cannot read', async () => {
    const { b } = setup();
    await b.heal({ session: { isOpen: true }, path: '/', scriptId: null, enhanceScriptId: null, healedAt: 0, bindingCtx: null }, { translate: null, enhance: {} });
    await b.heal({ session: { isOpen: false }, path: '/', scriptId: 's1', enhanceScriptId: 's2', healedAt: 0, bindingCtx: null }, { translate: {}, enhance: {} });
    expect(b.evaluate).not.toHaveBeenCalled();
    b.evaluate.mockResolvedValueOnce(null);
    await b.heal({ session: { isOpen: true }, path: '/', scriptId: 's1', enhanceScriptId: 's2', healedAt: 0, bindingCtx: null }, { translate: {}, enhance: {} });
    expect(b.inject).not.toHaveBeenCalled();
  });
});

describe('an earlier install in the same window', () => {
  function setup(found: string[]) {
    const lines: string[] = [];
    const log = createLogger('info', 50, { ...console, log: (l: string) => lines.push(l), error: () => {}, warn: () => {}, info: (l: string) => lines.push(l), debug: () => {} });
    const bridge = new NativeBridge({ version: 't', dataDir: mkdtempSync(join(tmpdir(), 'zerog-earlier-')), settings: () => DEFAULT_SETTINGS, log, env: {} });
    const b = bridge as unknown as { keepOutEarlier(page: unknown, config: unknown): Promise<void>; inject: ReturnType<typeof vi.fn> };
    b.inject = vi.fn(async () => {});
    const sent: Array<[string, Record<string, unknown>]> = [];
    const session = {
      isOpen: true,
      send: vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
        sent.push([method, params]);
        if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'F', url: 'http://127.0.0.1:1793/' } } };
        if (method === 'Page.createIsolatedWorld') return { executionContextId: 42 };
        if (method === 'Runtime.evaluate') return { result: { value: found } };
        return {};
      }),
    };
    const page = { session, origin: 'http://127.0.0.1:1793', path: '/', bindingCtx: 5 };
    return { bridge, b, sent, page, lines };
  }

  it('does nothing until told an earlier install may run', async () => {
    const { b, sent, page } = setup(['__oldEnhance']);
    await b.keepOutEarlier(page, {});
    expect(sent).toEqual([]);
  });

  it('stops if the main frame has navigated away from the matched origin', async () => {
    const { bridge, b, sent, page } = setup(['__oldEnhance']);
    bridge.standDownEarlier({ world: 'old', script: 'STAND_DOWN' });
    page.origin = 'http://127.0.0.1:8080';
    await expect(b.keepOutEarlier(page, {})).rejects.toThrow('changed origin');
    expect(sent.map(([method]) => method)).toEqual(['Page.getFrameTree']);
  });

  it('runs the stand-down in that install’s world and puts its own components back', async () => {
    const { bridge, b, sent, page, lines } = setup(['__oldEnhance']);
    bridge.standDownEarlier({ world: 'old', script: 'STAND_DOWN' });
    await b.keepOutEarlier(page, { enhance: {} });
    expect(sent.find(([m]) => m === 'Page.createIsolatedWorld')![1]).toMatchObject({ frameId: 'F', worldName: 'old' });
    expect(sent.find(([m]) => m === 'Runtime.evaluate')![1]).toMatchObject({ expression: 'STAND_DOWN', contextId: 42 });
    expect(b.inject).toHaveBeenCalledTimes(1);
    expect(page.bindingCtx).toBeNull();
    expect(lines.join(' ')).toMatch(/stood them down/);
  });

  it('leaves its own components alone when nothing was there to stand down', async () => {
    const { bridge, b, page } = setup([]);
    bridge.standDownEarlier({ world: 'old', script: 'STAND_DOWN' });
    await b.keepOutEarlier(page, { enhance: {} });
    expect(b.inject).not.toHaveBeenCalled();
    expect(page.bindingCtx).toBe(5);
  });
});

describe('diagnostics', () => {
  function routes(extra: Partial<RouteDeps> = {}) {
    const adapter = {
      mode: 'sidecar',
      connection: async () => ({ connected: true, source: 'sidecar-env', lsVersion: '1.2.3' }),
      probes: () => ({ quota: async () => [1, 2] }),
    };
    const settings = { get: () => DEFAULT_SETTINGS, subscribe: () => () => {} };
    const log = createLogger('info', 50, { ...console, log: () => {}, error: () => {} });
    log.info('test', 'signed in as someone@example.com from C:\\Users\\Jordan\\proj');
    return createRoutes({ adapter, settings, log, telemetry: {}, actions: {}, paths: { dataDir: null }, version: '9.9.9', startedAt: at(0).toISOString(), ...extra } as unknown as RouteDeps);
  }
  const get = (r: Map<string, (ctx: unknown) => Promise<unknown>>, key: string) => r.get(key)!({ url: new URL(`http://x${key.split(' ')[1]}`), method: 'GET', body: async () => ({}) }) as Promise<{ data: unknown }>;

  it('reports compatibility and measured process figures with the checks', async () => {
    const meter = new ProcessMeter();
    meter.sample();
    const res = (await get(routes({ meter }) as never, 'GET /api/diagnostics')) as { data: { checks: unknown[]; compat: { anchors: unknown[] }; perf: { server: { rssMb: number; samples: unknown[] }; windows: unknown[] } } };
    expect(res.data.checks).toHaveLength(2);
    expect(res.data.compat.anchors).toHaveLength(HOST_ANCHORS.length);
    expect(res.data.perf.server.rssMb).toBeGreaterThan(0);
    expect(res.data.perf.server.samples).toHaveLength(1);
    expect(res.data.perf.windows).toEqual([]);
  });

  it('exports one file without e-mail addresses or the home folder', async () => {
    const res = (await get(routes() as never, 'GET /api/diagnostics/export')) as unknown as { kind: string; filename: string; data: string };
    expect(res.kind).toBe('file');
    expect(res.filename).toMatch(/^zerog-diagnostics-\d{4}-\d{2}-\d{2}\.json$/);
    const scrubbed = scrubHome(res.data, 'C:\\Users\\Jordan');
    expect(scrubbed).not.toMatch(/someone@example\.com/);
    expect(scrubbed).not.toMatch(/Jordan/);
    const bundle = JSON.parse(scrubbed);
    expect(bundle).toMatchObject({ kind: 'zerog-diagnostics', zerog: { version: '9.9.9' }, host: { lsVersion: '1.2.3' } });
    expect(bundle.settings).not.toHaveProperty('pricing');
  });

  it('replaces the home folder in every spelling', () => {
    const home = 'C:\\Users\\Jordan';
    const text = JSON.stringify({ a: 'C:\\Users\\Jordan\\x', b: 'c:/users/jordan/y', c: 'C:\\Users\\Jordana' });
    expect(JSON.parse(scrubHome(text, home))).toEqual({ a: '~\\x', b: '~/y', c: 'C:\\Users\\Jordana' });
    expect(scrubHome('at C:\\Users\\Jordan', home)).toBe('at ~');
  });
});

describe('atomic writes', () => {
  it('serialises concurrent writes to one file: every write lands, the last one wins, no temp files are left', async () => {
    const { writeFileAtomic } = await import('../src/server/store/atomic');
    const { readdirSync } = await import('node:fs');
    const dir = mkdtempSync(join(tmpdir(), 'zerog-atomic-'));
    const file = join(dir, 'same.json');
    await Promise.all(Array.from({ length: 25 }, (_, i) => writeFileAtomic(file, JSON.stringify({ i }))));
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ i: 24 });
    expect(readdirSync(dir)).toEqual(['same.json']);
  });

  it('retries a rename while the file is busy, then gives up with the real error', async () => {
    const { renameWhenFree } = await import('../src/server/store/atomic');
    const dir = mkdtempSync(join(tmpdir(), 'zerog-busy-'));
    await expect(renameWhenFree(join(dir, 'missing'), join(dir, 'x'), 2)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('clears temporary files interrupted writes left behind, only its own and only old ones', async () => {
    const { sweepTempFiles } = await import('../src/server/store/atomic');
    const { existsSync, readdirSync, utimesSync } = await import('node:fs');
    const dir = mkdtempSync(join(tmpdir(), 'zerog-sweep-'));
    const sub = join(dir, 'cache');
    mkdirSync(sub);
    const old = new Date(Date.now() - 60 * 60_000);
    const file = (path: string, age?: Date) => {
      writeFileSync(path, 'x');
      if (age) utimesSync(path, age, age);
      return path;
    };
    const left = file(join(dir, 'accounts.json.4242.0a1b2c3d.tmp'), old);
    const inSub = file(join(sub, 'usage-records.json.17.deadbeef.tmp'), old);
    // A write under way right now in another ZeroG process.
    const fresh = file(join(dir, 'settings.json.4243.00ff00ff.tmp'));
    // Other programs' and other shapes of names.
    const others = ['notes.tmp', 'accounts.json.tmp', 'accounts.json.4244.0A1B2C3D.tmp', 'accounts.json.x.0a1b2c3d.tmp', 'accounts.json.4242.0a1b2c3d.tmp.bak'].map((n) => file(join(dir, n), old));
    mkdirSync(join(dir, 'folder.1.0a1b2c3d.tmp'));
    file(join(dir, 'accounts.json'), old);

    const removed = await sweepTempFiles([dir, sub, join(dir, 'missing')]);
    expect(removed.sort()).toEqual([left, inSub].sort());
    expect(existsSync(fresh)).toBe(true);
    for (const o of others) expect(existsSync(o)).toBe(true);
    expect(readdirSync(dir)).toContain('folder.1.0a1b2c3d.tmp');
    expect(readdirSync(dir)).toContain('accounts.json');
    // Not into subfolders that were not named.
    const nested = file(join(sub, 'deeper.json.5.abcdef01.tmp'), old);
    expect(await sweepTempFiles([dir])).toEqual([]);
    expect(existsSync(nested)).toBe(true);
  });
});

describe('after an Antigravity update', () => {
  const item = (id: string, state: 'ok' | 'failed' | 'skipped', kind: 'rpc' | 'file' | 'credential' = 'rpc') => ({ id, kind, state });
  const check = (version: string, items: ReturnType<typeof item>[]) => ({ version, at: at(0).toISOString(), ok: items.every((i) => i.state !== 'failed'), items });
  const passing = ['GetUserStatus', 'GetAuthStatus'].map((m) => item(m, 'ok')).concat([item('credential', 'ok', 'credential'), item('scope', 'ok', 'file')]);

  it('clears switching on a verified version, after a passing check, or once the user allowed it', () => {
    expect(switchGate(VERIFIED_HOST_VERSION, null)).toMatchObject({ allowed: true, reason: 'verified' });
    expect(switchGate('9.0.0', null)).toMatchObject({ allowed: false, reason: 'unchecked' });
    expect(switchGate('9.0.0', check('9.0.0', passing))).toMatchObject({ allowed: true, reason: 'checked', problems: [] });
    // The sign-in no longer recognised: held back, and the reason named.
    const broken = check('9.0.0', passing.map((i) => (i.id === 'credential' ? { ...i, state: 'failed' as const } : i)));
    expect(switchGate('9.0.0', broken)).toMatchObject({ allowed: false, reason: 'failed', problems: ['credential'] });
    // Signed out: nothing vouches for the sign-in yet.
    expect(switchGate('9.0.0', check('9.0.0', passing.map((i) => (i.id === 'credential' ? { ...i, state: 'skipped' as const } : i))))).toMatchObject({ allowed: false });
    // Not on Windows: no scope item at all, and that is fine.
    expect(switchGate('9.0.0', check('9.0.0', passing.filter((i) => i.id !== 'scope')))).toMatchObject({ allowed: true });
    expect(switchGate('9.0.0', broken, at(1).toISOString())).toMatchObject({ allowed: true, reason: 'user', problems: ['credential'] });
    expect(switchGate(null, null)).toMatchObject({ allowed: false, reason: 'unknown' });
  });

  it('keeps the check, the user’s go-ahead and enum values per version, and lists values new since the last one', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-compat-c-'));
    const log = new CompatLog(dir);
    log.enums('2.38.0', { stepStatus: ['DONE', 'RUNNING'], bogus: ['X'] }, at(0));
    log.enums('2.39.0', { stepStatus: ['DONE', 'RUNNING', 'PAUSED'], runStatus: ['IDLE'], stepType: ['user text'] }, at(30));
    log.setCheck(check('2.39.0', passing));
    log.allowSwitch('2.39.0', at(31));
    await log.flush();
    const again = new CompatLog(dir);
    await again.load();
    const r = again.report('2.39.0', [], false);
    // runStatus has nothing to compare with yet; free text is never kept.
    expect(r.enums).toEqual([{ kind: 'stepStatus', values: ['PAUSED'] }]);
    expect(r.check?.items).toHaveLength(4);
    expect(r.switching).toMatchObject({ allowed: true, reason: 'user' });
    expect(r.host.window).toBe(false);
    expect(JSON.stringify(JSON.parse(readFileSync(join(dir, 'compat.json'), 'utf8')))).not.toMatch(/bogus|user text/);
  });

  it('reads the version from the page Antigravity’s language server serves, else from the hub file', async () => {
    expect(appVersionOf('<script>window.__APP_CONFIG__ = {"productName":"antigravity","appVersion":"2.38.0","devMode":false};</script>')).toBe('2.38.0');
    expect(appVersionOf('<html></html>')).toBeNull();
    const page = (html: string | null) => vi.fn(async () => (html === null ? Promise.reject(new Error('down')) : new Response(html)));
    const env = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5', ANTIGRAVITY_CSRF_TOKEN: 'token-123' };
    const ok = page('{"appVersion":"2.39.1"}');
    const adapter = new HostAdapter({ appDataDir: '/none', configDir: '/none', dataDir: '/none' }, quiet, env, ok as unknown as typeof fetch);
    expect(await adapter.hostVersion()).toBe('2.39.1');
    expect(await adapter.hostVersion()).toBe('2.39.1');
    expect(ok).toHaveBeenCalledTimes(1);
    expect(String((ok.mock.calls[0] as unknown[])[0])).toBe('http://127.0.0.1:5/');
    const down = new HostAdapter({ appDataDir: '/none', configDir: '/none', dataDir: '/none' }, quiet, env, page(null) as unknown as typeof fetch);
    expect(await down.hostVersion()).toBeNull();
  });

  function hostDirs(opts: { transcript?: string; plugins?: boolean } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'zerog-hostcheck-'));
    const appDataDir = join(root, 'antigravity');
    const configDir = join(root, 'config');
    mkdirSync(join(appDataDir, 'brain'), { recursive: true });
    if (opts.plugins !== false) mkdirSync(join(configDir, 'plugins'), { recursive: true });
    if (opts.transcript !== undefined) {
      const id = '11111111-2222-4333-8444-555555555555';
      mkdirSync(join(appDataDir, 'brain', id, '.system_generated', 'logs'), { recursive: true });
      writeFileSync(join(appDataDir, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl'), opts.transcript);
    }
    return { appDataDir, configDir, root };
  }
  const healthOf = (failing: Record<string, string> = {}) => {
    const h = new RpcHealth();
    return {
      health: h,
      adapter: {
        probes: () => ({
          account: async () => {
            h.record('GetUserStatus', failing.GetUserStatus ? new RpcError('schema', 'GetUserStatus', failing.GetUserStatus) : null);
          },
          quota: async () => h.record('RetrieveUserQuotaSummary', null),
        }),
        authStatus: async () => h.record('GetAuthStatus', null),
      },
    };
  };

  it('looks at the calls, folders, transcripts and sign-in ZeroG reads, and changes nothing', async () => {
    const paths = hostDirs({ transcript: '{"step_index":0,"type":"USER_INPUT","created_at":"2026-12-06T10:00:00Z"}\n' });
    const vault = { supported: true, activeId: async () => 'abcdefabcdef' as string | null | undefined, targets: { scopeFile: join(paths.root, 'scope') } };
    writeFileSync(vault.targets.scopeFile, 'x');
    const { adapter, health } = healthOf();
    const r = await runHostCheck('2.39.0', { adapter, health, paths, vault, platform: 'win32' });
    const state = Object.fromEntries(r.items.map((i) => [i.id, i.state]));
    expect(state).toMatchObject({ GetUserStatus: 'ok', GetAuthStatus: 'ok', RetrieveUserQuotaSummary: 'ok', GetAvailableModels: 'skipped', brain: 'ok', transcript: 'ok', plugins: 'ok', credential: 'ok', scope: 'ok' });
    expect(r.ok).toBe(true);

    // A changed response shape, an unreadable transcript, a sign-in ZeroG no longer recognises.
    const broken = hostDirs({ transcript: 'not json\n', plugins: false });
    const bad = healthOf({ GetUserStatus: 'userStatus: expected object' });
    const r2 = await runHostCheck('2.40.0', { ...bad, paths: broken, vault: { supported: true, activeId: async () => null }, platform: 'linux' });
    const failed = r2.items.filter((i) => i.state === 'failed').map((i) => i.id);
    expect(failed).toEqual(['GetUserStatus', 'transcript', 'plugins', 'credential']);
    expect(r2.items.find((i) => i.id === 'GetUserStatus')?.detail).toMatch(/^schema: /);
    expect(r2.items.some((i) => i.id === 'scope')).toBe(false);
    expect(r2.ok).toBe(false);

    // No conversations yet and signed out: nothing to look at, which is not a failure.
    const fresh = hostDirs();
    const r3 = await runHostCheck('2.40.0', { ...healthOf(), paths: fresh, vault: { supported: true, activeId: async () => undefined } });
    expect(r3.items.filter((i) => i.state === 'skipped').map((i) => i.id)).toEqual(expect.arrayContaining(['transcript', 'credential']));
    expect(r3.ok).toBe(true);
  });

  it('checks a version once when it first runs, records its enum values, and looks again at a failed check after an hour', async () => {
    const paths = hostDirs({ transcript: '{"type":"USER_INPUT"}\n' });
    let version: string | null = '2.39.0';
    let clock = at(0);
    const compat = new CompatLog(null);
    const { adapter, health } = healthOf();
    const probes = vi.spyOn(adapter, 'probes');
    const enums = { take: vi.fn(() => ({ stepStatus: ['DONE'] })) };
    const watch = new HostWatch({ compat, version: async () => version, adapter, health, paths, log: quiet, enums, now: () => clock });
    await watch.tick();
    await watch.tick();
    expect(probes).toHaveBeenCalledTimes(1);
    expect(compat.checkOf('2.39.0')?.ok).toBe(true);
    expect(compat.gate('2.39.0')).toMatchObject({ allowed: true, reason: 'checked' });

    // A newer version whose plugin folder is gone: checked, failed, checked again only an hour later.
    version = '2.40.0';
    rmSync(join(paths.configDir, 'plugins'), { recursive: true });
    await watch.tick();
    expect(compat.checkOf('2.40.0')?.ok).toBe(false);
    clock = at(30);
    await watch.tick();
    expect(probes).toHaveBeenCalledTimes(2);
    clock = at(90);
    await watch.tick();
    expect(probes).toHaveBeenCalledTimes(3);
    expect(compat.report('2.40.0', []).enums).toEqual([]);

    // Antigravity not answering: the last version seen stands, and the user's go-ahead lands on it.
    version = null;
    expect(await watch.allowSwitch()).toBe('2.40.0');
    expect(compat.gate('2.40.0')).toMatchObject({ allowed: true, reason: 'user' });
  });
});
