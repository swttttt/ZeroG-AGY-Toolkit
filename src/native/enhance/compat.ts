// What ZeroG learns about Antigravity's window for its compatibility record and shortcut warnings:
// which known parts of the window exist (anchors), and the shortcuts Antigravity shows.
import type { EnhanceCtx, Feature } from './feature.js';

export interface CompatFeature extends Feature {
  /** Anchor ids found so far, for the stats. */
  seen(): string[];
}

export function createCompat(ctx: EnhanceCtx): CompatFeature {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const sentKeys = new Set<string>();
  const anchorSeen = new Set<string>();
  let keysAt = 0;
  let anchorsAt = 0;
  let anchorsTimer: ReturnType<typeof setTimeout> | null = null;

  /** Antigravity's own shortcuts, for conflict warnings in ZeroG: looked for every 30 s at most. */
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
    if (fresh.length) ctx.post({ op: 'hostKeys', keys: fresh.slice(0, 50) });
  }

  /** Which parts of Antigravity's window exist: once a second at most, until every one was seen. */
  function collectAnchors(): void {
    const list = ctx.cfg().anchors ?? [];
    if (anchorSeen.size >= list.length || anchorsTimer) return;
    const wait = 1000 - (Date.now() - anchorsAt);
    if (wait > 0) {
      // Something may have just appeared (a menu opening): look again once the second is up.
      anchorsTimer = setTimeout(() => {
        anchorsTimer = null;
        if (ctx.active()) ctx.safe('anchors', collectAnchors);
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
    if (fresh.length) ctx.post({ op: 'anchors', ids: fresh });
  }

  return {
    parts: [
      { name: 'keys', on: ['menus'], run: collectHostKeys },
      { name: 'anchors', on: ['*'], run: collectAnchors },
    ],
    dispose() {
      if (anchorsTimer) clearTimeout(anchorsTimer);
      anchorsTimer = null;
      anchorSeen.clear();
      keysAt = 0;
      anchorsAt = 0;
    },
    seen: () => [...anchorSeen].sort(),
  };
}
