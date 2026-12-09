// `zerog-delegation-mcp`: Opt-in MCP server for multi-agent / custom-model delegation.
//
// Registered in plugin/mcp_config.json so Antigravity can delegate tasks to user-configured
// custom LLM APIs and local CLI agents (Codex, Claude Code, Gemini CLI, custom CLIs), and also
// usable by external MCP clients (Claude Code, Codex, Cursor, scripts) to delegate tasks to local
// `agy` CLI when the user explicitly opts in under Settings → AI.
//
// All execution runs through the local ZeroG sidecar on 127.0.0.1 using ~/.zerog/endpoint.json,
// so settings switches, secret redaction, concurrency caps, anti-recursion depth limits, and live
// UI observability & cancellation apply uniformly.
import { createInterface } from 'node:readline';
import type { AiChatResponse, DelegationTargetsResponse, ExternalSubagentRun, ExternalSubagentTarget } from '../shared/api.js';
import { readDelegationDepth } from '../server/external-agent.js';
import { CLI_VERSION, ClientError, clean, ZeroGClient, type ClientOptions } from './client.js';

declare const __ZEROG_CLI_ENTRY__: string;

export const DELEGATION_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;
const LATEST_PROTOCOL = DELEGATION_PROTOCOL_VERSIONS[0];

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

const TARGETS: readonly ExternalSubagentTarget[] = ['codex', 'claude', 'gemini', 'agy', 'custom', 'provider'];
const MAX_OUTPUT_TEXT = 32_000;

class RpcFailure extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

interface ToolAnnotations {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

interface DelegationTool {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: readonly string[];
    additionalProperties: false;
  };
  annotations: ToolAnnotations;
  run: (client: ZeroGClient, args: Record<string, unknown>, depth: number) => Promise<{ text: string; data: object }>;
}

function truncateText(s: string, max = MAX_OUTPUT_TEXT): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max)}\n\n...[truncated ${s.length - max} chars; full output available in ZeroG Workbench]`;
}

function targetsText(t: DelegationTargetsResponse): string {
  const lines: string[] = [
    `MCP delegation (AGY → external): ${t.allowMcpDelegation ? 'enabled' : 'disabled (turn on in ZeroG Settings → AI)'}`,
    `External → local agy CLI: ${t.allowExternalToAgy ? 'enabled' : 'disabled (turn on in ZeroG Settings → AI)'}`,
  ];
  if (t.providers.length) {
    lines.push('Custom API providers:');
    for (const p of t.providers) {
      lines.push(`- ${clean(p.name)} (id: ${p.id}, protocol: ${p.protocol}, model: ${clean(p.model)}${p.id === t.defaultProviderId ? ', default' : ''})`);
    }
  } else {
    lines.push('Custom API providers: none configured');
  }
  const cliEntries = Object.entries(t.clis).map(([k, v]) => {
    if (!v.available) return `${k}: not found`;
    const cm = t.cliModels?.[k as keyof typeof t.cliModels];
    if (!cm || !cm.models.length) return `${k}: available`;
    const visible = cm.models.filter((m) => !m.hidden).map((m) => m.id);
    const sample = (visible.length ? visible : cm.models.map((m) => m.id)).slice(0, 6).join(', ');
    const def = cm.defaultModel ? `default: ${clean(cm.defaultModel)}; ` : '';
    return `${k}: available (${def}models: ${clean(sample)})`;
  });
  lines.push(`Built-in local CLIs:\n${cliEntries.map((e) => `- ${e}`).join('\n')}`);
  if (t.customClis.length) {
    lines.push('Custom local CLI profiles:');
    for (const c of t.customClis) {
      lines.push(`- ${clean(c.name)} (id: ${c.id}, cmd: ${clean(c.command)}, ${c.available ? 'available' : 'not found'})`);
    }
  }
  if (t.activeRuns.length) {
    lines.push(`Running subagents (${t.activeRuns.length}):`);
    for (const r of t.activeRuns) {
      lines.push(`- ${r.id} [${r.target}${r.providerName ? `/${clean(r.providerName)}` : r.cliName ? `/${clean(r.cliName)}` : ''}]: ${clean(r.prompt).slice(0, 100)}`);
    }
  }
  return lines.join('\n');
}

function runText(r: ExternalSubagentRun): string {
  const who = r.providerName
    ? `${r.target} (${clean(r.providerName)} / ${clean(r.model ?? '')})`
    : r.cliName
      ? `${r.target} (${clean(r.cliName)})`
      : r.model
        ? `${r.target} / ${clean(r.model)}`
        : r.target;
  const head = `Subagent ${r.id} [${who}] — ${r.status}${r.exitCode !== undefined ? ` (exit ${r.exitCode})` : ''}`;
  if (r.error) return `${head}\nError: ${clean(r.error)}${r.output ? `\n\nOutput:\n${truncateText(r.output)}` : ''}`;
  if (!r.output) return `${head}\n(no output yet)`;
  return `${head}\n\n${truncateText(r.output)}`;
}

export const DELEGATION_TOOLS: readonly DelegationTool[] = [
  {
    name: 'zerog_list_delegation_targets',
    title: 'List ZeroG external models and agents',
    description:
      'List user-configured custom LLM API providers, detected local agent CLIs (codex, claude, gemini, agy, custom CLI profiles), whether MCP delegation is enabled, and currently running external subagents.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'List external models and agents', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (client) => {
      const data = await client.get<DelegationTargetsResponse>('/api/ai/subagents/targets');
      return { text: targetsText(data), data };
    },
  },
  {
    name: 'zerog_ask_model',
    title: 'Ask a custom API model',
    description:
      'Synchronously ask a user-configured custom LLM API provider (OpenAI, Anthropic, Gemini, DeepSeek, Ollama, etc.) for a second opinion, code review, translation, or analysis without mutating local files. Requires MCP delegation enabled in ZeroG Settings → AI.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The question or task for the custom model.' },
        system: { type: 'string', description: 'Optional system instruction / role for the model.' },
        providerId: { type: 'string', description: 'Optional provider ID from zerog_list_delegation_targets (defaults to the default enabled provider).' },
        model: { type: 'string', description: 'Optional model ID override for the chosen custom API provider.' },
        maxTokens: { type: 'integer', minimum: 16, maximum: 8192, description: 'Optional maximum output tokens (default 2048).' },
        temperature: { type: 'number', minimum: 0, maximum: 2, description: 'Optional sampling temperature (default 0.3).' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
    annotations: { title: 'Ask custom API model', readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    run: async (client, args, depth) => {
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) throw new ClientError('api', 'prompt is required');
      const data = await client.post<AiChatResponse>('/api/ai/chat', {
        source: 'mcp',
        depth,
        prompt,
        ...(typeof args.system === 'string' && args.system.trim() ? { system: args.system } : {}),
        ...(typeof args.providerId === 'string' && args.providerId.trim() ? { providerId: args.providerId.trim() } : {}),
        ...(typeof args.model === 'string' && args.model.trim() ? { model: args.model.trim() } : {}),
        ...(typeof args.maxTokens === 'number' ? { maxTokens: args.maxTokens } : {}),
        ...(typeof args.temperature === 'number' ? { temperature: args.temperature } : {}),
      });
      const meta = `[${clean(data.providerName)} · ${clean(data.model)} · ${data.latencyMs}ms]`;
      return { text: `${meta}\n\n${truncateText(data.text)}`, data };
    },
  },
  {
    name: 'zerog_spawn_subagent',
    title: 'Spawn an external subagent',
    description:
      'Start an external subagent asynchronously using a local CLI agent (codex, claude, gemini, agy, custom) or a custom API provider. Can be called multiple times to run subagents in parallel; poll completion via zerog_get_subagent. Requires the matching opt-in switch in ZeroG Settings → AI.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: [...TARGETS], description: 'Execution backend: codex, claude, gemini, agy, custom, or provider.' },
        prompt: { type: 'string', description: 'Clear task instructions for the subagent (passed safely on stdin for CLIs).' },
        cwd: { type: 'string', description: 'Working folder path for local CLI agents.' },
        model: { type: 'string', description: 'Optional model override for codex (-m), claude (--model), or gemini (-m), e.g. gpt-5.3-codex, sonnet, gemini-2.5-pro.' },
        providerId: { type: 'string', description: 'Provider ID when target is "provider".' },
        cliId: { type: 'string', description: 'Custom CLI profile ID when target is "custom".' },
        system: { type: 'string', description: 'Optional system instruction when target is "provider".' },
        waitSeconds: { type: 'number', minimum: 0, maximum: 25, description: 'Optional seconds to wait before returning (default 2, max 25). Set 0 to return immediately.' },
      },
      required: ['target', 'prompt'],
      additionalProperties: false,
    },
    annotations: { title: 'Spawn external subagent', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    run: async (client, args, depth) => {
      const target = typeof args.target === 'string' && (TARGETS as readonly string[]).includes(args.target) ? (args.target as ExternalSubagentTarget) : null;
      if (!target) throw new ClientError('api', `target must be one of ${TARGETS.join(', ')}`);
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) throw new ClientError('api', 'prompt is required');
      const waitSec = typeof args.waitSeconds === 'number' && Number.isFinite(args.waitSeconds) ? Math.max(0, Math.min(25, args.waitSeconds)) : 2;
      const data = await client.post<ExternalSubagentRun>('/api/ai/subagents/start', {
        source: 'mcp',
        depth,
        target,
        prompt,
        ...(typeof args.cwd === 'string' && args.cwd.trim() ? { cwd: args.cwd.trim() } : {}),
        ...(typeof args.model === 'string' && args.model.trim() ? { model: args.model.trim() } : {}),
        ...(typeof args.providerId === 'string' && args.providerId.trim() ? { providerId: args.providerId.trim() } : {}),
        ...(typeof args.cliId === 'string' && args.cliId.trim() ? { cliId: args.cliId.trim() } : {}),
        ...(typeof args.system === 'string' && args.system.trim() ? { system: args.system } : {}),
        waitMs: Math.round(waitSec * 1000),
      });
      return { text: runText(data), data };
    },
  },
  {
    name: 'zerog_get_subagent',
    title: 'Get external subagent status and output',
    description: 'Check the status and output of a previously spawned external subagent, optionally waiting up to 25 seconds for it to finish.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Run ID returned by zerog_spawn_subagent.' },
        waitSeconds: { type: 'number', minimum: 0, maximum: 25, description: 'Optional seconds to long-poll for completion (default 10, max 25).' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { title: 'Get external subagent status', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (client, args) => {
      const id = typeof args.id === 'string' ? args.id.trim() : '';
      if (!id) throw new ClientError('api', 'id is required');
      const waitSec = typeof args.waitSeconds === 'number' && Number.isFinite(args.waitSeconds) ? Math.max(0, Math.min(25, args.waitSeconds)) : 10;
      const qs = new URLSearchParams({ id, waitMs: String(Math.round(waitSec * 1000)) });
      const data = await client.get<ExternalSubagentRun>(`/api/ai/subagents/get?${qs.toString()}`);
      return { text: runText(data), data };
    },
  },
  {
    name: 'zerog_cancel_subagent',
    title: 'Cancel external subagent',
    description: 'Cancel a currently running external subagent by its run ID.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Run ID to cancel.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { title: 'Cancel external subagent', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (client, args) => {
      const id = typeof args.id === 'string' ? args.id.trim() : '';
      if (!id) throw new ClientError('api', 'id is required');
      const data = await client.post<{ ok: boolean }>('/api/ai/subagents/cancel', { id });
      return { text: data.ok ? `Cancelled subagent ${id}.` : `Subagent ${id} was not running.`, data };
    },
  },
];

export interface ServeDelegationOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
  client?: Omit<ClientOptions, 'env' | 'home'>;
}

const isId = (v: unknown): v is string | number => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));

export function serveDelegation(input: NodeJS.ReadableStream, output: NodeJS.WritableStream, opts: ServeDelegationOptions = {}): Promise<void> {
  const env = opts.env ?? process.env;
  const depth = readDelegationDepth(env);
  const client = new ZeroGClient({ timeoutMs: 70_000, ...opts.client, env, ...(opts.home ? { home: opts.home } : {}) });
  const send = (msg: Reply | Reply[]) => void output.write(`${JSON.stringify(msg)}\n`);

  async function call(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'initialize': {
        const asked = params.protocolVersion;
        const protocolVersion = (DELEGATION_PROTOCOL_VERSIONS as readonly unknown[]).includes(asked) ? (asked as string) : LATEST_PROTOCOL;
        return {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'zerog-delegation', title: 'ZeroG Multi-Agent Delegation', version: CLI_VERSION },
          instructions:
            'Opt-in multi-agent and custom-model delegation bridge for ZeroG-AGY-Toolkit. Call zerog_list_delegation_targets first to see enabled custom API models and local CLI agents (codex, claude, gemini, agy, custom).',
        };
      }
      case 'ping':
        return {};
      case 'tools/list':
        return {
          tools: DELEGATION_TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
        };
      case 'tools/call': {
        const name = params.name;
        const tool = DELEGATION_TOOLS.find((t) => t.name === name);
        if (!tool) throw new RpcFailure(INVALID_PARAMS, `Unknown tool: ${typeof name === 'string' ? name.slice(0, 100) : String(name)}`);
        const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments) ? (params.arguments as Record<string, unknown>) : {};
        try {
          const { text, data } = await tool.run(client, args, depth);
          return { content: [{ type: 'text', text }], structuredContent: data };
        } catch (error) {
          const message = error instanceof ClientError ? error.message : `ZeroG delegation failed: ${(error as Error).message}`;
          return { content: [{ type: 'text', text: message }], isError: true };
        }
      }
      default:
        throw new RpcFailure(METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 100)}`);
    }
  }

  async function handle(msg: unknown): Promise<Reply | null> {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return { jsonrpc: '2.0', id: null, error: { code: INVALID_REQUEST, message: 'Invalid Request' } };
    const m = msg as RpcMessage;
    const hasId = 'id' in m && m.id !== undefined;
    if (typeof m.method !== 'string') {
      if (hasId && ('result' in m || 'error' in m)) return null;
      return { jsonrpc: '2.0', id: isId(m.id) ? m.id : null, error: { code: INVALID_REQUEST, message: 'Invalid Request' } };
    }
    if (!hasId) return null;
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

export async function main(): Promise<void> {
  console.log = console.info = console.debug = (...args: unknown[]) => console.error(...args);
  await serveDelegation(process.stdin, process.stdout);
}

if (typeof __ZEROG_CLI_ENTRY__ === 'string' && __ZEROG_CLI_ENTRY__ === 'mcp-delegation') void main();
