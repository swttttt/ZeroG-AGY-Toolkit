// @vitest-environment happy-dom
// The unread count ZeroG puts before Antigravity's window title must never take turns with
// another writer of the title: another ZeroG copy, another plugin drawing in the window, or
// Antigravity itself. Two writers that each add their own count and take off only their own
// pushed the title to thousands of characters and froze the window (issue #1).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import type { EnhanceApi, EnhanceConfig } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeFeed } from '../src/shared/api';

const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
const api = () => g.__zerogEnhance!;
const wait = (ms = 220) => new Promise((r) => setTimeout(r, ms));
const BASE = 'Report - proj - Antigravity';
const FEED: NativeFeed = { at: '2026-12-07T02:00:00.000Z', quota: [], rows: {}, groups: {}, conversation: null } as unknown as NativeFeed;

function config(over: Partial<EnhanceConfig> = {}): EnhanceConfig {
  return { ...enhanceConfig(DEFAULT_SETTINGS, 't', 'win32')!, ...over };
}
function inject(cfg: EnhanceConfig = config()): void {
  (0, eval)(enhanceSource(cfg));
}
const titleNode = () => document.querySelector('head > title')!;
const observeTitle = (fn: () => void) => {
  const obs = new MutationObserver(fn);
  obs.observe(titleNode(), { childList: true, characterData: true, subtree: true });
  return obs;
};

/**
 * The title code of ZeroG 0.4.4, as another copy of it (an earlier install, a fork) runs it in
 * its own world: adds its count, takes off only the exact prefix it wrote last. `max` keeps a
 * test against a writer that never settles from hanging.
 */
function earlierCopy(count: number, max = 300) {
  let prefix = '';
  let writes = 0;
  const run = () => {
    const want = `(${count}) `;
    const cur = document.title;
    const bare = prefix && cur.startsWith(prefix) ? cur.slice(prefix.length) : cur;
    prefix = want;
    if (want + bare !== cur && writes < max) {
      writes++;
      document.title = want + bare;
    }
  };
  const obs = observeTitle(run);
  run();
  return { writes: () => writes, stop: () => obs.disconnect() };
}

beforeEach(() => {
  g[ENHANCE_BINDING] = () => {};
  document.title = BASE;
});

afterEach(() => {
  g.__zerogEnhance?.dispose();
  delete g[ENHANCE_BINDING];
});

describe('unread count in the window title, next to other writers', () => {
  it('leaves the title to a count that is already there, and adds its own once that one is gone', async () => {
    const other = earlierCopy(2);
    inject();
    api().feed({ ...FEED, unread: 3 });
    await wait();
    expect(document.title).toBe(`(2) ${BASE}`);
    // Antigravity retitles: the other writer is first again, ZeroG still stays out.
    document.title = 'Busy - proj - Antigravity';
    await wait(30);
    expect(document.title).toBe('(2) Busy - proj - Antigravity');
    expect(other.writes()).toBe(2);
    other.stop();
    document.title = 'Busy - proj - Antigravity';
    await wait(30);
    expect(document.title).toBe('(3) Busy - proj - Antigravity');
  });

  it('settles when another writer starts after it, instead of the two stacking counts forever', async () => {
    inject();
    api().feed({ ...FEED, unread: 3 });
    await wait();
    expect(document.title).toBe(`(3) ${BASE}`);
    const other = earlierCopy(2);
    await wait(30);
    // The other copy put its count on top once; ZeroG did not answer it.
    expect(document.title).toBe(`(2) (3) ${BASE}`);
    for (let i = 0; i < 20; i++) {
      document.title = `Busy ${i} - proj - Antigravity`;
      api().feed({ ...FEED, unread: 3 + (i % 4) });
      await wait(5);
    }
    await wait();
    expect(document.title.length).toBeLessThan(80);
    expect(document.title).toMatch(/^(\(\d\) ){1,2}Busy 19 - proj - Antigravity$/);
    expect(other.writes()).toBeLessThan(45);
    other.stop();
  });

  it('stops touching the title when something keeps undoing its count, until it is configured again', async () => {
    let resets = 0;
    const host = observeTitle(() => {
      if (document.title !== BASE && resets < 500) {
        resets++;
        document.title = BASE;
      }
    });
    inject();
    api().feed({ ...FEED, unread: 3 });
    await wait();
    expect(document.title).toBe(BASE);
    expect(resets).toBeLessThanOrEqual(10);
    const after = resets;
    api().feed({ ...FEED, unread: 4 });
    await wait();
    expect(resets).toBe(after);
    host.disconnect();
    api().configure(config());
    api().feed({ ...FEED, unread: 4 });
    await wait();
    expect(document.title).toBe(`(4) ${BASE}`);
  });

  it('keeps the title bounded through many updates and retitles', async () => {
    const other = earlierCopy(5, 2000);
    inject();
    for (let i = 0; i < 300; i++) {
      api().feed({ ...FEED, unread: i % 9 });
      if (i % 3 === 0) document.title = `Conversation ${i % 10} - proj - Antigravity`;
      await wait(0);
    }
    await wait();
    expect(document.title.length).toBeLessThan(80);
    // About one write per retitle; taking turns with ZeroG ran it into its limit of 2000.
    expect(other.writes()).toBeLessThan(200);
    other.stop();
  });

  it('settles against an agy-powertools style syncTaskbarBadge observer when count is 0 and ignores external DOM roots', async () => {
    let syncing = false;
    let strips = 0;
    const syncBadge = () => {
      const clean = document.title.replace(/^\(\d+\+?\)\s+/, '');
      if (document.title !== clean && strips < 500) {
        strips++;
        syncing = true;
        try {
          document.title = clean;
        } finally {
          syncing = false;
        }
      }
    };
    const other = observeTitle(() => {
      if (!syncing) syncBadge();
    });
    try {
      inject();
      api().feed({ ...FEED, unread: 3 });
      await wait();
      expect(document.title).toBe(BASE);
      expect(strips).toBeLessThanOrEqual(10);
      // Mutations inside another plugin's root must not trigger ZeroG re-renders.
      const before = api().stats().renders;
      const ext = document.createElement('div');
      ext.setAttribute('data-agy-powertools-root', '');
      document.body.append(ext);
      ext.append(document.createElement('span'));
      await wait(220);
      expect(api().stats().renders).toBe(before);
      ext.remove();
    } finally {
      other.disconnect();
    }
  });
});
