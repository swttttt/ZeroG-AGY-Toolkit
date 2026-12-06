import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RpcError, RpcHealth } from '../src/host/ls-client';
import { NativeBridge } from '../src/native/bridge';
import { createLogger } from '../src/server/logger';
import { ProcessMeter } from '../src/server/perf';
import { createRoutes, scrubHome, type RouteDeps } from '../src/server/routes';
import { CompatLog } from '../src/server/store/compat';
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
        if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'F' } } };
        if (method === 'Page.createIsolatedWorld') return { executionContextId: 42 };
        if (method === 'Runtime.evaluate') return { result: { value: found } };
        return {};
      }),
    };
    const page = { session, path: '/', bindingCtx: 5 };
    return { bridge, b, sent, page, lines };
  }

  it('does nothing until told an earlier install may run', async () => {
    const { b, sent, page } = setup(['__oldEnhance']);
    await b.keepOutEarlier(page, {});
    expect(sent).toEqual([]);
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
});
