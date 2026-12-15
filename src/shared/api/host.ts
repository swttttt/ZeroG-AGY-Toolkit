// Antigravity as ZeroG sees it: the connection, the signed-in account, models, sessions and search.

/** Where a number came from. Shown next to every metric in the UI. */
export type DataTier = 'official' | 'parsed' | 'estimated';

export type ConnectionSource = 'sidecar-env' | 'daemon-file' | 'none';

export interface HostConnection {
  connected: boolean;
  source: ConnectionSource;
  lsVersion?: string;
  /** Machine-readable reason when not connected. */
  error?: 'not-found' | 'unreachable' | 'timeout' | 'incompatible' | 'unknown';
  errorDetail?: string;
  checkedAt: string;
}

export interface MetaResponse {
  name: 'ZeroG-AGY-Toolkit';
  version: string;
  mode: 'sidecar' | 'standalone';
  platform: string;
  nodeVersion: string;
  dataDir: string;
  appDataDir: string;
  host: HostConnection;
  startedAt: string;
}

export interface Account {
  name: string;
  email: string;
  planName?: string;
  tierName?: string;
  tierId?: string;
  /** e.g. TEAMS_TIER_PRO, as the host names it. */
  teamsTier?: string;
  avatarDataUrl?: string;
  /** What the plan allows, as the host reports it. */
  features?: AccountFeatures;
}

export interface AccountFeatures {
  webSearch?: boolean;
  browser?: boolean;
  background?: boolean;
  mcp?: boolean;
  autoRunCommands?: boolean;
  knowledgeBase?: boolean;
}

/** From the host's GetAuthStatus: whether its Google sign-in is still valid. */
export interface AuthStatus {
  valid: boolean;
  scopes: number;
}

export interface QuotaBucket {
  id: string;
  label: string;
  /** "5h", "weekly", or whatever the host reports. */
  window: string;
  /** 0..1 — the host only reports a fraction, never absolute numbers. */
  remainingFraction: number;
  resetTime?: string;
}

export interface QuotaGroup {
  name: string;
  description?: string;
  buckets: QuotaBucket[];
}

export interface ModelInfo {
  id: string;
  label: string;
  provider?: string;
  maxContextTokens?: number;
  maxOutputTokens?: number;
  supportsThinking?: boolean;
  supportsImages?: boolean;
  recommended?: boolean;
  remainingFraction?: number;
  resetTime?: string;
}

export interface SidecarInfo {
  id: string;
  name: string;
  status: string;
  running: boolean;
  bundled: boolean;
  startedAt?: string;
}

export interface HostSnapshot {
  connection: HostConnection;
  account: Account | null;
  auth?: AuthStatus | null;
  quota: QuotaGroup[] | null;
  models: ModelInfo[];
  sidecars: SidecarInfo[];
  fetchedAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  status: string;
  running: boolean;
  stepCount: number;
  createdAt?: string;
  modifiedAt?: string;
  lastUserInputAt?: string;
  workspaces: string[];
  projectId?: string;
  /**
   * Root conversation when another agent started this one (loaded conversations only): the
   * host's root link, or its parent link when the root link names no other conversation.
   */
  rootId?: string;
  /**
   * Antigravity keeps this conversation out of its own list (loaded conversations only): another
   * one started it (a subagent, a swarm worker, a side question), or it is a battle-mode fork or
   * marked hidden. Absent when listed.
   */
  hidden?: boolean;
  /** Conversation this one was forked from (loaded conversations only). */
  forkParentId?: string;
}

export interface SessionsResponse {
  sessions: SessionSummary[];
  source: DataTier;
  fetchedAt: string;
}

export interface SearchHit {
  id: string;
  title: string;
  workspace?: string;
  snippet?: string;
  /** Step the full-text match came from, when the host reports one. */
  matchedStepIndex?: number;
  matchSource?: 'user' | 'agent' | 'title' | 'other';
  modifiedAt?: string;
}

export interface SearchResponse {
  query: string;
  hits: SearchHit[];
  source: DataTier;
}
