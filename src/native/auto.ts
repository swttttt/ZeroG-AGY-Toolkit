import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NativeAction, SessionSummary, Settings } from '../shared/api.js';
import type { Logger } from '../server/logger.js';
import { writeFileAtomic } from '../server/store/atomic.js';
import type { ActionLog } from '../server/store/actions.js';
import type { NativeBridge } from './bridge.js';
import { enhanceWanted } from './enhance.js';
import { hasBuiltInTranslation } from './i18n/index.js';
import { findAntigravityApp, relaunchEnhanced, type LaunchShortcuts, type RelaunchOptions } from './launch.js';

export interface AutoShortcutDeps {
  bridge: NativeBridge;
  shortcuts: LaunchShortcuts;
  actions: ActionLog<NativeAction>;
  settings: () => Settings;
  log: Logger;
}

/**
 * Antigravity opens translated by default: while the translation is on and the
 * interface language has a built-in table, its shortcuts carry the
 * enhanced-mode flag so every launch has the debug port. The in-window
 * components alone never change shortcuts, and neither does English (or a
 * language with only a custom dictionary): those turn enhanced mode on
 * themselves in Settings → 原生界面.
 * Runs only as the real sidecar (never from a dev or standalone server), never
 * in safe mode, and never again once the user restored the shortcuts.
 */
export class AutoShortcuts {
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: AutoShortcutDeps) {}

  wanted(): boolean {
    const s = this.deps.settings();
    return this.deps.shortcuts.supported && !this.deps.bridge.safeMode && s.nativeTranslate && hasBuiltInTranslation(s.language);
  }

  /** Runs once after `delayMs`; repeated calls while waiting are merged. */
  schedule(delayMs = 0): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, delayMs);
    this.timer.unref?.();
  }

  async run(): Promise<void> {
    if (this.running) return this.running;
    this.running = (async () => {
      if (!this.wanted()) return;
      try {
        const results = await this.deps.shortcuts.ensure();
        const changed = results.filter((r) => r.changed).length;
        const failed = results.filter((r) => !r.ok).length;
        if (!results.length) return;
        await this.deps.actions.record({ action: 'shortcuts-auto', ok: failed === 0, detail: `${changed} changed, ${failed} failed` });
        this.deps.log.info('native', `enhanced-mode shortcuts: ${changed} changed, ${failed} failed`);
      } catch (error) {
        this.deps.log.warn('native', `enhanced-mode shortcuts: ${(error as Error).message}`);
      }
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

export interface LaunchFlagsUpkeepDeps {
  shortcuts: Pick<LaunchShortcuts, 'refresh'>;
  actions: ActionLog<NativeAction>;
  log: Logger;
}

/**
 * Keeps the launch flags on what ZeroG already made or changed (Windows shortcuts, the macOS and
 * Linux launchers) in line with the proxy settings and the relay's port: at start (flags an
 * earlier version wrote), when the proxy settings change, and when the relay had to move to
 * another port. It adds enhanced mode nowhere; that stays AutoShortcuts' and the user's call.
 */
export class LaunchFlagsUpkeep {
  private running: Promise<void> | null = null;
  private again = false;

  constructor(private readonly deps: LaunchFlagsUpkeepDeps) {}

  /** Runs now; a call while it runs makes it run once more afterwards, with the flags as they are then. */
  run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        try {
          const results = await this.deps.shortcuts.refresh();
          if (!results.length) continue;
          const changed = results.filter((r) => r.changed).length;
          const failed = results.filter((r) => !r.ok);
          const detail = `launch flags: ${changed} changed, ${failed.length} failed${failed[0]?.error ? `: ${failed[0].error}` : ''}`;
          await this.deps.actions.record({ action: 'shortcuts-auto', ok: failed.length === 0, detail: detail.slice(0, 200) });
          this.deps.log.info('native', detail);
        } catch (error) {
          this.deps.log.warn('native', `launch flags not updated: ${(error as Error).message}`);
        }
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }
}

export interface MacAutoRelaunchDeps {
  stateDir: string;
  bridge: Pick<NativeBridge, 'safeMode' | 'status'>;
  settings: () => Settings;
  sessions: () => Promise<SessionSummary[]>;
  actions: ActionLog<NativeAction>;
  log: Logger;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  now?: () => number;
  findApp?: () => Promise<string | null>;
  relaunch?: (app: string, stateDir: string, opts?: RelaunchOptions) => Promise<void>;
  relaunchOpts?: () => RelaunchOptions;
}

interface GuardState {
  at: number;
  count: number;
}

const MAC_AUTO_COOLDOWN_MS = 10 * 60_000;
const MAC_AUTO_WINDOW_MS = 60 * 60_000;
const MAC_AUTO_MAX_PER_HOUR = 2;

/**
 * macOS cold-start auto-relaunch: when the user opts in (`nativeAutoRelaunchMac`)
 * and opens the regular Antigravity.app without `--remote-debugging-port=0`,
 * restarts Antigravity once into enhanced mode (with strict anti-loop protection
 * and never while any agent task is running).
 */
export class MacAutoRelaunch {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly guardFile: string;

  constructor(private readonly deps: MacAutoRelaunchDeps) {
    this.guardFile = join(deps.stateDir, 'mac-auto-relaunch.json');
  }

  private async readGuard(): Promise<GuardState> {
    try {
      const raw = JSON.parse(await readFile(this.guardFile, 'utf8')) as Partial<GuardState>;
      return { at: typeof raw.at === 'number' ? raw.at : 0, count: typeof raw.count === 'number' ? raw.count : 0 };
    } catch {
      return { at: 0, count: 0 };
    }
  }

  schedule(delayMs = 6000): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      // Reading the guard file, relaunching, recording it: any of it can fail, never silently.
      void this.check().catch((error) => this.deps.log.warn('native', `macOS auto-relaunch failed: ${(error as Error).message}`));
    }, delayMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  async check(): Promise<'relaunch' | 'ok' | 'off' | 'cooldown' | 'busy' | 'no_app'> {
    if ((this.deps.platform ?? process.platform) !== 'darwin') return 'off';
    const s = this.deps.settings();
    if (this.deps.bridge.safeMode || !s.nativeAutoRelaunchMac) return 'off';
    if (!s.nativeTranslate && !enhanceWanted(s)) return 'off';

    const status = await this.deps.bridge.status();
    if (status.endpoint.state === 'ok') {
      // Enhanced mode succeeded: reset the anti-loop counter cleanly.
      const prev = await this.readGuard();
      if (prev.count > 0) await writeFileAtomic(this.guardFile, JSON.stringify({ at: prev.at, count: 0 })).catch(() => {});
      return 'ok';
    }

    const now = (this.deps.now ?? Date.now)();
    const prev = await this.readGuard();
    const recentCount = now - prev.at < MAC_AUTO_WINDOW_MS ? prev.count : 0;
    if (now - prev.at < MAC_AUTO_COOLDOWN_MS || recentCount >= MAC_AUTO_MAX_PER_HOUR) {
      this.deps.log.info('native', 'macOS auto-relaunch skipped by anti-loop guard');
      return 'cooldown';
    }

    const running = (await this.deps.sessions().catch(() => [])).filter((x) => x.running).length;
    if (running > 0) {
      this.deps.log.info('native', `macOS auto-relaunch skipped (${running} task(s) running)`);
      return 'busy';
    }

    const app = await (this.deps.findApp ? this.deps.findApp() : findAntigravityApp(this.deps.env));
    if (!app) return 'no_app';

    await writeFileAtomic(this.guardFile, JSON.stringify({ at: now, count: recentCount + 1 }));
    const opts = this.deps.relaunchOpts?.() ?? {};
    const doRelaunch = this.deps.relaunch ?? ((a, d, o) => relaunchEnhanced(a, d, 'darwin', o));
    await doRelaunch(app, this.deps.stateDir, opts);
    await this.deps.actions.record({ action: 'relaunch', ok: true, detail: 'macOS cold-start auto-relaunch' });
    this.deps.log.info('native', 'macOS cold-start auto-relaunch triggered');
    return 'relaunch';
  }
}
