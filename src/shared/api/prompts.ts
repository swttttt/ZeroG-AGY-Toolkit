// ── Prompt library ──────────────────────────────────────────────────────

export const PROMPT_SCENES = ['frontend', 'backend', 'uiux', 'bugfix', 'review', 'performance', 'security', 'refactor', 'testing', 'docs'] as const;

export type PromptScene = (typeof PROMPT_SCENES)[number];

/** Variables ZeroG fills in itself, from the conversation or the project. */
export const PROMPT_AUTO_VARIABLES = ['project', 'branch', 'date'] as const;

export interface PromptTemplate {
  id: string;
  title: string;
  body: string;
  scene?: PromptScene;
  /** Folder of the project this template belongs to; absent = every project. */
  project?: string;
  /** Shipped with ZeroG: cannot be edited or deleted, only copied. */
  builtin: boolean;
  favorite: boolean;
  uses: number;
  lastUsedAt?: string;
  updatedAt?: string;
  /** `{{name}}` placeholders in the body, in order, without repeats. */
  variables: string[];
}

export interface PromptsResponse {
  templates: PromptTemplate[];
  /** Projects a template can belong to: folders Antigravity reported. */
  projects: { path: string; name: string }[];
  /** Values for the automatic variables, from the most recent conversation. */
  context: { project?: string; projectPath?: string; branch?: string };
}

export interface PromptSaveRequest {
  id?: string;
  title: string;
  body: string;
  scene?: PromptScene | null;
  project?: string | null;
}

/** A prompt the user wrote in a past conversation (from the session index). */
export interface PromptHistoryItem {
  text: string;
  sessionId: string;
  title: string;
  at?: string;
  /** How many times the same text was sent. */
  count: number;
}

export interface PromptHistoryResponse {
  items: PromptHistoryItem[];
  total: number;
  /** The session index is off, so there is nothing to search. */
  indexOff: boolean;
  /** Conversations read so far, out of all of them. */
  indexed: number;
  sessions: number;
}

export interface PromptInsertResult {
  inserted: boolean;
  /** no-window: ZeroG is not attached to an Antigravity window; off: in-window components are off; no-input: no input box on screen. */
  reason?: 'no-window' | 'off' | 'no-input' | 'failed';
}
