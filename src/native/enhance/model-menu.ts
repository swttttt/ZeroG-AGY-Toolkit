// Quota in Antigravity's model menu: what is left of each model's group, beside its name.
import { el, mark, setText } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import { minRemaining, type Quota, quotaTone } from './quota.js';

export function createModelMenu(ctx: EnhanceCtx, deps: Pick<Quota, 'quotaFor' | 'windowName'>) {
  const { cfg } = ctx;
  const { t, pct, until } = ctx.fmt;
  const { quotaFor, windowName } = deps;
  function renderModelMenu(): void {
    for (const panel of document.querySelectorAll('[data-testid="model-selector-panel"]')) {
      for (const row of panel.querySelectorAll('[data-testid="model-selector-effort-group-row"],[data-testid="model-selector-picker-row"]')) renderRow(row);
    }
  }
  function renderRow(row: Element): void {
    let tag = row.querySelector('[data-zg="mq"]') as HTMLElement | null;
    // 2.40's mode picker can supply its own quota, sometimes only after the row mounted.
    const label = row.getAttribute('data-model-label') || row.getAttribute('data-model-base');
    const q = cfg().features.modelQuota && label && !row.querySelector('[data-testid="model-selector-picker-quota"]') ? quotaFor(label) : null;
    const holder = row.querySelector('[data-testid="model-selector-effort-group"],[data-testid="model-selector-row-label"]')?.parentElement;
    if (!q?.buckets.length || !holder) {
      tag?.remove();
      return;
    }
    const f = minRemaining(q);
    tag ??= mark(el('span'), 'mq');
    if (tag.parentElement !== holder) holder.appendChild(tag);
    tag.setAttribute('data-tone', quotaTone(f));
    setText(tag, pct(f));
    const title = q.buckets.map((b) => `${windowName(b.window)} ${pct(b.remaining)}${b.remaining < 1 && until(b.resetAt) ? ` · ${t('quotaReset', { t: until(b.resetAt)! })}` : ''}`).join('\n');
    tag.title = `${t('quotaTitle', { name: q.name })}\n${title}`;
  }

  const parts: Part[] = [{ name: 'menu', on: ['menus', 'feed'], run: renderModelMenu, off: ctx.removeOwn('[data-zg="mq"]') }];
  return {
    parts,
    dispose(): void {},
  };
}
