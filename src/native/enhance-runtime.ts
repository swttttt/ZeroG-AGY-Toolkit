/**
 * Components ZeroG adds to Antigravity's own window: context and quota beside
 * the input box, a stats line under it, run state on sidebar conversations,
 * turn summaries, quota in the model menu, quick actions and a command palette.
 *
 * Like the translation runtime it runs in ZeroG's isolated world: it shares the
 * DOM with Antigravity but none of its JavaScript. Everything it adds carries a
 * `data-zg` attribute and `dispose()` removes all of it. It never edits
 * Antigravity's own elements beyond one stylesheet and one attribute on the
 * input field (taller editor), both removed on dispose.
 *
 * Data comes from ZeroG through `feed()`; requests go out through a CDP
 * binding that exists only in this world. `nativeEnhance` must stay fully
 * self-contained: the bridge serialises it with Function.prototype.toString().
 */
import type {
  ContextRunway,
  CurrencyCode,
  NativeAccountPick,
  NativeCall,
  NativeCallsReply,
  NativeConversationFeed,
  NativeEnhanceStats,
  NativeFeed,
  NativeGitBranchesReply,
  NativeQuotaGroup,
  NativeRowState,
  NativeSubagentStats,
  NativeSubagentsReply,
  NativeThemePreset,
  NativeTaskFeed,
  NativeTodayReply,
  NativeTurnSummary,
  NativeUpdate,
  QuotaViewMode,
  SystemNotice,
  ToolKind,
} from '../shared/api.js';
import type { CometEngine, EffectLevel, EffectPalette } from '../shared/comet.js';

export interface EnhanceFeatures {
  inputBar: boolean;
  footer: boolean;
  sidebar: boolean;
  turnSummary: boolean;
  turnRail: boolean;
  modelQuota: boolean;
  quickActions: boolean;
  todayUsage: boolean;
  titleUnread: boolean;
  fileMenu: boolean;
  pasteToFile: boolean;
  palette: boolean;
  overview: boolean;
  runGlow: boolean;
  rowGlow: boolean;
  phaseOrb: boolean;
  replyStats: boolean;
  quotaHalo: boolean;
  autoExpandThinking?: boolean;
  autoCollapseMcp?: boolean;
}

export interface EnhanceStyle {
  density: 'native' | 'compact';
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  codeFont: string;
  userMessage: 'native' | 'accent' | 'wide';
  themePreset?: NativeThemePreset;
  accentColor?: string;
  borderRadius?: number;
  customCss?: string;
}

export interface EnhanceConfig {
  version: string;
  /** BCP 47 tag for number and date formatting. */
  lang: string;
  mac: boolean;
  /** Name of the CDP binding ZeroG exposes in this world. */
  binding: string;
  quotaView?: QuotaViewMode;
  features: EnhanceFeatures;
  style: EnhanceStyle;
  /** action → "Mod+Shift+K"; empty = none. */
  shortcuts: Record<string, string>;
  strings: Record<string, string>;
  /** Parts of Antigravity's window to watch for (compatibility check); see shared/host-anchors. */
  anchors?: { id: string; selector: string; vars?: string[] }[];
  /** DOM roots injected by other window plugins that ZeroG's observer ignores. */
  ignoreRoots?: string[];
  /** How the running effects look; see shared/comet. */
  effects?: { level: EffectLevel; palette: EffectPalette; speed: number; hideSpinner?: boolean };
  /** Quota halo: one line (the window with the least left) or two (short window inside, long one outside). */
  halo?: { rings: 'one' | 'two' };
  /** Which of ZeroG's parts of the overview panel show (with features.overview on); all when absent. */
  ov?: { context: boolean; task: boolean; subagents: boolean; keepOpen: boolean; pinNarrow?: boolean };
  /** Extra sidebar presentation options (creation dates, active group, per-project visible cap). */
  sidebar?: { showDate: boolean; activeGroup: boolean; projectLimit: number };
  /** Context ceiling target override (0 = model max, or 256000 / 500000 / 1000000). */
  contextTarget?: number;
  /** Stream-stall alert silence threshold in seconds (0 = off). */
  stallAlertSec?: number;
  /** Optional M6 AI helpers (thinking/title translation, Tab prediction, prompt boost). */
  ai?: { enabled: boolean; translateThinking: boolean; translateTitles: boolean; tabComplete: boolean; promptEnhance: boolean };
}

export type EnhanceStats = NativeEnhanceStats;

export interface EnhanceApi {
  version: string;
  configure(cfg: EnhanceConfig): void;
  feed(feed: NativeFeed): void;
  reply(id: number, ok: boolean, data: unknown): void;
  /** Puts text at the end of the input box (never sends it): 'ok', 'no-input' or 'failed'. */
  insert(text: string): Promise<'ok' | 'no-input' | 'failed'>;
  /** Shows system notifications from this window; 'denied' when Antigravity may not notify. */
  notify(list: SystemNotice[]): 'shown' | 'denied' | 'failed';
  dispose(): void;
  stats(): EnhanceStats;
}

/**
 * `cometFactory` is shared/comet's createCometEngine, passed in as source next to this function
 * (see native/enhance) because neither may reference anything outside itself.
 */
export function nativeEnhance(initial: EnhanceConfig, cometFactory?: () => CometEngine): EnhanceStats {
  const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
  const existing = g.__zerogEnhance;
  if (existing && existing.version === initial.version) {
    existing.configure(initial);
    return existing.stats();
  }
  existing?.dispose();

  const TRIP_AFTER = 25;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const KIND_ORDER = ['command', 'edit', 'read', 'search', 'browser', 'mcp', 'plan', 'other'];
  const KIND_KEY: Record<string, string> = { command: 'kCommand', edit: 'kEdit', read: 'kRead', search: 'kSearch', browser: 'kBrowser', mcp: 'kMcp', plan: 'kPlan', other: 'kOther' };
  // Lucide icon paths (ISC), drawn at 16 px with currentColor.
  const ICONS: Record<string, string> = {
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    split: '<path d="M16 3h5v5"/><path d="M8 3H3v5"/><path d="M12 22v-8.3a4 4 0 0 0-1.17-2.87L3 3"/><path d="m15 9 6-6"/>',
    chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    branch: '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
    zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    star: '<path d="M11.53 2.3a.53.53 0 0 1 .95 0l2.31 4.68a2.12 2.12 0 0 0 1.6 1.16l5.16.76a.53.53 0 0 1 .3.9l-3.74 3.64a2.12 2.12 0 0 0-.61 1.88l.88 5.14a.53.53 0 0 1-.77.56l-4.62-2.43a2.12 2.12 0 0 0-1.97 0L6.4 21.01a.53.53 0 0 1-.77-.56l.88-5.14a2.12 2.12 0 0 0-.61-1.88L2.16 9.79a.53.53 0 0 1 .29-.9l5.17-.76a2.12 2.12 0 0 0 1.6-1.16z"/>',
    fork: '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"/><path d="M12 12v3"/>',
    open: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    expand: '<path d="m21 21-6-6m6 6v-4.8m0 4.8h-4.8"/><path d="M3 16.2V21m0 0h4.8M3 21l6-6"/><path d="M21 7.8V3m0 0h-4.8M21 3l-6 6"/><path d="M3 7.8V3m0 0h4.8M3 3l6 6"/>',
    shrink: '<path d="m15 15 6 6m-6-6v4.8m0-4.8h4.8"/><path d="M9 19.8V15m0 0H4.2M9 15l-6 6"/><path d="M15 4.2V9m0 0h4.8M15 9l6-6"/><path d="M9 4.2V9m0 0H4.2M9 9 3 3"/>',
    message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    command: '<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"/>',
    text: '<path d="M17 6.1H3"/><path d="M21 12.1H3"/><path d="M15.1 18H3"/>',
    arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    user: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    up: '<circle cx="12" cy="12" r="10"/><path d="m16 12-4-4-4 4"/><path d="M12 16V8"/>',
    history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  };

  let cfg: EnhanceConfig = initial;
  let feedData: NativeFeed | null = null;
  /** Conversations that finished in the background and have not been opened since. */
  const unread = new Map<string, number>();
  let active = false;
  let observer: MutationObserver | null = null;
  let scheduled: ReturnType<typeof setTimeout> | null = null;
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let routeTimer: ReturnType<typeof setInterval> | null = null;
  let lastPath = '';
  let draft = '';
  let tall = false;
  /** Input-bar data changed while one of its popovers was open. */
  let stale = false;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let nextId = 0;
  const queue: string[] = [];
  let queueTimer: ReturnType<typeof setInterval> | null = null;
  const sentKeys = new Set<string>();
  const anchorSeen = new Set<string>();
  const listeners: Array<[EventTarget, string, EventListener, boolean]> = [];
  let root: HTMLElement | null = null;
  let pop: { el: HTMLElement; anchor: Element; pinned: boolean; owner: string; prefer: 'above' | 'below' | 'left'; hovered?: boolean } | null = null;
  /** A hover card closes a moment after the pointer leaves, so the pointer can move onto it. */
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  /** Live clocks in the overview's 任务 section. */
  let ovTimer: ReturnType<typeof setInterval> | null = null;
  let palette: { el: HTMLElement; input: HTMLInputElement; list: HTMLElement; items: PaletteItem[]; index: number; seq: number; mode: 'all' | 'prompts' } | null = null;
  let modal: HTMLElement | null = null;
  let previewModal: HTMLElement | null = null;
  let dropOverlay: HTMLElement | null = null;
  const wiredSearchInputs = new WeakSet<HTMLInputElement>();
  const autoToggled = new WeakSet<Element>();
  const expandedProjects = new WeakSet<Element>();
  const translatedThink = new WeakSet<Element>();
  const titleTrCache = new Map<string, string>();
  const titleTrPending = new Set<string>();
  let ghostTimer: ReturnType<typeof setTimeout> | null = null;
  let ghostSeq = 0;
  let ghostText = '';
  let ghostBox: HTMLElement | null = null;
  const stall = { convId: '', lastAt: Date.now(), lastSteps: -1, dismissedAt: 0 };
  const stats: EnhanceStats = { version: initial.version, active: false, renders: 0, busyMs: 0, maxMs: 0, errors: 0, tripped: null, startedAt: Date.now(), feedAt: null, mounted: [], anchors: [] };

  interface PaletteItem {
    group: string;
    label: string;
    detail?: string;
    hint?: string;
    icon: string;
    run: () => void | Promise<void>;
  }

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // ── text and numbers ──────────────────────────────────────────────────
  function t(key: string, params?: Record<string, string | number>): string {
    let s = cfg.strings[key] ?? key;
    if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
    return s;
  }
  const nf = (opts: Intl.NumberFormatOptions) => new Intl.NumberFormat(cfg.lang, opts);
  const num = (n: number) => nf({ maximumFractionDigits: 0 }).format(n);
  // Three significant digits read at a glance in every language: 6090万, 60.9M, 421万, 67.7K.
  const compact = (n: number) => (Math.abs(n) < 10_000 ? num(n) : nf({ notation: 'compact', maximumSignificantDigits: 3 }).format(n));
  /** The Token figure: new input plus output (thinking included), as tokensUsed in shared/api.ts. Cache reads are shown beside it, never added in. */
  const used = (u: { input: number; output: number }) => u.input + u.output;
  /** A Token tooltip: what the figure is made of, then the cache reads it leaves out. */
  const tokenTitle = (u: { input: number; cacheRead: number; output: number }, ...more: string[]) =>
    [`${t('statInput')} ${compact(u.input)}`, `${t('statOutput')} ${compact(u.output)}`, `${t('statCache')} ${t('notInTokens', { n: compact(u.cacheRead) })}`, ...more].filter(Boolean).join('\n');
  /**
   * A share as a percentage, whole above 10%. Just short of all keeps a decimal, cut down, never rounded up:
   * a little use leaves the 5-hour window at 99.5%, which must not read as an untouched 100%.
   */
  const pct = (f: number) => {
    const nearAll = f > 0.99 && f < 1;
    return nf({ style: 'percent', maximumFractionDigits: (f < 0.1 && f > 0) || nearAll ? 1 : 0 }).format(nearAll ? Math.floor(f * 1000) / 1000 : f);
  };
  const money = (c: { amount: number; currency: CurrencyCode }) => nf({ style: 'currency', currency: c.currency, maximumFractionDigits: c.amount < 1 ? 3 : 2 }).format(c.amount);
  const secs = (ms: number) => nf({ style: 'unit', unit: 'second', unitDisplay: 'narrow', maximumFractionDigits: 1 }).format(ms / 1000);
  function duration(ms: number): string {
    const unit = (n: number, u: string) => nf({ style: 'unit', unit: u, unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(n);
    if (ms < 60_000) return unit(Math.max(0, Math.round(ms / 1000)), 'second');
    const min = Math.round(ms / 60_000);
    if (min < 60) return unit(min, 'minute');
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h >= 48) return unit(Math.round(h / 24), 'day');
    return m ? `${unit(h, 'hour')} ${unit(m, 'minute')}` : unit(h, 'hour');
  }
  /** 0:42, 12:05, 1:02:05 — for live timers. */
  function clock(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const two = (n: number) => String(n).padStart(2, '0');
    return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
  }
  /** 14:20 today, 周日 00:00 within the week, else the date. */
  function resetClock(iso: string | undefined): string | null {
    const at = new Date(iso ?? '');
    if (!Number.isFinite(at.getTime())) return null;
    const now = new Date();
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((day(at) - day(now)) / 86_400_000);
    const hm = new Intl.DateTimeFormat(cfg.lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
    if (days <= 0) return hm;
    if (days < 7) return `${new Intl.DateTimeFormat(cfg.lang, { weekday: 'short' }).format(at)} ${hm}`;
    return new Intl.DateTimeFormat(cfg.lang, { month: 'short', day: 'numeric' }).format(at);
  }
  function until(iso: string | undefined): string | null {
    const at = Date.parse(iso ?? '');
    if (!Number.isFinite(at)) return null;
    return duration(Math.max(0, at - Date.now()));
  }
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  /**
   * A host element's text, or an attribute, as Antigravity wrote it. When ZeroG translates
   * Antigravity's interface (its translation runtime shares this isolated world), "Thought for 4s"
   * reads "思考時間：4秒" on the page; matching the host's own English keeps every language working.
   */
  type HostSource = { source?: (node: Node) => string; sourceAttr?: (el: Element, name: string) => string | null };
  const hostSource = () => g.__zerogNative as HostSource | undefined;
  function hostText(node: Node | null | undefined): string {
    if (!node) return '';
    const read = hostSource()?.source;
    if (typeof read === 'function') {
      try {
        return read(node);
      } catch {
        // fall back to the page's text
      }
    }
    return node.textContent ?? '';
  }
  function hostAttr(elNode: Element, name: string): string {
    const read = hostSource()?.sourceAttr;
    if (typeof read === 'function') {
      try {
        return read(elNode, name) ?? '';
      } catch {
        // fall back to the page's attribute
      }
    }
    return elNode.getAttribute(name) ?? '';
  }
  /** Antigravity's thinking blocks; the Chinese labels come from other plugins' translations. */
  const THINKING_LABEL = /^(thought|thinking|已思考|思考过程|思考中|推理)/i;

  // ── DOM helpers ───────────────────────────────────────────────────────
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function icon(name: string, size = 14): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    // Static markup from ICONS only; never user text.
    svg.innerHTML = ICONS[name] ?? '';
    return svg;
  }
  /** Every ZeroG node: tagged for cleanup and kept away from the translation runtime. */
  function mark<T extends Element>(e: T, kind: string): T {
    e.setAttribute('data-zg', kind);
    e.setAttribute('data-zerog-keep', '');
    e.setAttribute('translate', 'no');
    return e;
  }
  function on(target: EventTarget, type: string, fn: EventListener, capture = false): void {
    target.addEventListener(type, fn, capture);
    listeners.push([target, type, fn, capture]);
  }
  const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function setText(e: Element, text: string): void {
    if (e.textContent !== text) e.textContent = text;
  }

  // ── messaging with ZeroG ──────────────────────────────────────────────
  function post(msg: Record<string, unknown>): void {
    const data = JSON.stringify(msg);
    const fn = g[cfg.binding];
    if (typeof fn === 'function' && !queue.length) {
      try {
        (fn as (s: string) => void)(data);
        return;
      } catch {
        // fall through to the queue
      }
    }
    if (queue.length < 50) queue.push(data);
    if (!queueTimer) {
      let tries = 0;
      queueTimer = setInterval(() => {
        const f = g[cfg.binding];
        if (typeof f === 'function') {
          while (queue.length) (f as (s: string) => void)(queue.shift()!);
        }
        if (!queue.length || ++tries > 60) {
          if (queueTimer) clearInterval(queueTimer);
          queueTimer = null;
          queue.length = 0;
        }
      }, 500);
    }
  }
  function rpc<T = unknown>(op: string, args: Record<string, unknown> = {}, timeoutMs = 20_000): Promise<T> {
    const id = ++nextId;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(t('timeout')));
      }, timeoutMs);
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      post({ id, op, args });
    });
  }
  const errText = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 160);

  function currentId(): string | null {
    const m = /^\/c\/([0-9a-f-]{36})/i.exec(location.pathname);
    return m ? m[1]!.toLowerCase() : null;
  }
  function checkRoute(): void {
    const path = location.pathname;
    if (path === lastPath) return;
    lastPath = path;
    closePop();
    post({ op: 'route', path, id: currentId() });
  }

  // ── stylesheet ────────────────────────────────────────────────────────
  function css(): string {
    const s = cfg.style;
    const out: string[] = [];
    // ZeroG's own nodes, styled with Antigravity's tokens so they follow its theme.
    out.push(`
[data-zg]{box-sizing:border-box;font-family:inherit}
[data-zg="input"]{display:inline-flex;align-items:center;gap:2px;min-width:0;flex-shrink:1;overflow:hidden}
[data-zg="input-r"]{display:inline-flex;align-items:center;flex-shrink:0}
[data-zg="input-r"] [data-zg-chip]{padding:0 6px}
[data-zg-chip]{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 7px;border-radius:9999px;font-size:12px;line-height:1;color:var(--muted-foreground);white-space:nowrap;cursor:default;border:0;background:transparent;font-variant-numeric:tabular-nums;transition:background-color .15s,color .15s}
button[data-zg-chip]{cursor:pointer}
[data-zg-chip]:hover{background:var(--secondary);color:var(--foreground)}
[data-zg-chip][data-tone="notice"]{color:var(--warning)}
[data-zg-chip][data-tone="warn"]{color:var(--warning)}
[data-zg-chip][data-tone="critical"]{color:var(--error)}
[data-zg-chip] svg{flex-shrink:0}
[data-zg-ring] circle{fill:none;stroke-width:3}
[data-zg-ring] .zg-track{stroke:currentColor;opacity:.22}
[data-zg-ring] .zg-arc{stroke:currentColor;stroke-linecap:round;transform:rotate(-90deg);transform-origin:50% 50%;transition:stroke-dashoffset .4s}
[data-zg-gauge] .zg-shell{fill:none;stroke:currentColor;stroke-width:1.4;opacity:.6}
[data-zg-gauge] .zg-level{fill:currentColor}
[data-zg="footer"]{position:absolute;left:14px;right:14px;top:calc(100% + 4px);height:16px;display:flex;align-items:center;justify-content:flex-end;gap:16px;font-size:12px;line-height:16px;color:var(--muted-foreground);white-space:nowrap;overflow:hidden;pointer-events:none;font-variant-numeric:tabular-nums}
[data-zg="footer"].zg-inline{position:static;margin:4px 14px 0}
[data-zg="footer"] > *{pointer-events:auto;display:inline-flex;align-items:center;gap:5px;min-width:0}
[data-zg="footer"] > .zg-foot-stats{flex-shrink:0}
[data-zg="footer"] svg{flex-shrink:0;opacity:.8}
[data-zg="footer"] .zg-trunc{overflow:hidden;text-overflow:ellipsis;max-width:180px}
[data-zg="footer"] button{all:unset;pointer-events:auto;display:inline-flex;align-items:center;gap:5px;cursor:pointer;border-radius:4px;min-width:0}
[data-zg="footer"] button:hover{color:var(--foreground)}
[data-zg="footer"] button:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
[data-zg="footer"] .zg-warn{color:var(--warning)}
[data-zg="footer"] .zg-bad{color:var(--error)}
[data-zg="row"]{display:inline-flex;align-items:center;gap:4px;flex-shrink:0;margin-left:4px;font-size:11px;line-height:1;color:var(--muted-foreground);font-variant-numeric:tabular-nums;white-space:nowrap}
[data-zg="row"][data-state="waiting"]{color:var(--warning)}
[data-zg="row"] .zg-dot{width:6px;height:6px;border-radius:9999px;background:currentColor;flex-shrink:0}
[data-zg="row"][data-state="running"] .zg-dot{background:var(--primary);animation:zg-pulse 1.6s ease-in-out infinite}
[data-zg="row"][data-state="done"] .zg-dot{background:var(--primary)}
[data-zg="row"] .zg-t:empty{display:none}
[data-zg="row"] .zg-sub{display:inline-flex;align-items:center;gap:2px;margin-left:2px}
[data-zg="row"] .zg-sub svg{flex:none;opacity:.8}
html[data-zg-quiet] [data-testid="conversation-row-sidebar"]:has(> [data-zg="rowglow"]:not([data-leaving])) [data-testid="status-loading-spinner"]{display:none}
[data-zg="group"]{width:6px;height:6px;border-radius:9999px;flex-shrink:0;display:inline-block}
@keyframes zg-pulse{0%,100%{opacity:1}50%{opacity:.35}}
[data-zg="glow"],[data-zg="rowglow"]{position:absolute;inset:0;border-radius:inherit;pointer-events:none}
[data-zg="glow"]{z-index:0}
[data-zg="footer"] > [data-zg="phase"]{margin-right:auto;flex-shrink:1;gap:6px}
[data-zg="phase"] canvas{width:16px;height:16px;flex-shrink:0}
[data-zg="phase"][data-state="waiting"]{color:var(--warning)}
[data-zg="phase"] .zg-phase__what{flex-shrink:0}
[data-zg="phase"] .zg-phase__target{overflow:hidden;text-overflow:ellipsis;max-width:220px;opacity:.75}
@media (prefers-reduced-motion: reduce){[data-zg="row"] .zg-dot{animation:none}[data-zg-ring] .zg-arc{transition:none}}
[data-zg="turn"]{display:inline-flex;align-items:center;gap:6px;margin-left:6px;font-size:12px;color:var(--muted-foreground);white-space:nowrap;overflow:hidden;min-width:0;font-variant-numeric:tabular-nums}
[data-zg="turn"] .zg-bad{color:var(--error)}
[data-zg="turn"] .zg-sep{opacity:.5}
[data-zg="rail"]{position:absolute;right:1px;width:14px;z-index:5;cursor:pointer;opacity:.6;transition:opacity .15s}
[data-zg="rail"]:hover{opacity:1}
[data-zg="rail"]::before{content:"";position:absolute;top:0;bottom:0;right:5px;width:2px;border-radius:2px;background:var(--border)}
[data-zg="rail"] i{position:absolute;right:4px;width:4px;height:2px;margin-top:-1px;border-radius:1px;background:var(--muted-foreground);opacity:.55;transition:width .12s,right .12s}
[data-zg="rail"] b{position:absolute;right:1px;width:10px;border-radius:4px;background:var(--foreground);opacity:.07;pointer-events:none;transition:top .12s,height .12s}
[data-zg="rail"] i[data-in]{opacity:1}
[data-zg="rail"] i[data-k="edit"]{opacity:1;background:var(--primary)}
[data-zg="rail"] i[data-k="err"]{opacity:1;width:6px;height:6px;margin-top:-3px;right:3px;border-radius:50%;background:var(--error)}
[data-zg="rail"]:hover i:not([data-k="err"]){width:8px}
[data-zg="rail"] i[data-hot]:not([data-k="err"]){width:12px;opacity:1}
[data-zg="rail"] i[data-hot][data-k="err"]{width:8px;height:8px;margin-top:-4px;right:2px}
@media (prefers-reduced-motion: reduce){[data-zg="rail"],[data-zg="rail"] i,[data-zg="rail"] b{transition:none}}
.zg-pop .zg-rail-q{margin-bottom:4px;color:var(--foreground);overflow-wrap:anywhere}
.zg-pop .zg-rail-s{color:var(--muted-foreground);font-size:11.5px;font-variant-numeric:tabular-nums}
.zg-pop .zg-rail-s .zg-bad{color:var(--error)}
[data-zg="mq"]{margin-left:6px;font-size:11px;padding:1px 6px;border-radius:9999px;background:var(--secondary);color:var(--muted-foreground);font-variant-numeric:tabular-nums;flex-shrink:0}
[data-zg="mq"][data-tone="warn"]{color:var(--warning)}
[data-zg="mq"][data-tone="critical"]{color:var(--error)}
[data-zg="qa"]{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;border:0;background:transparent;color:var(--muted-foreground);cursor:pointer}
[data-zg="qa"]:hover,[data-zg="qa"][aria-expanded="true"]{background:var(--secondary);color:var(--foreground)}
[data-zg="qa"]:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="today"]{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border-radius:9999px;border:0;background:transparent;color:var(--muted-foreground);font:inherit;font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer}
[data-zg="today"]:hover,[data-zg="today"][aria-expanded="true"]{background:var(--secondary);color:var(--foreground)}
[data-zg="today"]:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="today"] svg{flex:none}
[data-zg="today"] .zg-t:empty{display:none}
[data-zg="upd"]{display:inline-flex;align-items:center;gap:5px;height:24px;margin:0 2px;padding:0 9px;border-radius:9999px;border:0;background:color-mix(in srgb,var(--primary) 14%,transparent);color:var(--primary);font:inherit;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer;transition:background .15s}
[data-zg="upd"]:hover{background:color-mix(in srgb,var(--primary) 24%,transparent)}
[data-zg="upd"]:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="upd"] svg{flex:none}
[data-zg="upd"][data-busy]{cursor:progress}
[data-zg="upd"] .zg-ring circle{fill:none;stroke-width:3}
[data-zg="upd"] .zg-ring circle:first-child{stroke:color-mix(in srgb,var(--primary) 28%,transparent)}
[data-zg="upd"] .zg-ring circle:last-child{stroke:currentColor;stroke-linecap:round;transform:rotate(-90deg);transform-origin:center;transition:stroke-dashoffset .3s ease}
[data-zg="upd"] .zg-ring[data-spin]{animation:zg-spin 1s linear infinite}
[data-zg="upd-dock"]{position:fixed;inset-inline-end:20px;bottom:20px;width:368px;max-width:calc(100vw - 40px);border-radius:16px;border:1px solid var(--border);background:var(--card);color:var(--foreground);box-shadow:0 20px 50px rgba(0,0,0,.28),0 2px 6px rgba(0,0,0,.10);font-size:13px;line-height:1.45;animation:zg-dock-in .24s cubic-bezier(.2,.8,.2,1)}
@keyframes zg-dock-in{from{opacity:0;transform:translateY(12px) scale(.985)}}
.zg-pop.zg-uc-pop{width:368px;max-width:calc(100vw - 16px);padding:0;border-radius:16px}
.zg-uc__head{display:flex;align-items:flex-start;gap:12px;padding:16px 16px 0}
.zg-uc__badge{flex:none;width:36px;height:36px;border-radius:10px;display:grid;place-items:center;color:var(--primary);background:color-mix(in srgb,var(--primary) 15%,transparent)}
.zg-uc__badge[data-tone="mark"]{background:none;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.zg-uc__badge[data-tone="ok"]{color:#1f9d55;background:color-mix(in srgb,#1f9d55 15%,transparent)}
.zg-uc__badge[data-tone="bad"]{color:var(--error);background:color-mix(in srgb,var(--error) 14%,transparent)}
.zg-uc__titles{flex:1;min-width:0}
.zg-uc__title{font-size:14px;font-weight:600;line-height:1.35;color:var(--foreground);overflow-wrap:anywhere}
.zg-uc__sub{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:5px;font-size:12px;color:var(--muted-foreground)}
.zg-uc__ver{display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border-radius:9999px;background:var(--secondary);color:var(--foreground);font:500 11.5px/18px ui-monospace,"SF Mono","Cascadia Mono",Consolas,monospace;font-variant-numeric:tabular-nums}
.zg-uc__ver s{text-decoration:none;color:var(--muted-foreground)}
.zg-uc__ver span{color:var(--muted-foreground)}
.zg-uc__ver b{font-weight:600}
.zg-uc__tag{padding:0 7px;border-radius:9999px;font-size:11px;line-height:18px;font-weight:500;color:var(--warning);background:color-mix(in srgb,var(--warning) 14%,transparent)}
.zg-uc__tag[data-tone="bad"]{color:var(--error);background:color-mix(in srgb,var(--error) 14%,transparent)}
.zg-uc__x{all:unset;flex:none;box-sizing:border-box;width:26px;height:26px;margin:-5px -7px 0 0;border-radius:7px;display:grid;place-items:center;color:var(--muted-foreground);cursor:pointer}
.zg-uc__x:hover{background:var(--secondary);color:var(--foreground)}
.zg-uc__x:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
.zg-uc__notes{list-style:none;margin:14px 0 0;padding:0 16px;display:flex;flex-direction:column;gap:8px}
.zg-uc__note{display:flex;align-items:baseline;gap:9px;min-width:0}
.zg-uc__kind{flex:none;min-width:34px;box-sizing:border-box;padding:0 6px;border-radius:5px;font-size:11px;line-height:18px;font-weight:500;text-align:center;color:var(--muted-foreground);background:var(--secondary)}
.zg-uc__kind[data-kind="added"]{color:var(--primary);background:color-mix(in srgb,var(--primary) 13%,transparent)}
.zg-uc__kind[data-kind="fixed"]{color:#1f9d55;background:color-mix(in srgb,#1f9d55 13%,transparent)}
.zg-uc__kind[data-kind="security"]{color:var(--error);background:color-mix(in srgb,var(--error) 13%,transparent)}
.zg-uc__text{flex:1;min-width:0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;color:var(--foreground);overflow-wrap:anywhere}
.zg-uc__more{display:flex;align-items:center;gap:10px;margin:10px 16px 0;font-size:12px;color:var(--muted-foreground)}
.zg-uc__link{all:unset;display:inline-flex;align-items:center;gap:3px;color:var(--foreground);cursor:pointer;border-radius:4px}
.zg-uc__link:hover{color:var(--primary)}
.zg-uc__link svg:dir(rtl){transform:scaleX(-1)}
.zg-uc__link:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-uc__err{display:flex;align-items:flex-start;gap:8px;margin:14px 16px 0;padding:9px 11px;border-radius:10px;font-size:12.5px;color:var(--error);background:color-mix(in srgb,var(--error) 10%,transparent)}
.zg-uc__err svg{flex:none;margin-top:2px}
.zg-uc__err b{display:block;font-weight:500}
.zg-uc__err span{display:block;color:color-mix(in srgb,var(--error) 75%,var(--muted-foreground));overflow-wrap:anywhere}
.zg-uc__foot{margin-top:16px;padding:12px 16px 16px;border-top:1px solid var(--border)}
.zg-uc__trust{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-bottom:12px;font-size:11.5px;color:var(--muted-foreground)}
.zg-uc__trust span{display:inline-flex;align-items:center;gap:4px}
.zg-uc__trust svg{flex:none}
.zg-uc__trust [data-tone="ok"]{color:#1f9d55}
.zg-uc__actions{display:flex;align-items:center;gap:8px}
.zg-uc__skip{all:unset;margin-inline-end:auto;padding:4px 2px;border-radius:4px;font-size:12.5px;color:var(--muted-foreground);cursor:pointer}
.zg-uc__skip:hover{color:var(--foreground)}
.zg-uc__skip:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-uc__actions .zg-btn{height:32px;padding:0 14px;border-radius:9px;font-weight:500}
.zg-uc__actions .zg-btn:first-child{margin-inline-start:auto}
.zg-uc__actions .zg-uc__skip + .zg-btn{margin-inline-start:0}
.zg-uc__actions .zg-btn--primary{background:var(--primary);color:#fff;border-color:transparent}
.zg-uc__actions .zg-btn--primary:hover{background:var(--primary);opacity:.9}
.zg-uc__prog{font-size:12.5px}
.zg-uc__progline{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:8px;font-variant-numeric:tabular-nums}
.zg-uc__progline span:last-child{color:var(--muted-foreground);font-size:12px}
.zg-uc__bar{height:6px;border-radius:9999px;overflow:hidden;background:var(--secondary)}
.zg-uc__bar i{display:block;height:100%;border-radius:inherit;background:var(--primary);transition:width .35s ease}
.zg-uc__bar[data-indet] i{width:34%;animation:zg-indet 1.15s ease-in-out infinite}
@keyframes zg-indet{from{transform:translateX(-105%)}to{transform:translateX(300%)}}
.zg-uc__steps{display:flex;gap:6px;margin-top:11px;font-size:11.5px;color:var(--muted-foreground)}
.zg-uc__step{flex:1;display:flex;align-items:center;gap:5px;min-width:0;white-space:nowrap}
.zg-uc__step i{flex:none;box-sizing:border-box;width:14px;height:14px;border-radius:50%;border:1.5px solid currentColor;display:grid;place-items:center;opacity:.6}
.zg-uc__step[data-s="done"]{color:var(--foreground)}
.zg-uc__step[data-s="done"] i{opacity:1;border-color:var(--primary);background:var(--primary);color:#fff}
.zg-uc__step[data-s="active"]{color:var(--primary);font-weight:500}
.zg-uc__step[data-s="active"] i{opacity:1;animation:zg-pulse 1.2s ease-in-out infinite}
.zg-uc__note-line{margin-bottom:12px;font-size:12.5px;color:var(--muted-foreground)}
[data-zg="upd-dock"] > :last-child:not(.zg-uc__foot),.zg-uc-pop > :last-child:not(.zg-uc__foot){margin-bottom:16px}
@media (prefers-reduced-motion: reduce){[data-zg="upd-dock"]{animation:none}[data-zg="upd"] .zg-ring[data-spin],.zg-uc__step[data-s="active"] i{animation:none}.zg-uc__bar[data-indet] i{animation:none;width:100%;opacity:.5}}
.zg-week{margin-top:16px}
.zg-week .zg-chart rect[data-k="day"]{fill:color-mix(in srgb,var(--foreground) 16%,transparent)}
.zg-week .zg-chart rect[data-k="today"]{fill:var(--primary)}
.zg-week .zg-chart[data-hover] .zg-col:not([data-on]) rect{opacity:.45}
.zg-week__days{display:flex;margin-top:4px;font-size:11px;color:var(--muted-foreground)}
.zg-week__days span{flex:1;text-align:center}
.zg-week__days span[data-today]{color:var(--foreground)}
.zg-todayq{margin-top:16px}
.zg-todayq__name{margin-bottom:8px;font-size:12px;color:var(--muted-foreground)}
[data-zg="root"]{position:fixed;inset:0;pointer-events:none;z-index:2147483000;font-size:13px;color:var(--foreground)}
[data-zg="root"] > *{pointer-events:auto}
.zg-pop{position:fixed;min-width:300px;max-width:400px;padding:16px 18px 17px;border-radius:14px;border:1px solid var(--border);background:var(--card);color:var(--foreground);box-shadow:0 10px 28px rgba(0,0,0,.12),0 1px 2px rgba(0,0,0,.04);font-size:13px;line-height:1.45}
.zg-pop h4{margin:0 0 6px;font-size:12.5px;font-weight:400;color:var(--muted-foreground)}
.zg-pop__head{display:flex;align-items:center;justify-content:space-between;gap:20px;margin:0 0 14px}
.zg-pop__title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--muted-foreground)}
.zg-pop__more{all:unset;flex-shrink:0;display:inline-flex;align-items:center;gap:3px;font-size:12px;color:var(--foreground);cursor:pointer;border-radius:4px}
.zg-pop__more:hover{color:var(--primary)}
.zg-pop__more:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-pop .zg-kv{display:grid;grid-template-columns:auto 1fr;gap:3px 16px}
.zg-pop .zg-kv dt{color:var(--muted-foreground)}
.zg-pop .zg-kv dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.zg-meter + .zg-meter{margin-top:14px}
.zg-ctx__sum{display:flex;align-items:baseline;justify-content:space-between;gap:24px}
.zg-ctx__used[data-tone="warn"]{color:var(--warning)}
.zg-ctx__used[data-tone="critical"]{color:var(--error)}
.zg-ctx__of{color:var(--muted-foreground);font-variant-numeric:tabular-nums;white-space:nowrap}
.zg-stack{display:flex;height:5px;margin:8px 0 14px;border-radius:9999px;overflow:hidden}
.zg-stack > i{display:block;flex:none;height:100%;min-width:3px;margin-right:2px}
.zg-stack > i[data-part="free"]{flex:1 1 0;min-width:0;margin-right:0}
[data-part="msg"]{background:var(--primary)}
[data-part="tools"]{background:light-dark(#f47230,#e76624)}
[data-part="sys"]{background:light-dark(#00b894,#00a888)}
[data-part="skills"]{background:light-dark(#f2a600,#d28e05)}
[data-part="other"]{background:color-mix(in srgb,var(--foreground) 34%,transparent)}
[data-part="free"]{background:color-mix(in srgb,var(--foreground) 10%,transparent)}
[data-part="warn"]{background:var(--warning)}
[data-part="critical"]{background:var(--error)}
.zg-parts{display:grid;grid-template-columns:10px minmax(0,1fr) auto 3.6em;align-items:center;gap:7px 10px;font-variant-numeric:tabular-nums}
.zg-sw{width:10px;height:10px;border-radius:3px}
.zg-parts__name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-parts__n{text-align:right;color:var(--muted-foreground)}
.zg-parts__p{text-align:right}
.zg-ctx__line{margin-top:14px}
.zg-ctx__line[data-tone="warn"]{color:var(--warning)}
.zg-ctx__line[title]{cursor:help}
.zg-ctx__meta{margin-top:6px;font-size:12px;color:var(--muted-foreground)}
[data-zg="ov"] [data-zg-badge][data-tone]{opacity:1}
[data-zg="ov"] [data-zg-badge][data-tone="warn"]{color:var(--warning)}
[data-zg="ov"] [data-zg-badge][data-tone="critical"]{color:var(--error)}
.zg-ov{padding:6px 8px 4px;font-size:13px;line-height:1.45}
.zg-ov .zg-stack{margin:8px 0 12px}
.zg-ov .zg-ctx__line{margin-top:12px}
.zg-ov .zg-ctx__meta{display:flex;align-items:baseline;gap:8px}
.zg-ov__more{margin-left:auto;padding:0;border:0;background:none;font:inherit;color:var(--muted-foreground);cursor:pointer;white-space:nowrap}
.zg-ov__more:hover{color:var(--foreground)}
.zg-ov__more:focus-visible{outline:1px solid var(--ring,var(--primary));outline-offset:2px;border-radius:3px}
[data-zg="ov-task"] [data-zg-badge][data-tone]{opacity:1}
[data-zg="ov-task"] [data-zg-badge][data-tone="warn"]{color:var(--warning)}
.zg-ov__foot{display:flex;align-items:baseline;gap:8px;margin-top:12px;font-size:12px;color:var(--muted-foreground)}
.zg-task__now{display:flex;align-items:baseline;gap:6px;min-width:0}
.zg-task__dot{flex:none;align-self:center;width:7px;height:7px;border-radius:50%;background:color-mix(in srgb,var(--foreground) 28%,transparent)}
.zg-task__now[data-state="running"] .zg-task__dot{background:var(--primary);animation:zg-breath 1.8s ease-in-out infinite}
.zg-task__now[data-state="waiting"] .zg-task__dot{background:var(--warning);animation:zg-breath 1.8s ease-in-out infinite}
.zg-task__what{flex:none;font-weight:500}
.zg-task__target{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted-foreground)}
.zg-task__clock{flex:none;margin-left:auto;padding-left:8px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
@keyframes zg-breath{0%,100%{opacity:1}50%{opacity:.35}}
.zg-plan{margin-top:14px}
.zg-plan__head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px;font-size:12px;color:var(--muted-foreground)}
.zg-plan__n{color:var(--foreground);font-variant-numeric:tabular-nums}
.zg-plan__bar{display:flex;gap:2px;height:4px}
.zg-plan__bar i{flex:1 1 0;min-width:2px;border-radius:2px;background:color-mix(in srgb,var(--foreground) 10%,transparent)}
.zg-plan__bar i[data-s="done"]{background:var(--primary)}
.zg-plan__bar i[data-s="active"]{background:color-mix(in srgb,var(--primary) 45%,transparent)}
.zg-plan__list{display:grid;gap:4px;margin:10px 0 0;padding:0;list-style:none;font-size:12.5px;line-height:18px}
.zg-plan__list li{display:flex;align-items:center;gap:8px;min-width:0;color:var(--muted-foreground)}
.zg-plan__list li > span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-plan__list li[data-s="active"]{color:var(--foreground)}
.zg-plan__mark{flex:none;box-sizing:border-box;width:9px;height:9px;border-radius:50%;border:1.5px solid color-mix(in srgb,var(--foreground) 26%,transparent)}
.zg-plan__list li[data-s="done"] .zg-plan__mark{border-color:color-mix(in srgb,var(--primary) 70%,transparent);background:color-mix(in srgb,var(--primary) 70%,transparent)}
.zg-plan__list li[data-s="active"] .zg-plan__mark{border-color:var(--primary);background:radial-gradient(circle,var(--primary) 0 1.8px,transparent 2.2px)}
.zg-plan__list .zg-plan__more{padding-left:17px;font-size:12px}
.zg-trail{margin-top:14px}
.zg-trail .zg-chart{cursor:default}
.zg-trail .zg-chart__read{line-height:17px;min-height:34px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.zg-chart rect[data-k="change"]{fill:var(--primary)}
.zg-chart rect[data-k="run"]{fill:light-dark(#f47230,#e76624)}
.zg-chart rect[data-k="look"]{fill:color-mix(in srgb,var(--foreground) 30%,transparent)}
.zg-chart rect[data-k="error"]{fill:var(--error)}
.zg-chart rect[data-k="wait"]{fill:var(--warning)}
.zg-chart rect[data-k="cancelled"]{fill:none;stroke:color-mix(in srgb,var(--foreground) 34%,transparent);stroke-width:1}
.zg-chart [data-live] rect{animation:zg-breath 1.4s ease-in-out infinite}
.zg-legend i[data-k="change"]{background:var(--primary)}
.zg-legend i[data-k="run"]{background:light-dark(#f47230,#e76624)}
.zg-legend i[data-k="look"]{background:color-mix(in srgb,var(--foreground) 30%,transparent)}
.zg-legend i[data-k="error"]{background:var(--error)}
.zg-qgroup + .zg-qgroup{margin-top:16px}
.zg-qgroup__name{display:flex;align-items:center;gap:6px;min-width:0;margin-bottom:8px;font-size:12px;color:var(--muted-foreground)}
.zg-qgroup__name > span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-qgroup__now{flex:none;padding:0 5px;border-radius:4px;font-size:10.5px;line-height:16px;color:var(--primary);background:color-mix(in srgb,var(--primary) 13%,transparent)}
[data-zg="ov-sub"]{display:flex;align-items:center;gap:4px;min-width:0;margin-top:3px;font-size:11.5px;line-height:16px;color:var(--muted-foreground);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;cursor:default}
[data-zg="ov-sub"] > span{flex:none}
[data-zg="ov-sub"] .zg-sub__model{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
[data-zg="ov-sub"] .zg-sep{opacity:.5}
[data-zg="ov-sub"] [data-tone="warn"]{color:var(--warning)}
[data-zg="ov-sub"] [data-tone="critical"]{color:var(--error)}
@media (prefers-reduced-motion: reduce){.zg-task__dot,.zg-chart [data-live] rect{animation:none}}
.zg-meter__row{display:flex;align-items:baseline;justify-content:space-between;gap:24px}
.zg-meter__label{white-space:nowrap}
.zg-meter__val{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.zg-meter__num{display:inline-block;min-width:3ch;margin-left:12px;text-align:right;font-weight:400;color:var(--foreground)}
.zg-meter__num[data-tone="warn"]{color:var(--warning)}
.zg-meter__num[data-tone="critical"]{color:var(--error)}
:is(.zg-pop,.zg-ov) .zg-bar{height:5px;border-radius:9999px;background:color-mix(in srgb,var(--foreground) 9%,transparent);overflow:hidden;margin:8px 0 0}
:is(.zg-pop,.zg-ov) .zg-bar > i{display:block;height:100%;background:var(--primary);border-radius:inherit}
:is(.zg-pop,.zg-ov) .zg-bar[data-tone="warn"] > i{background:var(--warning)}
:is(.zg-pop,.zg-ov) .zg-bar[data-tone="critical"] > i{background:var(--error)}
.zg-meter__sub{margin-top:7px;font-size:12px;color:var(--muted-foreground)}
.zg-swap{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;padding-top:10px;border-top:1px solid var(--border);font-size:12px;color:var(--muted-foreground)}
.zg-swap > span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-swap > span[title]{cursor:help}
.zg-meter__sub[data-tone="warn"]{color:var(--warning)}
.zg-meter__sub[title]{cursor:help}
.zg-pop__line{margin-top:14px;font-size:12px;color:var(--muted-foreground)}
.zg-pop__line[title]{cursor:help}
.zg-pop__line + .zg-pop__line{margin-top:6px}
.zg-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 24px}
.zg-tiles + .zg-meter{margin-top:18px}
.zg-tile{min-width:0}
.zg-tile[title]{cursor:help}
.zg-tile span{display:block;margin-bottom:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--muted-foreground)}
.zg-tile b{display:block;font-weight:500!important;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;font-weight:500;font-variant-numeric:tabular-nums}
.zg-menu{padding:4px;min-width:240px}
.zg-menu button{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border-radius:6px;font-size:13px;cursor:pointer;color:var(--foreground)}
.zg-menu button:hover,.zg-menu button:focus-visible{background:var(--secondary)}
.zg-menu button svg{color:var(--muted-foreground)}
.zg-menu button kbd{margin-left:auto;font:inherit;font-size:11px;color:var(--muted-foreground)}
.zg-menu hr{border:0;border-top:1px solid var(--border);margin:4px 2px}
[data-zg-open]{background:var(--secondary)!important}
.zg-filebar{position:fixed;z-index:2147483645;display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:8px;border:1px solid var(--border);background:var(--card);box-shadow:0 6px 18px rgba(0,0,0,.16);pointer-events:auto}
.zg-filebar button{all:unset;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;color:var(--muted-foreground);cursor:pointer}
.zg-filebar button:hover{background:var(--secondary);color:var(--foreground)}
.zg-filebar button:focus-visible{outline:2px solid var(--primary);outline-offset:-1px}
.zg-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:min(560px,90vw);padding:8px 14px;border-radius:9999px;border:1px solid var(--border);background:var(--card);color:var(--foreground);box-shadow:0 6px 18px rgba(0,0,0,.14);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zg-toast[data-tone="bad"]{color:var(--error)}
.zg-toast:has(button){display:flex;align-items:center;gap:14px;padding-right:8px}
.zg-toast__text{min-width:0;overflow:hidden;text-overflow:ellipsis}
.zg-toast button{all:unset;flex:none;padding:2px 8px;border-radius:9999px;font-weight:500;color:var(--foreground);cursor:pointer}
.zg-toast button:hover{background:var(--secondary)}
.zg-toast button:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
.zg-scrim{position:fixed;inset:0;background:rgba(0,0,0,.18)}
.zg-modal{position:fixed;left:50%;top:30%;transform:translate(-50%,-30%);width:min(420px,90vw);padding:18px 20px 16px;border-radius:12px;border:1px solid var(--border);background:var(--card);box-shadow:0 18px 48px rgba(0,0,0,.22)}
.zg-modal h3{margin:0 0 8px;font-size:15px;font-weight:600}
.zg-modal p{margin:0 0 16px;color:var(--muted-foreground);font-size:13px;line-height:1.55}
.zg-modal .zg-actions{display:flex;justify-content:flex-end;gap:8px}
.zg-btn{all:unset;box-sizing:border-box;height:30px;padding:0 12px;border-radius:8px;font-size:13px;cursor:pointer;border:1px solid var(--border);color:var(--foreground)}
.zg-btn:hover{background:var(--secondary)}
.zg-btn--primary{background:var(--foreground);color:var(--background,var(--card));border-color:transparent}
.zg-btn--primary:hover{opacity:.88;background:var(--foreground)}
.zg-btn:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-btn:disabled{opacity:.5;cursor:default}
.zg-btn--primary:disabled:hover{opacity:.5}
.zg-btn:not(.zg-btn--primary):disabled:hover{background:transparent}
.zg-btn[aria-busy="true"]{display:inline-flex;align-items:center;gap:6px;opacity:1}
.zg-btn[aria-busy="true"]::before{content:"";width:9px;height:9px;border-radius:50%;border:1.5px solid currentColor;border-right-color:transparent;animation:zg-spin .7s linear infinite}
@keyframes zg-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion: reduce){.zg-btn[aria-busy="true"]::before{animation-duration:2s}}
.zg-export{width:min(400px,90vw)}
.zg-export__head{display:flex;align-items:center;justify-content:space-between;gap:16px}
.zg-export__head h3{margin:0}
.zg-export__about{margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--muted-foreground)}
.zg-export__opts{display:grid;gap:2px;margin:14px 0 16px}
.zg-opt{display:flex;align-items:flex-start;gap:10px;padding:6px 8px;margin:0 -8px;border-radius:8px;cursor:pointer}
.zg-opt:hover{background:var(--secondary)}
.zg-opt input{appearance:none;-webkit-appearance:none;flex:none;display:grid;place-content:center;width:15px;height:15px;margin:2px 0 0;border-radius:4px;border:1px solid color-mix(in srgb,var(--foreground) 32%,transparent);background:transparent;cursor:pointer;transition:background .12s,border-color .12s}
.zg-opt input::after{content:"";width:7px;height:4px;margin-top:-2px;border:solid var(--background,var(--card));border-width:0 0 1.5px 1.5px;transform:rotate(-45deg) scale(.6);opacity:0;transition:opacity .12s,transform .12s}
.zg-opt input:checked{background:var(--foreground);border-color:var(--foreground)}
.zg-opt input:checked::after{opacity:1;transform:rotate(-45deg) scale(1)}
.zg-opt input:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-opt__text{display:flex;flex-direction:column;gap:1px;min-width:0;font-size:13px}
.zg-opt__hint{font-size:12px;color:var(--muted-foreground)}
.zg-export .zg-actions{align-items:center}
.zg-export__note{margin-right:auto;font-size:11.5px;color:var(--muted-foreground)}
.zg-pal{position:fixed;left:50%;top:12vh;transform:translateX(-50%);width:min(640px,92vw);max-height:64vh;display:flex;flex-direction:column;border-radius:12px;border:1px solid var(--border);background:var(--card);box-shadow:0 18px 48px rgba(0,0,0,.22);overflow:hidden}
.zg-pal__in{display:flex;align-items:center;gap:8px;padding:0 14px;border-bottom:1px solid var(--border);color:var(--muted-foreground)}
.zg-pal__in input{all:unset;flex:1;height:44px;font-size:14px;color:var(--foreground)}
.zg-pal__in input:focus,.zg-pal__in input:focus-visible{outline:none!important;box-shadow:none!important;border:0!important}
.zg-pal__in input::placeholder{color:var(--muted-foreground)}
.zg-pal__list{overflow-y:auto;padding:4px;scrollbar-width:thin}
.zg-pal__group{padding:8px 10px 4px;font-size:11.5px;color:var(--muted-foreground)}
.zg-pal__item{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:7px;cursor:pointer;min-width:0}
.zg-pal__item[aria-selected="true"]{background:var(--secondary)}
.zg-pal__item svg{color:var(--muted-foreground)}
.zg-pal__label{flex-shrink:0;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-pal__detail{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted-foreground);font-size:12px}
.zg-pal__hint{flex-shrink:0;color:var(--muted-foreground);font-size:11.5px}
.zg-pal__item mark{background:transparent;color:var(--link,var(--primary));font-weight:600}
.zg-pal__empty{padding:18px;text-align:center;color:var(--muted-foreground)}
.zg-fill{top:22%;transform:translate(-50%,-22%);width:min(560px,92vw)}
.zg-fill__fields{display:grid;gap:8px;margin:4px 0 12px}
.zg-fill__row{display:grid;grid-template-columns:minmax(64px,auto) 1fr;align-items:center;gap:10px;font-size:12.5px;color:var(--muted-foreground)}
.zg-fill__row input{all:unset;box-sizing:border-box;height:30px;padding:0 10px;border-radius:7px;border:1px solid var(--border);color:var(--foreground);font-size:13px;background:var(--card)}
.zg-fill__row input:focus-visible{outline:2px solid var(--primary);outline-offset:-1px}
.zg-fill__preview{max-height:180px;overflow-y:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:10px 12px;margin-bottom:14px;border-radius:8px;background:var(--secondary);font-size:12.5px;line-height:1.55;color:var(--foreground);scrollbar-width:thin}
.zg-fill .zg-actions{align-items:center}
.zg-fill__hint{margin-right:auto;font-size:11.5px;color:var(--muted-foreground)}
.zg-pal__foot{display:flex;justify-content:space-between;gap:8px;padding:6px 12px;border-top:1px solid var(--border);color:var(--muted-foreground);font-size:11.5px}
[data-zg="reply"]{display:flex;align-items:center;align-self:flex-start;flex:0 0 auto;width:100%;max-width:100%;grid-column:1 / -1;height:auto;margin:6px 0 2px;font-size:12px;line-height:18px;color:var(--muted-foreground);font-variant-numeric:tabular-nums;opacity:.78;transition:opacity .15s}
[data-zg-rwrap]{flex-wrap:wrap!important}
[data-zg-rwrap] > [data-zg="reply"]{flex:0 0 100%}
[data-step-index]:hover [data-zg="reply"],[data-zg="reply"]:focus-within{opacity:1}
[data-zg="reply"] button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;align-self:center;height:auto;gap:6px;min-width:0;max-width:100%;padding:2px 6px;margin-left:-6px;border-radius:6px;cursor:pointer;white-space:nowrap;overflow:hidden}
[data-zg="reply"] button:hover{background:var(--secondary);color:var(--foreground)}
[data-zg="reply"] button:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="reply"] .zg-sep{opacity:.5}
[data-zg="reply"] .zg-reply__model{overflow:hidden;text-overflow:ellipsis;max-width:220px}
[data-zg="reply"] .zg-reply__cache{display:inline-flex;align-items:center;gap:5px}
.zg-mini{display:inline-block;flex-shrink:0;width:16px;height:4px;border-radius:9999px;background:color-mix(in srgb,currentColor 24%,transparent);overflow:hidden}
.zg-mini > i{display:block;height:100%;background:currentColor;border-radius:inherit}
.zg-later{margin-top:16px}
.zg-later__msg{display:block;font-size:12px;color:var(--muted-foreground)}
.zg-chart__head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px;font-size:12px;color:var(--muted-foreground)}
.zg-chart__title{white-space:nowrap}
.zg-legend{display:inline-flex;align-items:center;gap:10px;font-size:11.5px;color:var(--muted-foreground);white-space:nowrap}
.zg-legend > span{display:inline-flex;align-items:center;gap:4px}
.zg-legend i{display:inline-block;width:8px;height:8px;border-radius:2px}
.zg-legend i[data-k="hit"]{background:var(--primary)}
.zg-legend i[data-k="new"]{background:light-dark(#f47230,#e76624)}
.zg-legend i[data-k="pt"]{width:6px;height:6px;border-radius:50%;background:color-mix(in srgb,var(--foreground) 45%,transparent)}
.zg-legend i[data-k="avg"]{width:12px;height:2px;border-radius:2px;background:var(--primary)}
.zg-legend i[data-k="retry"]{box-sizing:border-box;width:7px;height:7px;border-radius:50%;border:1.5px solid var(--warning)}
.zg-chart{display:block;width:100%;overflow:visible;outline:none;cursor:crosshair}
.zg-chart:focus-visible{outline:2px solid var(--primary);outline-offset:3px;border-radius:4px}
.zg-chart rect[data-k="hit"]{fill:var(--primary)}
.zg-chart rect[data-k="new"]{fill:light-dark(#f47230,#e76624)}
.zg-chart .zg-col{transition:opacity .12s}
.zg-chart[data-hover] .zg-col:not([data-on]){opacity:.32}
.zg-chart .zg-grid{stroke:var(--border);stroke-width:1}
.zg-chart .zg-base{stroke:color-mix(in srgb,var(--foreground) 16%,transparent);stroke-width:1}
.zg-chart .zg-axis{font-size:10px;fill:var(--muted-foreground);font-variant-numeric:tabular-nums}
.zg-chart .zg-pt{fill:color-mix(in srgb,var(--foreground) 45%,transparent)}
.zg-chart .zg-pt--retry{fill:none;stroke:var(--warning);stroke-width:1.5}
.zg-chart .zg-avg{fill:none;stroke:var(--primary);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.zg-chart .zg-cross{stroke:color-mix(in srgb,var(--foreground) 38%,transparent);stroke-width:1;stroke-dasharray:2 3}
.zg-chart .zg-focus{fill:var(--card);stroke:var(--primary);stroke-width:2}
.zg-chart [data-off]{display:none}
.zg-chart__foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:6px}
.zg-chart__read{min-height:17px;margin-top:6px;font-size:12px;color:var(--muted-foreground);font-variant-numeric:tabular-nums;text-wrap:pretty}
.zg-chart__read[data-on]{color:var(--foreground)}
.zg-seg{display:inline-flex;padding:2px;border-radius:7px;background:var(--secondary)}
.zg-seg button{all:unset;padding:1px 8px;border-radius:5px;font-size:11.5px;line-height:18px;color:var(--muted-foreground);cursor:pointer;white-space:nowrap}
.zg-seg button[aria-pressed="true"]{background:var(--card);color:var(--foreground);box-shadow:0 1px 2px rgba(0,0,0,.14)}
.zg-seg button:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="halo"]{position:absolute;inset:0;pointer-events:none;z-index:2;transition:opacity .5s ease;animation:zg-fade .6s ease-out}
[data-zg="halo"][data-quiet]{opacity:0}
[data-zg="halo"] svg{position:absolute;left:0;top:0;overflow:visible}
[data-zg="halo"] path{fill:none;stroke-width:1.5;stroke-linecap:round;transition:stroke-dasharray .8s cubic-bezier(.22,.8,.24,1)}
[data-zg="halo"] g{stroke:var(--primary);opacity:.55;transition:opacity .4s}
[data-zg="halo"] g[data-outer]{opacity:.38}
[data-zg="halo"] g[data-outer] path{stroke-width:1.25}
[data-zg="halo"] g[data-tone="notice"]{stroke:var(--warning);opacity:.5}
[data-zg="halo"] g[data-tone="warn"]{stroke:var(--warning);opacity:.85}
[data-zg="halo"] g[data-tone="critical"]{stroke:var(--error);opacity:.9}
[data-zg="halo"] g[data-empty]{opacity:0}
@keyframes zg-fade{from{opacity:0}}
@media (prefers-reduced-motion: reduce){[data-zg="halo"]{animation:none}[data-zg="halo"] path{transition:none}.zg-chart .zg-col{transition:none}}
[data-zg-tall]{max-height:min(60vh,640px)!important}
.zg-bar{position:relative}
.zg-bar__ticks{position:absolute;inset:0;display:flex;pointer-events:none}
.zg-bar__ticks span{flex:1;border-right:1px solid color-mix(in srgb,var(--card) 55%,transparent)}
.zg-bar__ticks span:last-child{border-right:0}
.zg-bar__ref{position:absolute;top:-2px;bottom:-2px;width:2px;margin-left:-1px;border-radius:1px;background:var(--foreground);opacity:.85;pointer-events:none}
.zg-qdual{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.zg-qdual .zg-meter + .zg-meter{margin-top:0}
.zg-ctx-targets{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid color-mix(in srgb,var(--border) 60%,transparent);font-size:12px;color:var(--muted-foreground)}
[data-zg="stall"]{display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border-radius:9999px;background:color-mix(in srgb,var(--warning) 16%,transparent);color:var(--warning);font-size:11.5px;font-weight:500;cursor:pointer;flex-shrink:0}
[data-zg="stall"]:hover{background:color-mix(in srgb,var(--warning) 24%,transparent)}
[data-zg="stall"] .zg-dot{width:6px;height:6px;border-radius:9999px;background:var(--warning);animation:zg-pulse 1.4s ease-in-out infinite}
.zg-git-filter{width:100%;height:30px;padding:0 10px;margin-bottom:8px;border-radius:8px;border:1px solid var(--border);background:var(--secondary);color:var(--foreground);font:inherit;font-size:12.5px;outline:none}
.zg-git-filter:focus{border-color:var(--primary)}
.zg-git-list{max-height:240px;overflow:auto;display:flex;flex-direction:column;gap:2px}
.zg-git-item{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border-radius:7px;font-size:12.5px;cursor:pointer;color:var(--foreground)}
.zg-git-item:hover,.zg-git-item[data-sel]{background:var(--secondary)}
.zg-git-item[data-cur]{color:var(--primary);font-weight:500}
.zg-git-item__name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-git-item__meta{flex:none;font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.zg-git-empty{padding:12px 8px;text-align:center;font-size:12px;color:var(--muted-foreground)}
[data-zg="row-date"]{flex:none;margin-right:5px;font-size:10.5px;line-height:1;color:var(--muted-foreground);opacity:.78;font-variant-numeric:tabular-nums}
[data-zg="active-group"]{margin:4px 8px 8px;padding:6px 8px;border-radius:9px;border:1px solid color-mix(in srgb,var(--primary) 26%,var(--border));background:color-mix(in srgb,var(--primary) 6%,var(--card));font-size:12px}
.zg-ag__head{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:var(--primary);margin-bottom:4px}
.zg-ag__list{display:flex;flex-direction:column;gap:2px}
.zg-ag__item{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;padding:4px 6px;border-radius:6px;cursor:pointer;color:var(--foreground);font-size:12px}
.zg-ag__item:hover{background:var(--secondary)}
.zg-ag__item[data-state="waiting"] .zg-dot{background:var(--warning)}
.zg-ag__item .zg-dot{width:6px;height:6px;border-radius:9999px;background:var(--primary);flex:none;animation:zg-pulse 1.5s ease-in-out infinite}
.zg-ag__title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-ag__meta{flex:none;font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
[data-zg-folded]{display:none!important}
[data-zg="proj-more"]{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:4px;width:calc(100% - 16px);margin:2px 8px 4px;padding:3px 8px;border-radius:6px;font-size:11.5px;color:var(--muted-foreground);cursor:pointer}
[data-zg="proj-more"]:hover{background:var(--secondary);color:var(--foreground)}
@media (max-width: 1120px){html[data-zg-ov-pin] [data-testid="overview-panel"]{position:sticky!important;right:0!important;top:0!important;min-width:240px!important;max-width:min(300px,38vw)!important;flex-shrink:0!important;z-index:20!important;background:var(--card)!important;border-left:1px solid var(--border)!important}}
:root{--zg-surface:var(--card);--zg-surface-2:var(--secondary);--zg-fg:var(--foreground);--zg-muted:var(--muted-foreground);--zg-border:var(--border);--zg-accent:var(--primary);--zg-ok:#22c55e;--zg-warn:var(--warning);--zg-bad:var(--error);--zg-radius:10px}
.zg-preview-bg{position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:20px;z-index:2147483100}
.zg-preview{width:min(960px,92vw);max-height:86vh;display:flex;flex-direction:column;border-radius:var(--zg-radius,10px);border:1px solid var(--border);background:var(--card);color:var(--foreground);box-shadow:0 20px 56px rgba(0,0,0,.4);overflow:hidden}
.zg-preview__head{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--border);font-size:13px}
.zg-preview__title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.zg-preview__tabs{display:flex;gap:4px;padding:6px 12px;border-bottom:1px solid var(--border);background:var(--secondary);overflow-x:auto}
.zg-preview__tab{all:unset;padding:4px 10px;border-radius:6px;font-size:12px;color:var(--muted-foreground);cursor:pointer;white-space:nowrap}
.zg-preview__tab[aria-selected="true"]{background:var(--card);color:var(--foreground);font-weight:500}
.zg-preview__body{flex:1 1 auto;overflow:auto;padding:12px 14px;font-size:12.5px;line-height:1.55}
.zg-preview__tbl{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}
.zg-preview__tbl th,.zg-preview__tbl td{padding:5px 8px;border:1px solid var(--border);text-align:left;vertical-align:top;max-width:280px;overflow-wrap:anywhere}
.zg-preview__tbl th{background:var(--secondary);font-weight:600;position:sticky;top:0}
.zg-preview__doc h1,.zg-preview__doc h2,.zg-preview__doc h3{margin:12px 0 6px;font-weight:600}
.zg-preview__doc p{margin:6px 0}
.zg-preview__frame{width:100%;height:70vh;border:1px solid var(--border);border-radius:6px;background:#fff}
[data-zg="msg-edit"]{all:unset;display:inline-flex;align-items:center;align-self:flex-start;flex:0 0 auto;height:auto;gap:3px;margin-top:4px;padding:2px 7px;border-radius:6px;font-size:11px;color:var(--muted-foreground);cursor:pointer;opacity:0;transition:opacity .15s,background-color .15s}
[data-testid="user-message"]:hover [data-zg="msg-edit"],[data-zg="msg-edit"]:focus-visible{opacity:1}
[data-zg="msg-edit"]:hover{background:var(--secondary);color:var(--foreground)}
.zg-editbox{margin-top:8px;padding:8px;border-radius:8px;border:1px solid var(--border);background:var(--card);display:flex;flex-direction:column;gap:6px}
.zg-editbox textarea{width:100%;min-height:68px;padding:6px 8px;border-radius:6px;border:1px solid var(--border);background:var(--secondary);color:var(--foreground);font:inherit;font-size:12.5px;resize:vertical;outline:none}
.zg-editbox textarea:focus{border-color:var(--primary)}
.zg-editbox__actions{display:flex;justify-content:flex-end;gap:6px}
.zg-editbox__btn{all:unset;padding:4px 10px;border-radius:6px;font-size:12px;cursor:pointer;border:1px solid var(--border);color:var(--foreground)}
.zg-editbox__btn:hover{background:var(--secondary)}
.zg-editbox__btn--pri{background:var(--primary);border-color:var(--primary);color:#fff}
[data-zg="native-search"]{margin-top:8px;padding:8px 10px;border-top:1px solid var(--border);max-height:240px;overflow:auto;font-size:12px}
.zg-ns__head{font-size:11px;font-weight:600;color:var(--primary);margin-bottom:6px}
.zg-ns__item{all:unset;box-sizing:border-box;display:flex;flex-direction:column;gap:2px;width:100%;padding:6px 8px;border-radius:7px;cursor:pointer;color:var(--foreground)}
.zg-ns__item:hover{background:var(--secondary)}
.zg-ns__top{display:flex;align-items:center;gap:6px;font-weight:500}
.zg-ns__kind{font-size:10.5px;padding:1px 5px;border-radius:4px;background:var(--secondary);color:var(--muted-foreground)}
.zg-ns__snip{font-size:11.5px;color:var(--muted-foreground);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-zg="drop-project"]{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--primary) 12%,rgba(0,0,0,.35));border:2px dashed var(--primary);color:var(--foreground);font-size:14px;font-weight:600;pointer-events:none;z-index:2147483050}
[data-zg="think-tr"]{margin:6px 0 8px;padding:7px 10px;border-left:2px solid var(--primary);border-radius:0 6px 6px 0;background:color-mix(in srgb,var(--primary) 7%,var(--card));font-size:12px;line-height:1.5;color:var(--foreground);white-space:pre-wrap}
.zg-tr__head{font-size:10.5px;font-weight:600;color:var(--primary);margin-bottom:3px}
[data-zg="ghost"]{position:fixed;display:inline-flex;align-items:center;gap:8px;max-width:min(540px,80vw);padding:5px 10px;border-radius:8px;border:1px solid color-mix(in srgb,var(--primary) 40%,var(--border));background:var(--card);color:var(--muted-foreground);font-size:12px;line-height:1.35;box-shadow:0 6px 18px rgba(0,0,0,.18);z-index:2147483040;cursor:pointer}
.zg-ghost__text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--foreground)}
.zg-ghost__kbd{flex:none;padding:1px 5px;border-radius:4px;background:var(--secondary);font-size:10.5px;color:var(--primary);font-weight:600}
.zg-enhance-pre{max-height:260px;overflow:auto;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--secondary);font-size:12.5px;line-height:1.5;white-space:pre-wrap;margin-bottom:10px}
`);
    // The user's typography choices, applied to Antigravity's own elements.
    if (s.density === 'compact') {
      out.push(`
[data-testid="user-input-step"]{padding-top:12px!important}
[data-testid="turn-cards-container"]{gap:4px!important;padding-top:2px!important}
[data-testid="worked-for-collapsible"]{min-height:26px!important;padding-top:1px!important;padding-bottom:1px!important}
[data-testid="planner-response-text"] :where(p,ul,ol,pre,blockquote,table){margin-top:.4em!important;margin-bottom:.4em!important}
[data-testid="conversation-row-sidebar"]{padding-top:3px!important;padding-bottom:3px!important}
`);
    }
    // Antigravity sets its font on body[data-agy-font] (beating :root), draws ordinary text at 350 and tunes
    // its own variable font (width 92, rounding, slant for italics). A picked font gets the plain scale
    // instead, upright italics become real italics again, and the tuning does not bend the new font.
    // Code keeps the scale Antigravity gives it: its own rules are declared on the code elements.
    const SANS = 'body,body :where(.font-sans)';
    if (s.fontFamily) {
      const w = s.fontWeight || 400;
      out.push(`:root{--font-sans:${s.fontFamily};--default-font-family:${s.fontFamily}}
${SANS}{--font-sans:${s.fontFamily}!important;--default-font-family:${s.fontFamily}!important;--font-weight-light:300!important;--font-weight-normal:${w}!important;--font-weight-medium:500!important;--font-weight-semibold:600!important;--font-weight-bold:700!important;--font-weight-black:900!important;--agy-gsf-fvs:normal!important;--agy-gsf-italic:italic!important;font-variation-settings:normal!important}
body{font-family:var(--font-sans,${s.fontFamily});font-weight:${w}}`);
    } else if (s.fontWeight) {
      out.push(`${SANS}{--font-weight-normal:${s.fontWeight}!important}body{font-weight:${s.fontWeight}}`);
    }
    if (s.codeFont) out.push(`:root,body{--font-mono:${s.codeFont}!important;--editor-font-family:${s.codeFont}!important}code,pre,kbd,samp,.font-mono{font-family:${s.codeFont}!important}`);
    if (s.fontSize) {
      out.push(`
[data-testid="planner-response-text"],[data-testid="user-message-content"]{font-size:${s.fontSize}px!important}
[data-testid="planner-response-text"] :where(p,li,td,th,blockquote,dd,dt),[data-testid="user-message-content"] :where(p,li,div,span){font-size:inherit!important}
[data-testid="planner-response-text"] :where(pre,code){font-size:${Math.round(s.fontSize * 0.9)}px!important}
`);
    }
    if (s.userMessage === 'accent') {
      out.push(`
.agy-user-bubble-frame{background:color-mix(in srgb,var(--primary) 40%,var(--card-border))!important}
.agy-user-bubble{background:color-mix(in srgb,var(--primary) 7%,var(--card))!important}
`);
    } else if (s.userMessage === 'wide') {
      out.push(`
[data-testid="user-input-step"] [class*="max-w-[80%]"]{max-width:100%!important}
.agy-user-bubble-frame{background:color-mix(in srgb,var(--primary) 30%,var(--card-border))!important}
`);
    }
    if (s.themePreset === 'oled') {
      out.push(`
:root,body{--background:#000000!important;--card:#09090b!important;--popover:#09090b!important;--secondary:#141418!important;--muted:#141418!important;--border:#1f1f24!important;--card-border:#1f1f24!important;--sidebar:#000000!important}
body{background-color:#000000!important}
`);
    } else if (s.themePreset === 'grayscale') {
      out.push(`
:root,body{--background:#121212!important;--card:#1a1a1a!important;--popover:#1a1a1a!important;--secondary:#242424!important;--border:#2e2e2e!important;--card-border:#2e2e2e!important;--primary:#d4d4d8!important;--foreground:#f4f4f5!important;--muted-foreground:#a1a1aa!important}
@media (prefers-color-scheme: light){:root,body{--background:#fafafa!important;--card:#ffffff!important;--secondary:#f0f0f0!important;--border:#e4e4e7!important;--card-border:#e4e4e7!important;--primary:#27272a!important;--foreground:#18181b!important;--muted-foreground:#71717a!important}}
`);
    } else if (s.themePreset === 'nord') {
      out.push(`
:root,body{--background:#2e3440!important;--card:#3b4252!important;--popover:#3b4252!important;--secondary:#434c5e!important;--border:#4c566a!important;--card-border:#4c566a!important;--primary:#88c0d0!important;--foreground:#eceff4!important;--muted-foreground:#d8dee9!important}
`);
    } else if (s.themePreset === 'warm') {
      out.push(`
:root,body{--background:#1c1917!important;--card:#26221f!important;--popover:#26221f!important;--secondary:#312b27!important;--border:#44403c!important;--card-border:#44403c!important;--primary:#f59e0b!important;--foreground:#f5f5f4!important;--muted-foreground:#a8a29e!important}
`);
    }
    if (s.accentColor && /^#[0-9a-f]{6}$/i.test(s.accentColor)) {
      out.push(`:root,body{--primary:${s.accentColor}!important;--ring:${s.accentColor}!important}`);
    }
    if (typeof s.borderRadius === 'number' && s.borderRadius >= 0 && s.borderRadius <= 20) {
      const r = `${Math.round(s.borderRadius)}px`;
      out.push(`:root,body{--radius:${r}!important}.zg-pop,.zg-menu,[data-testid="agent-input-box"] .surface-composer{border-radius:${r}!important}`);
    }
    if (s.customCss && s.customCss.trim()) {
      out.push(`/* ZeroG custom CSS */\n${s.customCss.replace(/<\/style/gi, '<\\/style')}`);
    }
    return out.join('\n');
  }
  function ensureStyle(): void {
    const head = document.head ?? document.documentElement;
    if (!head) return;
    let style = document.querySelector('style[data-zg="style"]');
    if (!style) {
      style = mark(el('style'), 'style');
      head.appendChild(style);
    } else if (style.parentNode !== head || style !== head.lastElementChild) {
      // Stay last so ZeroG's rules win ties with styles Antigravity adds later.
      head.appendChild(style);
    }
    const text = css();
    if (style.textContent !== text) style.textContent = text;
  }

  function ensureRoot(): HTMLElement {
    if (root && root.isConnected) return root;
    root = mark(el('div'), 'root');
    document.body.appendChild(root);
    return root;
  }

  // ── popovers, menus, toasts, confirm ──────────────────────────────────
  function closePop(): void {
    pop?.el.remove();
    if (pop?.owner === 'file') pop.anchor.removeAttribute('data-zg-open');
    if (pop?.anchor instanceof HTMLElement && pop.anchor.getAttribute('aria-expanded') === 'true') pop.anchor.setAttribute('aria-expanded', 'false');
    pop = null;
    if (stale) {
      stale = false;
      schedule();
    }
  }
  function place(box: HTMLElement, anchor: Element, prefer: 'above' | 'below' | 'left'): void {
    const r = anchor.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    if (prefer === 'left') {
      box.style.left = `${Math.round(Math.max(8, r.left - w - 10))}px`;
      box.style.top = `${Math.round(Math.min(Math.max(8, r.top + r.height / 2 - h / 2), innerHeight - h - 8))}px`;
      return;
    }
    let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
    if (prefer === 'below') left = Math.min(Math.max(8, r.right - w), innerWidth - w - 8);
    let top = prefer === 'above' ? r.top - h - 8 : r.bottom + 6;
    if (prefer === 'above' && top < 8) top = r.bottom + 8;
    if (prefer === 'below' && top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
    box.style.left = `${Math.round(left)}px`;
    // A card above its anchor is held by its bottom edge, so a line that wraps on hover grows it
    // upward instead of over the anchor.
    if (top + h <= r.top) {
      box.style.top = 'auto';
      box.style.bottom = `${Math.round(innerHeight - (top + h))}px`;
    } else {
      box.style.bottom = '';
      box.style.top = `${Math.round(top)}px`;
    }
  }
  function openPop(anchor: Element, owner: string, build: (box: HTMLElement) => void, opts: { pinned?: boolean; prefer?: 'above' | 'below' | 'left'; menu?: boolean } = {}): void {
    if (pop && pop.owner === owner && pop.anchor === anchor) {
      if (opts.pinned && !pop.pinned) pop.pinned = true;
      return;
    }
    closePop();
    const box = el('div', { class: opts.menu ? 'zg-pop zg-menu' : 'zg-pop', role: opts.menu ? 'menu' : 'tooltip' });
    box.style.left = '-9999px';
    box.style.top = '0';
    build(box);
    // The data went away since the chip was drawn: nothing to show.
    if (!box.childElementCount) return;
    ensureRoot().appendChild(box);
    place(box, anchor, opts.prefer ?? 'above');
    pop = { el: box, anchor, pinned: !!opts.pinned, owner, prefer: opts.prefer ?? 'above' };
    const mine = pop;
    box.addEventListener('mouseenter', () => {
      mine.hovered = true;
      if (hoverTimer) clearTimeout(hoverTimer);
    });
    box.addEventListener('mouseleave', () => {
      mine.hovered = false;
      if (pop === mine && !mine.pinned) hoverClose();
    });
    if (anchor.hasAttribute('aria-expanded')) anchor.setAttribute('aria-expanded', 'true');
    if (opts.menu) (box.querySelector('button') as HTMLElement | null)?.focus();
  }
  function hoverClose(): void {
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      hoverTimer = null;
      if (pop && !pop.pinned && !pop.hovered) closePop();
    }, 180);
  }
  function hoverPop(anchor: HTMLElement, owner: string, build: (box: HTMLElement) => void): void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    anchor.addEventListener('mouseenter', () => {
      if (pop && pop.anchor === anchor && hoverTimer) clearTimeout(hoverTimer);
      timer = setTimeout(() => openPop(anchor, owner, build), 250);
    });
    anchor.addEventListener('mouseleave', () => {
      if (timer) clearTimeout(timer);
      if (pop && pop.anchor === anchor && !pop.pinned) hoverClose();
    });
    anchor.addEventListener('focus', () => openPop(anchor, owner, build));
    anchor.addEventListener('blur', () => {
      if (pop && pop.anchor === anchor && !pop.pinned) closePop();
    });
  }
  /** A popover's title row: what it is on the left, and the way to the full view on the right. */
  function head(box: HTMLElement, title: string, more?: { label: string; run: () => void }, hint?: string): void {
    const row = el('div', { class: 'zg-pop__head' });
    const name = el('span', { class: 'zg-pop__title' }, title);
    if (hint) name.title = hint;
    row.appendChild(name);
    if (more) {
      const b = el('button', { class: 'zg-pop__more', type: 'button', title: more.label, 'aria-label': more.label });
      b.append(document.createTextNode(t('popMore')), icon('arrow', 12));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closePop();
        more.run();
      });
      row.appendChild(b);
    }
    box.appendChild(row);
  }
  /**
   * One measured thing: its name, a muted detail and the value, the bar, and at most one
   * short line under it. How that line was worked out is in its tooltip, not in more text.
   */
  function meter(
    box: HTMLElement,
    m: {
      label: string;
      detail?: string;
      detailTitle?: string;
      value: string;
      fraction: number;
      tone?: string;
      ref?: { fraction: number; ticks?: number; title?: string };
      sub?: { text: string; tone?: string; title?: string };
    },
  ): void {
    const wrap = el('div', { class: 'zg-meter' });
    const row = el('div', { class: 'zg-meter__row' });
    const val = el('span', { class: 'zg-meter__val' }, m.detail ?? '');
    if (m.detailTitle) val.title = m.detailTitle;
    val.appendChild(el('span', { class: 'zg-meter__num', ...(m.tone && m.tone !== 'ok' ? { 'data-tone': m.tone } : {}) }, m.value));
    row.append(el('span', { class: 'zg-meter__label' }, m.label), val);
    const bar = el('div', { class: 'zg-bar', ...(m.tone && m.tone !== 'ok' ? { 'data-tone': m.tone } : {}) });
    const fill = el('i');
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, m.fraction)) * 100)}%`;
    bar.appendChild(fill);
    if (m.ref) {
      if (m.ref.ticks && m.ref.ticks > 1) {
        const ticks = el('div', { class: 'zg-bar__ticks', 'aria-hidden': 'true' });
        for (let i = 0; i < m.ref.ticks; i++) ticks.appendChild(el('span'));
        bar.appendChild(ticks);
      }
      const markEl = el('div', { class: 'zg-bar__ref', ...(m.ref.title ? { title: m.ref.title } : {}) });
      markEl.style.left = `${Math.round(Math.max(0, Math.min(1, m.ref.fraction)) * 100)}%`;
      bar.appendChild(markEl);
    }
    wrap.append(row, bar);
    if (m.sub) {
      const sub = el('div', { class: 'zg-meter__sub', ...(m.sub.tone ? { 'data-tone': m.sub.tone } : {}) }, m.sub.text);
      if (m.sub.title) sub.title = m.sub.title;
      wrap.appendChild(sub);
    }
    box.appendChild(wrap);
  }
  /** Small figures in a grid: the label above, the number below; details in the tooltip. */
  function tiles(box: HTMLElement, items: Array<{ label: string; value: string; title?: string } | null>): void {
    const grid = el('div', { class: 'zg-tiles' });
    for (const it of items) {
      if (!it) continue;
      const cell = el('div', { class: 'zg-tile' });
      cell.append(el('span', {}, it.label), el('b', {}, it.value));
      if (it.title) cell.title = it.title;
      grid.appendChild(cell);
    }
    box.appendChild(grid);
  }
  function kv(box: HTMLElement, rows: Array<[string, string] | null>): void {
    const dl = el('dl', { class: 'zg-kv' });
    for (const r of rows) {
      if (!r) continue;
      dl.append(el('dt', {}, r[0]), el('dd', {}, r[1]));
    }
    box.appendChild(dl);
  }
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  function toast(text: string, tone: 'ok' | 'bad' = 'ok', action?: { label: string; run: () => void }, ms?: number): void {
    const r = ensureRoot();
    r.querySelector('.zg-toast')?.remove();
    const box = el('div', { class: 'zg-toast', role: 'status', 'data-tone': tone }, action ? undefined : text);
    if (action) {
      const b = el('button', { type: 'button' }, action.label);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        box.remove();
        action.run();
      });
      box.append(el('span', { class: 'zg-toast__text' }, text), b);
    }
    // Above the input box and centred on it, so it never covers the model picker or send button.
    const input = document.querySelector('[data-testid="agent-input-box"]')?.getBoundingClientRect();
    if (input && input.height > 0) {
      box.style.bottom = `${Math.max(16, Math.round(innerHeight - input.top + 10))}px`;
      box.style.left = `${Math.round(input.left + input.width / 2)}px`;
    }
    r.appendChild(box);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.remove(), ms ?? (action ? 10_000 : tone === 'bad' ? 6000 : 3200));
  }
  function confirmBox(title: string, body: string | string[], ok: string): Promise<boolean> {
    return new Promise((resolve) => {
      modal?.remove();
      const wrap = el('div');
      const scrim = el('div', { class: 'zg-scrim' });
      const box = el('div', { class: 'zg-modal', role: 'alertdialog', 'aria-modal': 'true' });
      const yes = el('button', { class: 'zg-btn zg-btn--primary', type: 'button' }, ok);
      const no = el('button', { class: 'zg-btn', type: 'button' }, t('cancel'));
      const done = (v: boolean) => {
        wrap.remove();
        modal = null;
        resolve(v);
      };
      yes.addEventListener('click', () => done(true));
      no.addEventListener('click', () => done(false));
      scrim.addEventListener('click', () => done(false));
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          done(false);
        }
      });
      const actions = el('div', { class: 'zg-actions' });
      actions.append(no, yes);
      box.append(el('h3', {}, title), ...(Array.isArray(body) ? body : [body]).map((text) => el('p', {}, text)), actions);
      wrap.append(scrim, box);
      ensureRoot().appendChild(wrap);
      modal = wrap;
      no.focus();
    });
  }
  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Clipboard API refused (no focus or isolated world): fall back to textarea copy, then OS clipboard via ZeroG.
    }
    let ok = false;
    try {
      const ta = el('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ensureRoot().appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch {
      ok = false;
    }
    if (ok) return;
    const res = await rpc<{ ok: boolean }>('clipboard', { text }).catch(() => ({ ok: false }));
    if (!res.ok) throw new Error(t('copyFailed'));
  }

  // ── opening things ────────────────────────────────────────────────────
  function zerogVisible(): boolean {
    for (const f of document.querySelectorAll('iframe[data-testid="sidecar-iframe"]')) {
      if (!/^plugin:\/\/zerog--/.test(f.getAttribute('src') ?? '')) continue;
      const r = f.getBoundingClientRect();
      if (r.width > 40 && r.height > 40 && getComputedStyle(f).visibility !== 'hidden') return true;
    }
    return false;
  }
  async function openZeroG(route: string): Promise<void> {
    try {
      await rpc('openZeroG', { route });
      toast(zerogVisible() ? t('openedZeroG') : t('openedHint'));
    } catch (e) {
      toast(t('actionFailed', { error: errText(e) }), 'bad');
    }
  }
  /** Opens a conversation in this window without reloading it. */
  function openConversation(id: string): void {
    closePalette();
    const link = document.querySelector(`[data-testid="conversation-row-sidebar"][data-cascade-id="${id}"] a`) as HTMLElement | null;
    if (link) {
      link.click();
      return;
    }
    history.pushState(history.state, '', `/c/${id}`);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }

  // ── system notifications ──────────────────────────────────────────────
  /**
   * Shown by Antigravity's own window, so they carry its name and icon and use
   * the permission it already has. A click brings the window back and, for a
   * conversation, opens it. Nothing else happens on a click.
   */
  function showNotices(list: SystemNotice[]): 'shown' | 'denied' | 'failed' {
    const N = (globalThis as { Notification?: typeof Notification }).Notification;
    if (typeof N !== 'function') return 'failed';
    if (N.permission !== 'granted') return 'denied';
    try {
      for (const n of list.slice(0, 4)) {
        let title: string;
        let body: string;
        let tag: string;
        let conv: string | null = null;
        let route: string | null = null;
        if (n.kind === 'quota-low' || n.kind === 'quota-recovered') {
          title = t(n.kind === 'quota-low' ? 'notifyQuotaLow' : 'notifyQuotaBack');
          body = t('notifyQuotaBody', { group: n.group, window: windowName(n.window), pct: pct(n.remaining) });
          tag = `zerog-quota-${n.group}-${n.window}`;
        } else if (n.kind === 'context') {
          title = t('notifyContext');
          body = t('notifyContextBody', { title: n.title, pct: pct(n.utilization) });
          tag = `zerog-context-${n.sessionId}`;
          conv = n.sessionId;
        } else if (n.kind === 'account-suggest') {
          title = t('notifyAccountSuggest');
          body = t('notifyAccountSuggestBody', { group: n.group, pct: pct(n.remaining), to: n.to });
          tag = 'zerog-account-suggest';
          route = 'accounts';
        } else if (n.kind === 'update') {
          title = t('notifyUpdate');
          body = t('notifyUpdateBody', { version: n.version });
          tag = `zerog-update-${n.version}`;
        } else {
          title = t('notifyTest');
          body = t('notifyTestBody');
          tag = 'zerog-test';
        }
        const note = new N(title, { body, tag });
        note.onclick = () => {
          window.focus();
          if (conv) openConversation(conv);
          if (route) void openZeroG(route);
          note.close();
        };
      }
      return 'shown';
    } catch {
      return 'failed';
    }
  }

  // ── input bar: context, quota, speed, tools ───────────────────────────
  function sevTone(sev: string): string {
    return sev === 'critical' ? 'critical' : sev === 'warn' ? 'warn' : sev === 'notice' ? 'notice' : 'ok';
  }
  function quotaFor(label: string): NativeQuotaGroup | null {
    const l = label.toLowerCase();
    for (const q of feedData?.quota ?? []) if (q.models.some((m) => l.includes(m.toLowerCase()))) return q;
    return null;
  }
  /** At or below this many turns left, the context chip shows turns instead of a percentage. */
  const RUNWAY_CHIP_AT = 5;
  function runwayText(rw: ContextRunway): string {
    if (rw.turns === undefined) return t('ctxRunwayFew', { need: num(rw.needed ?? 1) });
    if (rw.turns === 0) return t('ctxRunwayNow');
    const low = rw.low ?? rw.turns;
    const high = rw.high ?? rw.turns;
    return low === high ? t('ctxRunwayOne', { n: num(rw.turns) }) : t('ctxRunwayValue', { low: num(low), high: num(high) });
  }
  const minRemaining = (q: NativeQuotaGroup) => Math.min(...q.buckets.map((b) => b.remaining));
  const QUOTA_NUMBER_AT = 0.5;
  /** At or below this, the quota card offers a saved account that had room at its last reading. */
  const QUOTA_SWITCH_AT = 0.05;
  const SWITCH_ROOM_AT = 0.2;
  const quotaTone = (f: number) => (f <= 0.05 ? 'critical' : f <= 0.2 ? 'warn' : 'ok');
  function windowName(w: string): string {
    return w === '5h' ? t('q5h') : w === 'weekly' ? t('qWeekly') : w === 'daily' ? t('qDaily') : w;
  }
  const ctxTone = (sev: string) => (sev === 'critical' ? 'critical' : sev === 'warn' ? 'warn' : 'ok');
  /**
   * Popover builders read the feed when they open, not when the chip was drawn: a chip
   * is redrawn only when it looks different, and its popover may hold more than it shows.
   */
  /** Antigravity's own context groups: the main four keep a colour, the rest share a neutral one. */
  const PART_TONES: Record<string, string> = { CHAT_MESSAGES: 'msg', TOOLS: 'tools', SYSTEM_PROMPT: 'sys', SKILLS: 'skills' };
  const PART_ORDER = Object.keys(PART_TONES);
  function partName(type: string): string {
    const key = `part_${type}`;
    if (cfg.strings[key]) return t(key);
    const words = type.toLowerCase().split('_').filter(Boolean);
    return words.map((w, i) => (i ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ') || type;
  }
  /** "3 minutes ago", in the window's language; under a minute reads as one. */
  function ago(iso: string | undefined): string | null {
    const at = Date.parse(iso ?? '');
    if (!Number.isFinite(at)) return null;
    const sec = Math.max(0, (Date.now() - at) / 1000);
    const rtf = new Intl.RelativeTimeFormat(cfg.lang, { numeric: 'auto' });
    if (sec < 3600) return rtf.format(-Math.max(1, Math.round(sec / 60)), 'minute');
    if (sec < 86_400) return rtf.format(-Math.round(sec / 3600), 'hour');
    return rtf.format(-Math.round(sec / 86_400), 'day');
  }
  /**
   * Popover builders read the feed when they open, not when the chip was drawn: a chip
   * is redrawn only when it looks different, and its popover may hold more than it shows.
   */
  function contextPop(id: string) {
    return (b: HTMLElement) => {
      const conv = feedData?.conversation?.id === id ? feedData.conversation : null;
      const ctx = conv?.context;
      if (!ctx) return;
      // Official figures need no label; parsed or estimated ones say so in the title.
      const title = ctx.source === 'official' ? t('ctxTitle') : `${t('ctxTitle')} · ${t(`tier_${ctx.source}`)}`;
      head(b, title, { label: t('openContext'), run: () => void openZeroG(`context?session=${id}`) });
      contextBody(b, ctx);
    };
  }
  /** What the context holds, Claude-style: total, one bar by kind, a row per kind, free space, turns left. */
  function contextBody(b: HTMLElement, ctx: NonNullable<NativeConversationFeed['context']>): void {
    const tone = ctxTone(ctx.severity);
    const sum = el('div', { class: 'zg-ctx__sum' });
    sum.append(
      el('span', { class: 'zg-ctx__used', ...(tone !== 'ok' ? { 'data-tone': tone } : {}) }, t('ctxUsedPct', { pct: pct(Math.min(1, ctx.utilization)) })),
      el('span', { class: 'zg-ctx__of' }, `${compact(ctx.used)} / ${compact(ctx.max)}`),
    );
    b.appendChild(sum);
    const max = Math.max(ctx.max, ctx.used, 1);
    const parts = (ctx.parts ?? []).filter((x) => x.tokens > 0);
    const rank = (type: string) => (PART_ORDER.includes(type) ? PART_ORDER.indexOf(type) : PART_ORDER.length);
    parts.sort((x, y) => rank(x.type) - rank(y.type) || y.tokens - x.tokens);
    // Segments sit apart on any surface (popover or Antigravity's panel); the rest of the track is free space.
    const bar = el('div', { class: 'zg-stack', 'aria-hidden': 'true' });
    const rows = el('div', { class: 'zg-parts' });
    const row = (part: string, name: string, tokens: number) => {
      rows.append(el('i', { class: 'zg-sw', 'data-part': part }), el('span', { class: 'zg-parts__name' }, name), el('span', { class: 'zg-parts__n' }, compact(tokens)), el('span', { class: 'zg-parts__p' }, pct(tokens / max)));
    };
    const segment = (part: string, tokens: number) => {
      const seg = el('i', { 'data-part': part });
      seg.style.width = `${Math.min(100, (tokens / max) * 100)}%`;
      bar.appendChild(seg);
    };
    if (parts.length) {
      for (const x of parts) {
        const part = PART_TONES[x.type] ?? 'other';
        segment(part, x.tokens);
        row(part, partName(x.type), x.tokens);
      }
    } else {
      // The host gave no breakdown: one segment for all that is used.
      segment(tone === 'ok' ? 'msg' : tone, ctx.used);
      row(tone === 'ok' ? 'msg' : tone, t('ctxUsed'), ctx.used);
    }
    row('free', t('ctxFree'), Math.max(0, ctx.max - ctx.used));
    bar.appendChild(el('i', { 'data-part': 'free' }));
    b.append(bar, rows);
    const rw = ctx.runway;
    let line: { text: string; tone?: string; title?: string } | null = null;
    if (rw && rw.turns !== undefined) {
      const limit = t(rw.limitSource === 'compaction' ? 'ctxLimitCompaction' : 'ctxLimitMax');
      line = {
        text: runwayText(rw),
        ...(rw.turns <= RUNWAY_CHIP_AT ? { tone: 'warn' } : {}),
        title: `${t('ctxRunwayBasis', { k: num(rw.samples), per: compact(rw.perTurn), limit, left: compact(rw.remaining) })}\n${t('ctxRunwayNote')}`,
      };
    } else if (ctx.callsUntilFull !== undefined) {
      // Too few turns to go by: the per-call estimate is the best there is.
      line = { text: t('ctxCallsLeft', { n: num(ctx.callsUntilFull) }), title: [rw ? runwayText(rw) : '', t('ctxCallsNote')].filter(Boolean).join('\n') };
    }
    if (line) {
      const e = el('div', { class: 'zg-ctx__line', ...(line.tone ? { 'data-tone': line.tone } : {}) }, line.text);
      if (line.title) e.title = line.title;
      b.appendChild(e);
    }
    const when = ago(ctx.at);
    const meta = [when ? t('ctxUpdated', { t: when }) : '', ctx.compactions ? t('ctxCompacted', { n: num(ctx.compactions) }) : ''].filter(Boolean).join(' · ');
    if (meta) b.appendChild(el('div', { class: 'zg-ctx__meta' }, meta));
    const targetRow = el('div', { class: 'zg-ctx-targets' });
    targetRow.appendChild(el('span', {}, t('ctxTarget')));
    const seg = el('div', { class: 'zg-seg' });
    const activeTarget = ctx.target ?? cfg.contextTarget ?? 0;
    for (const opt of [
      { v: 0, label: t('ctxTargetAuto') },
      { v: 256_000, label: '256K' },
      { v: 500_000, label: '500K' },
      { v: 1_000_000, label: '1M' },
    ]) {
      const btn = el('button', { type: 'button', 'aria-pressed': String(activeTarget === opt.v) }, opt.label);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        cfg = { ...cfg, contextTarget: opt.v };
        for (const c of seg.querySelectorAll('button')) c.setAttribute('aria-pressed', String(c === btn));
        void rpc('contextTarget', { value: opt.v })
          .then(() => post({ op: 'hello', path: location.pathname, id: currentId(), hidden: document.hidden }))
          .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
      });
      seg.appendChild(btn);
    }
    targetRow.appendChild(seg);
    b.appendChild(targetRow);
  }
  /**
   * The quota card: the selected model's group, then the account's other groups (Claude and
   * GPT beside Gemini), each under its name with its windows. When quotaView is 'gemini-dual',
   * hides Claude/GPT and renders Gemini's 5h + Weekly windows side-by-side.
   */
  function quotaPop(name: string) {
    return (box: HTMLElement) => {
      const groups = (feedData?.quota ?? []).filter((g) => g.buckets.length);
      const q = groups.find((g) => g.name === name);
      if (!q) return;
      if (cfg.quotaView === 'gemini-dual') {
        const gemini = groups.find((g) => /gemini/i.test(g.name)) ?? q;
        const part = box.appendChild(el('div', { class: 'zg-qgroup' }));
        const label = part.appendChild(el('div', { class: 'zg-qgroup__name' }));
        label.appendChild(el('span', { title: gemini.models.join('\n') }, gemini.name));
        const dual = part.appendChild(el('div', { class: 'zg-qdual' }));
        for (const b of gemini.buckets) bucketMeter(dual, b);
        swapRow(part, gemini);
        return;
      }
      for (const g of [q, ...groups.filter((g) => g !== q)]) {
        const part = box.appendChild(el('div', { class: 'zg-qgroup' }));
        const label = part.appendChild(el('div', { class: 'zg-qgroup__name' }));
        label.appendChild(el('span', { title: g.models.join('\n') }, g.name));
        if (g === q && groups.length > 1) label.appendChild(el('span', { class: 'zg-qgroup__now' }, t('ovModelNow')));
        for (const b of g.buckets) bucketMeter(part, b);
        if (g !== q) continue;
        if (cfg.features.quotaHalo && cfg.halo?.rings === 'two' && q.buckets.length > 1) {
          const [inner, outer] = haloRings(q);
          part.appendChild(el('div', { class: 'zg-pop__line' }, t('haloTwoNote', { inner: windowName(inner!.window), outer: windowName(outer!.window) })));
        }
        swapRow(part, q);
      }
    };
  }
  /** Used up: an account with a saved sign-in that had room at its last reading, one click away. Never automatic. */
  function swapRow(box: HTMLElement, q: NativeQuotaGroup): void {
    const left = Math.min(...q.buckets.map((b) => b.remaining));
    const alt = left <= QUOTA_SWITCH_AT ? roomierAccount(q.name) : null;
    if (!alt) return;
    const row = el('div', { class: 'zg-swap' });
    const text = el('span', {}, t('quotaSwitch', { name: alt.pick.label, pct: pct(alt.remaining) }));
    const when = ago(alt.pick.quota?.at);
    if (when) text.title = t('quotaSwitchTitle', { t: when });
    const btn = el('button', { class: 'zg-pop__more', type: 'button' }, t('quotaSwitchBtn'));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closePop();
      switchAccount(alt.pick).catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
    });
    row.append(text, btn);
    box.appendChild(row);
  }
  /** One bucket of a quota group as a meter: remaining, and the reset time once some is used. */
  function bucketMeter(box: HTMLElement, b: NativeQuotaGroup['buckets'][number]): void {
    const back = until(b.resetAt);
    const at = resetClock(b.resetAt);
    const wr = b.window === 'weekly' ? b.weeklyRef : undefined;
    const diffText = wr ? `${wr.delta >= 0 ? '+' : '−'}${pct(Math.abs(wr.delta))}` : '';
    const refText = wr ? t('weeklyRef', { exp: pct(wr.expectedRemaining), diff: diffText }) : undefined;
    meter(box, {
      label: windowName(b.window),
      ...(at && back && b.remaining < 1 ? { detail: t('quotaResetAt', { t: at }), detailTitle: t('quotaReset', { t: back }) } : {}),
      value: pct(b.remaining),
      fraction: b.remaining,
      tone: quotaTone(b.remaining),
      ...(wr ? { ref: { fraction: wr.expectedRemaining, ticks: 7, title: refText } } : {}),
      ...(refText ? { sub: { text: refText, ...(wr && wr.delta < -0.1 ? { tone: 'warn' } : {}) } } : {}),
    });
  }
  /** The saved account whose last reading of this group left the most room, if any had enough. */
  function roomierAccount(group: string): { pick: NativeAccountPick; remaining: number } | null {
    const a = feedData?.accounts;
    if (!a || a.busy) return null;
    let best: { pick: NativeAccountPick; remaining: number } | null = null;
    for (const pick of a.others) {
      const g = pick.quota?.groups.find((x) => x.name === group);
      if (g && g.remaining >= SWITCH_ROOM_AT && (!best || g.remaining > best.remaining)) best = { pick, remaining: g.remaining };
    }
    return best;
  }
  function ring(fraction: number): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('data-zg-ring', '');
    svg.setAttribute('aria-hidden', 'true');
    const c = 2 * Math.PI * 6;
    const track = document.createElementNS(SVG_NS, 'circle');
    track.setAttribute('cx', '8');
    track.setAttribute('cy', '8');
    track.setAttribute('r', '6');
    track.setAttribute('class', 'zg-track');
    const arc = document.createElementNS(SVG_NS, 'circle');
    arc.setAttribute('cx', '8');
    arc.setAttribute('cy', '8');
    arc.setAttribute('r', '6');
    arc.setAttribute('class', 'zg-arc');
    arc.setAttribute('stroke-dasharray', String(c));
    arc.setAttribute('stroke-dashoffset', String(c * (1 - Math.max(0, Math.min(1, fraction)))));
    svg.append(track, arc);
    return svg;
  }
  /** A small battery: how much of the model's quota is left (the ring beside it is context used). */
  function gauge(fraction: number): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 20 12');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '11');
    svg.setAttribute('data-zg-gauge', '');
    svg.setAttribute('aria-hidden', 'true');
    const shell = document.createElementNS(SVG_NS, 'path');
    shell.setAttribute('class', 'zg-shell');
    shell.setAttribute('d', 'M3.5 1.5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM18.5 4.5v3');
    const level = document.createElementNS(SVG_NS, 'rect');
    level.setAttribute('class', 'zg-level');
    level.setAttribute('x', '3.5');
    level.setAttribute('y', '3.5');
    level.setAttribute('height', '5');
    level.setAttribute('rx', '1');
    level.setAttribute('width', String(Math.round(11 * Math.max(0, Math.min(1, fraction)) * 10) / 10));
    svg.append(shell, level);
    return svg;
  }
  function chip(kind: string, tag: 'button' | 'span' = 'span'): HTMLElement {
    const e = el(tag, { 'data-zg-chip': kind });
    if (tag === 'button') e.setAttribute('type', 'button');
    return e;
  }

  function renderInput(): void {
    const box = document.querySelector('[data-testid="agent-input-box"]');
    const trigger = box?.querySelector('[data-testid="model-selector-trigger"]');
    let host = document.querySelector('[data-zg="input"]') as HTMLElement | null;
    if (!cfg.features.inputBar || !box || !trigger) {
      host?.remove();
      document.querySelector('[data-zg="input-r"]')?.remove();
      return;
    }
    // The picker sits in block wrappers: go up to the one that is an item of the toolbar's flex row.
    let anchor: Element = trigger;
    for (let i = 0; i < 4 && anchor.parentElement && anchor.parentElement !== box; i++) {
      const d = getComputedStyle(anchor.parentElement).display;
      if (d === 'flex' || d === 'inline-flex') break;
      anchor = anchor.parentElement;
    }
    if (!host || host.previousElementSibling !== anchor) {
      host?.remove();
      host = mark(el('span'), 'input');
      anchor.after(host);
    }
    const conv = feedData?.conversation && feedData.conversation.id === currentId() ? feedData.conversation : null;
    const parts: HTMLElement[] = [];
    const right: HTMLElement[] = [];
    // Context: a ring on the right of the footer, as in Claude; the number shows only when it matters.
    // With 上下文 in Antigravity's overview panel the ring would say it twice: there it is only a warning.
    const ctx = conv?.context;
    const rw = ctx?.runway;
    const turnsLeft = rw?.turns;
    // A few turns left says more than a percentage: the chip switches to it.
    const short = turnsLeft !== undefined && turnsLeft <= RUNWAY_CHIP_AT;
    const tone = sevTone(ctx?.severity ?? '');
    const urgent = short || tone === 'warn' || tone === 'critical';
    if (ctx && (!ovOn('context') || urgent)) {
      const c = chip('context', 'button');
      c.setAttribute('data-tone', short && tone === 'ok' ? 'notice' : tone);
      c.setAttribute('aria-label', `${t('ctxLabel')} ${pct(ctx.utilization)}${short ? ` · ${t('ctxTurnsShort', { n: num(turnsLeft) })}` : ''}`);
      c.append(ring(ctx.utilization));
      if (short) c.append(el('span', {}, t('ctxTurnsShort', { n: num(turnsLeft) })));
      else if (tone !== 'ok' && tone !== 'notice') c.append(el('span', {}, pct(ctx.utilization)));
      const build = contextPop(conv!.id);
      hoverPop(c, 'ctx', build);
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(c, 'ctx', build, { pinned: true });
      });
      right.push(c);
    }
    // Quota for the selected model
    const label = trigger.getAttribute('aria-label') ?? trigger.textContent ?? '';
    const q = quotaFor(label);
    if (q && q.buckets.length) {
      const f = minRemaining(q);
      const c = chip('quota', 'button');
      c.setAttribute('data-tone', quotaTone(f) === 'ok' ? 'ok' : quotaTone(f));
      c.setAttribute('aria-label', `${t('quotaLabel')} ${pct(f)}`);
      // Plenty left: the battery says enough. The number appears once it is worth watching.
      c.append(gauge(f));
      if (f <= QUOTA_NUMBER_AT) c.append(el('span', {}, pct(f)));
      hoverPop(c, 'quota', quotaPop(q.name));
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(c, 'quota', quotaPop(q.name), { pinned: true });
      });
      parts.push(c);
    }
    // Taller box: offered only once the draft no longer fits and the box scrolls,
    // and dropped again when the draft is sent or cleared.
    if (tall && !draft.trim()) {
      tall = false;
      applyTall();
    }
    const scroller = inputScroller();
    if (scroller && (tall || scroller.scrollHeight > scroller.clientHeight + 4)) {
      const c = chip('tall', 'button');
      c.setAttribute('aria-label', t(tall ? 'collapse' : 'expand'));
      c.setAttribute('title', t(tall ? 'collapse' : 'expand'));
      c.appendChild(icon(tall ? 'shrink' : 'expand', 13));
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        tall = !tall;
        applyTall();
        render();
      });
      parts.push(c);
    }
    // Prompt templates and past prompts, put at the end of the draft.
    if (cfg.features.palette) {
      const c = chip('prompts', 'button');
      c.setAttribute('aria-label', t('promptChip'));
      c.setAttribute('title', t('promptChip'));
      c.appendChild(icon('book', 13));
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        openPalette('prompts');
      });
      parts.push(c);
    }
    // M6: AI prompt enhancement button in the input bar
    if (cfg.ai?.enabled && cfg.ai.promptEnhance) {
      const c = chip('enhance-prompt', 'button');
      c.setAttribute('aria-label', t('aiEnhanceChip'));
      c.setAttribute('title', t('aiEnhanceChip'));
      c.appendChild(icon('zap', 13));
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        const ed = box.querySelector('[contenteditable="true"]') as HTMLElement | null;
        const curText = (ed?.innerText ?? draft).trim();
        if (!curText) {
          toast(t('aiEnhanceEmpty'));
          return;
        }
        openPop(
          c,
          'ai-enhance',
          (popBox) => {
            head(popBox, t('aiEnhanceTitle'));
            const pre = el('div', { class: 'zg-enhance-pre' }, t('aiEnhanceLoading'));
            const actions = el('div', { class: 'zg-editbox__actions' });
            popBox.append(pre, actions);
            void rpc<{ enhanced: string }>('aiEnhancePrompt', { draft: curText, lang: cfg.lang }, 30_000)
              .then((res) => {
                if (!popBox.isConnected) return;
                const text = (res?.enhanced ?? '').trim();
                if (!text) {
                  setText(pre, t('palEmpty'));
                  return;
                }
                setText(pre, text);
                const cancelBtn = el('button', { type: 'button', class: 'zg-editbox__btn' }, t('msgEditCancel'));
                cancelBtn.addEventListener('click', closePop);
                const applyBtn = el('button', { type: 'button', class: 'zg-editbox__btn zg-editbox__btn--pri' }, t('aiEnhanceApply'));
                applyBtn.addEventListener('click', () => {
                  closePop();
                  if (ed && ed.isConnected) {
                    const r = document.createRange();
                    r.selectNodeContents(ed);
                    void pasteInto(ed, text, r);
                  } else {
                    void putPrompt(text, undefined, false);
                  }
                });
                actions.replaceChildren(cancelBtn, applyBtn);
              })
              .catch((err) => {
                if (popBox.isConnected) setText(pre, errText(err));
              });
          },
          { pinned: true },
        );
      });
      parts.push(c);
    }
    // Right of the footer, after Antigravity's permissions picker; without it the ring stays on the left.
    const perm = box.querySelector('[data-testid="permissions-selector-trigger"]');
    let rhost = document.querySelector('[data-zg="input-r"]') as HTMLElement | null;
    if (!perm) {
      rhost?.remove();
      parts.unshift(...right);
    } else if (!right.length) {
      rhost?.remove();
    } else {
      if (!rhost || rhost.previousElementSibling !== perm) {
        rhost?.remove();
        rhost = mark(el('span'), 'input-r');
        perm.after(rhost);
      }
      swapChips(rhost, right, conv?.id ?? '');
    }
    swapChips(host, parts, conv?.id ?? '');
  }
  /**
   * Swaps a chip host's children only when something changed, and never under an
   * open popover of the same conversation: it refreshes once the popover closes.
   */
  function swapChips(host: HTMLElement, parts: HTMLElement[], convId: string): void {
    const sig = parts.map((p) => p.outerHTML).join('');
    if (host.getAttribute('data-sig') === sig) return;
    if (pop && host.contains(pop.anchor) && host.getAttribute('data-conv') === convId) {
      stale = true;
      return;
    }
    if (pop && host.contains(pop.anchor)) closePop();
    host.replaceChildren(...parts);
    host.setAttribute('data-sig', sig);
    host.setAttribute('data-conv', convId);
  }
  /** The box that scrolls a long draft: the editable itself or its nearest ancestor with a max height. */
  function inputScroller(): HTMLElement | null {
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"],[data-testid="agent-input-box"] [contenteditable=""]') as HTMLElement | null;
    for (let e: HTMLElement | null = ed; e && e !== document.body; e = e.parentElement) {
      if (getComputedStyle(e).maxHeight !== 'none') return e;
    }
    return ed;
  }
  function applyTall(): void {
    for (const e of document.querySelectorAll('[data-zg-tall]')) if (!tall || !e.closest('[data-testid="agent-input-box"]')) e.removeAttribute('data-zg-tall');
    if (tall) inputScroller()?.setAttribute('data-zg-tall', '');
  }

  // ── footer: workspace, git, turns, tokens, cost, time ─────────────────
  function positionedAncestor(box: Element): HTMLElement | null {
    const bottom = box.getBoundingClientRect().bottom;
    for (let e = box.parentElement; e && e !== document.body; e = e.parentElement) {
      if (getComputedStyle(e).position === 'static') continue;
      return Math.abs(e.getBoundingClientRect().bottom - bottom) < 4 ? e : null;
    }
    return null;
  }
  /**
   * Antigravity's overview panel (the 概览 card from the title bar) lists its own sections:
   * 子智能体, 后台任务… ZeroG adds 上下文 as the last one, built from the panel's own classes
   * so it looks, hovers and folds the same. Open or folded is remembered for this window only.
   */
  const OV = {
    section: 'p-1',
    head: 'flex w-full items-center gap-1.5 rounded-lg border-none text-left outline-none focus-visible:ring-1 focus-visible:ring-ring bg-transparent py-1 pl-2 pr-1.5 group cursor-pointer',
    label: 'agy-hover-label text-sm opacity-50 font-medium select-none group-hover:opacity-100 transition-opacity',
    badge: 'text-[10px] font-medium opacity-50 bg-border rounded-full px-1.5 py-0.5 leading-none group-hover:opacity-100 transition-opacity',
    chevron: 'shrink-0 text-muted-foreground group-hover:text-secondary-foreground transition-[color,opacity,transform] duration-150 can-hover:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 transition-opacity',
  };
  /** Whether a part of ZeroG's overview additions is on: the overview switch and its own. */
  function ovOn(part: 'context' | 'task' | 'subagents' | 'keepOpen'): boolean {
    return cfg.features.overview && (cfg.ov ? cfg.ov[part] : true);
  }
  /** Open or folded, per section, for this window only. */
  const ovOpen: Record<string, boolean> = {};
  const OV_ORDER = ['ov-task', 'ov'];
  function overviewList(): HTMLElement | null {
    const panel = document.querySelector('[data-testid="overview-panel"]');
    if (!panel) return null;
    const row = panel.querySelector('[data-testid^="overview-panel-row-"]');
    const list = row?.parentElement?.parentElement;
    if (list && list !== panel && panel.contains(list)) return list as HTMLElement;
    return ([...panel.children].find((c) => c.classList.contains('overflow-y-auto')) as HTMLElement | undefined) ?? null;
  }
  interface OvSection {
    name: string;
    label: string;
    badge: string;
    badgeTitle?: string;
    tone?: string;
    /** What the section shows; it is rebuilt only when this changes. */
    sig: unknown;
    fill: (body: HTMLElement) => void;
  }
  function renderOverview(): void {
    const list = overviewList();
    const conv = currentConv();
    const want: OvSection[] = [];
    if (list && conv && cfg.features.overview) {
      const task = ovOn('task') ? taskSection(conv) : null;
      const ctx = ovOn('context') ? ctxSection(conv) : null;
      for (const x of [task, ctx]) if (x) want.push(x);
    }
    const names = new Set(want.map((w) => w.name));
    for (const n of OV_ORDER) if (!names.has(n)) for (const e of document.querySelectorAll(`[data-zg="${n}"]`)) e.remove();
    if (list && want.length) {
      // A section of Antigravity's own, when there is one, gives the exact classes (flat or card layout).
      const peer = [...list.children].find((c) => !c.hasAttribute('data-zg') && c.firstElementChild?.matches('button[aria-expanded]')) as HTMLElement | undefined;
      const hosts = want.map((w) => ovSection(list, w, peer));
      // Ours stay last and in this order, below any section Antigravity adds.
      const tail = [...list.children].slice(-hosts.length);
      if (hosts.some((h, i) => tail[i] !== h)) for (const h of hosts) list.appendChild(h);
    }
    tickOverview();
  }
  /** One of ZeroG's sections, built from the panel's own classes so it looks, hovers and folds the same. */
  function ovSection(list: HTMLElement, sec: OvSection, peer: HTMLElement | undefined): HTMLElement {
    let host = list.querySelector(`:scope > [data-zg="${sec.name}"]`) as HTMLElement | null;
    if (!host) {
      for (const e of document.querySelectorAll(`[data-zg="${sec.name}"]`)) e.remove();
      host = mark(el('div'), sec.name);
      list.appendChild(host);
    }
    const peerHead = peer?.firstElementChild as HTMLElement | undefined;
    const open = ovOpen[sec.name] !== false;
    const sig = JSON.stringify([sec.sig, sec.badge, sec.tone ?? '', open, peer?.className ?? '', peerHead?.className ?? '']);
    if (host.getAttribute('data-sig') === sig) return host;
    host.setAttribute('data-sig', sig);
    host.className = peer?.className || OV.section;
    const btn = el('button', { type: 'button', class: peerHead?.className || OV.head, 'aria-expanded': String(open) });
    const peerLabel = peerHead?.querySelector('.agy-hover-label') as HTMLElement | null;
    const peerBadge = peerLabel?.nextElementSibling?.tagName === 'SPAN' ? (peerLabel.nextElementSibling as HTMLElement) : null;
    const chevron = (peerHead?.querySelector(':scope > svg:last-child')?.cloneNode(true) as SVGElement | undefined) ?? icon('chevron', 16);
    chevron.setAttribute('class', OV.chevron);
    chevron.classList.toggle('rotate-90', open);
    chevron.setAttribute('data-zg-chev', '');
    btn.appendChild(el('span', { class: peerLabel?.className || OV.label }, sec.label));
    if (sec.badge) {
      const badge = el('span', { class: peerBadge?.className || OV.badge, 'data-zg-badge': '', ...(sec.tone && sec.tone !== 'ok' ? { 'data-tone': sec.tone } : {}) }, sec.badge);
      if (sec.badgeTitle) badge.title = sec.badgeTitle;
      btn.appendChild(badge);
    }
    btn.appendChild(chevron);
    btn.addEventListener('click', () => {
      ovOpen[sec.name] = !open;
      safe('overview', renderOverview);
    });
    const parts: HTMLElement[] = [btn];
    if (open) {
      const body = el('div', { class: 'zg-ov' });
      sec.fill(body);
      parts.push(body);
    }
    host.replaceChildren(...parts);
    return host;
  }
  /** The "all of it in ZeroG" link at the end of a section. */
  function ovMore(row: Element, route: string): void {
    const more = el('button', { type: 'button', class: 'zg-ov__more' }, t('popMore'));
    more.addEventListener('click', () => void openZeroG(route));
    row.appendChild(more);
  }
  function ctxSection(conv: NativeConversationFeed): OvSection | null {
    const ctx = conv.context;
    if (!ctx) return null;
    const id = conv.id;
    return {
      name: 'ov',
      label: t('ctxTitle'),
      badge: pct(Math.min(1, ctx.utilization)),
      tone: ctxTone(ctx.severity),
      sig: [id, ctx, ago(ctx.at)],
      fill: (body) => {
        contextBody(body, ctx);
        ovMore(body.querySelector('.zg-ctx__meta') ?? body.appendChild(el('div', { class: 'zg-ctx__meta' })), `context?session=${id}`);
      },
    };
  }

  // 任务: the latest run — what the agent is doing now, its plan, the steps so far.
  function taskSection(conv: NativeConversationFeed): OvSection | null {
    const task = conv.task;
    if (!task) return null;
    const ph = livePhase();
    const live = !!ph;
    const waiting = ph?.state === 'waiting';
    return {
      name: 'ov-task',
      label: t('ovTask'),
      badge: task.plan && task.plan.total ? `${num(task.plan.done)}/${num(task.plan.total)}` : num(task.steps),
      badgeTitle: task.plan && task.plan.total ? t('rowPlan', { done: task.plan.done, total: task.plan.total }) : t('steps', { n: num(task.steps) }),
      tone: waiting ? 'warn' : 'ok',
      sig: [conv.id, ph, task, live ? '' : ago(task.lastAt)],
      fill: (body) => taskBody(body, conv, task, ph),
    };
  }
  function taskBody(b: HTMLElement, conv: NativeConversationFeed, task: NativeTaskFeed, ph: ReturnType<typeof livePhase>): void {
    b.classList.add('zg-task');
    const waiting = ph?.state === 'waiting';
    const row = el('div', { class: 'zg-task__now', 'data-state': ph ? ph.state : 'idle' });
    row.appendChild(el('i', { class: 'zg-task__dot', 'aria-hidden': 'true' }));
    const what = el('span', { class: 'zg-task__what' });
    const target = el('span', { class: 'zg-task__target' });
    const clk = el('span', { class: 'zg-task__clock' });
    if (ph) {
      const kind = waiting ? 'wait' : (task.current?.kind ?? ph.kind) && (task.current?.kind ?? ph.kind) !== 'other' ? (task.current?.kind ?? ph.kind)! : 'think';
      what.textContent = t(PHASE_KEY[kind] ?? 'phThink');
      const full = (task.current?.target ?? ph.target ?? '').trim();
      target.textContent = (kind === 'edit' || kind === 'read' ? fileOf(full) : full).slice(0, 80);
      if (full) target.title = full;
      // Waiting: since the step was reached. Working: since the message was sent.
      const since = waiting ? (task.current?.since ?? task.startedAt) : task.startedAt;
      const at = Date.parse(since ?? '');
      if (Number.isFinite(at)) {
        clk.setAttribute('data-zg-since', since!);
        clk.textContent = clock(Date.now() - at);
        clk.title = t(waiting ? 'rowWaitingTitle' : 'taskRunning');
      }
    } else {
      what.textContent = t('taskEnded');
      const when = ago(task.lastAt);
      if (when) target.textContent = when;
      const from = Date.parse(task.startedAt ?? '');
      const to = Date.parse(task.lastAt ?? '');
      if (Number.isFinite(from) && Number.isFinite(to) && to >= from) {
        clk.textContent = duration(to - from);
        clk.title = t('taskTook', { t: duration(to - from) });
      }
    }
    row.append(what, target, clk);
    b.appendChild(row);
    if (task.plan && task.plan.total) planBlock(b, task.plan);
    if (task.trail.length) trailBlock(b, task);
    const meta = el('div', { class: 'zg-ov__foot' });
    if (task.background) meta.appendChild(el('span', {}, t('rowBackground', { n: num(task.background) })));
    ovMore(meta, `sessions?id=${conv.id}`);
    b.appendChild(meta);
  }
  /** "D:/work/src/auth.ts" → "auth.ts"; anything else as it is. */
  function fileOf(path: string): string {
    return /[\\/]/.test(path) ? (path.split(/[\\/]/).filter(Boolean).pop() ?? path) : path;
  }
  /** The plan: a bar with one segment per item, then the item in hand with its neighbours. */
  function planBlock(b: HTMLElement, plan: NonNullable<NativeTaskFeed['plan']>): void {
    const wrap = el('div', { class: 'zg-plan' });
    const top = el('div', { class: 'zg-plan__head' });
    top.append(el('span', {}, t('taskPlan')), el('span', { class: 'zg-plan__n' }, `${num(plan.done)}/${num(plan.total)}`));
    const bar = el('div', { class: 'zg-plan__bar', role: 'img', 'aria-label': t('rowPlan', { done: plan.done, total: plan.total }) });
    for (const it of plan.items) bar.appendChild(el('i', { 'data-s': it.status }));
    wrap.append(top, bar);
    const active = plan.items.findIndex((i) => i.status === 'active');
    const open = plan.items.findIndex((i) => i.status !== 'done');
    const focus = active >= 0 ? active : open >= 0 ? open : plan.items.length - 1;
    const from = Math.max(0, Math.min(focus - 1, plan.items.length - PLAN_SHOWN));
    const to = Math.min(plan.items.length, from + PLAN_SHOWN);
    const list = el('ol', { class: 'zg-plan__list' });
    if (from > 0) list.appendChild(el('li', { class: 'zg-plan__more' }, t('taskPlanBefore', { n: num(from) })));
    for (let i = from; i < to; i++) {
      const it = plan.items[i]!;
      const li = el('li', { 'data-s': it.status, title: it.title });
      li.append(el('i', { class: 'zg-plan__mark', 'aria-hidden': 'true' }), el('span', {}, it.title));
      list.appendChild(li);
    }
    if (to < plan.items.length) list.appendChild(el('li', { class: 'zg-plan__more' }, t('taskPlanAfter', { n: num(plan.items.length - to) })));
    wrap.appendChild(list);
    b.appendChild(wrap);
  }
  const PLAN_SHOWN = 5;
  /** Changes, commands and everything that only looks: three tones, so the run's rhythm reads at a glance. */
  const trailTone = (kind: ToolKind) => (kind === 'edit' ? 'change' : kind === 'command' ? 'run' : 'look');
  const TRAIL_H = 14;
  /** The run's tool steps in order, one cell each; hover or arrow keys read each step. */
  function trailBlock(b: HTMLElement, task: NativeTaskFeed): void {
    const wrap = el('div', { class: 'zg-trail' });
    const steps = task.trail;
    const keys: Array<[string, string]> = [['change', t('taskChange')], ['run', t('kCommand')], ['look', t('taskLook')]];
    if (task.errors) keys.push(['error', t('taskFail')]);
    wrap.appendChild(chartHead(t('taskTrail'), legend(keys)));
    const W = Math.max(120, Math.round(b.getBoundingClientRect().width) || 264);
    const slotW = Math.min(9, W / steps.length);
    const gap = slotW >= 5 ? 2 : 1;
    const cw = Math.max(1, slotW - gap);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${TRAIL_H}`, width: '100%', height: TRAIL_H, preserveAspectRatio: 'none', class: 'zg-chart zg-trail__cells', tabindex: 0, role: 'img' });
    const cells: SVGGElement[] = [];
    steps.forEach((st, i) => {
      const g = svgEl('g', { class: 'zg-col' });
      const tone = st.state === 'error' ? 'error' : st.state === 'waiting' ? 'wait' : st.state === 'cancelled' ? 'cancelled' : trailTone(st.kind);
      // Steps that change something stand full height; looking around sits lower. A failure also carries a mark above it.
      const h = tone === 'look' || tone === 'cancelled' ? 8 : TRAIL_H - 4;
      const x = Math.round(i * slotW * 10) / 10;
      g.appendChild(svgEl('rect', { x, y: TRAIL_H - h, width: cw.toFixed(1), height: h, rx: Math.min(1.5, cw / 2), 'data-k': tone }));
      if (tone === 'error') g.appendChild(svgEl('rect', { x, y: 0, width: cw.toFixed(1), height: 2, rx: 1, 'data-k': 'error' }));
      if (st.state === 'running') g.setAttribute('data-live', '');
      svg.appendChild(g);
      cells.push(g);
    });
    const read = el('div', { class: 'zg-chart__read' });
    const counts = (['edit', 'command', 'read', 'search', 'browser', 'mcp', 'plan', 'other'] as ToolKind[]).flatMap((k) => (task.tools[k] ? [`${t(KIND_KEY[k] ?? 'kOther')} ${num(task.tools[k]!)}`] : []));
    if (task.errors) counts.push(t('failed', { n: num(task.errors) }));
    if (task.earlier) counts.unshift(t('taskLatest', { n: num(steps.length) }));
    const rest = counts.map((c) => c.replace(/ /g, '\u00a0')).join(' · ');
    read.textContent = rest;
    svg.setAttribute('aria-label', `${t('taskTrail')}: ${rest}`);
    wrap.append(svg, read);
    b.appendChild(wrap);
    let on = -1;
    const show = (i: number) => {
      if (i === on) return;
      if (on >= 0) cells[on]?.removeAttribute('data-on');
      on = i;
      if (i < 0) {
        svg.removeAttribute('data-hover');
        read.removeAttribute('data-on');
        read.textContent = rest;
        return;
      }
      cells[i]!.setAttribute('data-on', '');
      svg.setAttribute('data-hover', '');
      read.setAttribute('data-on', '');
      const st = steps[i]!;
      const bits = [t('taskStepN', { n: num(st.step) }), `${t(KIND_KEY[st.kind] ?? 'kOther')}${st.target ? ` ${st.kind === 'edit' || st.kind === 'read' ? fileOf(st.target) : st.target}` : ''}`];
      if (st.ms !== undefined) bits.push(st.ms < 60_000 ? secs(st.ms) : duration(st.ms));
      if (st.state === 'error') bits.push(t('taskFail'));
      else if (st.state === 'running') bits.push(t('taskNow'));
      else if (st.state === 'waiting') bits.push(t('phWaiting'));
      else if (st.state === 'cancelled') bits.push(t('taskCancelled'));
      read.textContent = bits.join(' · ');
      if (st.target) read.title = st.target;
      else read.removeAttribute('title');
    };
    svg.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      const i = Math.floor(((((ev as MouseEvent).clientX - r.left) / r.width) * W) / slotW);
      show(i >= 0 && i < steps.length ? i : -1);
    });
    svg.addEventListener('mouseleave', () => show(-1));
    keyWalk(svg, steps.length, () => on, show);
  }
  /** Keeps the 任务 section's clocks running between feeds, without rebuilding it. */
  function tickOverview(): void {
    const live = document.querySelector('[data-zg="ov-task"] [data-zg-since]');
    if (live && !ovTimer) {
      ovTimer = setInterval(() => {
        const clocks = document.querySelectorAll('[data-zg="ov-task"] [data-zg-since]');
        if (!clocks.length) {
          if (ovTimer) clearInterval(ovTimer);
          ovTimer = null;
          return;
        }
        for (const c of clocks) setText(c, clock(Date.now() - Date.parse(c.getAttribute('data-zg-since') ?? '')));
      }, 1000);
    } else if (!live && ovTimer) {
      clearInterval(ovTimer);
      ovTimer = null;
    }
  }

  // ── subagents: figures on Antigravity's own rows ─────────────────────
  let subData = new Map<string, NativeSubagentStats>();
  let subAsk = { conv: '', key: '', at: 0, busy: false };
  const SUB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  /** Model labels compare as written, effort included: "(High)" and "(Low)" are different runs. */
  function modelKey(label: string): string {
    return label.trim().toLowerCase();
  }
  function renderSubagents(): void {
    const conv = currentConv();
    const nodes = [...document.querySelectorAll('[data-testid="subagent-node"][data-cascade-id]')] as HTMLElement[];
    if (!conv || !ovOn('subagents')) {
      for (const e of document.querySelectorAll('[data-zg="ov-sub"]')) e.remove();
      return;
    }
    if (subAsk.conv !== conv.id) {
      subData = new Map();
      subAsk = { conv: conv.id, key: '', at: 0, busy: false };
    }
    const ids = [...new Set(nodes.map((n) => (n.getAttribute('data-cascade-id') ?? '').toLowerCase()).filter((x) => SUB_ID.test(x)))];
    if (ids.length) askSubagents(conv, ids);
    const parentModel = conv.context?.model ? modelKey(conv.context.model) : '';
    for (const node of nodes) {
      const id = (node.getAttribute('data-cascade-id') ?? '').toLowerCase();
      const st = subData.get(id);
      let line = node.querySelector(':scope > [data-zg="ov-sub"]') as HTMLElement | null;
      // Antigravity may reuse a row for another subagent: the line goes with the id it was made for.
      if (line && line.getAttribute('data-sub') !== id) {
        line.remove();
        line = null;
      }
      if (!st) {
        line?.remove();
        continue;
      }
      if (!line) {
        line = mark(el('div', { 'data-sub': id }), 'ov-sub');
        node.appendChild(line);
        hoverPop(line, `sub:${id}`, subCard(id));
      }
      const sig = JSON.stringify([st, parentModel]);
      if (line.getAttribute('data-sig') === sig) continue;
      line.setAttribute('data-sig', sig);
      const parts: HTMLElement[] = [];
      const model = st.models[0]?.label;
      if (model && (st.models.length > 1 || modelKey(model) !== parentModel)) parts.push(el('span', { class: 'zg-sub__model', title: st.models.map((m) => m.label).join(', ') }, st.models.length > 1 ? t('replyModels', { model, n: num(st.models.length - 1) }) : model));
      parts.push(el('span', { title: tokenTitle(st) }, t('tokensTotal', { n: compact(used(st)) })));
      if (st.cost) parts.push(el('span', {}, `≈ ${money(st.cost)}`));
      if (st.context) {
        const tone = ctxTone(st.context.severity);
        parts.push(el('span', tone !== 'ok' ? { 'data-tone': tone } : {}, t('subContext', { p: pct(Math.min(1, st.context.utilization)) })));
      }
      line.replaceChildren();
      parts.forEach((p, i) => {
        if (i) line!.appendChild(el('span', { class: 'zg-sep', 'aria-hidden': 'true' }, '·'));
        line!.appendChild(p);
      });
    }
    for (const e of document.querySelectorAll('[data-zg="ov-sub"]')) if (!e.parentElement?.matches('[data-testid="subagent-node"]')) e.remove();
  }
  /** One request at a time; again every few seconds while the conversation runs, rarely once it is idle. */
  function askSubagents(conv: NativeConversationFeed, ids: string[]): void {
    const key = [...ids].sort().join(',');
    const every = conv.state === 'running' || conv.state === 'waiting' ? 6000 : 60_000;
    if (subAsk.busy || (key === subAsk.key && Date.now() - subAsk.at < every)) return;
    const ask = subAsk;
    ask.busy = true;
    ask.key = key;
    ask.at = Date.now();
    rpc<NativeSubagentsReply>('subagents', { id: conv.id, ids: ids.slice(0, 24) })
      .then((r) => {
        if (subAsk !== ask) return;
        for (const it of r.items ?? []) subData.set(it.id, it);
        schedule();
      })
      .catch(() => {})
      .finally(() => {
        ask.busy = false;
      });
  }
  function subCard(id: string) {
    return (box: HTMLElement) => {
      const st = subData.get(id);
      if (!st) return;
      head(box, t('subTitle'), undefined, t('subNote'));
      const prompt = st.input + st.cacheRead;
      tiles(box, [
        { label: t('statCalls'), value: num(st.calls), ...(st.retries ? { title: t('replyRetries', { n: num(st.retries) }) } : {}) },
        {
          label: t('statTokens'),
          value: compact(used(st)),
          title: tokenTitle(st),
        },
        prompt > 0 ? { label: t('statCacheHit'), value: pct(st.cacheRead / prompt), title: t('cacheHitHow') } : null,
        st.cost ? { label: t('statCost'), value: `≈ ${money(st.cost)}`, title: t('statCostNote') } : null,
        st.tps !== undefined ? { label: t('statSpeed'), value: t('tps', { n: num(Math.round(st.tps)) }), title: t('replyMedian') } : null,
        st.ttftMs !== undefined ? { label: t('statTtft'), value: secs(st.ttftMs), title: t('replyMedian') } : null,
      ]);
      if (st.context) {
        const c = st.context;
        meter(box, { label: t('ctxTitle'), detail: `${compact(c.used)} / ${compact(c.max)}`, value: pct(Math.min(1, c.utilization)), fraction: c.utilization, tone: ctxTone(c.severity) });
      }
      // The model is named here even when the row leaves it out for being the conversation's own.
      if (st.models.length) box.appendChild(el('div', { class: 'zg-pop__line' }, t('replyModelsList', { list: st.models.length > 1 ? st.models.map((m) => `${m.label} × ${num(m.calls)}`).join(' · ') : st.models[0]!.label })));
      const when = ago(st.at);
      if (when) box.appendChild(el('div', { class: 'zg-pop__line' }, t('subLast', { t: when })));
    };
  }

  // ── the overview stays open from one conversation to the next ──────────
  /**
   * The panel's state in the conversation shown, and a reopen still to do after a switch.
   * `docked`: the open panel sat beside the conversation. In a narrow window Antigravity shows it over the
   * conversation instead, and opening that again after a switch would cover the conversation just opened.
   */
  let ovKeep: { id: string | null; open: boolean; docked: boolean; seenAt: number; since: number; reopen: boolean } = { id: null, open: false, docked: false, seenAt: 0, since: 0, reopen: false };
  const OV_SETTLE_MS = 300;
  const OV_REOPEN_MS = 2000;
  /** Whether the overview panel sits beside the conversation rather than over it. */
  function ovDocked(): boolean {
    const panel = document.querySelector('[data-testid="overview-panel"]');
    const chat = document.querySelector('[data-testid="autoscroll-viewport"]');
    if (!panel || !chat) return true;
    const a = panel.getBoundingClientRect();
    const b = chat.getBoundingClientRect();
    if (!a.width || !b.width) return true;
    return a.left >= b.right - 1 || a.right <= b.left + 1;
  }
  function keepOverview(): void {
    const pinNarrow = cfg.features.overview && cfg.ov?.pinNarrow === true;
    document.documentElement.toggleAttribute('data-zg-ov-pin', pinNarrow);
    const btn = document.querySelector('[data-testid="toggle-overview-panel"][aria-pressed]') as HTMLElement | null;
    const id = currentId();
    const open = btn?.getAttribute('aria-pressed') === 'true';
    if (!btn || !id || !ovOn('keepOpen')) {
      ovKeep = { id, open, docked: false, seenAt: 0, since: 0, reopen: false };
      return;
    }
    if (id !== ovKeep.id) {
      // Open (and docked or pinned) when the user left the previous conversation: open it again here, once, if Antigravity closed it.
      const reopen = ovKeep.id !== null && ovKeep.open && (ovKeep.docked || pinNarrow);
      ovKeep = { id, open, docked: ovKeep.docked || pinNarrow, seenAt: ovKeep.seenAt, since: Date.now(), reopen };
      if (reopen) {
        setTimeout(schedule, OV_SETTLE_MS + 50);
        setTimeout(schedule, OV_REOPEN_MS + 50);
      }
      return;
    }
    if (ovKeep.reopen) {
      const waited = Date.now() - ovKeep.since;
      if (open || waited > OV_REOPEN_MS) ovKeep.reopen = false;
      else if (waited >= OV_SETTLE_MS) {
        ovKeep.reopen = false;
        btn.click();
        return;
      } else return;
    }
    ovKeep.open = open;
    // Where the panel sits is read at most once a second, and only while it is open.
    const now = Date.now();
    if (open && now - ovKeep.seenAt >= 1000) {
      ovKeep.seenAt = now;
      ovKeep.docked = pinNarrow || ovDocked();
    }
  }
  /** The user's own click on the toggle wins over a pending reopen. */
  function onTogglePointer(ev: Event): void {
    const target = ev.target as Element | null;
    if (target?.closest?.('[data-testid="toggle-overview-panel"]')) ovKeep.reopen = false;
  }
  function renderFooter(): void {
    const box = document.querySelector('[data-testid="agent-input-box"]');
    const conv = feedData?.conversation && feedData.conversation.id === currentId() ? feedData.conversation : null;
    let host = document.querySelector('[data-zg="footer"]') as HTMLElement | null;
    const showStats = cfg.features.footer && !!conv;
    const phase = box ? phaseView() : null;
    if (!box || (!showStats && !phase)) {
      stopOrb();
      host?.remove();
      return;
    }
    const anchor = positionedAncestor(box);
    const parent = anchor ?? box.parentElement;
    if (!parent) return;
    if (!host || host.parentElement !== parent) {
      host?.remove();
      host = mark(el('div'), 'footer');
      host.classList.toggle('zg-inline', !anchor);
      if (anchor) parent.appendChild(host);
      else box.after(host);
    }
    if (phase && host.firstChild !== phase) host.prepend(phase);
    if (!showStats || !conv) {
      host.removeAttribute('data-sig');
      for (const c of [...host.children]) if (c !== phase) c.remove();
      return;
    }
    const sig = JSON.stringify([conv.id, conv.workspace, conv.git, conv.turns, conv.stepCount, conv.tokens, conv.cost, conv.speed, conv.summaries.reduce((n, s) => n + (s.durationMs ?? 0), 0)]);
    if (host.getAttribute('data-sig') === sig) return;
    // Never pull the stats out from under their open card: the next feed redraws them.
    if (pop && host.contains(pop.anchor)) return;
    host.setAttribute('data-sig', sig);
    // One quiet row under the box, right-aligned like Antigravity's own status text:
    // current workspace folder (clickable for reveal/copy), Git branch when inside a repo, and turn stats.
    const parts: HTMLElement[] = [];
    const ws = conv.workspace;
    if (ws?.name) {
      const dirChip = el('button', { type: 'button', class: 'zg-foot-dir' });
      dirChip.append(icon('folder', 12), el('span', { class: 'zg-trunc' }, ws.name));
      const revealLabel = t(/^([a-zA-Z]:\\|\\\\)/.test(ws.path) ? 'fileRevealWin' : cfg.mac ? 'fileRevealMac' : 'fileRevealLinux');
      dirChip.title = `${ws.path}\n${t('copyPath')}`;
      dirChip.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(
          dirChip,
          'dir',
          (box) =>
            fillMenu(
              box,
              [
                {
                  icon: 'folder',
                  label: revealLabel,
                  run: async () => {
                    const r = await rpc<{ ok: boolean }>('reveal', { path: ws.path });
                    if (!r.ok) toast(t('fileMissing'), 'bad');
                  },
                },
                {
                  icon: 'copy',
                  label: t('fileCopyPath'),
                  run: () => copy(ws.path).then(() => toast(t('copiedPath'))),
                },
              ],
              dirChip,
            ),
          { pinned: true, prefer: 'above', menu: true },
        );
      });
      parts.push(dirChip);
    }
    const git = conv.git;
    if (git && !('error' in git)) {
      const chip = el('button', { type: 'button', class: 'zg-foot-git' });
      const name = git.detached ? t('gitDetached') : (git.branch ?? '?');
      chip.append(icon('branch', 12), el('span', { class: 'zg-trunc' }, name));
      const extra: string[] = [];
      if (git.changed) extra.push(`±${num(git.changed)}`);
      if (git.ahead) extra.push(`↑${num(git.ahead)}`);
      if (git.behind) extra.push(`↓${num(git.behind)}`);
      if (extra.length) chip.appendChild(el('span', { class: git.conflicts ? 'zg-bad' : git.changed ? 'zg-warn' : '' }, extra.join(' ')));
      const title = [t('gitTitle', { branch: name }), git.changed ? t('gitChanged', { n: num(git.changed) }) : t('gitClean'), git.ahead ? t('gitAhead', { n: num(git.ahead) }) : '', git.behind ? t('gitBehind', { n: num(git.behind) }) : '', git.conflicts ? t('gitConflicts', { n: num(git.conflicts) }) : ''].filter(Boolean);
      if (ws) title.push('', ws.path, t('copyPath'));
      chip.title = title.join('\n');
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(
          chip,
          'git',
          (popBox) => {
            head(
              popBox,
              t('gitSwitchTitle'),
              ws
                ? {
                    label: t('fileCopyPath'),
                    run: () =>
                      void copy(ws.path)
                        .then(() => {
                          closePop();
                          toast(t('copiedPath'));
                        })
                        .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad')),
                  }
                : undefined,
            );
            const filter = el('input', { type: 'text', class: 'zg-git-filter', placeholder: t('gitFilter'), 'aria-label': t('gitFilter') });
            const listEl = el('div', { class: 'zg-git-list' });
            popBox.append(filter, listEl);
            let branches: NativeGitBranchesReply['branches'] = [];
            let sel = 0;
            const draw = () => {
              const q = filter.value.trim().toLowerCase();
              const matched = q ? branches.filter((b) => b.name.toLowerCase().includes(q) || (b.upstream ?? '').toLowerCase().includes(q)) : branches;
              if (!matched.length) {
                listEl.replaceChildren(el('div', { class: 'zg-git-empty' }, t('gitNoBranch')));
                return;
              }
              sel = Math.max(0, Math.min(sel, matched.length - 1));
              const nodes = matched.map((b, i) => {
                const item = el('button', { type: 'button', class: 'zg-git-item', ...(b.current ? { 'data-cur': '1' } : {}), ...(i === sel ? { 'data-sel': '1' } : {}) });
                item.append(el('span', { class: 'zg-git-item__name' }, `${b.current ? '✓ ' : ''}${b.name}`), el('span', { class: 'zg-git-item__meta' }, b.hash));
                item.addEventListener('click', (ev) => {
                  ev.stopPropagation();
                  if (b.current) {
                    closePop();
                    return;
                  }
                  item.disabled = true;
                  void rpc<{ ok: boolean; branch: string }>('gitSwitch', { id: conv.id, branch: b.name })
                    .then(() => {
                      closePop();
                      toast(t('gitSwitched', { branch: b.name }));
                      post({ op: 'hello', path: location.pathname, id: currentId(), hidden: document.hidden });
                    })
                    .catch((err) => {
                      item.disabled = false;
                      toast(t('actionFailed', { error: errText(err) }), 'bad');
                    });
                });
                return item;
              });
              listEl.replaceChildren(...nodes);
            };
            filter.addEventListener('input', () => {
              sel = 0;
              draw();
            });
            filter.addEventListener('keydown', (ev) => {
              if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                ev.preventDefault();
                sel += ev.key === 'ArrowDown' ? 1 : -1;
                draw();
              } else if (ev.key === 'Enter') {
                ev.preventDefault();
                (listEl.querySelector('.zg-git-item[data-sel]') as HTMLButtonElement | null)?.click();
              }
            });
            listEl.replaceChildren(el('div', { class: 'zg-git-empty' }, '…'));
            void rpc<NativeGitBranchesReply>('gitBranches', { id: conv.id })
              .then((res) => {
                branches = res.branches;
                draw();
                filter.focus();
              })
              .catch((err) => listEl.replaceChildren(el('div', { class: 'zg-git-empty' }, errText(err))));
          },
          { pinned: true },
        );
      });
      parts.push(chip);
    }
    const tk = conv.tokens && conv.tokens.calls ? conv.tokens : null;
    const summary = [t('steps', { n: num(conv.stepCount) })];
    if (tk) summary.push(t('tokensTotal', { n: compact(used(tk)) }));
    const stats = el('button', { type: 'button', class: 'zg-foot-stats', 'aria-label': t('statsTitle') }, summary.join(' · '));
    const card = (box: HTMLElement) => {
      head(box, t('statsTitle'), { label: t('qaDetails'), run: () => void openZeroG(`sessions?id=${conv.id}`) }, t('statsNote'));
      const active = conv.summaries.reduce((n, s) => n + (s.durationMs ?? 0), 0);
      const sp = conv.speed;
      tiles(box, [
        { label: t('statTurns'), value: num(conv.turns) },
        { label: t('statSteps'), value: num(conv.stepCount) },
        active > 0 ? { label: t('statActive'), value: duration(active) } : null,
        tk
          ? {
              label: t('statTokens'),
              value: compact(used(tk)),
              title: tokenTitle(tk, `${t('statCalls')} ${num(tk.calls)}`),
            }
          : null,
        sp ? { label: t('statSpeed'), value: t('tps', { n: num(Math.round(sp.tps)) }), title: t('speedMedian', { n: num(sp.samples) }) } : null,
        sp?.ttftMs !== undefined ? { label: t('statTtft'), value: secs(sp.ttftMs), title: t('speedMedian', { n: num(sp.samples) }) } : null,
      ]);
      if (conv.cost) {
        const line = el('div', { class: 'zg-pop__line' }, `${t('statCost')} ≈ ${money(conv.cost)}`);
        line.title = t('statCostNote');
        box.appendChild(line);
      }
      if (tk) later(box, callsFor(conv), 150, (slot, data) => speedChart(slot, data.calls));
    };
    hoverPop(stats, 'stats', card);
    stats.addEventListener('click', (e) => {
      e.stopPropagation();
      openPop(stats, 'stats', card, { pinned: true });
    });
    parts.push(stats);
    host.replaceChildren(...(phase ? [phase] : []), ...parts);
    renderStall();
  }

  /** Stream-stall detector: warns when a running response goes silent beyond stallAlertSec. */
  function renderStall(): void {
    const threshold = (cfg.stallAlertSec ?? 60) * 1000;
    const ph = livePhase();
    const id = currentId() ?? '';
    if (id !== stall.convId) {
      stall.convId = id;
      const act = Date.parse(feedData?.conversation?.id === id ? (feedData.conversation.lastActivityAt ?? '') : '');
      stall.lastAt = Number.isFinite(act) ? act : Date.now();
      stall.lastSteps = feedData?.conversation?.id === id ? feedData.conversation.stepCount : -1;
      stall.dismissedAt = 0;
    }
    const existing = document.querySelector('[data-zg="stall"]') as HTMLElement | null;
    if (!threshold || !ph || ph.state !== 'running') {
      existing?.remove();
      return;
    }
    const silentMs = Date.now() - stall.lastAt;
    if (silentMs < threshold || stall.dismissedAt >= stall.lastAt) {
      existing?.remove();
      return;
    }
    const footer = document.querySelector('[data-zg="footer"]') as HTMLElement | null;
    const host = footer ?? (document.querySelector('[data-zg="input"]') as HTMLElement | null);
    if (!host) {
      existing?.remove();
      return;
    }
    let badge = existing;
    if (!badge || badge.parentElement !== host) {
      badge?.remove();
      badge = mark(el('button', { type: 'button', title: t('stallHint') }), 'stall');
      badge.append(el('span', { class: 'zg-dot' }), el('span', { class: 'zg-t' }));
      badge.addEventListener('click', (e) => {
        e.stopPropagation();
        stall.dismissedAt = Date.now();
        badge?.remove();
      });
      host.prepend(badge);
    }
    setText(badge.querySelector('.zg-t')!, t('stallWarn', { t: duration(silentMs) }));
  }

  /** M6: Auto-translate expanded thinking blocks & sidebar conversation titles, plus Tab ghost prediction. */
  function clearGhost(): void {
    ghostText = '';
    ghostBox?.remove();
    ghostBox = null;
    if (ghostTimer) {
      clearTimeout(ghostTimer);
      ghostTimer = null;
    }
  }
  function showGhost(text: string): void {
    const box = document.querySelector('[data-testid="agent-input-box"]') as HTMLElement | null;
    if (!text.trim() || !box) {
      clearGhost();
      return;
    }
    ghostText = text;
    if (!ghostBox || !ghostBox.isConnected) {
      ghostBox = mark(el('div', { role: 'status' }), 'ghost');
      ghostBox.addEventListener('click', (e) => {
        e.stopPropagation();
        acceptGhost();
      });
      ensureRoot().appendChild(ghostBox);
    }
    ghostBox.replaceChildren(el('span', { class: 'zg-ghost__text' }, text), el('span', { class: 'zg-ghost__kbd' }, t('aiGhostTab')));
    place(ghostBox, box, 'above');
  }
  function acceptGhost(): boolean {
    const text = ghostText;
    if (!text) return false;
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement | null;
    clearGhost();
    if (!ed) return false;
    void pasteInto(ed, text, null);
    return true;
  }
  function scheduleTabComplete(text: string): void {
    if (!cfg.ai?.enabled || !cfg.ai.tabComplete || ownPaste || pasting) {
      clearGhost();
      return;
    }
    if (ghostTimer) clearTimeout(ghostTimer);
    ghostText = '';
    ghostBox?.remove();
    ghostBox = null;
    const trimmed = text.trim();
    if (trimmed.length < 8) return;
    const my = ++ghostSeq;
    ghostTimer = setTimeout(() => {
      ghostTimer = null;
      void rpc<{ completion?: string }>('aiComplete', { draft: text, title: currentConv()?.title, lang: cfg.lang }, 10_000)
        .then((res) => {
          if (my !== ghostSeq || !active || draft !== text) return;
          if (res?.completion?.trim()) showGhost(res.completion.trim());
        })
        .catch(() => {});
    }, 550);
  }
  function renderAiThinking(): void {
    if (!cfg.ai?.enabled || !cfg.ai.translateThinking) return;
    const vp = document.querySelector('[data-testid="autoscroll-viewport"]');
    if (!vp) return;
    const nodes = vp.querySelectorAll('details[open], button[aria-expanded="true"]');
    for (const node of nodes) {
      if (translatedThink.has(node) || node.closest('[data-zg],[data-testid="worked-for-collapsible"]')) continue;
      const isDetails = node.tagName === 'DETAILS';
      const headText = norm(hostText(isDetails ? node.querySelector('summary') : node));
      if (!THINKING_LABEL.test(headText)) continue;
      const host = isDetails ? node : node.nextElementSibling;
      if (!host || host.querySelector('[data-zg="think-tr"]')) continue;
      const bodyText = norm(isDetails ? [...node.children].filter((c) => c.tagName !== 'SUMMARY').map((c) => c.textContent ?? '').join('\n') : (host.textContent ?? ''));
      if (bodyText.length < 20) continue;
      translatedThink.add(node);
      const box = mark(el('div'), 'think-tr');
      box.append(el('div', { class: 'zg-tr__head' }, t('aiThinkTr')), el('div', { class: 'zg-t' }, t('aiThinkTranslating')));
      host.appendChild(box);
      void rpc<{ translated?: string }>('aiTranslate', { text: bodyText, targetLang: cfg.lang, kind: 'thinking' }, 30_000)
        .then((res) => {
          if (!box.isConnected) return;
          if (res?.translated) setText(box.querySelector('.zg-t')!, res.translated);
          else box.remove();
        })
        .catch(() => box.remove());
    }
  }
  function needsTitleTranslate(text: string, lang: string): boolean {
    if (text.length < 4 || text.length > 180) return false;
    if (/^(zh|ja|ko|ru|ar|th)/i.test(lang)) {
      const latin = (text.match(/[A-Za-z]/g) ?? []).length;
      const nonAscii = (text.match(/[^\x00-\x7f]/g) ?? []).length;
      return latin >= 4 && latin > nonAscii * 2;
    }
    if (/^en/i.test(lang)) return /[\u3040-\u9fff\uac00-\ud7af\u0400-\u04ff]/.test(text);
    return false;
  }
  function renderAiTitles(): void {
    if (!cfg.ai?.enabled || !cfg.ai.translateTitles) return;
    for (const span of document.querySelectorAll('[data-testid="conversation-row-sidebar"] span.truncate')) {
      const elSpan = span as HTMLElement;
      const orig = elSpan.getAttribute('data-zg-title-orig') ?? (elSpan.textContent ?? '').trim();
      if (!orig || !needsTitleTranslate(orig, cfg.lang)) continue;
      const cached = titleTrCache.get(`${cfg.lang}:${orig}`);
      if (cached) {
        if (!elSpan.hasAttribute('data-zg-title-orig')) elSpan.setAttribute('data-zg-title-orig', orig);
        if (elSpan.textContent !== cached) elSpan.textContent = cached;
        if (!elSpan.title) elSpan.title = orig;
        continue;
      }
      const key = `${cfg.lang}:${orig}`;
      if (titleTrPending.has(key) || titleTrPending.size >= 4) continue;
      titleTrPending.add(key);
      elSpan.setAttribute('data-zg-title-orig', orig);
      void rpc<{ translated?: string }>('aiTranslate', { text: orig, targetLang: cfg.lang, kind: 'title' }, 15_000)
        .then((res) => {
          if (res?.translated) {
            titleTrCache.set(key, res.translated);
            if (elSpan.isConnected) {
              elSpan.textContent = res.translated;
              elSpan.title = orig;
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          titleTrPending.delete(key);
        });
    }
  }

  /** Auto-expand thinking blocks once & auto-collapse completed MCP tool cards once. */
  function renderAutoFold(): void {
    if (cfg.features.autoExpandThinking) {
      const vp = document.querySelector('[data-testid="autoscroll-viewport"]');
      if (vp) {
        for (const node of vp.querySelectorAll('button[aria-expanded="false"],details:not([open])')) {
          if (autoToggled.has(node) || node.closest('[data-zg],[data-testid="worked-for-collapsible"]')) continue;
          const label = norm(hostText(node.tagName === 'DETAILS' ? node.querySelector('summary') : node));
          if (THINKING_LABEL.test(label)) {
            autoToggled.add(node);
            if (node.tagName === 'DETAILS') (node as HTMLDetailsElement).open = true;
            else (node as HTMLButtonElement).click();
          }
        }
      }
    }
    if (cfg.features.autoCollapseMcp) {
      for (const box of document.querySelectorAll('[data-testid="turn-cards-container"]')) {
        for (const btn of box.querySelectorAll('button[aria-expanded="true"]')) {
          if (autoToggled.has(btn) || btn.closest('[data-zg]')) continue;
          const label = norm(hostText(btn));
          if (!/\bmcp\b|mcp_/i.test(label)) continue;
          const card = btn.parentElement;
          if (card?.querySelector('[data-testid="status-loading-spinner"]')) continue;
          if (/(running|pending|executing|运行中|执行中)$/i.test(label)) continue;
          autoToggled.add(btn);
          (btn as HTMLButtonElement).click();
        }
      }
    }
  }

  // ── running visuals: the input box, the sidebar rows, the phase orb ───
  /** The open conversation's live state, from the feed only: nothing is guessed. */
  function livePhase(): { state: 'running' | 'waiting'; kind?: string; target?: string } | null {
    const id = currentId();
    if (!id) return null;
    const r = feedData?.rows?.[id];
    if (r && (r.state === 'running' || r.state === 'waiting')) return { state: r.state, ...(r.current?.kind ? { kind: r.current.kind } : {}), ...(r.current?.target ? { target: r.current.target } : {}) };
    const c = feedData?.conversation;
    if (c && c.id === id && (c.state === 'running' || c.state === 'waiting')) return { state: c.state };
    return null;
  }
  /**
   * A hidden window (minimised, or another tab in front) holds every effect still. A window that
   * is visible but not focused keeps moving: that is exactly when a glance should tell you the
   * agent is still working.
   */
  let still = false;
  function updateStill(): void {
    const next = document.hidden;
    if (next === still) return;
    still = next;
    comets?.hold(still);
    for (const e of document.querySelectorAll('[data-zg="glow"],[data-zg="rowglow"]')) e.toggleAttribute('data-still', still);
    if (!still) orbKick();
  }
  const comets: CometEngine | null = typeof cometFactory === 'function' ? cometFactory() : null;
  const FX_LEVELS = ['light', 'standard', 'bold'];
  const FX_PALETTES = ['orbit', 'dawn', 'lagoon', 'ink', 'host'];
  /** The effect settings, checked: a bad value falls back to the default look. */
  function fx(): { level: EffectLevel; palette: EffectPalette; speed: number } {
    const e = cfg.effects;
    return {
      level: (e && FX_LEVELS.includes(e.level) ? e.level : 'standard') as EffectLevel,
      palette: (e && FX_PALETTES.includes(e.palette) ? e.palette : 'orbit') as EffectPalette,
      speed: e && Number.isFinite(e.speed) ? Math.max(50, Math.min(200, e.speed)) : 100,
    };
  }
  /** Changes whenever Antigravity's theme does, so the effect's colours are worked out again. */
  function themeKey(): string {
    const cs = getComputedStyle(document.documentElement);
    return `${cs.getPropertyValue('--background')}|${cs.getPropertyValue('--primary')}|${cs.getPropertyValue('--warning')}|${document.documentElement.className}`;
  }
  /**
   * A comet along the edge of Antigravity's composer. Its layer sits under the composer's card, so
   * the light shows on the 1 px ring and just outside it, never over what you type.
   */
  function renderGlow(): void {
    const box = document.querySelector('[data-testid="agent-input-box"]');
    const shell = box?.querySelector('.surface-composer') as HTMLElement | null;
    const ph = cfg.features.runGlow && comets ? livePhase() : null;
    const usable = !!shell && !!ph && getComputedStyle(shell).position !== 'static';
    let g = usable ? (shell!.querySelector(':scope > [data-zg="glow"]:not([data-leaving])') as HTMLElement | null) : null;
    for (const old of document.querySelectorAll('[data-zg="glow"]:not([data-leaving])')) if (old !== g) comets ? comets.leave(old as HTMLElement) : old.remove();
    if (!usable || !shell || !ph || !comets) return;
    if (!g) {
      g = mark(el('span', { 'aria-hidden': 'true' }), 'glow');
      shell.prepend(g);
    }
    g.toggleAttribute('data-still', still);
    comets.sync(g, shell, { kind: 'ring', ...fx(), state: ph.state, theme: themeKey() });
  }

  // ── quota halo: what is left of the selected model's quota, along the input box's edge ──
  /** Above half the line keeps the theme's colour; it warms as the quota runs down. */
  const haloTone = (f: number) => (f <= 0.05 ? 'critical' : f <= 0.2 ? 'warn' : f <= 0.5 ? 'notice' : 'ok');
  /** 'one': the window with the least left. 'two': the shorter window on the edge, the longer one just outside. */
  function haloRings(q: NativeQuotaGroup): NativeQuotaGroup['buckets'] {
    if (cfg.halo?.rings === 'two' && q.buckets.length > 1) {
      const rank = (w: string) => (w === '5h' ? 0 : w === 'daily' ? 1 : w === 'weekly' ? 2 : 3);
      return [...q.buckets].sort((a, b) => rank(a.window) - rank(b.window)).slice(0, 2);
    }
    return [q.buckets.reduce((a, b) => (b.remaining < a.remaining ? b : a))];
  }
  /**
   * Half of the box's outline, from the middle of the top edge round one side to the middle of the
   * bottom. Two halves with the same share drawn grow out of the top like a gauge and meet at the
   * bottom when the quota is full. `o` moves the outline out (positive) or in.
   */
  function haloHalf(w: number, h: number, r: number, o: number, right: boolean): string {
    const x0 = -o;
    const y0 = -o;
    const x1 = w + o;
    const y1 = h + o;
    const R = Math.max(0, r + o);
    const cx = w / 2;
    const f = (n: number) => n.toFixed(2);
    return right
      ? `M${f(cx)} ${f(y0)}H${f(x1 - R)}A${f(R)} ${f(R)} 0 0 1 ${f(x1)} ${f(y0 + R)}V${f(y1 - R)}A${f(R)} ${f(R)} 0 0 1 ${f(x1 - R)} ${f(y1)}H${f(cx)}`
      : `M${f(cx)} ${f(y0)}H${f(x0 + R)}A${f(R)} ${f(R)} 0 0 0 ${f(x0)} ${f(y0 + R)}V${f(y1 - R)}A${f(R)} ${f(R)} 0 0 0 ${f(x0 + R)} ${f(y1)}H${f(cx)}`;
  }
  let haloObs: ResizeObserver | null = null;
  let haloShell: Element | null = null;
  function renderHalo(): void {
    const box = document.querySelector('[data-testid="agent-input-box"]');
    const shell = box?.querySelector('.surface-composer') as HTMLElement | null;
    const trigger = box?.querySelector('[data-testid="model-selector-trigger"]');
    const q = cfg.features.quotaHalo && shell && trigger ? quotaFor(trigger.getAttribute('aria-label') ?? trigger.textContent ?? '') : null;
    const usable = !!shell && !!q && q.buckets.length > 0 && getComputedStyle(shell).position !== 'static';
    let h = usable ? (shell!.querySelector(':scope > [data-zg="halo"]') as HTMLElement | null) : null;
    for (const old of document.querySelectorAll('[data-zg="halo"]')) if (old !== h) old.remove();
    if (!usable || !shell || !q) {
      haloObs?.disconnect();
      haloObs = null;
      haloShell = null;
      return;
    }
    // The outline follows the box as it grows with the draft or the window is resized.
    if (haloShell !== shell) {
      haloObs?.disconnect();
      haloShell = shell;
      haloObs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => schedule()) : null;
      haloObs?.observe(shell);
    }
    if (!h) {
      h = mark(el('span', { 'aria-hidden': 'true' }), 'halo');
      shell.prepend(h);
    }
    // While the agent works the running light has the edge to itself.
    h.toggleAttribute('data-quiet', !!(cfg.features.runGlow && comets && livePhase()));
    const rings = haloRings(q);
    const w = shell.offsetWidth;
    const hh = shell.offsetHeight;
    const shares = rings.map((b) => Math.max(0, Math.min(1, b.remaining)));
    const geo = `${w}x${hh}r${getComputedStyle(shell).borderTopLeftRadius}n${rings.length}`;
    if (h.getAttribute('data-geo') !== geo) {
      h.setAttribute('data-geo', geo);
      if (w < 8 || hh < 8) {
        h.replaceChildren();
        return;
      }
      const radius = Math.max(0, Math.min(parseFloat(getComputedStyle(shell).borderTopLeftRadius) || 0, w / 2, hh / 2));
      const svg = svgEl('svg', { width: w, height: hh, viewBox: `0 0 ${w} ${hh}` });
      rings.forEach((_, i) => {
        // The first line lies on the edge of Antigravity's card (1 px inside the frame), over it, so the
        // box's own border takes the colour; the second runs 3 px outside the frame.
        const o = i === 0 ? -1 : 3;
        const g = svgEl('g', i ? { 'data-outer': '' } : {});
        for (const right of [true, false]) {
          const p = svgEl('path', { d: haloHalf(w, hh, radius, o, right), pathLength: 1 });
          p.style.strokeDasharray = `${shares[i]!.toFixed(4)} 1`;
          g.appendChild(p);
        }
        svg.appendChild(g);
      });
      h.replaceChildren(svg);
    }
    h.querySelectorAll('g').forEach((g, i) => {
      const f = shares[i];
      if (f === undefined) return;
      g.setAttribute('data-tone', haloTone(f));
      g.setAttribute('data-window', rings[i]!.window);
      g.toggleAttribute('data-empty', f <= 0.001);
      for (const p of g.querySelectorAll('path')) p.style.strokeDasharray = `${f.toFixed(4)} 1`;
    });
  }

  const ORB_N = 9;
  /** The orb's points, from the effect palette's first colour to its second. */
  let orbColors: string[] = [];
  let orbColorsFor = '';
  function orbPalette(where: Element): string[] {
    const key = `${fx().palette}|${themeKey()}`;
    if (key === orbColorsFor && orbColors.length) return orbColors;
    const { a, b }: { a: [number, number, number]; b: [number, number, number] } = comets ? comets.tones(fx().palette, where) : { a: [91, 141, 239], b: [167, 123, 243] };
    orbColors = Array.from({ length: ORB_N }, (_, i) => {
      const f = i / (ORB_N - 1);
      const mix = (x: number, y: number) => Math.round(x + (y - x) * f);
      return `rgb(${mix(a[0], b[0])},${mix(a[1], b[1])},${mix(a[2], b[2])})`;
    });
    orbColorsFor = key;
    return orbColors;
  }
  const PHASE_KEY: Record<string, string> = { think: 'phThink', command: 'phCommand', edit: 'phEdit', read: 'phRead', search: 'phSearch', browser: 'phBrowser', mcp: 'phMcp', plan: 'phPlan', wait: 'phWaiting' };
  let orb: { el: HTMLElement; canvas: HTMLCanvasElement; what: HTMLElement; target: HTMLElement; pts: Array<{ x: number; y: number; a: number }>; shape: string; frame: number; last: number; colors: string[] } | null = null;
  /** Where particle i sits at time t (seconds) in a 16 px box, and how bright it is. Each shape stands for one kind of step. */
  function orbPoint(shape: string, t: number, i: number): { x: number; y: number; a: number } {
    const n = ORB_N;
    const ang = (i / n) * Math.PI * 2;
    const wave = (v: number) => 0.5 + 0.5 * Math.sin(v);
    switch (shape) {
      case 'wait': {
        // Gathered into one small point that breathes.
        const r = 1.4 + 0.8 * wave(t * 2.4);
        return { x: 8 + Math.cos(ang) * r, y: 8 + Math.sin(ang) * r, a: 0.45 + 0.55 * wave(t * 2.4) };
      }
      case 'command': {
        // A ring turning fast, its head bright.
        const a = ang + t * 4.2;
        return { x: 8 + Math.cos(a) * 5.4, y: 8 + Math.sin(a) * 5.4, a: 0.15 + 0.85 * ((i + 1) / n) };
      }
      case 'edit': {
        // A grid filling in, cell by cell, like typing.
        const col = i % 3;
        const row = Math.floor(i / 3);
        const typed = Math.floor(t * 5) % (n + 4);
        return { x: 8 + (col - 1) * 4.4, y: 8 + (row - 1) * 4.4, a: i < typed ? 0.95 : 0.2 };
      }
      case 'read':
      case 'plan': {
        // Lines of text, long to short, a highlight passing over them.
        const row = i < 4 ? 0 : i < 7 ? 1 : 2;
        const col = i < 4 ? i : i < 7 ? i - 4 : i - 7;
        const x = 2.6 + col * 3.6;
        const y = 8 + (row - 1) * 4.4;
        const sweep = -2 + ((t * 0.75) % 1) * 20;
        const near = Math.max(0, 1 - Math.abs(x + row * 3 - sweep) / 4);
        return { x, y, a: shape === 'plan' && col === 0 ? 0.95 : 0.34 + 0.66 * near };
      }
      case 'search': {
        // Points scattered on a disc, lit as a radar sweep passes.
        const r = 1.6 + 4 * Math.sqrt((i + 0.5) / n);
        const th = i * 2.39996;
        const sweep = t * 3.2;
        const d = Math.abs(((th - sweep) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
        return { x: 8 + Math.cos(th) * r, y: 8 + Math.sin(th) * r, a: 0.18 + 0.82 * Math.max(0, 1 - d / 1.3) };
      }
      case 'browser': {
        // A globe: two orbits crossing.
        const flat = i < 5;
        const ph = t * 1.8 + (flat ? i : i - 5) * (Math.PI * 2) / (flat ? 5 : 4);
        const rx = flat ? 5.6 : 2.2;
        const ry = flat ? 2.2 : 5.6;
        return { x: 8 + Math.cos(ph) * rx, y: 8 + Math.sin(ph) * ry, a: 0.3 + 0.7 * wave(ph) };
      }
      case 'mcp': {
        // A hub and its spokes, pulses running outward.
        if (i === 0) return { x: 8, y: 8, a: 1 };
        const a = ((i - 1) / (n - 1)) * Math.PI * 2;
        const pulse = wave(t * 3.4 - i * 0.9);
        const r = 3.6 + 2 * pulse;
        return { x: 8 + Math.cos(a) * r, y: 8 + Math.sin(a) * r, a: 0.3 + 0.7 * pulse };
      }
      default: {
        // Thinking: a loose cloud drifting and breathing.
        const dir = i % 2 ? 1 : -1;
        const a = ang + t * (0.55 + 0.2 * (i % 3)) * dir;
        const r = 2.2 + 3.2 * wave(t * 1.3 + i * 1.7);
        return { x: 8 + Math.cos(a) * r, y: 8 + Math.sin(a) * r * 0.9, a: 0.4 + 0.6 * wave(t * 2 + i) };
      }
    }
  }
  function drawOrb(t: number, follow: number): void {
    if (!orb) return;
    const c = orb.canvas;
    const dpr = Math.max(1, Math.min(3, devicePixelRatio || 1));
    const px = Math.round(16 * dpr);
    if (c.width !== px) {
      c.width = px;
      c.height = px;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, 16, 16);
    const waiting = orb.shape === 'wait';
    const amber = waiting ? getComputedStyle(orb.el).color : '';
    const colors = waiting ? [] : orb.colors;
    for (let i = 0; i < ORB_N; i++) {
      const to = orbPoint(orb.shape, t, i);
      const p = orb.pts[i]!;
      // Each point eases toward its place: a new kind of step morphs the orb instead of cutting to it.
      p.x += (to.x - p.x) * follow;
      p.y += (to.y - p.y) * follow;
      p.a += (to.a - p.a) * follow;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.a));
      ctx.fillStyle = waiting ? amber : (colors[i] ?? amber);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function orbTick(now: number): void {
    if (!orb) return;
    orb.frame = 0;
    if (!orb.el.isConnected || still) return;
    if (reducedMotion()) {
      // One still picture of the shape.
      drawOrb(0, 1);
      return;
    }
    // About 30 frames a second is plenty for 9 points; the rest of the time the window is left alone.
    if (orb.last && now - orb.last < 32) {
      orb.frame = requestAnimationFrame(orbTick);
      return;
    }
    const dt = orb.last ? Math.min(0.2, (now - orb.last) / 1000) : 1;
    orb.last = now;
    drawOrb(now / 1000, 1 - Math.exp(-dt * 7));
    orb.frame = requestAnimationFrame(orbTick);
  }
  function orbKick(): void {
    if (!orb || orb.frame) return;
    orb.last = 0;
    orb.frame = requestAnimationFrame(orbTick);
  }
  function stopOrb(): void {
    if (!orb) return;
    if (orb.frame) cancelAnimationFrame(orb.frame);
    orb.el.remove();
    orb = null;
  }
  /** The orb and what the agent is doing, for the line under the input box; null when it is not working. */
  function phaseView(): HTMLElement | null {
    const ph = cfg.features.phaseOrb ? livePhase() : null;
    if (!ph) {
      stopOrb();
      return null;
    }
    if (!orb) {
      const e = mark(el('span'), 'phase');
      const canvas = el('canvas', { 'aria-hidden': 'true' }) as HTMLCanvasElement;
      const what = el('span', { class: 'zg-phase__what' });
      const target = el('span', { class: 'zg-phase__target' });
      e.append(canvas, what, target);
      orb = { el: e, canvas, what, target, pts: Array.from({ length: ORB_N }, () => ({ x: 8, y: 8, a: 0 })), shape: '', frame: 0, last: 0, colors: [] };
    }
    // Worked out where the orb will sit (the footer), so the theme's variables apply.
    const footer = document.querySelector('[data-zg="footer"]') ?? document.body;
    orb.colors = orbPalette(footer);
    const shape = ph.state === 'waiting' ? 'wait' : ph.kind && ph.kind !== 'other' ? ph.kind : 'think';
    if (orb.shape !== shape) {
      orb.shape = shape;
      // A still orb is redrawn once in its new shape.
      if (reducedMotion() || still) requestAnimationFrame(() => orb && drawOrb(0, 1));
    }
    orb.el.setAttribute('data-state', ph.state);
    const what = t(PHASE_KEY[shape] ?? 'phThink');
    // Paths read best by their file name; commands as typed.
    const full = ph.state === 'waiting' ? '' : (ph.target ?? '').trim();
    const short = full && (shape === 'edit' || shape === 'read') && /[\\/]/.test(full) ? full.split(/[\\/]/).filter(Boolean).pop() ?? full : full;
    setText(orb.what, what);
    setText(orb.target, short.slice(0, 80));
    const title = full ? `${what}: ${full}` : what;
    if (orb.el.title !== title) orb.el.title = title;
    orbKick();
    return orb.el;
  }

  // ── sidebar rows ──────────────────────────────────────────────────────
  /** A row's state from the feed, or one ZeroG keeps itself: finished in the background, not opened since. */
  type RowView = NativeRowState | { state: 'done' };
  function rowLabel(r: RowView): { text: string; title: string } {
    if (r.state === 'done') return { text: '', title: t('rowDone') };
    const since = Date.parse(r.since ?? '');
    const elapsed = Number.isFinite(since) ? Date.now() - since : null;
    if (r.state === 'waiting') {
      return { text: elapsed !== null ? clock(elapsed) : t('waiting'), title: t('rowWaitingTitle') + (elapsed !== null ? ` · ${duration(elapsed)}` : '') };
    }
    const bits: string[] = [];
    if (r.plan && r.plan.total) bits.push(`${r.plan.done}/${r.plan.total}`);
    else bits.push(t('steps', { n: num(r.steps) }));
    if (elapsed !== null) bits.push(clock(elapsed));
    const title = [t('rowRunningTitle', { t: elapsed !== null ? duration(elapsed) : '—', n: num(r.steps) })];
    if (r.plan && r.plan.total) title.push(t('rowPlan', { done: r.plan.done, total: r.plan.total }));
    if (r.current?.kind) title.push(`${t(KIND_KEY[r.current.kind] ?? 'kOther')}${r.current.target ? `: ${r.current.target}` : ''}`);
    if (r.background) title.push(t('rowBackground', { n: r.background }));
    if (r.subagents) title.push(t('rowSubagents', { n: num(r.subagents) }));
    return { text: bits.join(' · '), title: title.join('\n') };
  }
  function compactDate(iso: string | undefined): string {
    const ms = Date.parse(iso ?? '');
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms);
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  }
  function renderRows(): void {
    const rows = document.querySelectorAll('[data-testid="conversation-row-sidebar"][data-cascade-id]');
    const states = cfg.features.sidebar ? (feedData?.rows ?? {}) : {};
    const dates = cfg.features.sidebar && cfg.sidebar?.showDate !== false ? (feedData?.dates ?? {}) : {};
    const here = currentId();
    if (here) unread.delete(here);
    const groups = cfg.features.sidebar ? (feedData?.groups ?? {}) : {};
    const lit = cfg.features.rowGlow ? (feedData?.rows ?? {}) : {};
    let theme: string | undefined;
    const byParent = new Map<Element, Element[]>();
    for (const row of rows) {
      if (row.parentElement) {
        const list = byParent.get(row.parentElement) ?? [];
        list.push(row);
        byParent.set(row.parentElement, list);
      }
      const id = (row.getAttribute('data-cascade-id') ?? '').toLowerCase();
      // Running or waiting: a comet around the row, under its text and its link.
      const live = lit[id];
      let sheen = row.querySelector(':scope > [data-zg="rowglow"]:not([data-leaving])') as HTMLElement | null;
      if (!comets || !live || (live.state !== 'running' && live.state !== 'waiting') || getComputedStyle(row).position === 'static') {
        if (sheen) comets ? comets.leave(sheen) : sheen.remove();
      } else {
        if (!sheen) {
          sheen = mark(el('span', { 'aria-hidden': 'true' }), 'rowglow');
          row.prepend(sheen);
        }
        if (sheen.hasAttribute('data-still') !== still) sheen.toggleAttribute('data-still', still);
        theme ??= themeKey();
        comets.sync(sheen, row as HTMLElement, { kind: 'row', ...fx(), state: live.state, theme });
      }
      const titleSpan = row.querySelector('span.truncate');
      const line = titleSpan?.parentElement;
      let chipEl = row.querySelector('[data-zg="row"]') as HTMLElement | null;
      let dot = row.querySelector('[data-zg="group"]') as HTMLElement | null;
      let dateEl = row.querySelector('[data-zg="row-date"]') as HTMLElement | null;
      const st: RowView | undefined = states[id] ?? (cfg.features.sidebar && unread.has(id) ? { state: 'done' } : undefined);
      if (!st || !line || !titleSpan) chipEl?.remove();
      else {
        if (!chipEl || chipEl.parentElement !== line) {
          chipEl?.remove();
          chipEl = mark(el('span'), 'row');
          chipEl.append(el('span', { class: 'zg-dot' }), el('span', { class: 'zg-t' }));
          titleSpan.after(chipEl);
        }
        chipEl.setAttribute('data-state', st.state);
        const { text, title } = rowLabel(st);
        setText(chipEl.querySelector('.zg-t')!, text);
        if (chipEl.title !== title) chipEl.title = title;
        // Running subagents: a small split mark and how many.
        const subs = st.state !== 'done' && st.subagents ? st.subagents : 0;
        let subEl = chipEl.querySelector(':scope > .zg-sub') as HTMLElement | null;
        if (!subs) subEl?.remove();
        else {
          if (!subEl) {
            subEl = el('span', { class: 'zg-sub' });
            subEl.append(icon('split', 11), el('span'));
            chipEl.appendChild(subEl);
          }
          setText(subEl.lastElementChild as HTMLElement, num(subs));
        }
      }
      const gr = groups[id];
      if (!gr || !line || !titleSpan) dot?.remove();
      else {
        if (!dot || dot.parentElement !== line) {
          dot?.remove();
          dot = mark(el('span'), 'group');
          titleSpan.before(dot);
        }
        dot.style.background = `var(--zg-group-${gr.color}, ${GROUP_COLORS[(gr.color - 1) % GROUP_COLORS.length]})`;
        const tt = t('rowGroup', { name: gr.name });
        if (dot.title !== tt) dot.title = tt;
      }
      const dateStr = compactDate(dates[id]);
      if (!dateStr || !line || !titleSpan) dateEl?.remove();
      else {
        if (!dateEl || dateEl.parentElement !== line) {
          dateEl?.remove();
          dateEl = mark(el('span'), 'row-date');
          titleSpan.before(dateEl);
        }
        setText(dateEl, dateStr);
        if (dateEl.title !== dates[id]) dateEl.title = dates[id] ?? '';
      }
    }

    // Active monitor group at top of the sidebar for running/waiting conversations
    const activeEntries = Object.entries(states).filter(([, s]) => s.state === 'running' || s.state === 'waiting');
    let activeBox = document.querySelector('[data-zg="active-group"]') as HTMLElement | null;
    const firstRow = rows[0];
    const anchorParent = firstRow?.parentElement;
    if (!cfg.features.sidebar || cfg.sidebar?.activeGroup === false || !activeEntries.length || !anchorParent) {
      activeBox?.remove();
    } else {
      if (!activeBox || activeBox.parentElement !== anchorParent) {
        activeBox?.remove();
        activeBox = mark(el('div'), 'active-group');
        anchorParent.prepend(activeBox);
      }
      const rowsById = new Map<string, Element>();
      for (const r of rows) {
        const rid = (r.getAttribute('data-cascade-id') ?? '').toLowerCase();
        if (rid) rowsById.set(rid, r);
      }
      const items = activeEntries.map(([id, st]) => {
        const lbl = rowLabel(st);
        const title = feedData?.titles?.[id] || rowsById.get(id)?.querySelector('span.truncate')?.textContent?.trim() || id.slice(0, 8);
        return { id, st, lbl, title };
      });
      const sig = `${activeEntries.length}|${items.map((x) => `${x.id}:${x.st.state}:${x.title}:${x.lbl.text}:${x.lbl.title}`).join('\n')}`;
      if (activeBox.getAttribute('data-zg-sig') !== sig) {
        activeBox.setAttribute('data-zg-sig', sig);
        const headEl = el('div', { class: 'zg-ag__head' }, t('activeGroup', { n: num(activeEntries.length) }));
        const listEl = el('div', { class: 'zg-ag__list' });
        for (const { id, st, lbl, title } of items) {
          const btn = el('button', { type: 'button', class: 'zg-ag__item', 'data-state': st.state, title: lbl.title });
          btn.append(el('span', { class: 'zg-dot' }), el('span', { class: 'zg-ag__title' }, title), el('span', { class: 'zg-ag__meta' }, lbl.text));
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            openConversation(id);
          });
          listEl.appendChild(btn);
        }
        activeBox.replaceChildren(headEl, listEl);
      }
    }

    // Per-project default visible count limit
    const limit = cfg.features.sidebar ? (cfg.sidebar?.projectLimit ?? 0) : 0;
    for (const [parent, list] of byParent) {
      let toggle = ([...parent.children].find((c) => c.getAttribute('data-zg') === 'proj-more') as HTMLButtonElement | undefined) ?? null;
      if (!limit || list.length <= limit) {
        for (const r of list) r.removeAttribute('data-zg-folded');
        toggle?.remove();
        continue;
      }
      const open = expandedProjects.has(parent);
      let hidden = 0;
      list.forEach((r, idx) => {
        const id = (r.getAttribute('data-cascade-id') ?? '').toLowerCase();
        const keep = open || idx < limit || id === here || id in states;
        if (keep) r.removeAttribute('data-zg-folded');
        else {
          r.setAttribute('data-zg-folded', '1');
          hidden++;
        }
      });
      if (!hidden && !open) {
        toggle?.remove();
        continue;
      }
      if (!toggle) {
        toggle = mark(el('button', { type: 'button' }), 'proj-more');
        toggle.addEventListener('click', (e) => {
          e.stopPropagation();
          if (expandedProjects.has(parent)) expandedProjects.delete(parent);
          else expandedProjects.add(parent);
          renderRows();
        });
        list[list.length - 1]!.after(toggle);
      }
      setText(toggle, open ? t('projLess') : t('projMore', { n: num(hidden) }));
    }
    // Rows Antigravity removed take their chips with them; stray ones (row reused for another id) are handled above.
  }
  const GROUP_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4', '#ec4899', '#64748b'];
  function tickRows(): void {
    const states = feedData?.rows ?? {};
    const live = (cfg.features.sidebar && Object.values(states).some((s) => s.since)) || livePhase()?.state === 'running';
    if (live && !tickTimer)
      tickTimer = setInterval(() => {
        safe('rows', renderRows);
        safe('stall', renderStall);
      }, 1000);
    if (!live && tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  /** The user messages on the page matched to ZeroG's turns by their text, newest first (older ones load in pages). */
  function matchTurns(conv: NativeConversationFeed, users: readonly Element[]): Map<Element, NativeTurnSummary> {
    const byIndex = new Map<Element, NativeTurnSummary>();
    let si = conv.summaries.length - 1;
    for (let ui = users.length - 1; ui >= 0 && si >= 0; ui--) {
      const text = norm(users[ui]!.querySelector('[data-testid="user-message-content"]')?.textContent ?? '').slice(0, 40);
      let k = si;
      while (k >= 0 && k >= si - 3 && conv.summaries[k]!.key !== text) k--;
      if (k >= 0 && k >= si - 3) {
        byIndex.set(users[ui]!, conv.summaries[k]!);
        si = k - 1;
      }
    }
    return byIndex;
  }

  // ── turn rail beside the conversation ─────────────────────────────────
  const RAIL_MIN_TURNS = 3;
  /** Below this the conversation is too short on screen for a rail to help. */
  const RAIL_MIN_HEIGHT = 160;
  /** A turn with at least this many edit calls is marked as a big change. */
  const RAIL_BIG_EDIT = 5;
  /**
   * Room kept free for the conversation's scrollbar. Antigravity draws its own (12 px wide, 2 px
   * from the edge) over the viewport; a native one adds offsetWidth − clientWidth. A rail on top of
   * it caught scrollbar drags and turned them into jumps back to a turn.
   */
  const RAIL_SCROLLBAR_ROOM = 16;
  /** A press that moves further than this before the release is a drag, not a click on a turn. */
  const RAIL_CLICK_SLOP = 4;
  /** Turns whose first message is on the page: [message, position in the rail]. */
  let railUsers: [Element, number][] = [];
  let railFrame = 0;
  function currentConv(): NativeConversationFeed | null {
    return feedData?.conversation && feedData.conversation.id === currentId() ? feedData.conversation : null;
  }
  function renderRail(): void {
    const conv = currentConv();
    const vp = viewport();
    const host = vp?.parentElement;
    let rail = document.querySelector('[data-zg="rail"]') as HTMLElement | null;
    // Positioned against the viewport's parent; a static one would place it somewhere else entirely.
    const usable = !!host && getComputedStyle(host).position !== 'static';
    if (!cfg.features.turnRail || !conv || conv.summaries.length < RAIL_MIN_TURNS || !vp || !usable || vp.clientHeight < RAIL_MIN_HEIGHT) {
      if (rail && pop && rail.contains(pop.anchor)) closePop();
      rail?.remove();
      railUsers = [];
      return;
    }
    if (!rail || rail.parentElement !== host) {
      rail?.remove();
      rail = mark(el('div', { 'aria-hidden': 'true' }), 'rail');
      wireRail(rail);
      host!.appendChild(rail);
    }
    const top = `${vp.offsetTop + 8}px`;
    const height = `${vp.clientHeight - 16}px`;
    const right = `${Math.max(0, vp.offsetWidth - vp.clientWidth) + RAIL_SCROLLBAR_ROOM}px`;
    if (rail.style.top !== top) rail.style.top = top;
    if (rail.style.height !== height) rail.style.height = height;
    if (rail.style.right !== right) rail.style.right = right;
    const sums = conv.summaries;
    const sig = JSON.stringify([conv.id, sums.map((s) => [s.index, s.errors, s.tools.edit ?? 0])]);
    if (rail.getAttribute('data-sig') !== sig) {
      if (pop && rail.contains(pop.anchor)) closePop();
      rail.replaceChildren(
        el('b', { hidden: '' }),
        ...sums.map((s, i) => {
          const tick = el('i');
          if (s.errors) tick.setAttribute('data-k', 'err');
          else if ((s.tools.edit ?? 0) >= RAIL_BIG_EDIT) tick.setAttribute('data-k', 'edit');
          tick.style.top = `${(((i + 0.5) / sums.length) * 100).toFixed(3)}%`;
          return tick;
        }),
      );
      rail.setAttribute('data-sig', sig);
    }
    const users = [...document.querySelectorAll('[data-testid="user-message"]')];
    const byUser = matchTurns(conv, users);
    const at = new Map(sums.map((s, i) => [s, i]));
    railUsers = users.flatMap((u): [Element, number][] => {
      const s = byUser.get(u);
      return s ? [[u, at.get(s)!]] : [];
    });
    railInView();
  }
  /** Marks the turns that are on screen: from a turn's message to the next one. */
  function railInView(): void {
    const rail = document.querySelector('[data-zg="rail"]');
    const vp = viewport();
    if (!rail || !vp) return;
    const v = vp.getBoundingClientRect();
    const seen = new Set<number>();
    railUsers.forEach(([u, i], k) => {
      const top = u.getBoundingClientRect().top;
      const next = railUsers[k + 1];
      const bottom = next ? next[0].getBoundingClientRect().top : Infinity;
      if (top < v.bottom && bottom > v.top) seen.add(i);
    });
    const ticks = rail.querySelectorAll('i');
    ticks.forEach((tick, i) => {
      if (seen.has(i) !== tick.hasAttribute('data-in')) tick.toggleAttribute('data-in', seen.has(i));
    });
    // A band behind the turns on screen, like a scrollbar thumb.
    const band = rail.querySelector('b');
    if (!band) return;
    if (!seen.size) {
      band.hidden = true;
      return;
    }
    const first = Math.min(...seen);
    const last = Math.max(...seen);
    band.hidden = false;
    band.style.top = `calc(${((first / ticks.length) * 100).toFixed(3)}% - 1px)`;
    band.style.height = `calc(${(((last - first + 1) / ticks.length) * 100).toFixed(3)}% + 2px)`;
  }
  function onScroll(ev: Event): void {
    // A context menu belongs where it was opened; scrolling the conversation away closes it.
    if (pop?.owner === 'file' && !pop.el.contains(ev.target as Node)) closePop();
    if (railFrame || !railUsers.length || ev.target !== viewport()) return;
    railFrame = requestAnimationFrame(() => {
      railFrame = 0;
      safe('rail', railInView);
    });
  }
  function wireRail(rail: HTMLElement): void {
    let hot = -1;
    const pick = (e: MouseEvent) => {
      const r = rail.getBoundingClientRect();
      const n = rail.querySelectorAll('i').length;
      return r.height > 0 && n ? Math.max(0, Math.min(n - 1, Math.floor(((e.clientY - r.top) / r.height) * n))) : -1;
    };
    const cool = () => {
      rail.querySelector('i[data-hot]')?.removeAttribute('data-hot');
      hot = -1;
    };
    rail.addEventListener('mousemove', (e) => {
      const i = pick(e);
      if (i < 0 || i === hot) return;
      cool();
      hot = i;
      const tick = rail.querySelectorAll('i')[i] as HTMLElement;
      tick.setAttribute('data-hot', '');
      openPop(tick, 'rail', railPop(i), { prefer: 'left' });
    });
    rail.addEventListener('mouseleave', () => {
      cool();
      if (pop?.owner === 'rail' && !pop.pinned) closePop();
    });
    let down: { x: number; y: number } | null = null;
    rail.addEventListener('mousedown', (e) => {
      down = { x: e.clientX, y: e.clientY };
    });
    rail.addEventListener('click', (e) => {
      e.stopPropagation();
      // A drag that started or ended on the rail (for example aimed at the scrollbar) never jumps.
      const dragged = !down || Math.abs(e.clientX - down.x) > RAIL_CLICK_SLOP || Math.abs(e.clientY - down.y) > RAIL_CLICK_SLOP;
      down = null;
      if (dragged) return;
      const s = currentConv()?.summaries[pick(e)];
      if (!s) return;
      if (pop?.owner === 'rail') closePop();
      void scrollToTurn(s.index, s.key);
    });
  }
  function railPop(i: number) {
    return (b: HTMLElement) => {
      const s = currentConv()?.summaries[i];
      if (!s) return;
      b.appendChild(el('h4', {}, t('railTurn', { n: num(s.index + 1) })));
      if (s.key) b.appendChild(el('div', { class: 'zg-rail-q' }, s.key.length >= 40 ? `${s.key}…` : s.key));
      const bits = [t('steps', { n: num(s.steps) })];
      if (s.durationMs) bits.push(duration(s.durationMs));
      for (const k of KIND_ORDER) {
        const n = s.tools[k as keyof typeof s.tools];
        if (n) bits.push(`${t(KIND_KEY[k]!)} ${num(n)}`);
      }
      const line = el('div', { class: 'zg-rail-s' }, bits.join(' · '));
      if (s.errors) line.append(' · ', el('span', { class: 'zg-bad' }, t('failed', { n: num(s.errors) })));
      b.appendChild(line);
    };
  }

  // ── turn summaries on "worked for" rows ───────────────────────────────
  function renderTurns(): void {
    const conv = feedData?.conversation && feedData.conversation.id === currentId() ? feedData.conversation : null;
    const worked = [...document.querySelectorAll('[data-testid="worked-for-collapsible"]')];
    if (!cfg.features.turnSummary || !conv || !conv.summaries.length) {
      for (const w of worked) w.querySelector('[data-zg="turn"]')?.remove();
      return;
    }
    const users = [...document.querySelectorAll('[data-testid="user-message"]')];
    const byIndex = matchTurns(conv, users);
    const seen = new Set<Element>();
    for (const w of worked) {
      // The turn this row belongs to: the last user message before it.
      let owner: Element | null = null;
      for (const u of users) {
        if (u.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING) owner = u;
        else break;
      }
      const sum = owner ? byIndex.get(owner) : undefined;
      let tag = w.querySelector('[data-zg="turn"]') as HTMLElement | null;
      // One summary per turn, on its first "worked for" row.
      if (!sum || !owner || seen.has(owner)) {
        tag?.remove();
        continue;
      }
      seen.add(owner);
      const sig = JSON.stringify([sum.tools, sum.errors, sum.steps]);
      if (tag && tag.getAttribute('data-sig') === sig) continue;
      const label = w.querySelector('span');
      if (!label) continue;
      if (!tag) {
        tag = mark(el('span'), 'turn');
        label.after(tag);
      }
      tag.setAttribute('data-sig', sig);
      const parts: HTMLElement[] = [];
      const calls = Object.values(sum.tools).reduce((n, v) => n + (v ?? 0), 0);
      for (const k of KIND_ORDER) {
        const n = sum.tools[k as keyof typeof sum.tools];
        if (n) parts.push(el('span', {}, `${t(KIND_KEY[k]!)} ${num(n)}`));
      }
      if (sum.errors) parts.push(el('span', { class: 'zg-bad' }, t('failed', { n: num(sum.errors) })));
      const out: HTMLElement[] = [];
      parts.slice(0, 5).forEach((p, i) => {
        if (i) out.push(el('span', { class: 'zg-sep', 'aria-hidden': 'true' }, '·'));
        out.push(p);
      });
      tag.replaceChildren(...out);
      tag.title = t('turnTitle', { n: sum.index + 1, steps: num(sum.steps), calls: num(calls) });
    }
  }

  // ── per-call figures for the charts, asked for when a card opens ──────
  let callsCache: { key: string; value: Promise<NativeCallsReply> } | null = null;
  function callsFor(conv: NativeConversationFeed): Promise<NativeCallsReply> {
    const key = `${conv.id}|${conv.tokens?.calls ?? 0}|${conv.stepCount}`;
    if (callsCache && callsCache.key === key) return callsCache.value;
    const value = rpc<NativeCallsReply>('calls', { id: conv.id });
    callsCache = { key, value };
    value.catch(() => {
      if (callsCache?.value === value) callsCache = null;
    });
    return value;
  }
  /**
   * A part of a card that fills in once its data arrives. It keeps the room it will need while
   * loading, so the card does not jump, and says so when the data cannot be read.
   */
  function later<T>(box: HTMLElement, load: Promise<T>, height: number, fill: (slot: HTMLElement, data: T) => void): void {
    const slot = el('div', { class: 'zg-later' });
    slot.style.minHeight = `${height}px`;
    slot.appendChild(el('span', { class: 'zg-later__msg' }, t('loading')));
    box.appendChild(slot);
    const failed = () => slot.replaceChildren(el('span', { class: 'zg-later__msg' }, t('loadFailed')));
    load.then(
      (data) => {
        if (!slot.isConnected) return;
        const before = box.offsetHeight;
        slot.replaceChildren();
        try {
          fill(slot, data);
        } catch (error) {
          fail('chart', error);
          failed();
        }
        slot.style.minHeight = '';
        if (pop && pop.el === box && box.offsetHeight !== before) place(box, pop.anchor, pop.prefer);
      },
      () => {
        if (slot.isConnected) failed();
      },
    );
  }
  function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
    const e = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  }
  function chartHead(title: string, right?: Node): HTMLElement {
    const h = el('div', { class: 'zg-chart__head' });
    h.appendChild(el('span', { class: 'zg-chart__title' }, title));
    if (right) h.appendChild(right);
    return h;
  }
  function legend(items: Array<[string, string]>): HTMLElement {
    const l = el('span', { class: 'zg-legend' });
    for (const [kind, label] of items) {
      const item = el('span');
      item.append(el('i', { 'data-k': kind, 'aria-hidden': 'true' }), document.createTextNode(label));
      l.appendChild(item);
    }
    return l;
  }
  /** Arrow keys walk the chart one call at a time, Home and End jump to the ends. */
  function keyWalk(svg: Element, n: number, cur: () => number, show: (i: number) => void): void {
    svg.addEventListener('keydown', (ev) => {
      const e = ev as KeyboardEvent;
      const i = cur();
      const next = e.key === 'ArrowLeft' ? (i < 0 ? n - 1 : Math.max(0, i - 1)) : e.key === 'ArrowRight' ? (i < 0 ? 0 : Math.min(n - 1, i + 1)) : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
      if (next === null) return;
      e.preventDefault();
      e.stopPropagation();
      show(next);
    });
    svg.addEventListener('blur', () => show(-1));
  }
  /** The largest of 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × 10ⁿ at or above v: a round top for an axis. */
  function niceTop(v: number): number {
    if (!(v > 0)) return 1;
    const p = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }
  const medianOf = (xs: readonly number[]) => {
    const v = [...xs].sort((a, b) => a - b);
    const m = v.length >> 1;
    return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
  };
  const timeOf = (iso: string | undefined) => {
    const d = new Date(iso ?? '');
    return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat(cfg.lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d) : null;
  };
  /**
   * The prompt of each call in a turn: what came from the cache at the bottom, new input on top,
   * one column per call, all on one scale. Pointing at a column reads that call out.
   */
  const CACHE_CHART_H = 56;
  function cacheChart(slot: HTMLElement, calls: readonly NativeCall[]): void {
    if (!calls.length) {
      slot.appendChild(el('span', { class: 'zg-later__msg' }, t('chartNoCalls')));
      return;
    }
    slot.appendChild(chartHead(t('cacheChartTitle'), legend([['hit', t('cacheHit')], ['new', t('cacheNew')]])));
    const W = Math.round(slot.getBoundingClientRect().width) || 320;
    const H = CACHE_CHART_H;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, preserveAspectRatio: 'none', class: 'zg-chart', tabindex: 0, role: 'img' });
    const top = Math.max(1, ...calls.map((c) => c.input + c.cacheRead));
    const slotW = W / calls.length;
    const gap = slotW >= 6 ? 2 : slotW >= 3 ? 1 : 0;
    const bw = Math.max(1, Math.min(12, slotW - gap));
    const rx = Math.min(1.5, bw / 2);
    const cols: SVGGElement[] = [];
    calls.forEach((c, i) => {
      const g = svgEl('g', { class: 'zg-col' });
      const x = Math.round((i * slotW + (slotW - bw) / 2) * 10) / 10;
      const hHit = (c.cacheRead / top) * H;
      const hNew = (c.input / top) * H;
      // A thin gap of the card's own colour between the two parts of a column.
      const sep = hHit > 0 && hNew > 0 ? Math.min(1.5, hNew / 2) : 0;
      if (hHit > 0) g.appendChild(svgEl('rect', { x, y: (H - hHit).toFixed(1), width: bw, height: Math.max(0.75, hHit).toFixed(1), rx, 'data-k': 'hit' }));
      if (hNew > 0) g.appendChild(svgEl('rect', { x, y: (H - hHit - hNew).toFixed(1), width: bw, height: Math.max(0.75, hNew - sep).toFixed(1), rx, 'data-k': 'new' }));
      svg.appendChild(g);
      cols.push(g);
    });
    const read = el('div', { class: 'zg-chart__read' });
    const hit = calls.reduce((n, c) => n + c.cacheRead, 0);
    const prompt = calls.reduce((n, c) => n + c.cacheRead + c.input, 0);
    const rest = t('cacheChartSum', { n: num(calls.length), p: prompt ? pct(hit / prompt) : '—' });
    read.textContent = rest;
    svg.setAttribute('aria-label', `${t('cacheChartTitle')}: ${rest}`);
    slot.append(svg, read);
    let on = -1;
    const show = (i: number) => {
      if (i === on) return;
      if (on >= 0) cols[on]?.removeAttribute('data-on');
      on = i;
      if (i < 0) {
        svg.removeAttribute('data-hover');
        read.removeAttribute('data-on');
        read.textContent = rest;
        return;
      }
      cols[i]!.setAttribute('data-on', '');
      svg.setAttribute('data-hover', '');
      read.setAttribute('data-on', '');
      const c = calls[i]!;
      read.textContent = t('cacheCallRead', { n: num(c.n), step: num(c.step), hit: compact(c.cacheRead), fresh: compact(c.input), out: compact(c.output) });
    };
    svg.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      if (r.width) show(Math.max(0, Math.min(calls.length - 1, Math.floor((((ev as MouseEvent).clientX - r.left) / r.width) * calls.length))));
    });
    svg.addEventListener('mouseleave', () => show(-1));
    keyWalk(svg, calls.length, () => on, show);
  }
  /**
   * Output speed (or time to first token) of the conversation's calls in order: a dot per call,
   * a line for the moving average, retried calls ringed. A crosshair reads one call out.
   */
  let speedMetric: 'tps' | 'ttft' = 'tps';
  const SPEED_POINTS = 300;
  const SPEED_AVG = 5;
  const SPEED_H = 84;
  function speedChart(slot: HTMLElement, all: readonly NativeCall[]): void {
    const seg = el('span', { class: 'zg-seg', role: 'group' });
    const body = el('div');
    const metrics = ['tps', 'ttft'] as const;
    const btns = metrics.map((m) => el('button', { type: 'button', 'aria-pressed': String(m === speedMetric) }, m === 'tps' ? t('statSpeed') : t('statTtft')));
    btns.forEach((b, k) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        speedMetric = metrics[k]!;
        for (const x of btns) x.setAttribute('aria-pressed', String(x === b));
        draw();
      }),
    );
    seg.append(...btns);
    slot.append(chartHead(t('speedChartTitle'), seg), body);
    const W = Math.round(slot.getBoundingClientRect().width) || 320;
    const draw = (): void => {
      body.replaceChildren();
      const metric = speedMetric;
      const valueOf = (c: NativeCall) => (metric === 'tps' ? c.tps : c.ttftMs);
      const timed = all.filter((c) => valueOf(c) !== undefined);
      const pts = timed.slice(-SPEED_POINTS);
      if (pts.length < 2) {
        body.appendChild(el('span', { class: 'zg-later__msg' }, t('speedFew')));
        return;
      }
      const vals = pts.map((c) => valueOf(c)!);
      const fmt = (v: number) => (metric === 'tps' ? t('tps', { n: num(Math.round(v)) }) : secs(v));
      const top = niceTop(Math.max(...vals));
      const H = SPEED_H;
      const padT = 13;
      const padB = 3;
      const y = (v: number) => padT + (1 - v / top) * (H - padT - padB);
      const x = (i: number) => 3 + (i / (pts.length - 1)) * (W - 6);
      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, preserveAspectRatio: 'none', class: 'zg-chart', tabindex: 0, role: 'img' });
      svg.append(
        svgEl('line', { x1: 0, x2: W, y1: y(top), y2: y(top), class: 'zg-grid' }),
        svgEl('line', { x1: 0, x2: W, y1: y(top / 2), y2: y(top / 2), class: 'zg-grid' }),
        svgEl('line', { x1: 0, x2: W, y1: y(0), y2: y(0), class: 'zg-base' }),
      );
      const axis = svgEl('text', { x: 0, y: 9, class: 'zg-axis' });
      axis.textContent = fmt(top);
      svg.appendChild(axis);
      const r = pts.length > 120 ? 1.5 : 2;
      pts.forEach((c, i) => svg.appendChild(svgEl('circle', { cx: x(i).toFixed(1), cy: y(vals[i]!).toFixed(1), r: c.retries ? r + 1.5 : r, class: c.retries ? 'zg-pt zg-pt--retry' : 'zg-pt' })));
      const avg: string[] = [];
      let sum = 0;
      vals.forEach((v, i) => {
        sum += v;
        if (i >= SPEED_AVG) sum -= vals[i - SPEED_AVG]!;
        avg.push(`${x(i).toFixed(1)},${y(sum / Math.min(i + 1, SPEED_AVG)).toFixed(1)}`);
      });
      svg.appendChild(svgEl('polyline', { points: avg.join(' '), class: 'zg-avg' }));
      const cross = svgEl('line', { y1: padT - 3, y2: H, class: 'zg-cross', 'data-off': '' });
      const dot = svgEl('circle', { r: 3.5, class: 'zg-focus', 'data-off': '' });
      svg.append(cross, dot);
      const retried = pts.some((c) => c.retries > 0);
      const foot = el('div', { class: 'zg-chart__foot' });
      foot.appendChild(legend([['pt', t('speedPoint')], ['avg', t('speedAvg', { n: num(SPEED_AVG) })], ...(retried ? [['retry', t('speedRetried')] as [string, string]] : [])]));
      const read = el('div', { class: 'zg-chart__read' });
      const rest = [t('speedSum', { n: num(pts.length), median: fmt(medianOf(vals)) }), timed.length > pts.length ? t('speedLatest', { n: num(pts.length) }) : ''].filter(Boolean).join(' · ');
      read.textContent = rest;
      svg.setAttribute('aria-label', `${metric === 'tps' ? t('statSpeed') : t('statTtft')}: ${rest}`);
      body.append(svg, foot, read);
      let on = -1;
      const show = (i: number) => {
        if (i === on) return;
        on = i;
        if (i < 0) {
          cross.setAttribute('data-off', '');
          dot.setAttribute('data-off', '');
          read.removeAttribute('data-on');
          read.textContent = rest;
          return;
        }
        const c = pts[i]!;
        const cx = x(i).toFixed(1);
        cross.setAttribute('x1', cx);
        cross.setAttribute('x2', cx);
        dot.setAttribute('cx', cx);
        dot.setAttribute('cy', y(vals[i]!).toFixed(1));
        cross.removeAttribute('data-off');
        dot.removeAttribute('data-off');
        read.setAttribute('data-on', '');
        const bits = [t('callN', { n: num(c.n) }), timeOf(c.at), c.model, fmt(vals[i]!)];
        if (metric === 'tps' && c.ttftMs !== undefined) bits.push(`${t('statTtft')} ${secs(c.ttftMs)}`);
        if (c.retries) bits.push(t('replyRetries', { n: num(c.retries) }));
        read.textContent = bits.filter(Boolean).join(' · ');
      };
      svg.addEventListener('mousemove', (ev) => {
        const b = svg.getBoundingClientRect();
        if (!b.width) return;
        const px = (((ev as MouseEvent).clientX - b.left) / b.width) * W;
        show(Math.max(0, Math.min(pts.length - 1, Math.round(((px - 3) / (W - 6)) * (pts.length - 1)))));
      });
      svg.addEventListener('mouseleave', () => show(-1));
      keyWalk(svg, pts.length, () => on, show);
    };
    draw();
  }

  // ── a line under each finished reply: model, tokens, cache, cost ──────
  /**
   * Antigravity numbers every agent message with its step (data-step-index); ZeroG's turns carry
   * the same numbers, so each turn's line goes under its last message without matching text.
   */
  function isHorizontalFlex(node: Element): boolean {
    const cs = getComputedStyle(node);
    return (cs.display === 'flex' || cs.display === 'inline-flex') && !cs.flexDirection.startsWith('column');
  }
  /**
   * Picks the vertical container inside a `[data-step-index]` block where the reply line belongs.
   * When Antigravity renders `[data-step-index]` as a horizontal flex row, appending directly onto
   * it places the line beside the reply text, squeezing prose left and stretching the button tall.
   */
  function replyMount(host: Element): { target: Element; wrap: boolean } {
    if (!isHorizontalFlex(host)) return { target: host, wrap: false };
    const response = host.querySelector('[data-testid="planner-response-text"]');
    if (response) {
      let cur: Element | null = response;
      let vertical: Element | null = null;
      while (cur && cur !== host) {
        if (!isHorizontalFlex(cur)) vertical = cur;
        cur = cur.parentElement;
      }
      if (vertical) return { target: vertical, wrap: false };
    }
    const kids = [...host.children].filter((c) => !c.hasAttribute('data-zg'));
    if (kids.length === 1 && !isHorizontalFlex(kids[0]!)) return { target: kids[0]!, wrap: false };
    return { target: host, wrap: true };
  }
  function renderReplies(): void {
    const conv = currentConv();
    const lines = [...document.querySelectorAll('[data-zg="reply"]')];
    if (!cfg.features.replyStats || !conv || !conv.summaries.some((s) => s.usage)) {
      for (const l of lines) l.remove();
      for (const e of document.querySelectorAll('[data-zg-rwrap]')) e.removeAttribute('data-zg-rwrap');
      return;
    }
    const blocks: Array<[number, Element]> = [];
    for (const e of document.querySelectorAll('[data-step-index]')) {
      if (e.closest('[data-zg]')) continue;
      const n = Number(e.getAttribute('data-step-index'));
      if (!Number.isInteger(n) || n < 0) continue;
      // The outermost element of a step: an inner one with the same number would split the line off.
      if (e.parentElement?.closest(`[data-step-index="${n}"]`)) continue;
      blocks.push([n, e]);
    }
    const busy = conv.state === 'running' || conv.state === 'waiting';
    const last = conv.summaries[conv.summaries.length - 1];
    const keep = new Set<Element>();
    const wrapped = new Set<Element>();
    for (const s of conv.summaries) {
      const u = s.usage;
      // The turn still running gets its line once it is done: its figures change with every call.
      if (!u || (busy && s === last)) continue;
      let host: Element | null = null;
      let best = -1;
      for (const [n, e] of blocks) {
        if (n >= s.step && n <= s.endStep && n > best) {
          best = n;
          host = e;
        }
      }
      if (!host) continue;
      const { target, wrap } = replyMount(host);
      if (wrap) {
        target.setAttribute('data-zg-rwrap', '');
        wrapped.add(target);
      }
      let line = ([...target.children].find((c) => c.getAttribute('data-zg') === 'reply') as HTMLElement | undefined) ?? null;
      if (!line) line = mark(el('div'), 'reply');
      if (target.lastElementChild !== line) target.appendChild(line);
      keep.add(line);
      const sig = JSON.stringify([conv.id, s.index, u]);
      if (line.getAttribute('data-sig') === sig) continue;
      if (pop && line.contains(pop.anchor)) continue;
      line.setAttribute('data-sig', sig);
      const btn = el('button', { type: 'button', 'aria-label': t('replyTitle', { n: num(s.index + 1) }) });
      const parts: HTMLElement[] = [];
      const model = u.models[0]?.label;
      if (model) parts.push(el('span', { class: 'zg-reply__model' }, u.models.length > 1 ? t('replyModels', { model, n: num(u.models.length - 1) }) : model));
      parts.push(el('span', { title: tokenTitle(u) }, t('tokensTotal', { n: compact(used(u)) })));
      const prompt = u.input + u.cacheRead;
      if (prompt > 0) {
        const c = el('span', { class: 'zg-reply__cache' });
        c.append(miniBar(u.cacheRead / prompt), document.createTextNode(t('replyCache', { p: pct(u.cacheRead / prompt) })));
        parts.push(c);
      }
      if (u.cost) parts.push(el('span', {}, `≈ ${money(u.cost)}`));
      parts.forEach((p, i) => {
        if (i) btn.appendChild(el('span', { class: 'zg-sep', 'aria-hidden': 'true' }, '·'));
        btn.appendChild(p);
      });
      const card = replyCard(conv.id, s.index);
      hoverPop(btn, 'reply', card);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(btn, 'reply', card, { pinned: true });
      });
      line.replaceChildren(btn);
    }
    for (const l of lines) if (!keep.has(l)) l.remove();
    for (const e of document.querySelectorAll('[data-zg-rwrap]')) if (!wrapped.has(e)) e.removeAttribute('data-zg-rwrap');
  }
  function miniBar(fraction: number): HTMLElement {
    const bar = el('i', { class: 'zg-mini', 'aria-hidden': 'true' });
    const fill = el('i');
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
    bar.appendChild(fill);
    return bar;
  }
  /** One turn's calls in figures, then each call's prompt split into cache hits and new input. */
  function replyCard(convId: string, index: number) {
    return (box: HTMLElement) => {
      const conv = currentConv();
      const s = conv && conv.id === convId ? conv.summaries.find((x) => x.index === index) : undefined;
      const u = s?.usage;
      if (!conv || !s || !u) return;
      head(box, t('replyTitle', { n: num(index + 1) }), { label: t('qaDetails'), run: () => void openZeroG(`sessions?id=${conv.id}`) }, t('replyNote'));
      const prompt = u.input + u.cacheRead;
      tiles(box, [
        { label: t('statCalls'), value: num(u.calls), ...(u.retries ? { title: t('replyRetries', { n: num(u.retries) }) } : {}) },
        {
          label: t('statTokens'),
          value: compact(used(u)),
          title: tokenTitle(u),
        },
        prompt > 0 ? { label: t('statCacheHit'), value: pct(u.cacheRead / prompt), title: t('cacheHitHow') } : null,
        u.cost ? { label: t('statCost'), value: `≈ ${money(u.cost)}`, title: t('statCostNote') } : null,
        u.tps !== undefined ? { label: t('statSpeed'), value: t('tps', { n: num(Math.round(u.tps)) }), title: t('replyMedian') } : null,
        u.ttftMs !== undefined ? { label: t('statTtft'), value: secs(u.ttftMs), title: t('replyMedian') } : null,
      ]);
      if (u.models.length > 1) box.appendChild(el('div', { class: 'zg-pop__line' }, t('replyModelsList', { list: u.models.map((m) => `${m.label} × ${num(m.calls)}`).join(' · ') })));
      later(box, callsFor(conv), 112, (slot, data) => cacheChart(slot, data.calls.filter((c) => c.step >= s.step && c.step <= s.endStep)));
    };
  }

  // ── quota in the model menu ───────────────────────────────────────────
  function renderModelMenu(): void {
    const panel = document.querySelector('[data-testid="model-selector-panel"]');
    if (!panel) return;
    for (const row of panel.querySelectorAll('[data-testid="model-selector-effort-group-row"][data-model-base]')) {
      let tag = row.querySelector('[data-zg="mq"]') as HTMLElement | null;
      const q = cfg.features.modelQuota ? quotaFor(row.getAttribute('data-model-base') ?? '') : null;
      if (!q || !q.buckets.length) {
        tag?.remove();
        continue;
      }
      const f = minRemaining(q);
      const name = row.querySelector('[data-testid="model-selector-effort-group"]');
      const holder = name?.parentElement;
      if (!holder) continue;
      if (!tag) {
        tag = mark(el('span'), 'mq');
        holder.appendChild(tag);
      }
      tag.setAttribute('data-tone', quotaTone(f));
      setText(tag, pct(f));
      const title = q.buckets.map((b) => `${windowName(b.window)} ${pct(b.remaining)}${b.remaining < 1 && until(b.resetAt) ? ` · ${t('quotaReset', { t: until(b.resetAt)! })}` : ''}`).join('\n');
      tag.title = `${t('quotaTitle', { name: q.name })}\n${title}`;
    }
  }

  // ── quick actions ─────────────────────────────────────────────────────
  function shortcutLabel(action: string): string {
    const v = cfg.shortcuts[action];
    if (!v) return '';
    const parts = v.split('+');
    const key = parts.pop()!;
    const arrows: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
    const k = arrows[key] ?? key;
    if (cfg.mac) return parts.map((p) => ({ Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' })[p] ?? p).join('') + k;
    return [...parts.map((p) => (p === 'Mod' ? 'Ctrl' : p === 'Meta' ? 'Win' : p)), k].join('+');
  }
  function quickItems(id: string): Array<{ icon: string; label: string; run: () => void | Promise<void> } | null> {
    const conv = feedData?.conversation?.id === id ? feedData.conversation : null;
    const starred = !!conv?.marks.starred;
    return [
      { icon: 'copy', label: t('qaCopyId'), run: () => copy(id).then(() => toast(t('copied'))) },
      { icon: 'download', label: t('qaExport'), run: () => openExport(id) },
      null,
      {
        icon: 'star',
        label: t(starred ? 'qaUnstar' : 'qaStar'),
        run: async () => {
          const r = await rpc<{ ok: boolean; code?: string }>('mark', { id, starred: !starred });
          if (!r.ok) throw new Error(r.code === 'not_confirmed' ? t('notConfirmed') : (r.code ?? 'failed'));
          if (feedData?.conversation?.id === id) feedData.conversation.marks.starred = !starred;
          toast(t(starred ? 'unstarred' : 'starred'));
        },
      },
      {
        icon: 'fork',
        label: t('qaFork'),
        run: async () => {
          if (!(await confirmBox(t('forkTitle'), t('forkBody'), t('forkConfirm')))) return;
          const r = await rpc<{ id: string | null }>('fork', { id }, 30_000);
          toast(t('forked'));
          if (r.id) openConversation(r.id);
        },
      },
      null,
      { icon: 'open', label: t('qaDetails'), run: () => openZeroG(`sessions?id=${id}`) },
      { icon: 'open', label: t('qaContext'), run: () => openZeroG(`context?session=${id}`) },
    ];
  }
  /** What the export dialog was last set to; kept for this window only. */
  const exportPrefs: { format: 'md' | 'json'; tools: boolean; thinking: boolean } = { format: 'md', tools: true, thinking: false };
  /**
   * Export one conversation: Markdown or JSON, with or without the tool calls and the agent's
   * thinking, copied or saved to the Downloads folder. Never file contents or command output.
   */
  function openExport(id: string): void {
    modal?.remove();
    const wrap = el('div');
    const scrim = el('div', { class: 'zg-scrim' });
    const box = el('div', { class: 'zg-modal zg-export', role: 'dialog', 'aria-modal': 'true' });
    const titleId = `zg-export-${Date.now()}`;
    const close = () => {
      wrap.remove();
      if (modal === wrap) modal = null;
    };
    scrim.addEventListener('click', close);

    const headRow = el('div', { class: 'zg-export__head' });
    const seg = el('span', { class: 'zg-seg', role: 'group', 'aria-label': t('exportFormat') });
    const formats = ['md', 'json'] as const;
    const segBtns = formats.map((f) => el('button', { type: 'button', 'aria-pressed': String(f === exportPrefs.format) }, f === 'md' ? 'Markdown' : 'JSON'));
    segBtns.forEach((b, k) =>
      b.addEventListener('click', () => {
        exportPrefs.format = formats[k]!;
        for (const x of segBtns) x.setAttribute('aria-pressed', String(x === b));
      }),
    );
    seg.append(...segBtns);
    headRow.append(el('h3', { id: titleId }, t('exportTitle')), seg);
    box.setAttribute('aria-labelledby', titleId);
    box.appendChild(headRow);
    const title = feedData?.conversation?.id === id ? feedData.conversation.title : '';
    if (title) box.appendChild(el('div', { class: 'zg-export__about', title }, title));

    const opts = el('div', { class: 'zg-export__opts' });
    for (const [key, label, hint] of [
      ['tools', t('exportTools'), t('exportToolsHint')],
      ['thinking', t('exportThinking'), t('exportThinkingHint')],
    ] as const) {
      const input = el('input', { type: 'checkbox' });
      input.checked = exportPrefs[key];
      input.addEventListener('change', () => {
        exportPrefs[key] = input.checked;
      });
      const text = el('span', { class: 'zg-opt__text' });
      text.append(el('span', {}, label), el('span', { class: 'zg-opt__hint' }, hint));
      const row = el('label', { class: 'zg-opt' });
      row.append(input, text);
      opts.appendChild(row);
    }
    box.appendChild(opts);

    const copyBtn = el('button', { class: 'zg-btn', type: 'button' }, t('exportCopy'));
    const saveBtn = el('button', { class: 'zg-btn zg-btn--primary', type: 'button' }, t('exportSave'));
    const go = (btn: HTMLButtonElement, copying: boolean) => {
      if (copyBtn.disabled) return;
      copyBtn.disabled = saveBtn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      const args = { id, format: exportPrefs.format, tools: exportPrefs.tools, thinking: exportPrefs.thinking, copy: copying };
      rpc<{ path?: string; text?: string; tooLarge?: boolean }>('export', args, 60_000)
        .then(async (r) => {
          if (!copying) {
            close();
            toast(t('exported', { path: r.path ?? '' }));
            return;
          }
          // Too long for the clipboard: the dialog stays open so saving is one click away.
          if (r.tooLarge || typeof r.text !== 'string') {
            toast(t('exportTooLarge'), 'bad');
            saveBtn.focus();
            return;
          }
          await copy(r.text);
          close();
          toast(t('copied'));
        })
        .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'))
        .finally(() => {
          copyBtn.disabled = saveBtn.disabled = false;
          btn.removeAttribute('aria-busy');
        });
    };
    copyBtn.addEventListener('click', () => go(copyBtn, true));
    saveBtn.addEventListener('click', () => go(saveBtn, false));
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    });
    const actions = el('div', { class: 'zg-actions' });
    actions.append(el('span', { class: 'zg-export__note' }, t('exportNote')), copyBtn, saveBtn);
    box.appendChild(actions);
    wrap.append(scrim, box);
    ensureRoot().appendChild(wrap);
    modal = wrap;
    saveBtn.focus();
  }
  type MenuItem = { icon: string; label: string; run: () => void | Promise<void> } | null;
  /** A menu's rows (null = a divider), with arrow keys and Escape back to the anchor. */
  function fillMenu(box: HTMLElement, items: readonly MenuItem[], anchor: Element): void {
    for (const item of items) {
      if (!item) {
        box.appendChild(el('hr'));
        continue;
      }
      const b = el('button', { type: 'button', role: 'menuitem' });
      b.append(icon(item.icon, 14), el('span', {}, item.label));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closePop();
        Promise.resolve()
          .then(item.run)
          .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
      });
      box.appendChild(b);
    }
    box.addEventListener('keydown', (e) => {
      const buttons = [...box.querySelectorAll('button')];
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        buttons[(i + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        closePop();
        (anchor as HTMLElement).focus?.();
      }
    });
  }
  function openQuick(anchor: Element): void {
    const id = currentId();
    if (!id) return;
    openPop(anchor, 'qa', (box) => fillMenu(box, quickItems(id), anchor), { pinned: true, prefer: 'below', menu: true });
  }

  // ── files in replies: right-click menu & hover quick actions ─────────
  const FILE_TARGET_SEL = '[data-uri],a[href^="file:"],[data-file-path]';
  let fileBar: { el: HTMLElement; anchor: HTMLElement; hovered?: boolean } | null = null;
  let fileBarShowTimer: ReturnType<typeof setTimeout> | null = null;
  let fileBarHideTimer: ReturnType<typeof setTimeout> | null = null;
  function closeFileBar(): void {
    if (fileBarShowTimer) clearTimeout(fileBarShowTimer);
    fileBarShowTimer = null;
    if (fileBarHideTimer) clearTimeout(fileBarHideTimer);
    fileBarHideTimer = null;
    fileBar?.el.remove();
    fileBar = null;
  }
  function scheduleFileBarHide(): void {
    if (fileBarHideTimer) clearTimeout(fileBarHideTimer);
    fileBarHideTimer = setTimeout(() => {
      fileBarHideTimer = null;
      if (fileBar && !fileBar.hovered) closeFileBar();
    }, 240);
  }
  /** Finds a conversation file pill or file:// link under `target`, excluding ZeroG UI and the composer. */
  function fileTarget(target: EventTarget | null, ev?: Event): HTMLElement | null {
    const fromNode = (n: unknown): HTMLElement | null => {
      const elNode = n instanceof Element ? n : n instanceof Node ? n.parentElement : null;
      const pill = elNode?.closest?.(FILE_TARGET_SEL) as HTMLElement | null;
      if (!pill || pill.closest('[data-zg], [data-testid="agent-input-box"]')) return null;
      return pill;
    };
    const direct = fromNode(target);
    if (direct) return direct;
    if (ev && typeof ev.composedPath === 'function') {
      for (const node of ev.composedPath()) {
        const hit = fromNode(node);
        if (hit) return hit;
      }
    }
    return null;
  }
  function fileBaseName(path: string): string {
    const seg = path.split(/[\\/]/).filter(Boolean).pop();
    return seg ?? '';
  }
  /**
   * The file one of Antigravity's file pills or file:// links points at. Its data-uri / href is a
   * file: URI (or an absolute path), with #L12 or #L12-20 for the lines. Web resources are ignored.
   */
  function pillFile(pill: Element): { path: string; line?: string } | null {
    const raw = pill.getAttribute('data-uri') || pill.getAttribute('href') || pill.getAttribute('data-file-path') || '';
    let path = '';
    let hash = '';
    if (/^file:/i.test(raw)) {
      try {
        const u = new URL(raw);
        hash = u.hash;
        path = decodeURIComponent(u.pathname);
        if (u.hostname && u.hostname !== 'localhost') path = `//${u.hostname}${path}`;
      } catch {
        return null;
      }
      if (/^\/[a-zA-Z]:/.test(path)) path = path.slice(1);
    } else if (/^(\/|[a-zA-Z]:[\\/])/.test(raw)) {
      const at = raw.indexOf('#');
      path = at >= 0 ? raw.slice(0, at) : raw;
      hash = at >= 0 ? raw.slice(at) : '';
    } else return null;
    // Windows paths as Windows writes them: D:\dir\file, \\server\share.
    if (/^[a-zA-Z]:[\\/]/.test(path)) path = path[0]!.toUpperCase() + path.slice(1).replace(/\//g, '\\');
    else if (/^\/\/[^/]/.test(path) && /Windows/.test(navigator.userAgent)) path = path.replace(/\//g, '\\');
    if (path.length > 3) path = path.replace(/[\\/]+$/, '');
    if (!path) return null;
    const m = /^#L(\d+)(?:-L?(\d+))?/i.exec(hash);
    if (!m) return { path };
    return { path, line: m[2] && m[2] !== m[1] ? `${m[1]}-${m[2]}` : m[1]! };
  }
  /** The path inside the workspace folder, with forward slashes; null when it is outside. */
  function relativeTo(path: string, root: string | undefined): string | null {
    if (!root) return null;
    const fold = (p: string) => p.replace(/[\\/]+/g, '/').replace(/\/$/, '');
    const a = fold(path);
    const b = fold(root);
    const inside = /^[a-zA-Z]:/.test(b) ? a.toLowerCase().startsWith(`${b.toLowerCase()}/`) : a.startsWith(`${b}/`);
    return inside ? a.slice(b.length + 1) : null;
  }
  /** A context menu opens at the pointer, inside the window. */
  function placeAt(box: HTMLElement, x: number, y: number): void {
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    box.style.left = `${Math.round(Math.min(Math.max(8, x), innerWidth - w - 8))}px`;
    box.style.top = `${Math.round(y + h + 8 > innerHeight ? Math.max(8, y - h) : y)}px`;
    box.style.bottom = '';
  }
  function fileActionContext(file: { path: string; line?: string }) {
    const conv = feedData?.conversation && feedData.conversation.id === currentId() ? feedData.conversation : null;
    const rel = relativeTo(file.path, conv?.workspace?.path);
    const windows = /^([a-zA-Z]:\\|\\\\)/.test(file.path);
    const name = fileBaseName(file.path);
    const ref = `${rel ?? file.path}${file.line ? `:${file.line}` : ''}`;
    const revealLabel = t(windows ? 'fileRevealWin' : cfg.mac ? 'fileRevealMac' : 'fileRevealLinux');
    const doOpen = async () => {
      const r = await rpc<{ ok: boolean; code?: string }>('openFile', { path: file.path });
      if (!r.ok) toast(t('fileMissing'), 'bad');
    };
    const doReveal = async () => {
      const r = await rpc<{ ok: boolean; code?: string }>('reveal', { path: file.path });
      if (!r.ok) toast(t('fileMissing'), 'bad');
    };
    return { rel, name, ref, revealLabel, doOpen, doReveal };
  }
  const PREVIEW_EXT = /\.(xlsx|csv|tsv|docx|html|htm)$/i;
  /**
   * What a previewed page may load: only what the file carries inline (styles, data:/blob: images,
   * fonts and media), nothing from the network or from disk. The empty sandbox already stops
   * scripts, forms, popups and refreshes; this policy stops the loads.
   */
  const PREVIEW_CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'";
  function offlineSrcdoc(html: string): string {
    const policy = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><meta http-equiv="x-dns-prefetch-control" content="off">`;
    // Right after a doctype, so the page keeps standards mode; otherwise first, before anything that could load.
    const doctype = /^\uFEFF?\s*<!doctype\b[^>]*>/i.exec(html)?.[0];
    return doctype ? `${doctype}${policy}${html.slice(doctype.length)}` : `${policy}${html}`;
  }
  function closePreview(): void {
    previewModal?.remove();
    previewModal = null;
  }
  function openPreviewModal(path: string): void {
    closePreview();
    const bg = mark(el('div', { class: 'zg-preview-bg', role: 'dialog', 'aria-modal': 'true' }), 'preview-modal');
    const box = el('div', { class: 'zg-preview' });
    const headEl = el('div', { class: 'zg-preview__head' });
    const titleEl = el('span', { class: 'zg-preview__title', title: path }, fileBaseName(path));
    const closeBtn = el('button', { type: 'button', class: 'zg-editbox__btn' }, t('msgEditCancel'));
    closeBtn.addEventListener('click', closePreview);
    headEl.append(titleEl, closeBtn);
    const bodyEl = el('div', { class: 'zg-preview__body' }, t('previewLoading'));
    box.append(headEl, bodyEl);
    bg.appendChild(box);
    bg.addEventListener('click', (e) => {
      if (e.target === bg) closePreview();
    });
    ensureRoot().appendChild(bg);
    previewModal = bg;

    type PreviewSheet = { name: string; headers: string[]; rows: string[][]; totalRows: number; truncated: boolean };
    type PreviewPayload =
      | { kind: 'table'; format: string; name: string; sheets: PreviewSheet[] }
      | { kind: 'docx'; format: 'docx'; name: string; blocks: Array<{ kind: 'heading'; level: number; text: string } | { kind: 'paragraph'; text: string } | { kind: 'table'; rows: string[][] }>; truncated: boolean }
      | { kind: 'html'; format: 'html'; name: string; title?: string; html: string; truncated: boolean };

    void rpc<PreviewPayload>('previewFile', { path }, 25_000)
      .then((res) => {
        if (!bg.isConnected) return;
        if (res.kind === 'table') {
          let activeIdx = 0;
          const drawSheet = () => {
            const sh = res.sheets[activeIdx];
            if (!sh) {
              bodyEl.replaceChildren(el('p', {}, t('palEmpty')));
              return;
            }
            const tbl = el('table', { class: 'zg-preview__tbl' });
            if (sh.headers.length) {
              const thead = el('thead');
              const tr = el('tr');
              for (const h of sh.headers) tr.appendChild(el('th', {}, h));
              thead.appendChild(tr);
              tbl.appendChild(thead);
            }
            const tbody = el('tbody');
            for (const row of sh.rows) {
              const tr = el('tr');
              for (const cell of row) tr.appendChild(el('td', {}, cell));
              tbody.appendChild(tr);
            }
            tbl.appendChild(tbody);
            const meta = el('p', { class: 'zg-ctx__meta' }, `${t('previewRows', { n: num(sh.totalRows) })}${sh.truncated ? ` · ${t('previewTruncated')}` : ''}`);
            bodyEl.replaceChildren(meta, tbl);
          };
          if (res.sheets.length > 1) {
            const tabs = el('div', { class: 'zg-preview__tabs', role: 'tablist' });
            const drawTabs = () => {
              tabs.replaceChildren(
                ...res.sheets.map((sh, i) => {
                  const tab = el('button', { type: 'button', role: 'tab', class: 'zg-preview__tab', 'aria-selected': String(i === activeIdx) }, sh.name);
                  tab.addEventListener('click', () => {
                    activeIdx = i;
                    drawTabs();
                    drawSheet();
                  });
                  return tab;
                }),
              );
            };
            drawTabs();
            headEl.after(tabs);
          }
          drawSheet();
        } else if (res.kind === 'docx') {
          const doc = el('div', { class: 'zg-preview__doc' });
          for (const blk of res.blocks) {
            if (blk.kind === 'heading') {
              const tag = blk.level <= 1 ? 'h1' : blk.level === 2 ? 'h2' : 'h3';
              doc.appendChild(el(tag, {}, blk.text));
            } else if (blk.kind === 'paragraph') {
              doc.appendChild(el('p', {}, blk.text));
            } else {
              const tbl = el('table', { class: 'zg-preview__tbl' });
              const tbody = el('tbody');
              for (const row of blk.rows) {
                const tr = el('tr');
                for (const c of row) tr.appendChild(el('td', {}, c));
                tbody.appendChild(tr);
              }
              tbl.appendChild(tbody);
              doc.appendChild(tbl);
            }
          }
          if (res.truncated) doc.appendChild(el('p', { class: 'zg-ctx__meta' }, t('previewTruncated')));
          bodyEl.replaceChildren(doc);
        } else {
          if (res.title) setText(titleEl, `${res.name} — ${res.title}`);
          // Strict empty sandbox blocks all scripts, forms, popups and same-origin access; the CSP blocks every load.
          const frame = el('iframe', { class: 'zg-preview__frame', sandbox: '', title: res.name });
          frame.setAttribute('srcdoc', offlineSrcdoc(res.html));
          bodyEl.replaceChildren(frame);
        }
      })
      .catch((err) => {
        if (bg.isConnected) bodyEl.replaceChildren(el('p', { class: 'zg-bad' }, errText(err)));
      });
  }
  function showFileBar(pill: HTMLElement, file: { path: string; line?: string }): void {
    if (!cfg.features.fileMenu || modal || palette || pop?.owner === 'file') return;
    if (fileBar?.anchor === pill && fileBar.el.isConnected) return;
    closeFileBar();
    const { rel, ref, revealLabel, doOpen, doReveal } = fileActionContext(file);
    const bar = mark(el('div', { class: 'zg-filebar', role: 'toolbar' }), 'filebar');
    const addBtn = (ic: string, label: string, run: () => void | Promise<void>) => {
      const btn = el('button', { type: 'button', title: label, 'aria-label': label });
      btn.appendChild(icon(ic, 13));
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeFileBar();
        void Promise.resolve(run()).catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
      });
      bar.appendChild(btn);
    };
    if (PREVIEW_EXT.test(file.path)) addBtn('book', t('filePreview'), () => openPreviewModal(file.path));
    addBtn('open', t('fileOpen'), doOpen);
    addBtn('folder', revealLabel, doReveal);
    addBtn('copy', rel ? t('fileCopyRel') : t('fileCopyPath'), () => copy(rel ?? file.path).then(() => toast(t('copied'))));
    addBtn('text', t('fileInsert'), () => putPrompt(ref, undefined, true));
    bar.style.left = '-9999px';
    bar.style.top = '0';
    ensureRoot().appendChild(bar);
    place(bar, pill, 'above');
    const entry = { el: bar, anchor: pill, hovered: false };
    fileBar = entry;
    bar.addEventListener('mouseenter', () => {
      entry.hovered = true;
      if (fileBarHideTimer) clearTimeout(fileBarHideTimer);
    });
    bar.addEventListener('mouseleave', () => {
      entry.hovered = false;
      scheduleFileBarHide();
    });
  }
  function onFileHover(ev: Event): void {
    if (!cfg.features.fileMenu || modal || palette || pop?.owner === 'file') return;
    const pill = fileTarget(ev.target);
    if (!pill) return;
    if (fileBar?.anchor === pill) {
      if (fileBarHideTimer) clearTimeout(fileBarHideTimer);
      return;
    }
    const file = pillFile(pill);
    if (!file) return;
    if (fileBarShowTimer) clearTimeout(fileBarShowTimer);
    fileBarShowTimer = setTimeout(() => {
      fileBarShowTimer = null;
      if (pill.isConnected) showFileBar(pill, file);
    }, 180);
  }
  function onFileLeave(ev: Event): void {
    const pill = fileTarget(ev.target);
    if (!pill) return;
    const next = (ev as MouseEvent).relatedTarget as Node | null;
    if (next && (pill.contains(next) || fileBar?.el.contains(next))) return;
    if (fileBarShowTimer) {
      clearTimeout(fileBarShowTimer);
      fileBarShowTimer = null;
    }
    if (fileBar?.anchor === pill) scheduleFileBarHide();
  }
  function openFileMenu(pill: HTMLElement, file: { path: string; line?: string }, at?: { x: number; y: number }): void {
    closeFileBar();
    const { rel, name, ref, revealLabel, doOpen, doReveal } = fileActionContext(file);
    const items: MenuItem[] = [
      ...(PREVIEW_EXT.test(file.path) ? [{ icon: 'book', label: t('filePreview'), run: () => openPreviewModal(file.path) }] : []),
      { icon: 'open', label: t('fileOpen'), run: doOpen },
      { icon: 'folder', label: revealLabel, run: doReveal },
      null,
      { icon: 'copy', label: t('fileCopyPath'), run: () => copy(file.path).then(() => toast(t('copied'))) },
    ];
    if (rel) items.push({ icon: 'copy', label: t('fileCopyRel'), run: () => copy(rel).then(() => toast(t('copied'))) });
    if (name && name !== rel && name !== file.path) items.push({ icon: 'copy', label: t('fileCopyName'), run: () => copy(name).then(() => toast(t('copied'))) });
    items.push(null, { icon: 'text', label: t('fileInsert'), run: () => putPrompt(ref, undefined, true) });
    openPop(pill, 'file', (box) => fillMenu(box, items, pill), { pinned: true, prefer: 'below', menu: true });
    // From the keyboard (the context-menu key) there is no pointer: it stays under the pill.
    if (pop?.owner !== 'file') return;
    // The pill stays lit while its menu is open, as Antigravity's own popups do.
    pill.setAttribute('data-zg-open', '');
    if (at && (at.x || at.y)) placeAt(pop.el, at.x + 2, at.y + 2);
  }
  /** Right-click on a file pill or file:// link in the conversation (capture phase on window so Electron's disabled Copy menu is suppressed). */
  function onContextMenu(ev: Event): void {
    if (!cfg.features.fileMenu) return;
    const pill = fileTarget(ev.target, ev);
    if (!pill) return;
    try {
      const file = pillFile(pill);
      if (!file) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      const m = ev as MouseEvent;
      openFileMenu(pill, file, { x: m.clientX, y: m.clientY });
    } catch (error) {
      fail('fileMenu', error);
    }
  }

  // ── long pastes: saved as a file, the message gets its path ───────────
  const PASTE_MIN_CHARS = 4000;
  const PASTE_MIN_LINES = 40;
  let pasting = false;
  /** Set while ZeroG pastes into the input box itself (a template, a path, a saved paste's line). */
  let ownPaste = false;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /** Antigravity's editor takes a paste as typed text. Ours are never taken for the user's own. */
  function firePaste(ed: HTMLElement, data: DataTransfer): void {
    ownPaste = true;
    try {
      ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    } finally {
      ownPaste = false;
    }
  }
  /** Pastes text into the input box where the range is (else where the caret is), as typing would. */
  async function pasteInto(ed: HTMLElement, text: string, at: Range | null): Promise<void> {
    ed.focus();
    if (at && ed.contains(at.startContainer)) {
      const sel = getSelection();
      sel?.removeAllRanges();
      sel?.addRange(at);
      document.dispatchEvent(new Event('selectionchange'));
      await sleep(30);
    }
    const data = new DataTransfer();
    data.setData('text/plain', text);
    firePaste(ed, data);
    await sleep(40);
    draft = ed.innerText ?? '';
    schedule();
  }
  function findText(root: Element, text: string): Range | null {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = (n.textContent ?? '').indexOf(text);
      if (at < 0) continue;
      const r = document.createRange();
      r.setStart(n, at);
      r.setEnd(n, at + text.length);
      return r;
    }
    return null;
  }
  /** Undo: the original text back in place of its path, and the saved file removed. */
  async function undoPaste(ed: HTMLElement, ref: string, original: string, path: string): Promise<void> {
    const range = ed.isConnected ? findText(ed, ref) : null;
    if (!range) {
      // The path was edited or the message sent: the text goes to the clipboard and the file stays.
      await copy(original).catch(() => {});
      toast(t('pasteUndoGone'), 'bad');
      return;
    }
    await pasteInto(ed, original, range);
    rpc('pasteUndo', { path }).catch(() => {});
  }
  /**
   * A long paste (a log, a stack dump, a file's worth) into the input box: saved under the workspace's
   * .zerog/pasted folder, and the message gets one line with its path for the agent to read. Images and
   * files, short text and pastes ZeroG makes itself go through untouched; so does a second long paste
   * while the first is still being saved. If saving fails, the text is pasted as usual: nothing is lost.
   */
  const LARGE_FILE_BYTES = 100 * 1024;
  const REF_FILE_EXT = /\.(log|txt|md|json|jsonl|csv|tsv|xlsx|docx|html|htm|xml|yaml|yml|sql|ts|tsx|js|jsx|py|go|rs|java|c|cpp|h|sh)$/i;
  function handleLargeFiles(files: FileList, ed: HTMLElement, ev: Event): boolean {
    if (!cfg.features.pasteToFile || !files.length) return false;
    const conv = currentConv();
    const id = currentId();
    const candidates = [...files].filter((f) => !f.type.startsWith('image/') && (f.size >= LARGE_FILE_BYTES || REF_FILE_EXT.test(f.name)));
    if (!candidates.length) return false;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const sel = getSelection();
    const at = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    for (const file of candidates) {
      const hostPath = (file as File & { path?: string }).path;
      if (hostPath) {
        const rel = relativeTo(hostPath, conv?.workspace?.path);
        const ref = `@${rel ?? hostPath}`;
        void pasteInto(ed, `${ref} `, at).then(() => toast(t('fileRefInserted', { name: file.name })));
      } else if (id && file.size <= 5_000_000) {
        void file
          .arrayBuffer()
          .then((buf) => {
            const bytes = new Uint8Array(buf);
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
            return rpc<{ ok: boolean; path?: string; rel?: string }>('pasteFile', { id, name: file.name, contentBase64: btoa(bin) }, 30_000);
          })
          .then(async (r) => {
            if (!r.ok || !r.path) return;
            const ref = `@${r.rel ?? r.path}`;
            await pasteInto(ed, `${ref} `, at);
            toast(t('fileRefInserted', { name: file.name }), 'ok', { label: t('pasteUndo'), run: () => void rpc('pasteUndo', { path: r.path }).catch(() => {}) });
          })
          .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
      }
    }
    return true;
  }
  function onPaste(ev: Event): void {
    const e = ev as ClipboardEvent;
    if (!cfg.features.pasteToFile || ownPaste || pasting) return;
    const ed = (e.target as Element | null)?.closest?.('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement | null;
    const data = e.clipboardData;
    if (!ed || !data) return;
    if (data.files.length) {
      handleLargeFiles(data.files, ed, ev);
      return;
    }
    const text = data.getData('text/plain');
    const lines = text.split('\n').length;
    if (text.length < PASTE_MIN_CHARS && lines < PASTE_MIN_LINES) return;
    const id = currentId();
    if (!id) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const sel = getSelection();
    const at = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    pasting = true;
    rpc<{ ok: boolean; path?: string; lines?: number; code?: string }>('paste', { id, text }, 30_000)
      .then(async (r) => {
        if (!r.ok || !r.path) {
          await pasteInto(ed, text, at);
          if (r.code === 'no_workspace') toast(t('pasteNoWorkspace'));
          return;
        }
        const path = r.path;
        const ref = t('pasteRef', { lines: num(r.lines ?? lines), path });
        await pasteInto(ed, ref, at);
        toast(t('pasteSaved', { name: path.split(/[\\/]/).pop() ?? path }), 'ok', { label: t('pasteUndo'), run: () => void undoPaste(ed, ref, text, path) });
      })
      .catch(async (err) => {
        await pasteInto(ed, text, at);
        toast(t('actionFailed', { error: errText(err) }), 'bad');
      })
      .finally(() => {
        pasting = false;
      });
  }

  // ── M5: in-place message edit, native search full-text, sidebar drop-project ──
  function renderMessageEdits(): void {
    const enabled = !!(cfg.features.quickActions || cfg.features.palette);
    const users = document.querySelectorAll('[data-testid="user-message"]');
    for (const msg of users) {
      let btn = ([...msg.children].find((c) => c.getAttribute('data-zg') === 'msg-edit') as HTMLButtonElement | undefined) ?? null;
      if (!enabled) {
        btn?.remove();
        continue;
      }
      if (btn) continue;
      const content = msg.querySelector('[data-testid="user-message-content"]') as HTMLElement | null;
      if (!content) continue;
      btn = mark(el('button', { type: 'button', title: t('msgEdit') }), 'msg-edit');
        btn.textContent = t('msgEdit');
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const existing = msg.querySelector('[data-zg="msg-editbox"]');
          if (existing) {
            existing.remove();
            return;
          }
          const orig = (content.textContent ?? '').trim();
          const box = mark(el('div', { class: 'zg-editbox' }), 'msg-editbox');
          const ta = el('textarea');
          ta.value = orig;
          const actions = el('div', { class: 'zg-editbox__actions' });
          const cancelBtn = el('button', { type: 'button', class: 'zg-editbox__btn' }, t('msgEditCancel'));
          cancelBtn.addEventListener('click', () => box.remove());
          const fillBtn = el('button', { type: 'button', class: 'zg-editbox__btn' }, t('msgEditFill'));
          fillBtn.addEventListener('click', () => {
            const edited = ta.value.trim();
            box.remove();
            if (edited) void putPrompt(edited, undefined, false);
          });
          const curConv = currentConv();
          const turn = curConv ? matchTurns(curConv, [...document.querySelectorAll('[data-testid="user-message"]')]).get(msg) : undefined;
          const curId = currentId();
          if (curId && turn && turn.step > 0) {
            const branchBtn = el('button', { type: 'button', class: 'zg-editbox__btn zg-editbox__btn--pri' }, t('msgEditBranch'));
            branchBtn.addEventListener('click', () => {
              const edited = ta.value.trim();
              if (!edited) return;
              branchBtn.disabled = true;
              void rpc<{ id: string | null }>('forkAtStep', { id: curId, step: Math.max(0, turn.step - 1) })
                .then((res) => {
                  box.remove();
                  if (res.id) openConversation(res.id);
                  setTimeout(() => void putPrompt(edited, undefined, false), 220);
                  toast(t('msgEditForked'));
                })
                .catch((err) => {
                  branchBtn.disabled = false;
                  toast(t('actionFailed', { error: errText(err) }), 'bad');
                });
            });
            actions.append(cancelBtn, fillBtn, branchBtn);
          } else {
            actions.append(cancelBtn, fillBtn);
          }
          box.append(ta, actions);
          msg.appendChild(box);
          ta.focus();
        });
        msg.appendChild(btn);
    }
  }

  function renderNativeSearch(): void {
    if (!cfg.features.palette) return;
    const dialogs = document.querySelectorAll('[role="dialog"]');
    for (const dlg of dialogs) {
      if (dlg.hasAttribute('data-zg')) continue;
      const input = dlg.querySelector('input[type="search"],input[type="text"],input:not([type])') as HTMLInputElement | null;
      if (!input || input.closest('[data-zg]')) continue;
      const hint = `${hostAttr(input, 'placeholder')} ${hostAttr(input, 'aria-label')}`;
      if (input.type !== 'search' && !/search|find|搜索|查找|会话|conversation/i.test(hint)) continue;
      if (wiredSearchInputs.has(input)) continue;
      wiredSearchInputs.add(input);
      let timer: ReturnType<typeof setTimeout> | null = null;
      let seq = 0;
      const runSearch = () => {
        const q = input.value.trim();
        let tray = dlg.querySelector('[data-zg="native-search"]') as HTMLElement | null;
        if (!q) {
          tray?.remove();
          return;
        }
        if (!tray) {
          tray = mark(el('div'), 'native-search');
          dlg.appendChild(tray);
        }
        const my = ++seq;
        tray.replaceChildren(el('div', { class: 'zg-ns__head' }, t('nativeSearchHead')), el('div', { class: 'zg-ns__snip' }, t('palLoading')));
        void rpc<{ hits: Array<{ id: string; title: string; step: number; kind: string; text: string }>; indexOff?: boolean }>('palette', { q, limit: 12 })
          .then((res) => {
            if (my !== seq || !tray?.isConnected) return;
            const headEl = el('div', { class: 'zg-ns__head' }, t('nativeSearchHead'));
            if (res.indexOff) {
              tray.replaceChildren(headEl, el('div', { class: 'zg-ns__snip' }, t('palIndexOff')));
              return;
            }
            if (!res.hits?.length) {
              tray.replaceChildren(headEl, el('div', { class: 'zg-ns__snip' }, t('nativeSearchNone')));
              return;
            }
            const items = res.hits.map((h) => {
              const row = el('button', { type: 'button', class: 'zg-ns__item' });
              const top = el('div', { class: 'zg-ns__top' });
              top.append(el('span', {}, h.title || h.id.slice(0, 8)), el('span', { class: 'zg-ns__kind' }, h.kind));
              row.append(top, el('div', { class: 'zg-ns__snip' }, h.text));
              row.addEventListener('click', (e) => {
                e.stopPropagation();
                openConversation(h.id);
              });
              return row;
            });
            tray.replaceChildren(headEl, ...items);
          })
          .catch(() => {});
      };
      on(input, 'input', () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(runSearch, 180);
      });
    }
  }

  function isSidebarNode(node: EventTarget | null): boolean {
    const elNode = node as Element | null;
    if (!elNode?.closest) return false;
    return Boolean(elNode.closest('aside') || elNode.closest('[data-testid="conversation-row-sidebar"]')?.parentElement || elNode.closest('[data-testid="new-conversation-button"]'));
  }
  function extractDroppedPath(dt: DataTransfer | null): string | null {
    if (!dt) return null;
    for (const f of [...(dt.files ?? [])]) {
      const p = (f as File & { path?: string }).path;
      if (p) return p;
    }
    const uriList = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
    for (const raw of uriList.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith('file://')) {
        try {
          let p = decodeURIComponent(new URL(line).pathname);
          if (/^\/[a-zA-Z]:/.test(p)) p = p.slice(1);
          return p;
        } catch {
          // ignore
        }
      }
    }
    return null;
  }
  function clearDropOverlay(): void {
    dropOverlay?.remove();
    dropOverlay = null;
  }
  function onDragOver(ev: Event): void {
    const e = ev as DragEvent;
    const ed = (e.target as Element | null)?.closest?.('[data-testid="agent-input-box"] [contenteditable="true"]');
    if (ed && cfg.features.pasteToFile && e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      return;
    }
    if (!cfg.features.sidebar || !isSidebarNode(e.target)) return;
    if (!e.dataTransfer?.types?.some((x) => x === 'Files' || x === 'text/uri-list')) return;
    e.preventDefault();
    if (!dropOverlay) {
      dropOverlay = mark(el('div', {}, t('dropProjectHint')), 'drop-project');
      ensureRoot().appendChild(dropOverlay);
    }
  }
  function onDragLeave(ev: Event): void {
    const e = ev as DragEvent;
    if (!e.relatedTarget) clearDropOverlay();
  }
  function onDrop(ev: Event): void {
    const e = ev as DragEvent;
    clearDropOverlay();
    const ed = (e.target as Element | null)?.closest?.('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement | null;
    if (ed && e.dataTransfer?.files?.length && handleLargeFiles(e.dataTransfer.files, ed, ev)) return;
    if (!cfg.features.sidebar || !isSidebarNode(e.target)) return;
    const path = extractDroppedPath(e.dataTransfer);
    if (!path) return;
    e.preventDefault();
    e.stopPropagation();
    void rpc<{ ok: boolean; name?: string; code?: string }>('createProject', { path })
      .then((res) => {
        if (res.ok) toast(t('dropProjectOk', { name: res.name ?? fileBaseName(path) }));
        else if (res.code === 'not_dir') toast(t('dropProjectNotDir'), 'bad');
        else toast(t('actionFailed', { error: res.code ?? 'failed' }), 'bad');
      })
      .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
  }
  function renderQuick(): void {
    const bar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    let btn = document.querySelector('[data-zg="qa"]') as HTMLElement | null;
    if (!cfg.features.quickActions || !bar || !currentId()) {
      btn?.remove();
      return;
    }
    const holder = bar.firstElementChild ?? bar;
    if (!btn || btn.parentElement !== holder) {
      btn?.remove();
      btn = mark(el('button', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }), 'qa');
      btn.appendChild(icon('zap', 15));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pop?.owner === 'qa') closePop();
        else openQuick(btn!);
      });
      holder.insertBefore(btn, holder.firstChild);
    }
    const sc = shortcutLabel('quickActions');
    const label = sc ? `${t('qaTitle')} (${sc})` : t('qaTitle');
    if (btn.getAttribute('aria-label') !== label) {
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
  }

  // ── the title bar: today's usage at a glance ───────────────────────────
  let todayData: NativeTodayReply | null = null;
  let todayAsk = { at: 0, busy: false, failed: false };
  /** A run finished since the last reading: today's figures moved. */
  let todayStale = false;
  const TODAY_EVERY_MS = 5 * 60_000;
  const TODAY_FRESH_MS = 60_000;
  /** A reading that failed (ZeroG restarting, say) is tried again sooner. */
  const TODAY_RETRY_MS = 30_000;
  function askToday(force = false): void {
    if (todayAsk.busy) return;
    if (!force && Date.now() - todayAsk.at < (todayAsk.failed ? TODAY_RETRY_MS : TODAY_EVERY_MS)) return;
    const ask = { at: Date.now(), busy: true, failed: false };
    todayAsk = ask;
    todayStale = false;
    rpc<NativeTodayReply>('today', {}, 30_000)
      .then((r) => {
        if (todayAsk !== ask) return;
        todayData = r;
      })
      .catch(() => {
        ask.failed = true;
      })
      .finally(() => {
        ask.busy = false;
        schedule();
        // An open card shows the new reading in place.
        if (pop?.owner === 'today') {
          const p = pop;
          p.el.replaceChildren();
          todayCard(p.el);
          place(p.el, p.anchor, p.prefer);
        }
      });
  }
  const todayTokens = (d: NativeTodayReply) => used(d.today);
  function renderToday(): void {
    const bar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    let btn = document.querySelector('[data-zg="today"]') as HTMLElement | null;
    if (!cfg.features.todayUsage || !bar) {
      btn?.remove();
      return;
    }
    askToday(todayStale && Date.now() - todayAsk.at >= TODAY_FRESH_MS);
    const holder = bar.firstElementChild ?? bar;
    if (!btn || btn.parentElement !== holder) {
      btn?.remove();
      btn = mark(el('button', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }), 'today');
      btn.append(icon('chart', 14), el('span', { class: 'zg-t' }));
      hoverPop(btn, 'today', todayCard);
      const self = btn;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pop?.owner === 'today' && pop.pinned) closePop();
        else openPop(self, 'today', todayCard, { pinned: true, prefer: 'below' });
      });
    }
    // Leftmost of ZeroG's title bar buttons.
    const qa = holder.querySelector(':scope > [data-zg="qa"]');
    if (qa ? btn.nextElementSibling !== qa : btn !== holder.firstElementChild) holder.insertBefore(btn, qa ?? holder.firstChild);
    const d = todayData;
    const text = d ? (d.cost ? `≈ ${money(d.cost)}` : d.today.calls ? t('tokensTotal', { n: compact(todayTokens(d)) }) : '') : '';
    setText(btn.querySelector('.zg-t') as HTMLElement, text);
    const label = d ? `${t('todayChip')}: ${t('tokensTotal', { n: compact(todayTokens(d)) })}${d.cost ? ` · ≈ ${money(d.cost)}` : ''}` : t('todayChip');
    if (btn.getAttribute('aria-label') !== label) {
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
  }
  function todayCard(box: HTMLElement): void {
    if (Date.now() - todayAsk.at >= TODAY_FRESH_MS) askToday(true);
    head(box, t('todayTitle'), { label: t('popMore'), run: () => void openZeroG('usage?range=today') }, t('todayNote'));
    const d = todayData;
    if (!d) {
      box.appendChild(el('div', { class: 'zg-later__msg' }, todayAsk.failed ? t('loadFailed') : t('loading')));
      return;
    }
    const prompt = d.today.input + d.today.cacheRead;
    const hit = prompt > 0 ? pct(d.today.cacheRead / prompt) : '';
    // One row of three: the cost the chip shows comes first; with it, the cache hit rate moves into the Token tooltip.
    tiles(box, [
      d.cost ? { label: t('statCost'), value: `≈ ${money(d.cost)}`, title: d.partial ? `${t('statCostNote')}\n${t('todayPartial')}` : t('statCostNote') } : null,
      {
        label: t('statTokens'),
        value: compact(todayTokens(d)),
        title: tokenTitle(d.today, d.cost && hit ? `${t('statCacheHit')} ${hit}` : ''),
      },
      { label: t('statCalls'), value: num(d.today.calls) },
      !d.cost && hit ? { label: t('statCacheHit'), value: hit, title: t('cacheHitHow') } : null,
    ]);
    weekChart(box, d.days);
    // The selected model's quota, the same bars as the overview panel.
    const trigger = document.querySelector('[data-testid="agent-input-box"] [data-testid="model-selector-trigger"]');
    const sel = trigger ? quotaFor(trigger.getAttribute('aria-label') ?? trigger.textContent ?? '') : null;
    const lead = sel && sel.buckets.length ? sel : (feedData?.quota ?? []).find((g) => g.buckets.length);
    if (lead) {
      const q = el('div', { class: 'zg-todayq' });
      q.appendChild(el('div', { class: 'zg-todayq__name' }, t('quotaTitle', { name: lead.name })));
      for (const b of lead.buckets) bucketMeter(q, b);
      box.appendChild(q);
    }
  }
  const WEEK_H = 44;
  /** Tokens per day for the last 7 days, today in the accent colour; pointing at a day reads it out. */
  function weekChart(box: HTMLElement, days: NativeTodayReply['days']): void {
    if (!days.length) return;
    const wrap = el('div', { class: 'zg-week' });
    wrap.appendChild(chartHead(t('todayWeek')));
    const W = 280;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${WEEK_H}`, width: '100%', height: WEEK_H, preserveAspectRatio: 'none', class: 'zg-chart', tabindex: 0, role: 'img' });
    const top = Math.max(1, ...days.map((x) => x.tokens));
    const slotW = W / days.length;
    const bw = Math.min(22, slotW - 8);
    const cols: SVGGElement[] = [];
    days.forEach((x, i) => {
      const g = svgEl('g', { class: 'zg-col' });
      const h = x.tokens > 0 ? Math.max(2, (x.tokens / top) * WEEK_H) : 1;
      g.appendChild(svgEl('rect', { x: (i * slotW + (slotW - bw) / 2).toFixed(1), y: (WEEK_H - h).toFixed(1), width: bw.toFixed(1), height: h.toFixed(1), rx: 2, 'data-k': i === days.length - 1 ? 'today' : 'day' }));
      svg.appendChild(g);
      cols.push(g);
    });
    const names = el('div', { class: 'zg-week__days', 'aria-hidden': 'true' });
    const dayOf = (date: string) => new Date(`${date}T12:00:00`);
    days.forEach((x, i) => names.appendChild(el('span', i === days.length - 1 ? { 'data-today': '' } : {}, i === days.length - 1 ? t('todayTitle') : new Intl.DateTimeFormat(cfg.lang, { weekday: 'narrow' }).format(dayOf(x.date)))));
    const read = el('div', { class: 'zg-chart__read' });
    const total = days.reduce((n, x) => n + x.tokens, 0);
    const rest = t('todayWeekSum', { tok: compact(total), avg: compact(Math.round(total / days.length)) });
    read.textContent = rest;
    svg.setAttribute('aria-label', `${t('todayWeek')}: ${rest}`);
    wrap.append(svg, names, read);
    box.appendChild(wrap);
    let on = -1;
    const show = (i: number) => {
      if (i === on) return;
      if (on >= 0) cols[on]?.removeAttribute('data-on');
      on = i;
      if (i < 0) {
        svg.removeAttribute('data-hover');
        read.removeAttribute('data-on');
        read.textContent = rest;
        return;
      }
      cols[i]!.setAttribute('data-on', '');
      svg.setAttribute('data-hover', '');
      read.setAttribute('data-on', '');
      const x = days[i]!;
      const when = new Intl.DateTimeFormat(cfg.lang, { month: 'short', day: 'numeric', weekday: 'short' }).format(dayOf(x.date));
      read.textContent = t('todayDayRead', { d: when, tok: t('tokensTotal', { n: compact(x.tokens) }), n: num(x.calls) });
    };
    svg.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      if (r.width) show(Math.max(0, Math.min(days.length - 1, Math.floor((((ev as MouseEvent).clientX - r.left) / r.width) * days.length))));
    });
    svg.addEventListener('mouseleave', () => show(-1));
    keyWalk(svg, days.length, () => on, show);
  }

  // ── the title bar: a newer ZeroG, "update now", "later" and "skip" ────
  /** What this window already showed by itself: once per version and state while it stays open. */
  const updOffered = new Set<string>();
  /** "Update now" was clicked here: the card stays busy until ZeroG's answer shows in the feed. */
  let updAsking: { at: number; done: boolean } | null = null;
  /** "Later" or "skip" was clicked for this version: hidden here before the feed catches up. */
  let updPutOff: string | null = null;
  /** The card in the window's corner: opens by itself, stays until it is answered or closed. */
  let updDock: HTMLElement | null = null;
  /** Closes the "updated" card a while after it opened, unless the pointer is on it. */
  let updDockTimer: ReturnType<typeof setTimeout> | null = null;
  const UPD_STEPS = ['download', 'verify', 'install', 'restart'] as const;
  const UPD_STEP_KEY: Record<string, string> = { download: 'updStepDownload', verify: 'updStepVerify', install: 'updStepInstall', restart: 'updStepRestart' };
  const UPD_KIND_KEY: Record<string, string> = { added: 'updKindAdded', changed: 'updKindChanged', fixed: 'updKindFixed', security: 'updKindSecurity', removed: 'updKindRemoved' };
  /** How far the whole update is, for one bar: the download is most of the time. */
  const UPD_STAGE_AT: Record<string, number> = { verify: 0.78, install: 0.88, restart: 0.96 };
  const UPD_RING = 2 * Math.PI * 6;
  const updBusy = (u: NativeUpdate) => u.state === 'updating' || !!updAsking;
  const mb = (bytes: number) => nf({ style: 'unit', unit: 'megabyte', unitDisplay: 'short', maximumFractionDigits: bytes < 10 * 1048576 ? 1 : 0 }).format(bytes / 1048576);
  /** ZeroG's mark ("Drift Z"), as on the panel's icon: static markup, never user text. */
  function zerogMark(size: number): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 32 32');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML =
      '<defs><linearGradient id="zg-mark-bg" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1f212a"/><stop offset="1" stop-color="#0c0d11"/></linearGradient>' +
      '<linearGradient id="zg-mark-ac" x1="6" y1="2" x2="26" y2="14" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#b1b4ff"/><stop offset="1" stop-color="#6d70f5"/></linearGradient></defs>' +
      '<rect width="32" height="32" rx="8" fill="url(#zg-mark-bg)"/><rect x="0.25" y="0.25" width="31.5" height="31.5" rx="7.75" fill="none" stroke="#fff" stroke-opacity="0.1" stroke-width="0.5"/>' +
      '<g transform="matrix(0.78 0 0 0.78 3.52 3.52)"><rect x="6" y="22.9" width="20" height="4.6" rx="1.1" fill="#ecedef"/><path d="M17.41 13.05H24.41L15.19 20.85H8.19Z" fill="#ecedef"/>' +
      '<rect x="6" y="6" width="20" height="4.6" rx="1.1" fill="url(#zg-mark-ac)" transform="translate(0.4 -0.2) rotate(-8 16 8.3)"/></g>';
    return svg;
  }
  /** The corner card sits above Antigravity's input box when it would cover it. */
  function updDockPlace(box: HTMLElement): void {
    box.style.bottom = '20px';
    const input = document.querySelector('[data-testid="agent-input-box"]')?.getBoundingClientRect();
    if (!input || !input.height) return;
    const r = box.getBoundingClientRect();
    if (r.left < input.right && r.right > input.left && r.bottom > input.top && r.top < input.bottom) {
      box.style.bottom = `${Math.max(20, Math.round(innerHeight - input.top + 12))}px`;
    }
  }
  function updLabel(u: NativeUpdate): string {
    if (!updBusy(u)) return `v${u.version}`;
    return u.stage === 'download' && u.progress !== undefined && u.progress < 1 ? pct(u.progress) : t('updUpdating');
  }
  /** What makes the card look different; progress and time left are updated in place. */
  const updSig = (u: NativeUpdate) =>
    // The notes' text too: their translation can arrive after the card opened.
    [u.state, u.version, u.current, u.installable, u.error ?? '', u.stage ?? '', (u.notes ?? []).map((n) => n.text).join('\u0001'), u.noteCount ?? 0, updAsking ? 1 : 0, cfg.lang].join('|');
  /** A failure in the window's words; the technical message stays in the tooltip. */
  function updErrLine(u: NativeUpdate): string {
    const code = u.errorCode ?? '';
    if (['offline', 'timeout', 'rate_limited', 'not_found', 'http', 'bad_response', 'stalled', 'blocked_host'].includes(code)) return t('updErrNetwork');
    if (code === 'disk_space') return t('updErrDisk');
    if (['checksum', 'signature', 'bad_package', 'size_mismatch', 'too_large'].includes(code)) return t('updErrVerify');
    return (u.error ?? '').slice(0, 140);
  }
  async function updNow(): Promise<void> {
    const ask = { at: Date.now(), done: false };
    updAsking = ask;
    schedule();
    try {
      await rpc('updateNow', {}, 30_000);
      ask.done = true;
    } catch (e) {
      if (updAsking === ask) updAsking = null;
      toast(t('actionFailed', { error: errText(e) }), 'bad');
    }
    schedule();
  }
  /** "Later" (a day) or "skip this version": hidden here at once, then told to ZeroG. */
  async function updPutAway(u: NativeUpdate, op: 'updateLater' | 'updateSkip'): Promise<void> {
    updCloseAll();
    // Installed already: nothing to put off, the button stays until the restart.
    if (u.state !== 'available') return;
    updPutOff = u.version;
    schedule();
    try {
      await rpc(op, { version: u.version });
    } catch (e) {
      updPutOff = null;
      toast(t('actionFailed', { error: errText(e) }), 'bad');
      schedule();
    }
  }
  function updCloseAll(): void {
    if (pop?.owner === 'upd') closePop();
    updDockClose();
  }
  function updDockClose(): void {
    if (updDockTimer) clearTimeout(updDockTimer);
    updDockTimer = null;
    updDock?.remove();
    updDock = null;
  }
  function updDockOpen(u: NativeUpdate): void {
    if (updDock) return;
    const box = mark(el('div', { tabindex: '-1' }), 'upd-dock');
    updCard(box, u);
    box.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key !== 'Escape') return;
      e.stopPropagation();
      updDockClose();
    });
    box.addEventListener('mouseenter', () => {
      if (updDockTimer) clearTimeout(updDockTimer);
      updDockTimer = null;
    });
    ensureRoot().appendChild(box);
    updDock = box;
    updDockPlace(box);
  }
  function updButton(cls: string, text: string, run: () => void): HTMLButtonElement {
    const b = el('button', { class: cls, type: 'button' }, text);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      run();
    });
    return b;
  }
  /** The update card: in the window's corner, or under the title bar button. */
  function updCard(box: HTMLElement, u: NativeUpdate): void {
    const busy = updBusy(u);
    const done = u.state === 'updated';
    const ready = u.state === 'ready' && !busy;
    const failed = !!u.error && u.state === 'available' && !busy;
    const title = done ? t('updDone', { version: u.version }) : ready ? t('updReadyTitle', { version: u.version }) : t('notifyUpdate');
    box.setAttribute('data-sig', updSig(u));
    box.setAttribute('data-state', u.state);
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);

    const head = el('div', { class: 'zg-uc__head' });
    const badge = el('div', { class: 'zg-uc__badge', ...(done ? { 'data-tone': 'ok' } : failed ? { 'data-tone': 'bad' } : { 'data-tone': 'mark' }) });
    badge.appendChild(done || failed ? icon(done ? 'check' : 'alert', 18) : zerogMark(36));
    const titles = el('div', { class: 'zg-uc__titles' });
    titles.appendChild(el('div', { class: 'zg-uc__title' }, title));
    const sub = el('div', { class: 'zg-uc__sub' });
    if (!done) {
      const ver = el('span', { class: 'zg-uc__ver', dir: 'ltr' });
      ver.append(el('s', {}, u.current), el('span', { 'aria-hidden': 'true' }, '→'), el('b', {}, u.version));
      sub.appendChild(ver);
    }
    if (u.channel === 'beta') sub.appendChild(el('span', { class: 'zg-uc__tag' }, t('updBeta')));
    if (!done && (u.importance === 'important' || u.importance === 'critical')) {
      sub.appendChild(el('span', { class: 'zg-uc__tag', ...(u.importance === 'critical' ? { 'data-tone': 'bad' } : {}) }, t('updImportant')));
    }
    const when = ago(u.publishedAt);
    if (when) sub.appendChild(el('span', {}, t('updPublished', { when })));
    if (sub.childElementCount) titles.appendChild(sub);
    const close = el('button', { class: 'zg-uc__x', type: 'button', title: t('updClose'), 'aria-label': t('updClose') });
    close.appendChild(icon('x', 15));
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      if (box === updDock) updDockClose();
      else if (pop?.el === box) closePop();
    });
    head.append(badge, titles, close);
    box.appendChild(head);

    // What is new: each entry's lead, with what kind of change it is; the rest is one click away.
    const notes = u.notes ?? [];
    if (notes.length) {
      const list = el('ul', { class: 'zg-uc__notes' });
      for (const n of notes) {
        const li = el('li', { class: 'zg-uc__note' });
        li.append(el('span', { class: 'zg-uc__kind', 'data-kind': n.kind }, t(UPD_KIND_KEY[n.kind] ?? 'updKindChanged')), el('span', { class: 'zg-uc__text', title: n.text }, n.text));
        list.appendChild(li);
      }
      box.appendChild(list);
    }
    const more = el('div', { class: 'zg-uc__more' });
    const rest = Math.max(0, (u.noteCount ?? notes.length) - notes.length);
    if (rest) more.appendChild(el('span', {}, t('updMoreNotes', { n: rest })));
    const link = el('button', { class: 'zg-uc__link', type: 'button' });
    link.append(document.createTextNode(t('updNotes')), icon('arrow', 12));
    link.addEventListener('click', (e) => {
      e.stopPropagation();
      updCloseAll();
      void openZeroG('updates');
    });
    more.appendChild(link);
    box.appendChild(more);

    if (failed) {
      const err = el('div', { class: 'zg-uc__err', title: u.error ?? '' });
      const text = el('div');
      text.append(el('b', {}, t('updFailed')), el('span', {}, updErrLine(u)));
      err.append(icon('alert', 14), text);
      box.appendChild(err);
    }
    if (done) return;

    const foot = el('div', { class: 'zg-uc__foot' });
    if (busy) {
      // Under way: one bar for the whole update, the four steps under it.
      const prog = el('div', { class: 'zg-uc__prog' });
      const line = el('div', { class: 'zg-uc__progline', role: 'status', 'aria-live': 'polite' });
      line.append(el('span', { 'data-p': 'label' }), el('span', { 'data-p': 'eta' }));
      const bar = el('div', { class: 'zg-uc__bar' });
      bar.appendChild(el('i'));
      const steps = el('div', { class: 'zg-uc__steps' });
      const at = u.stage ? UPD_STEPS.indexOf(u.stage) : 0;
      UPD_STEPS.forEach((id, k) => {
        const step = el('div', { class: 'zg-uc__step', 'data-s': k < at ? 'done' : k === at ? 'active' : 'pending' });
        const dot = el('i');
        if (k < at) dot.appendChild(icon('check', 9));
        step.append(dot, el('span', {}, t(UPD_STEP_KEY[id]!)));
        steps.appendChild(step);
      });
      prog.append(line, bar, steps);
      foot.appendChild(prog);
      box.appendChild(foot);
      updFill(box, u);
      return;
    }
    if (ready) {
      foot.appendChild(el('div', { class: 'zg-uc__note-line' }, t('updReadyBody')));
    } else if (u.installable) {
      const trust = el('div', { class: 'zg-uc__trust' });
      if (u.signed) {
        const s = el('span', { 'data-tone': 'ok' });
        s.append(icon('shield', 13), document.createTextNode(t('updSigned')));
        trust.appendChild(s);
      }
      if (u.size) trust.appendChild(el('span', {}, mb(u.size)));
      trust.appendChild(el('span', {}, t('updNoInterrupt')));
      foot.appendChild(trust);
    } else {
      foot.appendChild(el('div', { class: 'zg-uc__note-line' }, t('updManual')));
    }
    const actions = el('div', { class: 'zg-uc__actions' });
    if (u.state === 'available') actions.appendChild(updButton('zg-uc__skip', t('updSkip'), () => void updPutAway(u, 'updateSkip')));
    actions.appendChild(
      updButton('zg-btn', t('updLater'), () => {
        if (u.state === 'available') void updPutAway(u, 'updateLater');
        else updCloseAll();
      }),
    );
    if (ready) actions.appendChild(updButton('zg-btn zg-btn--primary', t('updRestart'), () => void updNow()));
    else if (u.installable) actions.appendChild(updButton('zg-btn zg-btn--primary', failed ? t('updRetry') : t('updNow'), () => void updNow()));
    foot.appendChild(actions);
    box.appendChild(foot);
  }
  /** Progress, step text and time left, without drawing the card again. */
  function updFill(box: HTMLElement, u: NativeUpdate): void {
    const label = box.querySelector('[data-p="label"]');
    if (!label) return;
    const stage = u.stage ?? (updAsking ? 'download' : undefined);
    const downloading = stage === 'download' && u.progress !== undefined;
    const fraction = downloading ? Math.min(1, u.progress!) * 0.72 : stage ? (UPD_STAGE_AT[stage] ?? 0.04) : 0.04;
    setText(
      label,
      stage === 'verify' ? t('updVerifying') : stage === 'install' ? t('updInstalling') : stage === 'restart' ? t('updRestarting') : t('updDownloading', { pct: pct(downloading ? u.progress! : 0) }),
    );
    setText(box.querySelector('[data-p="eta"]')!, downloading && u.eta !== undefined && u.eta > 0 ? t('updEta', { time: duration(u.eta * 1000) }) : '');
    const bar = box.querySelector('.zg-uc__bar') as HTMLElement | null;
    // Before the first answer there is nothing to measure: the bar moves without a number.
    bar?.toggleAttribute('data-indet', !stage || (!downloading && stage === 'download'));
    const fill = bar?.firstElementChild as HTMLElement | null;
    if (fill) fill.style.width = bar!.hasAttribute('data-indet') ? '' : `${Math.round(fraction * 1000) / 10}%`;
  }
  /** Redraws an open card when it should look different, else only its progress. */
  function updSync(box: HTMLElement, u: NativeUpdate): void {
    if (box.getAttribute('data-sig') !== updSig(u)) {
      box.replaceChildren();
      updCard(box, u);
    } else updFill(box, u);
  }
  /** The button's icon while it updates: a ring that fills with the download, spinning before that. */
  function updRing(btn: HTMLElement, fraction: number | null): void {
    let svg = btn.querySelector('svg.zg-ring') as SVGSVGElement | null;
    if (!svg) {
      svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'zg-ring');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '14');
      svg.setAttribute('height', '14');
      svg.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 2; i++) {
        const c = document.createElementNS(SVG_NS, 'circle');
        c.setAttribute('cx', '8');
        c.setAttribute('cy', '8');
        c.setAttribute('r', '6');
        svg.appendChild(c);
      }
      (svg.lastChild as SVGCircleElement).setAttribute('stroke-dasharray', UPD_RING.toFixed(2));
      btn.querySelector('svg')?.replaceWith(svg);
    }
    svg.toggleAttribute('data-spin', fraction === null);
    (svg.lastChild as SVGCircleElement).setAttribute('stroke-dashoffset', (UPD_RING * (fraction === null ? 0.7 : 1 - fraction)).toFixed(2));
  }
  function renderUpdate(): void {
    const bar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    let btn = document.querySelector('[data-zg="upd"]') as HTMLElement | null;
    let u = feedData?.update;
    if (updAsking && ((updAsking.done && (u?.state !== 'available' || u.error)) || Date.now() - updAsking.at > 15_000)) updAsking = null;
    if (u && u.state === 'available' && u.version === updPutOff) u = undefined;
    else if (updPutOff && u?.version !== updPutOff) updPutOff = null;
    const free = !document.hidden && document.hasFocus() && !palette && !modal;
    // Just switched to a new version: the corner card says so once, with what is new; no button.
    if (u?.state === 'updated') {
      if (pop?.owner === 'upd') closePop();
      btn?.remove();
      const key = `updated:${u.version}`;
      if (!updOffered.has(key) && free) {
        updOffered.add(key);
        updDockClose();
        updDockOpen(u);
        updDockTimer = setTimeout(updDockClose, 12_000);
      } else if (updDock) updSync(updDock, u);
      return;
    }
    if (!u) {
      if (pop?.owner === 'upd') closePop();
      // The "updated" card closes on its own timer; any other card has nothing left to show.
      if (updDock && updDock.getAttribute('data-state') !== 'updated') updDockClose();
      btn?.remove();
      return;
    }
    if (updDock?.getAttribute('data-state') === 'updated') updDockClose();
    // The button, where the title bar has room for it (not on Antigravity's welcome page).
    if (bar) {
      const holder = bar.firstElementChild ?? bar;
      if (!btn || btn.parentElement !== holder) {
        btn?.remove();
        btn = mark(el('button', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }), 'upd');
        btn.append(icon('up', 14), el('span', { class: 'zg-t' }));
        const self = btn;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          // The card in the corner moves under the button; a second click closes it.
          updDockClose();
          if (pop?.owner === 'upd') {
            closePop();
            return;
          }
          openPop(
            self,
            'upd',
            (b) => {
              const cur = feedData?.update;
              if (!cur || cur.state === 'updated') return;
              b.classList.add('zg-uc-pop');
              updCard(b, cur);
            },
            { pinned: true, prefer: 'below' },
          );
        });
      }
      // Right after ZeroG's other title bar buttons (today's usage, then quick actions), so neither moves for it.
      const prev = holder.querySelector(':scope > [data-zg="qa"]') ?? holder.querySelector(':scope > [data-zg="today"]');
      if (prev ? btn.previousElementSibling !== prev : btn !== holder.firstElementChild) {
        if (prev) prev.after(btn);
        else holder.insertBefore(btn, holder.firstChild);
      }
      const busy = updBusy(u);
      btn.toggleAttribute('data-busy', busy);
      if (busy) updRing(btn, u.stage === 'download' && u.progress !== undefined ? Math.min(1, u.progress) : u.stage && u.stage !== 'download' ? 1 : null);
      else if (btn.querySelector('svg.zg-ring')) btn.querySelector('svg.zg-ring')!.replaceWith(icon('up', 14));
      setText(btn.querySelector('.zg-t') as HTMLElement, updLabel(u));
      const label = busy ? t('updUpdating') : `${t('notifyUpdate')}: ${t('notifyUpdateBody', { version: u.version })}`;
      if (btn.getAttribute('aria-label') !== label) {
        btn.setAttribute('aria-label', label);
        btn.title = label;
      }
    } else btn?.remove();
    // An open card follows the update as it goes.
    if (pop?.owner === 'upd') {
      if (!btn || pop.anchor !== btn) closePop();
      else if (pop.el.getAttribute('data-sig') !== updSig(u)) {
        const p = pop;
        p.el.replaceChildren();
        updCard(p.el, u);
        place(p.el, p.anchor, p.prefer);
      } else updFill(pop.el, u);
    }
    if (updDock) {
      updSync(updDock, u);
      updDockPlace(updDock);
    }
    // Found while you are in this window: the corner card opens by itself, once per version and
    // state (the system notification is for when you are not).
    const key = `${u.state}:${u.version}`;
    if ((u.state === 'available' || u.state === 'ready') && !updOffered.has(key) && pop?.owner !== 'upd' && !updDock && free) {
      updOffered.add(key);
      updDockOpen(u);
    }
  }

  // ── the window title: how many conversations are unread ───────────────
  /** The prefix ZeroG put on the title; only that is ever taken off again. */
  let titlePrefix = '';
  let titleObs: MutationObserver | null = null;
  let titleEl: Element | null = null;
  /** When this window wrote the title lately, for the breaker in writeTitle. */
  let titleWrites: number[] = [];
  /** Something kept undoing the count: the title is left alone until the components are configured again. */
  let titleOff = false;
  /** A count at the start of the title: another ZeroG copy's, another plugin's or Antigravity's own. */
  const TITLE_COUNT = /^\((?:\d+|99\+)\) /;
  /** A title longer than this is not a window title any more: ZeroG adds nothing to it. */
  const TITLE_MAX = 1000;
  const TITLE_BURST = 10;
  const TITLE_BURST_MS = 1000;
  /**
   * Writes the title at most TITLE_BURST times a second. Answering a title change with another one
   * takes turns forever with anything that does the same, all inside one task, and the window
   * stops painting; past the limit the count is given up instead. False when it was.
   */
  function writeTitle(text: string): boolean {
    const at = Date.now();
    titleWrites = titleWrites.filter((t) => at - t < TITLE_BURST_MS);
    if (titleWrites.length >= TITLE_BURST) {
      titleOff = true;
      fail('title', new Error('the window title kept changing back; the unread count is left out'));
      return false;
    }
    titleWrites.push(at);
    document.title = text;
    return true;
  }
  function renderTitle(): void {
    const n = cfg.features.titleUnread && !titleOff ? feedData?.unread : undefined;
    const cur = document.title;
    const bare = titlePrefix && cur.startsWith(titlePrefix) ? cur.slice(titlePrefix.length) : cur;
    // A count someone else put first stays, and ours stays out. Two writers that each add their own
    // count and take only their own off again stack counts on each other's without end.
    const yieldTitle = TITLE_COUNT.test(bare) || bare.length > TITLE_MAX;
    const want = n && n > 0 && !yieldTitle ? `(${n > 99 ? '99+' : n}) ` : '';
    titlePrefix = want;
    if (want + bare !== cur && !writeTitle(want + bare)) {
      // Given up: ours comes off once, if it is still in front.
      if (cur !== bare) document.title = bare;
      titlePrefix = '';
    }
    // Antigravity sets its title again when the conversation changes: put the count back each time.
    // Watched while there is a count to show, also while another one stands in its place.
    const node = document.querySelector('head > title');
    if (!n || n <= 0 || titleOff || !node) {
      titleObs?.disconnect();
      titleObs = null;
      titleEl = null;
      return;
    }
    if (titleEl !== node || !titleObs) {
      titleObs?.disconnect();
      titleEl = node;
      titleObs = new MutationObserver(() => safe('title', renderTitle));
      titleObs.observe(node, { childList: true, characterData: true, subtree: true });
    }
  }
  /** Antigravity's own loading dots step aside on rows that have ZeroG's comet. */
  function applyQuiet(): void {
    document.documentElement.toggleAttribute('data-zg-quiet', !!(cfg.features.rowGlow && cfg.effects?.hideSpinner !== false));
  }

  // ── prompts: templates and past prompts into the input box ────────────
  interface PromptLite {
    id: string;
    title: string;
    body: string;
    favorite: boolean;
    project?: string;
    variables: string[];
  }
  interface PromptPick {
    templates: PromptLite[];
    history: Array<{ text: string; title: string; count: number }>;
    indexOff?: boolean;
  }
  const PROMPT_VAR = /\{\{\s*([^{}\n]{1,40}?)\s*\}\}/g;
  function fillText(body: string, values: Record<string, string | undefined>): string {
    return body.replace(PROMPT_VAR, (whole, raw: string) => {
      const v = values[raw.trim()];
      return v !== undefined && v.trim() !== '' ? v : whole;
    });
  }
  function autoValues(): Record<string, string | undefined> {
    const conv = currentConv();
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return { project: conv?.workspace?.name, branch: conv?.git && !('error' in conv.git) ? conv.git.branch : undefined, date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` };
  }
  const varLabel = (name: string) => (name === 'project' ? t('varProject') : name === 'branch' ? t('varBranch') : name === 'date' ? t('varDate') : name);
  const firstLine = (text: string) => text.split('\n').find((l) => l.trim())?.trim() ?? '';
  function promptItems(p: PromptPick | null): PaletteItem[] {
    if (!p) return [];
    const items: PaletteItem[] = p.templates.map((tpl) => ({
      group: t('palPrompts'),
      label: tpl.title,
      detail: firstLine(fillText(tpl.body, autoValues())),
      icon: tpl.favorite ? 'star' : 'book',
      ...(tpl.project ? { hint: t('palThisProject') } : {}),
      run: () => usePrompt(tpl),
    }));
    for (const h of p.history) items.push({ group: t('palHistory'), label: firstLine(h.text), detail: h.title, icon: 'history', ...(h.count > 1 ? { hint: t('histTimes', { n: num(h.count) }) } : {}), run: () => putPrompt(h.text) });
    return items;
  }
  function usePrompt(tpl: PromptLite): void {
    const auto = autoValues();
    const open = tpl.variables.filter((v) => !auto[v]);
    if (open.length) fillDialog(tpl, auto, open);
    else void putPrompt(fillText(tpl.body, auto), tpl.id);
  }
  async function putPrompt(text: string, id?: string, inline = false): Promise<void> {
    const r = await insertText(text, inline);
    if (r !== 'ok') {
      toast(t('insertNoInput'), 'bad');
      return;
    }
    if (id) rpc('promptUsed', { id }).catch(() => {});
  }
  /** Asks for the template's own variables; the preview shows the text as it will be inserted. */
  function fillDialog(tpl: PromptLite, auto: Record<string, string | undefined>, open: string[]): void {
    modal?.remove();
    const wrap = el('div');
    const scrim = el('div', { class: 'zg-scrim' });
    const box = el('div', { class: 'zg-modal zg-fill', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('fillTitle', { name: tpl.title }) });
    const values: Record<string, string> = {};
    const preview = el('div', { class: 'zg-fill__preview' });
    const paint = () => setText(preview, fillText(tpl.body, { ...auto, ...values }));
    const fields = el('div', { class: 'zg-fill__fields' });
    const inputs: HTMLInputElement[] = [];
    const done = (insert: boolean) => {
      wrap.remove();
      modal = null;
      if (insert) void putPrompt(fillText(tpl.body, { ...auto, ...values }), tpl.id);
    };
    for (const name of open) {
      const row = el('label', { class: 'zg-fill__row' });
      const input = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off' });
      input.addEventListener('input', () => {
        values[name] = input.value;
        paint();
      });
      row.append(el('span', {}, varLabel(name)), input);
      fields.appendChild(row);
      inputs.push(input);
    }
    const ok = el('button', { class: 'zg-btn zg-btn--primary', type: 'button' }, t('fillInsert'));
    const no = el('button', { class: 'zg-btn', type: 'button' }, t('cancel'));
    ok.addEventListener('click', () => done(true));
    no.addEventListener('click', () => done(false));
    scrim.addEventListener('click', () => done(false));
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') done(false);
      else if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        // Enter moves to the next field; on the last one, or with Ctrl/⌘, it inserts.
        const at = inputs.indexOf(e.target as HTMLInputElement);
        if (e.ctrlKey || e.metaKey || at < 0 || at === inputs.length - 1) done(true);
        else inputs[at + 1]!.focus();
      }
    });
    const actions = el('div', { class: 'zg-actions' });
    actions.append(el('span', { class: 'zg-fill__hint' }, t('fillHint')), no, ok);
    box.append(el('h3', {}, t('fillTitle', { name: tpl.title })), fields, preview, actions);
    wrap.append(scrim, box);
    ensureRoot().appendChild(wrap);
    modal = wrap;
    paint();
    inputs[0]?.focus();
  }
  /**
   * Pastes the text at the end of the input box, a blank line after anything already
   * typed. Antigravity's editor takes a paste as typed text; nothing is sent.
   */
  async function insertText(text: string, inline = false): Promise<'ok' | 'no-input' | 'failed'> {
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement | null;
    if (!ed || !text.trim()) return 'no-input';
    const before = ed.innerText ?? '';
    ed.focus();
    const range = document.createRange();
    range.selectNodeContents(ed);
    range.collapse(false);
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await new Promise((r) => setTimeout(r, 30));
    const data = new DataTransfer();
    data.setData('text/plain', !before.trim() ? text : inline ? (/\s$/.test(before) ? text : ` ${text}`) : `\n\n${text}`);
    firePaste(ed, data);
    await new Promise((r) => setTimeout(r, 60));
    const now = ed.innerText ?? '';
    draft = now;
    schedule();
    const probe = text.replace(/\s+/g, ' ').trim().slice(0, 24);
    return now.replace(/\s+/g, ' ').includes(probe) ? 'ok' : 'failed';
  }

  // ── command palette ───────────────────────────────────────────────────
  function closePalette(): void {
    palette?.el.remove();
    palette = null;
  }
  function highlight(text: string, q: string): DocumentFragment {
    const frag = document.createDocumentFragment();
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const lower = text.toLowerCase();
    const ranges: [number, number][] = [];
    for (const term of terms) {
      const at = lower.indexOf(term);
      if (at >= 0) ranges.push([at, at + term.length]);
    }
    ranges.sort((a, b) => a[0] - b[0]);
    let pos = 0;
    for (const [a, b] of ranges) {
      if (a < pos) continue;
      frag.append(document.createTextNode(text.slice(pos, a)), el('mark', {}, text.slice(a, b)));
      pos = b;
    }
    frag.append(document.createTextNode(text.slice(pos)));
    return frag;
  }
  function commands(): PaletteItem[] {
    const id = currentId();
    const list: PaletteItem[] = [];
    const add = (label: string, iconName: string, run: () => void | Promise<void>, hint?: string) => list.push({ group: t('palCommands'), label, icon: iconName, run, hint });
    const newBtn = document.querySelector('[data-testid="new-conversation-button"]') as HTMLElement | null;
    if (newBtn) add(t('cmdNew'), 'message', () => newBtn.click(), cfg.mac ? '⌘N' : 'Ctrl+N');
    add(t('cmdFocus'), 'text', focusInput, shortcutLabel('focusInput'));
    add(t('cmdPrompts'), 'book', () => openPalette('prompts'));
    if (id) {
      add(t('cmdPrev'), 'text', () => jumpTurn(-1), shortcutLabel('prevTurn'));
      add(t('cmdNext'), 'text', () => jumpTurn(1), shortcutLabel('nextTurn'));
      for (const item of quickItems(id)) if (item) add(item.label, item.icon, item.run);
    }
    add(t(cfg.style.density === 'compact' ? 'cmdCompactOff' : 'cmdCompactOn'), 'text', toggleCompact, shortcutLabel('toggleCompact'));
    for (const [route, key] of [
      ['', 'cmdDashboard'],
      ['usage', 'cmdUsage'],
      ['quota', 'cmdQuota'],
      ['tasks', 'cmdTasks'],
      ['sessions', 'cmdSessions'],
      ['accounts', 'cmdAccounts'],
      ['settings?section=native', 'cmdSettings'],
    ] as const)
      add(t(key), 'open', () => openZeroG(route));
    return list;
  }
  /** Switching from the window, where it works (Windows): each account with a saved sign-in, then adding one. */
  function accountItems(): PaletteItem[] {
    const a = feedData?.accounts;
    if (!a || a.busy) return [];
    const group = t('palAccounts');
    const items: PaletteItem[] = a.others.map((o) => ({ group, label: t('palSwitchTo', { name: o.label }), detail: o.plan, icon: 'user', run: () => switchAccount(o) }));
    items.push({ group, label: t('palAddAccount'), detail: t('palAddAccountDetail'), icon: 'plus', run: () => switchAccount(null) });
    return items;
  }
  /**
   * Asks in the window's own dialog, saying what a restart interrupts, then hands the
   * switch to ZeroG: Antigravity closes and opens again signed in to the other account.
   */
  async function switchAccount(to: NativeAccountPick | null): Promise<void> {
    const check = await rpc<{ running: number }>('accountCheck', {}).catch(() => ({ running: 0 }));
    const body = [to ? t('switchBody', { name: to.label }) : t('addBody')];
    if (check.running) body.push(t('switchRunning', { n: num(check.running) }));
    if (!(await confirmBox(to ? t('switchTitle', { name: to.label }) : t('addTitle'), body, to ? t('switchOk') : t('addOk')))) return;
    const r = await rpc<{ ok: boolean; code?: string }>('switchAccount', { mode: to ? 'switch' : 'add', ...(to ? { to: to.id } : {}), force: check.running > 0 });
    if (r.ok) toast(t('switchStarted'));
    else toast(r.code === 'busy' ? t('switchBusy') : r.code === 'not_saved' ? t('switchNotSaved') : t('actionFailed', { error: r.code ?? '' }), 'bad');
  }
  function turnItems(): PaletteItem[] {
    const conv = feedData?.conversation && feedData.conversation.id === currentId() ? feedData.conversation : null;
    if (!conv) return [];
    return conv.summaries.map((s) => ({ group: t('palTurns'), label: t('turnN', { n: s.index + 1 }), detail: s.key, icon: 'message', run: () => scrollToTurn(s.index, s.key) }));
  }
  function renderPalette(
    q: string,
    remote: { sessions: Array<{ id: string; title: string; workspace?: string; running?: boolean }>; hits: Array<{ id: string; title: string; step: number; kind: string; text: string }>; indexOff?: boolean } | null,
    prompts: PromptPick | null = null,
  ): void {
    if (!palette) return;
    const ql = q.trim().toLowerCase();
    const match = (s: string) => !ql || ql.split(/\s+/).every((term) => s.toLowerCase().includes(term));
    const items: PaletteItem[] = [];
    if (palette.mode === 'prompts') {
      items.push(...promptItems(prompts));
      return paintPalette(q, items, prompts ? false : true, Boolean(prompts?.indexOff && ql));
    }
    const cmd = commands().filter((c) => match(c.label));
    const accts = accountItems().filter((c) => match(`${c.label} ${c.group} ${c.detail ?? ''}`));
    const turns = ql ? turnItems().filter((c) => match(`${c.label} ${c.detail ?? ''}`)) : [];
    if (remote) {
      for (const s of remote.sessions) items.push({ group: ql ? t('palConversations') : t('palRecent'), label: s.title, detail: s.workspace, icon: 'message', hint: s.running ? t('running') : undefined, run: () => openConversation(s.id) });
    }
    if (ql) items.unshift(...cmd.slice(0, 6), ...accts.slice(0, 4));
    else items.push(...cmd, ...accts);
    items.push(...turns.slice(0, 8));
    if (ql && prompts) items.push(...promptItems({ templates: prompts.templates.slice(0, 4), history: [] }));
    if (remote) for (const h of remote.hits) items.push({ group: t('palContent'), label: h.title, detail: h.text, icon: 'search', run: () => openConversation(h.id) });
    paintPalette(q, items, !remote, Boolean(remote?.indexOff && ql));
  }
  function paintPalette(q: string, items: PaletteItem[], loading: boolean, indexOff: boolean): void {
    if (!palette) return;
    palette.items = items;
    palette.index = Math.min(palette.index, Math.max(0, items.length - 1));
    const list = palette.list;
    const out: HTMLElement[] = [];
    let group = '';
    items.forEach((it, i) => {
      if (it.group !== group) {
        group = it.group;
        out.push(el('div', { class: 'zg-pal__group', role: 'presentation' }, group));
      }
      const row = el('div', { class: 'zg-pal__item', role: 'option', id: `zg-pal-${i}`, 'aria-selected': String(i === palette!.index) });
      row.appendChild(icon(it.icon, 14));
      const label = el('span', { class: 'zg-pal__label' });
      label.appendChild(highlight(it.label, q));
      row.appendChild(label);
      if (it.detail) {
        const d = el('span', { class: 'zg-pal__detail' });
        d.appendChild(highlight(it.detail, q));
        row.appendChild(d);
      } else row.appendChild(el('span', { class: 'zg-pal__detail' }));
      if (it.hint) row.appendChild(el('span', { class: 'zg-pal__hint' }, it.hint));
      row.addEventListener('mousemove', () => select(i));
      row.addEventListener('click', () => runItem(i));
      out.push(row);
    });
    if (!items.length) out.push(el('div', { class: 'zg-pal__empty' }, loading ? t('palLoading') : t('palEmpty')));
    list.replaceChildren(...out);
    palette.input.setAttribute('aria-activedescendant', items.length ? `zg-pal-${palette.index}` : '');
    const foot = palette.el.querySelector('.zg-pal__foot span:last-child');
    if (foot) setText(foot, indexOff ? t('palIndexOff') : '');
  }
  function select(i: number): void {
    if (!palette) return;
    palette.index = i;
    palette.list.querySelectorAll('.zg-pal__item').forEach((row) => row.setAttribute('aria-selected', String(row.id === `zg-pal-${i}`)));
    palette.input.setAttribute('aria-activedescendant', `zg-pal-${i}`);
    palette.list.querySelector(`#zg-pal-${i}`)?.scrollIntoView({ block: 'nearest' });
  }
  function runItem(i: number): void {
    const item = palette?.items[i];
    if (!item) return;
    closePalette();
    Promise.resolve()
      .then(item.run)
      .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
  }
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  function search(q: string): void {
    if (!palette) return;
    const seq = ++palette.seq;
    const mode = palette.mode;
    if (searchTimer) clearTimeout(searchTimer);
    const ask = (withHistory: boolean) =>
      rpc<PromptPick>('prompts', { q: q.trim().slice(0, 200), history: withHistory, ...(currentConv()?.workspace?.path ? { project: currentConv()!.workspace!.path } : {}) }).catch(() => ({ templates: [], history: [] }) as PromptPick);
    searchTimer = setTimeout(
      () => {
        if (mode === 'prompts') {
          void ask(true).then((p) => {
            if (palette && palette.seq === seq) renderPalette(q, null, p);
          });
          return;
        }
        const remote = rpc<{ sessions: Array<{ id: string; title: string; workspace?: string; running?: boolean }>; hits: Array<{ id: string; title: string; step: number; kind: string; text: string }>; indexOff?: boolean }>('palette', { q: q.trim().slice(0, 200) }).catch(
          () => ({ sessions: [], hits: [] }),
        );
        void Promise.all([remote, q.trim() ? ask(false) : Promise.resolve(null)]).then(([r, p]) => {
          if (palette && palette.seq === seq) renderPalette(q, r, p);
        });
      },
      q ? 140 : 0,
    );
    renderPalette(q, null);
  }
  function openPalette(mode: 'all' | 'prompts' = 'all'): void {
    if (!cfg.features.palette) return;
    if (palette && palette.mode !== mode) closePalette();
    if (palette) {
      palette.input.focus();
      palette.input.select();
      return;
    }
    closePop();
    const wrap = el('div');
    const scrim = el('div', { class: 'zg-scrim' });
    scrim.style.background = 'transparent';
    const box = el('div', { class: 'zg-pal', role: 'dialog', 'aria-label': t('palTitle') });
    const bar = el('div', { class: 'zg-pal__in' });
    const input = el('input', { type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'zg-pal-list', placeholder: t(mode === 'prompts' ? 'promptsPlaceholder' : 'palPlaceholder'), spellcheck: 'false', autocomplete: 'off' });
    bar.append(icon(mode === 'prompts' ? 'book' : 'search', 16), input);
    const list = el('div', { class: 'zg-pal__list', role: 'listbox', id: 'zg-pal-list' });
    const foot = el('div', { class: 'zg-pal__foot' });
    foot.append(el('span', {}, t('palHint')), el('span'));
    box.append(bar, list, foot);
    wrap.append(scrim, box);
    ensureRoot().appendChild(wrap);
    palette = { el: wrap, input, list, items: [], index: 0, seq: 0, mode };
    scrim.addEventListener('click', closePalette);
    input.addEventListener('input', () => {
      if (palette) palette.index = 0;
      search(input.value);
    });
    input.addEventListener('keydown', (e) => {
      if (!palette) return;
      const n = palette.items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (n) select((palette.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        runItem(palette.index);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePalette();
      }
      e.stopPropagation();
    });
    search('');
    input.focus();
  }

  // ── keyboard actions ──────────────────────────────────────────────────
  function focusInput(): void {
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"],[data-testid="agent-input-box"] [contenteditable=""]') as HTMLElement | null;
    ed?.focus();
  }
  function toggleCompact(): Promise<void> {
    return rpc('density', { value: cfg.style.density === 'compact' ? 'native' : 'compact' }).then(() => undefined);
  }
  function viewport(): HTMLElement | null {
    return document.querySelector('[data-testid="autoscroll-viewport"]');
  }
  function jumpTurn(dir: 1 | -1): void {
    const vp = viewport();
    const users = [...document.querySelectorAll('[data-testid="user-message"]')] as HTMLElement[];
    if (!vp || !users.length) return;
    const top = vp.getBoundingClientRect().top + 8;
    let target: HTMLElement | undefined;
    if (dir < 0) target = [...users].reverse().find((u) => u.getBoundingClientRect().top < top - 4);
    else target = users.find((u) => u.getBoundingClientRect().top > top + 4);
    if (!target && dir < 0) {
      (document.querySelector('[data-testid="load-older-messages-button"]') as HTMLElement | null)?.click();
      return;
    }
    target?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  async function scrollToTurn(index: number, key: string): Promise<void> {
    for (let attempt = 0; attempt < 25; attempt++) {
      const users = [...document.querySelectorAll('[data-testid="user-message"]')] as HTMLElement[];
      const hit = users.find((u) => norm(u.querySelector('[data-testid="user-message-content"]')?.textContent ?? '').slice(0, 40) === key);
      if (hit) {
        hit.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
        return;
      }
      const older = document.querySelector('[data-testid="load-older-messages-button"]') as HTMLElement | null;
      if (!older) break;
      if (attempt === 0) toast(t('loadingOlder'));
      older.click();
      await new Promise((r) => setTimeout(r, 450));
    }
    toast(t('turnNotFound', { n: index + 1 }), 'bad');
  }
  function eventCombo(e: KeyboardEvent): string | null {
    if (['Control', 'Alt', 'Shift', 'Meta', 'OS', 'AltGraph'].includes(e.key)) return null;
    const code = e.code ?? '';
    let key: string | null = null;
    if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
    else if (/^Digit\d$/.test(code)) key = code.slice(5);
    else if (/^F\d{1,2}$/.test(e.key)) key = e.key;
    else if (e.key === ' ') key = 'Space';
    else if (e.key.length > 1) key = e.key;
    else key = e.key;
    const mods: string[] = [];
    if (cfg.mac ? e.metaKey : e.ctrlKey) mods.push('Mod');
    if (cfg.mac && e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (!cfg.mac && e.metaKey) mods.push('Meta');
    return [...mods, key].join('+');
  }
  function editable(target: EventTarget | null): boolean {
    const e = target as HTMLElement | null;
    return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName));
  }
  function onKey(ev: Event): void {
    const e = ev as KeyboardEvent;
    if (e.defaultPrevented || e.isComposing || !active) return;
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && ghostText) {
      e.preventDefault();
      e.stopPropagation();
      acceptGhost();
      return;
    }
    if (e.key === 'Escape' && ghostText) {
      clearGhost();
      return;
    }
    if (e.key === 'Escape' && previewModal) {
      closePreview();
      return;
    }
    if (e.key === 'Escape' && pop?.pinned) {
      closePop();
      return;
    }
    const combo = eventCombo(e);
    if (!combo) return;
    let action: string | null = null;
    for (const [a, v] of Object.entries(cfg.shortcuts)) if (v && v === combo) action = a;
    if (!action) return;
    const inField = editable(e.target);
    if ((action === 'prevTurn' || action === 'nextTurn') && inField) return;
    const run: Record<string, () => void> = {
      palette: openPalette,
      quickActions: () => {
        const btn = document.querySelector('[data-zg="qa"]');
        if (btn) openQuick(btn);
      },
      focusInput,
      prevTurn: () => jumpTurn(-1),
      nextTurn: () => jumpTurn(1),
      toggleCompact: () => void toggleCompact().catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad')),
    };
    const fn = run[action];
    if (!fn) return;
    if (action === 'palette' && !cfg.features.palette) return;
    if (action === 'quickActions' && (!cfg.features.quickActions || !currentId())) return;
    e.preventDefault();
    e.stopPropagation();
    fn();
  }

  // ── Antigravity's own shortcuts, for conflict warnings in ZeroG ───────
  let keysAt = 0;
  function collectHostKeys(): void {
    if (Date.now() - keysAt < 30_000) return;
    keysAt = Date.now();
    const fresh: string[] = [];
    for (const k of document.querySelectorAll('.agy-shortcut-keycap, kbd')) {
      if (k.closest('[data-zg]')) continue;
      const text = norm(k.textContent ?? '');
      if (text && text.length <= 24 && !sentKeys.has(text)) {
        sentKeys.add(text);
        fresh.push(text);
      }
    }
    if (fresh.length) post({ op: 'hostKeys', keys: fresh.slice(0, 50) });
  }

  // ── which parts of Antigravity's window exist (compatibility check) ──
  let anchorsAt = 0;
  let anchorsTimer: ReturnType<typeof setTimeout> | null = null;
  function collectAnchors(): void {
    const list = cfg.anchors ?? [];
    if (anchorSeen.size >= list.length || anchorsTimer) return;
    const wait = 1000 - (Date.now() - anchorsAt);
    if (wait > 0) {
      // Something may have just appeared (a menu opening): look again once the second is up.
      anchorsTimer = setTimeout(() => {
        anchorsTimer = null;
        if (active) safe('anchors', collectAnchors);
      }, wait);
      return;
    }
    anchorsAt = Date.now();
    const fresh: string[] = [];
    for (const a of list) {
      if (anchorSeen.has(a.id)) continue;
      let found: Element | null = null;
      try {
        found = document.querySelector(a.selector);
        // Theme variables count only when every one of them has a value there.
        if (found && a.vars?.length) {
          const style = getComputedStyle(found);
          if (!a.vars.every((v) => style.getPropertyValue(v).trim())) found = null;
        }
      } catch {
        // A selector this engine rejects counts as not found.
      }
      if (found) {
        anchorSeen.add(a.id);
        fresh.push(a.id);
      }
    }
    if (fresh.length) post({ op: 'anchors', ids: fresh });
  }

  // ── lifecycle ─────────────────────────────────────────────────────────
  function fail(scope: string, error: unknown): void {
    stats.errors++;
    if (stats.errors >= TRIP_AFTER && !stats.tripped) {
      stats.tripped = `${scope}: ${errText(error)}`;
      stop();
    }
  }
  function safe(scope: string, fn: () => void): void {
    try {
      fn();
    } catch (error) {
      fail(scope, error);
    }
  }
  function render(): void {
    if (!active) return;
    const t0 = now();
    safe('route', checkRoute);
    safe('style', ensureStyle);
    safe('input', renderInput);
    safe('glow', renderGlow);
    safe('halo', renderHalo);
    safe('footer', renderFooter);
    safe('stall', renderStall);
    safe('overview', renderOverview);
    safe('subagents', renderSubagents);
    safe('ovkeep', keepOverview);
    safe('rows', renderRows);
    safe('turns', renderTurns);
    safe('msgedit', renderMessageEdits);
    safe('nsearch', renderNativeSearch);
    safe('autofold', renderAutoFold);
    safe('aithink', renderAiThinking);
    safe('aititle', renderAiTitles);
    safe('replies', renderReplies);
    safe('rail', renderRail);
    safe('menu', renderModelMenu);
    safe('quick', renderQuick);
    safe('today', renderToday);
    safe('update', renderUpdate);
    safe('title', renderTitle);
    safe('quiet', applyQuiet);
    safe('keys', collectHostKeys);
    safe('anchors', collectAnchors);
    safe('tick', tickRows);
    if (tall) safe('tall', applyTall);
    const spent = now() - t0;
    stats.renders++;
    stats.busyMs += spent;
    if (spent > stats.maxMs) stats.maxMs = spent;
  }
  function schedule(): void {
    if (scheduled || !active) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      render();
    }, 150);
  }
  const IGNORED_ROOT = ['head > title', '[data-zg]', ...(initial.ignoreRoots ?? [])].join(',');
  const isIgnored = (n: Node) => n.nodeType === 1 && (n as Element).matches(IGNORED_ROOT);
  function onMutations(records: MutationRecord[]): void {
    // Changes ZeroG or another window plugin made itself don't need another pass.
    let changed = false;
    for (const r of records) {
      const target = r.target as Element;
      if (target.nodeType === 1 && target.closest?.(IGNORED_ROOT)) continue;
      const nodes = [...r.addedNodes, ...r.removedNodes];
      if (nodes.length && nodes.every(isIgnored)) continue;
      if (target.nodeType === 1 && target.closest?.('[data-testid="autoscroll-viewport"]')) {
        stall.lastAt = Date.now();
        stall.dismissedAt = 0;
      }
      changed = true;
    }
    if (changed) schedule();
  }
  function onInput(ev: Event): void {
    const target = ev.target as HTMLElement | null;
    if (!target?.closest?.('[data-testid="agent-input-box"]')) return;
    const text = target.isContentEditable ? (target.innerText ?? '') : ((target as HTMLTextAreaElement).value ?? '');
    if (text === draft) return;
    draft = text;
    scheduleTabComplete(text);
    schedule();
  }
  function onDocClick(ev: Event): void {
    if (!pop) return;
    const target = ev.target as Node;
    if (pop.el.contains(target) || (pop.anchor.contains(target) && pop.owner !== 'file')) return;
    closePop();
  }
  function start(): void {
    if (active || stats.tripped) return;
    active = true;
    observer = new MutationObserver(onMutations);
    observer.observe(document, { subtree: true, childList: true });
    on(window, 'keydown', onKey, true);
    on(document, 'pointerdown', onTogglePointer, true);
    on(document, 'input', onInput, true);
    on(document, 'mousedown', onDocClick, true);
    on(window, 'contextmenu', onContextMenu, true);
    on(document, 'mouseover', onFileHover, true);
    on(document, 'mouseout', onFileLeave, true);
    on(window, 'paste', onPaste, true);
    on(document, 'dragover', onDragOver, true);
    on(document, 'dragleave', onDragLeave, true);
    on(document, 'drop', onDrop, true);
    on(window, 'resize', closePop);
    on(window, 'resize', closeFileBar);
    on(window, 'resize', schedule);
    on(document, 'scroll', onScroll, true);
    on(document, 'scroll', closeFileBar, true);
    on(window, 'popstate', schedule);
    on(document, 'visibilitychange', () => post({ op: 'visibility', hidden: document.hidden }));
    on(document, 'visibilitychange', updateStill);
    still = document.hidden;
    comets?.hold(still);
    routeTimer = setInterval(() => safe('route', checkRoute), 1000);
    lastPath = '';
    post({ op: 'hello', path: location.pathname, id: currentId(), hidden: document.hidden });
    lastPath = location.pathname;
    render();
  }
  function stop(): void {
    active = false;
    observer?.disconnect();
    observer = null;
    for (const [target, type, fn, capture] of listeners.splice(0)) target.removeEventListener(type, fn, capture);
    if (scheduled) clearTimeout(scheduled);
    scheduled = null;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    if (routeTimer) clearInterval(routeTimer);
    routeTimer = null;
    if (queueTimer) clearInterval(queueTimer);
    queueTimer = null;
    if (searchTimer) clearTimeout(searchTimer);
    if (toastTimer) clearTimeout(toastTimer);
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = null;
    closeFileBar();
    if (ovTimer) clearInterval(ovTimer);
    ovTimer = null;
    subData = new Map();
    subAsk = { conv: '', key: '', at: 0, busy: false };
    titleObs?.disconnect();
    titleObs = null;
    if (titlePrefix && document.title.startsWith(titlePrefix)) document.title = document.title.slice(titlePrefix.length);
    titlePrefix = '';
    document.documentElement.removeAttribute('data-zg-quiet');
    document.documentElement.removeAttribute('data-zg-ov-pin');
    try {
      for (const e of document.querySelectorAll('[data-zg-folded]')) e.removeAttribute('data-zg-folded');
    } catch {
      // ignore
    }
    todayData = null;
    todayAsk = { at: 0, busy: false, failed: false };
    ovKeep = { id: null, open: false, docked: false, seenAt: 0, since: 0, reopen: false };
    haloObs?.disconnect();
    haloObs = null;
    haloShell = null;
    callsCache = null;
    if (anchorsTimer) clearTimeout(anchorsTimer);
    anchorsTimer = null;
    if (railFrame) cancelAnimationFrame(railFrame);
    railFrame = 0;
    if (orb?.frame) cancelAnimationFrame(orb.frame);
    orb = null;
    for (const e of document.querySelectorAll('[data-zg="glow"],[data-zg="rowglow"]')) comets?.drop(e as HTMLElement);
    railUsers = [];
    pop = null;
    palette = null;
    modal = null;
    closePreview();
    clearDropOverlay();
    clearGhost();
    try {
      for (const elSpan of document.querySelectorAll('[data-zg-title-orig]')) {
        const orig = elSpan.getAttribute('data-zg-title-orig');
        if (orig) elSpan.textContent = orig;
        elSpan.removeAttribute('data-zg-title-orig');
      }
    } catch {
      // ignore
    }
    try {
      for (const e of document.querySelectorAll('[data-zg]')) e.remove();
      for (const e of document.querySelectorAll('[data-zg-tall]')) e.removeAttribute('data-zg-tall');
      for (const e of document.querySelectorAll('[data-zg-rwrap]')) e.removeAttribute('data-zg-rwrap');
    } catch {
      // best effort: cleanup never throws into the host
    }
    root = null;
    for (const [, p] of pending) {
      clearTimeout(p.timer);
      p.reject(new Error('stopped'));
    }
    pending.clear();
  }

  const api: EnhanceApi = {
    version: initial.version,
    configure(next: EnhanceConfig) {
      cfg = next;
      // Configured again (a setting changed, ZeroG restarted): the title count gets a new chance.
      titleOff = false;
      titleWrites = [];
      if (!active) start();
      else {
        // A restarted ZeroG does not know where this window is yet.
        post({ op: 'hello', path: location.pathname, id: currentId(), hidden: document.hidden });
        // Turned-off components disappear on the next pass; force one now.
        for (const e of document.querySelectorAll('[data-zg-chip],[data-zg="footer"],[data-zg="turn"]')) e.removeAttribute('data-sig');
        for (const e of document.querySelectorAll('[data-zg="input"],[data-zg="input-r"]')) e.removeAttribute('data-sig');
        render();
      }
    },
    feed(next: NativeFeed) {
      // A conversation that stopped running while you were elsewhere is marked until you open it.
      const here = currentId();
      for (const id of Object.keys(feedData?.rows ?? {})) if (!next.rows[id] && id !== here) unread.set(id, Date.now());
      if (Object.keys(feedData?.rows ?? {}).some((id) => !next.rows[id])) todayStale = true;
      for (const id of Object.keys(next.rows)) unread.delete(id);
      feedData = next;
      const curConv = next.conversation;
      if (curConv && curConv.id === currentId()) {
        if (curConv.stepCount !== stall.lastSteps) {
          stall.convId = curConv.id;
          stall.lastSteps = curConv.stepCount;
          stall.lastAt = Date.now();
          stall.dismissedAt = 0;
        }
      }
      stats.feedAt = next.at;
      // A binding that just appeared can now take queued messages.
      if (queue.length) post({ op: 'ping' });
      schedule();
    },
    insert(text: string) {
      return insertText(String(text ?? ''));
    },
    notify(list: SystemNotice[]) {
      return showNotices(Array.isArray(list) ? list : []);
    },
    reply(id: number, ok: boolean, data: unknown) {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      clearTimeout(p.timer);
      if (ok) p.resolve(data);
      else p.reject(new Error(typeof data === 'string' ? data : 'failed'));
    },
    dispose() {
      stop();
      comets?.dispose();
      try {
        document.querySelector('style[data-zg="style"]')?.remove();
      } catch {
        // ignore
      }
      if (g.__zerogEnhance === api) delete g.__zerogEnhance;
    },
    stats() {
      stats.active = active;
      const ours = [...document.querySelectorAll('[data-zg]')];
      stats.mounted = [...new Set(ours.map((e) => e.getAttribute('data-zg') ?? ''))].filter(Boolean).sort();
      // Outermost ZeroG elements plus everything inside them: what a leak would make grow.
      const nodes = ours.filter((e) => !e.parentElement?.closest('[data-zg]')).reduce((n, e) => n + 1 + e.getElementsByTagName('*').length, 0);
      const motion = comets?.stats();
      return { ...stats, mounted: [...stats.mounted], anchors: [...anchorSeen].sort(), nodes, ...(motion ? { fx: { frames: motion.frames, ms: motion.ms } } : {}) };
    },
  };
  g.__zerogEnhance = api;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => start(), { once: true });
  else start();
  return api.stats();
}

export type { NativeConversationFeed };
