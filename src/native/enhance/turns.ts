// Turn summaries: what each turn did (tool calls by kind, failures), on its first "worked for" row,
// and the matching of the user messages on the page to ZeroG's turns that the rail and the edits share.
import type { NativeConversationFeed, NativeTurnSummary } from '../../shared/api.js';
import { el, mark, reducedMotion } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import { KIND_KEY, KIND_ORDER } from './icons.js';

/**
 * A user message's first 40 characters, whitespace collapsed (norm), as the turn summaries key
 * them. Every pass that matches turns asks for every message on the page, and a pasted log can be
 * megabytes: only the first text of the message is read, never all of it (textContent copies the
 * whole). Read afresh each time, so a message Antigravity edits or draws again gets its new key.
 */
export function turnKey(user: Element): string {
  const content = user.querySelector('[data-testid="user-message-content"]');
  if (!content) return '';
  // Collapsed like norm, but a trailing space stays: the next text may follow it.
  let head = '';
  // The text nodes in document order, as textContent joins them.
  let n: Node | null = content.firstChild;
  while (n) {
    if (n.nodeType === 3) {
      const data = (n as Text).data;
      for (let at = 0; at < data.length; at += 400) {
        head = (head + data.slice(at, at + 400)).replace(/\s+/g, ' ').trimStart();
        // Past 40 characters, nothing that follows changes the first 40.
        if (head.length > 40) return head.slice(0, 40);
      }
    }
    if (n.firstChild) n = n.firstChild;
    else {
      while (n && n !== content && !n.nextSibling) n = n.parentNode;
      n = n && n !== content ? n.nextSibling : null;
    }
  }
  return head.trimEnd();
}
/** The user messages on the page matched to ZeroG's turns by their text, newest first (older ones load in pages). */
export function matchTurnsNow(conv: NativeConversationFeed, users: readonly Element[]): Map<Element, NativeTurnSummary> {
  const byIndex = new Map<Element, NativeTurnSummary>();
  let si = conv.summaries.length - 1;
  for (let ui = users.length - 1; ui >= 0 && si >= 0; ui--) {
    const text = turnKey(users[ui]!);
    let k = si;
    while (k >= 0 && k >= si - 3 && conv.summaries[k]!.key !== text) k--;
    if (k >= 0 && k >= si - 3) {
      byIndex.set(users[ui]!, conv.summaries[k]!);
      si = k - 1;
    }
  }
  return byIndex;
}

export function createTurns(ctx: EnhanceCtx) {
  const { cfg, userMessages, currentConv, matchTurns, toast } = ctx;
  const { t, num } = ctx.fmt;
  function renderTurns(): void {
    const conv = currentConv();
    const worked = [...document.querySelectorAll('[data-testid="worked-for-collapsible"]')];
    if (!cfg().features.turnSummary || !conv || !conv.summaries.length) {
      for (const w of worked) w.querySelector('[data-zg="turn"]')?.remove();
      return;
    }
    const users = userMessages();
    const byIndex = matchTurns(conv, users);
    const seen = new Set<Element>();
    // Both lists are in document order: the owner only ever moves forward.
    let ui = -1;
    for (const w of worked) {
      // The turn this row belongs to: the last user message before it.
      while (ui + 1 < users.length && users[ui + 1]!.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING) ui++;
      const owner = ui >= 0 ? users[ui]! : null;
      const sum = owner ? byIndex.get(owner) : undefined;
      let tag = w.querySelector('[data-zg="turn"]') as HTMLElement | null;
      // One summary per turn, on its first "worked for" row.
      if (!sum || !owner || seen.has(owner)) {
        tag?.remove();
        continue;
      }
      seen.add(owner);
      const sig = JSON.stringify([sum.tools, sum.errors, sum.steps]);
      if (tag && tag.getAttribute('data-sig') === sig) continue;
      const label = w.querySelector('span');
      if (!label) continue;
      if (!tag) {
        tag = mark(el('span'), 'turn');
        label.after(tag);
      }
      tag.setAttribute('data-sig', sig);
      const parts: HTMLElement[] = [];
      const calls = Object.values(sum.tools).reduce((n, v) => n + (v ?? 0), 0);
      for (const k of KIND_ORDER) {
        const n = sum.tools[k as keyof typeof sum.tools];
        if (n) parts.push(el('span', {}, `${t(KIND_KEY[k]!)} ${num(n)}`));
      }
      if (sum.errors) parts.push(el('span', { class: 'zg-bad' }, t('failed', { n: num(sum.errors) })));
      const out: HTMLElement[] = [];
      parts.slice(0, 5).forEach((p, i) => {
        if (i) out.push(el('span', { class: 'zg-sep', 'aria-hidden': 'true' }, '·'));
        out.push(p);
      });
      tag.replaceChildren(...out);
      tag.title = t('turnTitle', { n: sum.index + 1, steps: num(sum.steps), calls: num(calls) });
    }
  }
  /** Scrolls a turn into view, loading older messages until its first one is on the page. */
  async function scrollToTurn(index: number, key: string): Promise<void> {
    for (let attempt = 0; attempt < 25; attempt++) {
      const users = [...userMessages()] as HTMLElement[];
      const hit = users.find((u) => turnKey(u) === key);
      if (hit) {
        hit.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
        return;
      }
      const older = document.querySelector('[data-testid="load-older-messages-button"]') as HTMLElement | null;
      if (!older) break;
      if (attempt === 0) toast(t('loadingOlder'));
      older.click();
      await new Promise((r) => setTimeout(r, 450));
    }
    toast(t('turnNotFound', { n: index + 1 }), 'bad');
  }

  const parts: Part[] = [{ name: 'turns', on: ['conversation', 'feed', 'route'], run: renderTurns, off: ctx.removeOwn('[data-zg="turn"]') }];
  return {
    parts,
    scrollToTurn,
    dispose(): void {},
  };
}
