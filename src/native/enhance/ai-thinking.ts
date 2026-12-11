// Thinking blocks translated: an expanded thinking block gets its translation below it, once its
// text has stopped changing.
import { el, mark, setText } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import { norm } from './format.js';

/** Antigravity's thinking blocks; the Chinese labels come from other plugins' translations. */
export const THINKING_LABEL = /^(thought|thinking|已思考|思考过程|思考中|推理)/i;

export function createAiThinking(ctx: EnhanceCtx) {
  const { cfg, feed, active, rpc, schedule, viewport, userMessages, livePhase, hostText } = ctx;
  const { t } = ctx.fmt;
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
  /** Thinking blocks being translated (renderAiThinking), by the block's own element. */
  let thinkSeen = new WeakMap<Element, ThinkSeen>();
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
    void rpc<{ translated?: string }>('aiTranslate', { text, targetLang: cfg().lang, kind: 'thinking' }, 30_000)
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
        if (active() && seen.key === key && seen.box?.parentElement === host) showThink(seen, host, key, res.translated);
      })
      .catch(() => {
        if (!active()) return;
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
    if (!cfg().ai?.enabled || !cfg().ai?.translateThinking) return;
    const vp = viewport();
    if (!vp) return;
    const at = Date.now();
    // While the open conversation runs (or before the first feed says), its last turn may still be
    // writing; a block with a user message after it belongs to a turn that is over.
    const live = !feed() || livePhase() !== null;
    const lastUser = live ? userMessages().at(-1) : undefined;
    let wake = Number.POSITIVE_INFINITY;
    for (const node of vp.querySelectorAll('details[open], button[aria-expanded="true"]')) {
      let seen = thinkSeen.get(node);
      if (seen?.final && seen.key.startsWith(`${cfg().lang}:`) && seen.box?.isConnected) continue;
      if (node.closest('[data-zg],[data-testid="worked-for-collapsible"]')) continue;
      const isDetails = node.tagName === 'DETAILS';
      const headText = norm(hostText(isDetails ? node.querySelector('summary') : node));
      if (!THINKING_LABEL.test(headText)) continue;
      const host = isDetails ? node : node.nextElementSibling;
      if (!host) continue;
      const bodyText = thinkText(node, host, isDetails);
      if (bodyText.length < 20) continue;
      const over = !live || (!!lastUser && (node.compareDocumentPosition(lastUser) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
      const key = thinkKey(cfg().lang, bodyText);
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

  const parts: Part[] = [
    // 'feed': a run that ends makes its last thinking final.
    { name: 'aithink', on: ['conversation', 'feed', 'think'], run: renderAiThinking, off: ctx.removeOwn('[data-zg="think-tr"]') },
  ];
  return {
    parts,
    /** A fixed key or another provider: thinking that failed is asked for again. */
    rearm(): void {
      thinkRetry.clear();
      thinkPauseUntil = 0;
      thinkFailures = 0;
    },
    dispose(): void {
      if (thinkTimer) clearTimeout(thinkTimer);
      thinkTimer = null;
      thinkWakeAt = 0;
      thinkSeen = new WeakMap();
      thinkCache.clear();
      thinkPending.clear();
      thinkRetry.clear();
      thinkPauseUntil = 0;
      thinkFailures = 0;
    },
  };
}
