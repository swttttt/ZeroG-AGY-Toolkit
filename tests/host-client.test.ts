import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HostAdapter } from '../src/host/adapter';
import { LsClient, RpcError, RpcHealth } from '../src/host/ls-client';
import { createLogger } from '../src/server/logger';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const endpoint = { address: '127.0.0.1:5', csrfToken: 'token-123', source: 'sidecar-env' } as ConstructorParameters<typeof LsClient>[0];
const ENV = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5', ANTIGRAVITY_CSRF_TOKEN: 'token-123' };
const PATHS = { appDataDir: '/none', configDir: '/none', dataDir: '/none' };

async function timed<T>(p: Promise<T>): Promise<{ ms: number; error: unknown }> {
  const started = Date.now();
  try {
    await p;
    return { ms: Date.now() - started, error: undefined };
  } catch (error) {
    return { ms: Date.now() - started, error };
  }
}

describe('language server client: one time limit for the whole call', () => {
  it('gives up on a body that stalls after the headers came', async () => {
    const stalled = (async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('{"trajectorySummaries":'));
            // …and nothing more, ever.
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as unknown as typeof fetch;
    const client = new LsClient(endpoint, stalled, 8000, new RpcHealth());
    const { ms, error } = await timed(client.call('GetAllCascadeTrajectories', {}, z.object({}).loose(), { timeoutMs: 150 }));
    expect(error).toBeInstanceOf(RpcError);
    expect((error as RpcError).code).toBe('timeout');
    expect(ms).toBeLessThan(2000);
  });

  it('gives up on a fetch that does not stop when aborted', async () => {
    const deaf = (() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    const client = new LsClient(endpoint, deaf, 8000, new RpcHealth());
    const { ms, error } = await timed(client.call('GetAllCascadeTrajectories', {}, z.object({}).loose(), { timeoutMs: 100 }));
    expect((error as RpcError).code).toBe('timeout');
    expect(ms).toBeLessThan(2000);
  });

  it('still tells an unreachable server from a slow one, and reads a normal answer', async () => {
    const refused = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const { error } = await timed(new LsClient(endpoint, refused, 8000, new RpcHealth()).call('GetAllCascadeTrajectories', {}, z.object({})));
    expect((error as RpcError).code).toBe('unreachable');
    const fine = (async () => new Response('{"ok":true}', { status: 200 })) as unknown as typeof fetch;
    expect(await new LsClient(endpoint, fine, 8000, new RpcHealth()).call('GetAllCascadeTrajectories', {}, z.object({ ok: z.boolean() }))).toEqual({ ok: true });
  });
});

describe('host connection check', () => {
  const counting = (healthy: boolean) => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(String(url));
      return new Response('', { status: healthy ? 200 : 503 });
    }) as unknown as typeof fetch;
    return { calls, fetchImpl };
  };

  it('asks /healthz once when the language server answers', async () => {
    const { calls, fetchImpl } = counting(true);
    const adapter = new HostAdapter(PATHS, quiet, ENV, fetchImpl);
    expect((await adapter.connection()).connected).toBe(true);
    expect(calls.filter((u) => u.endsWith('/healthz'))).toHaveLength(1);
    await adapter.connection();
    expect(calls.filter((u) => u.endsWith('/healthz'))).toHaveLength(2);
  });

  it('looks for the server again once when it does not answer', async () => {
    const { calls, fetchImpl } = counting(false);
    const adapter = new HostAdapter(PATHS, quiet, ENV, fetchImpl);
    const status = await adapter.connection();
    expect(status).toMatchObject({ connected: false, error: 'unreachable' });
    expect(calls.filter((u) => u.endsWith('/healthz'))).toHaveLength(2);
  });
});
