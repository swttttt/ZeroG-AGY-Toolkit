// Context window: composition, compaction and advice.
import type { DataTier, SessionSummary } from './host.js';
import type { ContextRunway } from './window.js';

export interface ContextGroup {
  name: string;
  type: string;
  tokens: number;
  children: { name: string; tokens: number }[];
}

export interface ContextPoint {
  index: number;
  stepIndex: number;
  time?: string;
  used: number;
  max: number;
  /** Share of this call's prompt served from the cache (official usage). */
  cacheHit?: number;
}

/**
 * What the conversation part of the context is made of. Each message in the
 * host's breakdown is tied to a step; the step's own type says which part it is.
 */
export type ContextPart = 'user' | 'assistant' | 'files' | 'tools' | 'system' | 'checkpoint' | 'other';

export interface ContextCompaction {
  index: number;
  stepIndex: number;
  time?: string;
  checkpoint: number;
  before: number;
  after: number;
}

export type ContextSeverity = 'ok' | 'notice' | 'warn' | 'critical';

export interface ContextAdvice {
  id: string;
  severity: ContextSeverity;
  /** i18n key + params; the UI renders the text in the selected language. */
  key: string;
  params?: Record<string, string | number>;
}

export interface ContextReport {
  session: SessionSummary;
  model?: string;
  used: number;
  max: number;
  utilization: number;
  groups: ContextGroup[];
  series: ContextPoint[];
  heaviestMessages: { name: string; tokens: number; stepIndex?: number; part?: ContextPart; tool?: string; target?: string }[];
  /** Tokens per part; `attributed` is false when the steps could not be read and tool output stays in "other". */
  composition?: { parts: Record<ContextPart, number>; attributed: boolean };
  cache: { overall?: number; recent?: number };
  /** Compactions found in this conversation, oldest first. */
  compactions: ContextCompaction[];
  /** Same as compactions.length (kept for older UI code). */
  checkpoints: number;
  generations: number;
  avgGrowthPerCall: number;
  callsUntilFull?: number;
  /** Turns left, from the conversation's own turns; absent when its turns could not be read. */
  runway?: ContextRunway;
  health: { score: number; severity: ContextSeverity };
  advice: ContextAdvice[];
  source: DataTier;
  generatedAt: string;
}
