import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import type { Logger } from './logger.js';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

export interface RequestContext {
  url: URL;
  method: string;
  body: () => Promise<unknown>;
}

export type Reply =
  | { kind: 'json'; status?: number; data: unknown }
  | { kind: 'file'; status?: number; contentType: string; filename: string; data: string };

export type Handler = (ctx: RequestContext) => Promise<Reply>;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

const BODY_LIMIT = 256 * 1024;

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function tokensMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > BODY_LIMIT) throw new HttpError(413, 'request body too large', 'too_large');
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, 'body is not valid JSON', 'bad_json');
  }
}

/** Finds Antigravity's sidecar bridge (window.sidecar, theme sync, key forwarding). */
export function findHostPreload(home: string, appDataDir: string): string | undefined {
  const candidates = [
    join(appDataDir, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(home, '.gemini', 'config', 'node_modules', 'sidecar_sdk', 'preload.js'),
  ];
  return candidates.find((p) => existsSync(p));
}

/** Endpoints that hold the request open until something happens. */
const LONG_POLL = new Set(['/api/native/navigate', '/api/ai/subagents/get', '/api/ai/subagents/start']);

export interface ServerOptions {
  port: number;
  token?: string;
  /**
   * A second credential for programs on this computer (the `zerog` command line and
   * MCP server), published in ~/.zerog/endpoint.json: `Authorization: Bearer <localToken>`,
   * accepted only from a loopback address. The sidecar token keeps working as before.
   */
  localToken?: string;
  uiDir?: string;
  preloadPath?: string;
  routes: Map<string, Handler>;
  log: Logger;
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

export function isLoopbackHost(host: string | undefined): boolean {
  return !!host && LOOPBACK_HOST.test(host.trim());
}

/** The peer's socket address is this computer (127.0.0.0/8 or ::1, also IPv4-mapped). */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const a = address.toLowerCase().startsWith('::ffff:') ? address.slice(7) : address;
  return a === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}

function bearerToken(req: IncomingMessage): string | undefined {
  const m = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(req.headers.authorization ?? '');
  return m?.[1];
}

export function startServer(opts: ServerOptions): Promise<Server> {
  const uiRoot = opts.uiDir ? resolve(opts.uiDir) : undefined;
  const token = opts.token?.trim();
  const localToken = opts.localToken?.trim() || undefined;
  /** A local program with the token from ~/.zerog/endpoint.json, connecting over loopback. */
  const localCaller = (req: IncomingMessage): boolean => {
    if (!localToken || !isLoopbackAddress(req.socket.remoteAddress)) return false;
    const provided = bearerToken(req);
    return provided !== undefined && tokensMatch(localToken, provided);
  };

  const send = (res: ServerResponse, status: number, headers: Record<string, string>, body: string | Buffer) => {
    res.writeHead(status, { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers });
    res.end(body);
  };
  const sendJson = (res: ServerResponse, status: number, data: unknown) =>
    send(res, status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, JSON.stringify(data));

  const serveStatic = async (res: ServerResponse, pathname: string): Promise<boolean> => {
    if (!uiRoot) return false;
    const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
    const file = resolve(uiRoot, normalize(rel));
    if (file !== uiRoot && !file.startsWith(uiRoot + sep)) return false;
    try {
      const info = await stat(file);
      if (!info.isFile()) return false;
    } catch {
      return false;
    }
    const ext = extname(file);
    const isHtml = ext === '.html';
    const headers: Record<string, string> = {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (isHtml) headers['Content-Security-Policy'] = CSP;
    send(res, 200, headers, await readFile(file));
    return true;
  };

  const server = createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1');
    } catch {
      return sendJson(res, 400, { error: 'bad url' });
    }
    const { pathname } = url;

    try {
      if (pathname === '/preload.js') {
        const body = opts.preloadPath ? await readFile(opts.preloadPath) : '/* standalone: no host bridge */';
        return send(res, 200, { 'Content-Type': MIME['.js']!, 'Cache-Control': 'no-cache' }, body);
      }

      if (pathname.startsWith('/api/')) {
        // Standalone mode has no token: refuse any Host that is not loopback so a
        // DNS-rebinding page cannot read the API, and make writes JSON-only so a
        // cross-site form post is always stopped by the CORS preflight.
        if (!token && !isLoopbackHost(req.headers.host)) return sendJson(res, 403, { error: 'forbidden host', code: 'forbidden' });
        if (method !== 'GET' && !String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
          return sendJson(res, 415, { error: 'content-type must be application/json', code: 'unsupported_media_type' });
        }
        if (token) {
          const header = req.headers['x-sidecar-token'];
          const provided = String((Array.isArray(header) ? header[0] : header) ?? url.searchParams.get('token') ?? '');
          if (!tokensMatch(token, provided) && !localCaller(req)) return sendJson(res, 401, { error: 'unauthorized', code: 'unauthorized' });
        }
        const handler = opts.routes.get(`${method} ${pathname}`);
        if (!handler) {
          const allowed = [...opts.routes.keys()].some((k) => k.endsWith(` ${pathname}`));
          return sendJson(res, allowed ? 405 : 404, { error: allowed ? 'method not allowed' : 'not found' });
        }
        const started = Date.now();
        const reply = await handler({ url, method, body: () => readBody(req) });
        const ms = Date.now() - started;
        // Long-polls wait on purpose; everything else slower than 1.5 s is worth a note.
        if (ms > 1500 && !LONG_POLL.has(pathname)) opts.log.info('http', `${method} ${pathname} took ${ms} ms`);
        if (reply.kind === 'file') {
          return send(
            res,
            reply.status ?? 200,
            {
              'Content-Type': reply.contentType,
              'Cache-Control': 'no-store',
              'Content-Disposition': `attachment; filename="${reply.filename.replace(/[^\w.-]/g, '_')}"`,
            },
            reply.data,
          );
        }
        return sendJson(res, reply.status ?? 200, reply.data);
      }

      if (method === 'GET' && (await serveStatic(res, pathname))) return;
      return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
    } catch (error) {
      if (error instanceof HttpError) return sendJson(res, error.status, { error: error.message, code: error.code });
      opts.log.error('http', `${method} ${pathname}: ${(error as Error).stack ?? String(error)}`);
      return sendJson(res, 500, { error: 'internal error', code: 'internal' });
    }
  });

  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    // Loopback only: the host's gateway is the sole way in.
    server.listen(opts.port, '127.0.0.1', () => resolvePromise(server));
  });
}
