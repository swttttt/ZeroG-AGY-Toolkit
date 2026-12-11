// Keyboard: ZeroG's shortcuts (palette, quick actions, focus the input box, previous and next turn,
// compact view), Tab and Esc for the completion, Esc for ZeroG's own sheets and cards.
import { reducedMotion } from './dom.js';
import type { EnhanceCtx } from './feature.js';
import type { Ghost } from './ghost.js';

export function createKeys(
  ctx: EnhanceCtx,
  deps: {
    ghost: Pick<Ghost, 'text' | 'accept' | 'clear'>;
    previewOpen(): boolean;
    closePreview(): void;
    openPalette(mode?: 'all' | 'prompts'): void;
    openQuick(anchor: Element): void;
  },
) {
  const { cfg, active, rpc, errText, viewport, userMessages, currentId, pop, closePop, toast } = ctx;
  const { t } = ctx.fmt;
  const { ghost, previewOpen, closePreview, openPalette, openQuick } = deps;
  function focusInput(): void {
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"],[data-testid="agent-input-box"] [contenteditable=""]') as HTMLElement | null;
    ed?.focus();
  }
  function toggleCompact(): Promise<void> {
    return rpc('density', { value: cfg().style.density === 'compact' ? 'native' : 'compact' }).then(() => undefined);
  }
  function jumpTurn(dir: 1 | -1): void {
    const vp = viewport();
    const users = [...userMessages()] as HTMLElement[];
    if (!vp || !users.length) return;
    const top = vp.getBoundingClientRect().top + 8;
    let target: HTMLElement | undefined;
    if (dir < 0) target = [...users].reverse().find((u) => u.getBoundingClientRect().top < top - 4);
    else target = users.find((u) => u.getBoundingClientRect().top > top + 4);
    if (!target && dir < 0) {
      (document.querySelector('[data-testid="load-older-messages-button"]') as HTMLElement | null)?.click();
      return;
    }
    target?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  function eventCombo(e: KeyboardEvent): string | null {
    if (['Control', 'Alt', 'Shift', 'Meta', 'OS', 'AltGraph'].includes(e.key)) return null;
    const code = e.code ?? '';
    let key: string | null = null;
    if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
    else if (/^Digit\d$/.test(code)) key = code.slice(5);
    else if (/^F\d{1,2}$/.test(e.key)) key = e.key;
    else if (e.key === ' ') key = 'Space';
    else if (e.key.length > 1) key = e.key;
    else key = e.key;
    const mods: string[] = [];
    if (cfg().mac ? e.metaKey : e.ctrlKey) mods.push('Mod');
    if (cfg().mac && e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (!cfg().mac && e.metaKey) mods.push('Meta');
    return [...mods, key].join('+');
  }
  function editable(target: EventTarget | null): boolean {
    const e = target as HTMLElement | null;
    return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName));
  }
  function onKey(ev: Event): void {
    const e = ev as KeyboardEvent;
    if (e.defaultPrevented || e.isComposing || !active()) return;
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && ghost.text()) {
      e.preventDefault();
      e.stopPropagation();
      ghost.accept();
      return;
    }
    if (e.key === 'Escape' && ghost.text()) {
      ghost.clear();
      return;
    }
    if (e.key === 'Escape' && previewOpen()) {
      closePreview();
      return;
    }
    if (e.key === 'Escape' && pop()?.pinned) {
      closePop();
      return;
    }
    const combo = eventCombo(e);
    if (!combo) return;
    let action: string | null = null;
    for (const [a, v] of Object.entries(cfg().shortcuts)) if (v && v === combo) action = a;
    if (!action) return;
    const inField = editable(e.target);
    if ((action === 'prevTurn' || action === 'nextTurn') && inField) return;
    const run: Record<string, () => void> = {
      palette: openPalette,
      quickActions: () => {
        const btn = document.querySelector('[data-zg="qa"]');
        if (btn) openQuick(btn);
      },
      focusInput,
      prevTurn: () => jumpTurn(-1),
      nextTurn: () => jumpTurn(1),
      toggleCompact: () => void toggleCompact().catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad')),
    };
    const fn = run[action];
    if (!fn) return;
    if (action === 'palette' && !cfg().features.palette) return;
    if (action === 'quickActions' && (!cfg().features.quickActions || !currentId())) return;
    e.preventDefault();
    e.stopPropagation();
    fn();
  }

  return {
    parts: [],
    focusInput,
    toggleCompact,
    jumpTurn,
    onKey,
    dispose(): void {},
  };
}
