import type { TelemetryService } from '../../core/telemetry-service.js';
import type { HostAdapter } from '../../host/adapter.js';
import type { HostPaths } from '../../host/paths.js';
import type { NativeRouteDeps } from '../../native/routes.js';
import type { AccountsResponse } from '../../shared/api.js';
import type { CliUsageCollector } from '../../telemetry/cli-usage.js';
import type { StoredSubagents } from '../../telemetry/subagents.js';
import type { AccountVault } from '../account-vault.js';
import type { AgentRules } from '../agent-rules.js';
import type { AgyQuota } from '../agy-quota.js';
import type { AiHelperService } from '../ai-client.js';
import type { AutoSwitch } from '../auto-switch.js';
import type { ShimResult } from '../cli-shims.js';
import type { ExplorerStores } from '../explorer-routes.js';
import type { ExternalSubagentManager } from '../external-agent.js';
import type { FontCatalog } from '../fonts.js';
import type { HostWatch } from '../host-check.js';
import type { Handler } from '../http.js';
import type { InstanceManager } from '../instances.js';
import type { Logger } from '../logger.js';
import type { NativeUpdater } from '../native-services.js';
import type { ProcessMeter } from '../perf.js';
import type { ProxyManager } from '../proxy.js';
import type { RouteServices } from '../services/index.js';
import type { SshRemoteService } from '../ssh-remote.js';
import type { SshSyncService } from '../ssh-sync.js';
import type { AccountBook } from '../store/accounts.js';
import type { ActionLog } from '../store/actions.js';
import type { CompatLog } from '../store/compat.js';
import type { PromptStore } from '../store/prompts.js';
import type { QuotaHistory } from '../store/quota-history.js';
import type { SettingsStore } from '../store/settings.js';
import type { UsageShare } from '../usage-share.js';

/** Filled in by createRoutes for the server's own timers. */
export interface RouteHooks {
  autoSwitch?: AutoSwitch;
  /** GET /api/accounts' body, for the tray. */
  accountsBody?: () => Promise<AccountsResponse>;
}

export interface RouteDeps {
  version: string;
  startedAt: string;
  paths: HostPaths;
  adapter: HostAdapter;
  telemetry: TelemetryService;
  /** Subagents the host no longer lists, whose calls usage still counts. */
  subagents: StoredSubagents;
  settings: SettingsStore;
  actions: ActionLog;
  log: Logger;
  /** Local record of quota readings; without it the quota page shows only the live reading. */
  quotaHistory?: QuotaHistory;
  /** Minutes between background quota readings (shown to the user). */
  quotaIntervalMin?: number;
  native?: Omit<NativeRouteDeps, 'sessions' | 'log'>;
  /** Session Explorer's index and notes; without them its routes are not registered. */
  explorer?: ExplorerStores;
  /** Prompt templates; without them the prompt routes are not registered. */
  prompts?: PromptStore;
  /** Accounts seen signed in to Antigravity; without it the account routes are not registered. */
  accounts?: AccountBook;
  /** Saved sign-ins for one-click switching (Windows; needs `native` for the restart). */
  vault?: AccountVault;
  /** This server's own file: the account switch on macOS and Linux runs it again for its switch step. */
  serverFile?: string;
  /** Saved accounts' quota through Antigravity's CLI (agy). */
  agy?: AgyQuota;
  /** Standalone global proxy manager; without it the proxy routes are not registered. */
  proxy?: ProxyManager;
  /** Filled in here for the server's timers: the low-quota check made with the switcher, and the accounts body the tray shows. */
  hooks?: RouteHooks;
  /** Copying a saved sign-in to an SSH host (needs `vault` and `accounts`). */
  ssh?: SshSyncService;
  /** Zero-install SSH remote sessions/usage collector and cross-device settings sync. */
  sshRemote?: SshRemoteService;
  /** Local `agy` CLI & safety-precheck usage collector. */
  cliUsage?: CliUsageCollector;
  /** Optional M6 AI helper service & external subagent runner. */
  ai?: AiHelperService;
  externalSubagents?: ExternalSubagentManager;
  /** Installed sidecars/hub folder (for generating the stable delegation MCP snippet). */
  hubDir?: string | null;
  /** The `zerog` command line and MCP launchers, once written (installed copy only). */
  cli?: () => ShimResult | null;
  /** Extra Antigravity instances (own --user-data-dir); without it the routes are not registered. */
  instances?: InstanceManager;
  /** Starts the system notifier (needs `native`). The server does; tests leave it off. */
  systemNotify?: boolean;
  /** Per-Antigravity-version record of the window parts the components found. */
  compat?: CompatLog;
  /** Notices an Antigravity update, checks it, and clears account switching on it. */
  hostWatch?: HostWatch;
  /** Multi-device usage through a shared folder; without it the share routes are not registered. */
  share?: UsageShare;
  /** CPU and memory samples of this process. */
  meter?: ProcessMeter;
  /** Installed fonts for the font picker; tests give their own folders. */
  fonts?: FontCatalog;
  /** Optional agent rules in the plugin's rules folder; without it the routes are not registered. */
  agentRules?: AgentRules;
  /** The update manager for Antigravity's window, once it exists. */
  updates?: () => NativeUpdater | null;
}

/** What every route module gets: the server's dependencies, the route table, and the shared services. */
export interface RouteContext {
  deps: RouteDeps;
  routes: Map<string, Handler>;
  services: RouteServices;
}
