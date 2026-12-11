import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildAttention } from '../src/core/attention';
import { buildContextReport } from '../src/core/context';
import { analyzeBuckets, planQuota } from '../src/core/quota';
import { aggregateUsage } from '../src/core/usage';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type {
  AccountHealth,
  AccountsResponse,
  AccountSwitchCheck,
  AgentActionsResponse,
  AgentDetail,
  AgentRulesInfo,
  AgentsResponse,
  AgentStatesResponse,
  AgentSummary,
  AiStatusResponse,
  AttentionResponse,
  BuiltinCliTarget,
  CliInfo,
  CliModelsResult,
  ContextReport,
  CustomDictionaryInfo,
  DiagnosticsResponse,
  ExplorerResponse,
  ExplorerSession,
  ExternalSubagentRun,
  FindResponse,
  FontsResponse,
  HostConnection,
  HostSnapshot,
  IndexStatus,
  InstancesResponse,
  Locale,
  MetaResponse,
  NativeAction,
  NativeBrief,
  NativeMissesResponse,
  NativeStatus,
  ProjectDetail,
  ProjectsResponse,
  PromptHistoryResponse,
  PromptsResponse,
  ProxyStatusResponse,
  QuotaGroup,
  QuotaReport,
  QuotaSnapshot,
  SearchResponse,
  SessionsResponse,
  SessionSummary,
  Settings,
  SettingsBackup,
  SshHostsInfo,
  SshLogInfo,
  SshRemoteStatusResponse,
  TurnsResponse,
  UsageReport,
  UsageRequestsResponse,
  UsageShareStatus,
  WorkspaceResponse,
  WslStatusResponse,
} from '../src/shared/api';
import type { UpdateHistoryResponse, UpdateStatus } from '../src/shared/update';
import type { GenerationRecord } from '../src/telemetry/generations';
import { metadata, SESSION_ID } from './helpers';

/*
 * What the sidecar answers, for the panel smoke test (tests/ui-pages.test.ts): every endpoint the
 * panel's pages read, shaped by src/shared/api.ts. Reports the server builds with pure functions
 * (usage, context, quota, attention) come from those same functions, so they carry the keys and
 * parameters the server really sends. No text here is Chinese, so any Chinese text on a page in,
 * say, English is the panel's own (a missing translation, or a hardcoded string).
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const ago = (ms: number) => iso(NOW - ms);
const ahead = (ms: number) => iso(NOW + ms);

/** The version the panel was built as (vite.config.ts `define`): the same, so the panel does not reload itself. */
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { version: string };
export const VERSION = process.env.ZEROG_BUILD_VERSION || pkg.version;

export const SESSION_2 = '22222222-3333-4444-8555-666666666666';
export const WORKSPACE = 'D:/work/app';

// ── Host, sessions ─────────────────────────────────────────────────────

const connected: HostConnection = { connected: true, source: 'sidecar-env', lsVersion: '2.39.0', checkedAt: ago(0) };
const offline: HostConnection = { connected: false, source: 'daemon-file', error: 'unreachable', errorDetail: 'connect ECONNREFUSED 127.0.0.1:53123', checkedAt: ago(0) };

export const meta = (up: boolean): MetaResponse => ({
  name: 'ZeroG-AGY-Toolkit',
  version: VERSION,
  mode: 'sidecar',
  platform: 'win32',
  nodeVersion: 'v24.11.0',
  dataDir: 'C:/Users/dev/.zerog',
  appDataDir: 'C:/Users/dev/AppData/Roaming/Antigravity',
  host: up ? connected : offline,
  startedAt: ago(3 * HOUR),
});

const quotaGroups: QuotaGroup[] = [
  {
    name: 'Gemini Models',
    description: 'Gemini 3 Pro, Gemini 3 Flash',
    buckets: [
      { id: 'g-5h', label: '5h', window: '5h', remainingFraction: 0.62, resetTime: ahead(2 * HOUR) },
      { id: 'g-weekly', label: 'Weekly', window: 'weekly', remainingFraction: 0.35, resetTime: ahead(3 * DAY) },
    ],
  },
  { name: 'Claude Models', description: 'Claude Sonnet 4.5', buckets: [{ id: 'c-5h', label: '5h', window: '5h', remainingFraction: 0.12, resetTime: ahead(HOUR) }] },
];

export const host = (up: boolean): HostSnapshot =>
  up
    ? {
        connection: connected,
        account: { name: 'Dev User', email: 'dev@example.com', planName: 'Google AI Pro', tierName: 'Pro', tierId: 'g1-pro-tier', features: { webSearch: true, browser: true, background: true, mcp: true, autoRunCommands: true } },
        auth: { valid: true, scopes: 5 },
        quota: quotaGroups,
        models: [
          { id: 'gemini-3-pro', label: 'Gemini 3 Pro', provider: 'google', maxContextTokens: 1_048_576, maxOutputTokens: 65_536, supportsThinking: true, supportsImages: true, recommended: true, remainingFraction: 0.62, resetTime: ahead(2 * HOUR) },
          { id: 'gemini-3-flash', label: 'Gemini 3 Flash', provider: 'google', maxContextTokens: 1_048_576, supportsImages: true, remainingFraction: 0.62, resetTime: ahead(2 * HOUR) },
          { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5', provider: 'anthropic', maxContextTokens: 200_000, supportsThinking: true, remainingFraction: 0.12, resetTime: ahead(HOUR) },
        ],
        sidecars: [{ id: 'zerog', name: 'ZeroG', status: 'running', running: true, bundled: false, startedAt: ago(3 * HOUR) }],
        fetchedAt: ago(0),
      }
    : { connection: offline, account: null, auth: null, quota: null, models: [], sidecars: [], fetchedAt: ago(0) };

const sessionList: SessionSummary[] = [
  { id: SESSION_ID, title: 'Refactor auth middleware', status: 'RUNNING', running: true, stepCount: 42, createdAt: ago(2 * DAY), modifiedAt: ago(60_000), lastUserInputAt: ago(10 * 60_000), workspaces: [WORKSPACE] },
  { id: SESSION_2, title: 'Fix flaky upload test', status: 'IDLE', running: false, stepCount: 18, createdAt: ago(5 * DAY), modifiedAt: ago(26 * HOUR), lastUserInputAt: ago(27 * HOUR), workspaces: ['D:/work/api'] },
];
export const sessions: SessionsResponse = { sessions: sessionList, source: 'official', fetchedAt: ago(0) };
const sessionMap = new Map(sessionList.map((s) => [s.id, s]));

// ── Usage (built by the server's own aggregation) ───────────────────────

const PRICING = [{ pattern: 'gemini-3*', inputPerMTok: 2, outputPerMTok: 12, cacheReadPerMTok: 0.2 }];

/** About two calls a day for five weeks, with today busier than usual (a spike finding). */
const records: GenerationRecord[] = (() => {
  const out: GenerationRecord[] = [];
  let ordinal = 0;
  for (let d = 34; d >= 0; d--) {
    const calls = d === 0 ? 14 : 2 + (d % 3);
    for (let c = 0; c < calls; c++) {
      const sessionId = d < 3 ? SESSION_ID : SESSION_2;
      const claude = c % 4 === 3;
      out.push({
        sessionId,
        ordinal: ordinal++,
        stepIndex: 2 * c + 1,
        time: iso(NOW - d * DAY - (c + 1) * 7 * 60_000),
        model: claude ? 'claude-sonnet-4-5' : 'gemini-3-pro',
        modelLabel: claude ? 'Claude Sonnet 4.5' : 'Gemini 3 Pro',
        provider: claude ? 'anthropic' : 'google',
        input: 12_000 + 900 * c,
        cacheRead: 40_000 + 5000 * c,
        output: 1500 + 120 * c,
        thinking: 400,
        ttftMs: 900 + 40 * c,
        streamMs: 6000 + 200 * c,
        contextUsed: 60_000 + 8000 * c,
        contextMax: claude ? 200_000 : 1_048_576,
        checkpointIndex: c > 10 ? 1 : 0,
        retries: c === 2 ? 1 : 0,
        source: 'host',
      });
    }
  }
  return out;
})();

export function usage(days: number): UsageReport {
  const report = aggregateUsage(records, sessionMap, { days, now: new Date(NOW), pricing: PRICING, sessionsScanned: 2, sessionsFailed: 0 });
  const facet = (key: string, label: string) => ({ key, label, calls: 40, tokens: 900_000 });
  return {
    ...report,
    range: days === 30 ? '30d' : days === 90 ? '90d' : days === 365 ? '365d' : '7d',
    filters: {},
    facets: { models: [facet('gemini-3-pro', 'Gemini 3 Pro'), facet('claude-sonnet-4-5', 'Claude Sonnet 4.5')], workspaces: [facet(WORKSPACE, 'app')], accounts: [facet('a1b2c3d4', 'd***@example.com')], devices: [] },
    cycles: [
      { window: '5h', start: ago(3 * HOUR), reset: ahead(2 * HOUR) },
      { window: 'weekly', start: ago(4 * DAY), reset: ahead(3 * DAY) },
    ],
    requestFlags: { retried: 9, cacheDrop: 1, compaction: 3 },
    accountsSince: ago(60 * DAY),
  };
}

export const usageRequests: UsageRequestsResponse = {
  range: '30d',
  from: ago(30 * DAY),
  to: ago(0),
  filters: {},
  counts: { calls: 2, retried: 1, cacheDrop: 1, compaction: 0 },
  total: 2,
  offset: 0,
  limit: 50,
  rows: [
    { sessionId: SESSION_ID, title: 'Refactor auth middleware', workspace: WORKSPACE, ordinal: 7, stepIndex: 13, time: ago(5 * 60_000), timeFromSession: false, model: 'gemini-3-pro', modelLabel: 'Gemini 3 Pro', input: 14_000, cacheRead: 52_000, output: 1800, thinking: 400, cacheHit: 0.79, prevCacheHit: 0.8, ttftMs: 950, streamMs: 6200, outputTps: 290, contextUsed: 92_000, contextMax: 1_048_576, retries: 1, checkpoint: 0, compaction: false, cacheDrop: false, account: 'a1b2c3d4', costUsd: 0.0599 },
    { sessionId: SESSION_2, title: 'Fix flaky upload test', workspace: 'D:/work/api', ordinal: 3, stepIndex: 5, time: ago(26 * HOUR), timeFromSession: true, model: 'claude-sonnet-4-5', modelLabel: 'Claude Sonnet 4.5', input: 30_000, cacheRead: 1000, output: 900, thinking: 0, cacheHit: 0.03, prevCacheHit: 0.85, ttftMs: 1400, contextUsed: 31_000, contextMax: 200_000, retries: 0, checkpoint: 0, compaction: false, cacheDrop: true },
  ],
  accountsSince: ago(60 * DAY),
  generatedAt: ago(0),
};

// ── Context, quota, attention (built by the server's own functions) ─────

const groups = (chat: number, system: number, tools: number) => [
  { name: 'Chat messages', type: 'CHAT_MESSAGES', numTokens: chat, children: [{ name: 'Step 3: read_file', numTokens: Math.round(chat * 0.4) }, { name: 'Step 9: run_command', numTokens: Math.round(chat * 0.2) }] },
  { name: 'System prompt', type: 'SYSTEM_PROMPT', numTokens: system },
  { name: 'Tools', type: 'TOOLS', numTokens: tools },
];

export const context: ContextReport = buildContextReport(
  sessionList[0]!,
  metadata([
    { step: 1, input: 9000, used: 120_000, max: 1_048_576, ttft: 800 },
    { step: 5, input: 4000, cacheRead: 110_000, used: 260_000, max: 1_048_576 },
    { step: 9, input: 3000, cacheRead: 250_000, used: 410_000, max: 1_048_576, checkpoint: 1 },
    { step: 13, input: 2500, cacheRead: 400_000, used: 640_000, max: 1_048_576, checkpoint: 1, groups: groups(560_000, 50_000, 30_000) },
  ]),
  new Map([
    [1, ago(50 * 60_000)],
    [5, ago(30 * 60_000)],
    [9, ago(15 * 60_000)],
    [13, ago(2 * 60_000)],
  ]),
)!;

const quotaSnapshots: QuotaSnapshot[] = [4, 3, 2, 1].map((h) => ({
  at: ago(h * HOUR),
  account: 'a1b2c3d4',
  samples: [
    { key: 'Gemini Models|g-5h', group: 'Gemini Models', label: '5h', window: '5h', remaining: 0.62 + 0.06 * h, resetTime: ahead(2 * HOUR) },
    { key: 'Gemini Models|g-weekly', group: 'Gemini Models', label: 'Weekly', window: 'weekly', remaining: 0.35 + 0.02 * h, resetTime: ahead(3 * DAY) },
    { key: 'Claude Models|c-5h', group: 'Claude Models', label: '5h', window: '5h', remaining: 0.12 + 0.1 * h, resetTime: ahead(HOUR) },
  ],
}));

export const quota: QuotaReport = (() => {
  const buckets = analyzeBuckets({ groups: quotaGroups, snapshots: quotaSnapshots, account: 'a1b2c3d4', records, sessions: sessionMap, now: NOW, lowAt: 0.2 });
  return {
    buckets,
    history: buckets.map((b) => ({ key: b.key, points: [...quotaSnapshots.map((s): [number, number] => [Date.parse(s.at), s.samples.find((x) => x.key === b.key)?.remaining ?? b.remaining]), [NOW, b.remaining] as [number, number]] })),
    recoveries: [{ key: 'Gemini Models|g-5h', group: 'Gemini Models', label: '5h', window: '5h', at: ago(20 * HOUR), from: 0.04, to: 1 }],
    plan: planQuota(buckets, 0.2, NOW),
    snapshots: [...quotaSnapshots].reverse(),
    tracking: { since: quotaSnapshots[0]!.at, count: quotaSnapshots.length, intervalMin: 5 },
    sources: { remaining: 'official', history: 'parsed', forecast: 'estimated' },
    generatedAt: ago(0),
  };
})();

export const workspace: WorkspaceResponse = {
  current: {
    path: WORKSPACE,
    name: 'app',
    sessions: 1,
    running: 1,
    lastActiveAt: ago(60_000),
    exists: true,
    git: { branch: 'feature/auth', detached: false, upstream: 'origin/feature/auth', ahead: 2, behind: 0, staged: 1, unstaged: 3, untracked: 1, conflicts: 1, added: 120, removed: 34, lastCommit: { hash: 'a1b2c3d', subject: 'Split token checks', time: ago(2 * HOUR) } },
  },
  recent: [
    { path: WORKSPACE, name: 'app', sessions: 1, running: 1, lastActiveAt: ago(60_000) },
    { path: 'D:/work/api', name: 'api', sessions: 1, running: 0, lastActiveAt: ago(26 * HOUR) },
  ],
  fetchedAt: ago(0),
};

export const attention = (up: boolean): AttentionResponse => ({
  items: buildAttention({
    connected: up,
    quota: up ? quotaGroups : null,
    quotaLowAt: 0.2,
    quotaForecasts: up ? quota.buckets : undefined,
    agents: up ? [{ session: sessionList[0]!, state: 'waiting' }] : [],
    contexts: up ? [context] : [],
    insights: up ? usage(7).insights : [],
    workspace: up ? workspace.current : undefined,
  }),
  skipped: up ? [] : ['sessions'],
  generatedAt: ago(0),
});

export const projects: ProjectsResponse = { projects: workspace.recent, fetchedAt: ago(0) };

export const projectDetail: ProjectDetail = {
  project: { ...workspace.recent[0]!, exists: true },
  git: workspace.current!.git,
  commitsBy: 'you',
  stats: { days: 30, sessions: 2, calls: 60, input: 900_000, cache: 3_200_000, output: 120_000, cost: 3.42, unpriced: true, activeDays: 12, commits: 9, added: 640, removed: 210 },
  sessions: [
    { id: SESSION_ID, title: 'Refactor auth middleware', running: true, status: 'RUNNING', steps: 42, lastActiveAt: ago(60_000), tokens: 420_000, calls: 30 },
    { id: SESSION_2, title: 'Fix flaky upload test', running: false, status: 'IDLE', steps: 18, lastActiveAt: ago(26 * HOUR), tokens: 180_000, calls: 12 },
  ],
  timeline: [
    { day: ago(0).slice(0, 10), tokens: 300_000, sessions: [{ id: SESSION_ID, title: 'Refactor auth middleware', tokens: 300_000 }], commits: [{ hash: 'a1b2c3d', time: ago(2 * HOUR), subject: 'Split token checks', added: 80, removed: 20, files: 4 }] },
    { day: ago(DAY).slice(0, 10), tokens: 120_000, sessions: [{ id: SESSION_2, title: 'Fix flaky upload test', tokens: 120_000 }], commits: [] },
  ],
  fetchedAt: ago(0),
};

// ── Sessions explorer ───────────────────────────────────────────────────

const index: IndexStatus = { enabled: true, sessions: 2, indexed: 2, stale: 0, building: false, updatedAt: ago(5 * 60_000), bytes: 184_320 };
const explorerSession = (s: SessionSummary, extra: Partial<ExplorerSession> = {}): ExplorerSession => ({
  ...s,
  marks: { starred: false, pinned: false, archived: false, viewedAt: s.modifiedAt, nativeTags: [] },
  tags: [],
  models: ['gemini-3-pro'],
  indexed: true,
  ...extra,
});
export const explorer: ExplorerResponse = {
  sessions: [
    explorerSession(sessionList[0]!, { marks: { starred: true, pinned: true, archived: false, viewedAt: ago(60_000), nativeTags: ['backend'] }, tags: ['auth'], groupId: 'g1', models: ['gemini-3-pro', 'claude-sonnet-4-5'] }),
    explorerSession(sessionList[1]!, { visitedAt: ago(2 * DAY) }),
  ],
  groups: [{ id: 'g1', name: 'Sprint 12', color: 2 }],
  tags: ['auth'],
  index,
  capabilities: { nativeMarks: true, fork: true, markdown: true },
  fetchedAt: ago(0),
};
export const turns: TurnsResponse = {
  sessionId: SESSION_ID,
  turns: [
    { index: 0, step: 0, endStep: 12, at: ago(50 * 60_000), prompt: 'Split the auth middleware into token and session checks', reply: 'Done: two middlewares, tests updated.', steps: 12, tools: { read: 4, edit: 3, command: 2 }, durationMs: 95_000 },
    { index: 1, step: 13, endStep: 41, at: ago(10 * 60_000), prompt: 'Now run the whole suite', steps: 28, tools: { command: 5, read: 2 }, durationMs: 240_000 },
  ],
  source: 'parsed',
};
export const find: FindResponse = { query: 'auth', hits: [{ sessionId: SESSION_ID, title: 'Refactor auth middleware', kind: 'message', step: 0, at: ago(50 * 60_000), text: 'Split the auth middleware', ranges: [[10, 14]] }], total: 1, truncated: false, index };
export const search: SearchResponse = { query: 'auth', hits: [{ id: SESSION_ID, title: 'Refactor auth middleware', workspace: WORKSPACE, snippet: 'Split the auth middleware', matchSource: 'user', modifiedAt: ago(60_000) }], source: 'official' };

// ── Agents ──────────────────────────────────────────────────────────────

const agent: AgentSummary = {
  id: SESSION_ID,
  title: 'Refactor auth middleware',
  workspace: WORKSPACE,
  status: 'RUNNING',
  state: 'waiting',
  startedAt: ago(50 * 60_000),
  lastActivityAt: ago(30_000),
  activeMs: 31 * 60_000,
  steps: 42,
  toolCalls: 19,
  modelCalls: 14,
  errors: 1,
  cancelled: 0,
  current: { tool: 'run_command', kind: 'command', target: 'pnpm test', since: ago(30_000), state: 'waiting' },
  plan: { items: [{ title: 'Split middleware', status: 'done' }, { title: 'Update tests', status: 'active' }, { title: 'Write notes', status: 'pending' }], done: 1, total: 3 },
  tokens: { input: 160_000, output: 22_000, cacheRead: 900_000, calls: 14 },
  spans: [[ago(50 * 60_000), ago(30 * 60_000)], [ago(12 * 60_000), ago(0)]],
  backgroundTasks: 1,
};
const idleAgent: AgentSummary = { ...agent, id: SESSION_2, title: 'Fix flaky upload test', workspace: 'D:/work/api', status: 'IDLE', state: 'idle', current: { tool: 'edit_file', kind: 'edit', target: 'src/upload.test.ts', state: 'done' }, plan: undefined, errors: 0, backgroundTasks: 0, spans: [[ago(23 * HOUR), ago(22 * HOUR)]] };
export const agents: AgentsResponse = {
  agents: [agent, idleAgent],
  window: { from: ago(24 * HOUR), to: ago(0), hours: 24 },
  totals: { running: 1, active: 2, toolCalls: 38, errors: 1, activeMs: 62 * 60_000 },
  mcp: { servers: [{ name: 'github', status: 'ready', tools: 26, toolErrors: 0, version: '1.4.0' }, { name: 'figma', status: 'error', tools: 0, toolErrors: 1, error: 'spawn ENOENT' }], loading: false },
  background: [{ id: `${SESSION_ID}/1`, sessionId: SESSION_ID, title: 'dev server', command: 'pnpm dev', startedAt: ago(40 * 60_000), state: 'running' }],
  failed: 0,
  source: 'official',
  fetchedAt: ago(0),
};
/** /api/agents/states: what the task notices read of the same conversations. */
export const agentStates: AgentStatesResponse = {
  agents: agents.agents.map((a) => ({ id: a.id, title: a.title, state: a.state, ...(a.current ? { current: { state: a.current.state } } : {}) })),
  background: agents.background,
  fetchedAt: agents.fetchedAt,
};
export const agentDetail: AgentDetail = {
  summary: agent,
  tools: [
    { index: 3, tool: 'read_file', kind: 'read', target: 'src/auth/middleware.ts', state: 'done', startedAt: ago(48 * 60_000), endedAt: ago(48 * 60_000 - 800), durationMs: 800, executionId: 'e1' },
    { index: 9, tool: 'run_command', kind: 'command', target: 'pnpm test auth', state: 'error', startedAt: ago(40 * 60_000), endedAt: ago(39 * 60_000), durationMs: 60_000, exitCode: 1, executionId: 'e1' },
    { index: 41, tool: 'run_command', kind: 'command', target: 'pnpm test', state: 'waiting', startedAt: ago(30_000), executionId: 'e2' },
  ],
  errors: [{ index: 9, at: ago(39 * 60_000), tool: 'run_command', kind: 'exit', exitCode: 1, message: '2 tests failed' }],
  runs: [
    { executionId: 'e1', prompt: 'Split the auth middleware', startedAt: ago(50 * 60_000), endedAt: ago(30 * 60_000), durationMs: 20 * 60_000, steps: 12, toolCalls: 9, modelCalls: 8, errors: 1, state: 'done' },
    { executionId: 'e2', prompt: 'Now run the whole suite', startedAt: ago(12 * 60_000), durationMs: 12 * 60_000, steps: 28, toolCalls: 10, modelCalls: 6, errors: 0, state: 'running' },
  ],
  background: agents.background,
  children: [{ id: '33333333-4444-4555-8666-777777777777', title: 'Explore test helpers', state: 'idle' }],
  source: 'official',
};
export const agentActions: AgentActionsResponse = { actions: [{ id: 'act1', at: ago(2 * HOUR), action: 'star', sessionId: SESSION_ID, title: 'Refactor auth middleware', ok: true }] };

// ── Accounts, instances ─────────────────────────────────────────────────

export const accounts = (up: boolean): AccountsResponse => ({
  hostConnected: up,
  current: up ? { id: 'a1b2c3d4', name: 'Dev User', features: { webSearch: true, mcp: true }, auth: { valid: true, scopes: 5 } } : null,
  accounts: [
    {
      id: 'a1b2c3d4',
      masked: 'd***@example.com',
      note: 'Work',
      group: 'Team',
      firstSeen: ago(60 * DAY),
      lastSeen: ago(0),
      plan: { name: 'Google AI Pro', tier: 'Pro' },
      quota: { at: ago(5 * 60_000), groups: [{ name: 'Gemini Models', remaining: 0.35, resetAt: ahead(3 * DAY), windows: [{ window: '5h', remaining: 0.62, resetAt: ahead(2 * HOUR) }, { window: 'weekly', remaining: 0.35, resetAt: ahead(3 * DAY) }] }], source: 'host' },
      days: [ago(DAY).slice(0, 10), ago(0).slice(0, 10)],
    },
    {
      id: 'e5f6a7b8',
      masked: 's***@example.org',
      firstSeen: ago(30 * DAY),
      lastSeen: ago(3 * DAY),
      plan: { name: 'Free' },
      quota: { at: ago(2 * HOUR), groups: [{ name: 'Gemini Models', remaining: 0.9, resetAt: ahead(4 * HOUR) }], source: 'agy' },
      refreshError: { at: ago(HOUR), code: 'agy_timeout' },
      days: [ago(3 * DAY).slice(0, 10)],
    },
  ],
  events: [
    { at: ago(3 * DAY), kind: 'switched', account: 'a1b2c3d4', detail: 'e5f6a7b8' },
    { at: ago(30 * DAY), kind: 'first-seen', account: 'e5f6a7b8' },
  ],
  groups: ['Team'],
  vault: { supported: true, kind: 'credential-manager', saved: ['a1b2c3d4', 'e5f6a7b8'], backup: true },
  switchJob: null,
  suggestion: up ? { from: 'a1b2c3d4', to: 'e5f6a7b8', toLabel: 's***@example.org', groups: ['Claude Models'], remaining: 0.12, candidateRemaining: 0.9, at: ago(5 * 60_000) } : null,
  agy: { found: true, version: '1.6.0', supported: true, running: null, lastRunAt: ago(HOUR) },
});
export const accountHealth: AccountHealth = {
  at: ago(0),
  checks: [
    { id: 'host', status: 'ok' },
    { id: 'auth', status: 'ok' },
    { id: 'scopes', status: 'ok', params: { n: 5 } },
    { id: 'plan', status: 'ok', params: { plan: 'Google AI Pro' } },
    { id: 'quota', status: 'ok' },
    { id: 'quotaLevel', status: 'warn', params: { group: 'Claude Models', pct: 12 } },
    { id: 'models', status: 'ok', params: { n: 3 } },
  ],
};
export const switchCheck: AccountSwitchCheck = { running: 1, hostConnected: true, tasks: [{ id: SESSION_ID, title: 'Refactor auth middleware' }], host: { version: '2.39.0', allowed: true, reason: 'verified', problems: [] } };
export const sshHosts: SshHostsInfo = { ssh: true, hosts: [{ alias: 'dev-box', hostName: '10.0.0.5', user: 'dev', port: 22 }] };
export const sshLog: SshLogInfo = { entries: [{ at: ago(2 * DAY), op: 'sync', host: 'dev-box', account: 'a1b2c3d4', ok: true, files: 3, server: 'running' }] };

export const instances: InstancesResponse = {
  supported: true,
  antigravityFound: true,
  processes: 'ok',
  root: 'C:/Users/dev/.zerog/instances',
  max: 8,
  allowedArgs: ['--disable-gpu', '--lang=…', '--extensions-dir=…', '--proxy-server=…'],
  instances: [
    { id: '0a1b2c3d', name: 'Client work', dataDir: 'C:/Users/dev/.zerog/instances/0a1b2c3d', ownData: true, args: ['--disable-gpu'], workspace: 'D:/work/client', env: { HTTPS_PROXY: 'http://127.0.0.1:7890' }, createdAt: ago(10 * DAY), lastLaunchedAt: ago(HOUR), running: true, pids: [4242] },
    // Saved by an earlier version with an argument no longer taken.
    { id: '4e5f6a7b', name: 'Sandbox', dataDir: 'D:/profiles/sandbox', ownData: false, args: [], refusedArgs: ['--no-sandbox'], env: {}, createdAt: ago(3 * DAY), running: false, pids: [] },
  ],
};

// ── Prompts ─────────────────────────────────────────────────────────────

export const prompts: PromptsResponse = {
  templates: [
    { id: 'builtin-review', title: 'Review this change', body: 'Review the changes in {{project}} on {{branch}} for bugs and missing tests.', scene: 'review', builtin: true, favorite: true, uses: 12, lastUsedAt: ago(DAY), variables: ['project', 'branch'] },
    { id: 'u1', title: 'Explain a module', body: 'Explain how {{module}} works, with a short diagram.', scene: 'docs', project: WORKSPACE, builtin: false, favorite: false, uses: 2, updatedAt: ago(5 * DAY), variables: ['module'] },
  ],
  projects: [{ path: WORKSPACE, name: 'app' }],
  context: { project: 'app', projectPath: WORKSPACE, branch: 'feature/auth' },
};
export const promptHistory: PromptHistoryResponse = {
  items: [
    { text: 'Now run the whole suite', sessionId: SESSION_ID, title: 'Refactor auth middleware', at: ago(10 * 60_000), count: 3 },
    { text: 'Why does the upload test time out?', sessionId: SESSION_2, title: 'Fix flaky upload test', at: ago(27 * HOUR), count: 1 },
  ],
  total: 2,
  indexOff: false,
  indexed: 2,
  sessions: 2,
};

// ── Settings and everything on the settings page ────────────────────────

export function settings(language: Locale): Settings {
  return {
    ...DEFAULT_SETTINGS,
    language,
    languageFollowsSystem: false,
    // Numbers land at once instead of easing in over half a second.
    motion: 'off',
    sshUsageHosts: ['dev-box'],
    shareDir: 'D:/Sync',
    ai: {
      ...DEFAULT_SETTINGS.ai,
      defaultProviderId: 'p1',
      providers: [{ id: 'p1', name: 'OpenRouter', protocol: 'openai', baseUrl: 'https://openrouter.ai/api/v1', apiKey: '', model: 'gpt-4o-mini', enabled: true }],
      customClis: [{ id: 'c1', name: 'Aider', command: 'aider', args: ['--yes'], enabled: true }],
    },
  };
}

const cliModels = (target: BuiltinCliTarget, available: boolean): CliModelsResult => ({
  target,
  available,
  ...(available ? { defaultModel: `${target}-default`, models: [{ id: `${target}-default`, label: `${target} default`, isDefault: true, source: 'config' as const }, { id: `${target}-fast`, label: `${target} fast`, source: 'builtin' as const }], source: 'config' as const } : { models: [], source: 'none' as const }),
  fetchedAt: ago(0),
});
export const cliModelsAll: Record<BuiltinCliTarget, CliModelsResult> = { codex: cliModels('codex', true), claude: cliModels('claude', true), gemini: cliModels('gemini', false), agy: cliModels('agy', true) };

const runs: ExternalSubagentRun[] = [
  { id: 'r1', target: 'claude', model: 'claude-default', prompt: 'Summarise the failing tests', cwd: WORKSPACE, source: 'ui', status: 'done', startedAt: ago(HOUR), finishedAt: ago(HOUR - 40_000), exitCode: 0, usage: { input: 1200, output: 300 }, output: 'Two tests fail because the fixture clock is not frozen.' },
  { id: 'r2', target: 'provider', providerId: 'p1', providerName: 'OpenRouter', model: 'gpt-4o-mini', prompt: 'Draft release notes', source: 'mcp', depth: 1, status: 'error', startedAt: ago(2 * HOUR), finishedAt: ago(2 * HOUR - 5000), output: '', error: 'HTTP 401' },
];
export const aiStatus: AiStatusResponse = {
  defaultProviderId: 'p1',
  translateThinking: false,
  translateTitles: false,
  tabComplete: false,
  promptEnhance: false,
  allowMcpDelegation: true,
  allowExternalToAgy: false,
  providers: [{ id: 'p1', name: 'OpenRouter', protocol: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'gpt-4o-mini', enabled: true, hasKey: true, maskedKey: 'sk-...9f2c' }],
  customClis: [{ id: 'c1', name: 'Aider', command: 'aider', args: ['--yes'], enabled: true, available: false }],
  clis: { codex: { available: true, path: 'C:/tools/codex.exe' }, claude: { available: true, path: 'C:/tools/claude.exe' }, gemini: { available: false }, agy: { available: true, path: 'C:/tools/agy.exe' } },
  allClis: { codex: { available: true, path: 'C:/tools/codex.exe' }, claude: { available: true, path: 'C:/tools/claude.exe' }, gemini: { available: false }, agy: { available: true, path: 'C:/tools/agy.exe' } },
  recentRuns: runs,
  delegationMcpConfig: { mcpServers: { 'zerog-delegation': { command: 'node', args: ['C:/Users/dev/.zerog/mcp.mjs', '--delegation'] } } },
};
export const subagents = { runs };

const nativeWindow = { path: '/c/…', attachedAt: ago(HOUR), stats: { version: VERSION, lang: 'en', active: true, applied: 1200, restored: 3, batches: 80, busyMs: 120, maxBatchMs: 9, errors: 0, tripped: null, startedAt: NOW - HOUR, misses: 4 }, enhance: { version: VERSION, active: true, renders: 400, busyMs: 300, maxMs: 12, errors: 0, tripped: null, startedAt: NOW - HOUR, feedAt: ago(5000), mounted: ['input', 'footer'], anchors: ['input-box', 'footer'], nodes: 140, fx: { frames: 900, ms: 450 } }, error: null };
export const native = (language: Locale): NativeStatus => ({
  safeMode: false,
  platform: 'win32',
  translate: { enabled: true, language, available: true, builtIn: language !== 'en', custom: 2, collecting: true },
  enhance: { enabled: true, hostKeys: ['ctrl+l', 'ctrl+shift+p'] },
  active: true,
  endpoint: { state: 'ok', port: 9333, browser: 'Chrome/142.0' },
  windows: [nativeWindow],
  lastError: null,
  checkedAt: ago(0),
  launch: {
    supported: true,
    exe: 'C:/Users/dev/AppData/Local/Programs/Antigravity/Antigravity.exe',
    shortcuts: [{ path: 'C:/Users/dev/Desktop/Antigravity.lnk', kind: 'desktop', enhanced: true, managed: true }],
    shortcutsError: null,
    lastRelaunch: { at: ago(2 * HOUR), line: 'Antigravity.exe --remote-debugging-port=9333' },
    manualCommand: '"Antigravity.exe" --remote-debugging-port=9333',
  },
});
/** /api/native/brief: the same status without the launch scan. */
export const nativeBrief = (language: Locale): NativeBrief => {
  const { launch, ...rest } = native(language);
  return { ...rest, launch: { supported: launch.supported, exe: launch.exe } };
};
export const nativeActions: { actions: NativeAction[] } = { actions: [{ id: 'n1', at: ago(2 * HOUR), action: 'relaunch', ok: true }] };
export const dictionary = (language: Locale): CustomDictionaryInfo => ({ path: 'C:/Users/dev/.zerog/dictionary.json', exists: true, loadedAt: ago(HOUR), revision: 3, languages: [{ lang: language, entries: 2, blank: 1 }], error: null, issues: [{ code: 'empty_key', lang: language }], skipped: 1 });
export const misses = (language: Locale): NativeMissesResponse => ({ collecting: true, language, misses: ['Open Agent Manager', 'Review changes'] });
export const fonts: FontsResponse = {
  fonts: [
    { family: 'Segoe UI Variable Text', mono: false, cjk: false, weights: [300, 400, 600, 700], variable: [300, 700], italic: false },
    { family: 'Cascadia Code', mono: true, cjk: false, weights: [400, 700], italic: true },
  ],
  files: 2,
  skipped: 0,
  ms: 40,
  platform: 'win32',
  scannedAt: ago(0),
};
export const agentRules: AgentRulesInfo = {
  supported: true,
  dir: 'C:/Users/dev/.gemini/antigravity/plugins/zerog/rules',
  hostChecked: true,
  rules: [
    { id: 'progressUpdates', file: 'zerog-progress.md', enabled: true, written: true, conflict: false, edited: false, bytes: 420, loaded: true, trigger: 'always_on', tokens: 105, text: 'Give a short progress update after each step.' },
    { id: 'efficientIO', file: 'zerog-efficient-io.md', enabled: false, written: false, conflict: false, edited: false, loaded: null, tokens: 90, text: 'Batch independent searches and reads.' },
  ],
};
export const cli: CliInfo = { installed: true, dir: 'C:/Users/dev/.zerog/bin', cli: 'C:/Users/dev/.zerog/bin/zerog.cmd', mcp: 'C:/Users/dev/.zerog/bin/zerog-mcp.cmd', mcpConfig: '{"mcpServers":{"zerog":{"command":"zerog-mcp"}}}' };
export const proxy: ProxyStatusResponse = {
  enabled: true,
  url: 'http://user:•••@127.0.0.1:7890',
  hasAuth: true,
  forceHttp1: false,
  relay: { running: true, url: 'http://127.0.0.1:47123', port: 47123 },
  effectiveProxyUrl: 'http://127.0.0.1:47123',
  launchArgs: ['--proxy-server=http://127.0.0.1:47123'],
  detected: [{ url: 'http://127.0.0.1:7890', protocol: 'http', port: 7890, source: 'port', label: 'Clash' }],
};
export const share: UsageShareStatus = {
  enabled: true,
  dir: 'D:/Sync',
  folder: 'ZeroG-usage',
  deviceId: 'dev1',
  deviceName: 'desk',
  hostName: 'DESK-01',
  shareTitles: false,
  lastWrite: { at: ago(10 * 60_000), records: 160, bytes: 52_000 },
  devices: [
    { id: 'dev1', name: 'desk', platform: 'win32', local: true, generatedAt: ago(10 * 60_000), records: 160, sessions: 2 },
    { id: 'dev2', name: 'laptop', platform: 'darwin', local: false, generatedAt: ago(3 * DAY), records: 40, sessions: 1 },
    { id: 'dev3', name: 'old-box', platform: 'linux', local: false, records: 0, sessions: 0, problem: 'version' },
  ],
};
export const sshRemote: SshRemoteStatusResponse = { ssh: true, configuredHosts: ['dev-box'], hosts: [{ host: 'dev-box', configured: true, os: 'linux', source: 'rpc', fetchedAt: ago(HOUR), sessions: 2, records: 5 }] };
export const wsl: WslStatusResponse = { mode: 'windows-host', supported: true, distros: [{ name: 'Ubuntu-24.04', state: 'Running', version: 2, default: true }] };
export const backups: { backups: SettingsBackup[] } = { backups: [{ id: 'b1', at: ago(3 * DAY), reason: 'import' }] };

export const diagnostics: DiagnosticsResponse = {
  checks: [
    { id: 'Sessions', ok: true, ms: 40, count: 2 },
    { id: 'Models', ok: true, ms: 25, count: 3 },
    { id: 'Quota', ok: false, ms: 3000, detail: 'timed out' },
  ],
  logs: [
    { time: ago(60_000), level: 'info', scope: 'server', message: 'listening on 127.0.0.1:47000' },
    { time: ago(30_000), level: 'warn', scope: 'git', message: 'timeout: git status' },
  ],
  generatedAt: ago(0),
  compat: {
    host: { version: '2.39.0', verified: '2.39.0', previous: '2.38.1', since: ago(2 * DAY), window: true },
    anchors: [
      { id: 'input-box', features: ['inputBar'], state: 'ok', seenIn: '2.39.0', seenAt: ago(HOUR) },
      { id: 'footer', features: ['footer'], state: 'missing', seenIn: '2.38.1', seenAt: ago(3 * DAY) },
    ],
    rpc: [{ method: 'GetCascadeTrajectory', calls: 120, fails: 1, lastCode: 'timeout', lastError: 'timed out', lastAt: ago(60_000), lastOkAt: ago(30_000), changed: false }],
    check: { version: '2.39.0', at: ago(2 * DAY), ok: true, items: [{ id: 'GetUserStatus', kind: 'rpc', state: 'ok' }, { id: 'brain', kind: 'file', state: 'ok' }, { id: 'credential', kind: 'credential', state: 'skipped' }] },
    switching: { version: '2.39.0', allowed: true, reason: 'checked', problems: [] },
    enums: [{ kind: 'StepType', values: ['CORTEX_STEP_TYPE_BROWSER_SUBAGENT'] }],
  },
  perf: {
    server: { uptimeSec: 3 * 3600, cpuPct: 0.4, cpuPctAvg: 0.6, cpuMs: 64_000, rssMb: 92, heapMb: 41, samples: [1, 2, 3].map((i) => ({ at: ago(i * 60_000), cpuPct: 0.5, rssMb: 90 + i, heapMb: 40 })), sampleEverySec: 60 },
    windows: [{ path: '/c/…', renders: 400, avgMs: 0.7, maxMs: 12, nodes: 140, errors: 0, tripped: null, uptimeSec: 3600, fxFrames: 900, fxAvgMs: 0.5 }],
  },
};

// ── Updates ─────────────────────────────────────────────────────────────

export const update: UpdateStatus = {
  current: VERSION,
  repo: 'swttttt/ZeroG-AGY-Toolkit',
  canApply: true,
  channel: 'stable',
  phase: 'available',
  lastCheckAt: ago(30 * 60_000),
  lastCheckError: null,
  nextCheckAt: ahead(30 * 60_000),
  available: {
    version: '9.9.9',
    tag: 'v9.9.9',
    name: 'ZeroG-AGY-Toolkit 9.9.9',
    notes: '## Added\n- A faster usage page\n- [Docs](https://example.com) for the workbench\n\nImportance: normal',
    publishedAt: ago(DAY),
    url: 'https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/tag/v9.9.9',
    channel: 'stable',
    importance: 'important',
    size: 4_200_000,
    asset: 'zerog-9.9.9-win32-x64.zip',
    checksum: true,
    signed: true,
    installable: true,
  },
  progress: null,
  steps: [],
  ready: null,
  restartTo: null,
  error: null,
  snoozed: null,
  skipped: [],
  notice: null,
  signing: true,
  platform: { os: 'windows', platform: 'win32', arch: 'x64', osRelease: '10.0.26200', node: 'v24.11.0', label: 'Windows 11 · x64', support: 'verified' },
  rollbackTo: '0.6.4',
};
export const updateHistory: UpdateHistoryResponse = {
  entries: [
    { id: 'u1', at: ago(10 * DAY), from: '0.6.3', to: '0.6.4', channel: 'stable', source: 'github', result: 'success', checksum: 'ok', signature: 'ok', bytes: 4_100_000, rolledBack: false, finishedAt: ago(10 * DAY - 60_000) },
    { id: 'u2', at: ago(20 * DAY), from: '0.6.2', to: '0.6.3', channel: 'stable', source: 'github', result: 'rolled-back', checksum: 'ok', signature: 'ok', error: 'validation', rolledBack: true },
  ],
};
