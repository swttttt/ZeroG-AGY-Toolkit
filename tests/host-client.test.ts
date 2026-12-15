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

describe('conversation list: what Antigravity shows inside another conversation', () => {
  const COORD = '0c000000-1111-4222-8333-444444444444';
  const id = (n: number) => `0${n}000000-1111-4222-8333-444444444444`;
  const running = { status: 'CASCADE_RUN_STATUS_RUNNING', stepCount: 3 };
  const trajectories = {
    trajectorySummaries: {
      // The swarm's coordinator: a main conversation names itself as its root.
      [COORD]: { ...running, annotations: { title: '分析云端连接问题' }, trajectoryMetadata: { rootConversationId: COORD } },
      // A worker linked by its parent only, its root naming itself.
      [id(1)]: { ...running, summary: 'Swarm Worker (lib-cleanup)', trajectoryMetadata: { rootConversationId: id(1), parentConversationId: COORD } },
      // A worker linked both ways, started like a subagent.
      [id(2)]: { ...running, summary: 'Swarm Worker (prefs)', trajectoryMetadata: { rootConversationId: COORD, parentConversationId: COORD, subagentSpec: { role: 'prefs' } } },
      // A side question and a battle-mode fork: never in the list either.
      [id(3)]: { ...running, trajectoryType: 'CORTEX_TRAJECTORY_TYPE_SIDE_QUESTION', trajectoryMetadata: { rootConversationId: id(3), parentConversationId: COORD } },
      [id(4)]: { ...running, trajectoryMetadata: { rootConversationId: id(4), isBattleModeFork: true } },
      [id(5)]: { ...running, trajectoryMetadata: { rootConversationId: id(5), sourceMetadata: { hideFromConversationList: true } } },
      // A fork the user made is a conversation of the list.
      [id(6)]: { ...running, summary: 'my fork', forkParentConversationId: COORD, trajectoryMetadata: { rootConversationId: id(6) } },
    },
  };
  const fetchImpl = (async (url: string) => {
    const method = String(url).split('/').at(-1);
    if (method === 'GetAllCascadeTrajectories') return new Response(JSON.stringify(trajectories));
    if (method === 'SearchConversations') return new Response(JSON.stringify({ results: [{ cascadeId: COORD, title: '分析云端连接问题' }] }));
    return new Response('not found', { status: 404 });
  }) as unknown as typeof fetch;

  it('links swarm workers to their coordinator and marks every unlisted one', async () => {
    const sessions = await new HostAdapter(PATHS, quiet, ENV, fetchImpl).sessions();
    const by = (sid: string) => sessions.find((s) => s.id === sid)!;
    expect(by(COORD)).toMatchObject({ running: true });
    expect(by(COORD).rootId).toBeUndefined();
    expect(by(COORD).hidden).toBeUndefined();
    expect(by(id(1))).toMatchObject({ rootId: COORD, hidden: true });
    expect(by(id(2))).toMatchObject({ rootId: COORD, hidden: true });
    expect(by(id(3))).toMatchObject({ rootId: COORD, hidden: true });
    for (const n of [4, 5]) {
      expect(by(id(n)).hidden, id(n)).toBe(true);
      expect(by(id(n)).rootId).toBeUndefined();
    }
    expect(by(id(6)).hidden).toBeUndefined();
    expect(by(id(6))).toMatchObject({ forkParentId: COORD });
  });
});
