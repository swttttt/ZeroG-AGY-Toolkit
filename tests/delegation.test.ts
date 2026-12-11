import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo, Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { serveDelegation } from '../src/cli/mcp-delegation';
import { AiHelperService, callProvider } from '../src/server/ai-client';
import { registerAiRoutes } from '../src/server/ai-routes';
import { createLocalToken, endpointPath, writeEndpoint } from '../src/server/endpoint-file';
import {
  buildBuiltinCliArgs,
  compareCliVersions,
  DELEGATION_DEPTH_ENV,
  ExternalSubagentManager,
  extractCliError,
  findDesktopCodexBinary,
  isValidCliModel,
  resolvePreferredCodexBinary,
} from '../src/server/external-agent';
import { CliModelDiscovery, fetchProviderModels, parseCodexConfigModel, parseCodexModelsCache } from '../src/server/model-discovery';
import { startServer, type Handler } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import { SettingsStore } from '../src/server/store/settings';
import type { AiProviderConfig, CustomCliAgentConfig, DelegationTargetsResponse, ExternalSubagentRun } from '../src/shared/api';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const dirs: string[] = [];
const tempDir = (name: string) => {
  const d = mkdtempSync(join(tmpdir(), `zerog-del-${name}-`));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const OPENAI: AiProviderConfig = {
  id: 'p1',
  name: 'DeepSeek',
  protocol: 'openai',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-deepseek-test-1234567890',
  model: 'deepseek-chat',
  enabled: true,
};

function makeFakeSpawn() {
  const spawned: Array<{ file: string; args: string[]; env: NodeJS.ProcessEnv; stdin: string; finish: (code: number, out?: string) => void }> = [];
  const spawnFn = ((file: string, args: string[], opts?: { env?: NodeJS.ProcessEnv }) => {
    const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: EventEmitter; stderr: EventEmitter; kill: () => void };
    child.stdin = new PassThrough();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    let closed = false;
    const finish = (code: number, out?: string) => {
      if (closed) return;
      closed = true;
      if (out) child.stdout.emit('data', Buffer.from(out));
      child.emit('close', code);
    };
    const entry = { file, args, env: opts?.env ?? {}, stdin: '', finish };
    child.stdin.on('data', (c: Buffer) => {
      entry.stdin += c.toString('utf8');
    });
    child.kill = () => finish(143);
    spawned.push(entry);
    return child;
  }) as unknown as typeof import('node:child_process').spawn;
  return { spawned, spawnFn };
}

describe('multi-turn custom API client', () => {
  it('formats multi-turn messages for OpenAI, OpenAI Responses, Anthropic, and Gemini', async () => {
    const bodies: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      bodies.push({ url: u, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
      if (u.endsWith('/chat/completions')) return new Response(JSON.stringify({ model: 'm1', choices: [{ message: { content: 'r-oai' } }] }), { status: 200 });
      if (u.endsWith('/responses')) return new Response(JSON.stringify({ model: 'm2', output_text: 'r-resp' }), { status: 200 });
      if (u.endsWith('/v1/messages')) return new Response(JSON.stringify({ model: 'm3', content: [{ type: 'text', text: 'r-anth' }] }), { status: 200 });
      return new Response(JSON.stringify({ modelVersion: 'm4', candidates: [{ content: { parts: [{ text: 'r-gem' }] } }] }), { status: 200 });
    }) as unknown as typeof fetch;

    const messages = [
      { role: 'user' as const, content: 'Hi' },
      { role: 'assistant' as const, content: 'Hello!' },
      { role: 'user' as const, content: 'Review auth.ts' },
    ];

    expect((await callProvider(OPENAI, { system: 'Be concise', messages, fetchFn: mockFetch })).text).toBe('r-oai');
    expect((await callProvider({ ...OPENAI, protocol: 'openai-responses' }, { system: 'Be concise', messages, fetchFn: mockFetch })).text).toBe('r-resp');
    expect((await callProvider({ ...OPENAI, protocol: 'anthropic', baseUrl: '' }, { system: 'Be concise', messages, fetchFn: mockFetch })).text).toBe('r-anth');
    expect((await callProvider({ ...OPENAI, protocol: 'gemini', baseUrl: '' }, { system: 'Be concise', messages, fetchFn: mockFetch })).text).toBe('r-gem');

    expect(bodies[0]!.body.messages).toEqual([
      { role: 'system', content: 'Be concise' },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello!' },
      { role: 'user', content: 'Review auth.ts' },
    ]);
    expect(bodies[1]!.body.input).toEqual(messages);
    expect(bodies[2]!.body.messages).toEqual(messages);
    expect(bodies[3]!.body.contents).toEqual([
      { role: 'user', parts: [{ text: 'Hi' }] },
      { role: 'model', parts: [{ text: 'Hello!' }] },
      { role: 'user', parts: [{ text: 'Review auth.ts' }] },
    ]);
  });

  it('aborts promptly when external AbortSignal fires', async () => {
    const ctrl = new AbortController();
    const hangingFetch = ((_u: string | URL, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
      })) as unknown as typeof fetch;

    const p = callProvider(OPENAI, { prompt: 'hello', signal: ctrl.signal, timeoutMs: 30_000, fetchFn: hangingFetch });
    ctrl.abort();
    await expect(p).rejects.toThrow(/cancelled/i);
  });
});

describe('async parallel subagent engine with gemini, agy, custom CLI & recursion guard', () => {
  it('supports async start, parallel runs, long-poll wait, cancel, and depth protection', async () => {
    const existing = new Set(['/usr/local/bin/gemini', '/usr/local/bin/agy', '/usr/local/bin/opencode']);
    const { spawned, spawnFn } = makeFakeSpawn();
    const mgr = new ExternalSubagentManager({
      log: quiet,
      platform: 'darwin',
      env: { PATH: '/usr/local/bin' },
      exists: (p) => existing.has(p),
      spawnFn,
      maxConcurrent: 2,
    });

    const detected = mgr.detectAll();
    expect(detected.gemini).toEqual({ available: true, path: '/usr/local/bin/gemini' });
    expect(detected.agy).toEqual({ available: true, path: '/usr/local/bin/agy' });

    const custom: CustomCliAgentConfig = { id: 'c1', name: 'OpenCode', command: 'opencode', args: ['run', '-'], enabled: true };
    expect(mgr.resolveCustomCli(custom)).toMatchObject({ available: true, resolvedPath: '/usr/local/bin/opencode' });

    // Start two subagents in parallel without blocking
    const r1 = mgr.start({ target: 'gemini', prompt: 'Summarize src/', source: 'mcp', depth: 0 });
    const r2 = mgr.start({ target: 'custom', customCli: custom, prompt: 'Write tests', source: 'mcp', depth: 0 });
    expect(r1.status).toBe('running');
    expect(r2.status).toBe('running');
    expect(mgr.activeCount()).toBe(2);

    // Concurrency cap enforced
    expect(() => mgr.start({ target: 'agy', prompt: 'Third task' })).toThrow(/Too many external subagents/);

    // Verify args, stdin, and propagated ZEROG_DELEGATION_DEPTH=1
    expect(spawned[0]!.args).toEqual(['-p', '.', '-o', 'text']);
    expect(spawned[0]!.env[DELEGATION_DEPTH_ENV]).toBe('1');
    expect(spawned[1]!.args).toEqual(['run', '-']);
    expect(spawned[1]!.env[DELEGATION_DEPTH_ENV]).toBe('1');

    // Wait wakes immediately when r1 finishes
    const waiting = mgr.wait(r1.id, 5000);
    setTimeout(() => spawned[0]!.finish(0, 'Gemini summary ready'), 15);
    const done1 = await waiting;
    expect(done1).toMatchObject({ id: r1.id, status: 'done', output: 'Gemini summary ready' });

    // Cancel terminates r2 cleanly
    expect(mgr.cancel(r2.id)).toBe(true);
    expect(mgr.get(r2.id)?.status).toBe('cancelled');
    expect(mgr.activeCount()).toBe(0);

    // Recursion depth >= 1 is blocked
    const blocked = mgr.start({ target: 'agy', prompt: 'Loop!', depth: 1 });
    expect(blocked.status).toBe('error');
    expect(blocked.error).toMatch(/recursion limit/i);

    // agy CLI runs with --print
    const rAgy = mgr.start({ target: 'agy', prompt: 'Explain architecture', depth: 0 });
    expect(spawned[2]!.args).toEqual(['--print']);
    spawned[2]!.finish(0, 'Architecture summary');
    expect(await mgr.wait(rAgy.id, 1000)).toMatchObject({ status: 'done', output: 'Architecture summary' });

    // Model override builds safe CLI args and rejects flag injection / invalid characters
    expect(buildBuiltinCliArgs('codex', 'gpt-5.3-codex')).toEqual(['exec', '--skip-git-repo-check', '-m', 'gpt-5.3-codex', '-']);
    expect(buildBuiltinCliArgs('claude', 'sonnet')).toEqual(['-p', '--output-format', 'text', '--model', 'sonnet']);
    expect(buildBuiltinCliArgs('gemini', 'gemini-2.5-pro')).toEqual(['-p', '.', '-o', 'text', '-m', 'gemini-2.5-pro']);
    expect(isValidCliModel('--dangerously-skip-permissions')).toBe(false);
    expect(isValidCliModel('gpt 5')).toBe(false);
    expect(() => buildBuiltinCliArgs('codex', '--evil')).toThrow(/Invalid CLI model/);

    // Error extraction surfaces the real API error rather than early cache/color warnings
    expect(extractCliError('Warning: 256-color\nERROR: {"type":"error","message":"model_not_found"}', '', 'exit 1')).toContain('model_not_found');
    expect(extractCliError('Warning: 256-color', 'ModelNotFoundError: Model "x" is not supported', 'exit 1')).toContain('ModelNotFoundError');
  });
});

describe('sidecar delegation routes & MCP server round trip', () => {
  function makeMcpSession(endpointFile: string, extraEnv: NodeJS.ProcessEnv = {}) {
    const input = new PassThrough();
    const output = new PassThrough();
    const replies: Array<Record<string, unknown>> = [];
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
    const done = serveDelegation(input, output, { env: { ZEROG_ENDPOINT_FILE: endpointFile, ...extraEnv } });
    let seq = 0;
    const rpc = async (method: string, params: Record<string, unknown> = {}) => {
      const id = ++seq;
      const before = replies.length;
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      while (replies.length <= before) await new Promise<void>((r) => waiters.push(r));
      return replies[replies.length - 1]!;
    };
    return {
      rpc,
      close: async () => {
        input.end();
        await done;
      },
    };
  }

  it('enforces opt-in switches, serves all 5 MCP delegation tools, and blocks recursive calls', async () => {
    const dir = tempDir('mcp');
    const settings = new SettingsStore(dir);
    await settings.load();
    await settings.update({ ai: { ...settings.get().ai, defaultProviderId: 'p1', providers: [OPENAI] } });

    const existing = new Set(['/usr/local/bin/codex', '/usr/local/bin/agy']);
    const { spawned, spawnFn } = makeFakeSpawn();
    const mockFetch = (async () =>
      new Response(JSON.stringify({ model: 'deepseek-chat', choices: [{ message: { content: 'Looks clean, 0 issues.' } }], usage: { prompt_tokens: 20, completion_tokens: 10 } }), {
        status: 200,
      })) as unknown as typeof fetch;

    const mgr = new ExternalSubagentManager({
      log: quiet,
      platform: 'darwin',
      env: { PATH: '/usr/local/bin' },
      exists: (p) => existing.has(p),
      spawnFn,
      fetchFn: mockFetch,
    });
    const routes = new Map<string, Handler>();
    registerAiRoutes(routes, { settings, ai: new AiHelperService(mockFetch), subagents: mgr, fetchFn: mockFetch });

    const localToken = createLocalToken();
    const server: Server = await startServer({ port: 0, token: 'sidecar-tok', localToken, routes, log: quiet });
    const port = (server.address() as AddressInfo).port;
    await writeEndpoint({ port, token: localToken, version: '0.6.4' }, dir);
    const epFile = endpointPath(dir);

    const session = makeMcpSession(epFile);
    try {
      const init = (await session.rpc('initialize', { protocolVersion: '2025-06-18' })).result as Record<string, unknown>;
      expect(init.serverInfo).toMatchObject({ name: 'zerog-delegation' });

      const tools = ((await session.rpc('tools/list')).result as { tools: Array<{ name: string; annotations: { readOnlyHint: boolean } }> }).tools;
      expect(tools.map((t) => t.name)).toEqual([
        'zerog_list_delegation_targets',
        'zerog_ask_model',
        'zerog_spawn_subagent',
        'zerog_get_subagent',
        'zerog_cancel_subagent',
      ]);
      expect(tools.find((t) => t.name === 'zerog_ask_model')!.annotations.readOnlyHint).toBe(true);
      expect(tools.find((t) => t.name === 'zerog_spawn_subagent')!.annotations.readOnlyHint).toBe(false);

      // 1. List targets works even while switches are off
      const listRes = (await session.rpc('tools/call', { name: 'zerog_list_delegation_targets', arguments: {} })).result as { structuredContent: DelegationTargetsResponse };
      expect(listRes.structuredContent.allowMcpDelegation).toBe(false);
      expect(listRes.structuredContent.providers).toHaveLength(1);
      expect(listRes.structuredContent.providers[0]!.maskedKey).toBe('sk-d•••7890');

      // 2. Calling ask_model or spawn while disabled returns isError
      const deniedAsk = (await session.rpc('tools/call', { name: 'zerog_ask_model', arguments: { prompt: 'Review this' } })).result as { isError?: boolean; content: Array<{ text: string }> };
      expect(deniedAsk.isError).toBe(true);
      expect(deniedAsk.content[0]!.text).toMatch(/turned off/i);

      // 3. Turn on AGY → external delegation; ask_model and codex spawn succeed, while agy still requires allowExternalToAgy
      await settings.update({ ai: { ...settings.get().ai, allowMcpDelegation: true } });
      const askOk = (await session.rpc('tools/call', { name: 'zerog_ask_model', arguments: { prompt: 'Review auth.ts' } })).result as { isError?: boolean; content: Array<{ text: string }> };
      expect(askOk.isError).toBeUndefined();
      expect(askOk.content[0]!.text).toContain('Looks clean, 0 issues.');

      const deniedAgy = (await session.rpc('tools/call', { name: 'zerog_spawn_subagent', arguments: { target: 'agy', prompt: 'hi' } })).result as { isError?: boolean };
      expect(deniedAgy.isError).toBe(true);

      // 4. Spawn codex asynchronously (waitSeconds=0) with a model override, poll via get_subagent, and verify completion
      const spawnRes = (await session.rpc('tools/call', { name: 'zerog_spawn_subagent', arguments: { target: 'codex', model: 'gpt-5.3-codex', prompt: 'Audit tests', waitSeconds: 0 } })).result as {
        structuredContent: ExternalSubagentRun;
      };
      const runId = spawnRes.structuredContent.id;
      expect(spawnRes.structuredContent.status).toBe('running');
      expect(spawnRes.structuredContent.model).toBe('gpt-5.3-codex');
      expect(spawned).toHaveLength(1);
      expect(spawned[0]!.args).toEqual(['exec', '--skip-git-repo-check', '-m', 'gpt-5.3-codex', '-']);

      const getPromise = session.rpc('tools/call', { name: 'zerog_get_subagent', arguments: { id: runId, waitSeconds: 5 } });
      setTimeout(() => spawned[0]!.finish(0, 'All 12 tests audited'), 20);
      const getRes = (await getPromise).result as { structuredContent: ExternalSubagentRun; content: Array<{ text: string }> };
      expect(getRes.structuredContent.status).toBe('done');
      expect(getRes.content[0]!.text).toContain('All 12 tests audited');

      // 5. Turn on allowExternalToAgy and cancel an in-flight agy run
      await settings.update({ ai: { ...settings.get().ai, allowExternalToAgy: true } });
      const agyRun = (await session.rpc('tools/call', { name: 'zerog_spawn_subagent', arguments: { target: 'agy', prompt: 'Deep check', waitSeconds: 0 } })).result as {
        structuredContent: ExternalSubagentRun;
      };
      expect(agyRun.structuredContent.status).toBe('running');
      const cancelRes = (await session.rpc('tools/call', { name: 'zerog_cancel_subagent', arguments: { id: agyRun.structuredContent.id } })).result as { structuredContent: { ok: boolean } };
      expect(cancelRes.structuredContent.ok).toBe(true);

      // 6. Custom CLI CRUD via HTTP
      const saveCli = await fetch(`http://127.0.0.1:${port}/api/ai/clis/save`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Aider', command: 'aider', args: ['--yes'] }),
      });
      expect(saveCli.status).toBe(200);
      const savedBody = (await saveCli.json()) as { id: string };
      expect(settings.get().ai.customClis).toHaveLength(1);

      const delCli = await fetch(`http://127.0.0.1:${port}/api/ai/clis/delete`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: savedBody.id }),
      });
      expect(delCli.status).toBe(200);
      expect(settings.get().ai.customClis).toHaveLength(0);
    } finally {
      await session.close();
    }

    // 7. Nested MCP session (ZEROG_DELEGATION_DEPTH=1) is prevented from looping
    const nested = makeMcpSession(epFile, { [DELEGATION_DEPTH_ENV]: '1' });
    try {
      const blocked = (await nested.rpc('tools/call', { name: 'zerog_spawn_subagent', arguments: { target: 'codex', prompt: 'Recurse', waitSeconds: 0 } })).result as {
        isError?: boolean;
        content: Array<{ text: string }>;
      };
      expect(blocked.isError).toBe(true);
      expect(blocked.content[0]!.text).toMatch(/recursion limit/i);
    } finally {
      await nested.close();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

describe('automatic model discovery for custom API providers and local CLIs', () => {
  it('fetches live models for OpenAI, Anthropic, and Gemini without putting Gemini key in URL', async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      seen.push({ url: u, headers: (init?.headers ?? {}) as Record<string, string> });
      if (u === 'https://api.deepseek.com/v1/models') {
        return new Response(JSON.stringify({ data: [{ id: 'deepseek-reasoner' }, { id: 'deepseek-chat' }] }), { status: 200 });
      }
      if (u === 'https://api.anthropic.com/v1/models') {
        return new Response(JSON.stringify({ data: [{ id: 'claude-sonnet-4-6', display_name: 'Claude Sonnet 4.6' }] }), { status: 200 });
      }
      if (u === 'https://generativelanguage.googleapis.com/v1beta/models') {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;

    const oai = await fetchProviderModels({ protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1/chat/completions', apiKey: 'sk-ds' }, { fetchFn: mockFetch });
    expect(oai.models.map((m) => m.id)).toEqual(['deepseek-chat', 'deepseek-reasoner']);

    const anth = await fetchProviderModels({ protocol: 'anthropic', baseUrl: '', apiKey: 'sk-ant-1' }, { fetchFn: mockFetch });
    expect(anth.models).toEqual([{ id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', source: 'live' }]);

    const gem = await fetchProviderModels({ protocol: 'gemini', baseUrl: '', apiKey: 'AIzaTest12345' }, { fetchFn: mockFetch });
    expect(gem.models).toEqual([{ id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', source: 'live' }]);
    expect(seen[2]!.url).not.toContain('AIzaTest12345');
    expect(seen[2]!.headers['x-goog-api-key']).toBe('AIzaTest12345');
  });

  it('discovers live Codex models via app-server JSON-RPC and falls back to local cache & config', async () => {
    expect(parseCodexConfigModel('# comment\nmodel = "gpt-5.6-luna"\n[profiles.x]\nmodel = "ignored"')).toBe('gpt-5.6-luna');
    expect(
      parseCodexModelsCache({
        models: [
          { slug: 'gpt-5.6-luna', display_name: 'GPT-5.6-Luna', visibility: 'list' },
          { slug: 'gpt-reserve', display_name: 'GPT-Reserve', visibility: 'hide' },
        ],
      }),
    ).toEqual([
      { id: 'gpt-5.6-luna', label: 'GPT-5.6-Luna', source: 'cache' },
      { id: 'gpt-reserve', label: 'GPT-Reserve', hidden: true, source: 'cache' },
    ]);

    const fakeSpawn = (() => {
      const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: EventEmitter; stderr: EventEmitter; kill: () => void };
      child.stdin = new PassThrough();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => {};
      child.stdin.on('data', (chunk: Buffer) => {
        for (const line of chunk.toString('utf8').split('\n')) {
          if (!line.trim()) continue;
          const m = JSON.parse(line) as { id?: number; method?: string };
          if (m.id === 1 && m.method === 'initialize') {
            child.stdout.emit('data', Buffer.from(`${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { userAgent: 'codex' } })}\n`));
          } else if (m.id === 2 && m.method === 'model/list') {
            child.stdout.emit(
              'data',
              Buffer.from(
                `${JSON.stringify({
                  jsonrpc: '2.0',
                  id: 2,
                  result: {
                    data: [
                      { id: 'gpt-5.6-sol', displayName: 'GPT-5.6-Sol', isDefault: false, hidden: true },
                      { id: 'gpt-5.6-luna', displayName: 'GPT-5.6-Luna', isDefault: true, hidden: false },
                    ],
                  },
                })}\n`,
              ),
            );
          }
        }
      });
      return child;
    }) as unknown as typeof import('node:child_process').spawn;

    const files = new Map<string, string>([
      ['/usr/local/bin/codex', ''],
      ['/home/u/.codex/config.toml', 'model = "gpt-6.2-astra"\n'],
    ]);
    const discovery = new CliModelDiscovery({
      platform: 'darwin',
      home: '/home/u',
      env: { PATH: '/usr/local/bin' },
      exists: (p) => files.has(p),
      readText: (p) => {
        const v = files.get(p);
        if (v === undefined) throw new Error('ENOENT');
        return v;
      },
      spawnFn: fakeSpawn,
    });
    const res = await discovery.discover('codex', true);
    expect(res.available).toBe(true);
    expect(res.source).toBe('live');
    expect(res.defaultModel).toBe('gpt-5.6-luna');
    expect(res.configuredModel).toBe('gpt-6.2-astra');
    expect(res.models.map((m) => m.id)).toEqual(['gpt-5.6-luna', 'gpt-5.6-sol']);
  });

  it('peeks at what is known without starting a CLI; only a lookup starts codex app-server', async () => {
    const started: string[][] = [];
    // A codex that starts and ends at once, answering nothing.
    const recordingSpawn = ((_file: string, args: string[]) => {
      started.push(args);
      const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: EventEmitter; stderr: EventEmitter; kill: () => void };
      child.stdin = new PassThrough();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => {};
      setImmediate(() => child.emit('close', 0));
      return child;
    }) as unknown as typeof import('node:child_process').spawn;
    const files = new Map<string, string>([
      ['/usr/local/bin/codex', ''],
      ['/home/u/.codex/config.toml', 'model = "gpt-6.2-astra"\n'],
      ['/home/u/.codex/models_cache.json', JSON.stringify({ models: [{ slug: 'gpt-5.6-luna', display_name: 'GPT-5.6-Luna', visibility: 'list' }] })],
    ]);
    const discovery = new CliModelDiscovery({
      platform: 'darwin',
      home: '/home/u',
      env: { PATH: '/usr/local/bin' },
      exists: (p) => files.has(p),
      readText: (p) => {
        const v = files.get(p);
        if (v === undefined) throw new Error('ENOENT');
        return v;
      },
      spawnFn: recordingSpawn,
    });
    const peeked = await discovery.peek('codex');
    expect(peeked).toMatchObject({ available: true, source: 'cache', configuredModel: 'gpt-6.2-astra' });
    expect(peeked.models.map((m) => m.id)).toEqual(['gpt-5.6-luna']);
    expect(Object.keys(await discovery.peekAll()).sort()).toEqual(['agy', 'claude', 'codex', 'gemini']);
    expect(started).toEqual([]);
    // A lookup starts it; what it found is then what a peek returns.
    const found = await discovery.discover('codex', true);
    expect(started).toEqual([['app-server', '--listen', 'stdio://']]);
    expect(await discovery.peek('codex')).toBe(found);
    expect(started).toHaveLength(1);
  });

  it('prefers Codex Desktop bundled codex.exe when its version is newer than PATH', async () => {
    expect(compareCliVersions('codex-cli 0.174.0-alpha.17', 'codex-cli 0.146.0')).toBeGreaterThan(0);
    expect(compareCliVersions('codex-cli 0.174.0', 'codex-cli 0.174.0-alpha.17')).toBeGreaterThan(0);

    const desktopExe = 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1201.5006.0_x64__abc\\app\\resources\\codex.exe';
    const pathExe = 'C:\\Users\\u\\.vite-plus\\bin\\codex.exe';
    const existing = new Set([desktopExe, pathExe]);
    const queryReg = async (args: string[]) => {
      if (args.includes('/k')) return 'HKEY_CURRENT_USER\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages\\OpenAI.Codex_26.1201.5006.0_x64__abc\r\n';
      return '    PackageRootFolder    REG_SZ    C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1201.5006.0_x64__abc\r\n';
    };
    expect(await findDesktopCodexBinary({ platform: 'win32', exists: (p) => existing.has(p), queryReg })).toBe(desktopExe);

    const picked = await resolvePreferredCodexBinary({
      platform: 'win32',
      env: { Path: 'C:\\Users\\u\\.vite-plus\\bin' },
      home: 'C:\\Users\\u',
      exists: (p) => existing.has(p),
      queryReg,
      readVersion: async (b) => (b === desktopExe ? 'codex-cli 0.174.0-alpha.17' : 'codex-cli 0.146.0'),
    });
    expect(picked).toEqual({ path: desktopExe, version: 'codex-cli 0.174.0-alpha.17' });
  });
});
