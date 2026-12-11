// What a feature of the in-window components is made of, and what it gets to work with.
// A feature is created afresh by every nativeEnhance call (createX(ctx)); its state lives in that
// call, never at module level, so a second injection starts clean.
import type { NativeConversationFeed, NativeFeed, NativeTurnSummary } from '../../shared/api.js';
import type { CometEngine } from '../../shared/comet.js';
import type { Format } from './format.js';
import type { EnhanceConfig } from './types.js';
import type { WindowRequest } from './wire.js';

/**
 * Parts of Antigravity's window a change can be in, and what else asks for a pass ('think': a
 * thinking translation came back or a thinking block stood still long enough; 'page': anything).
 */
export type Region = 'conversation' | 'input' | 'sidebar' | 'overview' | 'titlebar' | 'menus' | 'feed' | 'route' | 'think' | 'page';

/** One step of a pass. */
export interface Part {
  name: string;
  /** The regions whose changes this part follows; '*' runs it on every pass. */
  on: Array<Region | '*'>;
  /** Layout reads, done for every part of a pass before any part writes. */
  measure?: () => void;
  run: () => void;
  /** Kept up while the window is hidden. */
  hidden?: boolean;
  /** Takes the part's elements out when it switches itself off after errors. */
  off?: () => void;
}

/** A feature: its parts (the core puts them in its pass order, ORDER), and how it goes away. */
export interface Feature {
  parts: Part[];
  /**
   * Everything it put in the window or holds (observers, timers, frames, what it learned) goes, so
   * that a start after it begins where a new feature would; called when the components stop.
   */
  dispose(): void;
  /** The settings changed: whatever the feature gave up on gets another chance. */
  rearm?(): void;
  /** The components start (again), before their first pass. */
  start?(): void;
  /** A new feed came in; `prev` is the one in force until now. */
  feed?(next: NativeFeed, prev: NativeFeed | null): void;
}

export type CssProp = 'display' | 'position' | 'maxHeight' | 'borderTopLeftRadius' | 'flexDirection';
/** An element's box: offset size, client size and the bottom edge on screen. */
export interface Box {
  w: number;
  h: number;
  cw: number;
  ch: number;
  bottom: number;
}
/** Lookups of the pass under way (see hostOne in enhance-runtime.ts); null between passes. */
export interface Look {
  one: Map<string, Element | null>;
  all: Map<string, Element[]>;
  css: Map<Element, Partial<Record<CssProp, string>>>;
  box: Map<HTMLElement, Box>;
  overflow?: boolean;
  turns?: { conv: NativeConversationFeed; users: readonly Element[]; map: Map<Element, NativeTurnSummary> };
}
export type Prefer = 'above' | 'below' | 'left';
/** The open popover: a hover card, a pinned card or a menu. */
export interface Pop {
  el: HTMLElement;
  anchor: Element;
  pinned: boolean;
  owner: string;
  prefer: Prefer;
  hovered?: boolean;
}
/** The open conversation's live state, from the feed. */
export interface LivePhase {
  state: 'running' | 'waiting';
  kind?: string;
  target?: string;
}
/** A row of a menu; null is a divider. */
export type MenuItem = { icon: string; label: string; run: () => void | Promise<void> } | null;
/** One row of the command palette. */
export interface PaletteItem {
  group: string;
  label: string;
  detail?: string;
  hint?: string;
  icon: string;
  run: () => void | Promise<void>;
}
/** One measured thing in a card (see meter in enhance-runtime.ts). */
export interface Meter {
  label: string;
  detail?: string;
  detailTitle?: string;
  value: string;
  fraction: number;
  tone?: string;
  ref?: { fraction: number; ticks?: number; title?: string };
  sub?: { text: string; tone?: string; title?: string };
}

/** What the components share with a feature. */
export interface EnhanceCtx {
  cfg(): EnhanceConfig;
  /** Puts other settings in force until ZeroG configures the components again (a choice made in the window). */
  setCfg(next: EnhanceConfig): void;
  feed(): NativeFeed | null;
  /** Whether the components are running (false once stopped). */
  active(): boolean;
  /** A message to ZeroG (no answer). */
  post(msg: Record<string, unknown>): void;
  /** A request to ZeroG (rpc in enhance-runtime.ts). A property, so the tests' scan for requests sees only the calls. */
  rpc: <T = unknown>(op: WindowRequest, args?: Record<string, unknown>, timeoutMs?: number) => Promise<T>;
  /** An error's message, short enough for a toast. */
  errText(e: unknown): string;
  /** Runs `fn`, counting an error against the part `scope` (see fail in enhance-runtime.ts). */
  safe(scope: string, fn: () => void): void;
  fail(scope: string, error: unknown): void;
  /** Whether the part switched itself off after errors. */
  isOff(name: string): boolean;
  /** Asks for a pass over the parts that follow `region` ('page': all of them). */
  schedule(region?: Region): void;
  /** A full pass, now. */
  render(): void;
  /** A part's `off`: removes its own elements, comets let go first. */
  removeOwn(sel: string): () => void;
  fmt: Format;
  /** The running light's engine; null where the bundle left it out (tests). */
  comets: CometEngine | null;
  /** What Antigravity's input box holds, as last read. */
  draft(): string;
  setDraft(text: string): void;
  // What a pass looks up in Antigravity's window.
  look(): Look | null;
  inputBox(): Element | null;
  inputShell(): HTMLElement | null;
  viewport(): HTMLElement | null;
  userMessages(): readonly Element[];
  sidebarRows(): readonly Element[];
  cssOf(e: Element, prop: CssProp): string;
  boxOf(e: HTMLElement): Box;
  currentId(): string | null;
  currentConv(): NativeConversationFeed | null;
  livePhase(): LivePhase | null;
  /** Turn summaries by user message, worked out once a pass. */
  matchTurns(conv: NativeConversationFeed, users: readonly Element[]): Map<Element, NativeTurnSummary>;
  /** A host element's text, or an attribute, as Antigravity wrote it (before any translation). */
  hostText(node: Node | null | undefined): string;
  hostAttr(el: Element, name: string): string;
  // Popovers, menus, toasts, confirm.
  ensureRoot(): HTMLElement;
  pop(): Pop | null;
  openPop(anchor: Element, owner: string, build: (box: HTMLElement) => void, opts?: { pinned?: boolean; prefer?: Prefer; menu?: boolean }): void;
  closePop(): void;
  place(box: HTMLElement, anchor: Element, prefer: Prefer): void;
  hoverPop(anchor: HTMLElement, owner: string, build: (box: HTMLElement) => void): void;
  head(box: HTMLElement, title: string, more?: { label: string; run: () => void }, hint?: string): void;
  meter(box: HTMLElement, m: Meter): void;
  tiles(box: HTMLElement, items: Array<{ label: string; value: string; title?: string } | null>): void;
  fillMenu(box: HTMLElement, items: readonly MenuItem[], anchor: Element): void;
  /** Whether a change was held back under an open popover (it is drawn once the popover closes). */
  stale(): boolean;
  markStale(): void;
  toast(text: string, tone?: 'ok' | 'bad', action?: { label: string; run: () => void }, ms?: number): void;
  confirmBox(title: string, body: string | string[], ok: string): Promise<boolean>;
  copy(text: string): Promise<void>;
  /** The dialog open over the window, if any. */
  modal(): HTMLElement | null;
  setModal(e: HTMLElement | null): void;
  openZeroG(route: string): Promise<void>;
  openConversation(id: string): void;
}
