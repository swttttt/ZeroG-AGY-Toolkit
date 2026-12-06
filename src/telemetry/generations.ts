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
      provider: cm.usage.apiProvider?.replace(/^API_PROVIDER_/, ''),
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
  return out;
}
