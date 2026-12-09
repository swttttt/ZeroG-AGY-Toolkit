import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, extname, join } from 'node:path';
import type { SessionSummary } from '../shared/api.js';
import type { GenerationRecord } from './generations.js';

/**
 * Local `agy` CLI and auxiliary client usage collector.
 *
 * Scans standard CLI log/transcript/usage directories under ~/.gemini (read-only,
 * never reads OAuth tokens or secrets) and converts token telemetry — including
 * safety precheck calls such as `sir_flash_lite` / `agy_tool_safety` — into
 * GenerationRecord[] so the Usage dashboard reflects all local Antigravity usage.
 */

const MAX_FILES_PER_DIR = 200;
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_DEPTH = 4;

export interface CliUsageOptions {
  home?: string;
  env?: NodeJS.ProcessEnv;
  /** Explicit directories to scan (overrides default discovery; useful in tests). */
  dirs?: string[];
}

export interface CliUsageResult {
  records: GenerationRecord[];
  sessions: SessionSummary[];
  filesScanned: number;
}

/** Default local directories where `agy` CLI and standalone clients store logs/usage. */
export function defaultCliUsageDirs(home = homedir(), env: NodeJS.ProcessEnv = process.env): string[] {
  const dirs = new Set<string>([
    join(home, '.gemini', 'antigravity-cli'),
    join(home, '.gemini', 'agy'),
    join(home, '.gemini', 'antigravity', 'cli'),
    join(home, '.gemini', 'antigravity', 'logs'),
  ]);
  const extra = env.ZEROG_CLI_USAGE_DIRS ?? '';
  for (const part of extra.split(delimiter)) {
    const trimmed = part.trim();
    if (trimmed) dirs.add(trimmed);
  }
  return [...dirs];
}

function numField(obj: Record<string, unknown>, ...keys: string[]): number {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.round(v);
    if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
  }
  return 0;
}

/** The first count present and the field it came from: fields of the same name mean different things across APIs. */
function countField(obj: Record<string, unknown>, ...keys: string[]): { n: number; key?: string } {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return { n: Math.round(v), key: k };
    if (typeof v === 'string' && /^\d+$/.test(v)) return { n: Number(v), key: k };
  }
  return { n: 0 };
}

function nestedCount(obj: Record<string, unknown>, key: string, field: string): number {
  const inner = obj[key];
  return inner && typeof inner === 'object' ? numField(inner as Record<string, unknown>, field) : 0;
}

/**
 * Token counts in ZeroG's terms — input without cache reads, output with thinking — from the
 * usage shapes the CLIs write. Gemini's promptTokenCount and OpenAI's prompt_tokens (and
 * input_tokens beside input_tokens_details) already hold the cached part, and Gemini's
 * candidatesTokenCount leaves thinking out; read as they are, cache reads counted twice.
 * Bare `input` / `output` count only inside a usage object or next to a model name, so no
 * stray setting in a JSON file is taken for tokens.
 */
export function usageCounts(usage: Record<string, unknown>, bare: boolean): { input: number; cacheRead: number; output: number; thinking: number } {
  const more = (...names: string[]) => (bare ? names : []);
  const inp = countField(usage, 'inputTokens', 'input_tokens', 'promptTokenCount', 'prompt_tokens', ...more('input'));
  const direct = numField(usage, 'cacheReadTokens', 'cache_read_tokens', 'cachedContentTokenCount', 'cache_read_input_tokens', ...more('cacheRead'));
  const detail = nestedCount(usage, 'prompt_tokens_details', 'cached_tokens') || nestedCount(usage, 'input_tokens_details', 'cached_tokens');
  const cacheRead = direct || detail;
  const thinking =
    numField(usage, 'thinkingOutputTokens', 'thinking_tokens', 'thoughtsTokenCount', ...more('thinking')) ||
    nestedCount(usage, 'completion_tokens_details', 'reasoning_tokens') ||
    nestedCount(usage, 'output_tokens_details', 'reasoning_tokens');
  const out = countField(usage, 'outputTokens', 'output_tokens', 'candidatesTokenCount', 'completion_tokens', ...more('output'));
  const promptHoldsCache = inp.key === 'promptTokenCount' || inp.key === 'prompt_tokens' || (inp.key === 'input_tokens' && !direct && detail > 0);
  return {
    input: promptHoldsCache ? Math.max(0, inp.n - cacheRead) : inp.n,
    cacheRead,
    output: out.key === 'candidatesTokenCount' ? out.n + thinking : out.n || thinking,
    thinking,
  };
}

/** `name=123` / `name: 123` in a log line, not as the end of a longer name (cache_read_input_tokens is no input_tokens). */
function logCount(line: string, names: string): { n: number; name?: string } {
  const m = new RegExp(`(?<![A-Za-z0-9_])(${names})\\s*[:=]\\s*(\\d+)`, 'i').exec(line);
  return m ? { n: Number(m[2]), name: m[1]!.toLowerCase().replace(/[_ ]/g, '') } : { n: 0 };
}

function strField(obj: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

function isTokenFile(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.includes('oauth') || lower.includes('token') || lower.includes('secret') || lower.includes('credential')) return false;
  const ext = extname(lower);
  return ext === '.jsonl' || ext === '.json' || ext === '.log';
}

function parseJsonObjectUsage(
  obj: Record<string, unknown>,
  fallbackSessionId: string,
  ordinal: number,
  fallbackTime?: string,
): GenerationRecord | null {
  const usageObj = (obj.usage && typeof obj.usage === 'object' ? obj.usage : obj.usageMetadata && typeof obj.usageMetadata === 'object' ? obj.usageMetadata : obj) as Record<string, unknown>;
  const named = strField(obj, 'responseModel', 'model', 'modelId', 'model_id') ?? strField(usageObj, 'model');
  const { input, cacheRead, output, thinking } = usageCounts(usageObj, usageObj !== obj || named !== undefined);
  if (input + cacheRead + output + thinking <= 0) return null;

  const model = named ?? 'agy-cli-unknown';
  const rawLabel = strField(obj, 'modelDisplayName', 'modelLabel', 'model_label');
  const isPrecheck = /sir_flash_lite|tool_safety|safety_check|precheck/i.test(`${model} ${rawLabel ?? ''} ${strField(obj, 'kind', 'scope', 'type') ?? ''}`);
  const time = strField(obj, 'time', 'timestamp', 'created_at', 'createdAt', 'at') ?? fallbackTime;
  const sessionId = strField(obj, 'sessionId', 'session_id', 'conversationId', 'cascadeId') ?? fallbackSessionId;
  const stepIndex = numField(obj, 'stepIndex', 'step_index') || -1;
  const contextUsed = numField(obj, 'contextUsed', 'estimatedTokensUsed') || input + cacheRead;
  const contextMax = numField(obj, 'contextMax', 'maxContextTokens');

  return {
    sessionId: sessionId.startsWith('cli:') ? sessionId : `cli:${sessionId}`,
    ordinal,
    stepIndex,
    ...(time && Number.isFinite(Date.parse(time)) ? { time: new Date(time).toISOString() } : {}),
    model,
    modelLabel: rawLabel ?? (isPrecheck ? `Safety Precheck (${model})` : `${model} (agy CLI)`),
    provider: isPrecheck ? 'agy-precheck' : 'agy-cli',
    input,
    cacheRead,
    output,
    thinking,
    contextUsed,
    contextMax,
    checkpointIndex: -1,
    retries: numField(obj, 'retries'),
    source: isPrecheck ? 'precheck' : 'cli',
  };
}

/** Parses one JSON / JSONL / log file from a CLI directory into normalized GenerationRecord[]. */
export function parseCliUsageContent(text: string, filePath: string, mtimeIso?: string): GenerationRecord[] {
  const hash = createHash('sha256').update(filePath).digest('hex').slice(0, 12);
  const fallbackSession = `cli:${basename(filePath).replace(/\.[^.]+$/, '')}-${hash}`;
  const records: GenerationRecord[] = [];
  const trimmed = text.trim();
  if (!trimmed) return records;

  // Single JSON file (object or array)
  if (filePath.endsWith('.json')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const items = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { records?: unknown[] }).records)
          ? (parsed as { records: unknown[] }).records
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as { events?: unknown[] }).events)
            ? (parsed as { events: unknown[] }).events
            : [parsed];
      items.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const rec = parseJsonObjectUsage(item as Record<string, unknown>, fallbackSession, idx, mtimeIso);
        if (rec) records.push(rec);
      });
      return records;
    } catch {
      // Fall through to line-by-line parsing
    }
  }

  let ordinal = 0;
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    if (s.startsWith('{') && s.endsWith('}')) {
      try {
        const obj = JSON.parse(s) as Record<string, unknown>;
        const rec = parseJsonObjectUsage(obj, fallbackSession, ordinal, mtimeIso);
        if (rec) {
          records.push(rec);
          ordinal++;
        }
        continue;
      } catch {
        // Not JSON; try log regex below
      }
    }
    // Structured text log lines from agy CLI or safety precheck:
    // e.g. `2026-12-06T12:00:00Z model=sir_flash_lite input_tokens=420 output_tokens=18 cache_read_tokens=100`
    const prompt = logCount(s, 'input[_ ]?tokens|prompt[_ ]?tokens|tokens_in');
    if (prompt.name) {
      const cacheRead = logCount(s, 'cache[_ ]?read[_ ]?(?:input[_ ]?)?tokens|cached[_ ]?tokens').n;
      // prompt_tokens holds the cached part (OpenAI's convention); input_tokens does not.
      const input = prompt.name === 'prompttokens' ? Math.max(0, prompt.n - cacheRead) : prompt.n;
      const output = logCount(s, 'output[_ ]?tokens|completion[_ ]?tokens|tokens_out').n;
      const thinking = logCount(s, 'thinking[_ ]?tokens|reasoning[_ ]?tokens').n;
      if (input + output + cacheRead + thinking > 0) {
        const model = /(?:model|response_model)\s*[:=]\s*["']?([A-Za-z0-9._:/-]+)["']?/i.exec(s)?.[1] ?? (/sir_flash_lite/i.test(s) ? 'sir_flash_lite' : 'agy-cli');
        const tsMatch = /\b(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}))\b/.exec(s)?.[1];
        const isPrecheck = /sir_flash_lite|agy_tool_safety|safety|precheck/i.test(s);
        records.push({
          sessionId: fallbackSession,
          ordinal: ordinal++,
          stepIndex: -1,
          ...(tsMatch || mtimeIso ? { time: tsMatch ?? mtimeIso } : {}),
          model,
          modelLabel: isPrecheck ? `Safety Precheck (${model})` : `${model} (agy CLI)`,
          provider: isPrecheck ? 'agy-precheck' : 'agy-cli',
          input,
          cacheRead,
          output: output || thinking,
          thinking,
          contextUsed: input + cacheRead,
          contextMax: 0,
          checkpointIndex: -1,
          retries: 0,
          source: isPrecheck ? 'precheck' : 'cli',
        });
      }
    }
  }
  return records;
}

async function walkFiles(dir: string, depth: number, out: string[]): Promise<void> {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES_PER_DIR) return;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (out.length >= MAX_FILES_PER_DIR) break;
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git' || e.name === 'cache') continue;
      await walkFiles(full, depth + 1, out);
    } else if (e.isFile() && isTokenFile(e.name)) {
      out.push(full);
    }
  }
}

/** Cached local CLI / precheck usage scanner. */
export class CliUsageCollector {
  private readonly cache = new Map<string, { key: string; records: GenerationRecord[] }>();

  constructor(private readonly opts: CliUsageOptions = {}) {}

  async collect(): Promise<CliUsageResult> {
    const dirs = this.opts.dirs ?? defaultCliUsageDirs(this.opts.home, this.opts.env);
    const files: string[] = [];
    for (const d of dirs) {
      if (existsSync(d)) await walkFiles(d, 0, files);
    }

    const seen = new Set(files);
    for (const k of this.cache.keys()) if (!seen.has(k)) this.cache.delete(k);

    const records: GenerationRecord[] = [];
    const sessionTimes = new Map<string, { latest?: string; calls: number; label: string }>();

    for (const f of files) {
      let key: string;
      let mtimeIso: string;
      try {
        const st = await stat(f);
        if (st.size === 0 || st.size > MAX_FILE_BYTES) continue;
        key = `${st.mtimeMs}:${st.size}`;
        mtimeIso = st.mtime.toISOString();
      } catch {
        continue;
      }
      let hit = this.cache.get(f);
      if (!hit || hit.key !== key) {
        const text = await readFile(f, 'utf8').catch(() => '');
        const parsed = parseCliUsageContent(text, f, mtimeIso);
        hit = { key, records: parsed };
        this.cache.set(f, hit);
      }
      for (const r of hit.records) {
        records.push(r);
        const cur = sessionTimes.get(r.sessionId) ?? { calls: 0, label: r.source === 'precheck' ? 'Safety Precheck' : 'agy CLI' };
        cur.calls++;
        if (r.time && (!cur.latest || r.time > cur.latest)) cur.latest = r.time;
        sessionTimes.set(r.sessionId, cur);
      }
    }

    const sessions: SessionSummary[] = [...sessionTimes.entries()].map(([id, info]) => ({
      id,
      title: `${info.label} · ${id.replace(/^cli:/, '').slice(0, 24)}`,
      status: 'cli',
      running: false,
      stepCount: info.calls,
      workspaces: ['agy-cli'],
      ...(info.latest ? { modifiedAt: info.latest } : {}),
    }));

    return { records, sessions, filesScanned: files.length };
  }
}
