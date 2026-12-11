// A line under each finished reply: model, tokens, cache and cost, with the turn's card on hover.
import type { NativeConversationFeed, NativeTurnSummary } from '../../shared/api.js';
import type { Calls } from './calls.js';
import { el, mark } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';

export function createReplies(ctx: EnhanceCtx, deps: Pick<Calls, 'later' | 'callsFor' | 'cacheChart'>) {
  const { cfg, cssOf, currentConv, pop, openPop, hoverPop, head, tiles, openZeroG } = ctx;
  const { t, num, compact, used, tokenTitle, money, pct, secs } = ctx.fmt;
  const { later, callsFor, cacheChart } = deps;
  /**
   * Antigravity numbers every agent message with its step (data-step-index); ZeroG's turns carry
   * the same numbers, so each turn's line goes under its last message without matching text.
   */
  function isHorizontalFlex(node: Element): boolean {
    const display = cssOf(node, 'display');
    return (display === 'flex' || display === 'inline-flex') && !cssOf(node, 'flexDirection').startsWith('column');
  }
  /**
   * Picks the vertical container inside a `[data-step-index]` block where the reply line belongs.
   * When Antigravity renders `[data-step-index]` as a horizontal flex row, appending directly onto
   * it places the line beside the reply text, squeezing prose left and stretching the button tall.
   */
  function replyMount(host: Element): { target: Element; wrap: boolean } {
    if (!isHorizontalFlex(host)) return { target: host, wrap: false };
    const response = host.querySelector('[data-testid="planner-response-text"]');
    if (response) {
      let cur: Element | null = response;
      let vertical: Element | null = null;
      while (cur && cur !== host) {
        if (!isHorizontalFlex(cur)) vertical = cur;
        cur = cur.parentElement;
      }
      if (vertical) return { target: vertical, wrap: false };
    }
    const kids = [...host.children].filter((c) => !c.hasAttribute('data-zg'));
    if (kids.length === 1 && !isHorizontalFlex(kids[0]!)) return { target: kids[0]!, wrap: false };
    return { target: host, wrap: true };
  }
  /** Where each step block's line goes, worked out once per block: finding it takes computed styles. */
  let replyMounts = new WeakMap<Element, { target: Element; wrap: boolean }>();
  /** The lines this pass writes, found by its reads (measureReplies); null when there are none to show. */
  let replyPlan: { conv: NativeConversationFeed; lines: Array<{ s: NativeTurnSummary; target: Element; wrap: boolean }> } | null = null;
  function mountOf(host: Element): { target: Element; wrap: boolean } {
    const known = replyMounts.get(host);
    if (known && (known.target === host || (known.target.isConnected && host.contains(known.target)))) return known;
    const mount = replyMount(host);
    replyMounts.set(host, mount);
    return mount;
  }
  function measureReplies(): void {
    replyPlan = null;
    const conv = currentConv();
    if (!cfg().features.replyStats || !conv || !conv.summaries.some((s) => s.usage)) return;
    // Each step's outermost block by its number, once: a turn's line goes under the last block in its range.
    const byStep = new Map<number, Element>();
    for (const e of document.querySelectorAll('[data-step-index]')) {
      if (e.closest('[data-zg]')) continue;
      const n = Number(e.getAttribute('data-step-index'));
      if (!Number.isInteger(n) || n < 0 || byStep.has(n)) continue;
      // The outermost element of a step: an inner one with the same number would split the line off.
      if (e.parentElement?.closest(`[data-step-index="${n}"]`)) continue;
      byStep.set(n, e);
    }
    const steps = [...byStep.keys()].sort((a, b) => a - b);
    const busy = conv.state === 'running' || conv.state === 'waiting';
    const last = conv.summaries[conv.summaries.length - 1];
    const lines: Array<{ s: NativeTurnSummary; target: Element; wrap: boolean }> = [];
    for (const s of conv.summaries) {
      // The turn still running gets its line once it is done: its figures change with every call.
      if (!s.usage || (busy && s === last)) continue;
      // The highest step number at or below the turn's last step.
      let lo = 0;
      let hi = steps.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (steps[mid]! <= s.endStep) lo = mid + 1;
        else hi = mid;
      }
      const n = steps[lo - 1];
      if (n === undefined || n < s.step) continue;
      lines.push({ s, ...mountOf(byStep.get(n)!) });
    }
    replyPlan = { conv, lines };
  }
  function renderReplies(): void {
    const plan = replyPlan;
    replyPlan = null;
    const lines = [...document.querySelectorAll('[data-zg="reply"]')];
    if (!plan) {
      for (const l of lines) l.remove();
      for (const e of document.querySelectorAll('[data-zg-rwrap]')) e.removeAttribute('data-zg-rwrap');
      return;
    }
    const { conv } = plan;
    const keep = new Set<Element>();
    const wrapped = new Set<Element>();
    for (const { s, target, wrap } of plan.lines) {
      const u = s.usage!;
      if (wrap) {
        target.setAttribute('data-zg-rwrap', '');
        wrapped.add(target);
      }
      let line = ([...target.children].find((c) => c.getAttribute('data-zg') === 'reply') as HTMLElement | undefined) ?? null;
      if (!line) line = mark(el('div'), 'reply');
      if (target.lastElementChild !== line) target.appendChild(line);
      keep.add(line);
      const sig = JSON.stringify([conv.id, s.index, u]);
      if (line.getAttribute('data-sig') === sig) continue;
      const open = pop();
      if (open && line.contains(open.anchor)) continue;
      line.setAttribute('data-sig', sig);
      const btn = el('button', { type: 'button', 'aria-label': t('replyTitle', { n: num(s.index + 1) }) });
      const parts: HTMLElement[] = [];
      const model = u.models[0]?.label;
      if (model) parts.push(el('span', { class: 'zg-reply__model' }, u.models.length > 1 ? t('replyModels', { model, n: num(u.models.length - 1) }) : model));
      parts.push(el('span', { title: tokenTitle(u) }, t('tokensTotal', { n: compact(used(u)) })));
      const prompt = u.input + u.cacheRead;
      if (prompt > 0) {
        const c = el('span', { class: 'zg-reply__cache' });
        c.append(miniBar(u.cacheRead / prompt), document.createTextNode(t('replyCache', { p: pct(u.cacheRead / prompt) })));
        parts.push(c);
      }
      if (u.cost) parts.push(el('span', {}, `≈ ${money(u.cost)}`));
      parts.forEach((p, i) => {
        if (i) btn.appendChild(el('span', { class: 'zg-sep', 'aria-hidden': 'true' }, '·'));
        btn.appendChild(p);
      });
      const card = replyCard(conv.id, s.index);
      hoverPop(btn, 'reply', card);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(btn, 'reply', card, { pinned: true });
      });
      line.replaceChildren(btn);
    }
    for (const l of lines) if (!keep.has(l)) l.remove();
    for (const e of document.querySelectorAll('[data-zg-rwrap]')) if (!wrapped.has(e)) e.removeAttribute('data-zg-rwrap');
  }
  function miniBar(fraction: number): HTMLElement {
    const bar = el('i', { class: 'zg-mini', 'aria-hidden': 'true' });
    const fill = el('i');
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
    bar.appendChild(fill);
    return bar;
  }
  /** One turn's calls in figures, then each call's prompt split into cache hits and new input. */
  function replyCard(convId: string, index: number) {
    return (box: HTMLElement) => {
      const conv = currentConv();
      const s = conv && conv.id === convId ? conv.summaries.find((x) => x.index === index) : undefined;
      const u = s?.usage;
      if (!conv || !s || !u) return;
      head(box, t('replyTitle', { n: num(index + 1) }), { label: t('qaDetails'), run: () => void openZeroG(`sessions?id=${conv.id}`) }, t('replyNote'));
      const prompt = u.input + u.cacheRead;
      tiles(box, [
        { label: t('statCalls'), value: num(u.calls), ...(u.retries ? { title: t('replyRetries', { n: num(u.retries) }) } : {}) },
        {
          label: t('statTokens'),
          value: compact(used(u)),
          title: tokenTitle(u),
        },
        prompt > 0 ? { label: t('statCacheHit'), value: pct(u.cacheRead / prompt), title: t('cacheHitHow') } : null,
        u.cost ? { label: t('statCost'), value: `≈ ${money(u.cost)}`, title: t('statCostNote') } : null,
        u.tps !== undefined ? { label: t('statSpeed'), value: t('tps', { n: num(Math.round(u.tps)) }), title: t('replyMedian') } : null,
        u.ttftMs !== undefined ? { label: t('statTtft'), value: secs(u.ttftMs), title: t('replyMedian') } : null,
      ]);
      if (u.models.length > 1) box.appendChild(el('div', { class: 'zg-pop__line' }, t('replyModelsList', { list: u.models.map((m) => `${m.label} × ${num(m.calls)}`).join(' · ') })));
      later(box, callsFor(conv), 112, (slot, data) => cacheChart(slot, data.calls.filter((c) => c.step >= s.step && c.step <= s.endStep)));
    };
  }

  const parts: Part[] = [{ name: 'replies', on: ['conversation', 'feed', 'route'], measure: measureReplies, run: renderReplies, off: ctx.removeOwn('[data-zg="reply"]') }];
  return {
    parts,
    dispose(): void {
      replyPlan = null;
      replyMounts = new WeakMap();
      try {
        for (const e of document.querySelectorAll('[data-zg-rwrap]')) e.removeAttribute('data-zg-rwrap');
      } catch {
        // best effort: cleanup never throws into the host
      }
    },
  };
}
