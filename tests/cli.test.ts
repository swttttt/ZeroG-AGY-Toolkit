import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo, Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLI_VERSION, matchAccounts, NOT_RUNNING, pidAlive, ZeroGClient, type AccountView } from '../src/cli/client';
import { serve } from '../src/cli/mcp';
import { run, type CliIO } from '../src/cli/zerog';
import { installShims, planShims } from '../src/server/cli-shims';
import { createLocalToken, endpointPath, readEndpoint, removeEndpoint, writeEndpoint } from '../src/server/endpoint-file';
import { isLoopbackAddress, startServer, type Handler } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import type { AccountsResponse, AccountSwitchCheck, AgentsResponse, MetaResponse, QuotaReport, UsageReport } from '../src/shared/api';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const NOW = new Date('2026-12-07T10:00:00.000Z');
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString();
const SIDECAR_TOKEN = 'sidecar-token-123';
const LOCAL = createLocalToken();

// ── What the fake service answers ───────────────────────────────────────────

const META: MetaResponse = {
  name: 'ZeroG-AGY-Toolkit',
  version: '9.8.7',
  mode: 'sidecar',
  platform: process.platform,
  nodeVersion: process.version,
  dataDir: '/data',
  appDataDir: '/appdata',
  host: { connected: true, source: 'sidecar-env', lsVersion: '1.2.3', checkedAt: NOW.toISOString() },
  startedAt: NOW.toISOString(),
};

const ACCOUNTS: AccountsResponse = {
  hostConnected: true,
  current: { id: 'aaaaaaaaaaaa', name: 'Jordan', auth: { valid: true, scopes: 3 } },
  accounts: [
    { id: 'aaaaaaaaaaaa', masked: 'jo•••@example.com', firstSeen: at(-100), lastSeen: at(0), plan: { name: 'Pro' }, quota: { at: at(-1), groups: [{ name: 'Gemini', remaining: 0.8, resetAt: at(2) }] }, days: [] },
    { id: 'bbbbbbbbbbbb', masked: 'sa•••@work.example', firstSeen: at(-200), lastSeen: at(-30), plan: { name: 'Ultra' }, days: [] },
    { id: 'bbbbcccccccc', masked: 'sa•••@other.example', firstSeen: at(-300), lastSeen: at(-40), quota: { at: at(-2), source: 'agy', groups: [{ name: 'Gemini', remaining: 1 }] }, days: [] },
  ],
  events: [],
  groups: [],
  vault: { supported: true, saved: ['bbbbbbbbbbbb'], backup: false },
  switchJob: null,
  suggestion: null,
  agy: { found: false, version: null, supported: false, running: null },
};

const QUOTA: QuotaReport = {
  buckets: [
    { key: 'g/5h', group: 'Gemini', label: 'Gemini 5h', window: '5h', remaining: 0.8, resetTime: at(2), observed: 4 },
    { key: 'g/w', group: 'Gemini', label: 'Gemini weekly', window: 'weekly', remaining: 0.05, resetTime: at(50), observed: 9, forecast: { emptyAt: at(3), beforeReset: true } },
  ],
  history: [],
  recoveries: [],
  plan: [],
  snapshots: [],
  tracking: { count: 0, intervalMin: 5 },
  sources: { remaining: 'official', history: 'parsed', forecast: 'estimated' },
  generatedAt: NOW.toISOString(),
};

const USAGE = {
  range: '7d',
  days: 7,
  from: at(-168),
  to: at(0),
  totals: { input: 1_000_000, cacheRead: 3_000_000, output: 500_000, thinking: 200_000, calls: 42 },
  today: { input: 0, cacheRead: 0, output: 0, thinking: 0, calls: 0 },
  cacheHitRate: 0.75,
  estimatedCostUsd: 12.5,
  unpricedModels: [],
  byModel: [{ key: 'gemini-3-pro', label: 'Gemini 3 Pro', input: 1_000_000, cacheRead: 3_000_000, output: 500_000, thinking: 200_000, calls: 42, retriedCalls: 0, retries: 0, estimatedCostUsd: 12.5 }],
  sessionsScanned: 5,
  sessionsFailed: 0,
  generatedAt: NOW.toISOString(),
} as unknown as UsageReport;

const agent = (id: string, title: string, state: 'running' | 'waiting' | 'idle', extra: object = {}) => ({
  id,
  title,
  status: state === 'idle' ? 'IDLE' : 'RUNNING',
  state,
  activeMs: 0,
  steps: 10,
  toolCalls: 4,
  modelCalls: 6,
  errors: 0,
  cancelled: 0,
  spans: [],
  backgroundTasks: 0,
  ...extra,
});
const AGENTS = {
  agents: [
    agent('11111111-2222-4333-8444-555555555555', 'Refactor auth', 'running', { workspace: '/work/app', startedAt: at(-0.5), current: { tool: 'run_command', target: 'npm test', state: 'running' }, plan: { items: [], done: 2, total: 5 } }),
    agent('22222222-2222-4333-8444-555555555555', 'Fix login\u001b[31m', 'waiting', { current: { tool: 'run_command', target: 'rm -rf dist', state: 'waiting' } }),
    agent('33333333-2222-4333-8444-555555555555', 'Old chat', 'idle'),
  ],
  window: { from: at(-1), to: at(0), hours: 1 },
  totals: { running: 2, active: 2, toolCalls: 8, errors: 0, activeMs: 0 },
  mcp: null,
  background: [],
  failed: 0,
  source: 'official',
  fetchedAt: NOW.toISOString(),
} as unknown as AgentsResponse;

const CHECK: AccountSwitchCheck = { running: 1, hostConnected: true, tasks: [{ id: '11111111-2222-4333-8444-555555555555', title: 'Refactor auth' }] };

const seen: { usageQuery: string[]; switches: unknown[]; agentsQuery: string[] } = { usageQuery: [], switches: [], agentsQuery: [] };
const json = (data: unknown, status = 200) => ({ kind: 'json' as const, data, status });
const routes = new Map<string, Handler>([
  ['GET /api/meta', async () => json(META)],
  ['GET /api/accounts', async () => json(ACCOUNTS)],
  ['GET /api/quota', async () => json(QUOTA)],
  [
    'GET /api/usage',
    async ({ url }) => {
      seen.usageQuery.push(url.search);
      return json(USAGE);
    },
  ],
  [
    'GET /api/agents',
    async ({ url }) => {
      seen.agentsQuery.push(url.search);
      return json(AGENTS);
    },
  ],
  ['GET /api/accounts/switch-check', async () => json(CHECK)],
  [
    'POST /api/accounts/switch',
    async ({ body }) => {
      const input = await body();
      seen.switches.push(input);
      return json({ job: { id: 'job12345', mode: 'switch', from: 'aaaaaaaaaaaa', to: 'bbbbbbbbbbbb', state: 'starting', at: NOW.toISOString() } }, 202);
    },
  ],
]);

let server: Server;
let port: number;
let dir: string;
let endpointFile: string;

beforeAll(async () => {
  server = await startServer({ port: 0, token: SIDECAR_TOKEN, localToken: LOCAL, routes, log: quiet });
  port = (server.address() as AddressInfo).port;
  dir = mkdtempSync(join(tmpdir(), 'zerog-cli-'));
  await writeEndpoint({ port, token: LOCAL, version: '9.8.7' }, dir);
  endpointFile = endpointPath(dir);
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

// ── Helpers ─────────────────────────────────────────────────────────────────

async function cli(argv: string[], env: NodeJS.ProcessEnv = {}, client?: CliIO['client']): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await run(argv, {
    out: (t) => (out += t),
    err: (t) => (err += t),
    env: { ZEROG_ENDPOINT_FILE: endpointFile, ...env },
    isTTY: false,
    now: () => NOW,
    ...(client ? { client } : {}),
  });
  return { code, out, err };
}

interface Res {
  status: number;
  body: string;
}
function call(path: string, headers: Record<string, string> = {}, method = 'GET', body?: string): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers, agent: false }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

type RpcReply = { jsonrpc: string; id: string | number | null; result?: Record<string, unknown>; error?: { code: number; message: string } };
async function mcp(messages: Array<object | string>, env: NodeJS.ProcessEnv = {}): Promise<{ replies: RpcReply[]; raw: string }> {
  const input = new PassThrough();
  const output = new PassThrough();
  let raw = '';
  output.on('data', (c) => (raw += String(c)));
  const done = serve(input, output, { env: { ZEROG_ENDPOINT_FILE: endpointFile, ...env }, now: () => NOW });
  for (const m of messages) input.write(`${typeof m === 'string' ? m : JSON.stringify(m)}\n`);
  input.end();
  await done;
  return { raw, replies: raw.split('\n').filter(Boolean).map((l) => JSON.parse(l) as RpcReply) };
}
const byId = (replies: RpcReply[], id: number) => replies.find((r) => r.id === id)!;

// ── Endpoint file ───────────────────────────────────────────────────────────

describe('endpoint file', () => {
  it('makes 64-hex tokens, different every time', () => {
    const a = createLocalToken();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(createLocalToken()).not.toBe(a);
  });

  it('writes the contract and reads it back', async () => {
    const d = mkdtempSync(join(tmpdir(), 'zerog-ep-'));
    const written = await writeEndpoint({ port: 4321, token: LOCAL, version: '1.2.3' }, d);
    const raw = JSON.parse(readFileSync(join(d, 'endpoint.json'), 'utf8')) as Record<string, unknown>;
    expect(Object.keys(raw).sort()).toEqual(['at', 'node', 'pid', 'port', 'runAsNode', 'token', 'v', 'version']);
    expect(raw).toMatchObject({ v: 1, port: 4321, token: LOCAL, pid: process.pid, version: '1.2.3', node: process.execPath, runAsNode: process.env.ELECTRON_RUN_AS_NODE === '1' });
    expect(Number.isNaN(Date.parse(String(raw.at)))).toBe(false);
    expect(await readEndpoint(d)).toEqual(written);
    if (process.platform !== 'win32') expect(statSync(join(d, 'endpoint.json')).mode & 0o777).toBe(0o600);
  });

  it('refuses a bad token and reads a broken file as missing', async () => {
    const d = mkdtempSync(join(tmpdir(), 'zerog-ep-'));
    await expect(writeEndpoint({ port: 1, token: 'short', version: 'x' }, d)).rejects.toThrow();
    expect(await readEndpoint(d)).toBeNull();
    writeFileSync(join(d, 'endpoint.json'), '{ not json');
    expect(await readEndpoint(d)).toBeNull();
  });

  it('removes the file only while it names this process', async () => {
    const d = mkdtempSync(join(tmpdir(), 'zerog-ep-'));
    await writeEndpoint({ port: 4321, token: LOCAL, version: '1', pid: 999_999 }, d);
    expect(removeEndpoint(d, process.pid)).toBe(false);
    expect(existsSync(join(d, 'endpoint.json'))).toBe(true);
    expect(removeEndpoint(d, 999_999)).toBe(true);
    expect(existsSync(join(d, 'endpoint.json'))).toBe(false);
    expect(removeEndpoint(d, 999_999)).toBe(false);
  });
});

// ── http.ts: the local bearer token ─────────────────────────────────────────

describe('HTTP server: local bearer token', () => {
  it('accepts the local token as a bearer on loopback', async () => {
    const res = await call('/api/meta', { Authorization: `Bearer ${LOCAL}` });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ version: '9.8.7' });
  });

  it('refuses a wrong bearer, the sidecar token as a bearer, and no credential', async () => {
    expect((await call('/api/meta', { Authorization: `Bearer ${createLocalToken()}` })).status).toBe(401);
    expect((await call('/api/meta', { Authorization: `Bearer ${SIDECAR_TOKEN}` })).status).toBe(401);
    expect((await call('/api/meta', { Authorization: LOCAL })).status).toBe(401);
    expect((await call('/api/meta')).status).toBe(401);
  });

  it('keeps the X-Sidecar-Token path unchanged', async () => {
    expect((await call('/api/meta', { 'X-Sidecar-Token': SIDECAR_TOKEN })).status).toBe(200);
    expect((await call(`/api/meta?token=${SIDECAR_TOKEN}`)).status).toBe(401);
    expect((await call('/api/meta', { 'X-Sidecar-Token': LOCAL })).status).toBe(401);
  });

  it('still wants JSON for writes', async () => {
    const h = { Authorization: `Bearer ${LOCAL}` };
    expect((await call('/api/accounts/switch', { ...h, 'Content-Type': 'text/plain' }, 'POST', '{}')).status).toBe(415);
  });

  it('ignores bearers when no local token is configured', async () => {
    const plain = await startServer({ port: 0, token: SIDECAR_TOKEN, routes, log: quiet });
    try {
      const p = (plain.address() as AddressInfo).port;
      const status = await new Promise<number>((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port: p, path: '/api/meta', headers: { Authorization: `Bearer ${LOCAL}` }, agent: false }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on('error', reject);
        req.end();
      });
      expect(status).toBe(401);
    } finally {
      await new Promise<void>((r) => plain.close(() => r()));
    }
  });

  it.each([
    ['127.0.0.1', true],
    ['127.5.6.7', true],
    ['::1', true],
    ['::ffff:127.0.0.1', true],
    ['192.168.1.2', false],
    ['::ffff:10.0.0.1', false],
    ['fe80::1', false],
    ['', false],
    [undefined, false],
  ])('isLoopbackAddress(%j) = %j', (address, expected) => {
    expect(isLoopbackAddress(address)).toBe(expected);
  });
});

// ── The command line ────────────────────────────────────────────────────────

describe('zerog command line', () => {
  it('status: table and --json', async () => {
    const r = await cli(['status']);
    expect(r.code).toBe(0);
    expect(r.err).toBe('');
    expect(r.out).toMatch(/ZeroG\s+9\.8\.7 \(sidecar\)/);
    expect(r.out).toMatch(/Antigravity\s+connected \(language server 1\.2\.3\)/);
    expect(r.out).toMatch(/Account\s+jo•••@example\.com/);
    expect(r.out).toMatch(/Plan\s+Pro/);
    expect(r.out).not.toContain('\u001b[');
    const j = await cli(['status', '--json']);
    expect(JSON.parse(j.out)).toEqual({ version: '9.8.7', mode: 'sidecar', connected: true, antigravity: '1.2.3', account: { id: 'aaaaaaaaaaaa', masked: 'jo•••@example.com', plan: 'Pro', signInValid: true } });
  });

  it('colours only on a terminal', async () => {
    let out = '';
    await run(['status'], { out: (t) => (out += t), err: () => {}, env: { ZEROG_ENDPOINT_FILE: endpointFile }, isTTY: true, now: () => NOW });
    expect(out).toContain('\u001b[');
    out = '';
    await run(['status'], { out: (t) => (out += t), err: () => {}, env: { ZEROG_ENDPOINT_FILE: endpointFile, NO_COLOR: '1' }, isTTY: true, now: () => NOW });
    expect(out).not.toContain('\u001b[');
  });

  it('quota: every window with what is left and when it resets', async () => {
    const r = await cli(['quota']);
    expect(r.code).toBe(0);
    const lines = r.out.trimEnd().split('\n');
    expect(lines[0]).toBe('Quota of jo•••@example.com');
    expect(lines[1]).toMatch(/^GROUP\s+WINDOW\s+LEFT\s+RESETS\s+RUNS OUT$/);
    expect(lines[2]).toMatch(/^Gemini\s+5h\s+80%\s+.*\(in 2h 00m\)$/);
    expect(lines[3]).toMatch(/^Gemini\s+weekly\s+5%\s+.*\(in 2d 2h\)\s+~.* \(est\.\)$/);
    const j = JSON.parse((await cli(['quota', '--json'])).out);
    expect(j.account).toBe('jo•••@example.com');
    expect(j.windows[1]).toEqual({ group: 'Gemini', label: 'Gemini weekly', window: 'weekly', remaining: 0.05, remainingPct: 5, resetsAt: at(50), runsOutAt: at(3) });
  });

  it('accounts: masked address, plan, last quota, saved sign-in, current', async () => {
    const r = await cli(['accounts']);
    expect(r.code).toBe(0);
    const lines = r.out.trimEnd().split('\n');
    expect(lines[0]).toMatch(/^\s+ID\s+ACCOUNT\s+PLAN\s+LAST QUOTA\s+AS OF\s+SAVED SIGN-IN$/);
    expect(lines[1]).toMatch(/^\*\s+aaaaaaaaaaaa\s+jo•••@example\.com\s+Pro\s+Gemini 80%\s+1h 00m ago\s+no$/);
    expect(lines[2]).toMatch(/^\s+bbbbbbbbbbbb\s+sa•••@work\.example\s+Ultra\s+yes$/);
    expect(lines.at(-1)).toContain('* signed in now');
    const j = JSON.parse((await cli(['accounts', '--json'])).out);
    expect(j.switchSupported).toBe(true);
    expect(j.current).toBe('aaaaaaaaaaaa');
    expect(j.accounts.map((a: AccountView) => [a.id, a.current, a.savedSignIn])).toEqual([
      ['aaaaaaaaaaaa', true, false],
      ['bbbbbbbbbbbb', false, true],
      ['bbbbcccccccc', false, false],
    ]);
    expect(j.accounts[2].quota).toEqual({ at: at(-2), source: 'agy', groups: [{ name: 'Gemini', remainingPct: 100 }] });
  });

  it('usage: range passed through, totals and models', async () => {
    seen.usageQuery.length = 0;
    const r = await cli(['usage', '--range', '7d']);
    expect(r.code).toBe(0);
    expect(seen.usageQuery).toEqual(['?range=7d']);
    expect(r.out).toMatch(/Calls\s+42/);
    expect(r.out).toMatch(/Tokens\s+1\.50M/);
    expect(r.out).toMatch(/Cache reads\s+3\.00M/);
    expect(r.out).toMatch(/Cache hits\s+75%/);
    expect(r.out).toMatch(/Cost\s+\$12\.50 \(estimated\)/);
    expect(r.out).toMatch(/Gemini 3 Pro\s+42\s+1\.50M\s+\$12\.50/);
    await cli(['usage', '--range=30d', '--json']);
    await cli(['usage']);
    expect(seen.usageQuery).toEqual(['?range=7d', '?range=30d', '?range=today']);
    const j = JSON.parse((await cli(['usage', '--json'])).out);
    expect(j.tokens).toEqual({ total: 1_500_000, input: 1_000_000, cacheRead: 3_000_000, output: 500_000, thinking: 200_000 });
    const bad = await cli(['usage', '--range', 'forever']);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('--range must be one of today, 7d, 30d');
  });

  it('tasks: running and waiting conversations, control characters stripped', async () => {
    const r = await cli(['tasks']);
    expect(r.code).toBe(0);
    expect(seen.agentsQuery.at(-1)).toBe('?hours=1');
    const lines = r.out.trimEnd().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^running\s+Refactor auth\s+app\s+run_command npm test\s+2\/5\s+30m ago$/);
    expect(lines[2]).toMatch(/^approval\s+Fix login \[31m\s+run_command rm -rf dist$/);
    expect(r.out).not.toContain('\u001b');
    const j = JSON.parse((await cli(['tasks', '--json'])).out);
    expect(j.running).toBe(1);
    expect(j.waiting).toBe(1);
    expect(j.tasks.map((t: { title: string }) => t.title)).toEqual(['Refactor auth', 'Fix login\u001b[31m']);
  });

  it('switch: without --yes only says what would happen and exits 1', async () => {
    seen.switches.length = 0;
    const r = await cli(['switch', 'sa•••@work']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('Would switch Antigravity from jo•••@example.com (aaaaaaaaaaaa) to sa•••@work.example (bbbbbbbbbbbb)');
    expect(r.out).toContain('1 running task(s) would be interrupted: Refactor auth');
    expect(r.out).toContain('zerog switch bbbbbbbbbbbb --yes');
    const j = await cli(['switch', 'bbbbbbbbbbbb', '--json']);
    expect(j.code).toBe(1);
    expect(JSON.parse(j.out)).toMatchObject({ dryRun: true, to: { id: 'bbbbbbbbbbbb' }, runningTasks: 1 });
    expect(seen.switches).toEqual([]);
  });

  it('switch --yes: starts the switch with confirm: true', async () => {
    seen.switches.length = 0;
    const r = await cli(['switch', 'sa@work', '--yes']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Switch started (job job12345)');
    expect(seen.switches).toEqual([{ to: 'bbbbbbbbbbbb', confirm: true }]);
    await cli(['switch', 'bbbbbbbbbbbb', '--yes', '--force']);
    expect(seen.switches[1]).toEqual({ to: 'bbbbbbbbbbbb', confirm: true, force: true });
  });

  it('switch: refuses unclear, unknown, current and unsaved accounts', async () => {
    seen.switches.length = 0;
    const ambiguous = await cli(['switch', 'sa', '--yes']);
    expect(ambiguous.code).toBe(1);
    expect(ambiguous.err).toContain('matches 2 accounts');
    expect((await cli(['switch', 'zz', '--yes'])).err).toContain('no known account matches');
    expect((await cli(['switch', 'jo', '--yes'])).err).toContain('is already signed in');
    expect((await cli(['switch', 'bbbbcccccccc', '--yes'])).err).toContain('no sign-in is saved');
    expect((await cli(['switch'])).code).toBe(2);
    expect(seen.switches).toEqual([]);
  });

  it('matches accounts by id, id prefix or masked prefix', () => {
    const list = [
      { id: 'aaaaaaaaaaaa', masked: 'jo•••@example.com' },
      { id: 'bbbbbbbbbbbb', masked: 'sa•••@work.example' },
    ] as AccountView[];
    expect(matchAccounts(list, 'aaaaaaaaaaaa').map((a) => a.id)).toEqual(['aaaaaaaaaaaa']);
    expect(matchAccounts(list, 'bbbb').map((a) => a.id)).toEqual(['bbbbbbbbbbbb']);
    expect(matchAccounts(list, 'JO•••@EX').map((a) => a.id)).toEqual(['aaaaaaaaaaaa']);
    expect(matchAccounts(list, 'jo***@example').map((a) => a.id)).toEqual(['aaaaaaaaaaaa']);
    expect(matchAccounts(list, 'sa...@work').map((a) => a.id)).toEqual(['bbbbbbbbbbbb']);
    expect(matchAccounts(list, '')).toEqual([]);
  });

  it('help, --version and unknown input', async () => {
    const help = await cli(['help']);
    expect(help.code).toBe(0);
    expect(help.out).toContain('Usage: zerog <command>');
    expect((await cli([])).out).toContain('Commands');
    expect((await cli(['--version'])).out.trim()).toBe(CLI_VERSION);
    const unknown = await cli(['frobnicate']);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('unknown command "frobnicate"');
    expect((await cli(['status', '--colour'])).code).toBe(2);
  });

  it('says clearly when ZeroG is not running', async () => {
    const missing = await cli(['status'], { ZEROG_ENDPOINT_FILE: join(dir, 'nope', 'endpoint.json') });
    expect(missing.code).toBe(1);
    expect(missing.out).toBe('');
    expect(missing.err).toBe(`zerog: ${NOT_RUNNING}\n`);

    const ended = await cli(['quota'], {}, { alive: () => false });
    expect(ended.code).toBe(1);
    expect(ended.err).toContain(NOT_RUNNING);
    expect(ended.err).toContain('has ended');

    // A file left behind by a service whose port is closed now.
    const closed = await startServer({ port: 0, routes, log: quiet });
    const closedPort = (closed.address() as AddressInfo).port;
    await new Promise<void>((r) => closed.close(() => r()));
    const d = mkdtempSync(join(tmpdir(), 'zerog-ep-'));
    await writeEndpoint({ port: closedPort, token: LOCAL, version: '1' }, d);
    const refused = await cli(['tasks'], { ZEROG_ENDPOINT_FILE: endpointPath(d) });
    expect(refused.code).toBe(1);
    expect(refused.err).toContain(NOT_RUNNING);

    // A token from an earlier start.
    const old = mkdtempSync(join(tmpdir(), 'zerog-ep-'));
    await writeEndpoint({ port, token: createLocalToken(), version: '1' }, old);
    const stale = await cli(['status'], { ZEROG_ENDPOINT_FILE: endpointPath(old) });
    expect(stale.code).toBe(1);
    expect(stale.err).toContain('Restart Antigravity');
  });

  it('checks that a process is alive', () => {
    expect(pidAlive(process.pid)).toBe(true);
  });

  it('names a route an older ZeroG does not have', async () => {
    const client = new ZeroGClient({ env: { ZEROG_ENDPOINT_FILE: endpointFile } });
    await expect(client.get('/api/nope?x=1')).rejects.toThrow('ZeroG 9.8.7 does not offer /api/nope: update ZeroG');
  });
});

// ── The MCP server ──────────────────────────────────────────────────────────

describe('zerog MCP server', () => {
  it('initialize, tools/list and tools/call round trip', async () => {
    const { replies, raw } = await mcp([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'zerog_quota', arguments: {} } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'zerog_usage', arguments: { range: '30d' } } },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'zerog_tasks' } },
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'zerog_status', arguments: {} } },
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'zerog_accounts', arguments: {} } },
      { jsonrpc: '2.0', id: 8, method: 'ping' },
    ]);
    // Every line on stdout is a protocol message, one per request (none for the notification).
    expect(raw.endsWith('\n')).toBe(true);
    expect(replies).toHaveLength(8);
    for (const r of replies) expect(r.jsonrpc).toBe('2.0');

    const init = byId(replies, 1).result!;
    expect(init.protocolVersion).toBe('2025-03-26');
    expect(init.capabilities).toEqual({ tools: { listChanged: false } });
    expect(init.serverInfo).toMatchObject({ name: 'zerog' });

    const tools = byId(replies, 2).result!.tools as Array<{ name: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean } }>;
    expect(tools.map((t) => t.name)).toEqual(['zerog_status', 'zerog_quota', 'zerog_accounts', 'zerog_usage', 'zerog_tasks']);
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.annotations.readOnlyHint).toBe(true);
    }

    const quota = byId(replies, 3).result!;
    expect(quota.isError).toBeUndefined();
    expect((quota.content as Array<{ type: string; text: string }>)[0]).toMatchObject({ type: 'text' });
    expect((quota.content as Array<{ text: string }>)[0]!.text).toContain('Gemini 5h: 80% left');
    expect((quota.structuredContent as { windows: unknown[] }).windows).toHaveLength(2);

    expect(seen.usageQuery.at(-1)).toBe('?range=30d');
    expect(byId(replies, 4).result!.structuredContent).toMatchObject({ calls: 42, tokens: { total: 1_500_000, cacheRead: 3_000_000 } });
    expect(byId(replies, 5).result!.structuredContent).toMatchObject({ running: 1, waiting: 1 });
    expect((byId(replies, 5).result!.content as Array<{ text: string }>)[0]!.text).not.toContain('\u001b');
    expect(byId(replies, 6).result!.structuredContent).toMatchObject({ version: '9.8.7', connected: true });
    expect((byId(replies, 7).result!.content as Array<{ text: string }>)[0]!.text).toContain('sa•••@work.example (id bbbbbbbbbbbb)');
    expect(byId(replies, 8).result).toEqual({});
  });

  it('answers an unknown protocol version with its own', async () => {
    const { replies } = await mcp([{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }]);
    expect(byId(replies, 1).result!.protocolVersion).toBe('2025-06-18');
  });

  it('reports tool failures as results and protocol mistakes as errors', async () => {
    const { replies } = await mcp([
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'zerog_usage', arguments: { range: 'forever' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'zerog_switch', arguments: {} } },
      { jsonrpc: '2.0', id: 3, method: 'resources/list' },
      '{ this is not json',
    ]);
    expect(byId(replies, 1).result).toMatchObject({ isError: true });
    expect(byId(replies, 2).error!.code).toBe(-32602);
    expect(byId(replies, 3).error!.code).toBe(-32601);
    expect(replies.find((r) => r.id === null)!.error!.code).toBe(-32700);
  });

  it('says clearly when ZeroG is not running', async () => {
    const { replies } = await mcp([{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'zerog_status', arguments: {} } }], { ZEROG_ENDPOINT_FILE: join(dir, 'gone.json') });
    const r = byId(replies, 1).result!;
    expect(r.isError).toBe(true);
    expect((r.content as Array<{ text: string }>)[0]!.text).toBe(NOT_RUNNING);
  });
});

// ── Launchers in ~/.zerog/bin ───────────────────────────────────────────────

describe('command-line launchers', () => {
  it('Windows: .mjs shims by file URL, .cmd launchers with the runtime', () => {
    const { files, result } = planShims({ platform: 'win32', binDir: 'C:\\Users\\Jo Doe\\.gemini\\plugins\\zerog\\sidecars\\hub\\app\\1.0.0\\bin', home: 'C:\\Users\\Jo Doe', node: 'C:\\Program Files\\Antigravity\\Antigravity.exe', runAsNode: true });
    expect(files.map((f) => f.path)).toEqual([
      'C:\\Users\\Jo Doe\\.zerog\\bin\\zerog.mjs',
      'C:\\Users\\Jo Doe\\.zerog\\bin\\zerog.cmd',
      'C:\\Users\\Jo Doe\\.zerog\\bin\\zerog-mcp.mjs',
      'C:\\Users\\Jo Doe\\.zerog\\bin\\zerog-mcp.cmd',
    ]);
    expect(files[0]!.content).toContain('await import("file:///C:/Users/Jo%20Doe/.gemini/plugins/zerog/sidecars/hub/app/1.0.0/bin/zerog.mjs");');
    const cmd = files[1]!.content;
    expect(cmd).toContain('\r\n');
    expect(cmd).toContain('set "ELECTRON_RUN_AS_NODE=1"');
    expect(cmd).toContain('"C:\\Program Files\\Antigravity\\Antigravity.exe" "C:\\Users\\Jo Doe\\.zerog\\bin\\zerog.mjs" %*');
    expect(result.cli).toBe('C:\\Users\\Jo Doe\\.zerog\\bin\\zerog.cmd');
    expect(result.mcpConfig).toEqual({
      mcpServers: { zerog: { command: 'C:\\Program Files\\Antigravity\\Antigravity.exe', args: ['C:\\Users\\Jo Doe\\.zerog\\bin\\zerog-mcp.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } } },
    });
    const plainNode = planShims({ platform: 'win32', binDir: 'C:\\x\\bin', home: 'C:\\Users\\a%b', node: 'C:\\node\\node.exe', runAsNode: false });
    expect(plainNode.files[1]!.content).not.toContain('ELECTRON_RUN_AS_NODE');
    expect(plainNode.files[1]!.content).toContain('"C:\\Users\\a%%b\\.zerog\\bin\\zerog.mjs"');
    expect(plainNode.result.mcpConfig.mcpServers.zerog.env).toBeUndefined();
  });

  it('macOS / Linux: sh launchers with quoted paths', () => {
    const { files, result } = planShims({ platform: 'darwin', binDir: "/Users/o'neil/.gemini/plugins/zerog/sidecars/hub/app/1.0.0/bin", home: "/Users/o'neil", node: '/Applications/Antigravity.app/Contents/MacOS/Electron', runAsNode: true });
    expect(files.map((f) => [f.path, f.executable])).toEqual([
      ["/Users/o'neil/.zerog/bin/zerog.mjs", false],
      ["/Users/o'neil/.zerog/bin/zerog", true],
      ["/Users/o'neil/.zerog/bin/zerog-mcp.mjs", false],
      ["/Users/o'neil/.zerog/bin/zerog-mcp", true],
    ]);
    expect(files[0]!.content).toContain(`await import("file:///Users/o'neil/.gemini/plugins/zerog/sidecars/hub/app/1.0.0/bin/zerog.mjs");`);
    const sh = files[1]!.content;
    expect(sh.startsWith('#!/bin/sh\n')).toBe(true);
    expect(sh).not.toContain('\r');
    expect(sh).toContain('ELECTRON_RUN_AS_NODE=1\nexport ELECTRON_RUN_AS_NODE\n');
    expect(sh).toContain(`exec '/Applications/Antigravity.app/Contents/MacOS/Electron' '/Users/o'\\''neil/.zerog/bin/zerog.mjs' "$@"`);
    expect(result.mcpConfig).toEqual({ mcpServers: { zerog: { command: "/Users/o'neil/.zerog/bin/zerog-mcp", args: [] } } });
  });

  it('writes the launchers on this computer, rewriting only what changed, and they run', async () => {
    const home = mkdtempSync(join(tmpdir(), 'zerog-home-'));
    const binDir = join(home, 'slot', 'bin');
    expect(await installShims({ binDir, home, node: process.execPath, runAsNode: false })).toBeNull();
    mkdirSync(binDir, { recursive: true });
    writeFileSync(join(binDir, 'zerog.mjs'), "process.stdout.write('cli:' + process.argv.slice(2).join(','));\n");
    writeFileSync(join(binDir, 'zerog-mcp.mjs'), "process.stdout.write('mcp');\n");

    const first = (await installShims({ binDir, home, node: process.execPath, runAsNode: false }))!;
    expect(first.dir).toBe(join(home, '.zerog', 'bin'));
    expect(first.written).toHaveLength(4);
    expect((await installShims({ binDir, home, node: process.execPath, runAsNode: false }))!.written).toEqual([]);

    const viaShim = spawnSync(process.execPath, [first.cliModule, 'quota', '--json'], { encoding: 'utf8' });
    expect(viaShim.stdout).toBe('cli:quota,--json');
    if (process.platform === 'win32') {
      const viaCmd = spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', first.cli, 'status'], { encoding: 'utf8' });
      expect(viaCmd.stdout).toBe('cli:status');
    } else {
      expect(statSync(first.cli).mode & 0o777).toBe(0o755);
      const viaSh = spawnSync(first.mcp, [], { encoding: 'utf8' });
      expect(viaSh.stdout).toBe('mcp');
    }
  });
});
