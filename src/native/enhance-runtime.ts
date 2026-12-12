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
 *
 * This file is the core: the settings and the feed, messages to ZeroG, what a
 * pass looks up in the window, popovers, toasts and dialogs, the passes and
 * their scheduling, and start and stop. Each feature is a `createX(ctx)` in
 * ./enhance/<feature>.ts that keeps its state in its own closure and hands
 * back its parts and a `dispose()` (./enhance/feature.ts); stop runs every
 * feature's dispose, so a feature's cleanup sits next to what it cleans up.
 */
import type { NativeConversationFeed, NativeFeed, NativeTurnSummary, SystemNotice } from '../shared/api.js';
import type { CometEngine } from '../shared/comet.js';
import { HOST_TEXT_GUARDS } from '../host/contract.js';
import { el, icon, mark, setText } from './enhance/dom.js';
import { createFormat } from './enhance/format.js';
import { enhanceCss } from './enhance/styles.js';
import type { Box, CssProp, EnhanceCtx, Feature, LivePhase, Look, MenuItem, Meter, Part, Pop, Prefer, Region } from './enhance/feature.js';
import { MAX_PARTED_CHARS, PART_CHARS, splitMessage, type WindowRequest } from './enhance/wire.js';
import type { EnhanceApi, EnhanceConfig, EnhanceStats } from './enhance/types.js';
// The features, one module each.
import { createAiThinking } from './enhance/ai-thinking.js';
import { createAiTitles } from './enhance/ai-titles.js';
import { createAutoFold } from './enhance/autofold.js';
import { createCalls } from './enhance/calls.js';
import { createCompat } from './enhance/compat.js';
import { createContextView } from './enhance/context.js';
import { createDrop } from './enhance/drop.js';
import { createFiles, fileBaseName } from './enhance/files.js';
import { createFooter } from './enhance/footer.js';
import { createGhost } from './enhance/ghost.js';
import { createHalo } from './enhance/halo.js';
import { createInput } from './enhance/input.js';
import { createKeys } from './enhance/keys.js';
import { createMessageEdit } from './enhance/message-edit.js';
import { createModelMenu } from './enhance/model-menu.js';
import { createNativeSearch } from './enhance/native-search.js';
import { createNotices } from './enhance/notices.js';
import { createOverview } from './enhance/overview.js';
import { createOverviewKeep } from './enhance/overview-keep.js';
import { createPalette } from './enhance/palette.js';
import { createPaste } from './enhance/paste.js';
import { createPrompts } from './enhance/prompts.js';
import { createQuick } from './enhance/quick.js';
import { createQuota } from './enhance/quota.js';
import { createRail } from './enhance/rail.js';
import { createReplies } from './enhance/replies.js';
import { createRows } from './enhance/rows.js';
import { createSubagents } from './enhance/subagents.js';
import { createTitle } from './enhance/title.js';
import { createToday } from './enhance/today.js';
import { createTurns, matchTurnsNow } from './enhance/turns.js';
import { createUpdate } from './enhance/update.js';
import { createVisuals } from './enhance/visuals.js';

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
  let active = false;
  let observer: MutationObserver | null = null;
  let scheduled: ReturnType<typeof setTimeout> | null = null;
  /** The frame a scheduled pass waits for, and the timer that runs it if no frame comes. */
  let frame = 0;
  let frameTimer: ReturnType<typeof setTimeout> | null = null;
  /** Regions that changed since the last pass; null when the next pass looks at everything. */
  let dirty: Set<Region> | null = new Set();
  /** Lookups of the pass under way (see hostOne); null between passes. */
  let look: Look | null = null;
  /** Recent errors of each part, and the parts switched off after too many. */
  const errorsAt = new Map<string, number[]>();
  const partOff = new Map<string, string>();
  let routeTimer: ReturnType<typeof setInterval> | null = null;
  let lastPath = '';
  let draft = '';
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
  let pop: Pop | null = null;
  /** A hover card closes a moment after the pointer leaves, so the pointer can move onto it. */
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  let modal: HTMLElement | null = null;
  let previewModal: HTMLElement | null = null;
  let cssMemo: { key: string; text: string } | null = null;
  /** When the stylesheet last moved itself to the end of <head>. */
  let styleMoves: number[] = [];
  const comets: CometEngine | null = typeof cometFactory === 'function' ? cometFactory() : null;
  const stats: EnhanceStats = { version: initial.version, active: false, renders: 0, busyMs: 0, maxMs: 0, errors: 0, tripped: null, startedAt: Date.now(), feedAt: null, mounted: [], anchors: [] };

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // ── text and numbers (./enhance/format) ───────────────────────────────
  const fmt = createFormat(() => cfg);
  const { t, num } = fmt;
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
  /** One computed style value, read once a pass. */
  function cssOf(e: Element, prop: CssProp): string {
    if (!look) return getComputedStyle(e)[prop];
    let known = look.css.get(e);
    if (!known) look.css.set(e, (known = {}));
    return (known[prop] ??= getComputedStyle(e)[prop]);
  }
  /** An element's box, read once a pass. */
  function boxOf(e: HTMLElement): Box {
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
  /** The open conversation's live state, from the feed only: nothing is guessed. */
  function livePhase(): LivePhase | null {
    const id = currentId();
    if (!id) return null;
    const r = feedData?.rows?.[id];
    if (r && (r.state === 'running' || r.state === 'waiting')) return { state: r.state, ...(r.current?.kind ? { kind: r.current.kind } : {}), ...(r.current?.target ? { target: r.current.target } : {}) };
    const c = feedData?.conversation;
    if (c && c.id === id && (c.state === 'running' || c.state === 'waiting')) return { state: c.state };
    return null;
  }
  /** Turn summaries by user message; asked for by the turn labels and the rail, worked out once a pass. */
  function matchTurns(conv: NativeConversationFeed, users: readonly Element[]): Map<Element, NativeTurnSummary> {
    const memo = look?.turns;
    if (memo && memo.conv === conv && memo.users.length === users.length && memo.users.every((u, i) => u === users[i])) return memo.map;
    const map = matchTurnsNow(conv, users);
    if (look) look.turns = { conv, users, map };
    return map;
  }
  function currentConv(): NativeConversationFeed | null {
    return feedData?.conversation && feedData.conversation.id === currentId() ? feedData.conversation : null;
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
  function place(box: HTMLElement, anchor: Element, prefer: Prefer): void {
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
  function openPop(anchor: Element, owner: string, build: (box: HTMLElement) => void, opts: { pinned?: boolean; prefer?: Prefer; menu?: boolean } = {}): void {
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
  function meter(box: HTMLElement, m: Meter): void {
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
    palette.close();
    const link = document.querySelector(`[data-testid="conversation-row-sidebar"][data-cascade-id="${id}"] a`) as HTMLElement | null;
    if (link) {
      link.click();
      return;
    }
    history.pushState(history.state, '', `/c/${id}`);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }

  // ── file preview: spreadsheets, documents and pages, on ZeroG's own sheet ──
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
          if (res.truncated) bodyEl.prepend(el('p', { class: 'zg-ctx__meta' }, t('previewTruncated')));
        }
      })
      .catch((err) => {
        if (bg.isConnected) bodyEl.replaceChildren(el('p', { class: 'zg-bad' }, errText(err)));
      });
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
  /** What the features (./enhance) get from the core: the state they read, and the shared pieces. */
  const ctx: EnhanceCtx = {
    cfg: () => cfg,
    setCfg: (next) => {
      cfg = next;
    },
    feed: () => feedData,
    active: () => active,
    post,
    rpc,
    errText,
    safe,
    fail,
    isOff: (name) => partOff.has(name),
    schedule,
    render,
    removeOwn,
    fmt,
    comets,
    draft: () => draft,
    setDraft: (text) => {
      draft = text;
    },
    look: () => look,
    inputBox,
    inputShell,
    viewport,
    userMessages,
    sidebarRows,
    cssOf,
    boxOf,
    currentId,
    currentConv,
    livePhase,
    matchTurns,
    hostText,
    hostAttr,
    ensureRoot,
    pop: () => pop,
    openPop,
    closePop,
    place,
    hoverPop,
    head,
    meter,
    tiles,
    fillMenu,
    stale: () => stale,
    markStale: () => {
      stale = true;
    },
    toast,
    confirmBox,
    copy,
    modal: () => modal,
    setModal: (e) => {
      modal = e;
    },
    openZeroG,
    openConversation,
  };
  // Features in modules of their own (./enhance), each owning its state, its parts and its cleanup.
  // What one needs from another is handed over here; the palette, made last, is reached through
  // arrows that are only called once the window is running.
  const titleCount = createTitle(ctx);
  const compat = createCompat(ctx);
  const visuals = createVisuals(ctx);
  const calls = createCalls(ctx);
  const quota = createQuota(ctx);
  const contextView = createContextView(ctx);
  const paste = createPaste(ctx);
  const prompts = createPrompts(ctx, paste);
  const turns = createTurns(ctx);
  const quick = createQuick(ctx);
  const ghost = createGhost(ctx, paste);
  const input = createInput(ctx, { quotaFor: quota.quotaFor, quotaPop: quota.quotaPop, contextPop: contextView.contextPop, pasteInto: paste.pasteInto, putPrompt: prompts.putPrompt, openPalette: (mode) => palette.open(mode) });
  const halo = createHalo(ctx, { quotaFor: quota.quotaFor, measureShell: visuals.measureShell });
  const footer = createFooter(ctx, { phaseView: visuals.phaseView, stopOrb: visuals.stopOrb, later: calls.later, callsFor: calls.callsFor, speedChart: calls.speedChart });
  const overview = createOverview(ctx, contextView);
  const subagents = createSubagents(ctx);
  const overviewKeep = createOverviewKeep(ctx);
  const rows = createRows(ctx, { still: visuals.still, fx: visuals.fx, themeKey: visuals.themeKey, renderStall: footer.renderStall });
  const messageEdit = createMessageEdit(ctx, prompts);
  const nativeSearch = createNativeSearch(ctx);
  const autoFold = createAutoFold(ctx);
  const aiThinking = createAiThinking(ctx);
  const aiTitles = createAiTitles(ctx);
  const replies = createReplies(ctx, calls);
  const rail = createRail(ctx, turns);
  const modelMenu = createModelMenu(ctx, quota);
  const today = createToday(ctx, quota);
  const update = createUpdate(ctx, { paletteOpen: () => palette.isOpen() });
  const files = createFiles(ctx, { putPrompt: prompts.putPrompt, openPreviewModal, paletteOpen: () => palette.isOpen() });
  const drop = createDrop(ctx, paste);
  const keys = createKeys(ctx, { ghost, previewOpen: () => !!previewModal, closePreview, openPalette: (mode) => palette.open(mode), openQuick: quick.openQuick });
  const palette = createPalette(ctx, {
    focusInput: keys.focusInput,
    jumpTurn: keys.jumpTurn,
    toggleCompact: keys.toggleCompact,
    shortcutLabel: quick.shortcutLabel,
    quickItems: quick.quickItems,
    switchAccount: quota.switchAccount,
    scrollToTurn: turns.scrollToTurn,
    promptItems: prompts.promptItems,
  });
  const showNotices = createNotices(ctx, quota);
  /** Every feature, roughly in pass order: their hooks run and their cleanups go in this order. */
  const FEATURES: Feature[] = [
    input,
    visuals,
    halo,
    footer,
    overview,
    subagents,
    overviewKeep,
    rows,
    turns,
    messageEdit,
    nativeSearch,
    autoFold,
    aiThinking,
    aiTitles,
    replies,
    rail,
    modelMenu,
    quick,
    today,
    update,
    titleCount,
    compat,
    calls,
    files,
    paste,
    drop,
    ghost,
    prompts,
    keys,
    palette,
  ];
  /** The core's own parts. */
  const OWN: Part[] = [
    { name: 'route', on: ['*'], run: checkRoute, hidden: true },
    { name: 'style', on: ['*'], run: ensureStyle },
  ];
  /**
   * The parts of a pass, in the order they run, by name (a part left out runs last), with the regions
   * of Antigravity's window whose changes they follow ('*': every pass). A reply streaming into the
   * conversation asks for the conversation's parts only; the sidebar, the input bar and the title bar
   * wait for their own changes, a feed, or a new route.
   */
  const ORDER = ['route', 'style', 'input', 'glow', 'halo', 'footer', 'stall', 'overview', 'subagents', 'ovkeep', 'rows', 'turns', 'msgedit', 'nsearch', 'autofold', 'aithink', 'aititle', 'replies', 'rail', 'menu', 'quick', 'today', 'update', 'title', 'quiet', 'keys', 'anchors', 'tick', 'tall'];
  const ALL_PARTS = [...OWN, ...FEATURES.flatMap((f) => f.parts)];
  const PARTS: Part[] = [...ORDER.flatMap((name) => ALL_PARTS.filter((p) => p.name === name)), ...ALL_PARTS.filter((p) => !ORDER.includes(p.name))];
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
        footer.touch();
      }
      if (region) schedule(region);
    }
  }
  function onInput(ev: Event): void {
    const target = ev.target as HTMLElement | null;
    if (target && nativeSearch.typed(target)) return;
    if (!target?.closest?.('[data-testid="agent-input-box"]')) return;
    const text = target.isContentEditable ? (target.innerText ?? '') : ((target as HTMLTextAreaElement).value ?? '');
    if (text === draft) return;
    draft = text;
    ghost.scheduleTabComplete(text);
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
    // Switching a preset can reuse the same trigger and row, changing only the model attributes.
    observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-model-label', 'data-model-base'] });
    on(window, 'keydown', keys.onKey, true);
    on(document, 'pointerdown', overviewKeep.onTogglePointer, true);
    on(document, 'input', onInput, true);
    on(document, 'mousedown', onDocClick, true);
    on(window, 'contextmenu', files.onContextMenu, true);
    on(document, 'mouseover', files.onFileHover, true);
    on(document, 'mouseout', files.onFileLeave, true);
    on(window, 'paste', paste.onPaste, true);
    on(document, 'dragover', drop.onDragOver, true);
    on(document, 'dragleave', drop.onDragLeave, true);
    on(document, 'drop', drop.onDrop, true);
    on(window, 'resize', closePop);
    on(window, 'resize', files.closeFileBar);
    on(window, 'resize', () => schedule());
    on(document, 'scroll', rail.onScroll, true);
    on(document, 'scroll', files.closeFileBar, true);
    on(window, 'popstate', () => schedule('route'));
    on(document, 'visibilitychange', () => post({ op: 'visibility', hidden: document.hidden }));
    on(document, 'visibilitychange', visuals.updateStill);
    on(document, 'visibilitychange', onVisible);
    for (const f of FEATURES) f.start?.();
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
    if (routeTimer) clearInterval(routeTimer);
    routeTimer = null;
    if (queueTimer) clearInterval(queueTimer);
    queueTimer = null;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = null;
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = null;
    // Each feature takes away its own: timers, observers, frames, the attributes it set on
    // Antigravity's elements, and what it kept (a disposed window starts afresh if run again).
    for (const f of FEATURES) {
      try {
        f.dispose();
      } catch {
        // cleanup never throws into the host
      }
    }
    pop = null;
    modal = null;
    closePreview();
    // What the core itself learned goes too: a start after this one begins with nothing.
    stale = false;
    draft = '';
    feedData = null;
    queue.length = 0;
    styleMoves = [];
    try {
      for (const e of document.querySelectorAll('[data-zg]')) e.remove();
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
      for (const f of FEATURES) f.feed?.(next, feedData);
      feedData = next;
      stats.feedAt = next.at;
      // A binding that just appeared can now take queued messages.
      if (queue.length) post({ op: 'ping' });
      schedule('feed');
    },
    insert(text: string) {
      return prompts.insertText(String(text ?? ''));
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
