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

export function normaliseGenerations(
  sessionId: string,
  metadata: GeneratorMetadata,
  stepTimes: ReadonlyMap<number, string>,
): GenerationRecord[] {
  const out: GenerationRecord[] = [];
  (metadata.generatorMetadata ?? []).forEach((g, ordinal) => {
    const cm = g.chatModel;
    if (!cm?.usage) return; // not a chat-model generation
    const stepIndex = g.stepIndices?.[0] ?? -1;
    const ctx = cm.chatStartMetadata?.contextWindowMetadata;
    out.push({
      sessionId,
      ordinal,
      stepIndex,
      time: stepTimes.get(stepIndex),
      model: cm.responseModel || cm.usage.model || 'unknown',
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
    });
  });
  return unifyModelIds(out);
}
