// The turn rail beside the conversation: a tick per turn (failures and big edits marked), the turns in
// view as a band, a card on hover and a jump to the turn on click.
import { el, mark } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import { KIND_KEY, KIND_ORDER } from './icons.js';

export function createRail(ctx: EnhanceCtx, deps: { scrollToTurn(index: number, key: string): Promise<void> }) {
  const { cfg, viewport, userMessages, cssOf, boxOf, currentConv, matchTurns, pop, openPop, closePop, safe } = ctx;
  const { t, num, duration } = ctx.fmt;
  const { scrollToTurn } = deps;
  const RAIL_MIN_TURNS = 3;
  /** Below this the conversation is too short on screen for a rail to help. */
  const RAIL_MIN_HEIGHT = 160;
  /** A turn with at least this many edit calls is marked as a big change. */
  const RAIL_BIG_EDIT = 5;
  /**
   * Room kept free for the conversation's scrollbar. Antigravity draws its own (12 px wide, 2 px
   * from the edge) over the viewport; a native one adds offsetWidth − clientWidth. A rail on top of
   * it caught scrollbar drags and turned them into jumps back to a turn.
   */
  const RAIL_SCROLLBAR_ROOM = 16;
  /** A press that moves further than this before the release is a drag, not a click on a turn. */
  const RAIL_CLICK_SLOP = 4;
  /** Turns whose first message is on the page: [message, position in the rail]. */
  let railUsers: [Element, number][] = [];
  let railFrame = 0;
  function renderRail(): void {
    const conv = currentConv();
    const vp = viewport();
    const host = vp?.parentElement;
    let rail = document.querySelector('[data-zg="rail"]') as HTMLElement | null;
    // Positioned against the viewport's parent; a static one would place it somewhere else entirely.
    const usable = !!host && cssOf(host, 'position') !== 'static';
    if (!cfg().features.turnRail || !conv || conv.summaries.length < RAIL_MIN_TURNS || !vp || !usable || boxOf(vp).ch < RAIL_MIN_HEIGHT) {
      const open = pop();
      if (rail && open && rail.contains(open.anchor)) closePop();
      rail?.remove();
      railUsers = [];
      return;
    }
    if (!rail || rail.parentElement !== host) {
      rail?.remove();
      rail = mark(el('div', { 'aria-hidden': 'true' }), 'rail');
      wireRail(rail);
      host!.appendChild(rail);
    }
    const top = `${vp.offsetTop + 8}px`;
    const vb = boxOf(vp);
    const height = `${vb.ch - 16}px`;
    const right = `${Math.max(0, vb.w - vb.cw) + RAIL_SCROLLBAR_ROOM}px`;
    if (rail.style.top !== top) rail.style.top = top;
    if (rail.style.height !== height) rail.style.height = height;
    if (rail.style.right !== right) rail.style.right = right;
    const sums = conv.summaries;
    const sig = JSON.stringify([conv.id, sums.map((s) => [s.index, s.errors, s.tools.edit ?? 0])]);
    if (rail.getAttribute('data-sig') !== sig) {
      const open = pop();
      if (open && rail.contains(open.anchor)) closePop();
      rail.replaceChildren(
        el('b', { hidden: '' }),
        ...sums.map((s, i) => {
          const tick = el('i');
          if (s.errors) tick.setAttribute('data-k', 'err');
          else if ((s.tools.edit ?? 0) >= RAIL_BIG_EDIT) tick.setAttribute('data-k', 'edit');
          tick.style.top = `${(((i + 0.5) / sums.length) * 100).toFixed(3)}%`;
          return tick;
        }),
      );
      rail.setAttribute('data-sig', sig);
    }
    const users = userMessages();
    const byUser = matchTurns(conv, users);
    const at = new Map(sums.map((s, i) => [s, i]));
    railUsers = users.flatMap((u): [Element, number][] => {
      const s = byUser.get(u);
      return s ? [[u, at.get(s)!]] : [];
    });
    railInView();
  }
  /** Marks the turns that are on screen: from a turn's message to the next one. */
  function railInView(): void {
    const rail = document.querySelector('[data-zg="rail"]');
    const vp = viewport();
    if (!rail || !vp) return;
    const v = vp.getBoundingClientRect();
    const seen = new Set<number>();
    railUsers.forEach(([u, i], k) => {
      const top = u.getBoundingClientRect().top;
      const next = railUsers[k + 1];
      const bottom = next ? next[0].getBoundingClientRect().top : Infinity;
      if (top < v.bottom && bottom > v.top) seen.add(i);
    });
    const ticks = rail.querySelectorAll('i');
    ticks.forEach((tick, i) => {
      if (seen.has(i) !== tick.hasAttribute('data-in')) tick.toggleAttribute('data-in', seen.has(i));
    });
    // A band behind the turns on screen, like a scrollbar thumb.
    const band = rail.querySelector('b');
    if (!band) return;
    if (!seen.size) {
      band.hidden = true;
      return;
    }
    const first = Math.min(...seen);
    const last = Math.max(...seen);
    band.hidden = false;
    band.style.top = `calc(${((first / ticks.length) * 100).toFixed(3)}% - 1px)`;
    band.style.height = `calc(${(((last - first + 1) / ticks.length) * 100).toFixed(3)}% + 2px)`;
  }
  function onScroll(ev: Event): void {
    // A context menu belongs where it was opened; scrolling the conversation away closes it.
    const open = pop();
    if (open?.owner === 'file' && !open.el.contains(ev.target as Node)) closePop();
    if (railFrame || !railUsers.length || ev.target !== viewport()) return;
    railFrame = requestAnimationFrame(() => {
      railFrame = 0;
      safe('rail', railInView);
    });
  }
  function wireRail(rail: HTMLElement): void {
    let hot = -1;
    const pick = (e: MouseEvent) => {
      const r = rail.getBoundingClientRect();
      const n = rail.querySelectorAll('i').length;
      return r.height > 0 && n ? Math.max(0, Math.min(n - 1, Math.floor(((e.clientY - r.top) / r.height) * n))) : -1;
    };
    const cool = () => {
      rail.querySelector('i[data-hot]')?.removeAttribute('data-hot');
      hot = -1;
    };
    rail.addEventListener('mousemove', (e) => {
      const i = pick(e);
      if (i < 0 || i === hot) return;
      cool();
      hot = i;
      const tick = rail.querySelectorAll('i')[i] as HTMLElement;
      tick.setAttribute('data-hot', '');
      openPop(tick, 'rail', railPop(i), { prefer: 'left' });
    });
    rail.addEventListener('mouseleave', () => {
      cool();
      const open = pop();
      if (open?.owner === 'rail' && !open.pinned) closePop();
    });
    let down: { x: number; y: number } | null = null;
    rail.addEventListener('mousedown', (e) => {
      down = { x: e.clientX, y: e.clientY };
    });
    rail.addEventListener('click', (e) => {
      e.stopPropagation();
      // A drag that started or ended on the rail (for example aimed at the scrollbar) never jumps.
      const dragged = !down || Math.abs(e.clientX - down.x) > RAIL_CLICK_SLOP || Math.abs(e.clientY - down.y) > RAIL_CLICK_SLOP;
      down = null;
      if (dragged) return;
      const s = currentConv()?.summaries[pick(e)];
      if (!s) return;
      if (pop()?.owner === 'rail') closePop();
      void scrollToTurn(s.index, s.key);
    });
  }
  function railPop(i: number) {
    return (b: HTMLElement) => {
      const s = currentConv()?.summaries[i];
      if (!s) return;
      b.appendChild(el('h4', {}, t('railTurn', { n: num(s.index + 1) })));
      if (s.key) b.appendChild(el('div', { class: 'zg-rail-q' }, s.key.length >= 40 ? `${s.key}…` : s.key));
      const bits = [t('steps', { n: num(s.steps) })];
      if (s.durationMs) bits.push(duration(s.durationMs));
      for (const k of KIND_ORDER) {
        const n = s.tools[k as keyof typeof s.tools];
        if (n) bits.push(`${t(KIND_KEY[k]!)} ${num(n)}`);
      }
      const line = el('div', { class: 'zg-rail-s' }, bits.join(' · '));
      if (s.errors) line.append(' · ', el('span', { class: 'zg-bad' }, t('failed', { n: num(s.errors) })));
      b.appendChild(line);
    };
  }

  const parts: Part[] = [{ name: 'rail', on: ['conversation', 'feed', 'route'], run: renderRail, off: ctx.removeOwn('[data-zg="rail"]') }];
  return {
    parts,
    onScroll,
    dispose(): void {
      if (railFrame) cancelAnimationFrame(railFrame);
      railFrame = 0;
      railUsers = [];
    },
  };
}
