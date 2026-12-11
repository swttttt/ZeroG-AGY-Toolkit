import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { ZodError } from 'zod';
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

/** Input the caller got wrong: always answered with 400, never logged as a failure of ours. */
export class BadRequestError extends HttpError {
  constructor(message: string, code = 'bad_request') {
    super(400, message, code);
  }
}

/**
 * A failed check as one readable line: each of the first `max` problems with the field it is about
 * ("field.path: what is wrong; …"), then how many more there are. The routes' request bodies and
 * the server's own catch-all for a refused value both put it this way.
 */
export function issueText(error: ZodError, max = 5): string {
  const shown = error.issues.slice(0, max).map((i) => `${i.path.join('.') || 'body'}: ${i.message.replace(/^Invalid input: /, '')}`);
  const more = error.issues.length - shown.length;
  return more > 0 ? `${shown.join('; ')} (and ${more} more)` : shown.join('; ');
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
  /**
   * The port of the panel's dev server (`pnpm dev`: Vite, which forwards /api here), whose pages
   * may call the API in standalone mode besides the service's own. Unset outside development.
   */
  devUiPort?: number;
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

const firstHeader = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value)?.trim();

/**
 * A request a browser sent for a page that is not the panel: one that says it comes from another
 * site (Sec-Fetch-Site), or one whose Origin is not one of `ports` on this computer. Pages of other
 * local servers (another dev server on localhost, say) are other origins too, so only the service's
 * own port passes, and the panel's dev server, whose requests come through Vite's proxy with the dev
 * page's Origin. Programs (the command line, MCP clients, curl) send neither header; the panel's own
 * GETs carry no Origin, its other requests its own.
 */
export function isCrossSiteRequest(headers: IncomingMessage['headers'], ports: readonly number[]): boolean {
  const fetchSite = firstHeader(headers['sec-fetch-site'])?.toLowerCase();
  if (fetchSite === 'cross-site') return true;
  const origin = firstHeader(headers.origin);
  // "same-site" without an Origin: a page of another local server (another port) loading a URL of
  // the API as an image, a script or a link, which sends no Origin. The panel's requests are
  // same-origin, also through Vite's proxy.
  if (origin === undefined || origin === '') return fetchSite === 'same-site';
  // "null": a file:// page, a sandboxed frame or a data: URL, never the panel.
  try {
    const u = new URL(origin);
    // The service and Vite speak plain HTTP: an https:// page on one of these ports is not theirs.
    return u.protocol !== 'http:' || !isLoopbackHost(u.host) || !ports.includes(Number(u.port || 80));
  } catch {
    return true;
  }
}

/** The ETag a response carries, compared the way If-None-Match asks (a list, weak or strong, or *). */
function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  const bare = (t: string) => t.trim().replace(/^W\//, '');
  return header.split(',').some((t) => t.trim() === '*' || bare(t) === bare(etag));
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

  /**
   * A content hash per panel file, made the first time the file is served and kept while its size
   * and change time stay the same. With it a reopened panel revalidates (no-cache) and gets 304
   * instead of downloading and parsing the script, the stylesheet and its language file again.
   */
  const etags = new Map<string, { size: number; mtimeMs: number; etag: string }>();
  const serveStatic = async (req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> => {
    if (!uiRoot) return false;
    let rel: string;
    try {
      rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
    } catch {
      return false;
    }
    const file = resolve(uiRoot, normalize(rel));
    if (file !== uiRoot && !file.startsWith(uiRoot + sep)) return false;
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(file);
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
    const known = etags.get(file);
    let etag = known && known.size === info.size && known.mtimeMs === info.mtimeMs ? known.etag : undefined;
    let body: Buffer | undefined;
    if (!etag) {
      body = await readFile(file);
      etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
      etags.set(file, { size: info.size, mtimeMs: info.mtimeMs, etag });
    }
    headers.ETag = etag;
    if (etagMatches(firstHeader(req.headers['if-none-match']), etag)) {
      delete headers['Content-Type'];
      send(res, 304, headers, '');
      return true;
    }
    send(res, 200, headers, body ?? (await readFile(file)));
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
        // DNS-rebinding page cannot read the API, refuse what a page of another origin
        // sends, other local servers' pages included (a plain GET needs no preflight, and
        // some of them read files or reach the language server), and make writes
        // JSON-only so a cross-site form post is always stopped by the CORS preflight.
        if (!token && !isLoopbackHost(req.headers.host)) return sendJson(res, 403, { error: 'forbidden host', code: 'forbidden' });
        // The port the request came in on is the service's own, also when it was started on port 0.
        const ports = opts.devUiPort ? [req.socket.localPort ?? opts.port, opts.devUiPort] : [req.socket.localPort ?? opts.port];
        if (!token && isCrossSiteRequest(req.headers, ports)) return sendJson(res, 403, { error: 'cross-site request refused', code: 'cross_site' });
        if (method !== 'GET' && !String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
          return sendJson(res, 415, { error: 'content-type must be application/json', code: 'unsupported_media_type' });
        }
        // The token comes in a header only: one in the URL would end up in logs and history.
        if (token && !tokensMatch(token, firstHeader(req.headers['x-sidecar-token']) ?? '') && !localCaller(req)) {
          return sendJson(res, 401, { error: 'unauthorized', code: 'unauthorized' });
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

      if (method === 'GET' && (await serveStatic(req, res, pathname))) return;
      return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof HttpError) return sendJson(res, error.status, { error: error.message, code: error.code });
      // Every route validates with zod: a value it refuses is the caller's mistake, not a crash.
      if (error instanceof ZodError) {
        const text = issueText(error).slice(0, 500);
        opts.log.debug('http', `${method} ${pathname}: refused input: ${text}`);
        return sendJson(res, 400, { error: text, code: 'invalid_input' });
      }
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
