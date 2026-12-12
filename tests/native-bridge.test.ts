// How the bridge talks to Antigravity's windows: once per document for its world, the runtime
// whose settings changed and only that one, and every window on its own time.
import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFLICT_PROBE, NativeBridge } from '../src/native/bridge';
import { ENHANCE_BINDING } from '../src/native/enhance';
import { createInbox, WINDOW_REQUESTS } from '../src/native/enhance/wire';
import { MacAutoRelaunch } from '../src/native/auto';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { Settings } from '../src/shared/api';

const quiet = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
type Call = { method: string; params: Record<string, unknown> };
type Bridge = {
  pages: Map<string, unknown>;
  running: boolean;
  feedTimer: unknown;
  tick(): Promise<void>;
  probe(): Promise<unknown>;
  pushFeed(page: unknown, force: boolean): Promise<void>;
  onBinding(page: unknown, params: unknown): void;
};

/** A window as the bridge keeps it, with a session that answers like Chromium (or hangs, or forgets its world). */
function fakePage(id: string, answer: (call: Call) => unknown = () => undefined) {
  const calls: Call[] = [];
  let world = 5;
  const page = {
    id,
    origin: 'https://127.0.0.1:4881',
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
        if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'f1', url: 'https://127.0.0.1:4881/' } } };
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

describe('a component setting in a window that runs the components', () => {
  const evaluated = (calls: Call[]) => calls.filter((c) => c.method === 'Runtime.evaluate' && String(c.params.expression).includes('__zgEnhance'));
  const configured = (calls: Call[]) => calls.filter((c) => c.method === 'Runtime.callFunctionOn' && String(c.params.functionDeclaration).includes('.configure(config)'));
  const registered = (calls: Call[]) => calls.filter((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument' && String(c.params.source).includes('__zgEnhance'));

  it('reaches them through configure(): the window compiles nothing, and its next documents start with it', async () => {
    const { page, calls } = fakePage('p1');
    page.enhanceScriptId = null;
    (bridge as unknown as Bridge).pages.set('p1', page);
    bridge.apply();
    await wait();
    expect(evaluated(calls)).toHaveLength(1);
    calls.length = 0;
    const before = settings.nativeUi.runGlow;
    settings = { ...settings, nativeUi: { ...settings.nativeUi, runGlow: !before } };
    bridge.apply();
    await wait();
    expect(evaluated(calls)).toEqual([]);
    const handed = configured(calls).map((c) => (c.params.arguments as Array<{ value: { features: { runGlow: boolean } } }>)[0]!.value);
    expect(handed.map((c) => c.features.runGlow)).toEqual([!before]);
    // A reload runs the registered script: it carries the new config, and only one is registered.
    const script = registered(calls);
    expect(script).toHaveLength(1);
    expect(String(script[0]!.params.source)).toContain(`"runGlow":${!before}`);
    expect(calls.filter((c) => c.method === 'Page.removeScriptToEvaluateOnNewDocument')).toHaveLength(1);
    expect(page.enhanceScriptId).toMatch(/^s\d+$/);
  });

  it('puts the whole script in again where they are gone from the document, without registering it again', async () => {
    let running = true;
    const { page, calls } = fakePage('p1', ({ method, params }) =>
      method === 'Runtime.callFunctionOn' && String(params.functionDeclaration).includes('.configure(config)') ? { result: { value: running ? { renders: 1 } : null } } : undefined,
    );
    page.enhanceScriptId = null;
    const b = bridge as unknown as Bridge & { inject(page: unknown, config: unknown, which: { translate: boolean; enhance: boolean }): Promise<void> };
    const components = { translate: false, enhance: true };
    b.pages.set('p1', page);
    bridge.apply();
    await wait();
    // Asked again with the same settings (heal, an earlier install stood down): configure only.
    calls.length = 0;
    await b.inject(page, null, components);
    expect(configured(calls)).toHaveLength(1);
    expect(evaluated(calls)).toEqual([]);
    expect(registered(calls)).toEqual([]);
    expect(page.enhanceStats).toEqual({ renders: 1 });
    // Something took them out of the document: the script is run there again; its registration stands.
    running = false;
    calls.length = 0;
    await b.inject(page, null, components);
    expect(evaluated(calls)).toHaveLength(1);
    expect(registered(calls)).toEqual([]);
    expect(calls.some((c) => c.method === 'Page.removeScriptToEvaluateOnNewDocument')).toBe(false);
  });
});

describe('safe mode', () => {
  it('takes the components out of the windows when its file appears, and lets them back once it is gone', async () => {
    const { page, calls } = fakePage('p1');
    const b = bridge as unknown as Bridge;
    b.pages.set('p1', page);
    bridge.apply();
    await wait();
    expect(installs(calls).sort()).toEqual(['enhance', 'translate']);
    expect(b.feedTimer).not.toBeNull();
    // A file, not a settings change: only the tick finds out.
    calls.length = 0;
    await writeFile(join(dir, 'safe-mode'), '');
    await b.tick();
    expect(calls.some((c) => c.method === 'Runtime.evaluate' && String(c.params.expression).includes('__zerogEnhance?.dispose()'))).toBe(true);
    expect(calls.filter((c) => c.method === 'Page.removeScriptToEvaluateOnNewDocument')).toHaveLength(2);
    expect(b.pages.size).toBe(0);
    expect(b.feedTimer).toBeNull();
    // Gone again: the windows get their data again (and their components on the tick that finds them).
    await rm(join(dir, 'safe-mode'));
    b.probe = async () => ({ state: 'missing' });
    await b.tick();
    expect(b.feedTimer).not.toBeNull();
  });
});

describe('requests from a window', () => {
  it('reach ZeroG only when they are ones the components make', async () => {
    const call = vi.fn(async () => ({ ok: true }));
    bridge.setServices({ feed: async () => ({}), call } as never);
    const { page, calls } = fakePage('p1');
    page.bindingCtx = 5;
    const send = (msg: unknown) => (bridge as unknown as Bridge).onBinding(page, { name: ENHANCE_BINDING, payload: JSON.stringify(msg), executionContextId: 5 });
    // A script in the window that found the binding asks for what the components never do.
    send({ id: 1, op: 'runExternalSubagent', args: { target: 'provider', prompt: 'x' } });
    send({ id: 2, op: 'constructor', args: {} });
    send({ id: 3, op: 'today', args: {} });
    await wait();
    expect(call.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['today']);
    const replies = calls
      .filter((c) => c.method === 'Runtime.callFunctionOn')
      .map((c) => (c.params.arguments as Array<{ value: unknown }>).map((a) => a.value))
      .sort((x, y) => Number(x[0]) - Number(y[0]));
    expect(replies).toEqual([
      [1, false, 'unknown request'],
      [2, false, 'unknown request'],
      [3, true, { ok: true }],
    ]);
  });

  it('allowed are exactly the ones the components make', () => {
    // The runtime and its modules in src/native/enhance/.
    const modules = join(__dirname, '../src/native/enhance');
    const src = [join(__dirname, '../src/native/enhance-runtime.ts'), ...readdirSync(modules).map((f) => join(modules, f))].map((f) => readFileSync(f, 'utf8')).join('\n');
    const sent = new Set<string>();
    const dynamic: string[] = [];
    for (const m of src.matchAll(/\brpc\b(?=[<(])/g)) {
      // The definition itself.
      if (/function\s+$/.test(src.slice(Math.max(0, m.index - 12), m.index))) continue;
      let i = m.index + 3;
      // Past the type argument, nested ones included (the '>' of an arrow is no bracket).
      if (src[i] === '<') {
        for (let depth = 0; i < src.length; i++) {
          if (src[i] === '<') depth++;
          else if (src[i] === '>' && src[i - 1] !== '=' && --depth === 0) {
            i++;
            break;
          }
        }
      }
      const arg = /^\(\s*(?:'([A-Za-z]+)'|([A-Za-z_$][\w$]*))/.exec(src.slice(i));
      expect(arg, src.slice(m.index, m.index + 80)).not.toBeNull();
      if (arg![1]) sent.add(arg![1]);
      else dynamic.push(arg![2]!);
    }
    // The one request named by a variable: its parameter's type says which it can be.
    expect(dynamic).toEqual(['op']);
    const union = /function updPutAway\([^)]*\bop: ([^)]+)\)/.exec(src)?.[1] ?? '';
    for (const m of union.matchAll(/'([A-Za-z]+)'/g)) sent.add(m[1]!);
    expect(sent.size).toBeGreaterThan(20);
    expect([...sent].sort()).toEqual([...WINDOW_REQUESTS].sort());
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
    const toggle = () => (settings = { ...settings, nativeUi: { ...settings.nativeUi, runGlow: !settings.nativeUi.runGlow } });
    for (let i = 0; i < 4; i++) {
      toggle();
      bridge.apply();
    }
    // Each install uses the settings as they are when its turn comes; they keep moving meanwhile, so
    // every turn has a new config to register.
    const send = page.session.send.getMockImplementation()!;
    page.session.send.mockImplementation(async (method: string, params: Record<string, unknown> = {}) => {
      if (method === 'Page.addScriptToEvaluateOnNewDocument' && String(params.source).includes('__zgEnhance')) toggle();
      return send(method, params);
    });
    await vi.waitFor(() => expect(calls.filter((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument').length).toBe(6), { timeout: 2000 });
    // Every queued install has finished.
    await (page as { injecting?: Promise<unknown> }).injecting;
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
    // The healthy window gets its turn (conflict check, binding) while the other one still hangs.
    await vi.waitFor(() => expect(fine.calls.some((c) => c.method === 'Runtime.addBinding')).toBe(true), { timeout: 5000 });
    expect(hung.calls.some((c) => c.method === 'Runtime.addBinding')).toBe(false);
    expect(done).not.toHaveBeenCalled();
    // Once it answers, its turn comes too.
    for (const r of release) r();
    await vi.waitFor(() => {
      expect(hung.calls.some((c) => c.method === 'Runtime.addBinding')).toBe(true);
      expect(done).toHaveBeenCalled();
    }, { timeout: 5000 });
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
      await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('native', expect.stringContaining('window request paste failed: boom')), { timeout: 3000 });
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
      await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('native', 'macOS auto-relaunch failed: endpoint gone'), { timeout: 3000 });
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
      auto.stop();
    }
  });
});
