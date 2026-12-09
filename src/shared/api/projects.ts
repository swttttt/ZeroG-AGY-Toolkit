import type { DataTier } from './host.js';
import type { GitStatus, WorkspaceSummary } from './workspace.js';

// ── Projects ─────────────────────────────────────────────────────────────

export interface ProjectCommit {
  /** The repository inside a container folder the commit belongs to. */
  repo?: string;
  hash: string;
  time: string;
  subject: string;
  added: number;
  removed: number;
  files: number;
}

/** One project over the report window. Tokens and cost come from the conversations' own call logs. */
export interface ProjectStats {
  days: number;
  sessions: number;
  calls: number;
  input: number;
  cache: number;
  output: number;
  /** Estimated from the price table; absent when no call could be priced. */
  cost?: number;
  /** Some calls used a model without a price. */
  unpriced: boolean;
  activeDays: number;
  /** Git figures, absent when the folder is not a readable repository. */
  commits?: number;
  added?: number;
  removed?: number;
}

export interface ProjectSession {
  id: string;
  title: string;
  running: boolean;
  status: string;
  steps: number;
  lastActiveAt?: string;
  /** Tokens of the calls made inside the window. */
  tokens: number;
  calls: number;
}

export interface ProjectDay {
  day: string;
  tokens: number;
  sessions: { id: string; title: string; tokens: number }[];
  commits: ProjectCommit[];
}

export interface ProjectsResponse {
  projects: WorkspaceSummary[];
  fetchedAt: string;
}

export interface ProjectDetail {
  project: WorkspaceSummary & { exists: boolean; nameOnly?: boolean };
  git: GitStatus | null;
  gitError?: 'not-installed' | 'not-repo' | 'timeout' | 'failed';
  /** Whose commits the figures count: the repository's configured author, or everyone when none is set ('mixed' across several repositories). */
  commitsBy?: 'you' | 'all' | 'mixed';
  /** When the folder is not a repository itself: the repositories directly inside it. */
  repos?: { name: string; branch?: string; detached?: boolean; changes: number; error?: 'not-installed' | 'not-repo' | 'timeout' | 'failed' }[];
  stats: ProjectStats;
  sessions: ProjectSession[];
  timeline: ProjectDay[];
  fetchedAt: string;
}

export type AttentionSeverity = 'critical' | 'warn' | 'notice' | 'info';

/** Something on the Dashboard worth the user's attention right now. */
export interface AttentionItem {
  id: string;
  severity: AttentionSeverity;
  key: string;
  params: Record<string, string | number>;
  /** UI route that resolves it, e.g. "#/tasks". */
  href?: string;
  tier: DataTier;
}

export interface AttentionResponse {
  items: AttentionItem[];
  /** Checks that could not run (host offline, a read failed). */
  skipped: string[];
  generatedAt: string;
}
