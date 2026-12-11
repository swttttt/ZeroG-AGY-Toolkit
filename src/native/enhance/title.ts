// The window title: how many conversations finished unread, as "(3) " in front of Antigravity's own.
import type { EnhanceCtx, Feature } from './feature.js';

export function createTitle(ctx: EnhanceCtx): Feature {
  /** A count at the start of the title: another ZeroG copy's, another plugin's or Antigravity's own. */
  const TITLE_COUNT = /^\((?:\d+|99\+)\) /;
  /** A title longer than this is not a window title any more: ZeroG adds nothing to it. */
  const TITLE_MAX = 1000;
  const TITLE_BURST = 10;
  const TITLE_BURST_MS = 1000;
  /** The prefix ZeroG put on the title; only that is ever taken off again. */
  let prefix = '';
  let observer: MutationObserver | null = null;
  let watched: Element | null = null;
  /** When this window wrote the title lately, for the breaker in write. */
  let writes: number[] = [];
  /** Something kept undoing the count: the title is left alone until the components are configured again. */
  let off = false;

  /**
   * Writes the title at most TITLE_BURST times a second. Answering a title change with another one
   * takes turns forever with anything that does the same, all inside one task, and the window
   * stops painting; past the limit the count is given up instead (not an error: another writer
   * won, and ZeroG steps aside). False when it was.
   */
  function write(text: string): boolean {
    const at = Date.now();
    writes = writes.filter((t) => at - t < TITLE_BURST_MS);
    if (writes.length >= TITLE_BURST) {
      off = true;
      return false;
    }
    writes.push(at);
    document.title = text;
    return true;
  }
  function render(): void {
    const n = ctx.cfg().features.titleUnread && !off ? ctx.feed()?.unread : undefined;
    const cur = document.title;
    const bare = prefix && cur.startsWith(prefix) ? cur.slice(prefix.length) : cur;
    // A count someone else put first stays, and ours stays out. Two writers that each add their own
    // count and take only their own off again stack counts on each other's without end.
    const yieldTitle = TITLE_COUNT.test(bare) || bare.length > TITLE_MAX;
    const want = n && n > 0 && !yieldTitle ? `(${n > 99 ? '99+' : n}) ` : '';
    prefix = want;
    if (want + bare !== cur && !write(want + bare)) {
      // Given up: ours comes off once, if it is still in front.
      if (cur !== bare) document.title = bare;
      prefix = '';
    }
    // Antigravity sets its title again when the conversation changes: put the count back each time.
    // Watched while there is a count to show, also while another one stands in its place.
    const node = document.querySelector('head > title');
    if (!n || n <= 0 || off || !node) {
      observer?.disconnect();
      observer = null;
      watched = null;
      return;
    }
    if (watched !== node || !observer) {
      observer?.disconnect();
      watched = node;
      observer = new MutationObserver(() => ctx.safe('title', render));
      observer.observe(node, { childList: true, characterData: true, subtree: true });
    }
  }
  return {
    // The title is what the taskbar shows: it is kept current while the window is hidden too.
    parts: [{ name: 'title', on: ['feed', 'route'], run: render, hidden: true }],
    dispose() {
      observer?.disconnect();
      observer = null;
      watched = null;
      if (prefix && document.title.startsWith(prefix)) document.title = document.title.slice(prefix.length);
      prefix = '';
      writes = [];
      off = false;
    },
    rearm() {
      off = false;
      writes = [];
    },
  };
}
