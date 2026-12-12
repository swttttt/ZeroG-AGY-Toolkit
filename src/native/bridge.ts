import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NativeEnhanceStats, NativeFeed, NativeStatus, NativeWindow, PromptInsertResult, Settings, SystemNotice, SystemNotifyResult } from '../shared/api.js';
import { parseKeycap } from '../shared/shortcuts.js';
import type { Logger } from '../server/logger.js';
import { CdpSession } from './cdp.js';
import { hostVersionOf } from '../shared/host-anchors.js';
import { isHubPage, listTargets, portFileCandidates, probeEndpoint, readDevtoolsPort, safePath, type CdpTarget, type EndpointProbe } from './devtools.js';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from './enhance.js';
import type { EnhanceConfig } from './enhance-runtime.js';
import { createInbox, MAX_CALL_CHARS, PART_PREFIX, WINDOW_REQUESTS, type Inbox } from './enhance/wire.js';
import type { CustomDictionary } from './custom-dict.js';
import { builtInTranslation, hasBuiltInTranslation, translationFor } from './i18n/index.js';
import { nativeRuntime, type RuntimeConfig, type RuntimeStats } from './runtime.js';

/** Name of the isolated JavaScript world ZeroG runs in inside Antigravity. */
export const WORLD = 'zerog';
/**
 * Read-only probe for other plugins that inject their own translation or UI
 * into Antigravity's window (runs in the main world so both globals and DOM
 * markers are visible; never mutates the page).
 */
export const CONFLICT_PROBE = `(() => {
  try {
    const out = [];
    if (
      globalThis.__agyPowertools ||
      globalThis.__agyLocalization ||
      globalThis.__agyI18n ||
      document.querySelector('[data-agy-powertools-root],[data-agy-beta-root],[data-agy-original-title],[data-agy-original-placeholder],[data-agy-sb-style]')
    ) out.push('agy-powertools');
    return out.join(', ') || null;
  } catch {
    return null;
  }
})()`;
const CONFLICT_DOM_PROBE = `(() => {
  try {
    return document.querySelector('[data-agy-powertools-root],[data-agy-beta-root],[data-agy-original-title],[data-agy-original-placeholder],[data-agy-sb-style]') ? 'agy-powertools' : null;
  } catch {
    return null;
  }
})()`;
const POLL_MS = 5000;
/** Components found gone from a window are put back at most this often. */
const HEAL_EVERY_MS = 30_000;
const MAX_BACKOFF_MS = 30_000;
/** How often the in-window components get fresh data; a hidden window gets it less often. */
const FEED_MS = 2000;
const HIDDEN_FEED_MS = 15_000;
const NAV_TTL_MS = 120_000;
/** One window's turn in a bridge tick; a window that takes longer no longer holds up the others. */
const WINDOW_TICK_MS = 15_000;
/**
 * The longest reply ZeroG hands back to a window. Chromium takes DevTools messages of up to 100 MB;
 * ZeroG's own replies stay far below (an export too long for the clipboard is saved instead), and a
 * reply past this says so instead of failing somewhere in between.
 */
const MAX_REPLY_CHARS = 24 * 1024 * 1024;
/** CDP's answer when an execution context is gone: the window loaded a new document. */
const STALE_CONTEXT = /Cannot find context|context with specified id|Execution context was destroyed/i;
/** The components' entry points, called with arguments instead of compiling a new script each time. */
const FEED_FN = 'function (feed) { return globalThis.__zerogEnhance ? (globalThis.__zerogEnhance.feed(feed), true) : false; }';
const REPLY_FN = 'function (id, ok, data) { globalThis.__zerogEnhance?.reply(id, ok, data); return true; }';
/**
 * A new config for components already running in the document, as their own script would hand it
 * over (nativeEnhance with the same version); null when none of this version run there.
 */
const CONFIGURE_FN =
  'function (config) { const z = globalThis.__zerogEnhance; if (!z || z.version !== config.version) return null; z.configure(config); return z.stats(); }';
/** What a window may ask of ZeroG: the requests the components make, nothing else. */
const ALLOWED_REQUESTS: ReadonlySet<string> = new Set(WINDOW_REQUESTS);

/**
 * Runs in ZeroG's world inside Antigravity's window: shows a conversation the way
 * clicking it in the window's own list does. With needRow it only acts when that
 * list has the conversation, so the right window is picked when there are several.
 */
export function openInWindow(id: string, needRow: boolean): 'link' | 'route' | null {
  const link = document.querySelector(`[data-testid="conversation-row-sidebar"][data-cascade-id="${id}"] a`);
  if (link instanceof HTMLElement) {
    link.click();
    return 'link';
  }
  if (needRow) return null;
  history.pushState(history.state, '', `/c/${id}`);
  dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  return 'route';
}

/**
 * What the in-window components ask of ZeroG. Implemented next to the HTTP
 * routes so both share caches and checks; the bridge only carries messages.
 */
export interface NativeServices {
  /** Data for one window; `conversationId` is the conversation it shows, if any. */
  feed(conversationId: string | null): Promise<Omit<NativeFeed, 'at'>>;
  /** Requests from the components: palette, markdown, export, mark, fork, density. */
  call(op: string, args: Record<string, unknown>): Promise<unknown>;
}

interface Page {
  id: string;
  origin: string;
  path: string;
  session: CdpSession;
  scriptId: string | null;
  enhanceScriptId: string | null;
  attachedAt: string;
  stats: RuntimeStats | null;
  enhanceStats: NativeEnhanceStats | null;
  error: string | null;
  /** Another plugin is already enhancing this window; ZeroG leaves the window untouched while set. */
  conflict: string | null;
  /** Execution context the binding was added to; a reload makes a new one. */
  bindingCtx: number | null;
  /** ZeroG's world in the current document, asked for once per document instead of before every call. */
  ctxId: number | null;
  ctxAsk: Promise<number> | null;
  /** Long messages from the window, part by part. */
  inbox: Inbox;
  conversationId: string | null;
  hidden: boolean;
  lastFeed: string;
  feedAt: number;
  feeding: boolean;
  /** When the components were last put back after something removed them. */
  healedAt: number;
  /** The last install into this window; the next one waits for it (see inject). */
  injecting?: Promise<void>;
  /** The config the components' registered script was made with (JSON), while enhanceScriptId is set. */
  enhanceSent?: string;
}

export interface BridgeOptions {
  version: string;
  dataDir: string;
  settings: () => Settings;
  log: Logger;
  env?: NodeJS.ProcessEnv;
  /** Read each tick in case the host restarted on another port. */
  languageServerAddress?: () => string | null;
  /** Per-version record of which parts of Antigravity's window the components found. */
  compat?: { observe(version: string): void; seen(version: string, ids: unknown[]): void };
  /** The user's custom-i18n.json. */
  custom?: Pick<CustomDictionary, 'entries' | 'revision'>;
}

interface BridgeConfig {
  translate: RuntimeConfig | null;
  enhance: EnhanceConfig | null;
}

/** Identifies the runtime code itself: a window keeps a runtime only while this matches. */
const RUNTIME_HASH = createHash('sha256').update(nativeRuntime.toString()).digest('hex').slice(0, 10);

/** The language's translation: built-in tables with the custom dictionary over them. */
export function translationWith(lang: Settings['language'], custom?: Pick<CustomDictionary, 'entries' | 'revision'>) {
  const extra = custom?.entries(lang);
  return translationFor(lang, extra ? { dict: extra, revision: custom!.revision } : undefined);
}

/** The translation runtime config for the current settings, or null when it should not run. */
export function runtimeConfig(settings: Settings, version: string, env: NodeJS.ProcessEnv = process.env, custom?: Pick<CustomDictionary, 'entries' | 'revision'>): RuntimeConfig | null {
  if (!settings.nativeTranslate) return null;
  const collect = env.ZEROG_NATIVE_MISSES === '1' || settings.nativeCollectMisses;
  // Collecting for a language with no translation yet runs on an empty table: every text is a miss.
  const translate = translationWith(settings.language, custom) ?? (collect ? { lang: settings.language, dict: {}, templates: [], units: {} } : null);
  if (!translate) return null;
  return { version: `${version}+${RUNTIME_HASH}`, translate, collectMisses: collect };
}

export function runtimeSource(config: RuntimeConfig): string {
  // JSON is a valid JS expression; U+2028/2029 are escaped by JSON.stringify since ES2019.
  return `(${nativeRuntime.toString()})(${JSON.stringify(config)})`;
}

/** What a Runtime call answers with. */
type CdpValue = { result?: { value?: unknown }; exceptionDetails?: { exception?: { description?: string }; text?: string } };

/** Rejects when `work` takes longer than `ms`; the work itself is left to its own timeouts. */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('the window did not answer in time')), ms);
    timer.unref?.();
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** ZeroG pages the components may open: a page name and simple query, nothing else. */
export function validRoute(route: unknown): route is string {
  return typeof route === 'string' && route.length <= 200 && /^[a-z-]*(\?[A-Za-z0-9=&_.%-]*)?$/.test(route);
}

/**
 * Connects ZeroG to Antigravity's own window through the debugging port the
 * user enabled, and keeps the injected runtimes in step with the settings:
 * the translation and the in-window components. Any failure stays here and
 * never reaches Antigravity.
 */
export class NativeBridge {
  private readonly pages = new Map<string, Page>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private feedTimer: ReturnType<typeof setInterval> | null = null;
  private failures = 0;
  private running = false;
  private ticking: Promise<void> | null = null;
  private lastProbe: EndpointProbe = { state: 'missing' };
  private lastError: string | null = null;
  /** What each runtime was last put in with: a change to one leaves the other running as it is. */
  private applied = { translate: '', enhance: '' };
  /** Translation tables by identity: they are built once per language and custom-dictionary revision. */
  private readonly tableIds = new WeakMap<object, number>();
  private nextTableId = 0;
  private services: NativeServices | null = null;
  private readonly hostKeys = new Set<string>();
  private nav: { seq: number; route: string; at: number } = { seq: 0, route: '', at: 0 };
  private readonly navWaiters = new Set<() => void>();
  private readonly env: NodeJS.ProcessEnv;
  private earlier: { world: string; script: string } | null = null;

  constructor(private readonly opts: BridgeOptions) {
    this.env = opts.env ?? process.env;
  }

  /**
   * An earlier ZeroG install whose sidecar may still run in this Antigravity session: the isolated
   * world its components run in, and the script that stands them down there.
   */
  standDownEarlier(earlier: { world: string; script: string } | null): void {
    this.earlier = earlier;
  }

  /** Emergency switch: ZEROG_SAFE_MODE=1 or a `safe-mode` file in ZeroG's data folder. */
  get safeMode(): boolean {
    return this.env.ZEROG_SAFE_MODE === '1' || existsSync(join(this.opts.dataDir, 'safe-mode'));
  }

  /** Explicit override: ZEROG_ALLOW_CONFLICT=1 lets ZeroG inject alongside another window plugin. */
  get allowConflict(): boolean {
    return this.env.ZEROG_ALLOW_CONFLICT === '1';
  }

  /** The ZeroG language the translation follows. */
  language(): Settings['language'] {
    return this.opts.settings().language;
  }

  /** Whether the windows note untranslated texts (the setting, or ZEROG_NATIVE_MISSES=1 for development). */
  collecting(): boolean {
    const s = this.opts.settings();
    return s.nativeTranslate && (s.nativeCollectMisses || this.env.ZEROG_NATIVE_MISSES === '1');
  }

  /** Connects the data and actions behind the in-window components. */
  setServices(services: NativeServices): void {
    this.services = services;
  }

  private config(): BridgeConfig | null {
    if (this.safeMode) return null;
    const settings = this.opts.settings();
    const translate = runtimeConfig(settings, this.opts.version, this.env, this.opts.custom);
    const enhance = enhanceConfig(settings, this.opts.version);
    return translate || enhance ? { translate, enhance } : null;
  }

  /** Call after settings change: starts, reconfigures or stops the bridge. */
  apply(): void {
    const config = this.config();
    if (!config) {
      this.running = false;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.stopFeed();
      void this.detachAll().catch((error) => this.note(`restoring the windows failed: ${(error as Error).message}`));
      return;
    }
    const keys = this.keysOf(config);
    const which = { translate: keys.translate !== this.applied.translate, enhance: keys.enhance !== this.applied.enhance };
    this.applied = keys;
    // The effect-speed slider must not send the whole dictionary to every window again.
    if (which.translate || which.enhance) for (const page of this.pages.values()) if (!page.conflict) void this.inject(page, config, which).catch(() => {});
    if (config.enhance) this.startFeed();
    else this.stopFeed();
    if (!this.running) {
      this.running = true;
      this.failures = 0;
      this.schedule(0);
    }
  }

  /**
   * Keys for the two runtimes. The translation's tables are compared by identity: they are cached
   * per language and custom-dictionary revision, and serialising a whole dictionary on every
   * settings change would cost more than the change.
   */
  private keysOf(config: BridgeConfig): { translate: string; enhance: string } {
    const tr = config.translate;
    let translate = '';
    if (tr) {
      const table = tr.translate;
      let id = table ? this.tableIds.get(table) : undefined;
      if (table && id === undefined) this.tableIds.set(table, (id = ++this.nextTableId));
      translate = JSON.stringify([tr.version, tr.collectMisses ?? false, table ? (Object.keys(table.dict).length ? id : JSON.stringify(table)) : null]);
    }
    return { translate, enhance: config.enhance ? JSON.stringify(config.enhance) : '' };
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    if (!this.running) return;
    this.timer = setTimeout(() => {
      this.ticking = this.tick().finally(() => {
        this.ticking = null;
        const delay = this.failures ? Math.min(MAX_BACKOFF_MS, POLL_MS * 2 ** Math.min(this.failures, 3)) : POLL_MS;
        this.schedule(delay);
      });
    }, ms);
    this.timer.unref?.();
  }

  private async tick(): Promise<void> {
    const config = this.config();
    if (!config) {
      // Safe mode came on through its file, which no settings change (apply) reports: the
      // components leave the windows here, as they do when switched off, and come back on the
      // first tick after the file is gone.
      this.stopFeed();
      if (this.pages.size) await this.detachAll().catch((error) => this.note(`restoring the windows failed: ${(error as Error).message}`));
      return;
    }
    // Back from safe mode: the windows get their data again (apply starts it otherwise).
    if (config.enhance) this.startFeed();
    try {
      const probe = await this.probe();
      if (probe.state !== 'ok' || !probe.port) {
        this.failures++;
        if (this.pages.size) await this.detachAll();
        return;
      }
      const version = hostVersionOf(probe.browser);
      if (version) this.opts.compat?.observe(version);
      const targets = await listTargets(probe.port);
      const lsAddress = this.opts.languageServerAddress?.();
      const hubs = targets.filter((t) => isHubPage(t, probe.port!, lsAddress));
      const live = new Map(hubs.map((t) => [t.id, new URL(t.url).origin]));
      for (const [id, page] of this.pages) if (live.get(id) !== page.origin || !page.session.isOpen) this.drop(id);
      // Windows are looked after side by side: one that hangs only holds up itself.
      const fresh = hubs.filter((t) => !this.pages.has(t.id));
      const attached = await Promise.allSettled(fresh.map((target) => withTimeout(this.attach(target, config), WINDOW_TICK_MS)));
      let unanswered = attached.some((r) => r.status === 'rejected' || !r.value);
      const tended = await Promise.allSettled([...this.pages.values()].map((page) => withTimeout(this.tend(page, config), WINDOW_TICK_MS)));
      if (tended.some((r) => r.status === 'rejected')) unanswered = true;
      // A window that did not answer (busy or hung) is asked again less and less often, not every few seconds.
      this.failures = unanswered ? this.failures + 1 : 0;
    } catch (error) {
      this.failures++;
      this.note(`native bridge: ${(error as Error).message}`);
    }
  }

  /** One window's share of a tick: conflicts, the binding, putting components back. */
  private async tend(page: Page, config: BridgeConfig): Promise<void> {
    for (const failed of page.inbox.expire(Date.now())) void this.reply(page, failed.request, false, failed.reason);
    const conflict = await this.detectConflict(page);
    if (conflict) {
      if (page.conflict !== conflict || page.scriptId || page.enhanceScriptId) await this.standDownConflict(page, conflict).catch(() => {});
      return;
    }
    if (page.conflict) {
      const prev = page.conflict;
      page.conflict = null;
      this.opts.log.info('native', `window plugin (${prev}) is no longer active in ${page.path || '/'}; resuming ZeroG in-window components`);
      await this.inject(page, config).catch(() => {});
      return;
    }
    // A reload gives the world a new context: the binding has to follow it.
    if (config.enhance) await this.bind(page).catch(() => {});
    await this.heal(page, config).catch(() => {});
    await this.keepOutEarlier(page, config).catch(() => {});
  }

  private async probe(): Promise<EndpointProbe> {
    const port = await readDevtoolsPort(portFileCandidates(this.env));
    this.lastProbe = await probeEndpoint(port);
    return this.lastProbe;
  }

  private note(message: string): void {
    if (message !== this.lastError) this.opts.log.warn('native', message);
    this.lastError = message;
  }

  /** Connects to one window and puts the runtimes in; false when the window did not answer. */
  private async attach(target: CdpTarget, config: BridgeConfig): Promise<boolean> {
    const session = await CdpSession.connect(target.webSocketDebuggerUrl!);
    const page: Page = {
      id: target.id,
      origin: new URL(target.url).origin,
      path: safePath(target.url),
      session,
      scriptId: null,
      enhanceScriptId: null,
      attachedAt: new Date().toISOString(),
      stats: null,
      enhanceStats: null,
      error: null,
      conflict: null,
      bindingCtx: null,
      ctxId: null,
      ctxAsk: null,
      inbox: createInbox(),
      conversationId: null,
      hidden: false,
      lastFeed: '',
      feedAt: 0,
      feeding: false,
      healedAt: 0,
    };
    this.pages.set(target.id, page);
    session.onClose(() => {
      if (this.pages.get(target.id) === page) this.pages.delete(target.id);
    });
    session.on('Runtime.bindingCalled', (params) => this.onBinding(page, params as { name?: string; payload?: string; executionContextId?: number }));
    session.on('Page.frameNavigated', (params) => {
      const frame = (params as { frame?: { parentId?: string } }).frame;
      if (frame && !frame.parentId) {
        page.bindingCtx = null;
        page.ctxId = null;
        page.ctxAsk = null;
        page.inbox.clear();
        page.lastFeed = '';
        if (!page.conflict) {
          // The page's own scripts run first; bind once the new document has a world.
          setTimeout(() => void this.bind(page).catch(() => {}), 300).unref?.();
          // An earlier install's sidecar runs its components again in the new document.
          const config = this.config();
          if (this.earlier && config) setTimeout(() => void this.keepOutEarlier(page, config).catch(() => {}), 800).unref?.();
        }
      }
    });
    try {
      await session.send('Page.enable');
      const conflict = await this.detectConflict(page);
      if (conflict) {
        await this.standDownConflict(page, conflict);
        return true;
      }
      await this.inject(page, config);
      this.opts.log.info('native', `attached to Antigravity window ${page.path || '/'}`);
      return true;
    } catch (error) {
      page.error = (error as Error).message;
      this.note(`attach failed: ${page.error}`);
      this.drop(target.id);
      return false;
    }
  }

  private async detectConflict(page: Page): Promise<string | null> {
    if (this.allowConflict || !page.session.isOpen) return null;
    try {
      const res = await page.session.send<{ result?: { value?: unknown }; exceptionDetails?: unknown }>('Runtime.evaluate', { expression: CONFLICT_PROBE, returnByValue: true }, 2000);
      if (!res.exceptionDetails) {
        const val = res.result?.value;
        return typeof val === 'string' && val ? val : null;
      }
    } catch {
      // Fall through to the isolated-world DOM probe.
    }
    try {
      const val = await this.evaluate<string | null>(page, CONFLICT_DOM_PROBE, 2000);
      return typeof val === 'string' && val ? val : null;
    } catch {
      return page.conflict;
    }
  }

  /** Removes ZeroG's injected scripts from a window where another plugin is already active. */
  private async standDownConflict(page: Page, conflict: string): Promise<void> {
    const ids = [page.scriptId, page.enhanceScriptId].filter((id): id is string => !!id);
    page.scriptId = null;
    page.enhanceScriptId = null;
    page.bindingCtx = null;
    page.stats = null;
    page.enhanceStats = null;
    page.lastFeed = '';
    if (page.conflict !== conflict) {
      page.conflict = conflict;
      this.opts.log.warn('native', `another window plugin (${conflict}) is active in ${page.path || '/'}; pausing ZeroG in-window components to avoid conflicts`);
    }
    if (page.session.isOpen && ids.length) {
      await this.evaluate(page, 'globalThis.__zerogNative?.dispose(), globalThis.__zerogEnhance?.dispose(), true', 3000).catch(() => {});
      for (const id of ids) {
        await page.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: id }, 2000).catch(() => {});
      }
    }
  }

  /**
   * ZeroG's world in the window's current document. Same world name → same isolated world, so
   * asking is idempotent; the answer holds until the window loads a new document (frameNavigated,
   * or a call that finds the context gone), instead of costing two round trips before every call.
   */
  private contextId(page: Page): Promise<number> {
    if (page.ctxId !== null) return Promise.resolve(page.ctxId);
    if (page.ctxAsk) return page.ctxAsk;
    const ask = this.askContext(page);
    page.ctxAsk = ask;
    void ask
      .then((id) => {
        // A navigation while asking (it clears ctxAsk) makes the answer one for the old document.
        if (page.ctxAsk === ask) page.ctxId = id;
      })
      .catch(() => {})
      .finally(() => {
        if (page.ctxAsk === ask) page.ctxAsk = null;
      });
    return ask;
  }

  private async askContext(page: Page, worldName = WORLD): Promise<number> {
    const tree = await page.session.send<{ frameTree: { frame: { id: string; url: string } } }>('Page.getFrameTree');
    const { frame } = tree.frameTree;
    if (new URL(frame.url).origin !== page.origin) throw new Error('Antigravity window changed origin');
    const world = await page.session.send<{ executionContextId: number }>('Page.createIsolatedWorld', { frameId: frame.id, worldName, grantUniveralAccess: false });
    return world.executionContextId;
  }

  /** One CDP call in ZeroG's world; a context that went away with its document is asked for again, once. */
  private async inWorld<T>(page: Page, call: (contextId: number) => Promise<CdpValue>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const contextId = await this.contextId(page);
      let res: CdpValue;
      try {
        res = await call(contextId);
      } catch (error) {
        if (attempt === 0 && STALE_CONTEXT.test((error as Error).message)) {
          if (page.ctxId === contextId) page.ctxId = null;
          continue;
        }
        throw error;
      }
      if (res.exceptionDetails) throw new Error((res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'exception').split('\n')[0]);
      return res.result?.value as T;
    }
  }

  private evaluate<T>(page: Page, expression: string, timeoutMs = 5000): Promise<T> {
    return this.inWorld<T>(page, (contextId) => page.session.send<CdpValue>('Runtime.evaluate', { expression, contextId, returnByValue: true, awaitPromise: true }, timeoutMs));
  }

  /** Calls a function in ZeroG's world with JSON arguments: the page compiles nothing new per call. */
  private callIn<T>(page: Page, fn: string, args: unknown[], timeoutMs = 5000): Promise<T> {
    return this.inWorld<T>(page, (executionContextId) =>
      page.session.send<CdpValue>(
        'Runtime.callFunctionOn',
        { functionDeclaration: fn, executionContextId, arguments: args.map((value) => ({ value: value ?? null })), returnByValue: true, awaitPromise: true },
        timeoutMs,
      ),
    );
  }

  /**
   * Adds ZeroG's message binding to its own world only: Antigravity's scripts
   * and web content in other worlds never see it.
   */
  private async bind(page: Page): Promise<void> {
    if (!page.session.isOpen || !page.enhanceScriptId) return;
    const ctx = await this.contextId(page);
    if (ctx === page.bindingCtx) return;
    await page.session.send('Runtime.addBinding', { name: ENHANCE_BINDING, executionContextId: ctx });
    page.bindingCtx = ctx;
    page.lastFeed = '';
    // Where the window is now; the components also say so themselves on every route change.
    const where = await this.evaluate<{ path: string; hidden: boolean }>(page, '({ path: location.pathname, hidden: document.hidden })', 2000).catch(() => null);
    if (where) {
      const m = /^\/c\/([0-9a-f-]{36})/i.exec(where.path);
      page.conversationId = m ? m[1]!.toLowerCase() : null;
      page.hidden = where.hidden;
    }
    // Messages queued before the binding existed go out on the next feed.
    void this.pushFeed(page, true);
  }

  /**
   * Puts the components back when they are gone from a window this bridge still
   * runs in: another ZeroG copy that shared the window (a development server next
   * to the installed plugin) removes them when it stops, and the window itself
   * only runs them again after a reload. A tripped component keeps its global,
   * so this never undoes the error breaker.
   */
  private async heal(page: Page, config: BridgeConfig): Promise<void> {
    const want = { native: !!config.translate && !!page.scriptId, enhance: !!config.enhance && !!page.enhanceScriptId };
    if (!page.session.isOpen || (!want.native && !want.enhance) || Date.now() - page.healedAt < HEAL_EVERY_MS) return;
    const has = await this.evaluate<{ native: boolean; enhance: boolean } | null>(page, '({ native: !!globalThis.__zerogNative, enhance: !!globalThis.__zerogEnhance })', 2000);
    if (!has || ((has.native || !want.native) && (has.enhance || !want.enhance))) return;
    page.healedAt = Date.now();
    page.bindingCtx = null;
    this.opts.log.info('native', `components were removed from window ${page.path || '/'}; putting them back`);
    await this.inject(page, config);
  }

  /**
   * An earlier ZeroG install that Antigravity still runs draws into the same window components as
   * this one, and the two keep rebuilding each other's: the running effects flash. Its components
   * are stood down in their own world (worlds are shared by name within a page), which takes this
   * copy's components with it, so they are put back at once.
   */
  private async keepOutEarlier(page: Page, config: BridgeConfig): Promise<void> {
    const earlier = this.earlier;
    if (!earlier || !page.session.isOpen) return;
    const contextId = await this.askContext(page, earlier.world);
    const res = await page.session.send<{ result?: { value?: unknown } }>('Runtime.evaluate', { expression: earlier.script, contextId, returnByValue: true }, 3000);
    const done = Array.isArray(res.result?.value) ? res.result.value.length : 0;
    if (!done) return;
    this.opts.log.info('native', `an earlier ZeroG install ran its components in window ${page.path || '/'}; stood them down`);
    page.bindingCtx = null;
    await this.inject(page, config);
  }

  /** Registers one runtime for future reloads of the window and runs it in the current document. */
  private async install(page: Page, which: 'scriptId' | 'enhanceScriptId', source: string | null, dispose: string): Promise<unknown> {
    if (!source) {
      const old = page[which];
      if (old) await page.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: old }).catch(() => {});
      page[which] = null;
      if (old) await this.evaluate(page, `${dispose}, true`, 3000).catch(() => {});
      return null;
    }
    await this.register(page, which, source);
    return this.evaluate(page, source, 10_000);
  }

  /** Puts `source` in place of the runtime's registered script: it runs in the window's next documents only. */
  private async register(page: Page, which: 'scriptId' | 'enhanceScriptId', source: string): Promise<void> {
    const old = page[which];
    if (old) await page.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: old }).catch(() => {});
    page[which] = null;
    // Chromium also runs registered scripts in child frames and after navigation.
    const guarded = `if (window === window.top && location.origin === ${JSON.stringify(page.origin)}) {\n${source}\n}`;
    const added = await page.session.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: guarded, worldName: WORLD });
    page[which] = added.identifier;
  }

  /**
   * The components into one window. Once this bridge has put them in, a new config (a settings
   * change, heal, a queued install) goes to the running ones as an argument of configure(): the
   * window compiles nothing new. The script registered for its next documents is replaced only when
   * the config differs from the one it was made with, so a reload still starts with the newest
   * settings. Where no components of this version run in the document (something removed them),
   * the whole script goes in again.
   */
  private async installEnhance(page: Page, config: EnhanceConfig): Promise<unknown> {
    const key = JSON.stringify(config);
    if (!page.enhanceScriptId) {
      const stats = await this.install(page, 'enhanceScriptId', enhanceSource(config), 'globalThis.__zerogEnhance?.dispose()');
      page.enhanceSent = key;
      return stats;
    }
    if (page.enhanceSent !== key) {
      await this.register(page, 'enhanceScriptId', enhanceSource(config));
      page.enhanceSent = key;
    }
    const stats = await this.callIn<NativeEnhanceStats | null>(page, CONFIGURE_FN, [config], 10_000);
    return stats ?? this.evaluate(page, enhanceSource(config), 10_000);
  }

  /**
   * Puts the runtimes in; `which` limits it to the ones whose config changed. One install at a time
   * per window: settings changes (a slider sends many in a row), heal, tend and a reload can all ask
   * at once, and two installs that overlap both remove the same old script and each add one, so one
   * registration would stay in the window for good and come back on every reload, even after the
   * components are switched off. Each install waits for the one before it and uses the settings as
   * they are when its turn comes, so the newest settings win.
   */
  private inject(page: Page, _asked: BridgeConfig, which = { translate: true, enhance: true }): Promise<void> {
    const run = (page.injecting ?? Promise.resolve()).then(() => {
      if (!page.session.isOpen) return;
      const config = this.config();
      // Switched off meanwhile: apply() has already taken the components out.
      if (!config) return;
      return this.injectNow(page, config, which);
    });
    page.injecting = run.catch(() => {});
    return run;
  }

  private async injectNow(page: Page, config: BridgeConfig, which: { translate: boolean; enhance: boolean }): Promise<void> {
    try {
      if (which.translate) page.stats = (await this.install(page, 'scriptId', config.translate ? runtimeSource(config.translate) : null, 'globalThis.__zerogNative?.dispose()')) as RuntimeStats | null;
      if (which.enhance)
        page.enhanceStats = (
          config.enhance ? await this.installEnhance(page, config.enhance) : await this.install(page, 'enhanceScriptId', null, 'globalThis.__zerogEnhance?.dispose()')
        ) as NativeEnhanceStats | null;
      page.error = null;
      if (config.enhance) await this.bind(page);
      else page.bindingCtx = null;
    } catch (error) {
      page.error = (error as Error).message;
      this.note(`inject failed: ${page.error}`);
      throw error;
    }
  }

  // ── messages from the components ──────────────────────────────────────
  private onBinding(page: Page, params: { name?: string; payload?: string; executionContextId?: number }): void {
    if (params.name !== ENHANCE_BINDING || typeof params.payload !== 'string' || params.payload.length > MAX_CALL_CHARS) return;
    // Only ZeroG's own world has the binding; a stale context from before a reload is ignored.
    if (page.bindingCtx !== null && params.executionContextId !== page.bindingCtx) return;
    let payload = params.payload;
    // A long message comes in parts (enhance/wire.ts); a request whose message is turned away fails at once.
    if (payload.startsWith(PART_PREFIX)) {
      const got = page.inbox.take(payload, Date.now());
      for (const failed of got.failed) {
        this.note(`window message dropped: ${failed.reason}`);
        void this.reply(page, failed.request, false, failed.reason);
      }
      if (got.message === undefined) return;
      payload = got.message;
    }
    let msg: { op?: unknown; id?: unknown; args?: unknown; path?: unknown; hidden?: unknown; keys?: unknown; ids?: unknown };
    try {
      msg = JSON.parse(payload);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.op !== 'string') return;
    if (typeof msg.id === 'number' && Number.isSafeInteger(msg.id)) {
      const op = msg.op;
      void this.answer(page, msg.id, op, msg.args && typeof msg.args === 'object' ? (msg.args as Record<string, unknown>) : {}).catch((error) =>
        this.note(`window request ${op.slice(0, 40)} failed: ${(error as Error).message}`),
      );
      return;
    }
    switch (msg.op) {
      case 'hello':
      case 'route': {
        const id = typeof msg.id === 'string' && /^[0-9a-f-]{36}$/.test(msg.id) ? msg.id : null;
        page.conversationId = id;
        if (typeof msg.path === 'string') page.path = safePath(`http://x${msg.path}`) || page.path;
        if (typeof msg.hidden === 'boolean') page.hidden = msg.hidden;
        void this.pushFeed(page, true);
        break;
      }
      case 'visibility':
        page.hidden = msg.hidden === true;
        if (!page.hidden) void this.pushFeed(page, true);
        break;
      case 'anchors': {
        const version = hostVersionOf(this.lastProbe.browser);
        if (version && Array.isArray(msg.ids)) this.opts.compat?.seen(version, msg.ids.slice(0, 40));
        break;
      }
      case 'hostKeys':
        if (Array.isArray(msg.keys))
          for (const k of msg.keys.slice(0, 50)) {
            const parsed = typeof k === 'string' ? parseKeycap(k, process.platform === 'darwin') : null;
            if (parsed && this.hostKeys.size < 100) this.hostKeys.add(parsed);
          }
        break;
      default:
        break;
    }
  }

  private async answer(page: Page, id: number, op: string, args: Record<string, unknown>): Promise<void> {
    let ok = true;
    let data: unknown;
    try {
      // Only what the components themselves ask for: a script in the window that found the
      // binding gets no further into ZeroG's services than they do.
      if (!ALLOWED_REQUESTS.has(op)) throw new Error('unknown request');
      if (op === 'openZeroG') {
        if (!validRoute(args.route)) throw new Error('bad route');
        this.navigate(args.route);
        data = { ok: true };
      } else {
        if (!this.services) throw new Error('ZeroG is still starting');
        data = await this.services.call(op, args);
        // Marks and settings changed: the next feed shows it.
        page.lastFeed = '';
      }
    } catch (error) {
      ok = false;
      data = String((error as Error)?.message ?? error).slice(0, 300);
      // What failed and why, never what was asked: the arguments can hold the user's text.
      this.note(`window request ${op.slice(0, 40)} failed: ${String(data).slice(0, 160)}`);
    }
    await this.reply(page, id, ok, data);
  }

  /** Settles a request of the window's; a reply too large to hand over says so instead. */
  private async reply(page: Page, id: number, ok: boolean, data: unknown): Promise<void> {
    if (!page.session.isOpen) return;
    let size = 0;
    try {
      size = JSON.stringify(data ?? null)?.length ?? 0;
    } catch {
      // Not JSON (a cycle, a BigInt): the window could not take it either.
      size = Number.POSITIVE_INFINITY;
    }
    if (ok && size > MAX_REPLY_CHARS) {
      ok = false;
      data = Number.isFinite(size) ? 'the reply is too large to hand to the window' : 'the reply could not be handed to the window';
      this.note(`a reply to the window was dropped: ${Number.isFinite(size) ? `more than ${MAX_REPLY_CHARS} characters` : 'not JSON'}`);
    }
    await this.callIn(page, REPLY_FN, [id, ok, data ?? null], 5000).catch((error) => this.note(`reply failed: ${(error as Error).message}`));
  }

  // ── data for the components ───────────────────────────────────────────
  private startFeed(): void {
    if (this.feedTimer) return;
    this.feedTimer = setInterval(() => {
      for (const page of this.pages.values()) void this.pushFeed(page, false);
    }, FEED_MS);
    this.feedTimer.unref?.();
  }

  private stopFeed(): void {
    if (this.feedTimer) clearInterval(this.feedTimer);
    this.feedTimer = null;
  }

  private async pushFeed(page: Page, now: boolean): Promise<void> {
    if (!this.services || !page.enhanceScriptId || page.bindingCtx === null || page.feeding || !page.session.isOpen) return;
    if (!now && page.hidden && Date.now() - page.feedAt < HIDDEN_FEED_MS) return;
    page.feeding = true;
    try {
      const feed = await this.services.feed(page.conversationId);
      const text = JSON.stringify(feed);
      page.feedAt = Date.now();
      if (text === page.lastFeed) return;
      const delivered = await this.callIn<boolean>(page, FEED_FN, [{ ...feed, at: new Date().toISOString() }], 5000);
      if (delivered) page.lastFeed = text;
    } catch (error) {
      this.note(`feed: ${(error as Error).message}`);
    } finally {
      page.feeding = false;
    }
  }

  // ── opening ZeroG pages from the window ───────────────────────────────
  /** Asks every open ZeroG panel to show `route`. */
  navigate(route: string): void {
    // Time-based so numbers keep growing across restarts of ZeroG; panels remember the last one they saw.
    const now = Date.now();
    this.nav = { seq: Math.max(this.nav.seq + 1, now), route, at: now };
    for (const wake of [...this.navWaiters]) wake();
  }

  /**
   * Opens a conversation in Antigravity's window. Only possible while ZeroG is
   * attached to one (enhanced mode); the caller has validated the id.
   */
  async openConversation(id: string): Promise<{ opened: boolean; via?: 'link' | 'route' }> {
    const pages = [...this.pages.values()].filter((p) => p.session.isOpen).sort((a, b) => Number(a.hidden) - Number(b.hidden));
    // First a window whose list shows the conversation; failing that, the frontmost window's router.
    for (const needRow of [true, false]) {
      for (const page of needRow ? pages : pages.slice(0, 1)) {
        try {
          const via = await this.evaluate<string | null>(page, `(${openInWindow.toString()})(${JSON.stringify(id)}, ${needRow})`);
          if (via === 'link' || via === 'route') return { opened: true, via };
        } catch (error) {
          this.opts.log.warn('native', `opening a conversation failed: ${(error as Error).message}`);
        }
      }
    }
    return { opened: false };
  }

  /**
   * Puts text into the input box of Antigravity's window, after anything
   * already typed there. It is never sent: the user reviews it and presses
   * Enter. Needs the in-window components (they do the inserting).
   */
  async insertText(text: string): Promise<PromptInsertResult> {
    const pages = [...this.pages.values()].filter((p) => p.session.isOpen && !p.conflict).sort((a, b) => Number(a.hidden) - Number(b.hidden));
    if (!pages.length) return { inserted: false, reason: 'no-window' };
    let reason: PromptInsertResult['reason'] = 'no-input';
    for (const page of pages) {
      try {
        const r = await this.evaluate<string | null>(page, `globalThis.__zerogEnhance?.insert ? globalThis.__zerogEnhance.insert(${JSON.stringify(text)}) : 'off'`, 5000);
        if (r === 'ok') return { inserted: true };
        if (r === 'off') reason = 'off';
        else if (r === 'failed') reason = 'failed';
      } catch (error) {
        this.opts.log.warn('native', `inserting a prompt failed: ${(error as Error).message}`);
        reason = 'failed';
      }
    }
    return { inserted: false, reason };
  }

  /**
   * Shows system notifications through Antigravity's window, the way
   * Antigravity shows its own: only while none of its windows has focus
   * (`force` skips that check, for the test button). One window shows them.
   */
  async notify(notices: SystemNotice[], force = false): Promise<SystemNotifyResult> {
    const open = [...this.pages.values()].filter((p) => p.session.isOpen);
    if (!open.length) return 'no-window';
    const pages = open.filter((p) => p.enhanceScriptId).sort((a, b) => Number(a.hidden) - Number(b.hidden));
    if (!pages.length) return 'off';
    if (!force) {
      for (const page of pages) {
        const focused = await this.evaluate<boolean>(page, 'document.hasFocus()', 3000).catch(() => false);
        if (focused) return 'focused';
      }
    }
    let result: SystemNotifyResult = 'off';
    for (const page of pages) {
      try {
        const r = await this.evaluate<string | null>(page, `globalThis.__zerogEnhance?.notify ? globalThis.__zerogEnhance.notify(${JSON.stringify(notices)}) : 'off'`, 5000);
        if (r === 'shown') return 'shown';
        if (r === 'denied') result = 'denied';
        else if (r === 'failed') result = 'failed';
      } catch (error) {
        this.opts.log.warn('native', `showing a notification failed: ${(error as Error).message}`);
        result = 'failed';
      }
    }
    return result;
  }

  /**
   * Long-poll for the ZeroG UI: answers as soon as a request newer than
   * `after` exists (requests older than two minutes are dropped).
   */
  async nextNavigation(after: number, waitMs: number): Promise<{ seq: number; route: string | null }> {
    const fresh = () => this.nav.seq > after && Date.now() - this.nav.at < NAV_TTL_MS;
    if (!fresh()) {
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          this.navWaiters.delete(done);
          resolve();
        };
        const timer = setTimeout(done, waitMs);
        timer.unref?.();
        this.navWaiters.add(done);
      });
    }
    return fresh() ? { seq: this.nav.seq, route: this.nav.route } : { seq: this.nav.seq, route: null };
  }

  private drop(id: string): void {
    const page = this.pages.get(id);
    this.pages.delete(id);
    page?.session.close();
  }

  /** Puts every window back the way it was and disconnects. */
  private async detach(page: Page): Promise<void> {
    try {
      if (page.session.isOpen) {
        await this.evaluate(page, 'globalThis.__zerogNative?.dispose(), globalThis.__zerogEnhance?.dispose(), true', 3000).catch(() => {});
        for (const id of [page.scriptId, page.enhanceScriptId]) if (id) await page.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: id }, 2000).catch(() => {});
      }
    } finally {
      this.drop(page.id);
    }
  }

  private async detachAll(): Promise<void> {
    const pages = [...this.pages.values()];
    if (pages.length) this.opts.log.info('native', `restoring ${pages.length} Antigravity window(s)`);
    await Promise.all(pages.map((p) => this.detach(p)));
    this.applied = { translate: '', enhance: '' };
  }

  async shutdown(): Promise<void> {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.stopFeed();
    for (const wake of [...this.navWaiters]) wake();
    await this.detachAll();
  }

  /** Fresh status: re-probes the port and asks each attached window for its counters. */
  async status(): Promise<Omit<NativeStatus, 'launch'>> {
    if (this.ticking) await this.ticking.catch(() => {});
    const probe = this.running && this.lastProbe.state !== 'missing' ? this.lastProbe : await this.probe();
    const windows: NativeWindow[] = [];
    for (const page of this.pages.values()) {
      if (page.conflict) {
        windows.push({ path: page.path, attachedAt: page.attachedAt, stats: null, enhance: null, error: null, conflict: page.conflict });
        continue;
      }
      try {
        // The window navigates between home, conversations and settings: read where it is now.
        const now = await this.evaluate<{ stats: RuntimeStats | null; enhance: NativeEnhanceStats | null; href: string }>(
          page,
          '({ stats: globalThis.__zerogNative?.stats() ?? null, enhance: globalThis.__zerogEnhance?.stats() ?? null, href: location.href })',
          2000,
        );
        if (now) {
          page.stats = now.stats;
          page.enhanceStats = now.enhance;
          page.error = null;
        }
        if (now?.href) page.path = safePath(now.href) || page.path;
      } catch (error) {
        page.error = (error as Error).message;
      }
      windows.push({ path: page.path, attachedAt: page.attachedAt, stats: page.stats, enhance: page.enhanceStats, error: page.error });
    }
    const settings = this.opts.settings();
    const custom = Object.keys(this.opts.custom?.entries(settings.language) ?? {}).length;
    // With the translation on, its tables are in use anyway; otherwise say what is there without reading them.
    const builtIn = settings.nativeTranslate ? builtInTranslation(settings.language) !== null : hasBuiltInTranslation(settings.language);
    return {
      safeMode: this.safeMode,
      platform: process.platform,
      translate: {
        enabled: settings.nativeTranslate,
        language: settings.language,
        available: settings.nativeTranslate ? translationWith(settings.language, this.opts.custom) !== null : builtIn || custom > 0,
        builtIn,
        custom,
        collecting: this.collecting(),
      },
      enhance: { enabled: enhanceConfig(settings, this.opts.version) !== null, hostKeys: [...this.hostKeys].sort() },
      active: this.running,
      endpoint: { state: probe.state, port: probe.port ?? null, browser: probe.browser ?? null },
      windows,
      lastError: this.lastError,
      checkedAt: new Date().toISOString(),
    };
  }

  /** Untranslated UI strings seen in each window while collecting (the setting, or ZEROG_NATIVE_MISSES=1). */
  async misses(): Promise<string[]> {
    const all = new Set<string>();
    for (const page of this.pages.values()) {
      if (page.conflict) continue;
      const list = await this.evaluate<string[] | null>(page, 'globalThis.__zerogNative?.misses() ?? null').catch(() => null);
      for (const m of list ?? []) all.add(m);
    }
    return [...all].sort();
  }
}
