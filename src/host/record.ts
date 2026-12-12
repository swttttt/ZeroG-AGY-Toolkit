import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { z } from 'zod';
import { hostRpcUrl, type HostRpcMethod } from './contract.js';
import type { LsEndpoint } from './discovery.js';
import { isSessionId, transcriptPath } from './paths.js';
import {
  AuthStatusResponse,
  AvailableModelsResponse,
  BackgroundTasksResponse,
  GeneratorMetadataResponse,
  McpServerStatesResponse,
  PluginsResponse,
  QuotaSummaryResponse,
  SearchConversationsResponse,
  SidecarsResponse,
  StepsResponse,
  TrajectoriesResponse,
  UserStatusResponse,
} from './schemas.js';

/*
 * Records what Antigravity's language server answers to ZeroG's read-only
 * calls, plus the start of one transcript, as fixtures for
 * tests/host-fixtures.test.ts. They keep only what ZeroG's schemas read (the
 * rest of an answer, such as the account's experiment settings, is dropped)
 * and nothing personal: every string is replaced unless it is an enum name, a
 * time, a number, a duration, a tool's name or a context group's name. Model
 * and product names are replaced too, conversation ids and file paths become
 * stable stand-ins, and keys that are not field names (model ids, flags) become
 * k1, k2…. Review the files before committing them anyway.
 */

/** The schema ZeroG parses each recorded answer with: what it reads is what is kept. */
export const FIXTURE_SCHEMAS = {
  GetUserStatus: UserStatusResponse,
  GetAuthStatus: AuthStatusResponse,
  RetrieveUserQuotaSummary: QuotaSummaryResponse,
  GetAvailableModels: AvailableModelsResponse,
  SearchConversations: SearchConversationsResponse,
  GetAllCascadeTrajectories: TrajectoriesResponse,
  GetSidecars: SidecarsResponse,
  GetMcpServerStates: McpServerStatesResponse,
  GetAllPlugins: PluginsResponse,
  ListBackgroundTasks: BackgroundTasksResponse,
  GetCascadeTrajectorySteps: StepsResponse,
  GetCascadeTrajectoryGeneratorMetadata: GeneratorMetadataResponse,
} as const satisfies Partial<Record<HostRpcMethod, z.ZodType>>;

type Def = { type: string; shape?: Record<string, z.ZodType>; catchall?: z.ZodType; element?: z.ZodType; innerType?: z.ZodType; in?: z.ZodType; options?: z.ZodType[]; valueType?: z.ZodType };
const defOf = (s: z.ZodType) => (s as unknown as { _zod: { def: Def } })._zod.def;

/** The parts of `value` that `schema` reads; loose objects and unknown values are kept whole. */
export function pick(schema: z.ZodType, value: unknown): unknown {
  const d = defOf(schema);
  switch (d.type) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'catch':
      return pick(d.innerType!, value);
    case 'pipe':
      return pick(d.in!, value);
    case 'array':
      return Array.isArray(value) ? value.map((v) => pick(d.element!, v)) : value;
    case 'record':
      return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, pick(d.valueType!, v)])) : value;
    case 'union': {
      const objects = (d.options ?? []).filter((o) => defOf(o).type === 'object');
      if (!objects.length || !value || typeof value !== 'object') return value;
      const merged: Record<string, unknown> = {};
      for (const o of objects) Object.assign(merged, pick(o, value));
      return merged;
    }
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      const loose = d.catchall && defOf(d.catchall).type === 'unknown';
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        const field = d.shape?.[k];
        if (field) out[k] = pick(field, v);
        else if (loose) out[k] = v;
      }
      return out;
    }
    default:
      return value;
  }
}

const MAX_ITEMS = 40;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENUM = /^[A-Z][A-Z0-9_]{1,80}$/;
// Free text can be all caps too. Keep enum spelling only on fields that carry enums.
const ENUM_FIELD = /^(?:type|status|source|provider|priority|verdict|entrypoint|surface|customizationScope|autoExecutionPolicy|searchFallbackMode|browserJsExecutionPolicy|effectivePermissionPreset|persistenceLevel|updatedStatus|stopReason|toolSource|searchType|apiProvider|modelProvider)$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const NUMBER = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i;
const DURATION = /^-?\d+(\.\d+)?s$/;
const ID_KEY = /(^id|Id|ID|_id)$/;
/** A field name (camelCase, snake_case, a tool argument's CamelCase); anything else as a key is data. */
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;
/** A context group's name ("12: USER_INPUT"); a tool's (run_command) is kept only on a tool call. */
const GROUP = /^\d+: [A-Z_]+$/;
const TOOL = /^[a-z][a-z0-9_]{1,40}$/;
/** ZeroG's own plugin, which its rule lookup asks for by name. */
const OWN_PLUGIN = 'zerog';
/** Text here stays private even if it resembles a number, a duration or an enum. */
const PRIVATE_KEYS = new Set(['userStatus', 'email', 'profilePictureUrl', 'snippet', 'title', 'summary', 'workspaceName', 'query', 'content', 'thinking', 'text', 'userResponse', 'displayName']);

export class Redactor {
  private ids = new Map<string, string>();
  private paths = new Map<string, string>();
  private keys = new Map<string, string>();

  private key(k: string): string {
    let out = this.keys.get(k);
    if (!out) this.keys.set(k, (out = `k${this.keys.size + 1}`));
    return out;
  }

  private id(v: string): string {
    const key = v.toLowerCase();
    let out = this.ids.get(key);
    if (!out) this.ids.set(key, (out = `00000000-0000-4000-8000-${String(this.ids.size + 1).padStart(12, '0')}`));
    return out;
  }

  private path(v: string): string {
    let out = this.paths.get(v);
    if (!out) this.paths.set(v, (out = `/workspace/p${this.paths.size + 1}`));
    return v.startsWith('file://') ? `file://${out}` : out;
  }

  string(v: string, key: string, inPrivate: boolean, toolCall = false): string {
    if (inPrivate) return 'redacted';
    if (ENUM_FIELD.test(key) && ENUM.test(v)) return v;
    if (UUID.test(v)) return this.id(v);
    // A number that is an id (a provider's session id), unlike a token count.
    if (ID_KEY.test(key) && NUMBER.test(v)) return '0';
    if (TIME.test(v) || NUMBER.test(v) || DURATION.test(v)) return v;
    if (/^file:\/\//.test(v) || /^([a-zA-Z]:[\\/]|\/(home|Users|root|mnt|workspace|tmp|var|opt)\/)/.test(v)) return this.path(v);
    if (v.startsWith('data:')) return 'data:image/png;base64,AAAA';
    if (/@/.test(v)) return 'redacted';
    if (key === 'name' && (GROUP.test(v) || v === OWN_PLUGIN || (toolCall && TOOL.test(v)))) return v;
    // A JSON payload (tool arguments): keep its shape.
    if (/^[[{]/.test(v)) {
      try {
        return JSON.stringify(this.value(JSON.parse(v), key, false));
      } catch {
        // Not JSON after all.
      }
    }
    return 'redacted';
  }

  value(v: unknown, key = '', inPrivate = false, toolCall = false): unknown {
    if (typeof v === 'string') return this.string(v, key, inPrivate, toolCall);
    if (Array.isArray(v)) return v.slice(0, MAX_ITEMS).map((x) => this.value(x, key, inPrivate));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      // A tool call: { name, argumentsJson }.
      const call = 'argumentsJson' in v;
      for (const [k, x] of Object.entries(v)) {
        if (k === 'mendelExperimentIds') continue;
        const name = key === 'models' ? this.key(k) : UUID.test(k) ? this.id(k) : k.includes('/') || k.includes('\\') ? this.path(k) : FIELD.test(k) ? k : this.key(k);
        out[name] = this.value(x, k, inPrivate || PRIVATE_KEYS.has(k), call && k === 'name');
      }
      return out;
    }
    return v;
  }
}

async function call(ls: Pick<LsEndpoint, 'address' | 'csrfToken'>, method: HostRpcMethod, body: unknown): Promise<unknown> {
  const res = await fetch(hostRpcUrl(ls.address, method), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-codeium-csrf-token': ls.csrfToken },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  return res.json();
}

/** The read-only calls recorded as they are asked. */
const PLAIN: (keyof typeof FIXTURE_SCHEMAS)[] = ['GetUserStatus', 'GetAuthStatus', 'RetrieveUserQuotaSummary', 'GetAvailableModels', 'SearchConversations', 'GetAllCascadeTrajectories', 'GetSidecars', 'GetMcpServerStates', 'GetAllPlugins', 'ListBackgroundTasks'];

/** Writes <dir>/rpc/<Method>.json and <dir>/transcript.jsonl; returns the files written. */
export async function recordFixtures(ls: Pick<LsEndpoint, 'address' | 'csrfToken'>, dir: string, appDataDir: string): Promise<string[]> {
  const r = new Redactor();
  const written: string[] = [];
  await mkdir(join(dir, 'rpc'), { recursive: true });
  const save = async (name: keyof typeof FIXTURE_SCHEMAS, data: unknown) => {
    const file = join(dir, 'rpc', `${name}.json`);
    await writeFile(file, `${JSON.stringify(r.value(pick(FIXTURE_SCHEMAS[name], data)), null, 2)}\n`);
    written.push(file);
  };
  const raw: Partial<Record<HostRpcMethod, unknown>> = {};
  for (const m of PLAIN) {
    try {
      raw[m] = await call(ls, m, {});
      await save(m, raw[m]);
    } catch {
      // Not answered on this version: the fixture test simply has nothing for it.
    }
  }

  // One conversation, the most recently changed one the host has loaded, for steps, metadata and its transcript.
  const loaded = (raw.GetAllCascadeTrajectories as { trajectorySummaries?: Record<string, { lastModifiedTime?: string; stepCount?: number }> } | undefined)?.trajectorySummaries ?? {};
  const chosen = Object.entries(loaded)
    .filter(([id, t]) => isSessionId(id) && (t.stepCount ?? 0) > 2)
    .sort((a, b) => (b[1].lastModifiedTime ?? '').localeCompare(a[1].lastModifiedTime ?? ''))[0]?.[0];
  if (!chosen) return written;
  try {
    const steps = (await call(ls, 'GetCascadeTrajectorySteps', { cascadeId: chosen, stepOffset: 0 })) as { steps?: unknown[] };
    await save('GetCascadeTrajectorySteps', { ...steps, steps: (steps.steps ?? []).slice(0, MAX_ITEMS) });
  } catch {
    // As above.
  }
  try {
    await save('GetCascadeTrajectoryGeneratorMetadata', await call(ls, 'GetCascadeTrajectoryGeneratorMetadata', { cascadeId: chosen }));
  } catch {
    // As above.
  }
  const transcript = transcriptPath(appDataDir, chosen);
  if (existsSync(transcript)) {
    const lines = (await readFile(transcript, 'utf8')).split('\n').filter((l) => l.trim()).slice(0, MAX_ITEMS);
    const out = lines.flatMap((l) => {
      try {
        return [JSON.stringify(r.value(JSON.parse(l)))];
      } catch {
        return [];
      }
    });
    const file = join(dir, 'transcript.jsonl');
    await writeFile(file, `${out.join('\n')}\n`);
    written.push(file);
  }
  return written;
}
