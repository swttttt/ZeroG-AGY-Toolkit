// Folding for you: thinking blocks opened once as they appear, and finished MCP tool cards closed once.
import { THINKING_LABEL } from './ai-thinking.js';
import type { EnhanceCtx, Part } from './feature.js';
import { norm } from './format.js';

export function createAutoFold(ctx: EnhanceCtx) {
  const { cfg, viewport, hostText } = ctx;
  /** Blocks and cards ZeroG opened or closed already: the user's own choice afterwards stands. */
  let autoToggled = new WeakSet<Element>();
  /** Auto-expand thinking blocks once & auto-collapse completed MCP tool cards once. */
  function renderAutoFold(): void {
    if (cfg().features.autoExpandThinking) {
      const vp = viewport();
      if (vp) {
        for (const node of vp.querySelectorAll('button[aria-expanded="false"],details:not([open])')) {
          if (autoToggled.has(node) || node.closest('[data-zg],[data-testid="worked-for-collapsible"]')) continue;
          const label = norm(hostText(node.tagName === 'DETAILS' ? node.querySelector('summary') : node));
          if (THINKING_LABEL.test(label)) {
            autoToggled.add(node);
            if (node.tagName === 'DETAILS') (node as HTMLDetailsElement).open = true;
            else (node as HTMLButtonElement).click();
          }
        }
      }
    }
    if (cfg().features.autoCollapseMcp) {
      for (const box of document.querySelectorAll('[data-testid="turn-cards-container"]')) {
        for (const btn of box.querySelectorAll('button[aria-expanded="true"]')) {
          if (autoToggled.has(btn) || btn.closest('[data-zg]')) continue;
          const label = norm(hostText(btn));
          if (!/\bmcp\b|mcp_/i.test(label)) continue;
          const card = btn.parentElement;
          if (card?.querySelector('[data-testid="status-loading-spinner"]')) continue;
          if (/(running|pending|executing|运行中|执行中)$/i.test(label)) continue;
          autoToggled.add(btn);
          (btn as HTMLButtonElement).click();
        }
      }
    }
  }

  const parts: Part[] = [{ name: 'autofold', on: ['conversation'], run: renderAutoFold }];
  return {
    parts,
    dispose(): void {
      autoToggled = new WeakSet();
    },
  };
}
