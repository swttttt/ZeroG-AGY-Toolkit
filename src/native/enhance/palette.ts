// The command palette: commands, conversations, accounts, turns and prompts in one search, with what
// ZeroG's index finds in the conversations' messages.
import type { NativeAccountPick } from '../../shared/api.js';
import { el, icon, setText } from './dom.js';
import type { EnhanceCtx, PaletteItem } from './feature.js';
import type { PromptPick } from './prompts.js';

export function createPalette(
  ctx: EnhanceCtx,
  deps: {
    focusInput(): void;
    jumpTurn(dir: 1 | -1): void;
    toggleCompact(): Promise<void>;
    shortcutLabel(action: string): string;
    quickItems(id: string): Array<{ icon: string; label: string; run: () => void | Promise<void> } | null>;
    switchAccount(to: NativeAccountPick | null): Promise<void>;
    scrollToTurn(index: number, key: string): Promise<void>;
    promptItems(p: PromptPick | null): PaletteItem[];
  },
) {
  const { cfg, feed, rpc, errText, currentId, currentConv, ensureRoot, closePop, toast, openZeroG, openConversation } = ctx;
  const { t } = ctx.fmt;
  const { focusInput, jumpTurn, toggleCompact, shortcutLabel, quickItems, switchAccount, scrollToTurn, promptItems } = deps;
  let palette: { el: HTMLElement; input: HTMLInputElement; list: HTMLElement; items: PaletteItem[]; index: number; seq: number; mode: 'all' | 'prompts' } | null = null;
  function closePalette(): void {
    palette?.el.remove();
    palette = null;
  }
  function highlight(text: string, q: string): DocumentFragment {
    const frag = document.createDocumentFragment();
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const lower = text.toLowerCase();
    const ranges: [number, number][] = [];
    for (const term of terms) {
      const at = lower.indexOf(term);
      if (at >= 0) ranges.push([at, at + term.length]);
    }
    ranges.sort((a, b) => a[0] - b[0]);
    let pos = 0;
    for (const [a, b] of ranges) {
      if (a < pos) continue;
      frag.append(document.createTextNode(text.slice(pos, a)), el('mark', {}, text.slice(a, b)));
      pos = b;
    }
    frag.append(document.createTextNode(text.slice(pos)));
    return frag;
  }
  function commands(): PaletteItem[] {
    const id = currentId();
    const list: PaletteItem[] = [];
    const add = (label: string, iconName: string, run: () => void | Promise<void>, hint?: string) => list.push({ group: t('palCommands'), label, icon: iconName, run, hint });
    const newBtn = document.querySelector('[data-testid="new-conversation-button"]') as HTMLElement | null;
    if (newBtn) add(t('cmdNew'), 'message', () => newBtn.click(), cfg().mac ? '⌘N' : 'Ctrl+N');
    add(t('cmdFocus'), 'text', focusInput, shortcutLabel('focusInput'));
    add(t('cmdPrompts'), 'book', () => openPalette('prompts'));
    if (id) {
      add(t('cmdPrev'), 'text', () => jumpTurn(-1), shortcutLabel('prevTurn'));
      add(t('cmdNext'), 'text', () => jumpTurn(1), shortcutLabel('nextTurn'));
      for (const item of quickItems(id)) if (item) add(item.label, item.icon, item.run);
    }
    add(t(cfg().style.density === 'compact' ? 'cmdCompactOff' : 'cmdCompactOn'), 'text', toggleCompact, shortcutLabel('toggleCompact'));
    for (const [route, key] of [
      ['', 'cmdDashboard'],
      ['usage', 'cmdUsage'],
      ['quota', 'cmdQuota'],
      ['tasks', 'cmdTasks'],
      ['sessions', 'cmdSessions'],
      ['accounts', 'cmdAccounts'],
      ['settings?section=native', 'cmdSettings'],
    ] as const)
      add(t(key), 'open', () => openZeroG(route));
    return list;
  }
  /** Switching from the window, where it works (Windows): each account with a saved sign-in, then adding one. */
  function accountItems(): PaletteItem[] {
    const a = feed()?.accounts;
    if (!a || a.busy) return [];
    const group = t('palAccounts');
    const items: PaletteItem[] = a.others.map((o) => ({ group, label: t('palSwitchTo', { name: o.label }), detail: o.plan, icon: 'user', run: () => switchAccount(o) }));
    items.push({ group, label: t('palAddAccount'), detail: t('palAddAccountDetail'), icon: 'plus', run: () => switchAccount(null) });
    return items;
  }
  function turnItems(): PaletteItem[] {
    const conv = currentConv();
    if (!conv) return [];
    return conv.summaries.map((s) => ({ group: t('palTurns'), label: t('turnN', { n: s.index + 1 }), detail: s.key, icon: 'message', run: () => scrollToTurn(s.index, s.key) }));
  }
  function renderPalette(
    q: string,
    remote: { sessions: Array<{ id: string; title: string; workspace?: string; running?: boolean }>; hits: Array<{ id: string; title: string; step: number; kind: string; text: string }>; indexOff?: boolean } | null,
    prompts: PromptPick | null = null,
  ): void {
    if (!palette) return;
    const ql = q.trim().toLowerCase();
    const match = (s: string) => !ql || ql.split(/\s+/).every((term) => s.toLowerCase().includes(term));
    const items: PaletteItem[] = [];
    if (palette.mode === 'prompts') {
      items.push(...promptItems(prompts));
      return paintPalette(q, items, prompts ? false : true, Boolean(prompts?.indexOff && ql));
    }
    const cmd = commands().filter((c) => match(c.label));
    const accts = accountItems().filter((c) => match(`${c.label} ${c.group} ${c.detail ?? ''}`));
    const turns = ql ? turnItems().filter((c) => match(`${c.label} ${c.detail ?? ''}`)) : [];
    if (remote) {
      for (const s of remote.sessions) items.push({ group: ql ? t('palConversations') : t('palRecent'), label: s.title, detail: s.workspace, icon: 'message', hint: s.running ? t('running') : undefined, run: () => openConversation(s.id) });
    }
    if (ql) items.unshift(...cmd.slice(0, 6), ...accts.slice(0, 4));
    else items.push(...cmd, ...accts);
    items.push(...turns.slice(0, 8));
    if (ql && prompts) items.push(...promptItems({ templates: prompts.templates.slice(0, 4), history: [] }));
    if (remote) for (const h of remote.hits) items.push({ group: t('palContent'), label: h.title, detail: h.text, icon: 'search', run: () => openConversation(h.id) });
    paintPalette(q, items, !remote, Boolean(remote?.indexOff && ql));
  }
  function paintPalette(q: string, items: PaletteItem[], loading: boolean, indexOff: boolean): void {
    if (!palette) return;
    palette.items = items;
    palette.index = Math.min(palette.index, Math.max(0, items.length - 1));
    const list = palette.list;
    const out: HTMLElement[] = [];
    let group = '';
    items.forEach((it, i) => {
      if (it.group !== group) {
        group = it.group;
        out.push(el('div', { class: 'zg-pal__group', role: 'presentation' }, group));
      }
      const row = el('div', { class: 'zg-pal__item', role: 'option', id: `zg-pal-${i}`, 'aria-selected': String(i === palette!.index) });
      row.appendChild(icon(it.icon, 14));
      const label = el('span', { class: 'zg-pal__label' });
      label.appendChild(highlight(it.label, q));
      row.appendChild(label);
      if (it.detail) {
        const d = el('span', { class: 'zg-pal__detail' });
        d.appendChild(highlight(it.detail, q));
        row.appendChild(d);
      } else row.appendChild(el('span', { class: 'zg-pal__detail' }));
      if (it.hint) row.appendChild(el('span', { class: 'zg-pal__hint' }, it.hint));
      row.addEventListener('mousemove', () => select(i));
      row.addEventListener('click', () => runItem(i));
      out.push(row);
    });
    if (!items.length) out.push(el('div', { class: 'zg-pal__empty' }, loading ? t('palLoading') : t('palEmpty')));
    list.replaceChildren(...out);
    palette.input.setAttribute('aria-activedescendant', items.length ? `zg-pal-${palette.index}` : '');
    const foot = palette.el.querySelector('.zg-pal__foot span:last-child');
    if (foot) setText(foot, indexOff ? t('palIndexOff') : '');
  }
  function select(i: number): void {
    if (!palette) return;
    palette.index = i;
    palette.list.querySelectorAll('.zg-pal__item').forEach((row) => row.setAttribute('aria-selected', String(row.id === `zg-pal-${i}`)));
    palette.input.setAttribute('aria-activedescendant', `zg-pal-${i}`);
    palette.list.querySelector(`#zg-pal-${i}`)?.scrollIntoView({ block: 'nearest' });
  }
  function runItem(i: number): void {
    const item = palette?.items[i];
    if (!item) return;
    closePalette();
    Promise.resolve()
      .then(item.run)
      .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
  }
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  function search(q: string): void {
    if (!palette) return;
    const seq = ++palette.seq;
    const mode = palette.mode;
    if (searchTimer) clearTimeout(searchTimer);
    const ask = (withHistory: boolean) =>
      rpc<PromptPick>('prompts', { q: q.trim().slice(0, 200), history: withHistory, ...(currentConv()?.workspace?.path ? { project: currentConv()!.workspace!.path } : {}) }).catch(() => ({ templates: [], history: [] }) as PromptPick);
    searchTimer = setTimeout(
      () => {
        if (mode === 'prompts') {
          void ask(true).then((p) => {
            if (palette && palette.seq === seq) renderPalette(q, null, p);
          });
          return;
        }
        const remote = rpc<{ sessions: Array<{ id: string; title: string; workspace?: string; running?: boolean }>; hits: Array<{ id: string; title: string; step: number; kind: string; text: string }>; indexOff?: boolean }>('palette', { q: q.trim().slice(0, 200) }).catch(
          () => ({ sessions: [], hits: [] }),
        );
        void Promise.all([remote, q.trim() ? ask(false) : Promise.resolve(null)]).then(([r, p]) => {
          if (palette && palette.seq === seq) renderPalette(q, r, p);
        });
      },
      q ? 140 : 0,
    );
    renderPalette(q, null);
  }
  function openPalette(mode: 'all' | 'prompts' = 'all'): void {
    if (!cfg().features.palette) return;
    if (palette && palette.mode !== mode) closePalette();
    if (palette) {
      palette.input.focus();
      palette.input.select();
      return;
    }
    closePop();
    const wrap = el('div');
    const scrim = el('div', { class: 'zg-scrim' });
    scrim.style.background = 'transparent';
    const box = el('div', { class: 'zg-pal', role: 'dialog', 'aria-label': t('palTitle') });
    const bar = el('div', { class: 'zg-pal__in' });
    const input = el('input', { type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'zg-pal-list', placeholder: t(mode === 'prompts' ? 'promptsPlaceholder' : 'palPlaceholder'), spellcheck: 'false', autocomplete: 'off' });
    bar.append(icon(mode === 'prompts' ? 'book' : 'search', 16), input);
    const list = el('div', { class: 'zg-pal__list', role: 'listbox', id: 'zg-pal-list' });
    const foot = el('div', { class: 'zg-pal__foot' });
    foot.append(el('span', {}, t('palHint')), el('span'));
    box.append(bar, list, foot);
    wrap.append(scrim, box);
    ensureRoot().appendChild(wrap);
    palette = { el: wrap, input, list, items: [], index: 0, seq: 0, mode };
    scrim.addEventListener('click', closePalette);
    input.addEventListener('input', () => {
      if (palette) palette.index = 0;
      search(input.value);
    });
    input.addEventListener('keydown', (e) => {
      if (!palette) return;
      const n = palette.items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (n) select((palette.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        runItem(palette.index);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePalette();
      }
      e.stopPropagation();
    });
    search('');
    input.focus();
  }

  return {
    parts: [],
    open: openPalette,
    close: closePalette,
    isOpen: () => !!palette,
    dispose(): void {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = null;
      closePalette();
    },
  };
}
