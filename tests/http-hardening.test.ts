import { request } from 'node:http';
import type { AddressInfo, Server } from 'node:net';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BadRequestError, isCrossSiteRequest, startServer, zodMessage, type Handler } from '../src/server/http';
import { createLogger } from '../src/server/logger';

interface Res {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function call(port: number, path: string, headers: Record<string, string> = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

const Input = z.object({ name: z.string().min(1), count: z.number().int() });
const routes = new Map<string, Handler>([
  ['GET /api/ping', async () => ({ kind: 'json', data: { pong: true } })],
  ['GET /api/zod', async () => ({ kind: 'json', data: Input.parse({ name: '', count: 1.5 }) })],
  ['GET /api/bad', async () => { throw new BadRequestError('host is required', 'no_host'); }],
]);
const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });

function uiDir() {
  const dir = mkdtempSync(join(tmpdir(), 'zerog-ui-etag-'));
  mkdirSync(join(dir, 'assets'));
  mkdirSync(join(dir, 'locales'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>');
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(dir, 'locales', 'de.json'), '{"hello":"Hallo"}');
  return dir;
}

describe('cross-site requests', () => {
  // The service on 47810; under `pnpm dev`, the Vite page on 47811 too.
  const service = [47810];
  const dev = [47810, 47811];

  it('tells a page of another site from the panel, the dev server and local programs', () => {
    expect(isCrossSiteRequest({ 'sec-fetch-site': 'cross-site' }, dev)).toBe(true);
    expect(isCrossSiteRequest({ origin: 'https://evil.example' }, dev)).toBe(true);
    expect(isCrossSiteRequest({ origin: 'null' }, dev)).toBe(true);
    expect(isCrossSiteRequest({ origin: 'vscode-file://vscode-app' }, dev)).toBe(true);
    // The panel itself, `pnpm dev` (UI on 47811 proxying to 47810), the command line and MCP.
    expect(isCrossSiteRequest({ 'sec-fetch-site': 'same-origin', origin: 'http://127.0.0.1:47810' }, service)).toBe(false);
    expect(isCrossSiteRequest({ 'sec-fetch-site': 'same-origin', origin: 'http://127.0.0.1:47811' }, dev)).toBe(false);
    expect(isCrossSiteRequest({ origin: 'http://localhost:47811', 'sec-fetch-site': 'same-site' }, dev)).toBe(false);
    expect(isCrossSiteRequest({ origin: 'http://[::1]:47810' }, service)).toBe(false);
    expect(isCrossSiteRequest({ 'sec-fetch-site': 'same-origin' }, service)).toBe(false);
    expect(isCrossSiteRequest({ 'sec-fetch-site': 'none' }, service)).toBe(false);
    expect(isCrossSiteRequest({}, service)).toBe(false);
  });

  it('refuses the pages of other servers on this computer', () => {
    // Another dev server, a local tool's web page, a page served on the dev port when no dev server runs.
    expect(isCrossSiteRequest({ origin: 'http://localhost:5173' }, dev)).toBe(true);
    expect(isCrossSiteRequest({ origin: 'http://127.0.0.1:8080', 'sec-fetch-site': 'same-site' }, dev)).toBe(true);
    expect(isCrossSiteRequest({ origin: 'http://127.0.0.1:47811' }, service)).toBe(true);
    expect(isCrossSiteRequest({ origin: 'http://127.0.0.1' }, service)).toBe(true);
    // The right port, but not the service's scheme.
    expect(isCrossSiteRequest({ origin: 'https://127.0.0.1:47810' }, service)).toBe(true);
    // An image, script or link on another local page sends no Origin, only Sec-Fetch-Site.
    expect(isCrossSiteRequest({ 'sec-fetch-site': 'same-site' }, dev)).toBe(true);
  });
});

describe('HTTP server (standalone mode, no token): hardening', () => {
  let server: Server;
  let port: number;
  beforeAll(async () => {
    server = await startServer({ port: 0, uiDir: uiDir(), routes, log: quiet });
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('refuses what a page of another site sends, even a plain GET', async () => {
    const res = await call(port, '/api/ping', { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body).code).toBe('cross_site');
    expect((await call(port, '/api/ping', { Origin: 'https://evil.example' })).status).toBe(403);
  });

  it('still answers the panel and programs without a browser', async () => {
    expect((await call(port, '/api/ping', { 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200);
    expect((await call(port, '/api/ping', { Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200);
    expect((await call(port, '/api/ping', { Origin: `http://localhost:${port}` })).status).toBe(200);
    expect((await call(port, '/api/ping')).status).toBe(200);
  });

  it('refuses the pages of other local servers, the dev port included when none was named', async () => {
    for (const origin of ['http://127.0.0.1:47811', 'http://localhost:5173', `http://127.0.0.1:${port + 1}`]) {
      const res = await call(port, '/api/ping', { Origin: origin, 'Sec-Fetch-Site': 'same-site' });
      expect(res.status, origin).toBe(403);
      expect(JSON.parse(res.body).code).toBe('cross_site');
    }
    expect((await call(port, '/api/ping', { 'Sec-Fetch-Site': 'same-site' })).status).toBe(403);
  });

  it('answers the page of the dev server it was told about', async () => {
    const dev = await startServer({ port: 0, devUiPort: 47811, routes, log: quiet });
    try {
      const p = (dev.address() as AddressInfo).port;
      expect((await call(p, '/api/ping', { Origin: 'http://127.0.0.1:47811', 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200);
      expect((await call(p, '/api/ping', { Origin: `http://127.0.0.1:${p}` })).status).toBe(200);
      expect((await call(p, '/api/ping', { Origin: 'http://127.0.0.1:47812' })).status).toBe(403);
    } finally {
      await new Promise<void>((r) => dev.close(() => r()));
    }
  });

  it('answers refused input with 400 and a stable code, not 500', async () => {
    const zod = await call(port, '/api/zod');
    expect(zod.status).toBe(400);
    const body = JSON.parse(zod.body);
    expect(body.code).toBe('invalid_input');
    expect(body.error).toMatch(/name: /);
    expect(body.error).toMatch(/count: /);
    const bad = await call(port, '/api/bad');
    expect(bad.status).toBe(400);
    expect(JSON.parse(bad.body)).toEqual({ error: 'host is required', code: 'no_host' });
  });

  it('gives panel files an ETag and answers a matching If-None-Match with 304', async () => {
    for (const path of ['/', '/index.html', '/assets/app.js', '/locales/de.json']) {
      const first = await call(port, path);
      expect(first.status, path).toBe(200);
      const etag = first.headers.etag as string;
      expect(etag, path).toMatch(/^"[\w-]{27}"$/);
      const again = await call(port, path, { 'If-None-Match': etag });
      expect(again.status, path).toBe(304);
      expect(again.body).toBe('');
      expect(again.headers.etag).toBe(etag);
      expect(again.headers['cache-control']).toBe(first.headers['cache-control']);
      // Weak and listed forms match too; another tag does not.
      expect((await call(port, path, { 'If-None-Match': `"other", W/${etag}` })).status, path).toBe(304);
      expect((await call(port, path, { 'If-None-Match': '"other"' })).status, path).toBe(200);
    }
    // The panel's own files stay revalidated on every open.
    expect((await call(port, '/locales/de.json')).headers['cache-control']).toBe('no-cache');
    expect((await call(port, '/index.html')).headers['content-security-policy']).toBeTruthy();
  });

  it('makes a new ETag when a file changes', async () => {
    const dir = uiDir();
    const s = await startServer({ port: 0, uiDir: dir, routes, log: quiet });
    const p = (s.address() as AddressInfo).port;
    try {
      const before = (await call(p, '/locales/de.json')).headers.etag as string;
      writeFileSync(join(dir, 'locales', 'de.json'), '{"hello":"Hallo!","more":"mehr"}');
      const after = await call(p, '/locales/de.json', { 'If-None-Match': before });
      expect(after.status).toBe(200);
      expect(after.headers.etag).not.toBe(before);
      expect(JSON.parse(after.body).more).toBe('mehr');
    } finally {
      await new Promise<void>((r) => s.close(() => r()));
    }
  });
});

describe('HTTP server (sidecar mode): hardening', () => {
  it('leaves cross-site refusal to the token there', async () => {
    const s = await startServer({ port: 0, token: 'tok-9', routes, log: quiet });
    const p = (s.address() as AddressInfo).port;
    try {
      expect((await call(p, '/api/ping', { 'X-Sidecar-Token': 'tok-9', Origin: 'vscode-file://vscode-app' })).status).toBe(200);
      expect((await call(p, '/api/ping', { Origin: 'vscode-file://vscode-app' })).status).toBe(401);
    } finally {
      await new Promise<void>((r) => s.close(() => r()));
    }
  });
});

describe('zodMessage', () => {
  it('names the first few problems and how many more there are', () => {
    const r = z.array(z.number()).safeParse(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(r.success).toBe(false);
    const msg = zodMessage(r.error!);
    expect(msg).toMatch(/^0: /);
    expect(msg).toMatch(/2 more/);
    expect(msg.length).toBeLessThanOrEqual(500);
  });
});
