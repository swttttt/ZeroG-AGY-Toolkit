// Quota in Antigravity's model menu: what is left of each model's group, beside its name.
import { el, mark, setText } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import { minRemaining, type Quota, quotaTone } from './quota.js';

export function createModelMenu(ctx: EnhanceCtx, deps: Pick<Quota, 'quotaFor' | 'windowName'>) {
  const { cfg } = ctx;
  const { t, pct, until } = ctx.fmt;
  const { quotaFor, windowName } = deps;
  function renderModelMenu(): void {
    const panel = document.querySelector('[data-testid="model-selector-panel"]');
    if (!panel) return;
    for (const row of panel.querySelectorAll('[data-testid="model-selector-effort-group-row"][data-model-base]')) {
      let tag = row.querySelector('[data-zg="mq"]') as HTMLElement | null;
      const q = cfg().features.modelQuota ? quotaFor(row.getAttribute('data-model-base') ?? '') : null;
      if (!q || !q.buckets.length) {
        tag?.remove();
        continue;
      }
      const f = minRemaining(q);
      const name = row.querySelector('[data-testid="model-selector-effort-group"]');
      const holder = name?.parentElement;
      if (!holder) continue;
      if (!tag) {
        tag = mark(el('span'), 'mq');
        holder.appendChild(tag);
      }
      tag.setAttribute('data-tone', quotaTone(f));
      setText(tag, pct(f));
      const title = q.buckets.map((b) => `${windowName(b.window)} ${pct(b.remaining)}${b.remaining < 1 && until(b.resetAt) ? ` · ${t('quotaReset', { t: until(b.resetAt)! })}` : ''}`).join('\n');
      tag.title = `${t('quotaTitle', { name: q.name })}\n${title}`;
    }
  }

  const parts: Part[] = [{ name: 'menu', on: ['menus'], run: renderModelMenu, off: ctx.removeOwn('[data-zg="mq"]') }];
  return {
    parts,
    dispose(): void {},
  };
}
