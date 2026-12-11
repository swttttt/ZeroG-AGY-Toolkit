// Local loopback HTTP/CONNECT forwarding proxy for authenticated upstreams.
//
// Antigravity (Chromium) should never receive proxy credentials on its command
// line (--proxy-server=...) because argv is visible in process listings and
// saved shortcuts. When the user configures an upstream proxy with a username
// or password (http://, https://, socks5:// or socks5h://), ZeroG runs this
// tiny 127.0.0.1-only relay and hands Antigravity http://127.0.0.1:<port>.
//
// The relay asks clients for no credentials of its own: Chromium's --proxy-server
// carries none (a proxy that asks makes Antigravity show its own sign-in dialog),
// and a secret in the launch arguments would be readable by other programs.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { connect as netConnect, isIP, type Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

export interface ParsedProxy {
  protocol: 'http:' | 'https:' | 'socks5:' | 'socks5h:';
  host: string;
  port: number;
  username: string;
  password: string;
  hasAuth: boolean;
  /** Canonical URL without credentials (safe to display or pass when !hasAuth). */
  cleanUrl: string;
  /** Full URL with credentials encoded, kept in memory/settings only. */
  rawUrl: string;
}

const SCHEMES = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);

export function parseProxyUrl(raw: string): ParsedProxy | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\s\0\r\n"']/.test(trimmed)) return null;
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return null;
  }
  if (!SCHEMES.has(u.protocol) || !u.hostname) return null;
  const protocol = u.protocol as ParsedProxy['protocol'];
  const defaultPort = protocol === 'https:' ? 443 : protocol === 'http:' ? 80 : 1080;
  const port = u.port ? Number(u.port) : defaultPort;
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return null;
  const username = decodeURIComponent(u.username);
  const password = decodeURIComponent(u.password);
  const hasAuth = username.length > 0 || password.length > 0;
  const hostBracketed = u.hostname.includes(':') && !u.hostname.startsWith('[') ? `[${u.hostname}]` : u.hostname;
  const cleanUrl = `${protocol}//${hostBracketed}:${port}`;
  return { protocol, host: u.hostname.replace(/^\[|\]$/g, ''), port, username, password, hasAuth, cleanUrl, rawUrl: trimmed };
}

/** Masks any password in a proxy URL for UI display and diagnostics. */
export function maskProxyUrl(raw: string): string {
  const p = parseProxyUrl(raw);
  if (!p) return raw.trim();
  if (!p.hasAuth) return p.cleanUrl;
  const user = encodeURIComponent(p.username);
  const auth = p.password ? `${user}:•••` : user;
  const hostBracketed = p.host.includes(':') ? `[${p.host}]` : p.host;
  return `${p.protocol}//${auth}@${hostBracketed}:${p.port}`;
}

/** Reads exactly `n` bytes from a socket, buffering any trailing bytes. */
class SocketReader {
  private buf: Buffer = Buffer.alloc(0);
  private ended = false;
  private err: Error | null = null;
  private waiter: (() => void) | null = null;
  private readonly onData: (c: Buffer) => void;
  private readonly onEnd: () => void;
  private readonly onErr: (e: Error) => void;

  constructor(private readonly socket: Socket) {
    this.onData = (c: Buffer) => {
      this.buf = this.buf.length ? Buffer.concat([this.buf, c]) : c;
      this.wake();
    };
    this.onEnd = () => {
      this.ended = true;
      this.wake();
    };
    this.onErr = (e: Error) => {
      this.err = e;
      this.wake();
    };
    socket.on('data', this.onData);
    socket.on('end', this.onEnd);
    socket.on('close', this.onEnd);
    socket.on('error', this.onErr);
  }

  private wake(): void {
    const fn = this.waiter;
    this.waiter = null;
    fn?.();
  }

  private wait(): Promise<void> {
    if (this.err) return Promise.reject(this.err);
    if (this.ended) return Promise.reject(new Error('proxy closed connection unexpectedly'));
    return new Promise((resolve, reject) => {
      this.waiter = () => {
        if (this.err) reject(this.err);
        else resolve();
      };
    });
  }

  async readExact(n: number): Promise<Buffer> {
    while (this.buf.length < n) {
      if (this.err) throw this.err;
      if (this.ended) throw new Error('proxy closed connection unexpectedly');
      await this.wait();
    }
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }

  async readUntil(delimiter: Buffer, maxBytes = 16_384): Promise<Buffer> {
    while (true) {
      const idx = this.buf.indexOf(delimiter);
      if (idx >= 0) {
        const end = idx + delimiter.length;
        const out = this.buf.subarray(0, end);
        this.buf = this.buf.subarray(end);
        return out;
      }
      if (this.buf.length > maxBytes) throw new Error('proxy response header too large');
      if (this.err) throw this.err;
      if (this.ended) throw new Error('proxy closed connection before header completed');
      await this.wait();
    }
  }

  detach(): Buffer {
    this.socket.off('data', this.onData);
    this.socket.off('end', this.onEnd);
    this.socket.off('close', this.onEnd);
    this.socket.off('error', this.onErr);
    const rest = this.buf;
    this.buf = Buffer.alloc(0);
    return rest;
  }
}

function openSocket(proxy: ParsedProxy, timeoutMs: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket: Socket =
      proxy.protocol === 'https:'
        ? tlsConnect({ host: proxy.host, port: proxy.port, servername: isIP(proxy.host) ? undefined : proxy.host })
        : netConnect({ host: proxy.host, port: proxy.port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`proxy connection timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    const readyEvent = proxy.protocol === 'https:' ? 'secureConnect' : 'connect';
    socket.once(readyEvent, () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function encodeSocks5Addr(host: string): Buffer {
  const family = isIP(host);
  if (family === 4) {
    return Buffer.concat([Buffer.from([0x01]), Buffer.from(host.split('.').map(Number))]);
  }
  const hostBuf = Buffer.from(host, 'utf8');
  if (hostBuf.length > 255) throw new Error('target host name too long for SOCKS5');
  return Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
}

/** Opens a raw TCP tunnel to `targetHost:targetPort` through an HTTP/HTTPS/SOCKS5 upstream proxy. */
export async function connectThroughProxy(proxy: ParsedProxy, targetHost: string, targetPort: number, timeoutMs = 10_000): Promise<{ socket: Socket; leftover: Buffer }> {
  const socket = await openSocket(proxy, timeoutMs);
  const reader = new SocketReader(socket);
  const deadline = setTimeout(() => socket.destroy(new Error(`proxy handshake timed out after ${timeoutMs} ms`)), timeoutMs);
  try {
    if (proxy.protocol === 'socks5:' || proxy.protocol === 'socks5h:') {
      const methods = proxy.hasAuth ? [0x00, 0x02] : [0x00];
      socket.write(Buffer.from([0x05, methods.length, ...methods]));
      const greeting = await reader.readExact(2);
      if (greeting[0] !== 0x05) throw new Error('upstream is not a SOCKS5 proxy');
      const chosen = greeting[1];
      if (chosen === 0xff) throw new Error('SOCKS5 proxy rejected authentication methods');
      if (chosen === 0x02) {
        const u = Buffer.from(proxy.username, 'utf8');
        const p = Buffer.from(proxy.password, 'utf8');
        if (u.length > 255 || p.length > 255) throw new Error('SOCKS5 username or password exceeds 255 bytes');
        socket.write(Buffer.concat([Buffer.from([0x01, u.length]), u, Buffer.from([p.length]), p]));
        const authReply = await reader.readExact(2);
        if (authReply[1] !== 0x00) throw new Error('SOCKS5 proxy rejected username or password');
      } else if (chosen !== 0x00) {
        throw new Error(`SOCKS5 proxy selected unsupported auth method 0x${chosen?.toString(16)}`);
      }
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(targetPort, 0);
      socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), encodeSocks5Addr(targetHost), portBuf]));
      const head = await reader.readExact(4);
      if (head[0] !== 0x05 || head[1] !== 0x00) throw new Error(`SOCKS5 CONNECT failed (code ${head[1]})`);
      const atyp = head[3];
      if (atyp === 0x01) await reader.readExact(4 + 2);
      else if (atyp === 0x04) await reader.readExact(16 + 2);
      else if (atyp === 0x03) {
        const len = (await reader.readExact(1))[0]!;
        await reader.readExact(len + 2);
      } else throw new Error(`SOCKS5 unexpected address type ${atyp}`);
      const leftover = reader.detach();
      clearTimeout(deadline);
      return { socket, leftover };
    }

    // HTTP / HTTPS proxy CONNECT tunnel
    const hostPort = targetHost.includes(':') ? `[${targetHost}]:${targetPort}` : `${targetHost}:${targetPort}`;
    const lines = [`CONNECT ${hostPort} HTTP/1.1`, `Host: ${hostPort}`];
    if (proxy.hasAuth) {
      const token = Buffer.from(`${proxy.username}:${proxy.password}`, 'utf8').toString('base64');
      lines.push(`Proxy-Authorization: Basic ${token}`);
    }
    lines.push('Proxy-Connection: Keep-Alive', '', '');
    socket.write(lines.join('\r\n'));
    const rawHeader = (await reader.readUntil(Buffer.from('\r\n\r\n'))).toString('latin1');
    const statusLine = rawHeader.split('\r\n')[0] ?? '';
    const match = /^HTTP\/\d\.\d\s+(\d{3})/.exec(statusLine);
    const code = match ? Number(match[1]) : 0;
    if (code === 407) throw new Error('proxy rejected username or password (HTTP 407)');
    if (code < 200 || code >= 300) throw new Error(`proxy CONNECT failed: ${statusLine || 'invalid response'}`);
    const leftover = reader.detach();
    clearTimeout(deadline);
    return { socket, leftover };
  } catch (error) {
    clearTimeout(deadline);
    reader.detach();
    socket.destroy();
    throw error;
  }
}

function parseAuthority(raw: string): { host: string; port: number } | null {
  const m = /^\[([^\]]+)\]:(\d+)$/.exec(raw) ?? /^([^:]+):(\d+)$/.exec(raw);
  if (!m) return null;
  const port = Number(m[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return null;
  return { host: m[1]!, port };
}

/**
 * Loopback-only HTTP/CONNECT relay that adds upstream authentication (Basic or
 * SOCKS5 RFC 1929) without exposing credentials in Antigravity's command line.
 */
export class ProxyRelay {
  private server: Server | null = null;
  private upstream: ParsedProxy | null = null;
  private listenPort = 0;
  private readonly sockets = new Set<Socket>();

  get running(): boolean {
    return this.server !== null && this.listenPort > 0;
  }

  get url(): string | null {
    return this.running ? `http://127.0.0.1:${this.listenPort}` : null;
  }

  get upstreamRawUrl(): string | null {
    return this.upstream?.rawUrl ?? null;
  }

  /** The loopback port it listens on, or null while stopped. */
  get port(): number | null {
    return this.running ? this.listenPort : null;
  }

  /**
   * Listens on 127.0.0.1:`port` (0: any free port). While it runs, a new upstream is taken over
   * on the same port (open tunnels to the old one are closed), so the URL Antigravity was
   * started with stays valid. Rejects with the listen error (EADDRINUSE, EACCES) when the port
   * cannot be used.
   */
  async start(upstream: ParsedProxy, port = 0): Promise<string> {
    if (this.running && (port === 0 || port === this.listenPort)) {
      if (this.upstream?.rawUrl !== upstream.rawUrl) {
        this.upstream = upstream;
        this.dropConnections();
      }
      return this.url!;
    }
    await this.stop();
    const server = createServer((req, res) => void this.handleHttp(req, res));
    server.on('connection', (sock) => {
      this.sockets.add(sock);
      sock.once('close', () => this.sockets.delete(sock));
    });
    server.on('connect', (req, clientSock, head) => void this.handleConnect(req, clientSock as Socket, head));
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
    this.upstream = upstream;
    this.server = server;
    this.listenPort = (server.address() as { port: number }).port;
    return this.url!;
  }

  private dropConnections(): void {
    for (const sock of this.sockets) sock.destroy();
    this.sockets.clear();
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    this.listenPort = 0;
    this.upstream = null;
    this.dropConnections();
    if (!s) return;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }

  private async handleConnect(req: IncomingMessage, clientSock: Socket, head: Buffer): Promise<void> {
    const upstream = this.upstream;
    const target = parseAuthority(req.url ?? '');
    if (!upstream || !target) {
      clientSock.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    try {
      const { socket: upSock, leftover } = await connectThroughProxy(upstream, target.host, target.port);
      this.sockets.add(upSock);
      upSock.once('close', () => this.sockets.delete(upSock));
      clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (leftover.length) clientSock.write(leftover);
      if (head.length) upSock.write(head);
      upSock.pipe(clientSock);
      clientSock.pipe(upSock);
      const teardown = () => {
        upSock.destroy();
        clientSock.destroy();
      };
      upSock.on('error', teardown);
      clientSock.on('error', teardown);
    } catch (error) {
      const msg = (error as Error).message.replace(/[\r\n]+/g, ' ');
      clientSock.end(`HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain\r\n\r\n${msg}`);
    }
  }

  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const upstream = this.upstream;
    // A client that uses this as its proxy names the target in the request line ("GET http://host/
    // path"; https goes through CONNECT). A request line with only a path ("GET /path") comes from
    // something that talks to 127.0.0.1:<port> as if it were a web server, which is what a web
    // page does (with DNS rebinding, it can even read the reply). Taking the target from its Host
    // header would let any page send requests through the user's signed-in upstream proxy, so it
    // is refused.
    if (!upstream || !req.url || !/^https?:\/\//i.test(req.url)) {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }
    let targetUrl: URL;
    try {
      targetUrl = new URL(req.url);
    } catch {
      res.writeHead(400);
      res.end('Bad URL');
      return;
    }
    const targetPort = targetUrl.port ? Number(targetUrl.port) : targetUrl.protocol === 'https:' ? 443 : 80;
    try {
      const { socket: upSock, leftover } = await connectThroughProxy(upstream, targetUrl.hostname.replace(/^\[|\]$/g, ''), targetPort);
      this.sockets.add(upSock);
      upSock.once('close', () => this.sockets.delete(upSock));
      const path = `${targetUrl.pathname}${targetUrl.search}`;
      const headerLines = [`${req.method ?? 'GET'} ${path} HTTP/1.1`];
      let hasHost = false;
      for (const [k, v] of Object.entries(req.headers)) {
        const lower = k.toLowerCase();
        if (lower === 'proxy-connection' || lower === 'proxy-authorization' || v === undefined) continue;
        if (lower === 'host') hasHost = true;
        for (const val of Array.isArray(v) ? v : [v]) headerLines.push(`${k}: ${val}`);
      }
      if (!hasHost) headerLines.push(`Host: ${targetUrl.host}`);
      headerLines.push('Connection: close', '', '');
      upSock.write(headerLines.join('\r\n'));
      req.pipe(upSock, { end: true });
      const clientSock = req.socket;
      if (leftover.length) clientSock.write(leftover);
      upSock.pipe(clientSock);
      upSock.on('error', () => clientSock.destroy());
      clientSock.on('error', () => upSock.destroy());
    } catch (error) {
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end((error as Error).message);
    }
  }
}
