import { request } from 'node:http';
import type { AddressInfo, Server } from 'node:net';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpError, isLoopbackHost, startServer, type Handler } from '../src/server/http';
import { createLogger, redact } from '../src/server/logger';

interface Res {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function call(port: number, path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: opts.headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

const routes = new Map<string, Handler>([
  ['GET /api/ping', async () => ({ kind: 'json', data: { pong: true } })],
  ['POST /api/echo', async ({ body }) => ({ kind: 'json', data: await body() })],
  ['GET /api/fail', async () => { throw new HttpError(418, 'teapot', 'teapot'); }],
  ['GET /api/crash', async () => { throw new Error('boom token=abc123'); }],
]);
const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });

function uiDir() {
  const dir = mkdtempSync(join(tmpdir(), 'zerog-ui-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>');
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(dir, '..', 'secret.txt'), 'nope');
  return dir;
}

describe('HTTP server (sidecar mode, with token)', () => {
  let server: Server;
  let port: number;
  beforeAll(async () => {
    server = await startServer({ port: 0, token: 'tok-123', uiDir: uiDir(), routes, log: quiet });
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('binds to loopback only', () => {
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
  });

  it('requires the sidecar token on the API', async () => {
    expect((await call(port, '/api/ping')).status).toBe(401);
    expect((await call(port, '/api/ping', { headers: { 'X-Sidecar-Token': 'wrong' } })).status).toBe(401);
    const ok = await call(port, '/api/ping', { headers: { 'X-Sidecar-Token': 'tok-123' } });
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toEqual({ pong: true });
    expect(ok.headers['x-content-type-options']).toBe('nosniff');
    // A token in the URL ends up in logs and history: only the header counts.
    expect((await call(port, '/api/ping?token=tok-123')).status).toBe(401);
  });

  it('accepts JSON writes only', async () => {
    const h = { 'X-Sidecar-Token': 'tok-123' };
    expect((await call(port, '/api/echo', { method: 'POST', headers: { ...h, 'Content-Type': 'text/plain' }, body: '{"a":1}' })).status).toBe(415);
    const ok = await call(port, '/api/echo', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: '{"a":1}' });
    expect(JSON.parse(ok.body)).toEqual({ a: 1 });
  });

  it('maps errors without leaking internals', async () => {
    const h = { 'X-Sidecar-Token': 'tok-123' };
    const fail = await call(port, '/api/fail', { headers: h });
    expect(fail.status).toBe(418);
    expect(JSON.parse(fail.body)).toEqual({ error: 'teapot', code: 'teapot' });
    const crash = await call(port, '/api/crash', { headers: h });
    expect(crash.status).toBe(500);
    expect(crash.body).not.toContain('boom');
    expect((await call(port, '/api/nope', { headers: h })).status).toBe(404);
    expect((await call(port, '/api/ping', { method: 'DELETE', headers: { ...h, 'Content-Type': 'application/json' } })).status).toBe(405);
  });

  it('serves the UI with a CSP and refuses path traversal', async () => {
    const index = await call(port, '/');
    expect(index.status).toBe(200);
    expect(String(index.headers['content-security-policy'])).toContain("script-src 'self'");
    expect((await call(port, '/assets/app.js')).headers['cache-control']).toContain('immutable');
    expect((await call(port, '/..%2Fsecret.txt')).status).toBe(404);
    expect((await call(port, '/../secret.txt')).body).not.toBe('nope');
  });
});

describe('HTTP server (standalone, no token)', () => {
  let server: Server;
  let port: number;
  beforeAll(async () => {
    server = await startServer({ port: 0, routes, log: quiet });
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('rejects non-loopback Host headers (DNS rebinding)', async () => {
    expect((await call(port, '/api/ping', { headers: { Host: 'evil.example:80' } })).status).toBe(403);
    expect((await call(port, '/api/ping', { headers: { Host: `localhost:${port}` } })).status).toBe(200);
  });

  it('classifies hosts', () => {
    expect(isLoopbackHost('127.0.0.1:47810')).toBe(true);
    expect(isLoopbackHost('[::1]:1')).toBe(true);
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('127.0.0.1.evil.com')).toBe(false);
    expect(isLoopbackHost(undefined)).toBe(false);
  });
});

describe('redact', () => {
  it('masks tokens, keys and emails in log lines', () => {
    const out = redact('csrf x-codeium-csrf-token: abcdef123456 token=zzz999 sk-ant-1234567890abcdef user@example.com');
    expect(out).not.toMatch(/abcdef123456|zzz999|sk-ant-1234567890abcdef|user@example\.com/);
  });
});
