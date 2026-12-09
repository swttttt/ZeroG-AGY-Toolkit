// Charts in the cards of the in-window components: per-call cache and speed of a turn.
import type { NativeCall } from '../../shared/api.js';
import { el, svgEl } from './dom.js';
import type { Format } from './format.js';

export function chartHead(title: string, right?: Node): HTMLElement {
  const h = el('div', { class: 'zg-chart__head' });
  h.appendChild(el('span', { class: 'zg-chart__title' }, title));
  if (right) h.appendChild(right);
  return h;
}

export function legend(items: Array<[string, string]>): HTMLElement {
  const l = el('span', { class: 'zg-legend' });
  for (const [kind, label] of items) {
    const item = el('span');
    item.append(el('i', { 'data-k': kind, 'aria-hidden': 'true' }), document.createTextNode(label));
    l.appendChild(item);
  }
  return l;
}

/** Arrow keys walk the chart one call at a time, Home and End jump to the ends. */
export function keyWalk(svg: Element, n: number, cur: () => number, show: (i: number) => void): void {
  svg.addEventListener('keydown', (ev) => {
    const e = ev as KeyboardEvent;
    const i = cur();
    const next = e.key === 'ArrowLeft' ? (i < 0 ? n - 1 : Math.max(0, i - 1)) : e.key === 'ArrowRight' ? (i < 0 ? 0 : Math.min(n - 1, i + 1)) : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    show(next);
  });
  svg.addEventListener('blur', () => show(-1));
}

/** The largest of 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × 10ⁿ at or above v: a round top for an axis. */
export function niceTop(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export const medianOf = (xs: readonly number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
};

/** The charts that read numbers out, in the language in force (`lang`). */
export function createCharts({ t, num, compact, secs, pct }: Format, lang: () => string) {
  const timeOf = (iso: string | undefined) => {
    const d = new Date(iso ?? '');
    return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat(lang(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d) : null;
  };
  /**
   * The prompt of each call in a turn: what came from the cache at the bottom, new input on top,
   * one column per call, all on one scale. Pointing at a column reads that call out.
   */
  const CACHE_CHART_H = 56;
  function cacheChart(slot: HTMLElement, calls: readonly NativeCall[]): void {
    if (!calls.length) {
      slot.appendChild(el('span', { class: 'zg-later__msg' }, t('chartNoCalls')));
      return;
    }
    slot.appendChild(chartHead(t('cacheChartTitle'), legend([['hit', t('cacheHit')], ['new', t('cacheNew')]])));
    const W = Math.round(slot.getBoundingClientRect().width) || 320;
    const H = CACHE_CHART_H;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, preserveAspectRatio: 'none', class: 'zg-chart', tabindex: 0, role: 'img' });
    const top = Math.max(1, ...calls.map((c) => c.input + c.cacheRead));
    const slotW = W / calls.length;
    const gap = slotW >= 6 ? 2 : slotW >= 3 ? 1 : 0;
    const bw = Math.max(1, Math.min(12, slotW - gap));
    const rx = Math.min(1.5, bw / 2);
    const cols: SVGGElement[] = [];
    calls.forEach((c, i) => {
      const g = svgEl('g', { class: 'zg-col' });
      const x = Math.round((i * slotW + (slotW - bw) / 2) * 10) / 10;
      const hHit = (c.cacheRead / top) * H;
      const hNew = (c.input / top) * H;
      // A thin gap of the card's own colour between the two parts of a column.
      const sep = hHit > 0 && hNew > 0 ? Math.min(1.5, hNew / 2) : 0;
      if (hHit > 0) g.appendChild(svgEl('rect', { x, y: (H - hHit).toFixed(1), width: bw, height: Math.max(0.75, hHit).toFixed(1), rx, 'data-k': 'hit' }));
      if (hNew > 0) g.appendChild(svgEl('rect', { x, y: (H - hHit - hNew).toFixed(1), width: bw, height: Math.max(0.75, hNew - sep).toFixed(1), rx, 'data-k': 'new' }));
      svg.appendChild(g);
      cols.push(g);
    });
    const read = el('div', { class: 'zg-chart__read' });
    const hit = calls.reduce((n, c) => n + c.cacheRead, 0);
    const prompt = calls.reduce((n, c) => n + c.cacheRead + c.input, 0);
    const rest = t('cacheChartSum', { n: num(calls.length), p: prompt ? pct(hit / prompt) : '—' });
    read.textContent = rest;
    svg.setAttribute('aria-label', `${t('cacheChartTitle')}: ${rest}`);
    slot.append(svg, read);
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
      const c = calls[i]!;
      read.textContent = t('cacheCallRead', { n: num(c.n), step: num(c.step), hit: compact(c.cacheRead), fresh: compact(c.input), out: compact(c.output) });
    };
    svg.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      if (r.width) show(Math.max(0, Math.min(calls.length - 1, Math.floor((((ev as MouseEvent).clientX - r.left) / r.width) * calls.length))));
    });
    svg.addEventListener('mouseleave', () => show(-1));
    keyWalk(svg, calls.length, () => on, show);
  }
  /**
   * Output speed (or time to first token) of the conversation's calls in order: a dot per call,
   * a line for the moving average, retried calls ringed. A crosshair reads one call out.
   */
  let speedMetric: 'tps' | 'ttft' = 'tps';
  const SPEED_POINTS = 300;
  const SPEED_AVG = 5;
  const SPEED_H = 84;
  function speedChart(slot: HTMLElement, all: readonly NativeCall[]): void {
    const seg = el('span', { class: 'zg-seg', role: 'group' });
    const body = el('div');
    const metrics = ['tps', 'ttft'] as const;
    const btns = metrics.map((m) => el('button', { type: 'button', 'aria-pressed': String(m === speedMetric) }, m === 'tps' ? t('statSpeed') : t('statTtft')));
    btns.forEach((b, k) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        speedMetric = metrics[k]!;
        for (const x of btns) x.setAttribute('aria-pressed', String(x === b));
        draw();
      }),
    );
    seg.append(...btns);
    slot.append(chartHead(t('speedChartTitle'), seg), body);
    const W = Math.round(slot.getBoundingClientRect().width) || 320;
    const draw = (): void => {
      body.replaceChildren();
      const metric = speedMetric;
      const metricOf = (c: NativeCall) => (metric === 'tps' ? c.tps : c.ttftMs);
      const timed = all.filter((c) => metricOf(c) !== undefined);
      const pts = timed.slice(-SPEED_POINTS);
      if (pts.length < 2) {
        body.appendChild(el('span', { class: 'zg-later__msg' }, t('speedFew')));
        return;
      }
      const vals = pts.map((c) => metricOf(c)!);
      const fmt = (v: number) => (metric === 'tps' ? t('tps', { n: num(Math.round(v)) }) : secs(v));
      const top = niceTop(Math.max(...vals));
      const H = SPEED_H;
      const padT = 13;
      const padB = 3;
      const y = (v: number) => padT + (1 - v / top) * (H - padT - padB);
      const x = (i: number) => 3 + (i / (pts.length - 1)) * (W - 6);
      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, preserveAspectRatio: 'none', class: 'zg-chart', tabindex: 0, role: 'img' });
      svg.append(
        svgEl('line', { x1: 0, x2: W, y1: y(top), y2: y(top), class: 'zg-grid' }),
        svgEl('line', { x1: 0, x2: W, y1: y(top / 2), y2: y(top / 2), class: 'zg-grid' }),
        svgEl('line', { x1: 0, x2: W, y1: y(0), y2: y(0), class: 'zg-base' }),
      );
      const axis = svgEl('text', { x: 0, y: 9, class: 'zg-axis' });
      axis.textContent = fmt(top);
      svg.appendChild(axis);
      const r = pts.length > 120 ? 1.5 : 2;
      pts.forEach((c, i) => svg.appendChild(svgEl('circle', { cx: x(i).toFixed(1), cy: y(vals[i]!).toFixed(1), r: c.retries ? r + 1.5 : r, class: c.retries ? 'zg-pt zg-pt--retry' : 'zg-pt' })));
      const avg: string[] = [];
      let sum = 0;
      vals.forEach((v, i) => {
        sum += v;
        if (i >= SPEED_AVG) sum -= vals[i - SPEED_AVG]!;
        avg.push(`${x(i).toFixed(1)},${y(sum / Math.min(i + 1, SPEED_AVG)).toFixed(1)}`);
      });
      svg.appendChild(svgEl('polyline', { points: avg.join(' '), class: 'zg-avg' }));
      const cross = svgEl('line', { y1: padT - 3, y2: H, class: 'zg-cross', 'data-off': '' });
      const dot = svgEl('circle', { r: 3.5, class: 'zg-focus', 'data-off': '' });
      svg.append(cross, dot);
      const retried = pts.some((c) => c.retries > 0);
      const foot = el('div', { class: 'zg-chart__foot' });
      foot.appendChild(legend([['pt', t('speedPoint')], ['avg', t('speedAvg', { n: num(SPEED_AVG) })], ...(retried ? [['retry', t('speedRetried')] as [string, string]] : [])]));
      const read = el('div', { class: 'zg-chart__read' });
      const rest = [t('speedSum', { n: num(pts.length), median: fmt(medianOf(vals)) }), timed.length > pts.length ? t('speedLatest', { n: num(pts.length) }) : ''].filter(Boolean).join(' · ');
      read.textContent = rest;
      svg.setAttribute('aria-label', `${metric === 'tps' ? t('statSpeed') : t('statTtft')}: ${rest}`);
      body.append(svg, foot, read);
      let on = -1;
      const show = (i: number) => {
        if (i === on) return;
        on = i;
        if (i < 0) {
          cross.setAttribute('data-off', '');
          dot.setAttribute('data-off', '');
          read.removeAttribute('data-on');
          read.textContent = rest;
          return;
        }
        const c = pts[i]!;
        const cx = x(i).toFixed(1);
        cross.setAttribute('x1', cx);
        cross.setAttribute('x2', cx);
        dot.setAttribute('cx', cx);
        dot.setAttribute('cy', y(vals[i]!).toFixed(1));
        cross.removeAttribute('data-off');
        dot.removeAttribute('data-off');
        read.setAttribute('data-on', '');
        const bits = [t('callN', { n: num(c.n) }), timeOf(c.at), c.model, fmt(vals[i]!)];
        if (metric === 'tps' && c.ttftMs !== undefined) bits.push(`${t('statTtft')} ${secs(c.ttftMs)}`);
        if (c.retries) bits.push(t('replyRetries', { n: num(c.retries) }));
        read.textContent = bits.filter(Boolean).join(' · ');
      };
      svg.addEventListener('mousemove', (ev) => {
        const b = svg.getBoundingClientRect();
        if (!b.width) return;
        const px = (((ev as MouseEvent).clientX - b.left) / b.width) * W;
        show(Math.max(0, Math.min(pts.length - 1, Math.round(((px - 3) / (W - 6)) * (pts.length - 1)))));
      });
      svg.addEventListener('mouseleave', () => show(-1));
      keyWalk(svg, pts.length, () => on, show);
    };
    draw();
  }
  return { cacheChart, speedChart };
}
