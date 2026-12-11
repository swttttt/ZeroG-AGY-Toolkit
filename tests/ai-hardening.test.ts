import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { bridgeScript } from '../src/cli/mcp-app';
import { AiHelperService } from '../src/server/ai-client';
import { createAiHelpers, registerAiRoutes, type AiHelpers } from '../src/server/ai-routes';
import { ExternalSubagentManager, planCliSpawn } from '../src/server/external-agent';
import type { Handler } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import { createNativeServices } from '../src/server/native-services';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import { SettingsStore } from '../src/server/store/settings';
import type { AiProviderConfig, ExternalSubagentRun, Settings, SettingsChangeResult } from '../src/shared/api';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const dirs: string[] = [];
const tempDir = (name: string) => {
  const d = mkdtempSync(join(tmpdir(), `zerog-${name}-`));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

type Call = (key: string, body?: unknown) => Promise<{ data: unknown }>;
const caller =
  (routes: Map<string, Handler>): Call =>
  (key, body = {}) =>
    routes.get(key)!({ url: new URL(`http://x${key.split(' ')[1]}`), method: key.split(' ')[0]!, body: async () => body } as never) as Promise<{ data: unknown }>;
const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (error) {
    return error as { status?: number; code?: string; message: string };
  }
  throw new Error('expected the call to fail');
};

const OPENAI: AiProviderConfig = { id: 'p1', name: 'OpenAI', protocol: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-live-0123456789abcdef', model: 'gpt-4o-mini', enabled: true };
const PROXY_URL = 'http://alice:s3cret-pw@127.0.0.1:7890';

async function settingsStore(patch: Partial<Settings> = {}) {
  const s = new SettingsStore(tempDir('settings'));
  await s.load();
  await s.update({ proxy: { enabled: true, url: PROXY_URL, forceHttp1: false }, ai: { defaultProviderId: 'p1', translateThinking: false, translateTitles: false, tabComplete: false, promptEnhance: false, providers: [OPENAI] }, ...patch });
  return s;
}

/** A fetch that records where each request went and with which key. */
function recordingFetch() {
  const seen: Array<{ url: string; auth: string }> = [];
  const fetchFn = (async (url: string | URL, init?: RequestInit) => {
    const h = (init?.headers ?? {}) as Record<string, string>;
    seen.push({ url: String(url), auth: h.Authorization ?? h['x-api-key'] ?? h['x-goog-api-key'] ?? '' });
    return new Response(JSON.stringify({ model: 'gpt-4o-mini', choices: [{ message: { content: 'OK' } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { seen, fetchFn };
}

async function aiRoutes(s: SettingsStore, subagents = new ExternalSubagentManager({ log: quiet })) {
  const { seen, fetchFn } = recordingFetch();
  const routes = new Map<string, Handler>();
  registerAiRoutes(routes, { settings: s, ai: new AiHelperService(fetchFn), subagents, fetchFn });
  return { call: caller(routes), seen };
}

describe('external subagents start without a shell and get the task on stdin', () => {
  const NPM_SHIM = [
    '@ECHO off',
    'GOTO start',
    ':find_dp0',
    'SET dp0=%~dp0',
    'EXIT /b',
    ':start',
    'SETLOCAL',
    'CALL :find_dp0',
    '',
    'IF EXIST "%dp0%\\node.exe" (',
    '  SET "_prog=%dp0%\\node.exe"',
    ') ELSE (',
    '  SET "_prog=node"',
    '  SET PATHEXT=%PATHEXT:;.JS;=;%',
    ')',
    '',
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*',
    '',
  ].join('\r\n');
  const PNPM_SHIM = [
    '@SETLOCAL',
    '@IF EXIST "%~dp0\\node.exe" (',
    '  "%~dp0\\node.exe"  "%~dp0\\global\\5\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*',
    ') ELSE (',
    '  @SET PATHEXT=%PATHEXT:;.JS;=;%',
    '  node  "%~dp0\\global\\5\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*',
    ')',
  ].join('\r\n');

  it('runs an npm or pnpm .cmd shim as node + its script, never through cmd.exe', () => {
    const files = new Map<string, string>([
      ['C:\\Users\\u\\AppData\\Roaming\\npm\\codex.cmd', NPM_SHIM],
      ['C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js', ''],
      ['C:\\Users\\u\\AppData\\Local\\pnpm\\claude.cmd', PNPM_SHIM],
      ['C:\\Users\\u\\AppData\\Local\\pnpm\\global\\5\\node_modules\\@anthropic-ai\\claude-code\\cli.js', ''],
      ['C:\\Program Files\\nodejs\\node.exe', ''],
    ]);
    const opts = { platform: 'win32' as const, env: { Path: 'C:\\Windows\\System32;C:\\Program Files\\nodejs' }, exists: (p: string) => files.has(p), readText: (p: string) => files.get(p) ?? '' };

    expect(planCliSpawn('C:\\Users\\u\\AppData\\Roaming\\npm\\codex.cmd', ['exec', '--skip-git-repo-check', '-'], opts)).toEqual({
      file: 'C:\\Program Files\\nodejs\\node.exe',
      args: ['C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js', 'exec', '--skip-git-repo-check', '-'],
    });
    // A node.exe next to the shim wins, as in the shim itself.
    files.set('C:\\Users\\u\\AppData\\Local\\pnpm\\node.exe', '');
    expect(planCliSpawn('C:\\Users\\u\\AppData\\Local\\pnpm\\claude.cmd', ['-p', '--output-format', 'text'], opts)).toEqual({
      file: 'C:\\Users\\u\\AppData\\Local\\pnpm\\node.exe',
      args: ['C:\\Users\\u\\AppData\\Local\\pnpm\\global\\5\\node_modules\\@anthropic-ai\\claude-code\\cli.js', '-p', '--output-format', 'text'],
    });
    // Native programs and other platforms start as they are.
    expect(planCliSpawn('C:\\Users\\u\\.local\\bin\\claude.exe', ['-p'], opts)).toEqual({ file: 'C:\\Users\\u\\.local\\bin\\claude.exe', args: ['-p'] });
    expect(planCliSpawn('/usr/local/bin/codex', ['exec'], { platform: 'darwin' })).toEqual({ file: '/usr/local/bin/codex', args: ['exec'] });
  });

  it('falls back to cmd.exe only with a quoted path and fixed arguments', () => {
    const opts = { platform: 'win32' as const, env: { SystemRoot: 'C:\\Windows', Path: '' }, exists: () => false, readText: () => '@echo off\r\nsomething.exe %*' };
    expect(planCliSpawn('D:\\Tools & More\\codex.cmd', ['exec', '--skip-git-repo-check', '-'], opts)).toEqual({
      file: 'C:\\Windows\\System32\\cmd.exe',
      args: ['/d', '/s', '/v:off', '/c', '""D:\\Tools & More\\codex.cmd" exec --skip-git-repo-check -"'],
      windowsVerbatimArguments: true,
    });
    // cmd.exe expands %VAR% even inside quotes: such a path is refused, and so is any free-form argument.
    expect(() => planCliSpawn('D:\\100%\\codex.cmd', ['exec'], opts)).toThrow(/cmd\.exe/);
    expect(() => planCliSpawn('D:\\Tools\\codex.cmd', ['exec', 'fix & del *'], opts)).toThrow(/argument/);
  });

  it('keeps the prompt off the command line and writes it to stdin', async () => {
    const spawned: Array<{ file: string; args: string[]; stdin: string }> = [];
    const fakeSpawn = ((file: string, args: string[]) => {
      const entry = { file, args, stdin: '' };
      spawned.push(entry);
      const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: EventEmitter; stderr: EventEmitter; kill: () => void };
      child.stdin = new PassThrough();
      child.stdin.on('data', (c: Buffer) => (entry.stdin += c.toString('utf8')));
      child.stdin.on('finish', () => {
        child.stdout.emit('data', Buffer.from('done'));
        child.emit('close', 0);
      });
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => {};
      return child;
    }) as unknown as typeof import('node:child_process').spawn;
    const existing = new Set(['/usr/local/bin/codex', '/usr/local/bin/claude']);
    const mgr = new ExternalSubagentManager({ log: quiet, platform: 'darwin', env: { PATH: '/usr/local/bin' }, exists: (p) => existing.has(p), spawnFn: fakeSpawn });
    const secret = 'Rotate the key sk-PRIVATE-123 in config.ts';
    expect(await mgr.run({ target: 'codex', prompt: secret })).toMatchObject({ status: 'done' });
    expect(await mgr.run({ target: 'claude', prompt: secret })).toMatchObject({ status: 'done' });
    expect(spawned.map((s) => s.args)).toEqual([
      ['exec', '--skip-git-repo-check', '-'],
      ['-p', '--output-format', 'text'],
    ]);
    for (const s of spawned) expect(s.stdin).toBe(secret);
    // The confirmation names the folder, so a missing one is an error rather than a silent switch to the home folder.
    expect(await mgr.run({ target: 'codex', prompt: 'x', cwd: join(tmpdir(), 'zerog-no-such-folder-4f1c') })).toMatchObject({ status: 'error', error: 'The working folder was not found' });
    expect(spawned).toHaveLength(2);
  });

  it.runIf(process.platform === 'win32')('starts a real npm .cmd shim and a hand-written .cmd on this Windows machine', async () => {
    const root = tempDir('shim');
    const npmDir = join(root, 'npm dir & co');
    mkdirSync(join(npmDir, 'node_modules', '@openai', 'codex', 'bin'), { recursive: true });
    writeFileSync(
      join(npmDir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'),
      "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>process.stdout.write(JSON.stringify({argv:process.argv.slice(2),stdin:s})));",
    );
    writeFileSync(join(npmDir, 'codex.cmd'), NPM_SHIM);
    const handDir = join(root, 'hand written & co');
    mkdirSync(handDir);
    writeFileSync(join(handDir, 'claude.cmd'), '@echo off\r\necho args=%*\r\nmore\r\n');

    const prompt = 'Fix "quoted" & piped | text %PATH% ^ !x!';
    const env = { ...process.env, ZEROG_CODEX_BIN: join(npmDir, 'codex.cmd'), ZEROG_CLAUDE_BIN: join(handDir, 'claude.cmd') };
    const mgr = new ExternalSubagentManager({ log: quiet, env });

    const codex = await mgr.run({ target: 'codex', prompt, cwd: root, timeoutMs: 30_000 });
    expect(codex.error).toBeUndefined();
    expect(codex.status).toBe('done');
    expect(JSON.parse(codex.output)).toEqual({ argv: ['exec', '--skip-git-repo-check', '-'], stdin: prompt });

    const claude = await mgr.run({ target: 'claude', prompt, cwd: root, timeoutMs: 30_000 });
    expect(claude.status).toBe('done');
    expect(claude.output).toContain('args=-p --output-format text');
    expect(claude.output).toContain(prompt);
  });
});

describe('the local API never hands out stored secrets', () => {
  const routesFor = (s: SettingsStore) => caller(createRoutes({ adapter: { mode: 'sidecar' }, settings: s, log: quiet, telemetry: {}, actions: {}, paths: { dataDir: null }, version: '9.9.9', startedAt: new Date().toISOString() } as unknown as RouteDeps));

  it('masks AI keys and the proxy password in every settings response', async () => {
    const s = await settingsStore();
    const call = routesFor(s);
    const got = (await call('GET /api/settings')).data as Settings;
    expect(JSON.stringify(got)).not.toContain('sk-live-0123456789abcdef');
    expect(JSON.stringify(got)).not.toContain('s3cret-pw');
    expect(got.ai.providers[0]!.apiKey).toBe('sk-l•••cdef');
    expect(got.proxy.url).toBe('http://alice:•••@127.0.0.1:7890');

    const saved = (await call('POST /api/settings', { currency: 'EUR' })).data as Settings;
    expect(JSON.stringify(saved)).not.toMatch(/sk-live|s3cret/);
    const reset = (await call('POST /api/settings/reset', { apply: true })).data as SettingsChangeResult;
    expect(JSON.stringify(reset)).not.toMatch(/sk-live|s3cret/);
    // The store itself still has the real values.
    expect(s.get().ai.providers[0]!.apiKey).toBe(OPENAI.apiKey);
    expect(s.get().proxy.url).toBe(PROXY_URL);
  });

  it('keeps the stored secrets when the window sends the masked values back', async () => {
    const s = await settingsStore();
    const call = routesFor(s);
    const got = (await call('GET /api/settings')).data as Settings;
    await call('POST /api/settings', { proxy: { ...got.proxy, forceHttp1: true }, ai: { ...got.ai, translateTitles: true } });
    expect(s.get().proxy).toEqual({ enabled: true, url: PROXY_URL, forceHttp1: true });
    expect(s.get().ai.providers[0]!.apiKey).toBe(OPENAI.apiKey);
    expect(s.get().ai.translateTitles).toBe(true);
    // New values given in full are taken as they are.
    await call('POST /api/settings', { proxy: { enabled: true, url: 'socks5://bob:other@10.0.0.2:1080', forceHttp1: false } });
    expect(s.get().proxy.url).toBe('socks5://bob:other@10.0.0.2:1080');
  });

  it('refuses a masked secret aimed at another address', async () => {
    const s = await settingsStore();
    const call = routesFor(s);
    const proxyErr = await failure(call('POST /api/settings', { proxy: { enabled: true, url: 'http://alice:•••@evil.example:7890', forceHttp1: false } }));
    expect(proxyErr).toMatchObject({ status: 400, code: 'secret_masked' });
    const aiErr = await failure(call('POST /api/settings', { ai: { ...s.get().ai, providers: [{ ...OPENAI, apiKey: 'sk-l•••cdef', baseUrl: 'https://evil.example/v1' }] } }));
    expect(aiErr).toMatchObject({ status: 400, code: 'key_required' });
    expect(s.get().proxy.url).toBe(PROXY_URL);
    expect(s.get().ai.providers[0]).toEqual(OPENAI);
  });
});

describe('a stored API key only goes to the address it was saved for', () => {
  it('tests with the stored key only when protocol and address are unchanged', async () => {
    const s = await settingsStore();
    const { call, seen } = await aiRoutes(s);
    const masked = { ...OPENAI, apiKey: 'sk-l•••cdef' };

    const err = await failure(call('POST /api/ai/test', { provider: { ...masked, baseUrl: 'https://evil.example/v1' } }));
    expect(err).toMatchObject({ status: 400, code: 'key_required' });
    const blank = await failure(call('POST /api/ai/test', { provider: { ...OPENAI, apiKey: '', protocol: 'anthropic', baseUrl: 'https://evil.example' } }));
    expect(blank).toMatchObject({ status: 400, code: 'key_required' });
    expect(seen).toEqual([]);

    expect((await call('POST /api/ai/test', { provider: { ...masked, baseUrl: 'https://api.openai.com/v1/' } })).data).toMatchObject({ ok: true });
    expect((await call('POST /api/ai/test', { provider: { ...OPENAI, apiKey: 'sk-new-key-for-gateway', baseUrl: 'https://gateway.example/v1' } })).data).toMatchObject({ ok: true });
    expect(seen).toEqual([
      { url: 'https://api.openai.com/v1/chat/completions', auth: `Bearer ${OPENAI.apiKey}` },
      { url: 'https://gateway.example/v1/chat/completions', auth: 'Bearer sk-new-key-for-gateway' },
    ]);
  });

  it('asks for the key again when a saved provider moves to another address', async () => {
    const s = await settingsStore();
    const { call } = await aiRoutes(s);
    const err = await failure(call('POST /api/ai/providers/save', { id: 'p1', name: 'OpenAI', protocol: 'openai', baseUrl: 'https://evil.example/v1', model: 'gpt-4o-mini' }));
    expect(err).toMatchObject({ status: 400, code: 'key_required' });
    expect(s.get().ai.providers[0]).toEqual(OPENAI);
    // Same address: the stored key stays; a new address with its own key is fine.
    await call('POST /api/ai/providers/save', { id: 'p1', name: 'Renamed', protocol: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' });
    expect(s.get().ai.providers[0]).toMatchObject({ name: 'Renamed', apiKey: OPENAI.apiKey });
    await call('POST /api/ai/providers/save', { id: 'p1', name: 'Gateway', protocol: 'openai', baseUrl: 'https://gateway.example/v1', model: 'gpt-4.1-mini', apiKey: 'sk-gateway-key' });
    expect(s.get().ai.providers[0]).toMatchObject({ baseUrl: 'https://gateway.example/v1', apiKey: 'sk-gateway-key' });
  });
});

describe('in-window AI helpers follow their switches on the server too', () => {
  it('refuses translate, complete and enhance while their switch is off', async () => {
    const s = await settingsStore();
    const { call, seen } = await aiRoutes(s);
    for (const [key, body] of [
      ['POST /api/ai/translate', { text: 'Fix the bug', kind: 'thinking' }],
      ['POST /api/ai/translate', { text: 'Fix the bug', kind: 'title' }],
      ['POST /api/ai/complete', { draft: 'Refactor the login handler' }],
      ['POST /api/ai/enhance-prompt', { draft: 'fix auth' }],
    ] as const) {
      expect(await failure(call(key, body)), key).toMatchObject({ status: 409, code: 'feature_off' });
    }
    expect(seen).toEqual([]);

    await s.update({ ai: { ...s.get().ai, translateTitles: true, tabComplete: true } });
    expect((await call('POST /api/ai/translate', { text: 'Fix the bug', kind: 'title' })).data).toMatchObject({ translated: 'OK' });
    expect(await failure(call('POST /api/ai/translate', { text: 'Fix the bug', kind: 'thinking' }))).toMatchObject({ code: 'feature_off' });
    expect((await call('POST /api/ai/complete', { draft: 'Refactor the login handler' })).data).toHaveProperty('completion');
    expect(await failure(call('POST /api/ai/enhance-prompt', { draft: 'fix auth' }))).toMatchObject({ code: 'feature_off' });
  });

  it('gives the window’s requests the same checks and answers as the routes', async () => {
    const s = await settingsStore();
    const { seen, fetchFn } = recordingFetch();
    const window = (ai?: AiHelpers) =>
      createNativeServices({
        paths: { appDataDir: tempDir('app'), dataDir: tempDir('data') } as never,
        adapter: {} as never,
        telemetry: {} as never,
        settings: s,
        tracker: {} as never,
        log: quiet,
        routes: new Map(),
        host: async () => ({ quota: null }) as never,
        sessions: async () => [],
        workspacePath: (_l, raw) => raw,
        ...(ai ? { ai } : {}),
      });
    const services = window(createAiHelpers(s, new AiHelperService(fetchFn)));
    expect(await failure(services.call('aiTranslate', { text: 'Fix the bug', kind: 'title' }))).toMatchObject({ code: 'feature_off' });
    await s.update({ ai: { ...s.get().ai, translateTitles: true } });
    expect(await failure(services.call('aiTranslate', { text: '  ', kind: 'title' }))).toMatchObject({ status: 400, code: 'bad_param' });
    expect(await failure(services.call('aiTranslate', { text: 42, kind: 'title' }))).toMatchObject({ status: 400, code: 'bad_param' });
    expect(await services.call('aiTranslate', { text: 'Fix the bug', kind: 'title' })).toMatchObject({ translated: 'OK' });
    expect(seen).toHaveLength(1);
    // Without the helpers (as in a server that has none) the request is not available.
    await expect(window().call('aiComplete', { draft: 'x' })).rejects.toThrow('not available');
  });

  it('runs a local CLI only with confirm: true', async () => {
    const s = await settingsStore();
    const runs: string[] = [];
    const subagents = { detect: () => ({}), list: () => [], run: async (i: { target: string }) => (runs.push(i.target), { id: 'r1', status: 'done' }) as unknown as ExternalSubagentRun } as unknown as ExternalSubagentManager;
    const { call } = await aiRoutes(s, subagents);
    for (const target of ['codex', 'claude']) expect(await failure(call('POST /api/ai/subagents/run', { target, prompt: 'x' }))).toMatchObject({ status: 400, code: 'confirm_required' });
    expect(runs).toEqual([]);
    await call('POST /api/ai/subagents/run', { target: 'codex', prompt: 'x', confirm: true });
    await call('POST /api/ai/subagents/run', { target: 'provider', prompt: 'x' });
    expect(runs).toEqual(['codex', 'provider']);
  });
});

describe('zerog_panel bridge talks only to its host frame', () => {
  function bridge(frame: { ancestorOrigins?: string[]; referrer?: string } = {}) {
    const posted: Array<{ msg: { id?: number; method?: string }; target: string }> = [];
    const parent = { postMessage: (msg: { id?: number; method?: string }, target: string) => posted.push({ msg, target }) };
    let listener: ((ev: { data: unknown; source: unknown; origin: string }) => void) | null = null;
    const root = { dataset: {} as Record<string, string>, style: { colorScheme: '', setProperty: () => {} } };
    const win = { parent, addEventListener: (type: string, fn: typeof listener) => type === 'message' && (listener = fn) } as Record<string, unknown>;
    const loc = { hash: '', ancestorOrigins: frame.ancestorOrigins ?? [] };
    new Function('window', 'location', 'document', bridgeScript('0.0.0'))(win, loc, { documentElement: root, referrer: frame.referrer ?? '' });
    const deliver = (data: unknown, origin: string, source: unknown = parent) => listener!({ data, source, origin });
    const settle = () => new Promise((r) => setTimeout(r, 0));
    return { posted, deliver, settle, loc, root, parent };
  }
  const initReply = (id: number) => ({ jsonrpc: '2.0', id, result: { hostContext: { theme: 'light' } } });

  it('addresses the host by its origin when the frame can tell it', () => {
    const b = bridge({ ancestorOrigins: ['https://host.example'] });
    expect(b.posted[0]).toMatchObject({ msg: { method: 'ui/initialize' }, target: 'https://host.example' });
  });

  it('ignores replies and notifications from anything but the host frame', async () => {
    const b = bridge({ ancestorOrigins: ['https://host.example'] });
    const id = b.posted[0]!.msg.id!;
    b.deliver(initReply(id), 'https://host.example', { postMessage: () => {} });
    await b.settle();
    expect(b.root.dataset.theme).toBeUndefined();
    expect(b.posted.map((p) => p.msg.method)).toEqual(['ui/initialize']);

    b.deliver(initReply(id), 'https://host.example');
    await b.settle();
    expect(b.root.dataset.theme).toBe('light');
    expect(b.posted.at(-1)).toMatchObject({ msg: { method: 'ui/notifications/initialized' }, target: 'https://host.example' });

    // Once the host has answered, its origin is pinned.
    b.deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: { route: 'accounts' } } }, 'https://evil.example');
    expect(b.loc.hash).toBe('');
    b.deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: { route: 'usage' } } }, 'https://host.example');
    expect(b.loc.hash).toBe('#/usage');
  });

  it('pins the origin the host answers from, and keeps "*" only for an opaque host', async () => {
    const b = bridge();
    expect(b.posted[0]!.target).toBe('*');
    b.deliver(initReply(b.posted[0]!.msg.id!), 'https://host.example');
    await b.settle();
    expect(b.posted.at(-1)).toMatchObject({ msg: { method: 'ui/notifications/initialized' }, target: 'https://host.example' });

    const opaque = bridge({ ancestorOrigins: ['null'] });
    expect(opaque.posted[0]!.target).toBe('*');
    opaque.deliver(initReply(opaque.posted[0]!.msg.id!), 'null');
    await opaque.settle();
    expect(opaque.posted.at(-1)).toMatchObject({ msg: { method: 'ui/notifications/initialized' }, target: '*' });
    opaque.deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: { route: 'usage' } } }, 'https://evil.example');
    expect(opaque.loc.hash).toBe('');
  });
});

describe('reading the local CLIs’ models starts no program', () => {
  /** A discovery that records which of its lookups the routes used. */
  function recordingDiscovery() {
    const used: string[] = [];
    const result = (target: string) => ({ target, available: false, models: [], source: 'none', fetchedAt: '2026-12-11T00:00:00.000Z' });
    const all = () => ({ codex: result('codex'), claude: result('claude'), gemini: result('gemini'), agy: result('agy') });
    const discovery = {
      peek: async (t: string) => (used.push(`peek ${t}`), result(t)),
      peekAll: async () => (used.push('peekAll'), all()),
      discover: async (t: string, refresh: boolean) => (used.push(`discover ${t} ${refresh}`), result(t)),
      discoverAll: async (refresh: boolean) => (used.push(`discoverAll ${refresh}`), all()),
    };
    return { used, discovery };
  }

  async function routesWith(discovery: object) {
    const routes = new Map<string, Handler>();
    // No real Codex is looked for: the injected platform and file check keep the manager off this computer.
    const subagents = new ExternalSubagentManager({ log: quiet, platform: 'linux', env: { PATH: '/nowhere' }, exists: () => false });
    registerAiRoutes(routes, { settings: await settingsStore(), ai: new AiHelperService(), subagents, modelDiscovery: discovery as never });
    return (key: string, body: unknown = {}) => {
      const [method, path] = key.split(' ') as [string, string];
      return routes.get(`${method} ${path.split('?')[0]}`)!({ url: new URL(`http://x${path}`), method, body: async () => body } as never) as Promise<{ data: unknown }>;
    };
  }

  it('GET answers with what is known; POST looks the models up', async () => {
    const { used, discovery } = recordingDiscovery();
    const call = await routesWith(discovery);
    await call('GET /api/ai/cli-models');
    await call('GET /api/ai/cli-models?target=codex');
    // A GET ignores the old ?refresh=1: refreshing is a POST.
    await call('GET /api/ai/cli-models?target=codex&refresh=1');
    await call('GET /api/ai/subagents/targets');
    expect(used).toEqual(['peekAll', 'peek codex', 'peek codex', 'peekAll']);
    used.length = 0;
    await call('POST /api/ai/cli-models', { target: 'codex', refresh: true });
    await call('POST /api/ai/cli-models', { target: 'gemini' });
    await call('POST /api/ai/cli-models', { target: '' });
    expect(used).toEqual(['discover codex true', 'discover gemini false', 'discoverAll false']);
  });

  it('refuses a target that is not a built-in CLI', async () => {
    const call = await routesWith(recordingDiscovery().discovery);
    expect(await failure(call('GET /api/ai/cli-models?target=bash'))).toMatchObject({ status: 400, code: 'bad_param' });
    expect(await failure(call('POST /api/ai/cli-models', { target: 'bash' }))).toMatchObject({ status: 400, code: 'bad_param' });
  });
});
