// `zerog-mcp-app`: Native Antigravity MCP App server for ZeroG-AGY-Toolkit.
//
// Exposes ZeroG as a native full-page `global` sidebar view in Antigravity via
// the SEP-1865 MCP Apps protocol (`ui://zerog/panel.html`, MIME
// `text/html;profile=mcp-app`) and an app-only `zerog_api` bridge tool that
// forwards UI requests to the running ZeroG sidecar on 127.0.0.1 using the
// per-start token from ~/.zerog/endpoint.json.
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { LEGACY, listSlots, readPointer, SLOTS_DIR } from '../update/slots.js';
import { CLI_VERSION, ClientError, ZeroGClient, type ClientOptions } from './client.js';

declare const __ZEROG_CLI_ENTRY__: string;

export const APP_RESOURCE_URI = 'ui://zerog/panel.html';
export const APP_MIME_TYPE = 'text/html;profile=mcp-app';
export const MCP_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;
const LATEST_PROTOCOL = MCP_PROTOCOL_VERSIONS[0];

type Id = string | number | null;
interface RpcMessage {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}
type Reply = { jsonrpc: '2.0'; id: Id; result: unknown } | { jsonrpc: '2.0'; id: Id; error: { code: number; message: string } };

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const LOCALE_PATH = /^\.?\/?locales\/([A-Za-z0-9-]+)\.json$/;
const MAX_NAV_WAIT_MS = 8000;
const MAX_BODY_BYTES = 512 * 1024;

class RpcFailure extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export interface ApiBridgeResult {
  ok: boolean;
  status: number;
  contentType: string;
  contentDisposition?: string;
  body: string;
}

/** Validates and normalizes paths accepted by the app-only `zerog_api` bridge. */
export function normalizeBridgePath(raw: unknown): { kind: 'api'; path: string } | { kind: 'locale'; locale: string } | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\0\r\n\\]/.test(trimmed) || trimmed.includes('..')) return null;
  const loc = LOCALE_PATH.exec(trimmed);
  if (loc) return { kind: 'locale', locale: loc[1]! };
  if (!trimmed.startsWith('/api/')) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed, 'http://127.0.0.1');
  } catch {
    return null;
  }
  if (!parsed.pathname.startsWith('/api/')) return null;
  // Clamp long-poll waits so an idle watcher never holds an MCP tool slot for 25s.
  if (parsed.pathname === '/api/native/navigate') {
    const rawWait = Number(parsed.searchParams.get('wait') ?? MAX_NAV_WAIT_MS);
    const wait = Number.isFinite(rawWait) ? Math.min(MAX_NAV_WAIT_MS, Math.max(0, Math.round(rawWait))) : MAX_NAV_WAIT_MS;
    parsed.searchParams.set('wait', String(wait));
  }
  return { kind: 'api', path: `${parsed.pathname}${parsed.search}` };
}

/**
 * Self-contained SEP-1865 MCP App bridge script injected before ZeroG's UI bundle.
 * Completes `ui/initialize` → `ui/notifications/initialized`, syncs host theme
 * changes, and exposes `window.sidecar.fetch` backed by the app-only `zerog_api` tool.
 * It accepts messages only from its host frame (pinned to the origin that answers
 * `ui/initialize`) and addresses that origin whenever the host has an http(s) one.
 */
export function bridgeScript(version: string): string {
  return `(function () {
  window.__ZEROG_MCP_APP__ = true;
  // The view only ever talks to the frame that embeds it (the MCP Apps host).
  // Messages from any other window are ignored; once the host has answered
  // ui/initialize its origin is pinned and later messages must come from it.
  // Outgoing messages name the host's origin when it is an http(s) origin;
  // a sandboxed host with an opaque ("null") or custom-scheme origin cannot be
  // addressed by origin, so only then is '*' used (the recipient is still
  // window.parent and nothing else).
  var host = window.parent;
  var hostOrigin = null;
  function addressable(origin) {
    return typeof origin === 'string' && /^https?:\\/\\/[^\\/]+$/i.test(origin) ? origin : null;
  }
  function guessTarget() {
    try {
      var ancestors = location.ancestorOrigins;
      if (ancestors && ancestors.length) return addressable(ancestors[0]) || '*';
    } catch (e) {}
    try {
      if (document.referrer) return addressable(new URL(document.referrer).origin) || '*';
    } catch (e) {}
    return '*';
  }
  var target = guessTarget();
  function post(msg) {
    host.postMessage(msg, target);
  }
  function fromHost(ev) {
    if (ev.source !== host) return false;
    if (hostOrigin !== null) return ev.origin === hostOrigin;
    return target === '*' || ev.origin === target;
  }
  var nextId = 1;
  var pending = new Map();
  function rpc(method, params) {
    return new Promise(function (resolve, reject) {
      var id = nextId++;
      pending.set(id, { resolve: resolve, reject: reject, init: method === 'ui/initialize' });
      post({ jsonrpc: '2.0', id: id, method: method, params: params });
    });
  }
  function notify(method, params) {
    post({ jsonrpc: '2.0', method: method, params: params });
  }
  function applyCtx(ctx) {
    if (!ctx || typeof ctx !== 'object') return;
    var root = document.documentElement;
    if (ctx.theme === 'dark' || ctx.theme === 'light') {
      root.dataset.theme = ctx.theme;
      root.style.colorScheme = ctx.theme;
    }
    var vars = ctx.styles && ctx.styles.variables;
    if (vars && typeof vars === 'object') {
      for (var k in vars) if (typeof vars[k] === 'string') root.style.setProperty(k, vars[k]);
      if (typeof vars['--color-background-primary'] === 'string') root.style.setProperty('--background', vars['--color-background-primary']);
    }
  }
  function applyRoute(route) {
    if (typeof route !== 'string' || !route) return;
    var clean = route.replace(/^#?\\/?/, '');
    if (clean) location.hash = '#/' + clean;
  }
  window.addEventListener('message', function (ev) {
    if (!fromHost(ev)) return;
    var m = ev.data;
    if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0') return;
    if (m.id !== undefined && !m.method) {
      var p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (p.init && hostOrigin === null) {
        hostOrigin = ev.origin;
        target = addressable(ev.origin) || '*';
      }
      if (m.error) p.reject(new Error(m.error.message || 'MCP App RPC error'));
      else p.resolve(m.result);
      return;
    }
    if (m.method === 'ping' && m.id !== undefined) {
      post({ jsonrpc: '2.0', id: m.id, result: {} });
      return;
    }
    if (m.method === 'ui/notifications/host-context-changed') applyCtx(m.params);
    if (m.method === 'ui/notifications/tool-input' && m.params && m.params.arguments) applyRoute(m.params.arguments.route);
    if (m.method === 'ui/notifications/tool-result' && m.params && m.params.structuredContent) applyRoute(m.params.structuredContent.route);
  });
  var ready = rpc('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: 'ZeroG-AGY-Toolkit', version: ${JSON.stringify(version)} },
    appCapabilities: {}
  }).then(function (res) {
    if (res && res.hostContext) applyCtx(res.hostContext);
    notify('ui/notifications/initialized', {});
  }).catch(function () {});

  window.sidecar = {
    fetch: async function (url, init) {
      await ready;
      var method = (init && init.method ? String(init.method) : 'GET').toUpperCase();
      var body = init && typeof init.body === 'string' ? init.body : undefined;
      var args = { method: method, path: String(url) };
      if (body !== undefined) args.body = body;
      var res = await rpc('tools/call', { name: 'zerog_api', arguments: args });
      var sc = res && res.structuredContent;
      if (!sc || typeof sc.status !== 'number') {
        var msg = (res && Array.isArray(res.content) && res.content[0] && res.content[0].text) || 'ZeroG bridge error';
        return new Response(JSON.stringify({ error: msg, code: 'bridge_error' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
      var headers = new Headers();
      if (sc.contentType) headers.set('Content-Type', sc.contentType);
      if (sc.contentDisposition) headers.set('Content-Disposition', sc.contentDisposition);
      return new Response(typeof sc.body === 'string' ? sc.body : '', { status: sc.status, headers: headers });
    }
  };
})();`;
}

const escapeInlineScript = (js: string) => js.replace(/<\/script/gi, '<\\/script');
const escapeInlineStyle = (css: string) => css.replace(/<\/style/gi, '<\\/style');

/** Builds one self-contained MCP App HTML document from ZeroG's built UI directory. */
export async function buildAppHtml(uiDir: string, version = CLI_VERSION): Promise<string> {
  const indexHtml = await readFile(join(uiDir, 'index.html'), 'utf8');
  const scriptRel = /<script[^>]+src="\.?\/?(assets\/[^"]+\.js)"/i.exec(indexHtml)?.[1];
  const styleRel = /<link[^>]+href="\.?\/?(assets\/[^"]+\.css)"/i.exec(indexHtml)?.[1];
  if (!scriptRel || !styleRel) throw new Error(`ZeroG UI assets were not found in ${uiDir}`);
  const [js, css] = await Promise.all([readFile(join(uiDir, scriptRel), 'utf8'), readFile(join(uiDir, styleRel), 'utf8')]);
  const bridge = bridgeScript(version);
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="dark light" />
    <title>ZeroG-AGY-Toolkit</title>
    <style>${escapeInlineStyle(css)}</style>
    <script>${escapeInlineScript(bridge)}</script>
  </head>
  <body>
    <div id="root"></div>
    <script>${escapeInlineScript(js)}</script>
  </body>
</html>
`;
}

function inferHubDir(env: NodeJS.ProcessEnv): string | null {
  if (env.ZEROG_HUB_DIR) return resolve(env.ZEROG_HUB_DIR);
  if (env.ZEROG_SLOT_DIR) {
    const parent = dirname(resolve(env.ZEROG_SLOT_DIR));
    if (basename(parent) === SLOTS_DIR) return dirname(parent);
  }
  const selfDir = dirname(fileURLToPath(import.meta.url));
  const candidate = resolve(selfDir, '..', '..', '..');
  if (basename(dirname(resolve(selfDir, '..'))) === SLOTS_DIR && existsSync(join(candidate, SLOTS_DIR))) return candidate;
  return null;
}

/**
 * Resolves the active UI directory dynamically so a long-lived `zerog_panel`
 * MCP server keeps serving the latest slot after ZeroG updates in place and
 * deletes the previous slot folder.
 */
export function resolveActiveUi(optsUiDir: string | undefined, env: NodeJS.ProcessEnv): { uiDir: string; version: string } {
  if (optsUiDir) return { uiDir: resolve(optsUiDir), version: CLI_VERSION };
  if (env.ZEROG_UI_DIR) return { uiDir: resolve(env.ZEROG_UI_DIR), version: CLI_VERSION };
  const hubDir = inferHubDir(env);
  if (hubDir) {
    const pointer = readPointer(hubDir);
    if (pointer && pointer.version !== LEGACY) {
      const uiDir = join(hubDir, SLOTS_DIR, pointer.version, 'ui');
      if (existsSync(join(uiDir, 'index.html'))) return { uiDir, version: pointer.version };
    }
    for (const ver of listSlots(hubDir)) {
      const uiDir = join(hubDir, SLOTS_DIR, ver, 'ui');
      if (existsSync(join(uiDir, 'index.html'))) return { uiDir, version: ver };
    }
  }
  if (env.ZEROG_SLOT_DIR) return { uiDir: join(resolve(env.ZEROG_SLOT_DIR), 'ui'), version: env.ZEROG_SLOT || CLI_VERSION };
  // Built layout: sidecars/hub/app/<version>/bin/zerog-mcp-app.mjs → ../ui
  return { uiDir: resolve(dirname(fileURLToPath(import.meta.url)), '..', 'ui'), version: CLI_VERSION };
}

async function forwardApi(client: ZeroGClient, method: string, path: string, body?: string, timeoutMs = 20_000): Promise<ApiBridgeResult> {
  const ep = await client.endpoint();
  const payload = body === undefined ? undefined : Buffer.from(body, 'utf8');
  if (payload && payload.length > MAX_BODY_BYTES) {
    return { ok: false, status: 413, contentType: 'application/json', body: JSON.stringify({ error: 'request body too large', code: 'too_large' }) };
  }
  return new Promise<ApiBridgeResult>((resolvePromise, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: ep.port,
        path,
        method,
        agent: false,
        timeout: timeoutMs,
        headers: {
          Authorization: `Bearer ${ep.token}`,
          Accept: 'application/json, text/plain, */*',
          'User-Agent': `zerog-mcp-app/${CLI_VERSION}`,
          ...(payload !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('error', reject);
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          const contentType = String(res.headers['content-type'] ?? 'application/json; charset=utf-8');
          const disposition = res.headers['content-disposition'];
          resolvePromise({
            ok: status >= 200 && status < 300,
            status,
            contentType,
            ...(typeof disposition === 'string' ? { contentDisposition: disposition } : {}),
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('timeout', () => req.destroy(new ClientError('timeout', `ZeroG did not answer ${method} ${path} in time`)));
    req.on('error', (error) => {
      if (error instanceof ClientError) return reject(error);
      reject(new ClientError('not_running', `ZeroG could not be reached on 127.0.0.1:${ep.port}: ${error.message}`));
    });
    if (payload) req.write(payload);
    req.end();
  });
}

export interface ServeAppOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
  uiDir?: string;
  client?: Omit<ClientOptions, 'env' | 'home'>;
}

const isId = (v: unknown): v is string | number => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));

export function serveApp(input: NodeJS.ReadableStream, output: NodeJS.WritableStream, opts: ServeAppOptions = {}): Promise<void> {
  const env = opts.env ?? process.env;
  const client = new ZeroGClient({ ...opts.client, env, ...(opts.home ? { home: opts.home } : {}) });
  const send = (msg: Reply | Reply[]) => void output.write(`${JSON.stringify(msg)}\n`);

  let cachedHtml: { uiDir: string; mtimeMs: number; html: string } | null = null;
  async function loadHtml(): Promise<string> {
    const { uiDir, version } = resolveActiveUi(opts.uiDir, env);
    const info = await stat(join(uiDir, 'index.html'));
    if (cachedHtml && cachedHtml.uiDir === uiDir && cachedHtml.mtimeMs === info.mtimeMs) return cachedHtml.html;
    const html = await buildAppHtml(uiDir, version);
    cachedHtml = { uiDir, mtimeMs: info.mtimeMs, html };
    return html;
  }

  async function readLocale(locale: string): Promise<ApiBridgeResult> {
    const { uiDir } = resolveActiveUi(opts.uiDir, env);
    const dir = resolve(uiDir, 'locales');
    const file = resolve(dir, `${locale}.json`);
    if (!file.startsWith(dir + sep)) return { ok: false, status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'invalid locale' }) };
    try {
      const body = await readFile(file, 'utf8');
      return { ok: true, status: 200, contentType: 'application/json; charset=utf-8', body };
    } catch {
      return { ok: false, status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'locale not found' }) };
    }
  }

  async function call(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'initialize': {
        const asked = params.protocolVersion;
        const protocolVersion = (MCP_PROTOCOL_VERSIONS as readonly unknown[]).includes(asked) ? (asked as string) : LATEST_PROTOCOL;
        return {
          protocolVersion,
          capabilities: { tools: { listChanged: false }, resources: { subscribe: false, listChanged: false } },
          serverInfo: { name: 'zerog-panel', title: 'ZeroG-AGY-Toolkit', version: CLI_VERSION },
          instructions: 'Native sidebar control center for ZeroG-AGY-Toolkit.',
        };
      }
      case 'ping':
        return {};
      case 'resources/list':
        return {
          resources: [
            {
              uri: APP_RESOURCE_URI,
              name: 'ZeroG-AGY-Toolkit',
              description: 'ZeroG-AGY-Toolkit full-page control center',
              mimeType: APP_MIME_TYPE,
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        };
      case 'resources/read': {
        const uri = params.uri;
        if (uri !== APP_RESOURCE_URI) throw new RpcFailure(INVALID_PARAMS, `Unknown resource: ${typeof uri === 'string' ? uri.slice(0, 100) : String(uri)}`);
        const text = await loadHtml();
        return {
          contents: [
            {
              uri: APP_RESOURCE_URI,
              mimeType: APP_MIME_TYPE,
              text,
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        };
      }
      case 'tools/list':
        return {
          tools: [
            {
              name: 'open_zerog',
              title: 'ZeroG',
              description: 'Open the ZeroG-AGY-Toolkit control center (quota, token usage, context, sessions, tasks, accounts, projects, prompts, updates and settings).',
              inputSchema: {
                type: 'object',
                properties: { route: { type: 'string', description: 'Optional ZeroG page route (e.g. usage, quota, context, sessions, tasks, accounts, settings)' } },
                additionalProperties: false,
              },
              annotations: { title: 'ZeroG', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
              _meta: {
                ui: { resourceUri: APP_RESOURCE_URI },
                'com.google.antigravity/ui': {
                  entrypoints: [{ type: 'global', title: 'ZeroG' }],
                },
              },
            },
            {
              name: 'zerog_api',
              title: 'ZeroG API bridge',
              description: 'Internal app-only bridge forwarding ZeroG UI requests to the running local ZeroG sidecar.',
              inputSchema: {
                type: 'object',
                properties: {
                  method: { type: 'string', enum: [...ALLOWED_METHODS] },
                  path: { type: 'string' },
                  body: { type: 'string' },
                },
                required: ['path'],
                additionalProperties: false,
              },
              _meta: { ui: { visibility: ['app'] } },
            },
          ],
        };
      case 'tools/call': {
        const name = params.name;
        const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments) ? (params.arguments as Record<string, unknown>) : {};
        if (name === 'open_zerog') {
          const route = typeof args.route === 'string' ? args.route.trim().slice(0, 200) : '';
          return {
            content: [{ type: 'text', text: route ? `ZeroG-AGY-Toolkit (${route}) opened.` : 'ZeroG-AGY-Toolkit control center opened.' }],
            structuredContent: { version: CLI_VERSION, ...(route ? { route } : {}) },
          };
        }
        if (name === 'zerog_api') {
          const target = normalizeBridgePath(args.path);
          if (!target) throw new RpcFailure(INVALID_PARAMS, 'path must be under /api/ or /locales/');
          const httpMethod = typeof args.method === 'string' ? args.method.toUpperCase() : 'GET';
          if (!ALLOWED_METHODS.has(httpMethod)) throw new RpcFailure(INVALID_PARAMS, `unsupported method: ${httpMethod}`);
          const body = typeof args.body === 'string' ? args.body : undefined;
          try {
            const timeoutMs = target.kind === 'api' && (target.path.startsWith('/api/ai/chat') || target.path.startsWith('/api/ai/subagents/')) ? 65_000 : 20_000;
            const result = target.kind === 'locale' ? await readLocale(target.locale) : await forwardApi(client, httpMethod, target.path, body, timeoutMs);
            return { content: [{ type: 'text', text: '' }], structuredContent: result };
          } catch (error) {
            const msg = error instanceof ClientError ? error.message : `ZeroG sidecar unavailable: ${(error as Error).message}`;
            const failResult: ApiBridgeResult = {
              ok: false,
              status: 503,
              contentType: 'application/json; charset=utf-8',
              body: JSON.stringify({ error: msg, code: 'sidecar_not_running' }),
            };
            return { content: [{ type: 'text', text: msg }], structuredContent: failResult };
          }
        }
        throw new RpcFailure(INVALID_PARAMS, `Unknown tool: ${typeof name === 'string' ? name.slice(0, 100) : String(name)}`);
      }
      default:
        throw new RpcFailure(METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 100)}`);
    }
  }

  async function handle(msg: unknown): Promise<Reply | null> {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return { jsonrpc: '2.0', id: null, error: { code: INVALID_REQUEST, message: 'Invalid Request' } };
    const m = msg as RpcMessage;
    const hasId = 'id' in m && m.id !== undefined;
    if (typeof m.method !== 'string') {
      if (hasId && ('result' in m || 'error' in m)) return null;
      return { jsonrpc: '2.0', id: isId(m.id) ? m.id : null, error: { code: INVALID_REQUEST, message: 'Invalid Request' } };
    }
    if (!hasId) return null;
    const id: Id = isId(m.id) ? m.id : null;
    if (m.jsonrpc !== '2.0' || id === null) return { jsonrpc: '2.0', id, error: { code: INVALID_REQUEST, message: 'Invalid Request' } };
    const params = m.params && typeof m.params === 'object' && !Array.isArray(m.params) ? (m.params as Record<string, unknown>) : {};
    try {
      return { jsonrpc: '2.0', id, result: await call(m.method, params) };
    } catch (error) {
      if (error instanceof RpcFailure) return { jsonrpc: '2.0', id, error: { code: error.code, message: error.message } };
      return { jsonrpc: '2.0', id, error: { code: INTERNAL_ERROR, message: `Internal error: ${(error as Error).message}` } };
    }
  }

  return new Promise<void>((resolveDone) => {
    const pending = new Set<Promise<void>>();
    const lines = createInterface({ input, crlfDelay: Infinity, terminal: false });
    lines.on('line', (line) => {
      const text = line.trim();
      if (!text) return;
      let msg: unknown;
      try {
        msg = JSON.parse(text);
      } catch {
        send({ jsonrpc: '2.0', id: null, error: { code: PARSE_ERROR, message: 'Parse error' } });
        return;
      }
      const job = (async () => {
        if (Array.isArray(msg)) {
          if (!msg.length) return send({ jsonrpc: '2.0', id: null, error: { code: INVALID_REQUEST, message: 'Invalid Request' } });
          const replies = (await Promise.all(msg.map(handle))).filter((r): r is Reply => r !== null);
          if (replies.length) send(replies);
          return;
        }
        const reply = await handle(msg);
        if (reply) send(reply);
      })();
      pending.add(job);
      void job.finally(() => pending.delete(job));
    });
    lines.on('close', () => {
      void Promise.allSettled([...pending]).then(() => resolveDone());
    });
  });
}

export async function main(): Promise<void> {
  console.log = console.info = console.debug = (...args: unknown[]) => console.error(...args);
  await serveApp(process.stdin, process.stdout);
}

if (typeof __ZEROG_CLI_ENTRY__ === 'string' && __ZEROG_CLI_ENTRY__ === 'mcp-app') void main();
