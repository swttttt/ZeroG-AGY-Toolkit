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
 * binding that exists only in this world. The build bundles this module and
 * everything it imports into one function (scripts/lib.mjs,
 * bundleEnhanceRuntime), so parts can live in modules of their own
 * (./enhance/): they may import other modules, but nothing that needs Node.js,
 * and no state of their own — every call of `nativeEnhance` starts afresh.
 */
import type {
  ContextRunway,
  NativeAccountPick,
  NativeCallsReply,
  NativeConversationFeed,
  NativeFeed,
  NativeGitBranchesReply,
  NativeQuotaGroup,
  NativeRowState,
  NativeSubagentStats,
  NativeSubagentsReply,
  NativeTaskFeed,
  NativeTodayReply,
  NativeTurnSummary,
  NativeUpdate,
  SystemNotice,
  ToolKind,
} from '../shared/api.js';
import type { CometEngine, EffectLevel, EffectPalette } from '../shared/comet.js';
import { HOST_TEXT_GUARDS } from '../host/contract.js';
import { chartHead, createCharts, keyWalk, legend } from './enhance/charts.js';
import { el, icon, mark, reducedMotion, setText, svgEl } from './enhance/dom.js';
import { createFormat } from './enhance/format.js';
import { KIND_KEY, KIND_ORDER, SVG_NS } from './enhance/icons.js';
import { enhanceCss } from './enhance/styles.js';
import { createCompat } from './enhance/compat.js';
import type { EnhanceCtx, Feature, Part, Region } from './enhance/feature.js';
import { createTitle } from './enhance/title.js';
import { MAX_PARTED_CHARS, PART_CHARS, splitMessage, type WindowRequest } from './enhance/wire.js';
import type { EnhanceApi, EnhanceConfig, EnhanceStats } from './enhance/types.js';

export type { EnhanceApi, EnhanceConfig, EnhanceFeatures, EnhanceStats, EnhanceStyle } from './enhance/types.js';

/**
 * `cometFactory` is shared/comet's createCometEngine; the bundle passes it in (tests that call
 * this directly leave it out and get no canvas effects).
 */
export function nativeEnhance(initial: EnhanceConfig, cometFactory?: () => CometEngine): EnhanceStats {
  const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
  const existing = g.__zerogEnhance;
  if (existing && existing.version === initial.version) {
    existing.configure(initial);
    return existing.stats();
  }
  existing?.dispose();

  /** A part that fails this often within ERROR_WINDOW_MS switches itself off until the settings change. */
  const TRIP_AFTER = 10;
  const ERROR_WINDOW_MS = 60_000;

  let cfg: EnhanceConfig = initial;
  let feedData: NativeFeed | null = null;
  /** Conversations that finished in the background and have not been opened since. */
  const unread = new Map<string, number>();
  let active = false;
  let observer: MutationObserver | null = null;
  let scheduled: ReturnType<typeof setTimeout> | null = null;
  /** The frame a scheduled pass waits for, and the timer that runs it if no frame comes. */
  let frame = 0;
  let frameTimer: ReturnType<typeof setTimeout> | null = null;
  /** Regions that changed since the last pass; null when the next pass looks at everything. */
  let dirty: Set<Region> | null = new Set();
  /** Lookups of the pass under way (see hostOne); null between passes. */
  let look: {
    one: Map<string, Element | null>;
    all: Map<string, Element[]>;
    css: Map<Element, Partial<Record<CssProp, string>>>;
    box: Map<HTMLElement, { w: number; h: number; cw: number; ch: number; bottom: number }>;
    overflow?: boolean;
    turns?: { conv: NativeConversationFeed; users: readonly Element[]; map: Map<Element, NativeTurnSummary> };
  } | null = null;
  /** What the input bar's chips were last built from. */
  let inputSig = '';
  /** Recent errors of each part, and the parts switched off after too many. */
  const errorsAt = new Map<string, number[]>();
  const partOff = new Map<string, string>();
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let routeTimer: ReturnType<typeof setInterval> | null = null;
  let lastPath = '';
  let draft = '';
  let tall = false;
  /** Input-bar data changed while one of its popovers was open. */
  let stale = false;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let nextId = 0;
  /** Messages waiting for the binding: the message and the request it carries. */
  const queue: Array<[string, number]> = [];
  let partSeq = 0;
  let queueTimer: ReturnType<typeof setInterval> | null = null;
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
  /** Search boxes in Antigravity's dialogs that also search ZeroG's index, with what typing in one does. */
  const searchInputs = new WeakMap<EventTarget, () => void>();
  const autoToggled = new WeakSet<Element>();
  const expandedProjects = new WeakSet<Element>();
  /** Thinking blocks being translated (renderAiThinking), by the block's own element. */
  const thinkSeen = new WeakMap<Element, ThinkSeen>();
  /** Translations of thinking text, by thinkKey of the language and the text; the latest THINK_CACHE of them. */
  const thinkCache = new Map<string, string>();
  /** Thinking texts (thinkKey) being translated right now: at most THINK_MAX at a time. */
  const thinkPending = new Set<string>();
  /** Thinking texts whose translation failed or came back empty, and when to ask again. */
  const thinkRetry = new Map<string, { at: number; tries: number }>();
  /** After a failed request no thinking text is sent until then (doubles per failure in a row, reset by an answer). */
  let thinkPauseUntil = 0;
  let thinkFailures = 0;
  /** The pass that looks at blocks again once they stopped changing, and when it is due. */
  let thinkTimer: ReturnType<typeof setTimeout> | null = null;
  let thinkWakeAt = 0;
  const titleTrCache = new Map<string, string>();
  const titleTrPending = new Set<string>();
  /**
   * Titles whose translation failed or came back empty, and when to ask again: the sidebar pass runs
   * every couple of seconds while something runs, and without this a wrong key, an outage or a
   * title the model returns nothing for would be sent again on every pass, for good.
   */
  const titleTrRetry = new Map<string, { at: number; tries: number }>();
  /** After a failed request no title is sent until then (doubles per failure in a row, reset by a success). */
  let titleTrPauseUntil = 0;
  let titleTrFailures = 0;
  let cssMemo: { key: string; text: string } | null = null;
  /** When the stylesheet last moved itself to the end of <head>. */
  let styleMoves: number[] = [];
  /** Sidebar title text nodes showing a translation: the original and what was put in. */
  const titleShown = new WeakMap<Text, { orig: string; text: string }>();
  /** Title spans whose hover title ZeroG set (to the original). */
  const titleTips = new WeakSet<Element>();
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
  /** One thinking block: its text as last read, and its translation box. */
  interface ThinkSeen {
    /** thinkKey of the language and the text when last read, and since when the text has read so. */
    key: string;
    since: number;
    box: HTMLElement | null;
    /** The text whose translation the box shows; '' while it still says "translating". */
    shows: string;
    /** Its turn is over and the box shows the translation of its last text: not read again. */
    final: boolean;
  }

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // ── text and numbers (./enhance/format) ───────────────────────────────
  const fmt = createFormat(() => cfg);
  const { t, nf, num, compact, used, tokenTitle, pct, money, secs, duration, clock, resetClock, until } = fmt;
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
  function on(target: EventTarget, type: string, fn: EventListener, capture = false): void {
    target.addEventListener(type, fn, capture);
    listeners.push([target, type, fn, capture]);
  }

  // ── messaging with ZeroG ──────────────────────────────────────────────
  /** One message through the binding; a long one in parts the bridge puts back together (./enhance/wire). */
  function send(fn: (s: string) => void, data: string, request: number): void {
    if (data.length <= PART_CHARS) fn(data);
    else for (const part of splitMessage(data, ++partSeq, request)) fn(part);
  }
  function post(msg: Record<string, unknown>): void {
    postData(JSON.stringify(msg), 0);
  }
  /** `request`: the rpc the message carries, so the bridge can fail it at once when it turns the message away. */
  function postData(data: string, request: number): void {
    if (data.length > MAX_PARTED_CHARS) return;
    const fn = g[cfg.binding];
    if (typeof fn === 'function' && !queue.length) {
      try {
        send(fn as (s: string) => void, data, request);
        return;
      } catch {
        // fall through to the queue
      }
    }
    if (queue.length < 50) queue.push([data, request]);
    if (!queueTimer) {
      let tries = 0;
      queueTimer = setInterval(() => {
        const f = g[cfg.binding];
        if (typeof f === 'function') {
          while (queue.length) {
            const [data, request] = queue.shift()!;
            send(f as (s: string) => void, data, request);
          }
        }
        if (!queue.length || ++tries > 60) {
          if (queueTimer) clearInterval(queueTimer);
          queueTimer = null;
          queue.length = 0;
        }
      }, 500);
    }
  }
  /** A request to ZeroG; the bridge answers only the ones in WINDOW_REQUESTS (./enhance/wire). */
  function rpc<T = unknown>(op: WindowRequest, args: Record<string, unknown> = {}, timeoutMs = 20_000): Promise<T> {
    const id = ++nextId;
    const data = JSON.stringify({ id, op, args });
    // Past what the bridge takes even in parts: fail now, not after the timeout.
    if (data.length > MAX_PARTED_CHARS) return Promise.reject(new Error(t('tooLarge')));
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(t('timeout')));
      }, timeoutMs);
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      postData(data, id);
    });
  }
  const errText = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 160);

  // ── what a pass looks up in Antigravity's window ──────────────────────
  // During a pass the same host elements are asked for by many parts: each is looked up once, and
  // layout figures are read before any part writes (a read after a write makes the browser lay the
  // page out again, part after part). Between passes (event handlers) every lookup is fresh.
  function hostOne(sel: string): Element | null {
    if (!look) return document.querySelector(sel);
    let found = look.one.get(sel);
    if (found === undefined) look.one.set(sel, (found = document.querySelector(sel)));
    return found;
  }
  function hostAll(sel: string): readonly Element[] {
    if (!look) return [...document.querySelectorAll(sel)];
    let found = look.all.get(sel);
    if (!found) look.all.set(sel, (found = [...document.querySelectorAll(sel)]));
    return found;
  }
  const inputBox = () => hostOne('[data-testid="agent-input-box"]');
  const inputShell = () => (inputBox()?.querySelector('.surface-composer') ?? null) as HTMLElement | null;
  const viewport = () => hostOne('[data-testid="autoscroll-viewport"]') as HTMLElement | null;
  const userMessages = () => hostAll('[data-testid="user-message"]');
  const sidebarRows = () => hostAll('[data-testid="conversation-row-sidebar"][data-cascade-id]');
  type CssProp = 'display' | 'position' | 'maxHeight' | 'borderTopLeftRadius' | 'flexDirection';
  /** One computed style value, read once a pass. */
  function cssOf(e: Element, prop: CssProp): string {
    if (!look) return getComputedStyle(e)[prop];
    let known = look.css.get(e);
    if (!known) look.css.set(e, (known = {}));
    return (known[prop] ??= getComputedStyle(e)[prop]);
  }
  /** An element's box, read once a pass. */
  function boxOf(e: HTMLElement): { w: number; h: number; cw: number; ch: number; bottom: number } {
    const known = look?.box.get(e);
    if (known) return known;
    const b = { w: e.offsetWidth, h: e.offsetHeight, cw: e.clientWidth, ch: e.clientHeight, bottom: e.getBoundingClientRect().bottom };
    look?.box.set(e, b);
    return b;
  }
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
    schedule('route');
  }

  // ── stylesheet ────────────────────────────────────────────────────────
  /** The stylesheet is some 50 KB of text: built again only when the style settings change. */
  function css(): string {
    const key = JSON.stringify(cfg.style ?? null);
    if (cssMemo?.key !== key) cssMemo = { key, text: enhanceCss(cfg.style) };
    return cssMemo.text;
  }
  const STYLE_MOVES = 5;
  const STYLE_MOVES_MS = 60_000;
  function ensureStyle(): void {
    const head = document.head ?? document.documentElement;
    if (!head) return;
    let style = document.querySelector('style[data-zg="style"]');
    if (!style) {
      style = mark(el('style'), 'style');
      head.appendChild(style);
    } else if (style.parentNode !== head) {
      head.appendChild(style);
    } else if (style !== head.lastElementChild) {
      // Stay last so ZeroG's rules win ties with styles Antigravity adds later. Something else that
      // wants to be last as well would trade places with it on every change, each move a mutation
      // that asks for the next: past a few moves a minute, ZeroG stays where it is.
      const at = Date.now();
      styleMoves = styleMoves.filter((t) => at - t < STYLE_MOVES_MS);
      if (styleMoves.length < STYLE_MOVES) {
        styleMoves.push(at);
        head.appendChild(style);
      }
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
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  function toast(text: string, tone: 'ok' | 'bad' = 'ok', action?: { label: string; run: () => void }, ms?: number): void {
    // A request settled after dispose (a reinjection mid-paste) must not put a root back that nobody removes.
    if (!active) return;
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
    const input = inputBox()?.getBoundingClientRect();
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
    const rtf = fmt.rtf({ numeric: 'auto' });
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

  /** The input bar's layout reads, done before any part of the pass writes. */
  function measureInput(): void {
    const box = inputBox();
    const trigger = box?.querySelector('[data-testid="model-selector-trigger"]');
    if (!cfg.features.inputBar || !box || !trigger) return;
    inputAnchor(box, trigger);
    inputOverflows();
  }
  /** The picker sits in block wrappers: up to the one that is an item of the toolbar's flex row. */
  function inputAnchor(box: Element, trigger: Element): Element {
    let anchor: Element = trigger;
    for (let i = 0; i < 4 && anchor.parentElement && anchor.parentElement !== box; i++) {
      const d = cssOf(anchor.parentElement, 'display');
      if (d === 'flex' || d === 'inline-flex') break;
      anchor = anchor.parentElement;
    }
    return anchor;
  }
  /** Whether the draft no longer fits and the box scrolls. */
  function inputOverflows(): boolean {
    const scroller = inputScroller();
    if (!scroller) return false;
    if (look?.overflow !== undefined) return look.overflow;
    const over = scroller.scrollHeight > scroller.clientHeight + 4;
    if (look) look.overflow = over;
    return over;
  }
  function renderInput(): void {
    const box = inputBox();
    const trigger = box?.querySelector('[data-testid="model-selector-trigger"]');
    let host = document.querySelector('[data-zg="input"]') as HTMLElement | null;
    if (!cfg.features.inputBar || !box || !trigger) {
      host?.remove();
      document.querySelector('[data-zg="input-r"]')?.remove();
      inputSig = '';
      return;
    }
    const anchor = inputAnchor(box, trigger);
    if (!host || host.previousElementSibling !== anchor) {
      host?.remove();
      host = mark(el('span'), 'input');
      anchor.after(host);
      inputSig = '';
    }
    const conv = currentConv();
    // Context: a ring on the right of the footer, as in Claude; the number shows only when it matters.
    // With 上下文 in Antigravity's overview panel the ring would say it twice: there it is only a warning.
    const ctx = conv?.context;
    const rw = ctx?.runway;
    const turnsLeft = rw?.turns;
    // A few turns left says more than a percentage: the chip switches to it.
    const short = turnsLeft !== undefined && turnsLeft <= RUNWAY_CHIP_AT;
    const tone = sevTone(ctx?.severity ?? '');
    const urgent = short || tone === 'warn' || tone === 'critical';
    const label = trigger.getAttribute('aria-label') ?? trigger.textContent ?? '';
    const q = quotaFor(label);
    // Taller box: offered only once the draft no longer fits and the box scrolls,
    // and dropped again when the draft is sent or cleared.
    if (tall && !draft.trim()) {
      tall = false;
      applyTall();
    }
    const offerTall = tall || inputOverflows();
    const perm = box.querySelector('[data-testid="permissions-selector-trigger"]');
    // Everything the chips are made of: when none of it changed, nothing is built at all.
    const sig = JSON.stringify([
      cfg.lang,
      conv?.id ?? '',
      ctx ? [ctx.utilization, ctx.severity, turnsLeft ?? null, ovOn('context')] : null,
      q ? [q.name, q.buckets] : null,
      tall,
      offerTall,
      !!cfg.features.palette,
      !!(cfg.ai?.enabled && cfg.ai.promptEnhance),
    ]);
    const rnow = document.querySelector('[data-zg="input-r"]');
    if (sig === inputSig && !stale && (!rnow || rnow.previousElementSibling === perm)) return;
    const parts: HTMLElement[] = [];
    const right: HTMLElement[] = [];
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
    if (offerTall) {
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
    let rhost = rnow as HTMLElement | null;
    let done = true;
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
      done = swapChips(rhost, right, conv?.id ?? '');
    }
    if (!swapChips(host, parts, conv?.id ?? '')) done = false;
    // A swap held back under an open popover has to be tried again, same data or not.
    inputSig = done ? sig : '';
  }
  /**
   * Swaps a chip host's children only when something changed, and never under an
   * open popover of the same conversation: it refreshes once the popover closes.
   * False when it was held back.
   */
  function swapChips(host: HTMLElement, parts: HTMLElement[], convId: string): boolean {
    const sig = parts.map((p) => p.outerHTML).join('');
    if (host.getAttribute('data-sig') === sig) return true;
    if (pop && host.contains(pop.anchor) && host.getAttribute('data-conv') === convId) {
      stale = true;
      return false;
    }
    if (pop && host.contains(pop.anchor)) closePop();
    host.replaceChildren(...parts);
    host.setAttribute('data-sig', sig);
    host.setAttribute('data-conv', convId);
    return true;
  }
  /** The box that scrolls a long draft: the editable itself or its nearest ancestor with a max height. */
  function inputScroller(): HTMLElement | null {
    const ed = (inputBox()?.querySelector('[contenteditable="true"],[contenteditable=""]') ?? null) as HTMLElement | null;
    for (let e: HTMLElement | null = ed; e && e !== document.body; e = e.parentElement) {
      if (cssOf(e, 'maxHeight') !== 'none') return e;
    }
    return ed;
  }
  function applyTall(): void {
    for (const e of document.querySelectorAll('[data-zg-tall]')) if (!tall || !e.closest('[data-testid="agent-input-box"]')) e.removeAttribute('data-zg-tall');
    if (tall) inputScroller()?.setAttribute('data-zg-tall', '');
  }

  // ── footer: workspace, git, turns, tokens, cost, time ─────────────────
  function positionedAncestor(box: HTMLElement): HTMLElement | null {
    const bottom = boxOf(box).bottom;
    for (let e = box.parentElement; e && e !== document.body; e = e.parentElement) {
      if (cssOf(e, 'position') === 'static') continue;
      return Math.abs(boxOf(e).bottom - bottom) < 4 ? e : null;
    }
    return null;
  }
  function measureFooter(): void {
    const box = inputBox() as HTMLElement | null;
    if (box && (cfg.features.footer || cfg.features.runGlow)) positionedAncestor(box);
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
        if (document.hidden) return;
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
    const chat = viewport();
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
    const box = inputBox() as HTMLElement | null;
    const conv = currentConv();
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
    const box = inputBox() as HTMLElement | null;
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
  /**
   * Expanded thinking blocks get their translation below them. A block is translated once its text
   * is final: its turn is over, or the text has not changed for THINK_SETTLE_MS (a block whose turn
   * still runs is read again, and a text that grew after all is translated again). At most THINK_MAX
   * requests are out at a time, so opening a long conversation does not send one per block at
   * once; the others wait their turn. Translations are kept by a hash of the text, so the same
   * thinking seen again (the conversation opened again, a block rebuilt) costs no request.
   */
  const THINK_SETTLE_MS = 1000;
  const THINK_MAX = 3;
  const THINK_CACHE = 200;
  /** The language and a 53-bit hash of the text (cyrb53), with its length: a short key for a long text. */
  function thinkKey(lang: string, text: string): string {
    let h1 = 0xdeadbeef ^ text.length;
    let h2 = 0x41c6ce57 ^ text.length;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return `${lang}:${text.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
  }
  /** A thinking block's own text, without the translation ZeroG put into it. */
  function thinkText(node: Element, host: Element, isDetails: boolean): string {
    const parts: string[] = [];
    if (isDetails) {
      for (const c of node.children) if (c.tagName !== 'SUMMARY' && !c.hasAttribute('data-zg')) parts.push(c.textContent ?? '');
    } else {
      for (const c of host.childNodes) if (c.nodeType !== Node.ELEMENT_NODE || !(c as Element).hasAttribute('data-zg')) parts.push(c.textContent ?? '');
    }
    return norm(parts.join('\n'));
  }
  /** The block's box, last in its body: "translating" until `text` (with its key) comes. */
  function showThink(seen: ThinkSeen, host: Element, key: string, text: string | null): void {
    let box = seen.box;
    if (!box) {
      box = seen.box = mark(el('div'), 'think-tr');
      box.append(el('div', { class: 'zg-tr__head' }, t('aiThinkTr')), el('div', { class: 'zg-t' }, t('aiThinkTranslating')));
    }
    // Text that streamed in after the box goes above it.
    if (box.parentElement !== host || box !== host.lastElementChild) host.appendChild(box);
    if (text === null) return;
    setText(box.querySelector('.zg-t')!, text);
    seen.shows = key;
  }
  /** One pass for the thinking blocks `ms` from now (an earlier one already asked for stays). */
  function wakeThink(ms: number): void {
    const due = Date.now() + ms;
    if (thinkTimer && thinkWakeAt <= due) return;
    if (thinkTimer) clearTimeout(thinkTimer);
    thinkWakeAt = due;
    thinkTimer = setTimeout(() => {
      thinkTimer = null;
      schedule('think');
    }, ms);
  }
  function askThink(seen: ThinkSeen, host: Element, key: string, text: string): void {
    thinkPending.add(key);
    /** This text waits before it is asked for again: 1 min, then 2, 4, … up to an hour. */
    const later = () => {
      const tries = (thinkRetry.get(key)?.tries ?? 0) + 1;
      thinkRetry.set(key, { at: Date.now() + Math.min(60_000 * 2 ** (tries - 1), 3_600_000), tries });
    };
    void rpc<{ translated?: string }>('aiTranslate', { text, targetLang: cfg.lang, kind: 'thinking' }, 30_000)
      .then((res) => {
        thinkFailures = 0;
        if (!res?.translated) {
          later();
          return;
        }
        thinkRetry.delete(key);
        if (thinkCache.size >= THINK_CACHE) thinkCache.delete(thinkCache.keys().next().value!);
        thinkCache.set(key, res.translated);
        // Straight into the block that asked while it still reads so; other blocks get it on the pass below.
        if (active && seen.key === key && seen.box?.parentElement === host) showThink(seen, host, key, res.translated);
      })
      .catch(() => {
        if (!active) return;
        // A request that fails (no provider, a wrong key, an outage) holds back every block: 30 s, then 1 min, 2, … up to 10.
        later();
        thinkFailures++;
        thinkPauseUntil = Date.now() + Math.min(30_000 * 2 ** (thinkFailures - 1), 600_000);
      })
      .finally(() => {
        thinkPending.delete(key);
        // The answer goes into every block with this text, and the next block waiting gets its turn.
        schedule('think');
      });
  }
  function renderAiThinking(): void {
    if (!cfg.ai?.enabled || !cfg.ai.translateThinking) return;
    const vp = viewport();
    if (!vp) return;
    const at = Date.now();
    // While the open conversation runs (or before the first feed says), its last turn may still be
    // writing; a block with a user message after it belongs to a turn that is over.
    const live = !feedData || livePhase() !== null;
    const lastUser = live ? userMessages().at(-1) : undefined;
    let wake = Number.POSITIVE_INFINITY;
    for (const node of vp.querySelectorAll('details[open], button[aria-expanded="true"]')) {
      let seen = thinkSeen.get(node);
      if (seen?.final && seen.key.startsWith(`${cfg.lang}:`) && seen.box?.isConnected) continue;
      if (node.closest('[data-zg],[data-testid="worked-for-collapsible"]')) continue;
      const isDetails = node.tagName === 'DETAILS';
      const headText = norm(hostText(isDetails ? node.querySelector('summary') : node));
      if (!THINKING_LABEL.test(headText)) continue;
      const host = isDetails ? node : node.nextElementSibling;
      if (!host) continue;
      const bodyText = thinkText(node, host, isDetails);
      if (bodyText.length < 20) continue;
      const over = !live || (!!lastUser && (node.compareDocumentPosition(lastUser) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
      const key = thinkKey(cfg.lang, bodyText);
      if (!seen) thinkSeen.set(node, (seen = { key, since: at, box: null, shows: '', final: false }));
      else if (seen.key !== key) {
        seen.key = key;
        seen.since = at;
        seen.final = false;
      }
      if (seen.box && seen.box.parentElement !== host) {
        seen.box.remove();
        seen.box = null;
        seen.shows = '';
      }
      const known = thinkCache.get(key);
      if (known !== undefined) {
        showThink(seen, host, key, known);
        seen.final = over;
        continue;
      }
      // Still being written: wait until it has stood still for a moment, or its turn is over.
      if (!over && at - seen.since < THINK_SETTLE_MS) {
        wake = Math.min(wake, seen.since + THINK_SETTLE_MS - at);
        continue;
      }
      if (thinkPending.has(key)) {
        showThink(seen, host, key, null);
        continue;
      }
      if (at < thinkPauseUntil || at < (thinkRetry.get(key)?.at ?? 0)) {
        // No translation for now: a box that still says "translating" goes (an earlier translation stays).
        if (seen.box && !seen.shows) {
          seen.box.remove();
          seen.box = null;
        }
        continue;
      }
      // All requests are out: this block's turn comes when one of them is answered (askThink).
      if (thinkPending.size >= THINK_MAX) continue;
      showThink(seen, host, key, null);
      askThink(seen, host, key, bodyText);
    }
    if (wake !== Number.POSITIVE_INFINITY) wakeThink(wake + 50);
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
  /**
   * The title's own text node. React keeps hold of it and writes a renamed title into it, so the
   * translation goes into that node (nodeValue) instead of a new one from textContent: a node
   * swapped in behind React's back is one React never updates again.
   */
  function titleText(span: Element): Text | null {
    const node = span.firstChild;
    return node && node === span.lastChild && node.nodeType === Node.TEXT_NODE ? (node as Text) : null;
  }
  /** The original title under a translation; a title React changed since is the new original. */
  function titleOrig(node: Text): string {
    const shown = titleShown.get(node);
    const now = node.nodeValue ?? '';
    if (shown && now === shown.text) return shown.orig;
    titleShown.delete(node);
    return now.trim();
  }
  function showTitle(span: HTMLElement, node: Text, orig: string, text: string): void {
    if (node.nodeValue !== text) node.nodeValue = text;
    span.setAttribute('data-zg-title-orig', orig);
    // The hover title shows the original; one Antigravity set itself stays.
    if (titleTips.has(span) || !span.hasAttribute('title')) {
      span.title = orig;
      titleTips.add(span);
    }
    titleShown.set(node, { orig, text });
  }
  function renderAiTitles(): void {
    if (!cfg.ai?.enabled || !cfg.ai.translateTitles) return;
    for (const span of document.querySelectorAll('[data-testid="conversation-row-sidebar"] span.truncate')) {
      const elSpan = span as HTMLElement;
      const node = titleText(elSpan);
      if (!node) continue;
      const orig = titleOrig(node);
      if (!orig || !needsTitleTranslate(orig, cfg.lang)) {
        if (elSpan.hasAttribute('data-zg-title-orig')) elSpan.removeAttribute('data-zg-title-orig');
        continue;
      }
      const key = `${cfg.lang}:${orig}`;
      const cached = titleTrCache.get(key);
      if (cached) {
        showTitle(elSpan, node, orig, cached);
        continue;
      }
      if (titleTrPending.has(key) || titleTrPending.size >= 4) continue;
      const now = Date.now();
      if (now < titleTrPauseUntil || now < (titleTrRetry.get(key)?.at ?? 0)) continue;
      titleTrPending.add(key);
      /** This title waits before it is asked for again: 1 min, then 2, 4, … up to an hour. */
      const later = () => {
        const tries = (titleTrRetry.get(key)?.tries ?? 0) + 1;
        titleTrRetry.set(key, { at: Date.now() + Math.min(60_000 * 2 ** (tries - 1), 3_600_000), tries });
      };
      void rpc<{ translated?: string }>('aiTranslate', { text: orig, targetLang: cfg.lang, kind: 'title' }, 15_000)
        .then((res) => {
          titleTrFailures = 0;
          if (!res?.translated) {
            later();
            return;
          }
          titleTrRetry.delete(key);
          titleTrCache.set(key, res.translated);
          // Only while the row still shows that title: a rename in the meantime wins.
          if (active && node.isConnected && node.parentElement === elSpan && titleOrig(node) === orig) showTitle(elSpan, node, orig, res.translated);
        })
        .catch(() => {
          // A request that fails (no provider, a wrong key, an outage) holds back every title: 30 s, then 1 min, 2, … up to 10.
          later();
          titleTrFailures++;
          titleTrPauseUntil = Date.now() + Math.min(30_000 * 2 ** (titleTrFailures - 1), 600_000);
        })
        .finally(() => {
          titleTrPending.delete(key);
        });
    }
  }
  /** Every translated title back to Antigravity's own text, in the node React knows. */
  function restoreTitles(): void {
    for (const span of document.querySelectorAll('[data-zg-title-orig]')) {
      const node = titleText(span);
      const shown = node ? titleShown.get(node) : undefined;
      if (node && shown) {
        if (node.nodeValue === shown.text) node.nodeValue = shown.orig;
        titleShown.delete(node);
      }
      if (titleTips.has(span)) span.removeAttribute('title');
      titleTips.delete(span);
      span.removeAttribute('data-zg-title-orig');
    }
  }

  /** Auto-expand thinking blocks once & auto-collapse completed MCP tool cards once. */
  function renderAutoFold(): void {
    if (cfg.features.autoExpandThinking) {
      const vp = viewport();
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
  /** The input box's outline and the running light around it: one look at the box for both. */
  function measureShell(): void {
    const shell = inputShell();
    if (!shell || !(cfg.features.runGlow || cfg.features.quotaHalo)) return;
    if (cssOf(shell, 'position') === 'static') return;
    if (cfg.features.quotaHalo) {
      boxOf(shell);
      cssOf(shell, 'borderTopLeftRadius');
    }
  }
  function renderGlow(): void {
    const shell = inputShell();
    const ph = cfg.features.runGlow && comets ? livePhase() : null;
    const usable = !!shell && !!ph && cssOf(shell, 'position') !== 'static';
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
    const shell = inputShell();
    const trigger = inputBox()?.querySelector('[data-testid="model-selector-trigger"]');
    const q = cfg.features.quotaHalo && shell && trigger ? quotaFor(trigger.getAttribute('aria-label') ?? trigger.textContent ?? '') : null;
    const usable = !!shell && !!q && q.buckets.length > 0 && cssOf(shell, 'position') !== 'static';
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
      haloObs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => schedule('input')) : null;
      haloObs?.observe(shell);
    }
    if (!h) {
      h = mark(el('span', { 'aria-hidden': 'true' }), 'halo');
      shell.prepend(h);
    }
    // While the agent works the running light has the edge to itself.
    h.toggleAttribute('data-quiet', !!(cfg.features.runGlow && comets && livePhase()));
    const rings = haloRings(q);
    const { w, h: hh } = boxOf(shell);
    const shares = rings.map((b) => Math.max(0, Math.min(1, b.remaining)));
    const geo = `${w}x${hh}r${cssOf(shell, 'borderTopLeftRadius')}n${rings.length}`;
    if (h.getAttribute('data-geo') !== geo) {
      h.setAttribute('data-geo', geo);
      if (w < 8 || hh < 8) {
        h.replaceChildren();
        return;
      }
      const radius = Math.max(0, Math.min(parseFloat(cssOf(shell, 'borderTopLeftRadius')) || 0, w / 2, hh / 2));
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
  /** Rows with a comet need their position: read for all of them before the pass writes. */
  function measureRows(): void {
    if (!comets || !cfg.features.rowGlow) return;
    const lit = feedData?.rows ?? {};
    for (const row of sidebarRows()) {
      const live = lit[(row.getAttribute('data-cascade-id') ?? '').toLowerCase()];
      if (live && (live.state === 'running' || live.state === 'waiting')) cssOf(row, 'position');
    }
  }
  function renderRows(): void {
    const rows = sidebarRows();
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
      if (!comets || !live || (live.state !== 'running' && live.state !== 'waiting') || cssOf(row, 'position') === 'static') {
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
      // The clocks change every second, so they are not part of the signature: the buttons are
      // built again only when the list itself changes, and keep their hover tooltip, focus and a
      // click in progress while the time ticks (updated in place below).
      const sig = `${activeEntries.length}|${items.map((x) => `${x.id}:${x.st.state}:${x.title}`).join('\n')}`;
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
      const buttons = activeBox.querySelectorAll('.zg-ag__item');
      items.forEach(({ lbl }, i) => {
        const btn = buttons[i];
        if (!btn) return;
        if (btn.getAttribute('title') !== lbl.title) btn.setAttribute('title', lbl.title);
        const meta = btn.querySelector('.zg-ag__meta');
        if (meta) setText(meta, lbl.text);
      });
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
        // Hidden: nobody sees the clocks; the pass when the window shows brings them up to date.
        if (document.hidden) return;
        if (!partOff.has('rows')) safe('rows', renderRows);
        if (!partOff.has('stall')) safe('stall', renderStall);
      }, 1000);
    if (!live && tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  /** The user messages on the page matched to ZeroG's turns by their text, newest first (older ones load in pages). */
  /**
   * A user message's first 40 characters, whitespace collapsed (norm), as the turn summaries key
   * them. Every pass that matches turns asks for every message on the page, and a pasted log can be
   * megabytes: only the first text of the message is read, never all of it (textContent copies the
   * whole). Read afresh each time, so a message Antigravity edits or draws again gets its new key.
   */
  function turnKey(user: Element): string {
    const content = user.querySelector('[data-testid="user-message-content"]');
    if (!content) return '';
    // Collapsed like norm, but a trailing space stays: the next text may follow it.
    let head = '';
    // The text nodes in document order, as textContent joins them.
    let n: Node | null = content.firstChild;
    while (n) {
      if (n.nodeType === 3) {
        const data = (n as Text).data;
        for (let at = 0; at < data.length; at += 400) {
          head = (head + data.slice(at, at + 400)).replace(/\s+/g, ' ').trimStart();
          // Past 40 characters, nothing that follows changes the first 40.
          if (head.length > 40) return head.slice(0, 40);
        }
      }
      if (n.firstChild) n = n.firstChild;
      else {
        while (n && n !== content && !n.nextSibling) n = n.parentNode;
        n = n && n !== content ? n.nextSibling : null;
      }
    }
    return head.trimEnd();
  }
  /** Turn summaries by user message; asked for by the turn labels and the rail, worked out once a pass. */
  function matchTurns(conv: NativeConversationFeed, users: readonly Element[]): Map<Element, NativeTurnSummary> {
    const memo = look?.turns;
    if (memo && memo.conv === conv && memo.users.length === users.length && memo.users.every((u, i) => u === users[i])) return memo.map;
    const map = matchTurnsNow(conv, users);
    if (look) look.turns = { conv, users, map };
    return map;
  }
  function matchTurnsNow(conv: NativeConversationFeed, users: readonly Element[]): Map<Element, NativeTurnSummary> {
    const byIndex = new Map<Element, NativeTurnSummary>();
    let si = conv.summaries.length - 1;
    for (let ui = users.length - 1; ui >= 0 && si >= 0; ui--) {
      const text = turnKey(users[ui]!);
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
    const usable = !!host && cssOf(host, 'position') !== 'static';
    if (!cfg.features.turnRail || !conv || conv.summaries.length < RAIL_MIN_TURNS || !vp || !usable || boxOf(vp).ch < RAIL_MIN_HEIGHT) {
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
    const vb = boxOf(vp);
    const height = `${vb.ch - 16}px`;
    const right = `${Math.max(0, vb.w - vb.cw) + RAIL_SCROLLBAR_ROOM}px`;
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
    const users = userMessages();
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
    const conv = currentConv();
    const worked = [...document.querySelectorAll('[data-testid="worked-for-collapsible"]')];
    if (!cfg.features.turnSummary || !conv || !conv.summaries.length) {
      for (const w of worked) w.querySelector('[data-zg="turn"]')?.remove();
      return;
    }
    const users = userMessages();
    const byIndex = matchTurns(conv, users);
    const seen = new Set<Element>();
    // Both lists are in document order: the owner only ever moves forward.
    let ui = -1;
    for (const w of worked) {
      // The turn this row belongs to: the last user message before it.
      while (ui + 1 < users.length && users[ui + 1]!.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING) ui++;
      const owner = ui >= 0 ? users[ui]! : null;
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
  const { cacheChart, speedChart } = createCharts(fmt);

  // ── a line under each finished reply: model, tokens, cache, cost ──────
  /**
   * Antigravity numbers every agent message with its step (data-step-index); ZeroG's turns carry
   * the same numbers, so each turn's line goes under its last message without matching text.
   */
  function isHorizontalFlex(node: Element): boolean {
    const display = cssOf(node, 'display');
    return (display === 'flex' || display === 'inline-flex') && !cssOf(node, 'flexDirection').startsWith('column');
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
  /** Where each step block's line goes, worked out once per block: finding it takes computed styles. */
  const replyMounts = new WeakMap<Element, { target: Element; wrap: boolean }>();
  /** The lines this pass writes, found by its reads (measureReplies); null when there are none to show. */
  let replyPlan: { conv: NativeConversationFeed; lines: Array<{ s: NativeTurnSummary; target: Element; wrap: boolean }> } | null = null;
  function mountOf(host: Element): { target: Element; wrap: boolean } {
    const known = replyMounts.get(host);
    if (known && (known.target === host || (known.target.isConnected && host.contains(known.target)))) return known;
    const mount = replyMount(host);
    replyMounts.set(host, mount);
    return mount;
  }
  function measureReplies(): void {
    replyPlan = null;
    const conv = currentConv();
    if (!cfg.features.replyStats || !conv || !conv.summaries.some((s) => s.usage)) return;
    // Each step's outermost block by its number, once: a turn's line goes under the last block in its range.
    const byStep = new Map<number, Element>();
    for (const e of document.querySelectorAll('[data-step-index]')) {
      if (e.closest('[data-zg]')) continue;
      const n = Number(e.getAttribute('data-step-index'));
      if (!Number.isInteger(n) || n < 0 || byStep.has(n)) continue;
      // The outermost element of a step: an inner one with the same number would split the line off.
      if (e.parentElement?.closest(`[data-step-index="${n}"]`)) continue;
      byStep.set(n, e);
    }
    const steps = [...byStep.keys()].sort((a, b) => a - b);
    const busy = conv.state === 'running' || conv.state === 'waiting';
    const last = conv.summaries[conv.summaries.length - 1];
    const lines: Array<{ s: NativeTurnSummary; target: Element; wrap: boolean }> = [];
    for (const s of conv.summaries) {
      // The turn still running gets its line once it is done: its figures change with every call.
      if (!s.usage || (busy && s === last)) continue;
      // The highest step number at or below the turn's last step.
      let lo = 0;
      let hi = steps.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (steps[mid]! <= s.endStep) lo = mid + 1;
        else hi = mid;
      }
      const n = steps[lo - 1];
      if (n === undefined || n < s.step) continue;
      lines.push({ s, ...mountOf(byStep.get(n)!) });
    }
    replyPlan = { conv, lines };
  }
  function renderReplies(): void {
    const plan = replyPlan;
    replyPlan = null;
    const lines = [...document.querySelectorAll('[data-zg="reply"]')];
    if (!plan) {
      for (const l of lines) l.remove();
      for (const e of document.querySelectorAll('[data-zg-rwrap]')) e.removeAttribute('data-zg-rwrap');
      return;
    }
    const { conv } = plan;
    const keep = new Set<Element>();
    const wrapped = new Set<Element>();
    for (const { s, target, wrap } of plan.lines) {
      const u = s.usage!;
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
    const conv = currentConv();
    const rel = relativeTo(file.path, conv?.workspace?.path);
    const windows = /^([a-zA-Z]:\\|\\\\)/.test(file.path);
    const name = fileBaseName(file.path);
    const ref = `${rel ?? file.path}${file.line ? `:${file.line}` : ''}`;
    const revealLabel = t(windows ? 'fileRevealWin' : cfg.mac ? 'fileRevealMac' : 'fileRevealLinux');
    const doOpen = async () => {
      const r = await rpc<{ ok: boolean; code?: string; revealed?: boolean }>('openFile', { path: file.path });
      if (!r.ok) toast(t('fileMissing'), 'bad');
      // A program, script or shortcut is shown in its folder rather than run: say so.
      else if (r.revealed) toast(t('fileShownInstead'));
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
  /**
   * A file's bytes as base64, read and encoded by the browser itself: built a character at a time in
   * script, a file of a few megabytes held up Antigravity's window while it was pasted.
   */
  function base64Of(file: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        // data:[type];base64,…: an empty file may come back as no more than "data:".
        const url = typeof reader.result === 'string' ? reader.result : '';
        const comma = url.indexOf(',');
        resolve(comma < 0 ? '' : url.slice(comma + 1));
      };
      reader.onerror = () => reject(reader.error ?? new Error('the file could not be read'));
      reader.readAsDataURL(file);
    });
  }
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
        void base64Of(file)
          .then((contentBase64) => rpc<{ ok: boolean; path?: string; rel?: string }>('pasteFile', { id, name: file.name, contentBase64 }, 30_000))
          .then(async (r) => {
            if (!r.ok || !r.path) return;
            const ref = `@${r.rel ?? r.path}`;
            await pasteInto(ed, `${ref} `, at);
            toast(t('fileRefInserted', { name: file.name }), 'ok', { label: t('pasteUndo'), run: () => void rpc('pasteUndo', { path: r.path }).catch(() => {}) });
          })
          .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
      } else if (id) {
        // The paste was already taken over: a file past ZeroG's limit has to say so, not vanish.
        toast(t('actionFailed', { error: `${file.name}: ${t('tooLarge')}` }), 'bad');
      }
    }
    return true;
  }
  function onPaste(ev: Event): void {
    const e = ev as ClipboardEvent;
    // Only the user's own paste: one a script in the page made up never becomes a file in the workspace.
    if (!ev.isTrusted || !cfg.features.pasteToFile || ownPaste || pasting) return;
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
    const users = userMessages();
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
          const turn = curConv ? matchTurns(curConv, [...userMessages()]).get(msg) : undefined;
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
      if (searchInputs.has(input)) continue;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let seq = 0;
      const runSearch = () => {
        if (!active) return;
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
      // Typing reaches it through onInput: nothing here holds on to a dialog once Antigravity drops it.
      searchInputs.set(input, () => {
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
    // Only what the user dropped: a drop a script in the page made up saves no file and opens no folder.
    if (!ev.isTrusted) return;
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
    days.forEach((x, i) => names.appendChild(el('span', i === days.length - 1 ? { 'data-today': '' } : {}, i === days.length - 1 ? t('todayTitle') : fmt.df({ weekday: 'narrow' }).format(dayOf(x.date)))));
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
      const when = fmt.df({ month: 'short', day: 'numeric', weekday: 'short' }).format(dayOf(x.date));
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
    const input = inputBox()?.getBoundingClientRect();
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
    const conv = currentConv();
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
  function jumpTurn(dir: 1 | -1): void {
    const vp = viewport();
    const users = [...userMessages()] as HTMLElement[];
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
      const users = [...userMessages()] as HTMLElement[];
      const hit = users.find((u) => turnKey(u) === key);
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

  // ── lifecycle ─────────────────────────────────────────────────────────
  /**
   * A part that keeps failing (a host change it cannot follow) switches off on its own and takes
   * its elements with it; the rest go on. Errors count only for a while, so an occasional one never
   * adds up, and a settings change gives every part a new chance (configure).
   */
  function fail(scope: string, error: unknown): void {
    stats.errors++;
    const at = Date.now();
    const recent = (errorsAt.get(scope) ?? []).filter((t) => at - t < ERROR_WINDOW_MS);
    recent.push(at);
    errorsAt.set(scope, recent);
    if (recent.length < TRIP_AFTER || partOff.has(scope)) return;
    partOff.set(scope, errText(error));
    stats.tripped = [...partOff].map(([name, why]) => `${name}: ${why}`).join('; ');
    const part = PARTS.find((p) => p.name === scope);
    try {
      part?.off?.();
    } catch {
      // switching off never throws into the host
    }
  }
  function safe(scope: string, fn: () => void): void {
    try {
      fn();
    } catch (error) {
      fail(scope, error);
    }
  }
  /** Removes a part's own elements, comets let go first. */
  function removeOwn(sel: string): () => void {
    return () => {
      for (const e of document.querySelectorAll(sel)) {
        comets?.drop(e as HTMLElement);
        e.remove();
      }
    };
  }
  /**
   * The parts of a pass, in the order they run, with the regions of Antigravity's window whose
   * changes they follow ('*': every pass). A reply streaming into the conversation asks for the
   * conversation's parts only; the sidebar, the input bar and the title bar wait for their own
   * changes, a feed, or a new route.
   */
  /** Features in modules of their own (./enhance): what the components share with them. */
  const ctx: EnhanceCtx = { cfg: () => cfg, feed: () => feedData, active: () => active, post, safe };
  const titleCount = createTitle(ctx);
  const compat = createCompat(ctx);
  const FEATURES: Feature[] = [titleCount, compat];
  const PARTS: Part[] = [
    { name: 'route', on: ['*'], run: checkRoute, hidden: true },
    { name: 'style', on: ['*'], run: ensureStyle },
    { name: 'input', on: ['input', 'overview', 'feed', 'route'], measure: measureInput, run: renderInput, off: removeOwn('[data-zg="input"],[data-zg="input-r"]') },
    { name: 'glow', on: ['input', 'feed', 'route'], measure: measureShell, run: renderGlow, off: removeOwn('[data-zg="glow"]') },
    { name: 'halo', on: ['input', 'feed', 'route'], measure: measureShell, run: renderHalo, off: removeOwn('[data-zg="halo"]') },
    { name: 'footer', on: ['input', 'feed', 'route'], measure: measureFooter, run: renderFooter, off: removeOwn('[data-zg="footer"]') },
    { name: 'stall', on: ['conversation', 'feed', 'route'], run: renderStall, off: removeOwn('[data-zg="stall"]') },
    { name: 'overview', on: ['overview', 'titlebar', 'feed', 'route'], run: renderOverview },
    { name: 'subagents', on: ['overview', 'feed', 'route'], run: renderSubagents, off: removeOwn('[data-zg="ov-sub"]') },
    { name: 'ovkeep', on: ['overview', 'titlebar', 'feed', 'route'], run: keepOverview },
    { name: 'rows', on: ['sidebar', 'feed', 'route'], measure: measureRows, run: renderRows, off: removeOwn('[data-zg="row"],[data-zg="row-date"],[data-zg="rowglow"],[data-zg="group"],[data-zg="active-group"],[data-zg="proj-more"]') },
    { name: 'turns', on: ['conversation', 'feed', 'route'], run: renderTurns, off: removeOwn('[data-zg="turn"]') },
    { name: 'msgedit', on: ['conversation', 'route'], run: renderMessageEdits, off: removeOwn('[data-zg="msg-edit"]') },
    { name: 'nsearch', on: ['menus'], run: renderNativeSearch, off: removeOwn('[data-zg="native-search"]') },
    { name: 'autofold', on: ['conversation'], run: renderAutoFold },
    // 'feed': a run that ends makes its last thinking final.
    { name: 'aithink', on: ['conversation', 'feed', 'think'], run: renderAiThinking, off: removeOwn('[data-zg="think-tr"]') },
    { name: 'aititle', on: ['sidebar', 'feed'], run: renderAiTitles, off: restoreTitles },
    { name: 'replies', on: ['conversation', 'feed', 'route'], measure: measureReplies, run: renderReplies, off: removeOwn('[data-zg="reply"]') },
    { name: 'rail', on: ['conversation', 'feed', 'route'], run: renderRail, off: removeOwn('[data-zg="rail"]') },
    { name: 'menu', on: ['menus'], run: renderModelMenu, off: removeOwn('[data-zg="mq"]') },
    { name: 'quick', on: ['titlebar', 'feed', 'route'], run: renderQuick, off: removeOwn('[data-zg="qa"]') },
    { name: 'today', on: ['titlebar', 'sidebar', 'feed', 'route'], run: renderToday, off: removeOwn('[data-zg="today"]') },
    { name: 'update', on: ['titlebar', 'sidebar', 'feed'], run: renderUpdate, off: removeOwn('[data-zg="upd"],[data-zg="upd-dock"]') },
    ...titleCount.parts,
    { name: 'quiet', on: ['*'], run: applyQuiet },
    ...compat.parts,
    { name: 'tick', on: ['sidebar', 'feed', 'route'], run: tickRows },
    { name: 'tall', on: ['input'], run: () => tall && applyTall() },
  ];
  /**
   * One pass over the parts. `regions`: only parts that follow one of them (a full pass without).
   * While the window is hidden only the title is kept; everything else catches up when it shows.
   */
  function render(regions?: ReadonlySet<Region> | null): void {
    if (!active) return;
    const t0 = now();
    const hidden = document.hidden;
    const due = PARTS.filter((p) => !partOff.has(p.name) && (!hidden || p.hidden) && (!regions || p.on.some((r) => r === '*' || regions.has(r))));
    look = { one: new Map(), all: new Map(), css: new Map(), box: new Map() };
    try {
      // Every layout read first, then the writes: no part makes the browser lay the page out for the next.
      // A part whose reads failed sits this pass out: one error, not two.
      const failed = new Set<Part>();
      for (const p of due) {
        if (!p.measure) continue;
        try {
          p.measure();
        } catch (error) {
          failed.add(p);
          fail(p.name, error);
        }
      }
      for (const p of due) if (!failed.has(p) && !partOff.has(p.name)) safe(p.name, p.run);
    } finally {
      look = null;
    }
    const spent = now() - t0;
    stats.renders++;
    stats.busyMs += spent;
    if (spent > stats.maxMs) stats.maxMs = spent;
  }
  /** Asks for a pass over the parts that follow `region` ('page': all of them), on the next frame. */
  function schedule(region: Region = 'page'): void {
    if (!active) return;
    if (region === 'page') dirty = null;
    else dirty?.add(region);
    if (scheduled || frame || frameTimer) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      // A hidden window gets no frames: its pass (the title only) runs straight away.
      if (document.hidden || typeof requestAnimationFrame !== 'function') {
        runScheduled();
        return;
      }
      frame = requestAnimationFrame(runScheduled);
      // A window that is shown but gets no frames (covered, throttled) still gets its pass.
      frameTimer = setTimeout(runScheduled, 250);
    }, 150);
  }
  function runScheduled(): void {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (frameTimer) clearTimeout(frameTimer);
    frameTimer = null;
    const regions = dirty;
    const hidden = document.hidden;
    dirty = new Set();
    render(regions);
    // What a hidden window left out is looked at in full once it shows (onVisible).
    if (hidden) dirty = null;
  }
  function onVisible(): void {
    if (document.hidden || !active) return;
    if (scheduled) clearTimeout(scheduled);
    scheduled = null;
    // Back in view: one full look, whatever changed meanwhile.
    dirty = null;
    runScheduled();
  }
  const IGNORED_ROOT = ['head > title', '[data-zg]', ...(initial.ignoreRoots ?? [])].join(',');
  const isIgnored = (n: Node) => n.nodeType === 1 && (n as Element).matches(IGNORED_ROOT);
  /** Where in Antigravity's window a change happened; 'page' when it is none of the known regions. */
  const REGIONS: Array<[string, Region]> = [
    ['[data-testid="autoscroll-viewport"]', 'conversation'],
    ['[data-testid="agent-input-box"]', 'input'],
    ['[data-testid="conversation-row-sidebar"]', 'sidebar'],
    ['[data-testid="overview-panel"]', 'overview'],
    ['[data-testid="pane-titlebar-toolbar"]', 'titlebar'],
    ['[data-testid="model-selector-panel"],[role="dialog"],[role="menu"],[role="listbox"]', 'menus'],
  ];
  const ANY_REGION = REGIONS.map(([sel]) => sel).join(',');
  /** The window's own regions: menus and dialogs float over it. */
  const APP_REGION = REGIONS.filter(([, region]) => region !== 'menus')
    .map(([sel]) => sel)
    .join(',');
  /**
   * Antigravity's terminals (as the host contract names them for the translation, which leaves them
   * alone as well) and code editors: they redraw themselves all the time, a line of output or a
   * scrolled line at a time, and hold nothing a part reads.
   */
  const QUIET = [...HOST_TEXT_GUARDS.filter((s) => s.includes('terminal')), '.xterm', '.monaco-editor', '.cm-editor'].join(',');
  /** Children of <body> that hold Antigravity's own window (one of its regions was found in them once). */
  const appLayers = new WeakSet<Element>();
  /** The one region an element that came or went is, or holds; 'page' when it holds several. */
  function regionIn(n: Element): Region | null {
    if (!n.matches(ANY_REGION) && !n.querySelector(ANY_REGION)) return null;
    let found: Region | null = null;
    for (const [sel, region] of REGIONS) {
      if (!n.matches(sel) && !n.querySelector(sel)) continue;
      if (found) return 'page';
      found = region;
    }
    return found;
  }
  /**
   * Whether `target` is <body> itself or in a layer of its own over the window: a child of <body>
   * that holds none of the window's own regions (a tooltip, a hover card, a popover, a menu).
   * `layers` remembers the answer for the rest of one batch of changes.
   */
  function inOverlay(target: Element, layers: Map<Element, boolean>): boolean {
    const body = document.body;
    if (!body) return false;
    if (target === body) return true;
    let layer = target;
    while (layer.parentElement && layer.parentElement !== body) layer = layer.parentElement;
    if (layer.parentElement !== body || appLayers.has(layer)) return false;
    let over = layers.get(layer);
    if (over === undefined) {
      over = !layer.querySelector(APP_REGION);
      if (!over) appLayers.add(layer);
      layers.set(layer, over);
    }
    return over;
  }
  /**
   * Where in Antigravity's window a change happened: a region; 'page' when there is no telling
   * (every part looks); null when no part has anything to do with it.
   */
  function regionOf(target: Element, nodes: readonly Node[], layers: Map<Element, boolean>): Region | null {
    for (const [sel, region] of REGIONS) {
      const at = target.closest(sel);
      if (!at) continue;
      // A terminal or an editor inside the region redrawing itself. Not in the input box: that may
      // well be an editor itself.
      if (region !== 'input') for (let e: Element | null = target; e && e !== at; e = e.parentElement) if (e.matches(QUIET)) return null;
      return region;
    }
    if (target.closest(QUIET)) return null;
    // A pass over every part is due anyway.
    if (dirty === null) return 'page';
    // By what came or went: rows in the sidebar's list, a menu or a dialog opening, the overview
    // pane. Everything in one region, or no telling.
    let found: Region | null = null;
    let plain = false;
    for (const n of nodes) {
      if (isIgnored(n)) continue;
      const region = n.nodeType === 1 ? regionIn(n as Element) : null;
      if (region === 'page' || (region && found && region !== found)) return 'page';
      if (region) found = region;
      else plain = true;
    }
    if (found && !plain) return found;
    // Over the window: only what follows menus and dialogs looks.
    if ((!found || found === 'menus') && inOverlay(target, layers)) return 'menus';
    return 'page';
  }
  const CONVERSATION = REGIONS[0]![0];
  function onMutations(records: MutationRecord[]): void {
    const layers = new Map<Element, boolean>();
    // Changes ZeroG or another window plugin made itself don't need another pass.
    for (const r of records) {
      const target = r.target as Element;
      if (target.nodeType !== 1) {
        schedule('page');
        continue;
      }
      if (target.closest?.(IGNORED_ROOT)) continue;
      const nodes = [...r.addedNodes, ...r.removedNodes];
      if (nodes.length && nodes.every(isIgnored)) continue;
      const region = regionOf(target, nodes, layers);
      // A terminal's output in the conversation asks for no pass, but it is activity all the same.
      if (region === 'conversation' || (region === null && target.closest(CONVERSATION))) {
        stall.lastAt = Date.now();
        stall.dismissedAt = 0;
      }
      if (region) schedule(region);
    }
  }
  function onInput(ev: Event): void {
    const target = ev.target as HTMLElement | null;
    const search = target && searchInputs.get(target);
    if (search) {
      search();
      return;
    }
    if (!target?.closest?.('[data-testid="agent-input-box"]')) return;
    const text = target.isContentEditable ? (target.innerText ?? '') : ((target as HTMLTextAreaElement).value ?? '');
    if (text === draft) return;
    draft = text;
    scheduleTabComplete(text);
    // Only what follows the input box: typing must not run every part of the window each keystroke.
    schedule('input');
  }
  function onDocClick(ev: Event): void {
    if (!pop) return;
    const target = ev.target as Node;
    if (pop.el.contains(target) || (pop.anchor.contains(target) && pop.owner !== 'file')) return;
    closePop();
  }
  function start(): void {
    if (active) return;
    active = true;
    dirty = new Set();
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
    on(window, 'resize', () => schedule());
    on(document, 'scroll', onScroll, true);
    on(document, 'scroll', closeFileBar, true);
    on(window, 'popstate', () => schedule('route'));
    on(document, 'visibilitychange', () => post({ op: 'visibility', hidden: document.hidden }));
    on(document, 'visibilitychange', updateStill);
    on(document, 'visibilitychange', onVisible);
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
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (frameTimer) clearTimeout(frameTimer);
    frameTimer = null;
    inputSig = '';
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
    if (thinkTimer) clearTimeout(thinkTimer);
    thinkTimer = null;
    subData = new Map();
    subAsk = { conv: '', key: '', at: 0, busy: false };
    for (const f of FEATURES) {
      try {
        f.dispose();
      } catch {
        // cleanup never throws into the host
      }
    }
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
    if (railFrame) cancelAnimationFrame(railFrame);
    railFrame = 0;
    if (orb?.frame) cancelAnimationFrame(orb.frame);
    orb = null;
    for (const e of document.querySelectorAll('[data-zg="glow"],[data-zg="rowglow"]')) comets?.drop(e as HTMLElement);
    railUsers = [];
    replyPlan = null;
    pop = null;
    palette = null;
    modal = null;
    closePreview();
    clearDropOverlay();
    clearGhost();
    try {
      restoreTitles();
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
      // Configured again (a setting changed, ZeroG restarted): the title count and every part
      // switched off after errors get a new chance.
      for (const f of FEATURES) f.rearm?.();
      errorsAt.clear();
      partOff.clear();
      stats.tripped = null;
      inputSig = '';
      // A fixed key or another provider: titles and thinking that failed are asked for again.
      titleTrRetry.clear();
      titleTrPauseUntil = 0;
      titleTrFailures = 0;
      thinkRetry.clear();
      thinkPauseUntil = 0;
      thinkFailures = 0;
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
      schedule('feed');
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
      return { ...stats, mounted: [...stats.mounted], anchors: compat.seen(), nodes, off: [...partOff.keys()], ...(motion ? { fx: { frames: motion.frames, ms: motion.ms } } : {}) };
    },
  };
  g.__zerogEnhance = api;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => start(), { once: true });
  else start();
  return api.stats();
}

export type { NativeConversationFeed };
