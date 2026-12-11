import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { createServer as createTcpServer, connect as netConnect, type Server as TcpServer, type Socket } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../src/server/logger.js';
import type { Handler, RequestContext } from '../src/server/http.js';
import { ProxyRelay, maskProxyUrl, parseProxyUrl } from '../src/server/proxy-relay.js';
import { ProxyManager, RELAY_PORT_MAX, RELAY_PORT_MIN, buildLaunchFlags, detectLocalProxies, testProxy } from '../src/server/proxy.js';
import { registerProxyRoutes } from '../src/server/proxy-routes.js';
import { DEFAULT_SETTINGS, SettingsSchema, SettingsStore, exportSettings } from '../src/server/store/settings.js';
import type { ProxySettings, ProxyStatusResponse } from '../src/shared/api.js';

function listenHttp(server: HttpServer): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve((server.address() as { port: number }).port);
    });
  });
}

function listenTcp(server: TcpServer): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve((server.address() as { port: number }).port);
    });
  });
}

function closeServer(server: HttpServer | TcpServer): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

/** Minimal HTTP CONNECT proxy supporting Basic auth verification. */
async function startAuthHttpProxy(expectedAuth: string | null): Promise<{ server: HttpServer; port: number; seenAuth: string[] }> {
  const seenAuth: string[] = [];
  const server = createHttpServer((_req, res) => {
    res.writeHead(405);
    res.end();
  });
  server.on('connect', (req, clientSock, head) => {
    const auth = req.headers['proxy-authorization'] ?? '';
    seenAuth.push(auth);
    if (expectedAuth && auth !== expectedAuth) {
      clientSock.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="test"\r\n\r\n');
      return;
    }
    const [host, portStr] = (req.url ?? '').split(':');
    const upstream = netConnect({ host: host!, port: Number(portStr) }, () => {
      clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(clientSock);
      clientSock.pipe(upstream);
    });
    upstream.on('error', () => clientSock.destroy());
    clientSock.on('error', () => upstream.destroy());
  });
  const port = await listenHttp(server);
  return { server, port, seenAuth };
}

/** Minimal RFC 1928 / RFC 1929 SOCKS5 proxy supporting username/password authentication. */
async function startAuthSocks5Proxy(expectedUser: string, expectedPass: string): Promise<{ server: TcpServer; port: number }> {
  const server = createTcpServer((client: Socket) => {
    let stage: 'greeting' | 'auth' | 'connect' | 'tunnel' = 'greeting';
    let buf = Buffer.alloc(0);
    let upstream: Socket | null = null;

    const processBuf = () => {
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const n = buf[1]!;
        if (buf.length < 2 + n) return;
        const methods = [...buf.subarray(2, 2 + n)];
        buf = buf.subarray(2 + n);
        if (!methods.includes(0x02)) {
          client.end(Buffer.from([0x05, 0xff]));
          return;
        }
        client.write(Buffer.from([0x05, 0x02]));
        stage = 'auth';
      }
      if (stage === 'auth') {
        if (buf.length < 2) return;
        const uLen = buf[1]!;
        if (buf.length < 2 + uLen + 1) return;
        const pLen = buf[2 + uLen]!;
        if (buf.length < 3 + uLen + pLen) return;
        const u = buf.subarray(2, 2 + uLen).toString('utf8');
        const p = buf.subarray(3 + uLen, 3 + uLen + pLen).toString('utf8');
        buf = buf.subarray(3 + uLen + pLen);
        if (u !== expectedUser || p !== expectedPass) {
          client.end(Buffer.from([0x01, 0x01]));
          return;
        }
        client.write(Buffer.from([0x01, 0x00]));
        stage = 'connect';
      }
      if (stage === 'connect') {
        if (buf.length < 5) return;
        const atyp = buf[3]!;
        let host = '';
        let offset = 4;
        if (atyp === 0x01) {
          if (buf.length < 10) return;
          host = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`;
          offset = 8;
        } else if (atyp === 0x03) {
          const len = buf[4]!;
          if (buf.length < 5 + len + 2) return;
          host = buf.subarray(5, 5 + len).toString('utf8');
          offset = 5 + len;
        } else {
          client.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          return;
        }
        const port = buf.readUInt16BE(offset);
        const rest = buf.subarray(offset + 2);
        buf = Buffer.alloc(0);
        stage = 'tunnel';
        upstream = netConnect({ host, port }, () => {
          client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          if (rest.length) upstream!.write(rest);
          upstream!.pipe(client);
          client.pipe(upstream!);
        });
        upstream.on('error', () => client.destroy());
      }
    };

    client.on('data', (chunk) => {
      if (stage === 'tunnel') return;
      buf = Buffer.concat([buf, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
      processBuf();
    });
    client.on('error', () => upstream?.destroy());
  });
  const port = await listenTcp(server);
  return { server, port };
}

describe('proxy parsing, masking and launch flags', () => {
  it('parses http, https, socks5 and socks5h URLs and masks credentials', () => {
    const p1 = parseProxyUrl('http://alice:s3cr3t@127.0.0.1:7890');
    expect(p1).toMatchObject({ protocol: 'http:', host: '127.0.0.1', port: 7890, username: 'alice', password: 's3cr3t', hasAuth: true, cleanUrl: 'http://127.0.0.1:7890' });
    expect(maskProxyUrl('http://alice:s3cr3t@127.0.0.1:7890')).toBe('http://alice:•••@127.0.0.1:7890');
    expect(parseProxyUrl('socks5h://127.0.0.1:10808')?.cleanUrl).toBe('socks5h://127.0.0.1:10808');
    expect(parseProxyUrl('ftp://127.0.0.1:21')).toBeNull();
    expect(parseProxyUrl('http://127.0.0.1:7890\n--evil')).toBeNull();
  });

  it('refuses to place proxy credentials into Antigravity launch argv', () => {
    expect(buildLaunchFlags({ debugFlag: '--remote-debugging-port=0', proxyUrl: 'http://user:pass@127.0.0.1:7890', forceHttp1: true })).toEqual([
      '--remote-debugging-port=0',
      '--disable-http2',
    ]);
    expect(buildLaunchFlags({ debugFlag: '--remote-debugging-port=0', proxyUrl: 'http://127.0.0.1:7890', forceHttp1: true })).toEqual([
      '--remote-debugging-port=0',
      '--proxy-server=http://127.0.0.1:7890',
      '--disable-http2',
    ]);
  });
});

describe('ProxyRelay, detectLocalProxies and testProxy', () => {
  const servers: (HttpServer | TcpServer)[] = [];
  const relays: ProxyRelay[] = [];

  afterEach(async () => {
    for (const r of relays.splice(0)) await r.stop();
    for (const s of servers.splice(0)) await closeServer(s);
  });

  it('relays CONNECT through an authenticated HTTP upstream without leaking creds to clients', async () => {
    const target = createHttpServer((_req, res) => {
      res.writeHead(204);
      res.end();
    });
    servers.push(target);
    const targetPort = await listenHttp(target);

    const expected = `Basic ${Buffer.from('demo:pw123').toString('base64')}`;
    const upstream = await startAuthHttpProxy(expected);
    servers.push(upstream.server);

    const relay = new ProxyRelay();
    relays.push(relay);
    const parsed = parseProxyUrl(`http://demo:pw123@127.0.0.1:${upstream.port}`)!;
    const localUrl = await relay.start(parsed);
    expect(localUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    // Client connects through the unauthenticated local relay -> upstream receives Basic auth
    const res = await testProxy(localUrl, { targetUrl: `http://127.0.0.1:${targetPort}/generate_204`, forceHttp1: true });
    expect(res.ok).toBe(true);
    expect(res.targetStatus).toBe(204);
    expect(upstream.seenAuth).toContain(expected);

    // Wrong credentials directly fail with HTTP 407
    const bad = await testProxy(`http://demo:wrong@127.0.0.1:${upstream.port}`, { targetUrl: `http://127.0.0.1:${targetPort}/generate_204` });
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/407/);
  });

  it('relays CONNECT through an authenticated SOCKS5 upstream (RFC 1928/1929)', async () => {
    const target = createHttpServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    servers.push(target);
    const targetPort = await listenHttp(target);

    const socks = await startAuthSocks5Proxy('sockuser', 'sockpass');
    servers.push(socks.server);

    const relay = new ProxyRelay();
    relays.push(relay);
    const parsed = parseProxyUrl(`socks5://sockuser:sockpass@127.0.0.1:${socks.port}`)!;
    const localUrl = await relay.start(parsed);

    const viaRelay = await testProxy(localUrl, { targetUrl: `http://127.0.0.1:${targetPort}/` });
    expect(viaRelay.ok).toBe(true);
    expect(viaRelay.targetStatus).toBe(200);

    const badSocks = await testProxy(`socks5://sockuser:bad@127.0.0.1:${socks.port}`, { targetUrl: `http://127.0.0.1:${targetPort}/` });
    expect(badSocks.ok).toBe(false);
    expect(badSocks.error).toMatch(/SOCKS5/);
  });

  it('forwards absolute-form requests but refuses a path-only request line, as a web page sends it', async () => {
    const target = createHttpServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    servers.push(target);
    const targetPort = await listenHttp(target);
    const upstream = await startAuthHttpProxy(`Basic ${Buffer.from('demo:pw123').toString('base64')}`);
    servers.push(upstream.server);
    const relay = new ProxyRelay();
    relays.push(relay);
    const localUrl = await relay.start(parseProxyUrl(`http://demo:pw123@127.0.0.1:${upstream.port}`)!);
    const relayPort = Number(new URL(localUrl).port);

    /** Sends one raw request line to the relay and returns the status code it answers with. */
    const send = (requestLine: string) =>
      new Promise<number>((resolve, reject) => {
        const sock = netConnect({ host: '127.0.0.1', port: relayPort }, () => {
          sock.write(`${requestLine}\r\nHost: 127.0.0.1:${targetPort}\r\nConnection: close\r\n\r\n`);
        });
        let buf = '';
        sock.on('data', (chunk) => {
          buf += chunk.toString('latin1');
          const m = /^HTTP\/1\.1 (\d{3})/.exec(buf);
          if (m) {
            sock.destroy();
            resolve(Number(m[1]));
          }
        });
        sock.once('error', reject);
      });

    expect(await send(`GET http://127.0.0.1:${targetPort}/ HTTP/1.1`)).toBe(200);
    const seen = upstream.seenAuth.length;
    // What a browser tab sends when it fetches http://127.0.0.1:<relay port>/ (also after DNS rebinding).
    expect(await send('GET / HTTP/1.1')).toBe(400);
    expect(upstream.seenAuth.length).toBe(seen);
  });

  it('deduplicates env, system and listening port candidates in detectLocalProxies', async () => {
    const list = await detectLocalProxies({
      env: { HTTPS_PROXY: 'http://127.0.0.1:7890' },
      platform: 'linux',
      systemProxies: async () => [{ url: 'socks5://127.0.0.1:10808', protocol: 'socks5', port: 10808, source: 'system', label: 'System' }],
      ports: [
        { port: 7890, protocol: 'http', label: 'Clash' },
        { port: 6152, protocol: 'http', label: 'Surge' },
      ],
      probe: async (_h, port) => port === 7890 || port === 6152,
    });
    expect(list.map((x) => x.url)).toEqual(['http://127.0.0.1:7890', 'socks5://127.0.0.1:10808', 'http://127.0.0.1:6152']);
  });
});

describe('ProxyManager: the relay keeps its port across starts', () => {
  let dir: string;
  const managers: ProxyManager[] = [];
  const servers: TcpServer[] = [];
  const cfg: ProxySettings = { enabled: true, url: 'http://alice:secret@127.0.0.1:7890', forceHttp1: false };
  const log = createLogger('error');
  // Each test gets its own stretch of the range so parallel files never collide.
  let next = RELAY_PORT_MIN + Math.floor(Math.random() * 6000);
  const freshPorts = () => () => next++;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerog-relay-'));
  });
  afterEach(async () => {
    for (const m of managers.splice(0)) await m.stop();
    for (const s of servers.splice(0)) await closeServer(s);
    await rm(dir, { recursive: true, force: true });
  });

  const manager = (extra: Partial<ConstructorParameters<typeof ProxyManager>[0]> = {}) => {
    const m = new ProxyManager({ settings: () => cfg, log, debugFlag: '--remote-debugging-port=0', stateFile: join(dir, 'proxy-relay.json'), pickPort: freshPorts(), ...extra });
    managers.push(m);
    return m;
  };

  it('picks a port outside the ephemeral range once and listens there again on the next start', async () => {
    const first = manager();
    await first.sync();
    const url = first.effectiveProxyUrl();
    const port = Number(new URL(url!).port);
    expect(port).toBeGreaterThanOrEqual(RELAY_PORT_MIN);
    expect(port).toBeLessThanOrEqual(RELAY_PORT_MAX);
    expect(JSON.parse(await readFile(join(dir, 'proxy-relay.json'), 'utf8'))).toMatchObject({ port });
    // Antigravity stops the sidecar with itself; the next one must listen where the launch flags point.
    await first.stop();
    const second = manager();
    await second.sync();
    expect(second.effectiveProxyUrl()).toBe(url);
    expect(second.launchArgs(false)).toEqual([`--proxy-server=${url}`]);
  });

  it('moves to a new port when another program took it, says so, and keeps the new one', async () => {
    const first = manager();
    await first.sync();
    const taken = Number(new URL(first.effectiveProxyUrl()!).port);
    await first.stop();
    const squatter = createTcpServer();
    servers.push(squatter);
    await new Promise<void>((resolve) => squatter.listen(taken, '127.0.0.1', resolve));

    const moves: { from: number; to: number }[] = [];
    const second = manager({ onRelayMoved: async (m) => void moves.push(m) });
    await second.sync();
    const now = Number(new URL(second.effectiveProxyUrl()!).port);
    expect(now).not.toBe(taken);
    expect(moves).toEqual([{ from: taken, to: now }]);
    expect(JSON.parse(await readFile(join(dir, 'proxy-relay.json'), 'utf8'))).toMatchObject({ port: now });
    const status = await second.status();
    expect(status.relay).toMatchObject({ running: true, port: now, moved: { from: taken, to: now } });
    // Settled: further syncs neither move nor report again.
    await second.sync();
    expect(moves).toHaveLength(1);
  });

  it('keeps the port when the upstream changes while the relay runs', async () => {
    const m = manager();
    await m.sync();
    const before = m.effectiveProxyUrl();
    cfg.url = 'socks5://bob:pw@127.0.0.1:1080';
    try {
      await m.sync();
      expect(m.effectiveProxyUrl()).toBe(before);
    } finally {
      cfg.url = 'http://alice:secret@127.0.0.1:7890';
    }
  });

  it('a relay that restarts on its own keeps the port too', async () => {
    const relay = new ProxyRelay();
    const parsed = parseProxyUrl('http://a:b@127.0.0.1:7890')!;
    const port = next++;
    try {
      expect(await relay.start(parsed, port)).toBe(`http://127.0.0.1:${port}`);
      expect(await relay.start(parseProxyUrl('http://c:d@127.0.0.1:7891')!)).toBe(`http://127.0.0.1:${port}`);
      expect(relay.port).toBe(port);
    } finally {
      await relay.stop();
    }
  });
});

describe('ProxyManager, routes and settings exclusion', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerog-proxy-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('manages relay lifecycle, launch args/env and /api/proxy routes', async () => {
    let cfg: ProxySettings = { enabled: true, url: 'http://alice:secret@127.0.0.1:7890', forceHttp1: true };
    const log = createLogger('error');
    const manager = new ProxyManager({
      settings: () => cfg,
      log,
      debugFlag: '--remote-debugging-port=0',
      detect: async () => [{ url: 'http://127.0.0.1:7890', protocol: 'http', port: 7890, source: 'port', label: 'Clash' }],
    });

    await manager.sync();
    try {
      expect(manager.effectiveProxyUrl()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(manager.launchArgs(false)).toEqual([`--proxy-server=${manager.effectiveProxyUrl()}`, '--disable-http2']);
      expect(manager.launchEnv()).toEqual({ GODEBUG: 'http2client=0' });

      const routes = new Map<string, Handler>();
      registerProxyRoutes(routes, manager);

      const mkCtx = (method: string, path: string): RequestContext => ({
        url: new URL(`http://127.0.0.1${path}`),
        method,
        body: async () => undefined,
      });

      const getRes = await routes.get('GET /api/proxy')!(mkCtx('GET', '/api/proxy'));
      expect(getRes.kind).toBe('json');
      const status = (getRes as { kind: 'json'; data: ProxyStatusResponse }).data;
      expect(status.relay.running).toBe(true);
      expect(status.url).toBe('http://alice:•••@127.0.0.1:7890');
      expect(status.launchArgs).toContain('--disable-http2');
      expect(status.launchArgs.join(' ')).not.toContain('secret');

      const detectRes = await routes.get('POST /api/proxy/detect')!(mkCtx('POST', '/api/proxy/detect'));
      expect(detectRes.kind).toBe('json');
      expect(((detectRes as { kind: 'json'; data: { detected: unknown[] } }).data).detected).toHaveLength(1);

      // Disabling proxy stops the relay cleanly
      cfg = { enabled: false, url: '', forceHttp1: false };
      await manager.sync();
      expect(manager.effectiveProxyUrl()).toBeNull();
      expect(manager.launchEnv()).toEqual({});
    } finally {
      await manager.stop();
    }
  });

  it('validates proxy URLs in SettingsSchema and excludes proxy credentials from exported settings', async () => {
    expect(SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, proxy: { enabled: true, url: 'socks5://127.0.0.1:10808', forceHttp1: true } }).success).toBe(true);
    expect(SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, proxy: { enabled: true, url: 'ftp://bad', forceHttp1: false } }).success).toBe(false);

    const store = new SettingsStore(dir);
    await store.load();
    const updated = await store.update({ proxy: { enabled: true, url: 'http://user:pw@127.0.0.1:7890', forceHttp1: true }, nativeAutoRelaunchMac: true });
    const exported = exportSettings(updated, '0.5.0');
    expect('proxy' in exported.settings).toBe(false);
    expect(exported.settings.nativeAutoRelaunchMac).toBe(true);
  });
});
