// Sidebar titles translated: a conversation title in another script than the window's language shows
// its translation, written into the title's own text node, with the original on hover.
import type { EnhanceCtx, Part } from './feature.js';

export function createAiTitles(ctx: EnhanceCtx) {
  const { cfg, active, rpc } = ctx;
  const titleTrCache = new Map<string, string>();
  const titleTrPending = new Set<string>();
  /**
   * Titles whose translation failed or came back empty, and when to ask again: the sidebar pass runs
   * every couple of seconds while something runs, and without this a wrong key, an outage or a
   * title the model returns nothing for would be sent again on every pass, for good.
   */
  const titleTrRetry = new Map<string, { at: number; tries: number }>();
  /** After a failed request no title is sent until then (doubles per failure in a row, reset by a success). */
  let titleTrPauseUntil = 0;
  let titleTrFailures = 0;
  /** Sidebar title text nodes showing a translation: the original and what was put in. */
  let titleShown = new WeakMap<Text, { orig: string; text: string }>();
  /** Title spans whose hover title ZeroG set (to the original). */
  let titleTips = new WeakSet<Element>();
  function needsTitleTranslate(text: string, lang: string): boolean {
    if (text.length < 4 || text.length > 180) return false;
    if (/^(zh|ja|ko|ru|ar|th)/i.test(lang)) {
      const latin = (text.match(/[A-Za-z]/g) ?? []).length;
      const nonAscii = (text.match(/[^\x00-\x7f]/g) ?? []).length;
      return latin >= 4 && latin > nonAscii * 2;
    }
    if (/^en/i.test(lang)) return /[\u3040-\u9fff\uac00-\ud7af\u0400-\u04ff]/.test(text);
    return false;
  }
  /**
   * The title's own text node. React keeps hold of it and writes a renamed title into it, so the
   * translation goes into that node (nodeValue) instead of a new one from textContent: a node
   * swapped in behind React's back is one React never updates again.
   */
  function titleText(span: Element): Text | null {
    const node = span.firstChild;
    return node && node === span.lastChild && node.nodeType === Node.TEXT_NODE ? (node as Text) : null;
  }
  /** The original title under a translation; a title React changed since is the new original. */
  function titleOrig(node: Text): string {
    const shown = titleShown.get(node);
    const now = node.nodeValue ?? '';
    if (shown && now === shown.text) return shown.orig;
    titleShown.delete(node);
    return now.trim();
  }
  function showTitle(span: HTMLElement, node: Text, orig: string, text: string): void {
    if (node.nodeValue !== text) node.nodeValue = text;
    span.setAttribute('data-zg-title-orig', orig);
    // The hover title shows the original; one Antigravity set itself stays.
    if (titleTips.has(span) || !span.hasAttribute('title')) {
      span.title = orig;
      titleTips.add(span);
    }
    titleShown.set(node, { orig, text });
  }
  function renderAiTitles(): void {
    if (!cfg().ai?.enabled || !cfg().ai?.translateTitles) return;
    for (const span of document.querySelectorAll('[data-testid="conversation-row-sidebar"] span.truncate')) {
      const elSpan = span as HTMLElement;
      const node = titleText(elSpan);
      if (!node) continue;
      const orig = titleOrig(node);
      if (!orig || !needsTitleTranslate(orig, cfg().lang)) {
        if (elSpan.hasAttribute('data-zg-title-orig')) elSpan.removeAttribute('data-zg-title-orig');
        continue;
      }
      const key = `${cfg().lang}:${orig}`;
      const cached = titleTrCache.get(key);
      if (cached) {
        showTitle(elSpan, node, orig, cached);
        continue;
      }
      if (titleTrPending.has(key) || titleTrPending.size >= 4) continue;
      const now = Date.now();
      if (now < titleTrPauseUntil || now < (titleTrRetry.get(key)?.at ?? 0)) continue;
      titleTrPending.add(key);
      /** This title waits before it is asked for again: 1 min, then 2, 4, … up to an hour. */
      const later = () => {
        const tries = (titleTrRetry.get(key)?.tries ?? 0) + 1;
        titleTrRetry.set(key, { at: Date.now() + Math.min(60_000 * 2 ** (tries - 1), 3_600_000), tries });
      };
      void rpc<{ translated?: string }>('aiTranslate', { text: orig, targetLang: cfg().lang, kind: 'title' }, 15_000)
        .then((res) => {
          titleTrFailures = 0;
          if (!res?.translated) {
            later();
            return;
          }
          titleTrRetry.delete(key);
          titleTrCache.set(key, res.translated);
          // Only while the row still shows that title: a rename in the meantime wins.
          if (active() && node.isConnected && node.parentElement === elSpan && titleOrig(node) === orig) showTitle(elSpan, node, orig, res.translated);
        })
        .catch(() => {
          // A request that fails (no provider, a wrong key, an outage) holds back every title: 30 s, then 1 min, 2, … up to 10.
          later();
          titleTrFailures++;
          titleTrPauseUntil = Date.now() + Math.min(30_000 * 2 ** (titleTrFailures - 1), 600_000);
        })
        .finally(() => {
          titleTrPending.delete(key);
        });
    }
  }
  /** Every translated title back to Antigravity's own text, in the node React knows. */
  function restoreTitles(): void {
    for (const span of document.querySelectorAll('[data-zg-title-orig]')) {
      const node = titleText(span);
      const shown = node ? titleShown.get(node) : undefined;
      if (node && shown) {
        if (node.nodeValue === shown.text) node.nodeValue = shown.orig;
        titleShown.delete(node);
      }
      if (titleTips.has(span)) span.removeAttribute('title');
      titleTips.delete(span);
      span.removeAttribute('data-zg-title-orig');
    }
  }

  const parts: Part[] = [{ name: 'aititle', on: ['sidebar', 'feed'], run: renderAiTitles, off: restoreTitles }];
  return {
    parts,
    /** A fixed key or another provider: titles that failed are asked for again. */
    rearm(): void {
      titleTrRetry.clear();
      titleTrPauseUntil = 0;
      titleTrFailures = 0;
    },
    dispose(): void {
      try {
        restoreTitles();
      } catch {
        // ignore
      }
      titleTrCache.clear();
      titleTrPending.clear();
      titleTrRetry.clear();
      titleTrPauseUntil = 0;
      titleTrFailures = 0;
      titleShown = new WeakMap();
      titleTips = new WeakSet();
    },
  };
}
