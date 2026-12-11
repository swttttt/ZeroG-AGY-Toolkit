// The context window, in the input bar's card and in Antigravity's overview panel: what it holds by
// kind, the free space, and how many turns are left before it is full.
import type { ContextRunway, NativeConversationFeed } from '../../shared/api.js';
import { el } from './dom.js';
import type { EnhanceCtx } from './feature.js';

export function sevTone(sev: string): string {
  return sev === 'critical' ? 'critical' : sev === 'warn' ? 'warn' : sev === 'notice' ? 'notice' : 'ok';
}
/** At or below this many turns left, the context chip shows turns instead of a percentage. */
export const RUNWAY_CHIP_AT = 5;
export const ctxTone = (sev: string) => (sev === 'critical' ? 'critical' : sev === 'warn' ? 'warn' : 'ok');

export function createContextView(ctx: EnhanceCtx) {
  const { cfg, setCfg, feed, rpc, post, currentId, errText, toast, head, openZeroG } = ctx;
  const { t, num, compact, pct, ago } = ctx.fmt;
  function runwayText(rw: ContextRunway): string {
    if (rw.turns === undefined) return t('ctxRunwayFew', { need: num(rw.needed ?? 1) });
    if (rw.turns === 0) return t('ctxRunwayNow');
    const low = rw.low ?? rw.turns;
    const high = rw.high ?? rw.turns;
    return low === high ? t('ctxRunwayOne', { n: num(rw.turns) }) : t('ctxRunwayValue', { low: num(low), high: num(high) });
  }
  /** Antigravity's own context groups: the main four keep a colour, the rest share a neutral one. */
  const PART_TONES: Record<string, string> = { CHAT_MESSAGES: 'msg', TOOLS: 'tools', SYSTEM_PROMPT: 'sys', SKILLS: 'skills' };
  const PART_ORDER = Object.keys(PART_TONES);
  function partName(type: string): string {
    const key = `part_${type}`;
    if (cfg().strings[key]) return t(key);
    const words = type.toLowerCase().split('_').filter(Boolean);
    return words.map((w, i) => (i ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ') || type;
  }
  /**
   * Popover builders read the feed when they open, not when the chip was drawn: a chip
   * is redrawn only when it looks different, and its popover may hold more than it shows.
   */
  function contextPop(id: string) {
    return (b: HTMLElement) => {
      const fd = feed();
      const conv = fd?.conversation?.id === id ? fd.conversation : null;
      const ctx = conv?.context;
      if (!ctx) return;
      // Official figures need no label; parsed or estimated ones say so in the title.
      const title = ctx.source === 'official' ? t('ctxTitle') : `${t('ctxTitle')} · ${t(`tier_${ctx.source}`)}`;
      head(b, title, { label: t('openContext'), run: () => void openZeroG(`context?session=${id}`) });
      contextBody(b, ctx);
    };
  }
  /** What the context holds, Claude-style: total, one bar by kind, a row per kind, free space, turns left. */
  function contextBody(b: HTMLElement, ctx: NonNullable<NativeConversationFeed['context']>): void {
    const tone = ctxTone(ctx.severity);
    const sum = el('div', { class: 'zg-ctx__sum' });
    sum.append(
      el('span', { class: 'zg-ctx__used', ...(tone !== 'ok' ? { 'data-tone': tone } : {}) }, t('ctxUsedPct', { pct: pct(Math.min(1, ctx.utilization)) })),
      el('span', { class: 'zg-ctx__of' }, `${compact(ctx.used)} / ${compact(ctx.max)}`),
    );
    b.appendChild(sum);
    const max = Math.max(ctx.max, ctx.used, 1);
    const parts = (ctx.parts ?? []).filter((x) => x.tokens > 0);
    const rank = (type: string) => (PART_ORDER.includes(type) ? PART_ORDER.indexOf(type) : PART_ORDER.length);
    parts.sort((x, y) => rank(x.type) - rank(y.type) || y.tokens - x.tokens);
    // Segments sit apart on any surface (popover or Antigravity's panel); the rest of the track is free space.
    const bar = el('div', { class: 'zg-stack', 'aria-hidden': 'true' });
    const rows = el('div', { class: 'zg-parts' });
    const row = (part: string, name: string, tokens: number) => {
      rows.append(el('i', { class: 'zg-sw', 'data-part': part }), el('span', { class: 'zg-parts__name' }, name), el('span', { class: 'zg-parts__n' }, compact(tokens)), el('span', { class: 'zg-parts__p' }, pct(tokens / max)));
    };
    const segment = (part: string, tokens: number) => {
      const seg = el('i', { 'data-part': part });
      seg.style.width = `${Math.min(100, (tokens / max) * 100)}%`;
      bar.appendChild(seg);
    };
    if (parts.length) {
      for (const x of parts) {
        const part = PART_TONES[x.type] ?? 'other';
        segment(part, x.tokens);
        row(part, partName(x.type), x.tokens);
      }
    } else {
      // The host gave no breakdown: one segment for all that is used.
      segment(tone === 'ok' ? 'msg' : tone, ctx.used);
      row(tone === 'ok' ? 'msg' : tone, t('ctxUsed'), ctx.used);
    }
    row('free', t('ctxFree'), Math.max(0, ctx.max - ctx.used));
    bar.appendChild(el('i', { 'data-part': 'free' }));
    b.append(bar, rows);
    const rw = ctx.runway;
    let line: { text: string; tone?: string; title?: string } | null = null;
    if (rw && rw.turns !== undefined) {
      const limit = t(rw.limitSource === 'compaction' ? 'ctxLimitCompaction' : 'ctxLimitMax');
      line = {
        text: runwayText(rw),
        ...(rw.turns <= RUNWAY_CHIP_AT ? { tone: 'warn' } : {}),
        title: `${t('ctxRunwayBasis', { k: num(rw.samples), per: compact(rw.perTurn), limit, left: compact(rw.remaining) })}\n${t('ctxRunwayNote')}`,
      };
    } else if (ctx.callsUntilFull !== undefined) {
      // Too few turns to go by: the per-call estimate is the best there is.
      line = { text: t('ctxCallsLeft', { n: num(ctx.callsUntilFull) }), title: [rw ? runwayText(rw) : '', t('ctxCallsNote')].filter(Boolean).join('\n') };
    }
    if (line) {
      const e = el('div', { class: 'zg-ctx__line', ...(line.tone ? { 'data-tone': line.tone } : {}) }, line.text);
      if (line.title) e.title = line.title;
      b.appendChild(e);
    }
    const when = ago(ctx.at);
    const meta = [when ? t('ctxUpdated', { t: when }) : '', ctx.compactions ? t('ctxCompacted', { n: num(ctx.compactions) }) : ''].filter(Boolean).join(' · ');
    if (meta) b.appendChild(el('div', { class: 'zg-ctx__meta' }, meta));
    const targetRow = el('div', { class: 'zg-ctx-targets' });
    targetRow.appendChild(el('span', {}, t('ctxTarget')));
    const seg = el('div', { class: 'zg-seg' });
    const activeTarget = ctx.target ?? cfg().contextTarget ?? 0;
    for (const opt of [
      { v: 0, label: t('ctxTargetAuto') },
      { v: 256_000, label: '256K' },
      { v: 500_000, label: '500K' },
      { v: 1_000_000, label: '1M' },
    ]) {
      const btn = el('button', { type: 'button', 'aria-pressed': String(activeTarget === opt.v) }, opt.label);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setCfg({ ...cfg(), contextTarget: opt.v });
        for (const c of seg.querySelectorAll('button')) c.setAttribute('aria-pressed', String(c === btn));
        void rpc('contextTarget', { value: opt.v })
          .then(() => post({ op: 'hello', path: location.pathname, id: currentId(), hidden: document.hidden }))
          .catch((err) => toast(t('actionFailed', { error: errText(err) }), 'bad'));
      });
      seg.appendChild(btn);
    }
    targetRow.appendChild(seg);
    b.appendChild(targetRow);
  }
  return { contextPop, contextBody };
}

export type ContextView = ReturnType<typeof createContextView>;
