// Quick actions: a title bar button with a menu for the open conversation (copy its id, export it,
// star it, branch it, open it in ZeroG), and the export dialog.
import { el, icon, mark } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';

export function createQuick(ctx: EnhanceCtx) {
  const { cfg, feed, rpc, errText, currentId, ensureRoot, pop, openPop, closePop, fillMenu, toast, confirmBox, copy, modal, setModal, openZeroG, openConversation } = ctx;
  const { t } = ctx.fmt;
  function shortcutLabel(action: string): string {
    const v = cfg().shortcuts[action];
    if (!v) return '';
    const parts = v.split('+');
    const key = parts.pop()!;
    const arrows: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
    const k = arrows[key] ?? key;
    if (cfg().mac) return parts.map((p) => ({ Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' })[p] ?? p).join('') + k;
    return [...parts.map((p) => (p === 'Mod' ? 'Ctrl' : p === 'Meta' ? 'Win' : p)), k].join('+');
  }
  function quickItems(id: string): Array<{ icon: string; label: string; run: () => void | Promise<void> } | null> {
    const fd = feed();
    const conv = fd?.conversation?.id === id ? fd.conversation : null;
    const starred = !!conv?.marks.starred;
    return [
      { icon: 'copy', label: t('qaCopyId'), run: () => copy(id).then(() => toast(t('copied'))) },
      { icon: 'download', label: t('qaExport'), run: () => openExport(id) },
      null,
      {
        icon: 'star',
        label: t(starred ? 'qaUnstar' : 'qaStar'),
        run: async () => {
          const r = await rpc<{ ok: boolean; code?: string }>('mark', { id, starred: !starred });
          if (!r.ok) throw new Error(r.code === 'not_confirmed' ? t('notConfirmed') : (r.code ?? 'failed'));
          const now = feed();
          if (now?.conversation?.id === id) now.conversation.marks.starred = !starred;
          toast(t(starred ? 'unstarred' : 'starred'));
        },
      },
      {
        icon: 'fork',
        label: t('qaFork'),
        run: async () => {
          if (!(await confirmBox(t('forkTitle'), t('forkBody'), t('forkConfirm')))) return;
          const r = await rpc<{ id: string | null }>('fork', { id }, 30_000);
          toast(t('forked'));
          if (r.id) openConversation(r.id);
        },
      },
      null,
      { icon: 'open', label: t('qaDetails'), run: () => openZeroG(`sessions?id=${id}`) },
      { icon: 'open', label: t('qaContext'), run: () => openZeroG(`context?session=${id}`) },
    ];
  }
  /** What the export dialog was last set to; kept for this window only. */
  let exportPrefs: { format: 'md' | 'json'; tools: boolean; thinking: boolean } = { format: 'md', tools: true, thinking: false };
  /**
   * Export one conversation: Markdown or JSON, with or without the tool calls and the agent's
   * thinking, copied or saved to the Downloads folder. Never file contents or command output.
   */
  function openExport(id: string): void {
    modal()?.remove();
    const wrap = el('div');
    const scrim = el('div', { class: 'zg-scrim' });
    const box = el('div', { class: 'zg-modal zg-export', role: 'dialog', 'aria-modal': 'true' });
    const titleId = `zg-export-${Date.now()}`;
    const close = () => {
      wrap.remove();
      if (modal() === wrap) setModal(null);
    };
    scrim.addEventListener('click', close);

    const headRow = el('div', { class: 'zg-export__head' });
    const seg = el('span', { class: 'zg-seg', role: 'group', 'aria-label': t('exportFormat') });
    const formats = ['md', 'json'] as const;
    const segBtns = formats.map((f) => el('button', { type: 'button', 'aria-pressed': String(f === exportPrefs.format) }, f === 'md' ? 'Markdown' : 'JSON'));
    segBtns.forEach((b, k) =>
      b.addEventListener('click', () => {
        exportPrefs.format = formats[k]!;
        for (const x of segBtns) x.setAttribute('aria-pressed', String(x === b));
      }),
    );
    seg.append(...segBtns);
    headRow.append(el('h3', { id: titleId }, t('exportTitle')), seg);
    box.setAttribute('aria-labelledby', titleId);
    box.appendChild(headRow);
    const fd = feed();
    const title = fd?.conversation?.id === id ? fd.conversation.title : '';
    if (title) box.appendChild(el('div', { class: 'zg-export__about', title }, title));

    const opts = el('div', { class: 'zg-export__opts' });
    for (const [key, label, hint] of [
      ['tools', t('exportTools'), t('exportToolsHint')],
      ['thinking', t('exportThinking'), t('exportThinkingHint')],
    ] as const) {
      const input = el('input', { type: 'checkbox' });
      input.checked = exportPrefs[key];
      input.addEventListener('change', () => {
        exportPrefs[key] = input.checked;
      });
      const text = el('span', { class: 'zg-opt__text' });
      text.append(el('span', {}, label), el('span', { class: 'zg-opt__hint' }, hint));
      const row = el('label', { class: 'zg-opt' });
      row.append(input, text);
      opts.appendChild(row);
    }
    box.appendChild(opts);

    const copyBtn = el('button', { class: 'zg-btn', type: 'button' }, t('exportCopy'));
    const saveBtn = el('button', { class: 'zg-btn zg-btn--primary', type: 'button' }, t('exportSave'));
    const go = (btn: HTMLButtonElement, copying: boolean) => {
      if (copyBtn.disabled) return;
      copyBtn.disabled = saveBtn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      const args = { id, format: exportPrefs.format, tools: exportPrefs.tools, thinking: exportPrefs.thinking, copy: copying };
      rpc<{ path?: string; text?: string; tooLarge?: boolean }>('export', args, 60_000)
        .then(async (r) => {
          if (!copying) {
            close();
            toast(t('exported', { path: r.path ?? '' }));
            return;
          }
          // Too long for the clipboard: the dialog stays open so saving is one click away.
          if (r.tooLarge || typeof r.text !== 'string') {
            toast(t('exportTooLarge'), 'bad');
            saveBtn.focus();
            return;
          }
          await copy(r.text);
          close();
          toast(t('copied'));
        })
        .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'))
        .finally(() => {
          copyBtn.disabled = saveBtn.disabled = false;
          btn.removeAttribute('aria-busy');
        });
    };
    copyBtn.addEventListener('click', () => go(copyBtn, true));
    saveBtn.addEventListener('click', () => go(saveBtn, false));
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    });
    const actions = el('div', { class: 'zg-actions' });
    actions.append(el('span', { class: 'zg-export__note' }, t('exportNote')), copyBtn, saveBtn);
    box.appendChild(actions);
    wrap.append(scrim, box);
    ensureRoot().appendChild(wrap);
    setModal(wrap);
    saveBtn.focus();
  }
  function openQuick(anchor: Element): void {
    const id = currentId();
    if (!id) return;
    openPop(anchor, 'qa', (box) => fillMenu(box, quickItems(id), anchor), { pinned: true, prefer: 'below', menu: true });
  }

  function renderQuick(): void {
    const bar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    let btn = document.querySelector('[data-zg="qa"]') as HTMLElement | null;
    if (!cfg().features.quickActions || !bar || !currentId()) {
      btn?.remove();
      return;
    }
    const holder = bar.firstElementChild ?? bar;
    if (!btn || btn.parentElement !== holder) {
      btn?.remove();
      btn = mark(el('button', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }), 'qa');
      btn.appendChild(icon('zap', 15));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pop()?.owner === 'qa') closePop();
        else openQuick(btn!);
      });
      holder.insertBefore(btn, holder.firstChild);
    }
    const sc = shortcutLabel('quickActions');
    const label = sc ? `${t('qaTitle')} (${sc})` : t('qaTitle');
    if (btn.getAttribute('aria-label') !== label) {
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
  }

  const parts: Part[] = [{ name: 'quick', on: ['titlebar', 'feed', 'route'], run: renderQuick, off: ctx.removeOwn('[data-zg="qa"]') }];
  return {
    parts,
    shortcutLabel,
    quickItems,
    openQuick,
    dispose(): void {
      exportPrefs = { format: 'md', tools: true, thinking: false };
    },
  };
}
