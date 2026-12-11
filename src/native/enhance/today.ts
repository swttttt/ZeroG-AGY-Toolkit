// Today's usage at a glance: a title bar button with today's cost or tokens, and a card with the
// day's figures, the selected model's quota and the last seven days.
import type { NativeFeed, NativeTodayReply } from '../../shared/api.js';
import { chartHead, keyWalk } from './charts.js';
import { el, icon, mark, setText, svgEl } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import type { Quota } from './quota.js';

export function createToday(ctx: EnhanceCtx, deps: Pick<Quota, 'quotaFor' | 'bucketMeter'>) {
  const { cfg, feed, rpc, schedule, pop, openPop, closePop, place, hoverPop, head, tiles, openZeroG } = ctx;
  const { t, num, compact, used, tokenTitle, money, pct } = ctx.fmt;
  const fmt = ctx.fmt;
  const { quotaFor, bucketMeter } = deps;
  let todayData: NativeTodayReply | null = null;
  let todayAsk = { at: 0, busy: false, failed: false };
  /** A run finished since the last reading: today's figures moved. */
  let todayStale = false;
  const TODAY_EVERY_MS = 5 * 60_000;
  const TODAY_FRESH_MS = 60_000;
  /** A reading that failed (ZeroG restarting, say) is tried again sooner. */
  const TODAY_RETRY_MS = 30_000;
  function askToday(force = false): void {
    if (todayAsk.busy) return;
    if (!force && Date.now() - todayAsk.at < (todayAsk.failed ? TODAY_RETRY_MS : TODAY_EVERY_MS)) return;
    const ask = { at: Date.now(), busy: true, failed: false };
    todayAsk = ask;
    todayStale = false;
    rpc<NativeTodayReply>('today', {}, 30_000)
      .then((r) => {
        if (todayAsk !== ask) return;
        todayData = r;
      })
      .catch(() => {
        ask.failed = true;
      })
      .finally(() => {
        ask.busy = false;
        schedule();
        // An open card shows the new reading in place.
        const p = pop();
        if (p?.owner === 'today') {
          p.el.replaceChildren();
          todayCard(p.el);
          place(p.el, p.anchor, p.prefer);
        }
      });
  }
  const todayTokens = (d: NativeTodayReply) => used(d.today);
  function renderToday(): void {
    const bar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    let btn = document.querySelector('[data-zg="today"]') as HTMLElement | null;
    if (!cfg().features.todayUsage || !bar) {
      btn?.remove();
      return;
    }
    askToday(todayStale && Date.now() - todayAsk.at >= TODAY_FRESH_MS);
    const holder = bar.firstElementChild ?? bar;
    if (!btn || btn.parentElement !== holder) {
      btn?.remove();
      btn = mark(el('button', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }), 'today');
      btn.append(icon('chart', 14), el('span', { class: 'zg-t' }));
      hoverPop(btn, 'today', todayCard);
      const self = btn;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = pop();
        if (open?.owner === 'today' && open.pinned) closePop();
        else openPop(self, 'today', todayCard, { pinned: true, prefer: 'below' });
      });
    }
    // Leftmost of ZeroG's title bar buttons.
    const qa = holder.querySelector(':scope > [data-zg="qa"]');
    if (qa ? btn.nextElementSibling !== qa : btn !== holder.firstElementChild) holder.insertBefore(btn, qa ?? holder.firstChild);
    const d = todayData;
    const text = d ? (d.cost ? `≈ ${money(d.cost)}` : d.today.calls ? t('tokensTotal', { n: compact(todayTokens(d)) }) : '') : '';
    setText(btn.querySelector('.zg-t') as HTMLElement, text);
    const label = d ? `${t('todayChip')}: ${t('tokensTotal', { n: compact(todayTokens(d)) })}${d.cost ? ` · ≈ ${money(d.cost)}` : ''}` : t('todayChip');
    if (btn.getAttribute('aria-label') !== label) {
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
  }
  function todayCard(box: HTMLElement): void {
    if (Date.now() - todayAsk.at >= TODAY_FRESH_MS) askToday(true);
    head(box, t('todayTitle'), { label: t('popMore'), run: () => void openZeroG('usage?range=today') }, t('todayNote'));
    const d = todayData;
    if (!d) {
      box.appendChild(el('div', { class: 'zg-later__msg' }, todayAsk.failed ? t('loadFailed') : t('loading')));
      return;
    }
    const prompt = d.today.input + d.today.cacheRead;
    const hit = prompt > 0 ? pct(d.today.cacheRead / prompt) : '';
    // One row of three: the cost the chip shows comes first; with it, the cache hit rate moves into the Token tooltip.
    tiles(box, [
      d.cost ? { label: t('statCost'), value: `≈ ${money(d.cost)}`, title: d.partial ? `${t('statCostNote')}\n${t('todayPartial')}` : t('statCostNote') } : null,
      {
        label: t('statTokens'),
        value: compact(todayTokens(d)),
        title: tokenTitle(d.today, d.cost && hit ? `${t('statCacheHit')} ${hit}` : ''),
      },
      { label: t('statCalls'), value: num(d.today.calls) },
      !d.cost && hit ? { label: t('statCacheHit'), value: hit, title: t('cacheHitHow') } : null,
    ]);
    weekChart(box, d.days);
    // The selected model's quota, the same bars as the overview panel.
    const trigger = document.querySelector('[data-testid="agent-input-box"] [data-testid="model-selector-trigger"]');
    const sel = trigger ? quotaFor(trigger.getAttribute('aria-label') ?? trigger.textContent ?? '') : null;
    const lead = sel && sel.buckets.length ? sel : (feed()?.quota ?? []).find((g) => g.buckets.length);
    if (lead) {
      const q = el('div', { class: 'zg-todayq' });
      q.appendChild(el('div', { class: 'zg-todayq__name' }, t('quotaTitle', { name: lead.name })));
      for (const b of lead.buckets) bucketMeter(q, b);
      box.appendChild(q);
    }
  }
  const WEEK_H = 44;
  /** Tokens per day for the last 7 days, today in the accent colour; pointing at a day reads it out. */
  function weekChart(box: HTMLElement, days: NativeTodayReply['days']): void {
    if (!days.length) return;
    const wrap = el('div', { class: 'zg-week' });
    wrap.appendChild(chartHead(t('todayWeek')));
    const W = 280;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${WEEK_H}`, width: '100%', height: WEEK_H, preserveAspectRatio: 'none', class: 'zg-chart', tabindex: 0, role: 'img' });
    const top = Math.max(1, ...days.map((x) => x.tokens));
    const slotW = W / days.length;
    const bw = Math.min(22, slotW - 8);
    const cols: SVGGElement[] = [];
    days.forEach((x, i) => {
      const g = svgEl('g', { class: 'zg-col' });
      const h = x.tokens > 0 ? Math.max(2, (x.tokens / top) * WEEK_H) : 1;
      g.appendChild(svgEl('rect', { x: (i * slotW + (slotW - bw) / 2).toFixed(1), y: (WEEK_H - h).toFixed(1), width: bw.toFixed(1), height: h.toFixed(1), rx: 2, 'data-k': i === days.length - 1 ? 'today' : 'day' }));
      svg.appendChild(g);
      cols.push(g);
    });
    const names = el('div', { class: 'zg-week__days', 'aria-hidden': 'true' });
    const dayOf = (date: string) => new Date(`${date}T12:00:00`);
    days.forEach((x, i) => names.appendChild(el('span', i === days.length - 1 ? { 'data-today': '' } : {}, i === days.length - 1 ? t('todayTitle') : fmt.df({ weekday: 'narrow' }).format(dayOf(x.date)))));
    const read = el('div', { class: 'zg-chart__read' });
    const total = days.reduce((n, x) => n + x.tokens, 0);
    const rest = t('todayWeekSum', { tok: compact(total), avg: compact(Math.round(total / days.length)) });
    read.textContent = rest;
    svg.setAttribute('aria-label', `${t('todayWeek')}: ${rest}`);
    wrap.append(svg, names, read);
    box.appendChild(wrap);
    let on = -1;
    const show = (i: number) => {
      if (i === on) return;
      if (on >= 0) cols[on]?.removeAttribute('data-on');
      on = i;
      if (i < 0) {
        svg.removeAttribute('data-hover');
        read.removeAttribute('data-on');
        read.textContent = rest;
        return;
      }
      cols[i]!.setAttribute('data-on', '');
      svg.setAttribute('data-hover', '');
      read.setAttribute('data-on', '');
      const x = days[i]!;
      const when = fmt.df({ month: 'short', day: 'numeric', weekday: 'short' }).format(dayOf(x.date));
      read.textContent = t('todayDayRead', { d: when, tok: t('tokensTotal', { n: compact(x.tokens) }), n: num(x.calls) });
    };
    svg.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      if (r.width) show(Math.max(0, Math.min(days.length - 1, Math.floor((((ev as MouseEvent).clientX - r.left) / r.width) * days.length))));
    });
    svg.addEventListener('mouseleave', () => show(-1));
    keyWalk(svg, days.length, () => on, show);
  }

  const parts: Part[] = [{ name: 'today', on: ['titlebar', 'sidebar', 'feed', 'route'], run: renderToday, off: ctx.removeOwn('[data-zg="today"]') }];
  return {
    parts,
    feed(next: NativeFeed, prev: NativeFeed | null): void {
      if (Object.keys(prev?.rows ?? {}).some((id) => !next.rows[id])) todayStale = true;
    },
    dispose(): void {
      todayData = null;
      todayAsk = { at: 0, busy: false, failed: false };
      todayStale = false;
    },
  };
}
