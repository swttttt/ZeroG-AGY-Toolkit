// Subagents: their figures (model, tokens, cost, context) on Antigravity's own rows in the overview
// panel, with a card of the rest on hover.
import type { NativeConversationFeed, NativeSubagentStats, NativeSubagentsReply } from '../../shared/api.js';
import { ctxTone } from './context.js';
import { el, mark } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import { ovOn } from './overview.js';

export function createSubagents(ctx: EnhanceCtx) {
  const { cfg, currentConv, rpc, schedule, hoverPop, head, tiles, meter } = ctx;
  const { t, num, compact, used, tokenTitle, money, pct, secs, ago } = ctx.fmt;
  let subData = new Map<string, NativeSubagentStats>();
  let subAsk = { conv: '', key: '', at: 0, busy: false };
  const SUB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  /** Model labels compare as written, effort included: "(High)" and "(Low)" are different runs. */
  function modelKey(label: string): string {
    return label.trim().toLowerCase();
  }
  function renderSubagents(): void {
    const conv = currentConv();
    const nodes = [...document.querySelectorAll('[data-testid="subagent-node"][data-cascade-id]')] as HTMLElement[];
    if (!conv || !ovOn(cfg(), 'subagents')) {
      for (const e of document.querySelectorAll('[data-zg="ov-sub"]')) e.remove();
      return;
    }
    if (subAsk.conv !== conv.id) {
      subData = new Map();
      subAsk = { conv: conv.id, key: '', at: 0, busy: false };
    }
    const ids = [...new Set(nodes.map((n) => (n.getAttribute('data-cascade-id') ?? '').toLowerCase()).filter((x) => SUB_ID.test(x)))];
    if (ids.length) askSubagents(conv, ids);
    const parentModel = conv.context?.model ? modelKey(conv.context.model) : '';
    for (const node of nodes) {
      const id = (node.getAttribute('data-cascade-id') ?? '').toLowerCase();
      const st = subData.get(id);
      let line = node.querySelector(':scope > [data-zg="ov-sub"]') as HTMLElement | null;
      // Antigravity may reuse a row for another subagent: the line goes with the id it was made for.
      if (line && line.getAttribute('data-sub') !== id) {
        line.remove();
        line = null;
      }
      if (!st) {
        line?.remove();
        continue;
      }
      if (!line) {
        line = mark(el('div', { 'data-sub': id }), 'ov-sub');
        node.appendChild(line);
        hoverPop(line, `sub:${id}`, subCard(id));
      }
      const sig = JSON.stringify([st, parentModel]);
      if (line.getAttribute('data-sig') === sig) continue;
      line.setAttribute('data-sig', sig);
      const parts: HTMLElement[] = [];
      const model = st.models[0]?.label;
      if (model && (st.models.length > 1 || modelKey(model) !== parentModel)) parts.push(el('span', { class: 'zg-sub__model', title: st.models.map((m) => m.label).join(', ') }, st.models.length > 1 ? t('replyModels', { model, n: num(st.models.length - 1) }) : model));
      parts.push(el('span', { title: tokenTitle(st) }, t('tokensTotal', { n: compact(used(st)) })));
      if (st.cost) parts.push(el('span', {}, `≈ ${money(st.cost)}`));
      if (st.context) {
        const tone = ctxTone(st.context.severity);
        parts.push(el('span', tone !== 'ok' ? { 'data-tone': tone } : {}, t('subContext', { p: pct(Math.min(1, st.context.utilization)) })));
      }
      line.replaceChildren();
      parts.forEach((p, i) => {
        if (i) line!.appendChild(el('span', { class: 'zg-sep', 'aria-hidden': 'true' }, '·'));
        line!.appendChild(p);
      });
    }
    for (const e of document.querySelectorAll('[data-zg="ov-sub"]')) if (!e.parentElement?.matches('[data-testid="subagent-node"]')) e.remove();
  }
  /** One request at a time; again every few seconds while the conversation runs, rarely once it is idle. */
  function askSubagents(conv: NativeConversationFeed, ids: string[]): void {
    const key = [...ids].sort().join(',');
    const every = conv.state === 'running' || conv.state === 'waiting' ? 6000 : 60_000;
    if (subAsk.busy || (key === subAsk.key && Date.now() - subAsk.at < every)) return;
    const ask = subAsk;
    ask.busy = true;
    ask.key = key;
    ask.at = Date.now();
    rpc<NativeSubagentsReply>('subagents', { id: conv.id, ids: ids.slice(0, 24) })
      .then((r) => {
        if (subAsk !== ask) return;
        for (const it of r.items ?? []) subData.set(it.id, it);
        schedule();
      })
      .catch(() => {})
      .finally(() => {
        ask.busy = false;
      });
  }
  function subCard(id: string) {
    return (box: HTMLElement) => {
      const st = subData.get(id);
      if (!st) return;
      head(box, t('subTitle'), undefined, t('subNote'));
      const prompt = st.input + st.cacheRead;
      tiles(box, [
        { label: t('statCalls'), value: num(st.calls), ...(st.retries ? { title: t('replyRetries', { n: num(st.retries) }) } : {}) },
        {
          label: t('statTokens'),
          value: compact(used(st)),
          title: tokenTitle(st),
        },
        prompt > 0 ? { label: t('statCacheHit'), value: pct(st.cacheRead / prompt), title: t('cacheHitHow') } : null,
        st.cost ? { label: t('statCost'), value: `≈ ${money(st.cost)}`, title: t('statCostNote') } : null,
        st.tps !== undefined ? { label: t('statSpeed'), value: t('tps', { n: num(Math.round(st.tps)) }), title: t('replyMedian') } : null,
        st.ttftMs !== undefined ? { label: t('statTtft'), value: secs(st.ttftMs), title: t('replyMedian') } : null,
      ]);
      if (st.context) {
        const c = st.context;
        meter(box, { label: t('ctxTitle'), detail: `${compact(c.used)} / ${compact(c.max)}`, value: pct(Math.min(1, c.utilization)), fraction: c.utilization, tone: ctxTone(c.severity) });
      }
      // The model is named here even when the row leaves it out for being the conversation's own.
      if (st.models.length) box.appendChild(el('div', { class: 'zg-pop__line' }, t('replyModelsList', { list: st.models.length > 1 ? st.models.map((m) => `${m.label} × ${num(m.calls)}`).join(' · ') : st.models[0]!.label })));
      const when = ago(st.at);
      if (when) box.appendChild(el('div', { class: 'zg-pop__line' }, t('subLast', { t: when })));
    };
  }

  const parts: Part[] = [{ name: 'subagents', on: ['overview', 'feed', 'route'], run: renderSubagents, off: ctx.removeOwn('[data-zg="ov-sub"]') }];
  return {
    parts,
    dispose(): void {
      subData = new Map();
      subAsk = { conv: '', key: '', at: 0, busy: false };
    },
  };
}
