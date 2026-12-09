// Talks to the running ZeroG service for the `zerog` command line and the MCP server.
//
// The service publishes its port and a per-start token in ~/.zerog/endpoint.json
// (ZEROG_ENDPOINT_FILE overrides the path); requests carry the token as
// `Authorization: Bearer …` and go to 127.0.0.1 only. The read helpers turn the
// service's answers into small, stable views both front ends share.
import { request } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ENDPOINT_FILE, readEndpointFile, type EndpointInfo } from '../server/endpoint-file.js';
import { tokensUsed, type AccountRecord, type AccountsResponse, type AccountSwitchCheck, type AccountSwitchJob, type AgentsResponse, type MetaResponse, type QuotaReport, type UsageReport } from '../shared/api.js';

declare const __ZEROG_VERSION__: string;
export const CLI_VERSION = typeof __ZEROG_VERSION__ === 'string' ? __ZEROG_VERSION__ : '0.0.0-dev';

export const NOT_RUNNING = 'ZeroG is not running: open Antigravity';

export type ClientErrorCode = 'not_running' | 'unauthorized' | 'timeout' | 'api' | 'bad_answer';

export class ClientError extends Error {
  constructor(
    readonly code: ClientErrorCode,
    message: string,
    /** HTTP status and the service's error code, for `api` errors. */
    readonly status?: number,
    readonly apiCode?: string,
  ) {
    super(message);
  }
}

export interface ClientOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
  timeoutMs?: number;
  /** Whether a process still exists; tests may replace it. */
  alive?: (pid: number) => boolean;
}

export function endpointFileOf(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return env.ZEROG_ENDPOINT_FILE || join(home, '.zerog', ENDPOINT_FILE);
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export class ZeroGClient {
  readonly file: string;
  private readonly timeoutMs: number;
  private readonly alive: (pid: number) => boolean;

  constructor(opts: ClientOptions = {}) {
    this.file = endpointFileOf(opts.env ?? process.env, opts.home ?? homedir());
    this.timeoutMs = opts.timeoutMs ?? 60_000;
    this.alive = opts.alive ?? pidAlive;
  }

  /** Read on every call: ZeroG writes a new port and token whenever it starts again. */
  async endpoint(): Promise<EndpointInfo> {
    let info: EndpointInfo | null;
    try {
      info = await readEndpointFile(this.file);
    } catch (error) {
      throw new ClientError('not_running', `${NOT_RUNNING} (${this.file} could not be read: ${(error as Error).message})`);
    }
    if (!info) throw new ClientError('not_running', NOT_RUNNING);
    if (!this.alive(info.pid)) throw new ClientError('not_running', `${NOT_RUNNING} (the service that wrote ${this.file} has ended)`);
    return info;
  }

  get<T>(path: string): Promise<T> {
    return this.call<T>('GET', path);
  }

  post<T>(path: string, body: unknown): Promise<T> {
    return this.call<T>('POST', path, body);
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const ep = await this.endpoint();
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise<T>((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: ep.port,
          path,
          method,
          agent: false,
          timeout: this.timeoutMs,
          headers: {
            Authorization: `Bearer ${ep.token}`,
            Accept: 'application/json',
            'User-Agent': `zerog-cli/${CLI_VERSION}`,
            ...(payload !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('error', reject);
          res.on('end', () => {
            const status = res.statusCode ?? 0;
            const text = Buffer.concat(chunks).toString('utf8');
            let data: unknown;
            try {
              data = text ? JSON.parse(text) : null;
            } catch {
              return reject(new ClientError('bad_answer', `ZeroG answered ${method} ${path} with something that is not JSON (HTTP ${status})`, status));
            }
            if (status >= 200 && status < 300) return resolve(data as T);
            if (status === 401) {
              return reject(new ClientError('unauthorized', `ZeroG turned the request away: ${this.file} does not match the running ZeroG. Restart Antigravity`, status, 'unauthorized'));
            }
            const err = (data ?? {}) as { error?: unknown; code?: unknown };
            const route = path.split('?')[0];
            const message =
              status === 404 && err.error === 'not found'
                ? `ZeroG${ep.version ? ` ${ep.version}` : ''} does not offer ${route}: update ZeroG`
                : typeof err.error === 'string' && err.error
                  ? err.error
                  : `HTTP ${status} from ${route}`;
            reject(new ClientError('api', message, status, typeof err.code === 'string' ? err.code : undefined));
          });
        },
      );
      req.on('timeout', () => req.destroy(new ClientError('timeout', `ZeroG did not answer ${path} within ${Math.round(this.timeoutMs / 1000)} s`)));
      req.on('error', (error: NodeJS.ErrnoException) => {
        if (error instanceof ClientError) return reject(error);
        if (error.code === 'ECONNREFUSED' || error.code === 'ECONNRESET') return reject(new ClientError('not_running', `${NOT_RUNNING} (nothing answers on port ${ep.port})`));
        reject(new ClientError('not_running', `${NOT_RUNNING} (${error.message})`));
      });
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  }
}

// ── Views ───────────────────────────────────────────────────────────────────

const planOf = (r: AccountRecord | undefined): string | undefined => r?.plan?.name ?? r?.plan?.tier ?? r?.plan?.teamsTier;
const pctOf = (fraction: number): number => Math.round(Math.max(0, Math.min(1, fraction)) * 100);

/** The current account's record, when the account routes exist and someone is signed in. */
function currentRecord(accounts: AccountsResponse | null): AccountRecord | undefined {
  const id = accounts?.current?.id;
  return id ? accounts?.accounts.find((a) => a.id === id) : undefined;
}

async function optional<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (error) {
    // Only a service that is gone ends the whole command; a missing part leaves its field empty.
    if (error instanceof ClientError && (error.code === 'not_running' || error.code === 'unauthorized')) throw error;
    return null;
  }
}

export interface StatusView {
  version: string;
  mode: 'sidecar' | 'standalone';
  connected: boolean;
  /** Antigravity's language server version, when connected. */
  antigravity?: string;
  /** Why ZeroG is not connected to Antigravity. */
  problem?: string;
  account: { id: string; masked: string; plan?: string; signInValid?: boolean } | null;
}

export async function getStatus(c: ZeroGClient): Promise<StatusView> {
  const [meta, accounts] = await Promise.all([c.get<MetaResponse>('/api/meta'), optional(c.get<AccountsResponse>('/api/accounts'))]);
  const host = meta.host;
  const record = currentRecord(accounts);
  const current = accounts?.current;
  const plan = planOf(record);
  return {
    version: meta.version,
    mode: meta.mode,
    connected: host.connected,
    ...(host.lsVersion ? { antigravity: host.lsVersion } : {}),
    ...(!host.connected ? { problem: [host.error, host.errorDetail].filter(Boolean).join(': ') || 'unknown' } : {}),
    account: current
      ? {
          id: current.id,
          masked: record?.masked ?? '(signed in)',
          ...(plan ? { plan } : {}),
          ...(current.auth ? { signInValid: current.auth.valid } : {}),
        }
      : null,
  };
}

export interface QuotaWindowView {
  group: string;
  label: string;
  window: string;
  /** The host's own fraction, 0..1. */
  remaining: number;
  remainingPct: number;
  resetsAt?: string;
  /** ZeroG's estimate: runs out before the reset at the current pace. */
  runsOutAt?: string;
}

export interface QuotaView {
  account: string | null;
  windows: QuotaWindowView[];
  generatedAt: string;
}

export async function getQuota(c: ZeroGClient): Promise<QuotaView> {
  const [report, accounts] = await Promise.all([c.get<QuotaReport>('/api/quota'), optional(c.get<AccountsResponse>('/api/accounts'))]);
  return {
    account: currentRecord(accounts)?.masked ?? null,
    windows: report.buckets.map((b) => ({
      group: b.group,
      label: b.label,
      window: b.window,
      remaining: b.remaining,
      remainingPct: pctOf(b.remaining),
      ...(b.resetTime ? { resetsAt: b.resetTime } : {}),
      ...(b.forecast?.beforeReset && b.forecast.emptyAt ? { runsOutAt: b.forecast.emptyAt } : {}),
    })),
    generatedAt: report.generatedAt,
  };
}

export interface AccountView {
  id: string;
  masked: string;
  plan?: string;
  current: boolean;
  /** A sign-in is saved for one-click switching; null where switching is not offered. */
  savedSignIn: boolean | null;
  lastSeen: string;
  note?: string;
  /** Last known quota; source "agy": read in the background through Antigravity's CLI while another account was signed in. */
  quota?: { at: string; source?: 'host' | 'agy'; groups: { name: string; remainingPct: number; resetsAt?: string }[] };
}

export interface AccountsView {
  /** One-click switching is offered here (saved sign-ins are supported). */
  switchSupported: boolean;
  current: string | null;
  accounts: AccountView[];
  switchJob: AccountSwitchJob | null;
}

export function accountsView(r: AccountsResponse): AccountsView {
  const saved = new Set(r.vault.saved);
  const current = r.current?.id ?? null;
  return {
    switchSupported: r.vault.supported,
    current,
    accounts: r.accounts.map((a) => {
      const plan = planOf(a);
      return {
        id: a.id,
        masked: a.masked,
        ...(plan ? { plan } : {}),
        current: a.id === current,
        savedSignIn: r.vault.supported ? saved.has(a.id) : null,
        lastSeen: a.lastSeen,
        ...(a.note ? { note: a.note } : {}),
        ...(a.quota
          ? {
              quota: {
                at: a.quota.at,
                ...(a.quota.source ? { source: a.quota.source } : {}),
                groups: a.quota.groups.map((g) => ({ name: g.name, remainingPct: pctOf(g.remaining), ...(g.resetAt ? { resetsAt: g.resetAt } : {}) })),
              },
            }
          : {}),
      };
    }),
    switchJob: r.switchJob,
  };
}

export async function getAccounts(c: ZeroGClient): Promise<AccountsView> {
  return accountsView(await c.get<AccountsResponse>('/api/accounts'));
}

export const USAGE_RANGES = ['today', '7d', '30d'] as const;
export type CliUsageRange = (typeof USAGE_RANGES)[number];
export const isUsageRange = (v: unknown): v is CliUsageRange => typeof v === 'string' && (USAGE_RANGES as readonly string[]).includes(v);

export interface UsageView {
  range: string;
  from: string;
  to: string;
  calls: number;
  /** total = input + output (output includes thinking); cache reads are counted on their own, never in total. */
  tokens: { total: number; input: number; cacheRead: number; output: number; thinking: number };
  cacheHitRate?: number;
  /** Estimated from the price list in ZeroG's settings, in US dollars. */
  estimatedCostUsd?: number;
  unpricedModels: string[];
  models: { model: string; label: string; calls: number; tokens: number; costUsd?: number }[];
  sessionsScanned: number;
  sessionsFailed: number;
  generatedAt: string;
}

export async function getUsage(c: ZeroGClient, range: CliUsageRange = 'today'): Promise<UsageView> {
  const r = await c.get<UsageReport>(`/api/usage?range=${encodeURIComponent(range)}`);
  const t = r.totals;
  return {
    range: r.range ?? range,
    from: r.from,
    to: r.to,
    calls: t.calls,
    tokens: { total: tokensUsed(t), input: t.input, cacheRead: t.cacheRead, output: t.output, thinking: t.thinking },
    ...(r.cacheHitRate !== undefined ? { cacheHitRate: r.cacheHitRate } : {}),
    ...(r.estimatedCostUsd !== undefined ? { estimatedCostUsd: r.estimatedCostUsd } : {}),
    unpricedModels: r.unpricedModels,
    models: r.byModel.map((m) => ({
      model: m.key,
      label: m.label,
      calls: m.calls,
      tokens: tokensUsed(m),
      ...(m.estimatedCostUsd !== undefined ? { costUsd: m.estimatedCostUsd } : {}),
    })),
    sessionsScanned: r.sessionsScanned,
    sessionsFailed: r.sessionsFailed,
    generatedAt: r.generatedAt,
  };
}

export interface TaskView {
  id: string;
  title: string;
  /** waiting = held for the user's approval in Antigravity. */
  state: 'running' | 'waiting';
  workspace?: string;
  startedAt?: string;
  lastActivityAt?: string;
  current?: { tool?: string; target?: string; since?: string };
  plan?: { done: number; total: number };
  toolCalls: number;
  errors: number;
}

export interface TasksView {
  running: number;
  waiting: number;
  tasks: TaskView[];
  /** Conversations whose steps could not be read this time (they may be running). */
  unreadable: number;
  fetchedAt: string;
}

export async function getTasks(c: ZeroGClient): Promise<TasksView> {
  // One hour is the smallest window: running conversations are always included.
  const r = await c.get<AgentsResponse>('/api/agents?hours=1');
  const tasks = r.agents.flatMap((a): TaskView[] =>
    a.state === 'idle'
      ? []
      : [
          {
            id: a.id,
            title: a.title || a.id.slice(0, 8),
            state: a.state,
            ...(a.workspace ? { workspace: a.workspace } : {}),
            ...(a.startedAt ? { startedAt: a.startedAt } : {}),
            ...(a.lastActivityAt ? { lastActivityAt: a.lastActivityAt } : {}),
            ...(a.current
              ? { current: { ...(a.current.tool ? { tool: a.current.tool } : {}), ...(a.current.target ? { target: a.current.target } : {}), ...(a.current.since ? { since: a.current.since } : {}) } }
              : {}),
            ...(a.plan ? { plan: { done: a.plan.done, total: a.plan.total } } : {}),
            toolCalls: a.toolCalls,
            errors: a.errors,
          },
        ],
  );
  return {
    running: tasks.filter((t) => t.state === 'running').length,
    waiting: tasks.filter((t) => t.state === 'waiting').length,
    tasks,
    unreadable: r.failed,
    fetchedAt: r.fetchedAt,
  };
}

export async function getSwitchCheck(c: ZeroGClient): Promise<AccountSwitchCheck | null> {
  return optional(c.get<AccountSwitchCheck>('/api/accounts/switch-check'));
}

/** Starts a one-click switch: Antigravity closes and starts again with the other account. */
export async function startSwitch(c: ZeroGClient, to: string, force: boolean): Promise<AccountSwitchJob> {
  const r = await c.post<{ job: AccountSwitchJob }>('/api/accounts/switch', { to, confirm: true, ...(force ? { force: true } : {}) });
  return r.job;
}

/**
 * Finds an account by id (or an id prefix of 4+ hex digits) or by the start of its
 * masked address; the dots of the mask may be typed as "•", "*", "..." or left out.
 */
export function matchAccounts(accounts: readonly AccountView[], selector: string): AccountView[] {
  const sel = selector.trim().toLowerCase();
  if (!sel) return [];
  const exact = accounts.filter((a) => a.id === sel);
  if (exact.length) return exact;
  const loose = (s: string) => s.toLowerCase().replace(/•|\*|\.{3,}|…/g, '');
  const want = loose(sel);
  return accounts.filter((a) => (/^[0-9a-f]{4,}$/.test(sel) && a.id.startsWith(sel)) || a.masked.toLowerCase().startsWith(sel) || (want !== '' && loose(a.masked).startsWith(want)));
}

// ── Formatting shared by the command line and the MCP text ──────────────────

/** Strips control characters (a conversation title must not drive the terminal). */
export function clean(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ');
}

export function fmtTokens(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(abs >= 1e10 ? 1 : 2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(abs >= 1e7 ? 1 : 2)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}K`;
  return String(Math.round(n));
}

export const fmtUsd = (n: number): string => `$${n >= 100 ? n.toFixed(0) : n.toFixed(2)}`;

const two = (n: number) => String(n).padStart(2, '0');

/** Local time: "14:05" today, "Tue 14:05" within a week, otherwise "2026-12-14 14:05". */
export function fmtLocal(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return hm;
  if (Math.abs(d.getTime() - now.getTime()) < 6 * 86_400_000) return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${hm}`;
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${hm}`;
}

/** "in 2h 05m", "3d 4h ago", "now". */
export function fmtRelative(iso: string, now: Date): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const diff = t - now.getTime();
  const mins = Math.round(Math.abs(diff) / 60_000);
  if (mins < 1) return 'now';
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  const span = d ? `${d}d ${h}h` : h ? `${h}h ${two(m)}m` : `${m}m`;
  return diff > 0 ? `in ${span}` : `${span} ago`;
}

export const fmtWhen = (iso: string, now: Date): string => `${fmtLocal(iso, now)} (${fmtRelative(iso, now)})`;
