import { hostEnums } from '../host/enums.js';
import type { GeneratorMetadata } from '../host/schemas.js';

/**
 * One model call, normalised. Token counts are official (from the host's
 * generator metadata); `time` is parsed from the transcript log.
 *
 * Semantics verified against Antigravity 2.38:
 * - `input` excludes cache reads, so the prompt size is input + cacheRead.
 * - `output` already includes `thinking` (output = thinking + response).
 */
export interface GenerationRecord {
  sessionId: string;
  ordinal: number;
  stepIndex: number;
  time?: string;
  model: string;
  modelLabel?: string;
  provider?: string;
  input: number;
  cacheRead: number;
  output: number;
  thinking: number;
  ttftMs?: number;
  streamMs?: number;
  contextUsed: number;
  contextMax: number;
  checkpointIndex: number;
  retries: number;
  /** Set only on calls read from another computer's usage file (see server/usage-share.ts). */
  device?: string;
  /** Account short hash another computer attributed the call to. */
  account?: string;
  /** Data source category (host chat model, local agy CLI, or safety precheck model). */
  source?: 'host' | 'cli' | 'precheck';
}

const round = (n: number | undefined) => (n === undefined ? undefined : Math.round(n));

/** The host's own model id (MODEL_PLACEHOLDER_M535, MODEL_…), which the generator metadata gives when it has no response model. */
const HOST_MODEL_ID = /^MODEL_[A-Z0-9_]+$/;

/**
 * Calls the host recorded under its own model id get the model name other
 * calls with the same display name were recorded under, so they are priced
 * by the same rule and counted as the same model. An id no other call names
 * stays as it is. Returns `records` itself when nothing changes.
 */
export function unifyModelIds(records: GenerationRecord[]): GenerationRecord[] {
  if (!records.some((r) => HOST_MODEL_ID.test(r.model))) return records;
  const named = new Map<string, Map<string, number>>();
  for (const r of records) {
    if (!r.modelLabel || HOST_MODEL_ID.test(r.model)) continue;
    const counts = named.get(r.modelLabel) ?? new Map<string, number>();
    counts.set(r.model, (counts.get(r.model) ?? 0) + 1);
    named.set(r.modelLabel, counts);
  }
  const nameFor = (label: string): string | undefined => {
    let best: [string, number] | undefined;
    for (const entry of named.get(label) ?? []) if (!best || entry[1] > best[1]) best = entry;
    return best?.[0];
  };
  let changed = false;
  const out = records.map((r) => {
    const name = HOST_MODEL_ID.test(r.model) && r.modelLabel ? nameFor(r.modelLabel) : undefined;
    if (!name) return r;
    changed = true;
    return { ...r, model: name };
  });
  return changed ? out : records;
}

function toInt(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.round(v);
  if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
  return 0;
}

export function normaliseGenerations(
  sessionId: string,
  metadata: GeneratorMetadata,
  stepTimes: ReadonlyMap<number, string>,
): GenerationRecord[] {
  const out: GenerationRecord[] = [];
  let seq = 0;
  (metadata.generatorMetadata ?? []).forEach((g) => {
    const stepIndex = g.stepIndices?.[0] ?? -1;
    const cm = g.chatModel;
    if (cm?.usage) {
      const ctx = cm.chatStartMetadata?.contextWindowMetadata;
      const model = cm.responseModel || cm.usage.model || 'unknown';
      const isPrecheck = /sir_flash_lite|tool_safety|safety_check/i.test(`${model} ${cm.modelDisplayName ?? ''}`);
      out.push({
        sessionId,
        ordinal: seq++,
        stepIndex,
        time: stepTimes.get(stepIndex),
        model,
        modelLabel: cm.modelDisplayName,
        provider: cm.usage.apiProvider === undefined ? undefined : hostEnums.note('apiProvider', cm.usage.apiProvider),
        input: cm.usage.inputTokens,
        cacheRead: cm.usage.cacheReadTokens,
        output: cm.usage.outputTokens,
        thinking: cm.usage.thinkingOutputTokens,
        ttftMs: round(cm.timeToFirstToken),
        streamMs: round(cm.streamingDuration),
        contextUsed: ctx?.estimatedTokensUsed ?? 0,
        contextMax: ctx?.maxContextTokens ?? 0,
        checkpointIndex: cm.chatStartMetadata?.checkpointIndex ?? -1,
        retries: Math.max(0, (cm.retryInfos?.length ?? 1) - 1),
        ...(isPrecheck ? { source: 'precheck' } : {}),
      });
      return;
    }

    // Auxiliary / safety precheck model entries preserved via loose schema (e.g. safetyCheckModel, toolSafetyModel, fastModel)
    const raw = g as Record<string, unknown>;
    for (const [key, val] of Object.entries(raw)) {
      if (key === 'stepIndices' || key === 'chatModel' || !val || typeof val !== 'object') continue;
      const obj = val as Record<string, unknown>;
      const u = (key === 'usage' ? obj : obj.usage && typeof obj.usage === 'object' ? (obj.usage as Record<string, unknown>) : null);
      if (!u) continue;
      const input = toInt(u.inputTokens ?? u.input_tokens);
      const cacheRead = toInt(u.cacheReadTokens ?? u.cache_read_tokens);
      const output = toInt(u.outputTokens ?? u.output_tokens);
      const thinking = toInt(u.thinkingOutputTokens ?? u.thinking_tokens);
      if (input + cacheRead + output + thinking <= 0) continue;
      const model = String(obj.responseModel ?? u.model ?? key);
      const isPrecheck = /safety|precheck|sir_flash_lite|guard|review/i.test(`${key} ${model}`);
      out.push({
        sessionId,
        ordinal: seq++,
        stepIndex,
        time: stepTimes.get(stepIndex),
        model,
        modelLabel: typeof obj.modelDisplayName === 'string' && obj.modelDisplayName ? obj.modelDisplayName : isPrecheck ? `Safety Precheck (${model})` : model,
        provider: isPrecheck ? 'agy-precheck' : typeof u.apiProvider === 'string' ? hostEnums.note('apiProvider', u.apiProvider) : undefined,
        input,
        cacheRead,
        output: output || thinking,
        thinking,
        contextUsed: input + cacheRead,
        contextMax: 0,
        checkpointIndex: -1,
        retries: 0,
        source: isPrecheck ? 'precheck' : 'host',
      });
    }
  });
  return unifyModelIds(out);
}
