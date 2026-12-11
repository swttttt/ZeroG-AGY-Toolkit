// Tab completion: after a pause in typing, the model's guess at the rest of the message shows above
// the input box; Tab (or a click) puts it in, Esc drops it.
import { el, mark } from './dom.js';
import type { EnhanceCtx } from './feature.js';
import type { Paste } from './paste.js';

export function createGhost(ctx: EnhanceCtx, deps: Pick<Paste, 'pasteInto' | 'busy'>) {
  const { cfg, active, draft, rpc, inputBox, currentConv, ensureRoot, place } = ctx;
  const { t } = ctx.fmt;
  const { pasteInto } = deps;
  let ghostTimer: ReturnType<typeof setTimeout> | null = null;
  let ghostSeq = 0;
  let ghostText = '';
  let ghostBox: HTMLElement | null = null;
  function clearGhost(): void {
    ghostText = '';
    ghostBox?.remove();
    ghostBox = null;
    if (ghostTimer) {
      clearTimeout(ghostTimer);
      ghostTimer = null;
    }
  }
  function showGhost(text: string): void {
    const box = inputBox() as HTMLElement | null;
    if (!text.trim() || !box) {
      clearGhost();
      return;
    }
    ghostText = text;
    if (!ghostBox || !ghostBox.isConnected) {
      ghostBox = mark(el('div', { role: 'status' }), 'ghost');
      ghostBox.addEventListener('click', (e) => {
        e.stopPropagation();
        acceptGhost();
      });
      ensureRoot().appendChild(ghostBox);
    }
    ghostBox.replaceChildren(el('span', { class: 'zg-ghost__text' }, text), el('span', { class: 'zg-ghost__kbd' }, t('aiGhostTab')));
    place(ghostBox, box, 'above');
  }
  function acceptGhost(): boolean {
    const text = ghostText;
    if (!text) return false;
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement | null;
    clearGhost();
    if (!ed) return false;
    void pasteInto(ed, text, null);
    return true;
  }
  function scheduleTabComplete(text: string): void {
    if (!cfg().ai?.enabled || !cfg().ai?.tabComplete || deps.busy()) {
      clearGhost();
      return;
    }
    if (ghostTimer) clearTimeout(ghostTimer);
    ghostText = '';
    ghostBox?.remove();
    ghostBox = null;
    const trimmed = text.trim();
    if (trimmed.length < 8) return;
    const my = ++ghostSeq;
    ghostTimer = setTimeout(() => {
      ghostTimer = null;
      void rpc<{ completion?: string }>('aiComplete', { draft: text, title: currentConv()?.title, lang: cfg().lang }, 10_000)
        .then((res) => {
          if (my !== ghostSeq || !active() || draft() !== text) return;
          if (res?.completion?.trim()) showGhost(res.completion.trim());
        })
        .catch(() => {});
    }, 550);
  }

  return {
    parts: [],
    /** The guess on show, '' when there is none. */
    text: () => ghostText,
    accept: acceptGhost,
    clear: clearGhost,
    scheduleTabComplete,
    dispose(): void {
      clearGhost();
    },
  };
}

export type Ghost = ReturnType<typeof createGhost>;
