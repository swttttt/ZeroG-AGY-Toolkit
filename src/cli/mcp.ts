// `zerog-mcp`: ZeroG's data for coding agents, as an MCP server over stdio
// (JSON-RPC 2.0, one message per line). No dependencies.
//
// Read-only on purpose: an agent working inside Antigravity must not be able to
// close its own window, so switching accounts stays with the user (`zerog switch`).
// Standard output carries protocol messages only.
//
// Built to sidecars/hub/app/<version>/bin/zerog-mcp.mjs; ~/.zerog/bin/zerog-mcp(.cmd)
// starts it (src/server/cli-shims.ts).
import { createInterface } from 'node:readline';
import {
  CLI_VERSION,
  ClientError,
  clean,
  fmtRelative,
  fmtTokens,
  fmtUsd,
  getAccounts,
  getQuota,
  getStatus,
  getTasks,
  getUsage,
  isUsageRange,
  USAGE_RANGES,
  ZeroGClient,
  type AccountsView,
  type ClientOptions,
  type QuotaView,
  type StatusView,
  type TasksView,
  type UsageView,
} from './client.js';

declare const __ZEROG_CLI_ENTRY__: string;

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;
export const LATEST_PROTOCOL = PROTOCOL_VERSIONS[0];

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

class RpcFailure extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

interface ToolResult {
  text: string;
  data: object;
}

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; additionalProperties: false };
  run: (client: ZeroGClient, args: Record<string, unknown>, now: Date) => Promise<ToolResult>;
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const NO_INPUT = { type: 'object' as const, properties: {}, additionalProperties: false as const };

// ── Text summaries (the JSON goes into structuredContent) ───────────────────

function statusText(s: StatusView): string {
  const host = s.connected ? `Antigravity connected${s.antigravity ? ` (language server ${s.antigravity})` : ''}` : `Antigravity not connected (${clean(s.problem ?? 'unknown')})`;
  const account = s.account ? `signed in as ${clean(s.account.masked)}${s.account.plan ? `, plan ${clean(s.account.plan)}` : ''}${s.account.signInValid === false ? ' (sign-in no longer valid)' : ''}` : 'nobody signed in';
  return `ZeroG ${s.version} (${s.mode}). ${host}; ${account}.`;
}

function quotaText(q: QuotaView, now: Date): string {
  if (!q.windows.length) return 'Antigravity reported no quota.';
  const lines = q.windows.map((w) => {
    const reset = w.resetsAt ? `, resets ${w.resetsAt} (${fmtRelative(w.resetsAt, now)})` : '';
    const out = w.runsOutAt ? `; at the current pace it runs out about ${w.runsOutAt} (${fmtRelative(w.runsOutAt, now)}, estimate)` : '';
    return `- ${clean(w.group)} ${clean(w.window || w.label)}: ${w.remainingPct}% left${reset}${out}`;
  });
  return `${q.account ? `Quota of ${clean(q.account)}` : 'Quota'}:\n${lines.join('\n')}`;
}

function accountsText(a: AccountsView, now: Date): string {
  if (!a.accounts.length) return 'ZeroG has not seen any account yet.';
  const lines = a.accounts.map((acc) => {
    const parts = [`${clean(acc.masked)} (id ${acc.id})`];
    if (acc.current) parts.push('signed in now');
    if (acc.plan) parts.push(`plan ${clean(acc.plan)}`);
    if (acc.quota) parts.push(`last quota ${acc.quota.groups.map((g) => `${clean(g.name)} ${g.remainingPct}%`).join(', ')} (${fmtRelative(acc.quota.at, now)})`);
    if (acc.savedSignIn !== null) parts.push(acc.savedSignIn ? 'sign-in saved' : 'no saved sign-in');
    return `- ${parts.join('; ')}`;
  });
  const note = a.switchSupported ? 'Switching is done by the user (ZeroG panel or `zerog switch`).' : 'One-click switching is not available on this system.';
  return `${lines.join('\n')}\n${note}`;
}

function usageText(u: UsageView): string {
  const t = u.tokens;
  const head = `Usage ${u.range} (${u.from} to ${u.to}): ${u.calls} calls, ${fmtTokens(t.total)} tokens (input ${fmtTokens(t.input)} + output ${fmtTokens(t.output)}, of it thinking ${fmtTokens(t.thinking)}), plus ${fmtTokens(t.cacheRead)} read again from the prompt cache`;
  const cache = u.cacheHitRate !== undefined ? `, cache hits ${Math.round(u.cacheHitRate * 100)}%` : '';
  const cost = u.estimatedCostUsd !== undefined ? `, estimated cost ${fmtUsd(u.estimatedCostUsd)}${u.unpricedModels.length ? ` (${u.unpricedModels.length} model(s) without a price)` : ''}` : '';
  const models = u.models.slice(0, 8).map((m) => `- ${clean(m.label || m.model)}: ${m.calls} calls, ${fmtTokens(m.tokens)} tokens${m.costUsd !== undefined ? `, ${fmtUsd(m.costUsd)}` : ''}`);
  return `${head}${cache}${cost}.${models.length ? `\n${models.join('\n')}` : ''}`;
}

function tasksText(tv: TasksView, now: Date): string {
  const unread = tv.unreadable ? ` ${tv.unreadable} conversation(s) could not be read.` : '';
  if (!tv.tasks.length) return `No agent is running.${unread}`;
  const lines = tv.tasks.map((t) => {
    const doing = [t.current?.tool, t.current?.target].filter(Boolean).map((s) => clean(String(s)).slice(0, 120)).join(' ');
    const state = t.state === 'waiting' ? 'waiting for approval' : 'running';
    const parts = [`${clean(t.title)} (${t.id}): ${state}`];
    if (doing) parts.push(doing);
    if (t.plan) parts.push(`plan ${t.plan.done}/${t.plan.total}`);
    if (t.startedAt) parts.push(`started ${fmtRelative(t.startedAt, now)}`);
    return `- ${parts.join('; ')}`;
  });
  return `${tv.running} running, ${tv.waiting} waiting for approval:\n${lines.join('\n')}${unread ? `\n${unread.trim()}` : ''}`;
}

export const TOOLS: readonly Tool[] = [
  {
    name: 'zerog_status',
    title: 'ZeroG status',
    description: "ZeroG's version, whether it is connected to Antigravity, and the signed-in Google account (masked address) with its plan.",
    inputSchema: NO_INPUT,
    run: async (c) => {
      const s = await getStatus(c);
      return { text: statusText(s), data: s };
    },
  },
  {
    name: 'zerog_quota',
    title: 'Antigravity quota',
    description: "Antigravity's model quota for the signed-in account: the share left in every quota group and window (e.g. 5-hour, weekly), when each resets, and ZeroG's estimate of when it runs out at the current pace.",
    inputSchema: NO_INPUT,
    run: async (c, _args, now) => {
      const q = await getQuota(c);
      return { text: quotaText(q, now), data: q };
    },
  },
  {
    name: 'zerog_accounts',
    title: 'Known accounts',
    description: 'Google accounts ZeroG has seen signed in to Antigravity (masked addresses): plan, last known quota, whether a sign-in is saved for switching, and which one is signed in now. Read-only.',
    inputSchema: NO_INPUT,
    run: async (c, _args, now) => {
      const a = await getAccounts(c);
      return { text: accountsText(a, now), data: a };
    },
  },
  {
    name: 'zerog_usage',
    title: 'Token usage',
    description: 'Model calls and tokens Antigravity recorded on this computer in a time range, with the estimated cost and a per-model breakdown.',
    inputSchema: {
      type: 'object',
      properties: { range: { type: 'string', enum: [...USAGE_RANGES], default: 'today', description: 'today, the last 7 days (7d) or the last 30 days (30d)' } },
      additionalProperties: false,
    },
    run: async (c, args) => {
      const range = args.range ?? 'today';
      if (!isUsageRange(range)) throw new ClientError('api', `range must be one of ${USAGE_RANGES.join(', ')}`);
      const u = await getUsage(c, range);
      return { text: usageText(u), data: u };
    },
  },
  {
    name: 'zerog_tasks',
    title: 'Running agents',
    description: "Antigravity conversations whose agent is running now or waiting for the user's approval, with what each is doing.",
    inputSchema: NO_INPUT,
    run: async (c, _args, now) => {
      const t = await getTasks(c);
      return { text: tasksText(t, now), data: t };
    },
  },
];

export interface ServeOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
  now?: () => Date;
  client?: Omit<ClientOptions, 'env' | 'home'>;
}

const isId = (v: unknown): v is string | number => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));

/** Answers MCP requests read from `input` (one JSON message per line) on `output`, until `input` ends. */
export function serve(input: NodeJS.ReadableStream, output: NodeJS.WritableStream, opts: ServeOptions = {}): Promise<void> {
  const client = new ZeroGClient({ ...opts.client, env: opts.env ?? process.env, ...(opts.home ? { home: opts.home } : {}) });
  const now = opts.now ?? (() => new Date());
  const send = (msg: Reply | Reply[]) => void output.write(`${JSON.stringify(msg)}\n`);

  async function call(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'initialize': {
        const asked = params.protocolVersion;
        const protocolVersion = (PROTOCOL_VERSIONS as readonly unknown[]).includes(asked) ? (asked as string) : LATEST_PROTOCOL;
        return {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'zerog', title: 'ZeroG-AGY-Toolkit', version: CLI_VERSION },
          instructions: 'Read-only view of ZeroG-AGY-Toolkit running in Google Antigravity: quota, accounts, token usage and running agents. ZeroG must be running (open Antigravity).',
        };
      }
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: TOOLS.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema, annotations: { title, ...READ_ONLY } })) };
      case 'tools/call': {
        const name = params.name;
        const tool = TOOLS.find((t) => t.name === name);
        if (!tool) throw new RpcFailure(INVALID_PARAMS, `Unknown tool: ${typeof name === 'string' ? name.slice(0, 100) : String(name)}`);
        const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments) ? (params.arguments as Record<string, unknown>) : {};
        try {
          const { text, data } = await tool.run(client, args, now());
          return { content: [{ type: 'text', text }], structuredContent: data };
        } catch (error) {
          // Tool failures are results the model can read, not protocol errors.
          const message = error instanceof ClientError ? error.message : `ZeroG could not answer: ${(error as Error).message}`;
          return { content: [{ type: 'text', text: message }], isError: true };
        }
      }
      default:
        throw new RpcFailure(METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 100)}`);
    }
  }

  /** One message; a reply for requests, nothing for notifications and responses. */
  async function handle(msg: unknown): Promise<Reply | null> {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return { jsonrpc: '2.0', id: null, error: { code: INVALID_REQUEST, message: 'Invalid Request' } };
    const m = msg as RpcMessage;
    const hasId = 'id' in m && m.id !== undefined;
    if (typeof m.method !== 'string') {
      // A response to something we never ask: nothing to do.
      if (hasId && ('result' in m || 'error' in m)) return null;
      return { jsonrpc: '2.0', id: isId(m.id) ? m.id : null, error: { code: INVALID_REQUEST, message: 'Invalid Request' } };
    }
    if (!hasId) return null; // notifications/initialized, notifications/cancelled, …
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

  return new Promise<void>((resolve) => {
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
          // A batch (protocol 2025-03-26).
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
      void Promise.allSettled([...pending]).then(() => resolve());
    });
  });
}

/** The program: MCP on standard input and output. */
export async function main(): Promise<void> {
  // Anything else written to stdout would corrupt the protocol: route stray logging to stderr.
  console.log = console.info = console.debug = (...args: unknown[]) => console.error(...args);
  await serve(process.stdin, process.stdout);
}

// Set only in the bin/zerog-mcp.mjs build (scripts/lib.mjs); importing this module runs nothing.
if (typeof __ZEROG_CLI_ENTRY__ === 'string' && __ZEROG_CLI_ENTRY__ === 'mcp') void main();
