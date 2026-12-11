import type { AgentTracker } from '../../agents/tracker.js';
import type { TelemetryService } from '../../core/telemetry-service.js';
import type { HostAdapter } from '../../host/adapter.js';
import type { HostPaths } from '../../host/paths.js';
import type { HostSnapshot, NativeUpdate, SessionSummary } from '../../shared/api.js';
import type { AiHelpers } from '../ai-routes.js';
import type { Handler } from '../http.js';
import type { Logger } from '../logger.js';
import type { ContextCache } from '../services/context.js';
import type { GitCache } from '../services/git.js';
import type { QuotaForecasts } from '../services/quota.js';
import type { QuotaHistory } from '../store/quota-history.js';
import type { SessionIndex } from '../store/session-index.js';
import type { SessionMeta } from '../store/session-meta.js';
import type { SettingsStore } from '../store/settings.js';
import type { ApiRoutes } from './api.js';

export interface NativeServiceDeps {
  paths: HostPaths;
  adapter: HostAdapter;
  telemetry: TelemetryService;
  settings: SettingsStore;
  tracker: AgentTracker;
  log: Logger;
  routes: Map<string, Handler>;
  host: () => Promise<HostSnapshot>;
  sessions: () => Promise<SessionSummary[]>;
  /** Folder for a workspace name, as the Workspace page resolves it. */
  workspacePath: (list: readonly SessionSummary[], raw: string) => string;
  meta?: SessionMeta;
  index?: SessionIndex;
  /** Recorded quota readings, for the pace and forecast beside each bucket. */
  quotaHistory?: QuotaHistory;
  /** Where exports go when the user has no Downloads folder; tests point it elsewhere. */
  downloadsDir?: string;
  /** Shows a file in the system's file manager; tests replace it so nothing opens. */
  reveal?: (path: string) => Promise<'ok' | 'missing'>;
  /** Opens a file in the system's default application; tests replace it so nothing opens. */
  /** 'revealed': opening would have run it, so it was shown in its folder instead. */
  openFile?: (path: string) => Promise<'ok' | 'revealed' | 'missing'>;
  /** Writes text to the OS clipboard as a fallback; tests replace it so nothing touches the host clipboard. */
  clipboard?: (text: string) => Promise<boolean>;
  /** Opens a local folder as a project in Antigravity; tests replace it so nothing spawns. */
  openProject?: (dir: string) => Promise<boolean>;
  /** The update manager, once it exists; without it the window shows no updates. */
  updates?: () => NativeUpdater | null;
  /** The AI helpers the routes use as well; without them the window's AI requests are "not available". */
  ai?: AiHelpers;
  /** The API's own caches, so the window and the pages read a repository, a forecast or a conversation once; tests may leave them out. */
  git?: GitCache;
  forecasts?: QuotaForecasts;
  contexts?: ContextCache;
}

/** What Antigravity's window may do with ZeroG's updates: see them, install now, put off, skip. */
export interface NativeUpdater {
  forWindow(): NativeUpdate | null;
  updateNow(): Promise<unknown>;
  later(version: string): unknown;
  skip(version: string): unknown;
}

/** What the window's services share: their dependencies, the API's caches, the routes some requests go through, and one lookup. */
export interface NativeContext {
  deps: NativeServiceDeps;
  git: GitCache;
  forecasts: QuotaForecasts;
  contexts: ContextCache;
  api: ApiRoutes;
  /** The folder of the conversation's first workspace, where it is a folder on this computer; otherwise null. */
  workspaceOf(id: string): Promise<string | null>;
}
