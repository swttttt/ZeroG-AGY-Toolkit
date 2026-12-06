import type { NativeAction, Settings } from '../shared/api.js';
import type { Logger } from '../server/logger.js';
import type { ActionLog } from '../server/store/actions.js';
import type { NativeBridge } from './bridge.js';
import { builtInTranslation } from './i18n/index.js';
import type { LaunchShortcuts } from './launch.js';

export interface AutoShortcutDeps {
  bridge: NativeBridge;
  shortcuts: LaunchShortcuts;
  actions: ActionLog<NativeAction>;
  settings: () => Settings;
  log: Logger;
}

/**
 * Antigravity opens in Chinese by default: while the translation is on, its
 * shortcuts carry the enhanced-mode flag so every launch has the debug port.
 * The in-window components alone never change shortcuts: other languages
 * turn enhanced mode on themselves in Settings → 原生界面.
 * Runs only as the real sidecar (never from a dev or standalone server), never
 * in safe mode, and never again once the user restored the shortcuts.
 */
export class AutoShortcuts {
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: AutoShortcutDeps) {}

  wanted(): boolean {
    const s = this.deps.settings();
    return this.deps.shortcuts.supported && !this.deps.bridge.safeMode && s.nativeTranslate && builtInTranslation(s.language) !== null;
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
