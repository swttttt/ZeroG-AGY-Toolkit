// How the bridge talks to Antigravity's windows: once per document for its world, the runtime
// whose settings changed and only that one, and every window on its own time.
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFLICT_PROBE, NativeBridge } from '../src/native/bridge';
import { createInbox } from '../src/native/enhance/wire';
import { MacAutoRelaunch } from '../src/native/auto';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { Settings } from '../src/shared/api';

const quiet = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
type Call = { method: string; params: Record<string, unknown> };
type Bridge = {
  pages: Map<string, unknown>;
  running: boolean;
  tick(): Promise<void>;
  probe(): Promise<unknown>;
  pushFeed(page: unknown, force: boolean): Promise<void>;
};

/** A window as the bridge keeps it, with a session that answers like Chromium (or hangs, or forgets its world). */
function fakePage(id: string, answer: (call: Call) => unknown = () => undefined) {
  const calls: Call[] = [];
  let world = 5;
  const page = {
    id,
    path: '/',
    session: {
      isOpen: true,
      on: () => () => {},
      close: () => {},
      send: vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
        const call = { method, params };
        calls.push(call);
        const own = answer(call);
        if (own !== undefined) return own instanceof Promise ? own : own;
        if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'f1' } } };
        if (method === 'Page.createIsolatedWorld') return { executionContextId: world };
        if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: `s${calls.length}` };
        if (method === 'Runtime.evaluate' && params.expression === CONFLICT_PROBE) return { result: { value: null } };
        return { result: { value: true } };
      }),
    },
    scriptId: null as string | null,
    enhanceScriptId: 'e0' as string | null,
    attachedAt: Date.now(),
    stats: null,
    enhanceStats: null,
    error: null,
    conflict: null,
    bindingCtx: null as number | null,
    ctxId: null as number | null,
    ctxAsk: null,
    inbox: createInbox(),
    conversationId: null,
    hidden: false,
    lastFeed: '',
    feedAt: 0,
    feeding: false,
    healedAt: Date.now(),
  };
  return { page, calls, newWorld: (n: number) => (world = n) };
}

let dir = '';
let bridge: NativeBridge;
let settings: Settings;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'zerog-bridge-'));
  settings = { ...DEFAULT_SETTINGS, nativeTranslate: true, language: 'zh-CN' };
  bridge = new NativeBridge({ version: 't', dataDir: dir, settings: () => settings, log: quiet, env: {} });
  // No DevTools endpoint here: the tests drive the windows themselves.
  (bridge as unknown as Bridge).running = true;
});
afterEach(async () => {
  await bridge.shutdown();
  await rm(dir, { recursive: true, force: true });
});

const installs = (calls: Call[]) =>
  calls.filter((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument').map((c) => (String(c.params.source).includes('__zgEnhance') ? 'enhance' : 'translate'));

describe('settings changes', () => {
  it('send again only the runtime whose settings changed', async () => {
    const { page, calls } = fakePage('p1');
    (bridge as unknown as Bridge).pages.set('p1', page);
    bridge.apply();
    await wait();
    expect(installs(calls).sort()).toEqual(['enhance', 'translate']);
    // A component setting: the dictionary stays where it is.
    calls.length = 0;
    settings = { ...settings, nativeUi: { ...settings.nativeUi, runGlow: !settings.nativeUi.runGlow } };
    bridge.apply();
    await wait();
    expect(installs(calls)).toEqual(['enhance']);
    // Nothing changed: nothing is sent.
    calls.length = 0;
    bridge.apply();
    await wait();
    expect(installs(calls)).toEqual([]);
    // Translation turned off: only the translation goes.
    settings = { ...settings, nativeTranslate: false };
    bridge.apply();
    await wait();
    expect(calls.some((c) => c.method === 'Page.removeScriptToEvaluateOnNewDocument')).toBe(true);
    expect(installs(calls)).toEqual([]);
  });
});

describe('installs into one window', () => {
  it('run one at a time, so settings changes in a row leave exactly one registered script per runtime', async () => {
    const registered = new Map<string, string>();
    let next = 0;
    const { page, calls } = fakePage('p1', ({ method, params }) => {
      if (method === 'Page.addScriptToEvaluateOnNewDocument') {
        const id = `r${++next}`;
        registered.set(id, String(params.source).includes('__zgEnhance') ? 'enhance' : 'translate');
        // Chromium takes a moment: without one install at a time, the next one starts meanwhile.
        return new Promise((resolve) => setTimeout(() => resolve({ identifier: id }), 5));
      }
      if (method === 'Page.removeScriptToEvaluateOnNewDocument') {
        registered.delete(String(params.identifier));
        return {};
      }
      return undefined;
    });
    page.enhanceScriptId = null;
    (bridge as unknown as Bridge).pages.set('p1', page);
    bridge.apply();
    // A slider dragged: several component settings in a row, each before the last install finished.
    for (let i = 0; i < 4; i++) {
      settings = { ...settings, nativeUi: { ...settings.nativeUi, runGlow: !settings.nativeUi.runGlow } };
      bridge.apply();
    }
    await vi.waitFor(() => expect(calls.filter((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument').length).toBe(6), { timeout: 2000 });
    await wait(50);
    expect([...registered.values()].sort()).toEqual(['enhance', 'translate']);
    expect(page.enhanceScriptId && registered.get(page.enhanceScriptId)).toBe('enhance');
  });
});

describe('the window world', () => {
  it('is asked for once, and again only when the document it belonged to is gone', async () => {
    let stale = false;
    const { page, calls, newWorld } = fakePage('p1', ({ method, params }) => {
      if (method === 'Runtime.callFunctionOn' && stale && params.executionContextId === 5) {
        stale = false;
        return Promise.reject(new Error('Cannot find context with specified id'));
      }
      return undefined;
    });
    const b = bridge as unknown as Bridge;
    let n = 0;
    bridge.setServices({ feed: async () => ({ quota: [], rows: {}, groups: {}, n: ++n }) } as never);
    page.bindingCtx = 5;
    b.pages.set('p1', page);
    for (let i = 0; i < 3; i++) await b.pushFeed(page, true);
    const worlds = () => calls.filter((c) => c.method === 'Page.createIsolatedWorld').length;
    expect(worlds()).toBe(1);
    // The feed goes as an argument: no script is compiled per feed.
    const feeds = calls.filter((c) => c.method === 'Runtime.callFunctionOn');
    expect(feeds.length).toBe(3);
    expect(feeds[0]!.params.functionDeclaration).toContain('__zerogEnhance.feed(feed)');
    expect((feeds[0]!.params.arguments as Array<{ value: { at: string } }>)[0]!.value.at).toMatch(/^\d{4}-/);
    // A reload: the old context is gone, the next call finds out, asks once more and goes through.
    stale = true;
    newWorld(6);
    await b.pushFeed(page, true);
    expect(worlds()).toBe(2);
    expect(calls.filter((c) => c.method === 'Runtime.callFunctionOn').at(-1)!.params.executionContextId).toBe(6);
    expect(page.ctxId).toBe(6);
  });
});

describe('a tick over several windows', () => {
  let server: Server;
  let port = 0;
  beforeEach(async () => {
    server = createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(['hung', 'fine'].map((id) => ({ id, type: 'page', title: 'Antigravity', url: 'https://127.0.0.1:4881/', webSocketDebuggerUrl: `ws://127.0.0.1:${port}/page/${id}` }))));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as { port: number }).port;
  });
  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('looks after every window side by side: one that hangs holds up only itself', async () => {
    const release: Array<() => void> = [];
    const hung = fakePage('hung', ({ method, params }) =>
      method === 'Runtime.evaluate' && params.expression === CONFLICT_PROBE ? new Promise((r) => release.push(() => r({ result: { value: null } }))) : undefined,
    );
    const fine = fakePage('fine');
    const b = bridge as unknown as Bridge;
    b.pages.set('hung', hung.page);
    b.pages.set('fine', fine.page);
    b.probe = async () => ({ state: 'ok', port, browser: 'Chrome/152.0' });
    const done = vi.fn();
    void b.tick().then(done);
    await wait(150);
    // The healthy window got its turn (conflict check, binding) while the other one still hangs.
    expect(fine.calls.some((c) => c.method === 'Runtime.addBinding')).toBe(true);
    expect(hung.calls.some((c) => c.method === 'Runtime.addBinding')).toBe(false);
    expect(done).not.toHaveBeenCalled();
    // Once it answers, its turn comes too.
    for (const r of release) r();
    await wait(50);
    expect(hung.calls.some((c) => c.method === 'Runtime.addBinding')).toBe(true);
    expect(done).toHaveBeenCalled();
  });
});

describe('work started from a timer or an event', () => {
  it('a window request that fails past its own handling is logged, not left unhandled', async () => {
    const warn = vi.fn();
    const b = new NativeBridge({ version: 't', dataDir: dir, settings: () => settings, log: { ...(quiet as object), warn } as never, env: {} });
    const { page } = fakePage('p1');
    (b as unknown as { answer(): Promise<void> }).answer = () => Promise.reject(new Error('boom'));
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      (b as unknown as { onBinding(p: unknown, a: unknown): void }).onBinding(page, { name: '__zerogSend', payload: JSON.stringify({ id: 1, op: 'paste', args: {} }), executionContextId: 5 });
      await wait(30);
      expect(warn).toHaveBeenCalledWith('native', expect.stringContaining('window request paste failed: boom'));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
      await b.shutdown();
    }
  });

  it('a macOS auto-relaunch check that fails is logged, not left unhandled', async () => {
    const warn = vi.fn();
    const auto = new MacAutoRelaunch({
      stateDir: dir,
      platform: 'darwin',
      bridge: { safeMode: false, status: () => Promise.reject(new Error('endpoint gone')) } as never,
      settings: () => ({ ...DEFAULT_SETTINGS, nativeTranslate: true, nativeAutoRelaunchMac: true }),
      sessions: async () => [],
      actions: { record: async () => {} } as never,
      log: { ...(quiet as object), warn } as never,
    } as never);
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      auto.schedule(1);
      await wait(40);
      expect(warn).toHaveBeenCalledWith('native', 'macOS auto-relaunch failed: endpoint gone');
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
      auto.stop();
    }
  });
});
