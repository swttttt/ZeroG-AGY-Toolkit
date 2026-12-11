// Prompts: templates (with their variables filled in) and past prompts, put into the input box.
import { el, setText } from './dom.js';
import type { EnhanceCtx, PaletteItem } from './feature.js';
import type { Paste } from './paste.js';

export interface PromptLite {
  id: string;
  title: string;
  body: string;
  favorite: boolean;
  project?: string;
  variables: string[];
}
export interface PromptPick {
  templates: PromptLite[];
  history: Array<{ text: string; title: string; count: number }>;
  indexOff?: boolean;
}

export function createPrompts(ctx: EnhanceCtx, deps: Pick<Paste, 'firePaste'>) {
  const { rpc, setDraft, schedule, currentConv, ensureRoot, toast, modal, setModal } = ctx;
  const { t, num } = ctx.fmt;
  const { firePaste } = deps;
  const PROMPT_VAR = /\{\{\s*([^{}\n]{1,40}?)\s*\}\}/g;
  function fillText(body: string, values: Record<string, string | undefined>): string {
    return body.replace(PROMPT_VAR, (whole, raw: string) => {
      const v = values[raw.trim()];
      return v !== undefined && v.trim() !== '' ? v : whole;
    });
  }
  function autoValues(): Record<string, string | undefined> {
    const conv = currentConv();
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return { project: conv?.workspace?.name, branch: conv?.git && !('error' in conv.git) ? conv.git.branch : undefined, date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` };
  }
  const varLabel = (name: string) => (name === 'project' ? t('varProject') : name === 'branch' ? t('varBranch') : name === 'date' ? t('varDate') : name);
  const firstLine = (text: string) => text.split('\n').find((l) => l.trim())?.trim() ?? '';
  function promptItems(p: PromptPick | null): PaletteItem[] {
    if (!p) return [];
    const items: PaletteItem[] = p.templates.map((tpl) => ({
      group: t('palPrompts'),
      label: tpl.title,
      detail: firstLine(fillText(tpl.body, autoValues())),
      icon: tpl.favorite ? 'star' : 'book',
      ...(tpl.project ? { hint: t('palThisProject') } : {}),
      run: () => usePrompt(tpl),
    }));
    for (const h of p.history) items.push({ group: t('palHistory'), label: firstLine(h.text), detail: h.title, icon: 'history', ...(h.count > 1 ? { hint: t('histTimes', { n: num(h.count) }) } : {}), run: () => putPrompt(h.text) });
    return items;
  }
  function usePrompt(tpl: PromptLite): void {
    const auto = autoValues();
    const open = tpl.variables.filter((v) => !auto[v]);
    if (open.length) fillDialog(tpl, auto, open);
    else void putPrompt(fillText(tpl.body, auto), tpl.id);
  }
  async function putPrompt(text: string, id?: string, inline = false): Promise<void> {
    const r = await insertText(text, inline);
    if (r !== 'ok') {
      toast(t('insertNoInput'), 'bad');
      return;
    }
    if (id) rpc('promptUsed', { id }).catch(() => {});
  }
  /** Asks for the template's own variables; the preview shows the text as it will be inserted. */
  function fillDialog(tpl: PromptLite, auto: Record<string, string | undefined>, open: string[]): void {
    modal()?.remove();
    const wrap = el('div');
    const scrim = el('div', { class: 'zg-scrim' });
    const box = el('div', { class: 'zg-modal zg-fill', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('fillTitle', { name: tpl.title }) });
    const values: Record<string, string> = {};
    const preview = el('div', { class: 'zg-fill__preview' });
    const paint = () => setText(preview, fillText(tpl.body, { ...auto, ...values }));
    const fields = el('div', { class: 'zg-fill__fields' });
    const inputs: HTMLInputElement[] = [];
    const done = (insert: boolean) => {
      wrap.remove();
      setModal(null);
      if (insert) void putPrompt(fillText(tpl.body, { ...auto, ...values }), tpl.id);
    };
    for (const name of open) {
      const row = el('label', { class: 'zg-fill__row' });
      const input = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off' });
      input.addEventListener('input', () => {
        values[name] = input.value;
        paint();
      });
      row.append(el('span', {}, varLabel(name)), input);
      fields.appendChild(row);
      inputs.push(input);
    }
    const ok = el('button', { class: 'zg-btn zg-btn--primary', type: 'button' }, t('fillInsert'));
    const no = el('button', { class: 'zg-btn', type: 'button' }, t('cancel'));
    ok.addEventListener('click', () => done(true));
    no.addEventListener('click', () => done(false));
    scrim.addEventListener('click', () => done(false));
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') done(false);
      else if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        // Enter moves to the next field; on the last one, or with Ctrl/⌘, it inserts.
        const at = inputs.indexOf(e.target as HTMLInputElement);
        if (e.ctrlKey || e.metaKey || at < 0 || at === inputs.length - 1) done(true);
        else inputs[at + 1]!.focus();
      }
    });
    const actions = el('div', { class: 'zg-actions' });
    actions.append(el('span', { class: 'zg-fill__hint' }, t('fillHint')), no, ok);
    box.append(el('h3', {}, t('fillTitle', { name: tpl.title })), fields, preview, actions);
    wrap.append(scrim, box);
    ensureRoot().appendChild(wrap);
    setModal(wrap);
    paint();
    inputs[0]?.focus();
  }
  /**
   * Pastes the text at the end of the input box, a blank line after anything already
   * typed. Antigravity's editor takes a paste as typed text; nothing is sent.
   */
  async function insertText(text: string, inline = false): Promise<'ok' | 'no-input' | 'failed'> {
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement | null;
    if (!ed || !text.trim()) return 'no-input';
    const before = ed.innerText ?? '';
    ed.focus();
    const range = document.createRange();
    range.selectNodeContents(ed);
    range.collapse(false);
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await new Promise((r) => setTimeout(r, 30));
    const data = new DataTransfer();
    data.setData('text/plain', !before.trim() ? text : inline ? (/\s$/.test(before) ? text : ` ${text}`) : `\n\n${text}`);
    firePaste(ed, data);
    await new Promise((r) => setTimeout(r, 60));
    const now = ed.innerText ?? '';
    setDraft(now);
    schedule();
    const probe = text.replace(/\s+/g, ' ').trim().slice(0, 24);
    return now.replace(/\s+/g, ' ').includes(probe) ? 'ok' : 'failed';
  }

  return {
    parts: [],
    promptItems,
    putPrompt,
    insertText,
    dispose(): void {},
  };
}

export type Prompts = ReturnType<typeof createPrompts>;
