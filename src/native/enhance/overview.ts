// ZeroG's sections in Antigravity's overview panel: 任务 (what the latest run is doing, its plan and
// its steps) and 上下文 (what the context holds), built from the panel's own classes.
import type { NativeConversationFeed, NativeTaskFeed, ToolKind } from '../../shared/api.js';
import { chartHead, keyWalk, legend } from './charts.js';
import { ctxTone } from './context.js';
import { el, icon, mark, setText, svgEl } from './dom.js';
import type { EnhanceCtx, LivePhase, Part } from './feature.js';
import { KIND_KEY } from './icons.js';
import type { EnhanceConfig } from './types.js';
import { PHASE_KEY } from './visuals.js';

/** Whether a part of ZeroG's overview additions is on: the overview switch and its own. */
export function ovOn(cfg: EnhanceConfig, part: 'context' | 'task' | 'subagents' | 'keepOpen'): boolean {
  return cfg.features.overview && (cfg.ov ? cfg.ov[part] : true);
}

export function createOverview(ctx: EnhanceCtx, deps: { contextBody(b: HTMLElement, c: NonNullable<NativeConversationFeed['context']>): void }) {
  const { cfg, currentConv, livePhase, safe, openZeroG } = ctx;
  const { t, num, pct, secs, duration, clock, ago } = ctx.fmt;
  const { contextBody } = deps;
  /** Live clocks in the overview's 任务 section. */
  let ovTimer: ReturnType<typeof setInterval> | null = null;
  /**
   * Antigravity's overview panel (the 概览 card from the title bar) lists its own sections:
   * 子智能体, 后台任务… ZeroG adds 上下文 as the last one, built from the panel's own classes
   * so it looks, hovers and folds the same. Open or folded is remembered for this window only.
   */
  const OV = {
    section: 'p-1',
    head: 'flex w-full items-center gap-1.5 rounded-lg border-none text-left outline-none focus-visible:ring-1 focus-visible:ring-ring bg-transparent py-1 pl-2 pr-1.5 group cursor-pointer',
    label: 'agy-hover-label text-sm opacity-50 font-medium select-none group-hover:opacity-100 transition-opacity',
    badge: 'text-[10px] font-medium opacity-50 bg-border rounded-full px-1.5 py-0.5 leading-none group-hover:opacity-100 transition-opacity',
    chevron: 'shrink-0 text-muted-foreground group-hover:text-secondary-foreground transition-[color,opacity,transform] duration-150 can-hover:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 transition-opacity',
  };
  /** Open or folded, per section, for this window only. */
  let ovOpen: Record<string, boolean> = {};
  const OV_ORDER = ['ov-task', 'ov'];
  function overviewList(): HTMLElement | null {
    const panel = document.querySelector('[data-testid="overview-panel"]');
    if (!panel) return null;
    const row = panel.querySelector('[data-testid^="overview-panel-row-"]');
    const list = row?.parentElement?.parentElement;
    if (list && list !== panel && panel.contains(list)) return list as HTMLElement;
    return ([...panel.children].find((c) => c.classList.contains('overflow-y-auto')) as HTMLElement | undefined) ?? null;
  }
  interface OvSection {
    name: string;
    label: string;
    badge: string;
    badgeTitle?: string;
    tone?: string;
    /** What the section shows; it is rebuilt only when this changes. */
    sig: unknown;
    fill: (body: HTMLElement) => void;
  }
  function renderOverview(): void {
    const list = overviewList();
    const conv = currentConv();
    const want: OvSection[] = [];
    if (list && conv && cfg().features.overview) {
      const task = ovOn(cfg(), 'task') ? taskSection(conv) : null;
      const ctx = ovOn(cfg(), 'context') ? ctxSection(conv) : null;
      for (const x of [task, ctx]) if (x) want.push(x);
    }
    const names = new Set(want.map((w) => w.name));
    for (const n of OV_ORDER) if (!names.has(n)) for (const e of document.querySelectorAll(`[data-zg="${n}"]`)) e.remove();
    if (list && want.length) {
      // A section of Antigravity's own, when there is one, gives the exact classes (flat or card layout).
      const peer = [...list.children].find((c) => !c.hasAttribute('data-zg') && c.firstElementChild?.matches('button[aria-expanded]')) as HTMLElement | undefined;
      const hosts = want.map((w) => ovSection(list, w, peer));
      // Ours stay last and in this order, below any section Antigravity adds.
      const tail = [...list.children].slice(-hosts.length);
      if (hosts.some((h, i) => tail[i] !== h)) for (const h of hosts) list.appendChild(h);
    }
    tickOverview();
  }
  /** One of ZeroG's sections, built from the panel's own classes so it looks, hovers and folds the same. */
  function ovSection(list: HTMLElement, sec: OvSection, peer: HTMLElement | undefined): HTMLElement {
    let host = list.querySelector(`:scope > [data-zg="${sec.name}"]`) as HTMLElement | null;
    if (!host) {
      for (const e of document.querySelectorAll(`[data-zg="${sec.name}"]`)) e.remove();
      host = mark(el('div'), sec.name);
      list.appendChild(host);
    }
    const peerHead = peer?.firstElementChild as HTMLElement | undefined;
    const open = ovOpen[sec.name] !== false;
    const sig = JSON.stringify([sec.sig, sec.badge, sec.tone ?? '', open, peer?.className ?? '', peerHead?.className ?? '']);
    if (host.getAttribute('data-sig') === sig) return host;
    host.setAttribute('data-sig', sig);
    host.className = peer?.className || OV.section;
    const btn = el('button', { type: 'button', class: peerHead?.className || OV.head, 'aria-expanded': String(open) });
    const peerLabel = peerHead?.querySelector('.agy-hover-label') as HTMLElement | null;
    const peerBadge = peerLabel?.nextElementSibling?.tagName === 'SPAN' ? (peerLabel.nextElementSibling as HTMLElement) : null;
    const chevron = (peerHead?.querySelector(':scope > svg:last-child')?.cloneNode(true) as SVGElement | undefined) ?? icon('chevron', 16);
    chevron.setAttribute('class', OV.chevron);
    chevron.classList.toggle('rotate-90', open);
    chevron.setAttribute('data-zg-chev', '');
    btn.appendChild(el('span', { class: peerLabel?.className || OV.label }, sec.label));
    if (sec.badge) {
      const badge = el('span', { class: peerBadge?.className || OV.badge, 'data-zg-badge': '', ...(sec.tone && sec.tone !== 'ok' ? { 'data-tone': sec.tone } : {}) }, sec.badge);
      if (sec.badgeTitle) badge.title = sec.badgeTitle;
      btn.appendChild(badge);
    }
    btn.appendChild(chevron);
    btn.addEventListener('click', () => {
      ovOpen[sec.name] = !open;
      safe('overview', renderOverview);
    });
    const parts: HTMLElement[] = [btn];
    if (open) {
      const body = el('div', { class: 'zg-ov' });
      sec.fill(body);
      parts.push(body);
    }
    host.replaceChildren(...parts);
    return host;
  }
  /** The "all of it in ZeroG" link at the end of a section. */
  function ovMore(row: Element, route: string): void {
    const more = el('button', { type: 'button', class: 'zg-ov__more' }, t('popMore'));
    more.addEventListener('click', () => void openZeroG(route));
    row.appendChild(more);
  }
  function ctxSection(conv: NativeConversationFeed): OvSection | null {
    const ctx = conv.context;
    if (!ctx) return null;
    const id = conv.id;
    return {
      name: 'ov',
      label: t('ctxTitle'),
      badge: pct(Math.min(1, ctx.utilization)),
      tone: ctxTone(ctx.severity),
      sig: [id, ctx, ago(ctx.at)],
      fill: (body) => {
        contextBody(body, ctx);
        ovMore(body.querySelector('.zg-ctx__meta') ?? body.appendChild(el('div', { class: 'zg-ctx__meta' })), `context?session=${id}`);
      },
    };
  }

  // 任务: the latest run — what the agent is doing now, its plan, the steps so far.
  function taskSection(conv: NativeConversationFeed): OvSection | null {
    const task = conv.task;
    if (!task) return null;
    const ph = livePhase();
    const live = !!ph;
    const waiting = ph?.state === 'waiting';
    return {
      name: 'ov-task',
      label: t('ovTask'),
      badge: task.plan && task.plan.total ? `${num(task.plan.done)}/${num(task.plan.total)}` : num(task.steps),
      badgeTitle: task.plan && task.plan.total ? t('rowPlan', { done: task.plan.done, total: task.plan.total }) : t('steps', { n: num(task.steps) }),
      tone: waiting ? 'warn' : 'ok',
      sig: [conv.id, ph, task, live ? '' : ago(task.lastAt)],
      fill: (body) => taskBody(body, conv, task, ph),
    };
  }
  function taskBody(b: HTMLElement, conv: NativeConversationFeed, task: NativeTaskFeed, ph: LivePhase | null): void {
    b.classList.add('zg-task');
    const waiting = ph?.state === 'waiting';
    const row = el('div', { class: 'zg-task__now', 'data-state': ph ? ph.state : 'idle' });
    row.appendChild(el('i', { class: 'zg-task__dot', 'aria-hidden': 'true' }));
    const what = el('span', { class: 'zg-task__what' });
    const target = el('span', { class: 'zg-task__target' });
    const clk = el('span', { class: 'zg-task__clock' });
    if (ph) {
      const kind = waiting ? 'wait' : (task.current?.kind ?? ph.kind) && (task.current?.kind ?? ph.kind) !== 'other' ? (task.current?.kind ?? ph.kind)! : 'think';
      what.textContent = t(PHASE_KEY[kind] ?? 'phThink');
      const full = (task.current?.target ?? ph.target ?? '').trim();
      target.textContent = (kind === 'edit' || kind === 'read' ? fileOf(full) : full).slice(0, 80);
      if (full) target.title = full;
      // Waiting: since the step was reached. Working: since the message was sent.
      const since = waiting ? (task.current?.since ?? task.startedAt) : task.startedAt;
      const at = Date.parse(since ?? '');
      if (Number.isFinite(at)) {
        clk.setAttribute('data-zg-since', since!);
        clk.textContent = clock(Date.now() - at);
        clk.title = t(waiting ? 'rowWaitingTitle' : 'taskRunning');
      }
    } else {
      what.textContent = t('taskEnded');
      const when = ago(task.lastAt);
      if (when) target.textContent = when;
      const from = Date.parse(task.startedAt ?? '');
      const to = Date.parse(task.lastAt ?? '');
      if (Number.isFinite(from) && Number.isFinite(to) && to >= from) {
        clk.textContent = duration(to - from);
        clk.title = t('taskTook', { t: duration(to - from) });
      }
    }
    row.append(what, target, clk);
    b.appendChild(row);
    if (task.plan && task.plan.total) planBlock(b, task.plan);
    if (task.trail.length) trailBlock(b, task);
    const meta = el('div', { class: 'zg-ov__foot' });
    if (task.background) meta.appendChild(el('span', {}, t('rowBackground', { n: num(task.background) })));
    ovMore(meta, `sessions?id=${conv.id}`);
    b.appendChild(meta);
  }
  /** "D:/work/src/auth.ts" → "auth.ts"; anything else as it is. */
  function fileOf(path: string): string {
    return /[\\/]/.test(path) ? (path.split(/[\\/]/).filter(Boolean).pop() ?? path) : path;
  }
  /** The plan: a bar with one segment per item, then the item in hand with its neighbours. */
  function planBlock(b: HTMLElement, plan: NonNullable<NativeTaskFeed['plan']>): void {
    const wrap = el('div', { class: 'zg-plan' });
    const top = el('div', { class: 'zg-plan__head' });
    top.append(el('span', {}, t('taskPlan')), el('span', { class: 'zg-plan__n' }, `${num(plan.done)}/${num(plan.total)}`));
    const bar = el('div', { class: 'zg-plan__bar', role: 'img', 'aria-label': t('rowPlan', { done: plan.done, total: plan.total }) });
    for (const it of plan.items) bar.appendChild(el('i', { 'data-s': it.status }));
    wrap.append(top, bar);
    const active = plan.items.findIndex((i) => i.status === 'active');
    const open = plan.items.findIndex((i) => i.status !== 'done');
    const focus = active >= 0 ? active : open >= 0 ? open : plan.items.length - 1;
    const from = Math.max(0, Math.min(focus - 1, plan.items.length - PLAN_SHOWN));
    const to = Math.min(plan.items.length, from + PLAN_SHOWN);
    const list = el('ol', { class: 'zg-plan__list' });
    if (from > 0) list.appendChild(el('li', { class: 'zg-plan__more' }, t('taskPlanBefore', { n: num(from) })));
    for (let i = from; i < to; i++) {
      const it = plan.items[i]!;
      const li = el('li', { 'data-s': it.status, title: it.title });
      li.append(el('i', { class: 'zg-plan__mark', 'aria-hidden': 'true' }), el('span', {}, it.title));
      list.appendChild(li);
    }
    if (to < plan.items.length) list.appendChild(el('li', { class: 'zg-plan__more' }, t('taskPlanAfter', { n: num(plan.items.length - to) })));
    wrap.appendChild(list);
    b.appendChild(wrap);
  }
  const PLAN_SHOWN = 5;
  /** Changes, commands and everything that only looks: three tones, so the run's rhythm reads at a glance. */
  const trailTone = (kind: ToolKind) => (kind === 'edit' ? 'change' : kind === 'command' ? 'run' : 'look');
  const TRAIL_H = 14;
  /** The run's tool steps in order, one cell each; hover or arrow keys read each step. */
  function trailBlock(b: HTMLElement, task: NativeTaskFeed): void {
    const wrap = el('div', { class: 'zg-trail' });
    const steps = task.trail;
    const keys: Array<[string, string]> = [['change', t('taskChange')], ['run', t('kCommand')], ['look', t('taskLook')]];
    if (task.errors) keys.push(['error', t('taskFail')]);
    wrap.appendChild(chartHead(t('taskTrail'), legend(keys)));
    const W = Math.max(120, Math.round(b.getBoundingClientRect().width) || 264);
    const slotW = Math.min(9, W / steps.length);
    const gap = slotW >= 5 ? 2 : 1;
    const cw = Math.max(1, slotW - gap);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${TRAIL_H}`, width: '100%', height: TRAIL_H, preserveAspectRatio: 'none', class: 'zg-chart zg-trail__cells', tabindex: 0, role: 'img' });
    const cells: SVGGElement[] = [];
    steps.forEach((st, i) => {
      const g = svgEl('g', { class: 'zg-col' });
      const tone = st.state === 'error' ? 'error' : st.state === 'waiting' ? 'wait' : st.state === 'cancelled' ? 'cancelled' : trailTone(st.kind);
      // Steps that change something stand full height; looking around sits lower. A failure also carries a mark above it.
      const h = tone === 'look' || tone === 'cancelled' ? 8 : TRAIL_H - 4;
      const x = Math.round(i * slotW * 10) / 10;
      g.appendChild(svgEl('rect', { x, y: TRAIL_H - h, width: cw.toFixed(1), height: h, rx: Math.min(1.5, cw / 2), 'data-k': tone }));
      if (tone === 'error') g.appendChild(svgEl('rect', { x, y: 0, width: cw.toFixed(1), height: 2, rx: 1, 'data-k': 'error' }));
      if (st.state === 'running') g.setAttribute('data-live', '');
      svg.appendChild(g);
      cells.push(g);
    });
    const read = el('div', { class: 'zg-chart__read' });
    const counts = (['edit', 'command', 'read', 'search', 'browser', 'mcp', 'plan', 'other'] as ToolKind[]).flatMap((k) => (task.tools[k] ? [`${t(KIND_KEY[k] ?? 'kOther')} ${num(task.tools[k]!)}`] : []));
    if (task.errors) counts.push(t('failed', { n: num(task.errors) }));
    if (task.earlier) counts.unshift(t('taskLatest', { n: num(steps.length) }));
    const rest = counts.map((c) => c.replace(/ /g, '\u00a0')).join(' · ');
    read.textContent = rest;
    svg.setAttribute('aria-label', `${t('taskTrail')}: ${rest}`);
    wrap.append(svg, read);
    b.appendChild(wrap);
    let on = -1;
    const show = (i: number) => {
      if (i === on) return;
      if (on >= 0) cells[on]?.removeAttribute('data-on');
      on = i;
      if (i < 0) {
        svg.removeAttribute('data-hover');
        read.removeAttribute('data-on');
        read.textContent = rest;
        return;
      }
      cells[i]!.setAttribute('data-on', '');
      svg.setAttribute('data-hover', '');
      read.setAttribute('data-on', '');
      const st = steps[i]!;
      const bits = [t('taskStepN', { n: num(st.step) }), `${t(KIND_KEY[st.kind] ?? 'kOther')}${st.target ? ` ${st.kind === 'edit' || st.kind === 'read' ? fileOf(st.target) : st.target}` : ''}`];
      if (st.ms !== undefined) bits.push(st.ms < 60_000 ? secs(st.ms) : duration(st.ms));
      if (st.state === 'error') bits.push(t('taskFail'));
      else if (st.state === 'running') bits.push(t('taskNow'));
      else if (st.state === 'waiting') bits.push(t('phWaiting'));
      else if (st.state === 'cancelled') bits.push(t('taskCancelled'));
      read.textContent = bits.join(' · ');
      if (st.target) read.title = st.target;
      else read.removeAttribute('title');
    };
    svg.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      const i = Math.floor(((((ev as MouseEvent).clientX - r.left) / r.width) * W) / slotW);
      show(i >= 0 && i < steps.length ? i : -1);
    });
    svg.addEventListener('mouseleave', () => show(-1));
    keyWalk(svg, steps.length, () => on, show);
  }
  /** Keeps the 任务 section's clocks running between feeds, without rebuilding it. */
  function tickOverview(): void {
    const live = document.querySelector('[data-zg="ov-task"] [data-zg-since]');
    if (live && !ovTimer) {
      ovTimer = setInterval(() => {
        if (document.hidden) return;
        const clocks = document.querySelectorAll('[data-zg="ov-task"] [data-zg-since]');
        if (!clocks.length) {
          if (ovTimer) clearInterval(ovTimer);
          ovTimer = null;
          return;
        }
        for (const c of clocks) setText(c, clock(Date.now() - Date.parse(c.getAttribute('data-zg-since') ?? '')));
      }, 1000);
    } else if (!live && ovTimer) {
      clearInterval(ovTimer);
      ovTimer = null;
    }
  }

  const parts: Part[] = [{ name: 'overview', on: ['overview', 'titlebar', 'feed', 'route'], run: renderOverview }];
  return {
    parts,
    dispose(): void {
      if (ovTimer) clearInterval(ovTimer);
      ovTimer = null;
      ovOpen = {};
    },
  };
}
