// ── Workspace & attention (Dashboard) ─────────────────────────────────────

/** Read from the local `git` CLI (read-only). */
export interface GitStatus {
  branch?: string;
  detached: boolean;
  upstream?: string;
  ahead?: number;
  behind?: number;
  staged: number;
  unstaged: number;
  untracked: number;
  conflicts: number;
  /** Lines added / removed in the working tree and index against HEAD. */
  added: number;
  removed: number;
  lastCommit?: { hash: string; subject: string; time: string };
}

export interface WorkspaceSummary {
  path: string;
  name: string;
  sessions: number;
  running: number;
  lastActiveAt?: string;
}

export interface WorkspaceResponse {
  /** The running conversation's workspace, else the most recent one. */
  current?: WorkspaceSummary & {
    exists: boolean;
    /** Antigravity only gave the workspace's name, not its folder. */
    nameOnly?: boolean;
    /** When the folder is not a repository: repositories directly inside it. */
    childRepos?: string[];
    git: GitStatus | null;
    gitError?: 'not-installed' | 'not-repo' | 'timeout' | 'failed';
    gitErrorDetail?: string;
  };
  recent: WorkspaceSummary[];
  fetchedAt: string;
}
