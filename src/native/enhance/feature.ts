// What a feature of the in-window components is made of, and what it gets to work with.
// A feature is created afresh by every nativeEnhance call (createX(ctx)); its state lives in that
// call, never at module level, so a second injection starts clean.
import type { NativeFeed } from '../../shared/api.js';
import type { EnhanceConfig } from './types.js';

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

/** A feature: its parts, in pass order, and how it goes away. */
export interface Feature {
  parts: Part[];
  /** Everything it put in the window or holds (observers, timers) goes; called when the components stop. */
  dispose(): void;
  /** The settings changed: whatever the feature gave up on gets another chance. */
  rearm?(): void;
}

/** What the components share with a feature. */
export interface EnhanceCtx {
  cfg(): EnhanceConfig;
  feed(): NativeFeed | null;
  /** Whether the components are running (false once stopped). */
  active(): boolean;
  /** A message to ZeroG (no answer). */
  post(msg: Record<string, unknown>): void;
  /** Runs `fn`, counting an error against the part `scope` (see fail in enhance-runtime.ts). */
  safe(scope: string, fn: () => void): void;
}
