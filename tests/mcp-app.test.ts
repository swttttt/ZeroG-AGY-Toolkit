import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_MIME_TYPE, APP_RESOURCE_URI, buildAppHtml, normalizeBridgePath, serveApp } from '../src/cli/mcp-app';

function makeSession(opts: Parameters<typeof serveApp>[2]) {
  const input = new PassThrough();
  const output = new PassThrough();
  const replies: Record<string, unknown>[] = [];
  let buf = '';
  const waiters: Array<() => void> = [];
  output.setEncoding('utf8');
  output.on('data', (chunk: string) => {
    buf += chunk;
    for (let nl = buf.indexOf('\n'); nl >= 0; nl = buf.indexOf('\n')) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) replies.push(JSON.parse(line) as Record<string, unknown>);
      while (waiters.length) waiters.shift()!();
    }
  });
  const done = serveApp(input, output, opts);
  let seq = 0;
  async function rpc(method: string, params: Record<string, unknown> = {}) {
    const id = ++seq;
    const before = replies.length;
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    while (replies.length <= before) await new Promise<void>((r) => waiters.push(r));
    return replies[replies.length - 1]!;
  }
  return { rpc, close: async () => { input.end(); await done; } };
}

describe('ZeroG native MCP App (left-sidebar global view)', () => {
  let dir = '';
  let uiDir = '';
  let server: Server;
  let port = 0;
  let lastReq = { method: '', url: '', auth: '' };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerog-mcp-app-'));
    uiDir = join(dir, 'ui');
    await mkdir(join(uiDir, 'assets'), { recursive: true });
    await mkdir(join(uiDir, 'locales'), { recursive: true });
    await writeFile(
      join(uiDir, 'index.html'),
      '<!doctype html><html><head><script defer src="./assets/index-test.js"></script><link rel="stylesheet" href="./assets/style-test.css"></head><body><div id="root"></div></body></html>',
    );
    await writeFile(join(uiDir, 'assets', 'index-test.js'), 'console.log("zerog-ui");/*</script>*/');
    await writeFile(join(uiDir, 'assets', 'style-test.css'), 'body{color:red}');
    await writeFile(join(uiDir, 'locales', 'en.json'), JSON.stringify({ common: { refresh: 'Refresh' } }));

    server = createServer((req, res) => {
      lastReq = { method: req.method ?? '', url: req.url ?? '', auth: String(req.headers.authorization ?? '') };
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ version: '0.5.0', ok: true, seenUrl: req.url }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as { port: number }).port;
    const tok = 'a'.repeat(64);
    await writeFile(join(dir, 'endpoint.json'), JSON.stringify({ v: 1, port, token: tok, pid: process.pid, version: '0.5.0', at: new Date().toISOString() }));
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  });

  it('validates and normalizes bridge paths safely', () => {
    expect(normalizeBridgePath('/api/meta')).toEqual({ kind: 'api', path: '/api/meta' });
    expect(normalizeBridgePath('./locales/en.json')).toEqual({ kind: 'locale', locale: 'en' });
    expect(normalizeBridgePath('/api/native/navigate?after=0&wait=25000')).toEqual({ kind: 'api', path: '/api/native/navigate?after=0&wait=8000' });
    expect(normalizeBridgePath('/etc/passwd')).toBeNull();
    expect(normalizeBridgePath('/api/../secret')).toBeNull();
    expect(normalizeBridgePath('./locales/../../x.json')).toBeNull();
  });

  it('builds a self-contained MCP App HTML document with SEP-1865 bridge and escaped scripts', async () => {
    const html = await buildAppHtml(uiDir, '0.5.0');
    expect(html).toContain('ui/initialize');
    expect(html).toContain('ui/notifications/initialized');
    expect(html).toContain('window.sidecar');
    expect(html).toContain('body{color:red}');
    expect(html).toContain('console.log("zerog-ui");/*<\\/script>*/');
  });

  it('exposes the global sidebar entrypoint, UI resource, locale reader, and authenticated API bridge', async () => {
    const session = makeSession({ uiDir, env: { ZEROG_ENDPOINT_FILE: join(dir, 'endpoint.json') } });
    try {
      const init = (await session.rpc('initialize', { protocolVersion: '2025-06-18' })).result as Record<string, unknown>;
      expect(init.capabilities).toEqual({ tools: { listChanged: false }, resources: { subscribe: false, listChanged: false } });

      const tools = ((await session.rpc('tools/list')).result as { tools: Array<Record<string, unknown>> }).tools;
      const open = tools.find((t) => t.name === 'open_zerog')!;
      expect((open._meta as Record<string, unknown>).ui).toEqual({ resourceUri: APP_RESOURCE_URI });
      expect((open._meta as Record<string, unknown>)['com.google.antigravity/ui']).toEqual({ entrypoints: [{ type: 'global', title: 'ZeroG' }] });
      const bridge = tools.find((t) => t.name === 'zerog_api')!;
      expect((bridge._meta as Record<string, unknown>).ui).toEqual({ visibility: ['app'] });

      const resList = ((await session.rpc('resources/list')).result as { resources: Array<Record<string, unknown>> }).resources;
      expect(resList[0]).toMatchObject({ uri: APP_RESOURCE_URI, mimeType: APP_MIME_TYPE });

      const read = ((await session.rpc('resources/read', { uri: APP_RESOURCE_URI })).result as { contents: Array<Record<string, unknown>> }).contents[0]!;
      expect(read.mimeType).toBe(APP_MIME_TYPE);
      expect(String(read.text)).toContain('ui/initialize');

      const opened = (await session.rpc('tools/call', { name: 'open_zerog', arguments: { route: 'usage' } })).result as { structuredContent: Record<string, unknown> };
      expect(opened.structuredContent).toMatchObject({ route: 'usage' });

      const locale = (await session.rpc('tools/call', { name: 'zerog_api', arguments: { method: 'GET', path: './locales/en.json' } })).result as { structuredContent: { status: number; body: string } };
      expect(locale.structuredContent.status).toBe(200);
      expect(JSON.parse(locale.structuredContent.body)).toEqual({ common: { refresh: 'Refresh' } });

      const apiCall = (await session.rpc('tools/call', { name: 'zerog_api', arguments: { method: 'GET', path: '/api/meta' } })).result as { structuredContent: { ok: boolean; status: number; body: string } };
      expect(apiCall.structuredContent.ok).toBe(true);
      expect(apiCall.structuredContent.status).toBe(200);
      expect(lastReq).toEqual({ method: 'GET', url: '/api/meta', auth: `Bearer ${'a'.repeat(64)}` });

      const badPath = await session.rpc('tools/call', { name: 'zerog_api', arguments: { method: 'GET', path: '/etc/passwd' } });
      expect(badPath.error).toBeDefined();
    } finally {
      await session.close();
    }
  });

  it('returns a clean 503 bridge response when the ZeroG sidecar is not running', async () => {
    const session = makeSession({ uiDir, env: { ZEROG_ENDPOINT_FILE: join(dir, 'missing-endpoint.json') } });
    try {
      const apiCall = (await session.rpc('tools/call', { name: 'zerog_api', arguments: { method: 'GET', path: '/api/meta' } })).result as { structuredContent: { ok: boolean; status: number; body: string } };
      expect(apiCall.structuredContent.ok).toBe(false);
      expect(apiCall.structuredContent.status).toBe(503);
      expect(JSON.parse(apiCall.structuredContent.body)).toMatchObject({ code: 'sidecar_not_running' });
    } finally {
      await session.close();
    }
  });

  it('follows active.json across in-place slot upgrades even after the old slot folder is deleted', async () => {
    const hub = join(dir, 'hub-live');
    const mkSlot = async (ver: string, marker: string) => {
      const ui = join(hub, 'app', ver, 'ui');
      await mkdir(join(ui, 'assets'), { recursive: true });
      await mkdir(join(ui, 'locales'), { recursive: true });
      await writeFile(join(ui, 'index.html'), '<script defer src="./assets/app.js"></script><link rel="stylesheet" href="./assets/app.css">');
      await writeFile(join(ui, 'assets', 'app.js'), `window.__VER=${JSON.stringify(marker)};`);
      await writeFile(join(ui, 'assets', 'app.css'), 'body{}');
      await writeFile(join(ui, 'locales', 'en.json'), JSON.stringify({ marker }));
    };
    await mkSlot('0.5.0', 'old-050');
    await writeFile(join(hub, 'active.json'), JSON.stringify({ format: 1, version: '0.5.0', state: 'ok', attempts: 0, updatedAt: new Date().toISOString() }));

    const session = makeSession({ env: { ZEROG_HUB_DIR: hub, ZEROG_SLOT_DIR: join(hub, 'app', '0.5.0'), ZEROG_ENDPOINT_FILE: join(dir, 'endpoint.json') } });
    try {
      const r1 = ((await session.rpc('resources/read', { uri: APP_RESOURCE_URI })).result as { contents: Array<{ text: string }> }).contents[0]!.text;
      expect(r1).toContain('old-050');

      // Simulate in-place upgrade: install 0.6.0, switch active.json, delete old 0.5.0 slot
      await mkSlot('0.6.0', 'new-060');
      await writeFile(join(hub, 'active.json'), JSON.stringify({ format: 1, version: '0.6.0', state: 'ok', attempts: 0, updatedAt: new Date().toISOString() }));
      await rm(join(hub, 'app', '0.5.0'), { recursive: true, force: true });

      const r2 = ((await session.rpc('resources/read', { uri: APP_RESOURCE_URI })).result as { contents: Array<{ text: string }> }).contents[0]!.text;
      expect(r2).toContain('new-060');
      expect(r2).toContain('__ZEROG_MCP_APP__');

      const loc = (await session.rpc('tools/call', { name: 'zerog_api', arguments: { method: 'GET', path: './locales/en.json' } })).result as { structuredContent: { status: number; body: string } };
      expect(loc.structuredContent.status).toBe(200);
      expect(JSON.parse(loc.structuredContent.body)).toEqual({ marker: 'new-060' });
    } finally {
      await session.close();
    }
  });
});
