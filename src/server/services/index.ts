import { AgentTracker } from '../../agents/tracker.js';
import type { TelemetryService } from '../../core/telemetry-service.js';
import type { HostAdapter } from '../../host/adapter.js';
import type { HostSnapshot, SessionSummary, WorkspaceResponse } from '../../shared/api.js';
import type { CliUsageCollector } from '../../telemetry/cli-usage.js';
import type { StoredSubagents } from '../../telemetry/subagents.js';
import type { Logger } from '../logger.js';
import { hostError, memo } from '../route-util.js';
import type { SshRemoteService } from '../ssh-remote.js';
import type { AccountBook } from '../store/accounts.js';
import type { QuotaHistory } from '../store/quota-history.js';
import type { SettingsStore } from '../store/settings.js';
import type { UsageShare } from '../usage-share.js';
import { ContextCache } from './context.js';
import { GitCache } from './git.js';
import { QuotaForecasts } from './quota.js';
import { UsageService } from './usage.js';
import { workspaceReader } from './workspace.js';

/** What the API's routes and Antigravity's window read through one shared set of caches. */
export interface RouteServices {
  tracker: AgentTracker;
  /** The host's connection, account, quota, models and sidecars, read at most every 5 s. */
  host: () => Promise<HostSnapshot>;
  /** The host's conversation list, read at most every 3 s; a host failure is thrown as it came. */
  sessions: () => Promise<SessionSummary[]>;
  /** The same list, with a host failure as the HTTP error to answer with. */
  loadSessions: () => Promise<SessionSummary[]>;
  /** A host call whose failure only leaves a part out: logged, and null. */
  settled: <T>(p: Promise<T>, scope: string) => Promise<T | null>;
  git: GitCache;
  forecasts: QuotaForecasts;
  contexts: ContextCache;
  usage: UsageService;
  workspace: (requested?: string) => Promise<WorkspaceResponse>;
}

export interface RouteServiceDeps {
  adapter: HostAdapter;
  telemetry: TelemetryService;
  subagents: StoredSubagents;
  settings: SettingsStore;
  log: Logger;
  quotaHistory?: QuotaHistory;
  accounts?: AccountBook;
  cliUsage?: CliUsageCollector;
  share?: UsageShare;
  sshRemote?: SshRemoteService;
}

/** Nothing is read here: every service reads on first use, so a partial set of dependencies (tests) is fine. */
export function createRouteServices(deps: RouteServiceDeps): RouteServices {
  const { adapter, telemetry, settings, log } = deps;
  const sessions = memo(3000, () => adapter.sessions());
  const loadSessions = async (): Promise<SessionSummary[]> => {
    try {
      return await sessions();
    } catch (error) {
      throw hostError(error);
    }
  };
  const settled = <T>(p: Promise<T>, scope: string): Promise<T | null> =>
    p.catch((error) => {
      log.warn('host', `${scope}: ${(error as Error).message}`);
      return null;
    });

  const host = memo(5000, async (): Promise<HostSnapshot> => {
    const connection = await adapter.connection();
    if (!connection.connected) {
      return { connection, account: null, auth: null, quota: null, models: [], sidecars: [], fetchedAt: new Date().toISOString() };
    }
    let accountFailed = false;
    const [account, auth, quota, models, sidecars] = await Promise.all([
      adapter.account().catch((error) => {
        accountFailed = true;
        log.warn('host', `account: ${(error as Error).message}`);
        return null;
      }),
      settled(adapter.authStatus(), 'auth'),
      settled(adapter.quota(), 'quota'),
      settled(adapter.models(), 'models'),
      settled(adapter.sidecars(), 'sidecars'),
    ]);
    // Every fresh reading the UI triggers also feeds the quota history and the account book.
    if (quota?.length) deps.quotaHistory?.record(quota, account?.email);
    // A failed account call is not a sign-out: only a clean "nobody signed in" counts as one.
    if (!accountFailed) deps.accounts?.observe({ connected: true, account, auth, quota });
    return { connection, account, auth, quota, models: models ?? [], sidecars: sidecars ?? [], fetchedAt: new Date().toISOString() };
  });

  const git = new GitCache();
  return {
    tracker: new AgentTracker(adapter),
    host,
    sessions,
    loadSessions,
    settled,
    git,
    forecasts: new QuotaForecasts({ history: () => deps.quotaHistory?.list() ?? [], lowAt: () => settings.get().quotaAlerts.lowAt }),
    contexts: new ContextCache(telemetry),
    usage: new UsageService({
      adapter,
      telemetry,
      subagents: deps.subagents,
      settings,
      log,
      sessions: loadSessions,
      ...(deps.cliUsage ? { cliUsage: deps.cliUsage } : {}),
      ...(deps.share ? { share: deps.share } : {}),
      ...(deps.sshRemote ? { sshRemote: deps.sshRemote } : {}),
      ...(deps.accounts ? { accounts: deps.accounts } : {}),
    }),
    workspace: workspaceReader({ sessions: loadSessions, git, log }),
  };
}
