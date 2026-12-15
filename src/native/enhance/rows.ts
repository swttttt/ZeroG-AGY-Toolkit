// Sidebar rows: run state, group colour and date on each conversation, the running ones gathered at
// the top, long projects folded, a comet around a running row, and the clocks that keep them current.
import type { NativeFeed, NativeRowState } from '../../shared/api.js';
import { el, icon, mark, setText } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import { KIND_KEY } from './icons.js';
import type { Visuals } from './visuals.js';

export function createRows(ctx: EnhanceCtx, deps: Pick<Visuals, 'still' | 'fx' | 'themeKey'> & { renderStall(): void }) {
  const { cfg, feed, comets, sidebarRows, cssOf, currentId, livePhase, openConversation, isOff, safe } = ctx;
  const { t, num, clock, duration } = ctx.fmt;
  const { still, fx, themeKey, renderStall } = deps;
  /** Conversations that finished in the background and have not been opened since. */
  const unread = new Map<string, number>();
  /** Projects whose folded rows were opened. */
  let expandedProjects = new WeakSet<Element>();
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  /** A row's state from the feed, or one ZeroG keeps itself: finished in the background, not opened since. */
  type RowView = NativeRowState | { state: 'done' };
  function rowLabel(r: RowView): { text: string; title: string } {
    if (r.state === 'done') return { text: '', title: t('rowDone') };
    const since = Date.parse(r.since ?? '');
    const elapsed = Number.isFinite(since) ? Date.now() - since : null;
    if (r.state === 'waiting') {
      return { text: elapsed !== null ? clock(elapsed) : t('waiting'), title: t('rowWaitingTitle') + (elapsed !== null ? ` · ${duration(elapsed)}` : '') };
    }
    const bits: string[] = [];
    if (r.plan && r.plan.total) bits.push(`${r.plan.done}/${r.plan.total}`);
    else bits.push(t('steps', { n: num(r.steps) }));
    if (elapsed !== null) bits.push(clock(elapsed));
    const title = [t('rowRunningTitle', { t: elapsed !== null ? duration(elapsed) : '—', n: num(r.steps) })];
    if (r.plan && r.plan.total) title.push(t('rowPlan', { done: r.plan.done, total: r.plan.total }));
    if (r.current?.kind) title.push(`${t(KIND_KEY[r.current.kind] ?? 'kOther')}${r.current.target ? `: ${r.current.target}` : ''}`);
    if (r.background) title.push(t('rowBackground', { n: r.background }));
    if (r.subagents) title.push(t('rowSubagents', { n: num(r.subagents) }));
    return { text: bits.join(' · '), title: title.join('\n') };
  }
  function compactDate(iso: string | undefined): string {
    const ms = Date.parse(iso ?? '');
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms);
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  }
  /** Rows with a comet need their position: read for all of them before the pass writes. */
  function measureRows(): void {
    if (!comets || !cfg().features.rowGlow) return;
    const lit = feed()?.rows ?? {};
    for (const row of sidebarRows()) {
      const live = lit[(row.getAttribute('data-cascade-id') ?? '').toLowerCase()];
      if (live && (live.state === 'running' || live.state === 'waiting')) cssOf(row, 'position');
    }
  }
  function renderRows(): void {
    const rows = sidebarRows();
    const states = cfg().features.sidebar ? (feed()?.rows ?? {}) : {};
    const dates = cfg().features.sidebar && cfg().sidebar?.showDate !== false ? (feed()?.dates ?? {}) : {};
    const here = currentId();
    if (here) unread.delete(here);
    const groups = cfg().features.sidebar ? (feed()?.groups ?? {}) : {};
    const lit = cfg().features.rowGlow ? (feed()?.rows ?? {}) : {};
    let theme: string | undefined;
    const byParent = new Map<Element, Element[]>();
    for (const row of rows) {
      if (row.parentElement) {
        const list = byParent.get(row.parentElement) ?? [];
        list.push(row);
        byParent.set(row.parentElement, list);
      }
      const id = (row.getAttribute('data-cascade-id') ?? '').toLowerCase();
      // Running or waiting: a comet around the row, under its text and its link.
      const live = lit[id];
      let sheen = row.querySelector(':scope > [data-zg="rowglow"]:not([data-leaving])') as HTMLElement | null;
      if (!comets || !live || (live.state !== 'running' && live.state !== 'waiting') || cssOf(row, 'position') === 'static') {
        if (sheen) comets ? comets.leave(sheen) : sheen.remove();
      } else {
        if (!sheen) {
          sheen = mark(el('span', { 'aria-hidden': 'true' }), 'rowglow');
          row.prepend(sheen);
        }
        if (sheen.hasAttribute('data-still') !== still()) sheen.toggleAttribute('data-still', still());
        theme ??= themeKey();
        comets.sync(sheen, row as HTMLElement, { kind: 'row', ...fx(), state: live.state, theme });
      }
      const titleSpan = row.querySelector('span.truncate');
      const line = titleSpan?.parentElement;
      let chipEl = row.querySelector('[data-zg="row"]') as HTMLElement | null;
      let dot = row.querySelector('[data-zg="group"]') as HTMLElement | null;
      let dateEl = row.querySelector('[data-zg="row-date"]') as HTMLElement | null;
      const st: RowView | undefined = states[id] ?? (cfg().features.sidebar && unread.has(id) ? { state: 'done' } : undefined);
      if (!st || !line || !titleSpan) chipEl?.remove();
      else {
        if (!chipEl || chipEl.parentElement !== line) {
          chipEl?.remove();
          chipEl = mark(el('span'), 'row');
          chipEl.append(el('span', { class: 'zg-dot' }), el('span', { class: 'zg-t' }));
          titleSpan.after(chipEl);
        }
        chipEl.setAttribute('data-state', st.state);
        const { text, title } = rowLabel(st);
        setText(chipEl.querySelector('.zg-t')!, text);
        if (chipEl.title !== title) chipEl.title = title;
        // Running subagents: a small split mark and how many.
        const subs = st.state !== 'done' && st.subagents ? st.subagents : 0;
        let subEl = chipEl.querySelector(':scope > .zg-sub') as HTMLElement | null;
        if (!subs) subEl?.remove();
        else {
          if (!subEl) {
            subEl = el('span', { class: 'zg-sub' });
            subEl.append(icon('split', 11), el('span'));
            chipEl.appendChild(subEl);
          }
          setText(subEl.lastElementChild as HTMLElement, num(subs));
        }
      }
      const gr = groups[id];
      if (!gr || !line || !titleSpan) dot?.remove();
      else {
        if (!dot || dot.parentElement !== line) {
          dot?.remove();
          dot = mark(el('span'), 'group');
          titleSpan.before(dot);
        }
        dot.style.background = `var(--zg-group-${gr.color}, ${GROUP_COLORS[(gr.color - 1) % GROUP_COLORS.length]})`;
        const tt = t('rowGroup', { name: gr.name });
        if (dot.title !== tt) dot.title = tt;
      }
      const dateStr = compactDate(dates[id]);
      if (!dateStr || !line || !titleSpan) dateEl?.remove();
      else {
        if (!dateEl || dateEl.parentElement !== line) {
          dateEl?.remove();
          dateEl = mark(el('span'), 'row-date');
          titleSpan.before(dateEl);
        }
        setText(dateEl, dateStr);
        if (dateEl.title !== dates[id]) dateEl.title = dates[id] ?? '';
      }
    }

    // Active monitor group at top of the sidebar for running/waiting conversations
    const activeEntries = Object.entries(states).filter(([, s]) => s.state === 'running' || s.state === 'waiting');
    let activeBox = document.querySelector('[data-zg="active-group"]') as HTMLElement | null;
    const firstRow = rows[0];
    const anchorParent = firstRow?.parentElement;
    if (!cfg().features.sidebar || cfg().sidebar?.activeGroup === false || !activeEntries.length || !anchorParent) {
      activeBox?.remove();
    } else {
      if (!activeBox || activeBox.parentElement !== anchorParent) {
        activeBox?.remove();
        activeBox = mark(el('div'), 'active-group');
        anchorParent.prepend(activeBox);
      }
      const rowsById = new Map<string, Element>();
      for (const r of rows) {
        const rid = (r.getAttribute('data-cascade-id') ?? '').toLowerCase();
        if (rid) rowsById.set(rid, r);
      }
      const items = activeEntries.map(([id, st]) => {
        const lbl = rowLabel(st);
        const title = feed()?.titles?.[id] || rowsById.get(id)?.querySelector('span.truncate')?.textContent?.trim() || id.slice(0, 8);
        return { id, st, lbl, title };
      });
      // The clocks change every second, so they are not part of the signature: the buttons are
      // built again only when the list itself changes, and keep their hover tooltip, focus and a
      // click in progress while the time ticks (updated in place below).
      const sig = `${activeEntries.length}|${items.map((x) => `${x.id}:${x.st.state}:${x.title}:${x.st.subagents ?? 0}`).join('\n')}`;
      if (activeBox.getAttribute('data-zg-sig') !== sig) {
        activeBox.setAttribute('data-zg-sig', sig);
        const headEl = el('div', { class: 'zg-ag__head' }, t('activeGroup', { n: num(activeEntries.length) }));
        const listEl = el('div', { class: 'zg-ag__list' });
        for (const { id, st, lbl, title } of items) {
          const btn = el('button', { type: 'button', class: 'zg-ag__item', 'data-state': st.state, title: lbl.title });
          btn.append(el('span', { class: 'zg-dot' }), el('span', { class: 'zg-ag__title' }, title));
          // Its subagents and swarm workers are counted here, not listed: the split mark and how many.
          if (st.subagents) {
            const sub = el('span', { class: 'zg-sub' });
            sub.append(icon('split', 11), el('span', {}, num(st.subagents)));
            btn.append(sub);
          }
          btn.append(el('span', { class: 'zg-ag__meta' }, lbl.text));
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            openConversation(id);
          });
          listEl.appendChild(btn);
        }
        activeBox.replaceChildren(headEl, listEl);
      }
      const buttons = activeBox.querySelectorAll('.zg-ag__item');
      items.forEach(({ lbl }, i) => {
        const btn = buttons[i];
        if (!btn) return;
        if (btn.getAttribute('title') !== lbl.title) btn.setAttribute('title', lbl.title);
        const meta = btn.querySelector('.zg-ag__meta');
        if (meta) setText(meta, lbl.text);
      });
    }

    // Per-project default visible count limit
    const limit = cfg().features.sidebar ? (cfg().sidebar?.projectLimit ?? 0) : 0;
    for (const [parent, list] of byParent) {
      let toggle = ([...parent.children].find((c) => c.getAttribute('data-zg') === 'proj-more') as HTMLButtonElement | undefined) ?? null;
      if (!limit || list.length <= limit) {
        for (const r of list) r.removeAttribute('data-zg-folded');
        toggle?.remove();
        continue;
      }
      const open = expandedProjects.has(parent);
      let hidden = 0;
      list.forEach((r, idx) => {
        const id = (r.getAttribute('data-cascade-id') ?? '').toLowerCase();
        const keep = open || idx < limit || id === here || id in states;
        if (keep) r.removeAttribute('data-zg-folded');
        else {
          r.setAttribute('data-zg-folded', '1');
          hidden++;
        }
      });
      if (!hidden && !open) {
        toggle?.remove();
        continue;
      }
      if (!toggle) {
        toggle = mark(el('button', { type: 'button' }), 'proj-more');
        toggle.addEventListener('click', (e) => {
          e.stopPropagation();
          if (expandedProjects.has(parent)) expandedProjects.delete(parent);
          else expandedProjects.add(parent);
          renderRows();
        });
        list[list.length - 1]!.after(toggle);
      }
      setText(toggle, open ? t('projLess') : t('projMore', { n: num(hidden) }));
    }
    // Rows Antigravity removed take their chips with them; stray ones (row reused for another id) are handled above.
  }
  const GROUP_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4', '#ec4899', '#64748b'];
  function tickRows(): void {
    const states = feed()?.rows ?? {};
    const live = (cfg().features.sidebar && Object.values(states).some((s) => s.since)) || livePhase()?.state === 'running';
    if (live && !tickTimer)
      tickTimer = setInterval(() => {
        // Hidden: nobody sees the clocks; the pass when the window shows brings them up to date.
        if (document.hidden) return;
        if (!isOff('rows')) safe('rows', renderRows);
        if (!isOff('stall')) safe('stall', renderStall);
      }, 1000);
    if (!live && tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  /** Antigravity's own loading dots step aside on rows that have ZeroG's comet. */
  function applyQuiet(): void {
    document.documentElement.toggleAttribute('data-zg-quiet', !!(cfg().features.rowGlow && cfg().effects?.hideSpinner !== false));
  }

  const parts: Part[] = [
    { name: 'rows', on: ['sidebar', 'feed', 'route'], measure: measureRows, run: renderRows, off: ctx.removeOwn('[data-zg="row"],[data-zg="row-date"],[data-zg="rowglow"],[data-zg="group"],[data-zg="active-group"],[data-zg="proj-more"]') },
    { name: 'quiet', on: ['*'], run: applyQuiet },
    { name: 'tick', on: ['sidebar', 'feed', 'route'], run: tickRows },
  ];
  return {
    parts,
    feed(next: NativeFeed, prev: NativeFeed | null): void {
      // A conversation that stopped running while you were elsewhere is marked until you open it.
      const here = currentId();
      for (const id of Object.keys(prev?.rows ?? {})) if (!next.rows[id] && id !== here) unread.set(id, Date.now());
      for (const id of Object.keys(next.rows)) unread.delete(id);
    },
    dispose(): void {
      if (tickTimer) clearInterval(tickTimer);
      tickTimer = null;
      unread.clear();
      expandedProjects = new WeakSet();
      document.documentElement.removeAttribute('data-zg-quiet');
      try {
        for (const e of document.querySelectorAll('[data-zg-folded]')) e.removeAttribute('data-zg-folded');
      } catch {
        // ignore
      }
    },
  };
}
