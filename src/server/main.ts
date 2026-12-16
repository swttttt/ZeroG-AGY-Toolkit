import { createAccountVault } from './account-vault.js';
import { createSecretKeyStore } from './settings-key.js';
import { runSwapCli } from './vault-posix.js';
import { AgyQuota } from './agy-quota.js';
import { desktopReader } from './desktop-quota.js';
import { installShims, type ShimResult } from './cli-shims.js';
import { createLocalToken, removeEndpoint, writeEndpoint } from './endpoint-file.js';
import { AiHelperService } from './ai-client.js';
import { ExternalSubagentManager } from './external-agent.js';
import { SshSync } from './ssh-sync.js';
import { SshRemoteService } from './ssh-remote.js';
import { CliUsageCollector } from '../telemetry/cli-usage.js';
import { InstanceManager } from './instances.js';
import { TRAY_DIR, TrayManager } from '../tray/manager.js';
import { buildTrayState } from '../tray/state.js';
import { trayLabels, trayWindowNames } from '../tray/labels.js';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HostAdapter } from '../host/adapter.js';
import { resolvePaths } from '../host/paths.js';
import { TelemetryService } from '../core/telemetry-service.js';
import { StoredSubagents } from '../telemetry/subagents.js';
import { NativeBridge } from '../native/bridge.js';
import { CustomDictionary } from '../native/custom-dict.js';
import { AutoShortcuts, LaunchFlagsUpkeep, MacAutoRelaunch } from '../native/auto.js';
import { DEBUG_FLAG, findAntigravityExe, LinuxLauncher, MacLauncher, ShortcutManager } from '../native/launch.js';
import { ProxyManager } from './proxy.js';
import type { NativeAction, QuotaGroup } from '../shared/api.js';
import { findHostPreload, startServer } from './http.js';
import { createLogger } from './logger.js';
import { createRoutes, type RouteHooks } from './routes.js';
import { AccountBook } from './store/accounts.js';
import { ActionLog } from './store/actions.js';
import { QuotaHistory } from './store/quota-history.js';
import { SessionIndex } from './store/session-index.js';
import { SessionMeta } from './store/session-meta.js';
import { PromptStore } from './store/prompts.js';
import { sweepTempFiles } from './store/atomic.js';
import { shutDown } from './shutdown.js';
import { listAll } from './explorer-routes.js';
import { SettingsStore } from './store/settings.js';
import { systemLocale } from '../platform/system-locale.js';
import { FALLBACK_LOCALE } from '../shared/locale.js';
import { startFxAuto } from './fx.js';
import { UsageShare } from './usage-share.js';
import { accountTimeline } from '../core/usage-requests.js';
import { CompatLog } from './store/compat.js';
import { HostWatch } from './host-check.js';
import { rpcHealth } from '../host/ls-client.js';
import { ProcessMeter } from './perf.js';
import { AgentRules, resolvePluginDir, wantedRules } from './agent-rules.js';
import { createPlatformAdapter } from '../platform/adapter.js';
import { UpdateHistory } from '../update/history.js';
import { UpdateManager } from '../update/manager.js';
import { registerUpdateRoutes } from '../update/routes.js';
import { isRepoSlug } from '../update/github.js';
import { legacyWindow, retireAtStart } from '../installer/legacy.js';

declare const __ZEROG_VERSION__: string;
declare const __ZEROG_UPDATE_REPO__: string;
declare const __ZEROG_UPDATE_PUBKEY__: string;

const VERSION = typeof __ZEROG_VERSION__ === 'string' ? __ZEROG_VERSION__ : '0.0.0-dev';
/** The official repository updates come from, fixed at build time (package.json "repository"). */
const UPDATE_REPO = typeof __ZEROG_UPDATE_REPO__ === 'string' && isRepoSlug(__ZEROG_UPDATE_REPO__) ? __ZEROG_UPDATE_REPO__ : null;
/** Ed25519 public key releases are signed with; empty when this build does not check signatures. */
const UPDATE_PUBKEY = typeof __ZEROG_UPDATE_PUBKEY__ === 'string' && __ZEROG_UPDATE_PUBKEY__.includes('BEGIN PUBLIC KEY') ? __ZEROG_UPDATE_PUBKEY__ : null;
/** Background quota readings while Antigravity runs, so pace and forecasts don't depend on the panel being open. */
const INDEX_INTERVAL_MS = 10 * 60_000;
const QUOTA_INTERVAL_MS = 5 * 60_000;

async function main(): Promise<void> {
  const env = process.env;
  const log = createLogger(env.ZEROG_LOG_LEVEL === 'debug' ? 'debug' : 'info');
  // Node ends the process on a promise rejection nobody handles. Every background job here
  // catches its own errors; this is the net for one that slips through (a failed write in a
  // timer, say), so it costs a log line instead of the whole service.
  process.on('unhandledRejection', (reason) => {
    log.error('server', `unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`);
  });
  const paths = resolvePaths(env);
  const hostPort = Number(env.ANTIGRAVITY_SIDECAR_WEB_PORT);
  const port = Number.isInteger(hostPort) && hostPort > 0 ? hostPort : Number(env.ZEROG_PORT || 47810);
  const here = dirname(fileURLToPath(import.meta.url));
  const uiDir = env.ZEROG_UI_DIR || join(here, 'ui');
  // Set by the boot loader (sidecars/hub/main.mjs): the folder Antigravity started ZeroG from.
  const hubDir = env.ZEROG_HUB_DIR || null;
  const mainUrl = hubDir ? pathToFileURL(join(hubDir, 'main.mjs')).href : import.meta.url;

  // Read once per start: a new display language is picked up the next time Antigravity starts ZeroG.
  const systemLang = await systemLocale().catch(() => FALLBACK_LOCALE);
  // AI provider keys and the proxy password are sealed with a key from the system's credential
  // store (asked only when there are any); without one they stay in settings.json as before.
  const settings = new SettingsStore(paths.dataDir, { systemLocale: () => systemLang, secretKeys: () => createSecretKeyStore(paths.dataDir), log });
  await settings.load();
  const adapter = new HostAdapter(paths, log, env);
  const telemetry = new TelemetryService(adapter, paths.appDataDir, paths.dataDir, log);
  const subagents = new StoredSubagents(paths.appDataDir, paths.dataDir, log);
  const actions = new ActionLog(paths.dataDir);
  const quotaHistory = new QuotaHistory(paths.dataDir, log);
  await quotaHistory.load().catch((error) => log.warn('quota', `history not loaded: ${(error as Error).message}`));
  const accounts = new AccountBook(paths.dataDir);
  await accounts.load().catch((error) => log.warn('accounts', `account book not loaded: ${(error as Error).message}`));
  const sessionIndex = new SessionIndex(paths.dataDir, (id, offset) => adapter.steps(id, offset));
  const sessionMeta = new SessionMeta(paths.dataDir);
  const prompts = new PromptStore(paths.dataDir);
  const compat = new CompatLog(paths.dataDir);
  await compat.load().catch((error) => log.warn('compat', `record not loaded: ${(error as Error).message}`));
  const meter = new ProcessMeter().start();
  await Promise.all([
    sessionIndex.load().catch((error) => log.warn('explorer', `index not loaded: ${(error as Error).message}`)),
    sessionMeta.load().catch((error) => log.warn('explorer', `notes not loaded: ${(error as Error).message}`)),
    prompts.load().catch((error) => log.warn('prompts', `templates not loaded: ${(error as Error).message}`)),
  ]);
  // Native-UI state lives outside the plugin folder so reinstalls and the uninstaller can find it.
  const nativeStateDir = env.ZEROG_NATIVE_STATE_DIR || join(homedir(), '.zerog', 'native');
  // The user's own translations for Antigravity's UI, re-read whenever the file changes.
  const customDict = new CustomDictionary(paths.dataDir, log);
  await customDict.start().catch((error) => log.warn('native', `custom dictionary not loaded: ${(error as Error).message}`));
  const bridge = new NativeBridge({
    version: VERSION,
    dataDir: paths.dataDir,
    settings: () => settings.get(),
    log,
    env,
    compat,
    custom: customDict,
    languageServerAddress: () => adapter.languageServerAddress,
  });
  customDict.onChange(() => bridge.apply());
  // Only the sidecar Antigravity started writes launch flags, so only it keeps the relay's port
  // between starts; when another program took the port, what ZeroG made is rewritten to the new one.
  let launchFlags: LaunchFlagsUpkeep | null = null;
  const proxy = new ProxyManager({
    settings: () => settings.get().proxy,
    log,
    debugFlag: DEBUG_FLAG,
    ...(adapter.mode === 'sidecar' ? { stateFile: join(paths.dataDir, 'proxy-relay.json'), onRelayMoved: () => launchFlags?.run() } : {}),
  });
  await proxy.sync();
  const extraFlags = () => ({ args: proxy.launchArgs(false), forceHttp1: settings.get().proxy.enabled && settings.get().proxy.forceHttp1 });
  const relaunchOpts = () => ({ extraArgs: proxy.launchArgs(false), extraEnv: proxy.launchEnv() });
  // Windows: Antigravity's shortcuts; macOS: a launcher in ~/Applications; Linux: .desktop launcher.
  const shortcuts =
    process.platform === 'darwin'
      ? new MacLauncher({ extraFlags })
      : process.platform === 'linux'
        ? new LinuxLauncher({ env, extraFlags })
        : new ShortcutManager(nativeStateDir, undefined, extraFlags);
  const nativeActions = new ActionLog<NativeAction>(paths.dataDir, 'native-actions.json');
  // Only the sidecar Antigravity started may set up its shortcuts; dev and standalone servers never do.
  const auto = adapter.mode === 'sidecar' && env.ZEROG_NATIVE_AUTO_SHORTCUTS !== '0' ? new AutoShortcuts({ bridge, shortcuts, actions: nativeActions, settings: () => settings.get(), log }) : null;
  const macAutoRelaunch =
    adapter.mode === 'sidecar' && process.platform === 'darwin'
      ? new MacAutoRelaunch({
          stateDir: nativeStateDir,
          bridge,
          settings: () => settings.get(),
          sessions: () => adapter.sessions(),
          actions: nativeActions,
          log,
          env,
          relaunchOpts,
        })
      : null;
  // Shortcuts and launchers ZeroG made carry the proxy flags of when they were written: brought up
  // to date at start (an earlier version's random relay port) and whenever the proxy changes.
  launchFlags = adapter.mode === 'sidecar' ? new LaunchFlagsUpkeep({ shortcuts, actions: nativeActions, log }) : null;
  void launchFlags?.run();
  settings.subscribe((next, prev) => {
    bridge.apply();
    if (auto?.wanted()) auto.schedule(1000);
    if (JSON.stringify(next.proxy) !== JSON.stringify(prev.proxy)) {
      void proxy
        .sync()
        .then(() => launchFlags?.run())
        .catch((error) => log.warn('proxy', `proxy change not applied: ${(error as Error).message}`));
    }
  });
  // Optional agent rules, written into this plugin's own rules folder (installed copy only).
  const agentRules = new AgentRules(
    resolvePluginDir({ mainUrl, configDir: paths.configDir, sidecar: adapter.mode === 'sidecar', env }),
    log,
    () => adapter.pluginRules('zerog'),
  );
  const syncRules = () => void agentRules.sync(wantedRules(settings.get())).catch((error) => log.warn('agent-rules', (error as Error).message));
  if (agentRules.supported) syncRules();
  settings.subscribe((next, prev) => {
    if (next.agentRuleProgress !== prev.agentRuleProgress || next.agentRuleEfficientIO !== prev.agentRuleEfficientIO) syncRules();
  });
  // Multi-device usage: does nothing until the user picks a shared folder.
  const share = new UsageShare({
    dataDir: paths.dataDir,
    settings,
    log,
    source: {
      // Subagents Antigravity has unloaded count on the other computers too.
      sessions: async () => (await subagents.complete(await adapter.sessions())).sessions,
      records: async (list) => (await telemetry.records(list)).records,
      accountAt: () => accountTimeline([...accounts.history(1000)].reverse()).at,
    },
  });
  // Saved sign-ins and quota from the bundled runtime, with agy as an optional fallback.
  const vault = await createAccountVault();
  const agy = vault.supported ? new AgyQuota({ vault, accounts, log, env, desktop: () => desktopReader(env, () => adapter.hostVersion()) }) : null;
  // After an Antigravity update: record the new version, check what ZeroG reads, clear switching on it.
  const hostWatch = new HostWatch({ compat, version: () => adapter.hostVersion(), adapter, health: rpcHealth, paths, vault, log });
  hostWatch.start();
  const hooks: RouteHooks = {};
  // The `zerog` command line and MCP server: launchers in ~/.zerog/bin, written once the server listens.
  let shims: ShimResult | null = null;
  // Set once the update manager below exists; until then the title bar shows no update.
  let updatesRef: UpdateManager | null = null;
  const routes = createRoutes({
    version: VERSION,
    startedAt: new Date().toISOString(),
    paths,
    adapter,
    telemetry,
    subagents,
    settings,
    actions,
    log,
    quotaHistory,
    quotaIntervalMin: QUOTA_INTERVAL_MS / 60_000,
    native: { bridge, shortcuts, stateDir: nativeStateDir, actions: nativeActions, custom: customDict, relaunchOpts },
    proxy,
    explorer: { index: sessionIndex, meta: sessionMeta },
    accounts,
    vault,
    ...(agy ? { agy } : {}),
    hooks,
    serverFile: fileURLToPath(import.meta.url),
    ssh: new SshSync(),
    sshRemote: new SshRemoteService({ dataDir: paths.dataDir, log }),
    cliUsage: new CliUsageCollector(),
    ai: new AiHelperService(),
    externalSubagents: new ExternalSubagentManager({ log }),
    hubDir,
    instances: new InstanceManager({ home: homedir(), platform: process.platform, exe: () => findAntigravityExe(env) }),
    cli: () => shims,
    prompts,
    systemNotify: true,
    compat,
    hostWatch,
    meter,
    share,
    agentRules,
    updates: () => updatesRef,
  });

  // In-app updates from the official GitHub releases, installed as a new version slot next to this one.
  const platform = createPlatformAdapter({ env, hubDir: adapter.mode === 'sidecar' ? hubDir : null, dataDir: paths.dataDir, configDir: paths.configDir });
  const installed = platform.getInstallPath();
  // An install from before the plugin was renamed is retired as the installer would; while its
  // sidecar may still run in this Antigravity session, its components are kept out of the window.
  if (installed && (await retireAtStart(installed, paths.appDataDir, platform.getBackupPath(), (line) => log.info('legacy', line)).catch(() => false))) {
    bridge.standDownEarlier(legacyWindow());
  }
  // A loopback release feed for the end-to-end tests; anything else is ignored.
  const testFeed = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(env.ZEROG_UPDATE_TEST_FEED ?? '') ? env.ZEROG_UPDATE_TEST_FEED : undefined;
  const sameUpdates = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const updates = new UpdateManager({
    version: VERSION,
    repo: testFeed && isRepoSlug(env.ZEROG_UPDATE_TEST_REPO) ? env.ZEROG_UPDATE_TEST_REPO! : UPDATE_REPO,
    publicKey: UPDATE_PUBKEY,
    dataDir: paths.dataDir,
    adapter: platform,
    settings: () => settings.get().updates,
    language: () => settings.get().language,
    subscribe: (fn) =>
      settings.subscribe((next, prev) => {
        if (!sameUpdates(next.updates, prev.updates)) fn(next.updates, prev.updates);
      }),
    log,
    hubDir: installed ? join(installed, 'sidecars', 'hub') : null,
    history: new UpdateHistory(paths.dataDir),
    ...(testFeed ? { apiBase: testFeed, allowLoopback: true, startupDelayMs: 2000 } : {}),
    selfCheck: async () => {
      const base = `http://127.0.0.1:${port}`;
      const index = await fetch(`${base}/`, { signal: AbortSignal.timeout(5000) });
      if (!index.ok || !(await index.text()).includes('<div id="root">')) throw new Error(`the panel answered HTTP ${index.status}`);
      const token = env.ANTIGRAVITY_SIDECAR_UI_TOKEN;
      const meta = await fetch(`${base}/api/meta`, { headers: token ? { 'X-Sidecar-Token': token } : {}, signal: AbortSignal.timeout(10_000) });
      const body = meta.ok ? ((await meta.json()) as { version?: string }) : null;
      if (body?.version !== VERSION) throw new Error(`the API answered HTTP ${meta.status} with version ${body?.version ?? 'none'}`);
    },
    // Shown by Antigravity's window while it is in the background; in front, its title bar offers
    // the version with "update now" and "later" (forWindow), and the panel shows its own card.
    onAvailable: (release) => void bridge.notify([{ kind: 'update', version: release.version }]).catch(() => 'failed'),
  });
  await updates.load().catch((error) => log.warn('update', `state not loaded: ${(error as Error).message}`));
  updatesRef = updates;
  registerUpdateRoutes(routes, updates);

  // The `zerog` command line and MCP server reach this service through ~/.zerog/endpoint.json.
  // Only the sidecar Antigravity started publishes it; dev, smoke and standalone servers never do.
  const localToken = adapter.mode === 'sidecar' ? createLocalToken() : undefined;
  // `pnpm dev` (scripts/dev.mjs) names the port of its Vite page, which calls the API through Vite's proxy.
  const devUiPort = Number(env.ZEROG_UI_PORT);
  const server = await startServer({
    port,
    token: env.ANTIGRAVITY_SIDECAR_UI_TOKEN,
    localToken,
    uiDir,
    ...(Number.isInteger(devUiPort) && devUiPort > 0 && devUiPort < 65536 ? { devUiPort } : {}),
    preloadPath: findHostPreload(homedir(), paths.appDataDir),
    routes,
    log,
  });
  log.info('server', `ZeroG-AGY-Toolkit ${VERSION} (${adapter.mode}) listening on 127.0.0.1:${port}`);
  // Temporary files of writes a crash or a power cut interrupted, in the folders ZeroG writes to
  // (only its own naming, and only old ones: another ZeroG process may be writing right now).
  void sweepTempFiles([
    paths.dataDir,
    join(paths.dataDir, 'cache'),
    join(paths.dataDir, 'cache', 'session-index'),
    join(paths.dataDir, 'settings-backups'),
    join(paths.dataDir, 'ssh-remote'),
    nativeStateDir,
    join(homedir(), '.zerog'),
    join(homedir(), '.zerog', TRAY_DIR),
  ]).then((removed) => {
    if (removed.length) log.info('server', `removed ${removed.length} temporary file(s) left by interrupted writes`);
  });
  if (localToken) {
    await writeEndpoint({ port, token: localToken, version: VERSION }).catch((error) => log.warn('cli', `endpoint file not written: ${(error as Error).message}`));
    process.on('exit', () => removeEndpoint());
    void installShims({ binDir: join(here, 'bin'), node: process.execPath, runAsNode: env.ELECTRON_RUN_AS_NODE === '1' })
      .then((result) => {
        shims = result;
        if (result?.written.length) log.info('cli', `command-line launchers written to ${result.dir}`);
      })
      .catch((error) => log.warn('cli', `command-line launchers not written: ${(error as Error).message}`));
  }
  // The tray / menu-bar icon: a small helper of its own that keeps showing the last figures after
  // Antigravity closes, and switches accounts through the endpoint above. Sidecar only: a switch
  // closes Antigravity and this sidecar with it, and the next one publishes the new account.
  const tray = localToken ? new TrayManager({ stateDir: join(homedir(), '.zerog'), log }) : null;
  let trayQuota: QuotaGroup[] | null = null;
  const publishTray = async () => {
    if (!tray || !settings.get().tray.enabled || !hooks.accountsBody) return;
    try {
      const body = await hooks.accountsBody();
      const locale = settings.get().language;
      const refreshed: Record<string, string> = {};
      for (const a of body.accounts) if (a.quota?.source === 'agy' || a.quota?.source === 'desktop') refreshed[a.id] = a.quota.at;
      const exe = await findAntigravityExe(env).catch(() => null);
      const enhanced = await bridge
        .status()
        .then((st) => st.endpoint.state === 'ok')
        .catch(() => false);
      // Awaited, so a failed write is logged below instead of rejecting unhandled.
      await tray.publish(
        buildTrayState({
          accounts: body,
          quota: body.current ? trayQuota : null,
          refreshed,
          ...(exe ? { antigravity: { path: exe, args: enhanced ? [DEBUG_FLAG] : [] } } : {}),
          locale,
          labels: trayLabels(locale),
          windowNames: trayWindowNames(locale),
        }),
      );
    } catch (error) {
      log.debug('tray', `state not published: ${(error as Error).message}`);
    }
  };
  if (tray) {
    if (settings.get().tray.enabled) void tray.start().then(() => publishTray());
    settings.subscribe((next, prev) => {
      if (next.tray.enabled !== prev.tray.enabled) {
        if (next.tray.enabled) void tray.start({ force: true }).then(() => publishTray());
        else void tray.stop().catch(() => {});
      } else if (next.language !== prev.language) void publishTray();
    });
  }
  // Exchange rates go online only while the user has daily refresh turned on.
  startFxAuto(settings, log);
  share.start();
  updates.start();

  const connection = await adapter.connection();
  log.info('host', connection.connected ? `connected via ${connection.source}` : `not connected (${connection.error})`);
  bridge.apply();
  // Off the startup path: PowerShell takes a second or two.
  auto?.schedule(8000);
  macAutoRelaunch?.schedule(6000);

  const readQuota = async () => {
    try {
      if (!(await adapter.connection()).connected) return;
      const [quota, account, auth] = await Promise.all([adapter.quota(), adapter.account().catch(() => undefined), adapter.authStatus().catch(() => null)]);
      quotaHistory.record(quota, account?.email);
      // undefined: the account call failed, which says nothing about who is signed in.
      if (account !== undefined) {
        accounts.observe({ connected: true, account, auth, quota });
        void hooks.autoSwitch?.check();
      }
      trayQuota = quota;
      void publishTray();
    } catch (error) {
      log.debug('quota', `reading skipped: ${(error as Error).message}`);
    }
  };
  setTimeout(() => void readQuota(), 15_000).unref();
  const quotaTimer = setInterval(() => void readQuota(), QUOTA_INTERVAL_MS);
  quotaTimer.unref();

  // Saved accounts' quota, read at the interval the user chose (off by default).
  const refreshSaved = async () => {
    const want = settings.get().accountRefresh;
    if (!agy || !want.enabled) return;
    const last = agy.lastRunAt ? Date.parse(agy.lastRunAt) : 0;
    if (Date.now() - last < want.intervalMin * 60_000) return;
    try {
      const result = await agy.refreshAll(accounts.activeId);
      if (result.read) void hooks.autoSwitch?.check();
      void publishTray();
    } catch (error) {
      log.debug('accounts', `saved accounts not refreshed: ${(error as Error).message}`);
    }
  };
  setTimeout(() => void refreshSaved(), 90_000).unref();
  const savedTimer = setInterval(() => void refreshSaved(), 5 * 60_000);
  savedTimer.unref();

  // The local search index catches up in the background while it is turned on.
  const refreshIndex = async () => {
    try {
      if (!settings.get().sessionIndex || !(await adapter.connection()).connected) return;
      const { all } = await listAll(await adapter.sessions(), adapter, log);
      await sessionIndex.refresh(all);
    } catch (error) {
      log.debug('explorer', `index refresh skipped: ${(error as Error).message}`);
    }
  };
  setTimeout(() => void refreshIndex(), 30_000).unref();
  const indexTimer = setInterval(() => void refreshIndex(), INDEX_INTERVAL_MS);
  indexTimer.unref();

  const shutdown = (signal: string) => {
    log.info('server', `${signal}: shutting down`);
    void shutDown({
      stop: () => {
        auto?.stop();
        macAutoRelaunch?.stop();
        void proxy.stop().catch(() => {});
        updates.stop();
        customDict.stop();
        clearInterval(quotaTimer);
        clearInterval(savedTimer);
        clearInterval(indexTimer);
        meter.stop();
        hostWatch.stop();
      },
      // Writes still waiting for their debounce, and Antigravity's window put back to English
      // (best effort): awaited, at most two seconds in all, before the process ends.
      settle: () => [compat.flush(), quotaHistory.flush(), accounts.flush(), sessionIndex.close(), telemetry.flush(), bridge.shutdown()],
      close: (done) => server.close(() => done()),
      exit: (code) => process.exit(code),
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

// The account switch on macOS and Linux runs this file once more, after Antigravity has closed.
const swapAt = process.argv.indexOf('--zerog-account-swap');
if (swapAt > 1) {
  runSwapCli(process.argv.slice(swapAt + 1)).then(
    (code) => process.exit(code),
    () => process.exit(1),
  );
} else {
  main().catch((error) => {
    console.error('[zerog] fatal:', error);
    process.exit(1);
  });
}
