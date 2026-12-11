import { dirname, join } from 'node:path';
import { baseName, isAbsolutePath, isDirectory } from '../core/git.js';
import { registerNativeRoutes } from '../native/routes.js';
import { registerAgentRuleRoutes } from './agent-rules.js';
import { AiHelperService } from './ai-client.js';
import { createAiHelpers, registerAiRoutes } from './ai-routes.js';
import { registerExplorerRoutes } from './explorer-routes.js';
import { ExternalSubagentManager } from './external-agent.js';
import type { Handler } from './http.js';
import { registerInstanceRoutes } from './instance-routes.js';
import { CliModelDiscovery } from './model-discovery.js';
import { createNativeServices } from './native-services.js';
import { SystemNotifier } from './notifier.js';
import { registerPromptRoutes } from './prompt-routes.js';
import { registerProxyRoutes } from './proxy-routes.js';
import { registerAccountArea } from './routes/accounts.js';
import { registerAgentRoutes } from './routes/agents.js';
import { registerContextRoutes } from './routes/context.js';
import { registerDiagnosticsRoutes } from './routes/diagnostics.js';
import { registerExtensionRoutes } from './routes/extensions.js';
import { registerHostRoutes } from './routes/host.js';
import { registerQuotaRoutes } from './routes/quota.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerShareRoutes } from './routes/share.js';
import type { RouteContext, RouteDeps } from './routes/types.js';
import { registerUsageRoutes } from './routes/usage.js';
import { registerWorkspaceRoutes } from './routes/workspace.js';
import { createRouteServices } from './services/index.js';

export { scrubHome } from './routes/diagnostics.js';
export type { RouteDeps, RouteHooks } from './routes/types.js';

/**
 * The API's route table. Each area registers its own routes (src/server/routes/ and the
 * *-routes.ts files) over one set of shared services (src/server/services/), which Antigravity's
 * window reads through as well, so a page and the window never read the same thing twice.
 */
export function createRoutes(deps: RouteDeps): Map<string, Handler> {
  const { adapter, telemetry, settings, log } = deps;
  const routes = new Map<string, Handler>();
  const services = createRouteServices(deps);
  const ctx: RouteContext = { deps, routes, services };
  const { loadSessions, git } = services;
  // One AI helper service (and translation cache) for the AI routes and Antigravity's window.
  const ai = deps.ai ?? new AiHelperService();

  registerHostRoutes(ctx);
  registerUsageRoutes(ctx);
  registerContextRoutes(ctx);
  registerWorkspaceRoutes(ctx);
  registerQuotaRoutes(ctx);
  registerAgentRoutes(ctx);

  if (deps.native) registerNativeRoutes(routes, { ...deps.native, sessions: loadSessions, log });
  if (deps.accounts) registerAccountArea(ctx, deps.accounts);
  if (deps.prompts) {
    const native = deps.native;
    registerPromptRoutes(routes, {
      store: deps.prompts,
      sessions: loadSessions,
      settings: () => settings.get(),
      index: deps.explorer?.index,
      ...(native ? { insert: (text: string) => native.bridge.insertText(text) } : {}),
      branchOf: async (path) => (isAbsolutePath(path) && (await isDirectory(path)) ? (await git.status(path)).branch : undefined),
    });
  }
  if (deps.instances) registerInstanceRoutes(routes, { manager: deps.instances });
  if (deps.proxy) registerProxyRoutes(routes, deps.proxy);
  if (deps.agentRules) registerAgentRuleRoutes(routes, { rules: deps.agentRules, settings: () => settings.get() });
  if (deps.explorer) registerExplorerRoutes(routes, { ...deps.explorer, version: deps.version, paths: deps.paths, adapter, telemetry, settings, actions: deps.actions, log, sessions: loadSessions });
  // The components ZeroG adds to Antigravity's window use the same data, caches and checks as these routes.
  deps.native?.bridge.setServices(
    createNativeServices({
      paths: deps.paths,
      adapter,
      telemetry,
      settings,
      tracker: services.tracker,
      log,
      routes,
      host: services.host,
      sessions: loadSessions,
      workspacePath: (list, raw) => {
        if (isAbsolutePath(raw)) return raw;
        const match = list.map((s) => s.workspaces[0]).find((p) => p && isAbsolutePath(p) && baseName(p).toLowerCase() === raw.toLowerCase());
        return match ?? raw;
      },
      meta: deps.explorer?.meta,
      index: deps.explorer?.index,
      quotaHistory: deps.quotaHistory,
      updates: deps.updates,
      ai: createAiHelpers(settings, ai),
      git,
      forecasts: services.forecasts,
      contexts: services.contexts,
    }),
  );
  if (deps.native && deps.systemNotify) {
    const bridge = deps.native.bridge;
    new SystemNotifier({
      settings: () => settings.get(),
      host: services.host,
      sessions: loadSessions,
      context: async (s) => {
        const report = await services.contexts.report(s, 5000);
        return report ? { utilization: report.utilization } : null;
      },
      deliver: (notices) => bridge.notify(notices),
      log,
    }).start();
  }

  registerSettingsRoutes(ctx);
  if (deps.share) registerShareRoutes(ctx, deps.share);
  registerDiagnosticsRoutes(ctx);

  registerAiRoutes(routes, {
    settings,
    ai,
    subagents: deps.externalSubagents ?? new ExternalSubagentManager({ log }),
    modelDiscovery: new CliModelDiscovery({
      log,
      hostModels: async () => {
        if (typeof adapter.models !== 'function') return [];
        const list = await adapter.models().catch(() => []);
        return list.map((m) => ({ id: m.id, label: m.label, provider: m.provider }));
      },
    }),
    delegationMcpConfig: () => {
      const hub = deps.hubDir ?? (deps.serverFile ? dirname(dirname(dirname(deps.serverFile))) : null);
      if (!hub) return null;
      return {
        mcpServers: {
          'zerog-delegation': {
            command: process.execPath,
            args: [join(hub, 'mcp-delegation.mjs')],
            ...(process.env.ELECTRON_RUN_AS_NODE === '1' ? { env: { ELECTRON_RUN_AS_NODE: '1' } } : {}),
          },
        },
      };
    },
  });

  registerExtensionRoutes(ctx);
  return routes;
}
