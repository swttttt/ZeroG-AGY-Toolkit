// Editing a sent message in place: put the edited text back in the input box, or branch the
// conversation before that turn and send it there.
import { el, mark } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';

export function createMessageEdit(ctx: EnhanceCtx, deps: { putPrompt(text: string, id?: string, inline?: boolean): Promise<void> }) {
  const { cfg, rpc, errText, userMessages, currentId, currentConv, matchTurns, toast, openConversation } = ctx;
  const { t } = ctx.fmt;
  const { putPrompt } = deps;
  function renderMessageEdits(): void {
    const enabled = !!(cfg().features.quickActions || cfg().features.palette);
    const users = userMessages();
    for (const msg of users) {
      let btn = ([...msg.children].find((c) => c.getAttribute('data-zg') === 'msg-edit') as HTMLButtonElement | undefined) ?? null;
      if (!enabled) {
        btn?.remove();
        continue;
      }
      if (btn) continue;
      const content = msg.querySelector('[data-testid="user-message-content"]') as HTMLElement | null;
      if (!content) continue;
      btn = mark(el('button', { type: 'button', title: t('msgEdit') }), 'msg-edit');
        btn.textContent = t('msgEdit');
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const existing = msg.querySelector('[data-zg="msg-editbox"]');
          if (existing) {
            existing.remove();
            return;
          }
          const orig = (content.textContent ?? '').trim();
          const box = mark(el('div', { class: 'zg-editbox' }), 'msg-editbox');
          const ta = el('textarea');
          ta.value = orig;
          const actions = el('div', { class: 'zg-editbox__actions' });
          const cancelBtn = el('button', { type: 'button', class: 'zg-editbox__btn' }, t('msgEditCancel'));
          cancelBtn.addEventListener('click', () => box.remove());
          const fillBtn = el('button', { type: 'button', class: 'zg-editbox__btn' }, t('msgEditFill'));
          fillBtn.addEventListener('click', () => {
            const edited = ta.value.trim();
            box.remove();
            if (edited) void putPrompt(edited, undefined, false);
          });
          const curConv = currentConv();
          const turn = curConv ? matchTurns(curConv, [...userMessages()]).get(msg) : undefined;
          const curId = currentId();
          if (curId && turn && turn.step > 0) {
            const branchBtn = el('button', { type: 'button', class: 'zg-editbox__btn zg-editbox__btn--pri' }, t('msgEditBranch'));
            branchBtn.addEventListener('click', () => {
              const edited = ta.value.trim();
              if (!edited) return;
              branchBtn.disabled = true;
              void rpc<{ id: string | null }>('forkAtStep', { id: curId, step: Math.max(0, turn.step - 1) })
                .then((res) => {
                  box.remove();
                  if (res.id) openConversation(res.id);
                  setTimeout(() => void putPrompt(edited, undefined, false), 220);
                  toast(t('msgEditForked'));
                })
                .catch((err) => {
                  branchBtn.disabled = false;
                  toast(t('actionFailed', { error: errText(err) }), 'bad');
                });
            });
            actions.append(cancelBtn, fillBtn, branchBtn);
          } else {
            actions.append(cancelBtn, fillBtn);
          }
          box.append(ta, actions);
          msg.appendChild(box);
          ta.focus();
        });
        msg.appendChild(btn);
    }
  }

  const parts: Part[] = [{ name: 'msgedit', on: ['conversation', 'route'], run: renderMessageEdits, off: ctx.removeOwn('[data-zg="msg-edit"]') }];
  return {
    parts,
    dispose(): void {},
  };
}
