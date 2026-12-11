// Full-text results under the search box of Antigravity's own dialogs: ZeroG's index searches every
// conversation's messages, not only their titles.
import { el, mark } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';

export function createNativeSearch(ctx: EnhanceCtx) {
  const { cfg, active, rpc, hostAttr, openConversation } = ctx;
  const { t } = ctx.fmt;
  /** Search boxes in Antigravity's dialogs that also search ZeroG's index, with what typing in one does. */
  let searchInputs = new WeakMap<EventTarget, () => void>();
  function renderNativeSearch(): void {
    if (!cfg().features.palette) return;
    const dialogs = document.querySelectorAll('[role="dialog"]');
    for (const dlg of dialogs) {
      if (dlg.hasAttribute('data-zg')) continue;
      const input = dlg.querySelector('input[type="search"],input[type="text"],input:not([type])') as HTMLInputElement | null;
      if (!input || input.closest('[data-zg]')) continue;
      const hint = `${hostAttr(input, 'placeholder')} ${hostAttr(input, 'aria-label')}`;
      if (input.type !== 'search' && !/search|find|搜索|查找|会话|conversation/i.test(hint)) continue;
      if (searchInputs.has(input)) continue;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let seq = 0;
      const runSearch = () => {
        if (!active()) return;
        const q = input.value.trim();
        let tray = dlg.querySelector('[data-zg="native-search"]') as HTMLElement | null;
        if (!q) {
          tray?.remove();
          return;
        }
        if (!tray) {
          tray = mark(el('div'), 'native-search');
          dlg.appendChild(tray);
        }
        const my = ++seq;
        tray.replaceChildren(el('div', { class: 'zg-ns__head' }, t('nativeSearchHead')), el('div', { class: 'zg-ns__snip' }, t('palLoading')));
        void rpc<{ hits: Array<{ id: string; title: string; step: number; kind: string; text: string }>; indexOff?: boolean }>('palette', { q, limit: 12 })
          .then((res) => {
            if (my !== seq || !tray?.isConnected) return;
            const headEl = el('div', { class: 'zg-ns__head' }, t('nativeSearchHead'));
            if (res.indexOff) {
              tray.replaceChildren(headEl, el('div', { class: 'zg-ns__snip' }, t('palIndexOff')));
              return;
            }
            if (!res.hits?.length) {
              tray.replaceChildren(headEl, el('div', { class: 'zg-ns__snip' }, t('nativeSearchNone')));
              return;
            }
            const items = res.hits.map((h) => {
              const row = el('button', { type: 'button', class: 'zg-ns__item' });
              const top = el('div', { class: 'zg-ns__top' });
              top.append(el('span', {}, h.title || h.id.slice(0, 8)), el('span', { class: 'zg-ns__kind' }, h.kind));
              row.append(top, el('div', { class: 'zg-ns__snip' }, h.text));
              row.addEventListener('click', (e) => {
                e.stopPropagation();
                openConversation(h.id);
              });
              return row;
            });
            tray.replaceChildren(headEl, ...items);
          })
          .catch(() => {});
      };
      // Typing reaches it through onInput: nothing here holds on to a dialog once Antigravity drops it.
      searchInputs.set(input, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(runSearch, 180);
      });
    }
  }

  const parts: Part[] = [{ name: 'nsearch', on: ['menus'], run: renderNativeSearch, off: ctx.removeOwn('[data-zg="native-search"]') }];
  return {
    parts,
    /** A keystroke in one of the search inputs: true when it was one (and its search is on its way). */
    typed(target: EventTarget): boolean {
      const search = searchInputs.get(target);
      if (!search) return false;
      search();
      return true;
    },
    dispose(): void {
      searchInputs = new WeakMap();
    },
  };
}
