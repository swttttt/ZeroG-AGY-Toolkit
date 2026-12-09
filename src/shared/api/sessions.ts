import type { ToolKind } from './agents.js';
import type { DataTier, SessionSummary } from './host.js';

// ── Session Explorer ──────────────────────────────────────────────────────

/** Antigravity's own marks on a conversation (its annotations). */
export interface SessionMarks {
  starred: boolean;
  pinned: boolean;
  archived: boolean;
  /** Last time the conversation was opened in Antigravity. */
  viewedAt?: string;
  /** Tags set inside Antigravity (read-only in ZeroG). */
  nativeTags: string[];
}

export interface SessionGroup {
  id: string;
  name: string;
  /** Categorical series slot, 1..8. */
  color: number;
}

export interface ExplorerSession extends SessionSummary {
  marks: SessionMarks;
  /** ZeroG tags (stored by ZeroG only). */
  tags: string[];
  groupId?: string;
  /** Last time it was opened in ZeroG. */
  visitedAt?: string;
  /** Models seen in this conversation's calls (local records). */
  models: string[];
  indexed: boolean;
  /** Step of the parent conversation this branch was made at (branches made in ZeroG). */
  forkStep?: number;
}

export interface IndexStatus {
  enabled: boolean;
  sessions: number;
  indexed: number;
  /** Changed since they were indexed. */
  stale: number;
  building: boolean;
  updatedAt?: string;
  bytes: number;
  error?: string;
}

export interface ExplorerResponse {
  sessions: ExplorerSession[];
  groups: SessionGroup[];
  /** Every ZeroG tag in use, most used first. */
  tags: string[];
  index: IndexStatus;
  /** What the host supports, checked against its answers. */
  capabilities: { nativeMarks: boolean; fork: boolean; markdown: boolean };
  fetchedAt: string;
}

export type FindKind = 'message' | 'reply' | 'command' | 'path' | 'code';

export interface FindHit {
  sessionId: string;
  title: string;
  kind: FindKind;
  step: number;
  at?: string;
  /** Excerpt around the first match; `ranges` are match offsets inside it. */
  text: string;
  ranges: [number, number][];
  /** Language of a code block, or read/edit/search for a path. */
  extra?: string;
}

export interface FindResponse {
  query: string;
  hits: FindHit[];
  total: number;
  truncated: boolean;
  index: IndexStatus;
}

export interface SessionTurn {
  index: number;
  step: number;
  endStep: number;
  at?: string;
  prompt: string;
  reply?: string;
  steps: number;
  tools: Partial<Record<ToolKind, number>>;
  durationMs?: number;
}

export interface TurnsResponse {
  sessionId: string;
  turns: SessionTurn[];
  source: DataTier;
}

export interface SessionMetaPatch {
  ids: string[];
  starred?: boolean;
  pinned?: boolean;
  archived?: boolean;
  addTags?: string[];
  removeTags?: string[];
  /** null removes the conversation from its group. */
  groupId?: string | null;
  /** Archiving hides conversations in Antigravity: the UI sends this only after the user confirmed. */
  confirm?: boolean;
}

export interface MetaPatchResult {
  updated: string[];
  failed: { id: string; error: string }[];
}

export interface ForkResult {
  newId: string;
  step: number;
  workspace?: string;
  warnings: string[];
}
