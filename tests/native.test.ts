import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AutoShortcuts, LaunchFlagsUpkeep } from '../src/native/auto';
import { CONFLICT_PROBE, NativeBridge, runtimeConfig } from '../src/native/bridge';
import { isHubPage, portFileCandidates, probeEndpoint, readDevtoolsPort, safePath, type CdpTarget } from '../src/native/devtools';
import { NATIVE_TRANSLATION_LOCALES, translationFor } from '../src/native/i18n';
import { ZH_CN_BASE } from '../src/native/i18n/zh-cn-dict';
import { ZH_CN_TEMPLATES } from '../src/native/i18n/templates';
import { registerNativeRoutes } from '../src/native/routes';
import { ShortcutManager } from '../src/native/launch';
import { ActionLog } from '../src/server/store/actions';
import { DEFAULT_SETTINGS, SettingsStore } from '../src/server/store/settings';
import type { Handler } from '../src/server/http';
import type { NativeAction, NativeBrief, NativeStatus, Settings } from '../src/shared/api';

const quiet = { info() {}, warn() {}, error() {}, debug() {}, recent: () => [] } as never;

describe('devtools discovery', () => {
  it('knows where each platform writes DevToolsActivePort', () => {
    expect(portFileCandidates({ APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32', 'C:\\Users\\u')[0]).toBe(join('C:\\Users\\u\\AppData\\Roaming', 'Antigravity', 'DevToolsActivePort'));
    expect(portFileCandidates({}, 'darwin', '/Users/u')[0]).toBe(join('/Users/u', 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort'));
    expect(portFileCandidates({ XDG_CONFIG_HOME: '/x' }, 'linux', '/home/u')[0]).toBe(join('/x', 'Antigravity', 'DevToolsActivePort'));
    expect(portFileCandidates({ ZEROG_DEVTOOLS_PORT_FILE: '/o/p' }, 'linux', '/home/u')[0]).toBe('/o/p');
  });

  it('reads the port from the first line and rejects junk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zerog-port-'));
    try {
      const good = join(dir, 'good');
      const bad = join(dir, 'bad');
      await writeFile(good, '4878\n/devtools/browser/abc\n');
      await writeFile(bad, 'not a port\n');
      expect(await readDevtoolsPort([join(dir, 'missing'), good])).toBe(4878);
      expect(await readDevtoolsPort([bad])).toBeNull();
      expect(await readDevtoolsPort([join(dir, 'missing')])).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('only accepts the Antigravity window on the same loopback port', () => {
    const t = (over: Partial<CdpTarget>): CdpTarget => ({ id: '1', type: 'page', title: 'Antigravity', url: 'https://127.0.0.1:4881/', webSocketDebuggerUrl: 'ws://127.0.0.1:4878/devtools/page/1', ...over });
    expect(isHubPage(t({}), 4878)).toBe(true);
    expect(isHubPage(t({ url: 'https://127.0.0.1:4881/c/abc' }), 4878)).toBe(true);
    expect(isHubPage(t({ type: 'iframe' }), 4878)).toBe(false);
    expect(isHubPage(t({ url: 'plugin://zerog--hub-1/?token=x' }), 4878)).toBe(false);
    expect(isHubPage(t({ url: 'https://evil.example/' }), 4878)).toBe(false);
    expect(isHubPage(t({ webSocketDebuggerUrl: 'ws://10.0.0.2:4878/devtools/page/1' }), 4878)).toBe(false);
    expect(isHubPage(t({ webSocketDebuggerUrl: 'ws://127.0.0.1:9999/devtools/page/1' }), 4878)).toBe(false);
    expect(isHubPage(t({ webSocketDebuggerUrl: undefined }), 4878)).toBe(false);
  });

  it('only accepts an HTTP window on the exact loopback language server port in Antigravity 2.40', () => {
    const hub = { id: 'h', type: 'page', title: 'Antigravity', url: 'http://127.0.0.1:1793/', webSocketDebuggerUrl: 'ws://127.0.0.1:1785/devtools/page/h' };
    expect(isHubPage(hub, 1785, 'localhost:1793')).toBe(true);
    expect(isHubPage({ ...hub, url: hub.url + 'c/abc?token=test' }, 1785, '127.0.0.1:1793')).toBe(true);
    for (const address of [undefined, null, '', 'localhost:1785', 'localhost:17930', 'remote.example:1793', 'localhost:1793/path', 'localhost:1793@host:1793']) {
      expect(isHubPage(hub, 1785, address)).toBe(false);
    }
    for (const url of ['http://127.0.0.1:8080/', 'http://remote.example:1793/', 'http://user@127.0.0.1:1793/', 'ftp://127.0.0.1:1793/', 'data:,', 'invalid']) {
      expect(isHubPage({ ...hub, url }, 1785, 'localhost:1793')).toBe(false);
    }
    expect(isHubPage({ ...hub, type: 'iframe' }, 1785, 'localhost:1793')).toBe(false);
    expect(isHubPage(hub, 1793, 'localhost:1793')).toBe(false);
    expect(isHubPage({ ...hub, url: 'https://127.0.0.1:4881/' }, 1785, 'localhost:1793')).toBe(true);
  });

  it('drops tokens and conversation ids from page paths', () => {
    expect(safePath('https://127.0.0.1:4881/c/0b9f-1?token=secret#x')).toBe('/c/…');
    expect(safePath('https://127.0.0.1:4881/customizations?x=1')).toBe('/customizations');
    expect(safePath('nonsense')).toBe('');
  });

  describe('endpoint probe', () => {
    let server: Server;
    let port = 0;
    let ua = '';
    beforeAll(async () => {
      server = createServer((req, res) => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(req.url === '/json/version' ? { Browser: 'Chrome/152.0', 'User-Agent': ua } : []));
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      port = (server.address() as { port: number }).port;
    });
    afterAll(() => new Promise<void>((r) => server.close(() => r())));

    it('confirms Antigravity by its user agent', async () => {
      ua = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Antigravity/2.38.0 Chrome/152.0.0.0 Electron/44.9.1 Safari/537.36';
      expect(await probeEndpoint(port)).toEqual({ state: 'ok', port, browser: 'Antigravity/2.38.0 Chrome/152.0.0.0' });
    });

    it('refuses a port that belongs to another program', async () => {
      ua = 'Mozilla/5.0 Chrome/152.0.0.0 Safari/537.36';
      expect((await probeEndpoint(port)).state).toBe('foreign');
    });

    it('reports missing and unreachable ports', async () => {
      expect((await probeEndpoint(null)).state).toBe('missing');
      const closed = createServer();
      await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
      const dead = (closed.address() as { port: number }).port;
      await new Promise<void>((r) => closed.close(() => r()));
      expect((await probeEndpoint(dead, 500)).state).toBe('unreachable');
    });
  });
});

describe('native translation tables', () => {
  it('exist for the twelve languages, not for English or the others', () => {
    expect(NATIVE_TRANSLATION_LOCALES).toEqual(['zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'ru', 'vi', 'tr', 'th']);
    expect(translationFor('en')).toBeNull();
    expect(translationFor('it')).toBeNull();
    const cn = translationFor('zh-CN')!;
    const tw = translationFor('zh-TW')!;
    expect(Object.keys(cn.dict).length).toBeGreaterThan(700);
    expect(Object.keys(tw.dict)).toEqual(Object.keys(cn.dict));
    expect(tw.templates.length).toBe(cn.templates.length);
    expect(translationFor('zh-CN')).toBe(cn);
  });

  it('every template compiles, has its groups, and nothing maps to itself', () => {
    for (const [source, flags, replacement] of ZH_CN_TEMPLATES) {
      const re = new RegExp(source, flags);
      expect(source.startsWith('^') && source.endsWith('$'), source).toBe(true);
      // A lost backslash in the TS source ('\d' → 'd') would silently change the pattern.
      expect(source, source).not.toMatch(/(^|[^\\])\(d\+/);
      const groups = new RegExp(`${re.source}|`).exec('')!.length - 1;
      for (const m of replacement.matchAll(/\{(\d)/g)) expect(Number(m[1]), source).toBeLessThanOrEqual(groups);
    }
    for (const [en, value] of Object.entries(ZH_CN_BASE)) {
      const zh = typeof value === 'string' ? value : value[0];
      expect(zh.trim(), en).not.toBe('');
    }
  });
});

describe('native settings and config', () => {
  it('translation is on by default (Antigravity opens in the interface language) and can be switched off', async () => {
    expect(DEFAULT_SETTINGS.nativeTranslate).toBe(true);
    expect(DEFAULT_SETTINGS.languageFollowsSystem).toBe(true);
    const dir = await mkdtemp(join(tmpdir(), 'zerog-native-settings-'));
    try {
      const store = new SettingsStore(dir);
      await store.load();
      const seen: boolean[] = [];
      store.subscribe((next) => seen.push(next.nativeTranslate));
      await store.update({ nativeTranslate: false });
      expect(store.get().nativeTranslate).toBe(false);
      expect(seen).toEqual([false]);
      await expect(store.update({ nativeTranslate: 'yes' })).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('builds a runtime config only when there is something to run', () => {
    const s = (over: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...over });
    expect(runtimeConfig(s({ nativeTranslate: false }), 'v')).toBeNull();
    expect(runtimeConfig(s({ nativeTranslate: true, language: 'en' }), 'v')).toBeNull();
    const cfg = runtimeConfig(s({ nativeTranslate: true, language: 'zh-CN' }), 'v', {})!;
    expect(cfg.translate?.lang).toBe('zh-CN');
    expect(cfg.collectMisses).toBe(false);
    expect(runtimeConfig(s({ nativeTranslate: true, language: 'zh-TW' }), 'v', { ZEROG_NATIVE_MISSES: '1' })!.collectMisses).toBe(true);
  });
});

describe('native routes', () => {
  let dir: string;
  let routes: Map<string, Handler>;
  const settings: Settings = { ...DEFAULT_SETTINGS, nativeTranslate: true, language: 'zh-CN' };
  const call = (key: string, body: unknown = {}) => routes.get(key)!({ url: new URL('http://x/'), method: 'POST', body: async () => body });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerog-native-routes-'));
    // No port file: the bridge must report "missing" and never connect anywhere.
    const env = { ZEROG_DEVTOOLS_PORT_FILE: join(dir, 'none'), APPDATA: join(dir, 'none'), ZEROG_ANTIGRAVITY_EXE: join(dir, 'Antigravity.exe') };
    const bridge = new NativeBridge({ version: 't', dataDir: dir, settings: () => settings, log: quiet, env });
    routes = new Map();
    registerNativeRoutes(routes, {
      bridge,
      // An empty folder instead of this machine's Desktop and Start menu: the test must not depend on what is installed.
      shortcuts: new ShortcutManager(join(dir, 'state'), [{ kind: 'desktop', path: join(dir, 'desktop') }]),
      stateDir: join(dir, 'state'),
      actions: new ActionLog<NativeAction>(dir, 'native-actions.json'),
      sessions: async () => [{ id: 'a', running: true } as never],
      log: quiet,
      env,
    });
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('reports status without an enhanced-mode Antigravity', async () => {
    const res = await routes.get('GET /api/native')!({ url: new URL('http://x/'), method: 'GET', body: async () => ({}) });
    const status = (res as { data: import('../src/shared/api').NativeStatus }).data;
    expect(status.endpoint.state).toBe('missing');
    expect(status.windows).toEqual([]);
    expect(status.translate).toEqual({ enabled: true, language: 'zh-CN', available: true, builtIn: true, custom: 0, collecting: false });
    expect(status.launch.manualCommand).toContain('--remote-debugging-port=0');
  });

  it('answers the brief status, which the panel polls on every page, without the launch scan', async () => {
    const env = { ZEROG_DEVTOOLS_PORT_FILE: join(dir, 'none'), APPDATA: join(dir, 'none'), ZEROG_ANTIGRAVITY_EXE: join(dir, 'Antigravity.exe') };
    const bridge = new NativeBridge({ version: 't', dataDir: dir, settings: () => settings, log: quiet, env });
    // On Windows the shortcut scan starts PowerShell: count it instead.
    let scans = 0;
    const shortcuts = { supported: true, list: async () => (scans++, []), managed: async () => (scans++, []) };
    const own = new Map<string, Handler>();
    registerNativeRoutes(own, { bridge, shortcuts: shortcuts as never, stateDir: join(dir, 'state'), actions: new ActionLog<NativeAction>(dir, 'native-actions.json'), sessions: async () => [], log: quiet, env });
    const get = async <T>(key: string) => ((await own.get(key)!({ url: new URL('http://x/'), method: 'GET', body: async () => ({}) })) as { data: T }).data;

    const brief = await get<NativeBrief>('GET /api/native/brief');
    expect(scans).toBe(0);
    expect(brief.launch).toEqual({ supported: true, exe: env.ZEROG_ANTIGRAVITY_EXE });
    const { launch, ...full } = await get<NativeStatus>('GET /api/native');
    expect(scans, 'the full status still lists the shortcuts').toBeGreaterThan(0);
    expect({ ...brief, checkedAt: '' }).toEqual({ ...full, checkedAt: '', launch: { supported: launch.supported, exe: launch.exe } });
  });

  it('write actions need an explicit confirm', async () => {
    await expect(call('POST /api/native/relaunch', {})).rejects.toMatchObject({ status: 400, code: 'confirm_required' });
    await expect(call('POST /api/native/shortcuts', { action: 'apply' })).rejects.toMatchObject({ status: 400, code: 'confirm_required' });
    await expect(call('POST /api/native/shortcuts', { action: 'delete', confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
  });

  it.runIf(process.platform === 'win32')('relaunch refuses while tasks run unless the user accepted that', async () => {
    await expect(call('POST /api/native/relaunch', { confirm: true })).rejects.toMatchObject({ status: 409, code: 'tasks_running' });
  });

  it('safe mode keeps the bridge from running', async () => {
    await writeFile(join(dir, 'safe-mode'), '');
    const bridge = new NativeBridge({ version: 't', dataDir: dir, settings: () => settings, log: quiet, env: {} });
    expect(bridge.safeMode).toBe(true);
    bridge.apply();
    const status = await bridge.status();
    expect(status.safeMode).toBe(true);
    expect(status.active).toBe(false);
    await bridge.shutdown();
    await rm(join(dir, 'safe-mode'));
  });
});

describe('automatic enhanced-mode shortcuts', () => {
  const make = (over: Partial<Settings> = {}, safe = false) => {
    let current: Settings = { ...DEFAULT_SETTINGS, language: 'zh-CN', ...over };
    const calls: string[] = [];
    const recorded: unknown[] = [];
    const shortcuts = {
      supported: true,
      ensure: async () => {
        calls.push('ensure');
        return [{ path: 'a.lnk', ok: true, changed: true }, { path: 'b.lnk', ok: true, changed: false, note: 'already' }];
      },
    };
    const auto = new AutoShortcuts({
      bridge: { safeMode: safe } as never,
      shortcuts: shortcuts as never,
      actions: { record: async (a: unknown) => void recorded.push(a) } as never,
      settings: () => current,
      log: quiet,
    });
    return { auto, calls, recorded, set: (s: Partial<Settings>) => (current = { ...current, ...s }) };
  };

  it('runs by default and records what it changed', async () => {
    const { auto, calls, recorded } = make();
    expect(auto.wanted()).toBe(true);
    await auto.run();
    expect(calls).toEqual(['ensure']);
    expect(recorded).toEqual([{ action: 'shortcuts-auto', ok: true, detail: '1 changed, 0 failed' }]);
  });

  it('does nothing when the translation is off, has no table, or in safe mode', async () => {
    for (const { auto, calls } of [make({ nativeTranslate: false }), make({ language: 'en' }), make({}, true)]) {
      expect(auto.wanted()).toBe(false);
      await auto.run();
      expect(calls).toEqual([]);
    }
  });

  it('merges overlapping runs', async () => {
    const { auto, calls } = make();
    await Promise.all([auto.run(), auto.run(), auto.run()]);
    expect(calls).toEqual(['ensure']);
  });
});

describe('keeping launch flags up to date', () => {
  it('refreshes what ZeroG made, records it, and runs once more for a change that came in meanwhile', async () => {
    const recorded: unknown[] = [];
    let calls = 0;
    let release: () => void = () => {};
    const shortcuts = {
      refresh: async () => {
        calls++;
        if (calls === 1) await new Promise<void>((r) => (release = r));
        return calls === 1 ? [{ path: 'a.lnk', ok: true, changed: true }] : [{ path: 'b.lnk', ok: false, changed: false, error: 'access denied' }];
      },
    };
    const upkeep = new LaunchFlagsUpkeep({ shortcuts, actions: { record: async (a: unknown) => void recorded.push(a) } as never, log: quiet });
    const first = upkeep.run();
    const second = upkeep.run();
    const third = upkeep.run();
    release();
    await Promise.all([first, second, third]);
    expect(calls).toBe(2);
    expect(recorded).toEqual([
      { action: 'shortcuts-auto', ok: true, detail: 'launch flags: 1 changed, 0 failed' },
      { action: 'shortcuts-auto', ok: false, detail: 'launch flags: 0 changed, 1 failed: access denied' },
    ]);
  });

  it('records nothing when everything is up to date, and survives a failing refresh', async () => {
    const recorded: unknown[] = [];
    let fail = false;
    const upkeep = new LaunchFlagsUpkeep({
      shortcuts: { refresh: async () => (fail ? Promise.reject(new Error('PowerShell timed out')) : []) },
      actions: { record: async (a: unknown) => void recorded.push(a) } as never,
      log: quiet,
    });
    await upkeep.run();
    fail = true;
    await upkeep.run();
    expect(recorded).toEqual([]);
  });
});

/** Tiny RFC-6455 loopback server that speaks just enough CDP for NativeBridge tests. */
async function startMockCdp(handler: (method: string, params: Record<string, unknown>) => unknown, url = 'https://127.0.0.1:4881/') {
  const sockets = new Set<Duplex>();
  let port = 0;
  const encodeFrame = (text: string): Buffer => {
    const body = Buffer.from(text, 'utf8');
    const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 0xff]);
    return Buffer.concat([head, body]);
  };
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/json/version') {
      res.end(JSON.stringify({ Browser: 'Chrome/152.0', 'User-Agent': 'Antigravity/2.38.0 Chrome/152.0.0.0' }));
    } else if (req.url === '/json/list') {
      res.end(JSON.stringify([{ id: 'p1', type: 'page', title: 'Antigravity', url, webSocketDebuggerUrl: `ws://127.0.0.1:${port}/page/p1` }]));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let buf = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const opcode = buf[0]! & 0x0f;
        const masked = (buf[1]! & 0x80) !== 0;
        let len = buf[1]! & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          off = 10;
        }
        const need = off + (masked ? 4 : 0) + len;
        if (buf.length < need) return;
        const mask = masked ? buf.subarray(off, off + 4) : null;
        const payload = Buffer.from(buf.subarray(off + (masked ? 4 : 0), need));
        buf = buf.subarray(need);
        if (mask) for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ mask[i & 3]!;
        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode !== 0x1) continue;
        const msg = JSON.parse(payload.toString('utf8')) as { id: number; method: string; params?: Record<string, unknown> };
        const result = msg.method === 'Page.getFrameTree' ? { frameTree: { frame: { id: 'f1', url } } } : handler(msg.method, msg.params ?? {});
        socket.write(encodeFrame(JSON.stringify({ id: msg.id, result: result ?? {} })));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
  return {
    port,
    close: async () => {
      for (const s of sockets) s.destroy();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}

describe('NativeBridge window discovery', () => {
  it('attaches translation to the 2.40 HTTP hub only while its port matches the host', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zerog-http-hub-'));
    const portFile = join(dir, 'DevToolsActivePort');
    let address: string | null = null;
    const scripts: string[] = [];
    const cdp = await startMockCdp((method, params) => {
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 7 };
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: String(scripts.push(String(params.source))) };
      if (method === 'Runtime.evaluate') return { result: { value: null } };
      return {};
    }, 'http://127.0.0.1:1793/');
    const bridge = new NativeBridge({
      version: 't', dataDir: dir, settings: () => ({ ...DEFAULT_SETTINGS, nativeTranslate: true, language: 'zh-CN' }),
      log: quiet, env: { ZEROG_DEVTOOLS_PORT_FILE: portFile }, languageServerAddress: () => address,
    });
    const tick = () => (bridge as unknown as { tick(): Promise<void> }).tick();
    try {
      await writeFile(portFile, String(cdp.port));
      await tick();
      expect(scripts).toHaveLength(0);
      address = 'localhost:1793';
      await tick();
      expect((await bridge.status()).windows).toHaveLength(1);
      expect(scripts.some((source) => source.includes('帮我构建一个 Web 应用'))).toBe(true);
      expect(scripts.every((source) => source.startsWith('if (window === window.top && location.origin === "http://127.0.0.1:1793")'))).toBe(true);
      address = 'localhost:1794';
      await tick();
      expect((await bridge.status()).windows).toHaveLength(0);
    } finally {
      await bridge.shutdown();
      await cdp.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('NativeBridge conflict detection and stand-down', () => {
  it('pauses injection when another window plugin is active, and resumes if overridden with ZEROG_ALLOW_CONFLICT=1', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zerog-conflict-'));
    const portFile = join(dir, 'DevToolsActivePort');
    const calls: string[] = [];
    let otherActive = true;
    const cdp = await startMockCdp((method, params) => {
      calls.push(method);
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 7 };
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: `s-${calls.length}` };
      if (method === 'Runtime.evaluate') {
        const expr = String(params.expression ?? '');
        if (expr === CONFLICT_PROBE) return { result: { value: otherActive ? 'agy-powertools' : null } };
        return { result: { value: { active: true, applied: 0, restored: 0, batches: 0, busyMs: 0, maxBatchMs: 0, errors: 0, tripped: null, startedAt: 0, misses: 0, version: 't', lang: 'zh-CN' } } };
      }
      return {};
    });
    await writeFile(portFile, `${cdp.port}\n/devtools/browser/test\n`);
    const settings: Settings = { ...DEFAULT_SETTINGS, nativeTranslate: true };
    const bridge = new NativeBridge({ version: 't', dataDir: dir, settings: () => settings, log: quiet, env: { ZEROG_DEVTOOLS_PORT_FILE: portFile } });
    try {
      bridge.apply();
      // The first tick finds the conflict; status() waits for a tick that is still running.
      await vi.waitFor(async () => expect((await bridge.status()).windows[0]?.conflict).toBe('agy-powertools'), { timeout: 5000 });
      const st = await bridge.status();
      expect(st.windows).toHaveLength(1);
      expect(st.windows[0]!.conflict).toBe('agy-powertools');
      expect(st.windows[0]!.stats).toBeNull();
      expect(st.windows[0]!.enhance).toBeNull();
      expect(calls).not.toContain('Page.addScriptToEvaluateOnNewDocument');

      // Explicit override lets injection proceed even when the other plugin is present.
      const forcedCalls: string[] = [];
      const prevLen = calls.length;
      const forced = new NativeBridge({
        version: 't',
        dataDir: dir,
        settings: () => settings,
        log: quiet,
        env: { ZEROG_DEVTOOLS_PORT_FILE: portFile, ZEROG_ALLOW_CONFLICT: '1' },
      });
      forced.apply();
      await vi.waitFor(() => expect(calls.slice(prevLen)).toContain('Page.addScriptToEvaluateOnNewDocument'), { timeout: 5000 });
      // The script goes in during the first tick: let that tick finish before shutting down.
      await forced.status();
      forcedCalls.push(...calls.slice(prevLen));
      expect(forcedCalls).toContain('Page.addScriptToEvaluateOnNewDocument');
      await forced.shutdown();
    } finally {
      otherActive = false;
      await bridge.shutdown();
      await cdp.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('stands down an already-injected window if a conflicting plugin attaches later', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zerog-conflict-late-'));
    const portFile = join(dir, 'DevToolsActivePort');
    const removed: string[] = [];
    let disposed = false;
    let otherActive = false;
    let seq = 0;
    const cdp = await startMockCdp((method, params) => {
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 9 };
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: `id-${++seq}` };
      if (method === 'Page.removeScriptToEvaluateOnNewDocument') {
        removed.push(String(params.identifier ?? ''));
        return {};
      }
      if (method === 'Runtime.evaluate') {
        const expr = String(params.expression ?? '');
        if (expr === CONFLICT_PROBE) return { result: { value: otherActive ? 'agy-powertools' : null } };
        if (expr.includes('__zerogNative?.dispose()')) {
          disposed = true;
          return { result: { value: true } };
        }
        return { result: { value: { native: true, enhance: true } } };
      }
      return {};
    });
    await writeFile(portFile, `${cdp.port}\n/devtools/browser/test\n`);
    const settings: Settings = { ...DEFAULT_SETTINGS, nativeTranslate: true, language: 'zh-CN' };
    const bridge = new NativeBridge({ version: 't', dataDir: dir, settings: () => settings, log: quiet, env: { ZEROG_DEVTOOLS_PORT_FILE: portFile } });
    try {
      bridge.apply();
      // Both scripts go in during the first tick; status() then waits for that tick to finish,
      // so the tick called below never overlaps it.
      await vi.waitFor(() => expect(seq).toBeGreaterThanOrEqual(2), { timeout: 5000 });
      await bridge.status();
      expect(seq).toBe(2);
      // Now the other plugin attaches: invoke the bridge tick directly to verify immediate stand-down.
      otherActive = true;
      await (bridge as unknown as { tick(): Promise<void> }).tick();
      expect(disposed).toBe(true);
      expect(removed).toEqual(['id-1', 'id-2']);
      const st = await bridge.status();
      expect(st.windows[0]!.conflict).toBe('agy-powertools');
      // And once the other plugin leaves, ZeroG resumes automatically on the next tick.
      otherActive = false;
      await (bridge as unknown as { tick(): Promise<void> }).tick();
      expect(seq).toBe(4);
    } finally {
      await bridge.shutdown();
      await cdp.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
