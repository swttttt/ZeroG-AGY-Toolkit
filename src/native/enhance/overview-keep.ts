// The overview panel stays open from one conversation to the next: Antigravity closes it on a switch,
// and ZeroG opens it again once, when it was open (and beside the conversation) before.
import type { EnhanceCtx, Part } from './feature.js';
import { ovOn } from './overview.js';

export function createOverviewKeep(ctx: EnhanceCtx) {
  const { cfg, viewport, currentId, schedule } = ctx;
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
    const pinNarrow = cfg().features.overview && cfg().ov?.pinNarrow === true;
    document.documentElement.toggleAttribute('data-zg-ov-pin', pinNarrow);
    const btn = document.querySelector('[data-testid="toggle-overview-panel"][aria-pressed]') as HTMLElement | null;
    const id = currentId();
    const open = btn?.getAttribute('aria-pressed') === 'true';
    if (!btn || !id || !ovOn(cfg(), 'keepOpen')) {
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

  const parts: Part[] = [{ name: 'ovkeep', on: ['overview', 'titlebar', 'feed', 'route'], run: keepOverview }];
  return {
    parts,
    onTogglePointer,
    dispose(): void {
      ovKeep = { id: null, open: false, docked: false, seenAt: 0, since: 0, reopen: false };
      document.documentElement.removeAttribute('data-zg-ov-pin');
    },
  };
}
