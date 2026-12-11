// The input bar: context and quota chips beside the model picker (each with its card), and buttons for
// a taller box, prompt templates and an AI rewrite of the draft.
import { RUNWAY_CHIP_AT, sevTone } from './context.js';
import { el, icon, mark, setText } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import { SVG_NS } from './icons.js';
import { ovOn } from './overview.js';
import { minRemaining, QUOTA_NUMBER_AT, type Quota, quotaTone } from './quota.js';

export function createInput(
  ctx: EnhanceCtx,
  deps: Pick<Quota, 'quotaFor' | 'quotaPop'> & {
    contextPop(id: string): (b: HTMLElement) => void;
    pasteInto(ed: HTMLElement, text: string, at: Range | null): Promise<void>;
    putPrompt(text: string, id?: string, inline?: boolean): Promise<void>;
    openPalette(mode: 'all' | 'prompts'): void;
  },
) {
  const { cfg, draft, rpc, errText, render, look, inputBox, cssOf, currentConv, pop, openPop, closePop, hoverPop, head, stale, markStale, toast } = ctx;
  const { t, num, pct } = ctx.fmt;
  const { quotaFor, quotaPop, contextPop, pasteInto, putPrompt, openPalette } = deps;
  /** The input box is taller (the button in the input bar), until the draft is sent or cleared. */
  let tall = false;
  /** What the input bar's chips were last built from. */
  let inputSig = '';
  function ring(fraction: number): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('data-zg-ring', '');
    svg.setAttribute('aria-hidden', 'true');
    const c = 2 * Math.PI * 6;
    const track = document.createElementNS(SVG_NS, 'circle');
    track.setAttribute('cx', '8');
    track.setAttribute('cy', '8');
    track.setAttribute('r', '6');
    track.setAttribute('class', 'zg-track');
    const arc = document.createElementNS(SVG_NS, 'circle');
    arc.setAttribute('cx', '8');
    arc.setAttribute('cy', '8');
    arc.setAttribute('r', '6');
    arc.setAttribute('class', 'zg-arc');
    arc.setAttribute('stroke-dasharray', String(c));
    arc.setAttribute('stroke-dashoffset', String(c * (1 - Math.max(0, Math.min(1, fraction)))));
    svg.append(track, arc);
    return svg;
  }
  /** A small battery: how much of the model's quota is left (the ring beside it is context used). */
  function gauge(fraction: number): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 20 12');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '11');
    svg.setAttribute('data-zg-gauge', '');
    svg.setAttribute('aria-hidden', 'true');
    const shell = document.createElementNS(SVG_NS, 'path');
    shell.setAttribute('class', 'zg-shell');
    shell.setAttribute('d', 'M3.5 1.5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM18.5 4.5v3');
    const level = document.createElementNS(SVG_NS, 'rect');
    level.setAttribute('class', 'zg-level');
    level.setAttribute('x', '3.5');
    level.setAttribute('y', '3.5');
    level.setAttribute('height', '5');
    level.setAttribute('rx', '1');
    level.setAttribute('width', String(Math.round(11 * Math.max(0, Math.min(1, fraction)) * 10) / 10));
    svg.append(shell, level);
    return svg;
  }
  function chip(kind: string, tag: 'button' | 'span' = 'span'): HTMLElement {
    const e = el(tag, { 'data-zg-chip': kind });
    if (tag === 'button') e.setAttribute('type', 'button');
    return e;
  }

  /** The input bar's layout reads, done before any part of the pass writes. */
  function measureInput(): void {
    const box = inputBox();
    const trigger = box?.querySelector('[data-testid="model-selector-trigger"]');
    if (!cfg().features.inputBar || !box || !trigger) return;
    inputAnchor(box, trigger);
    inputOverflows();
  }
  /** The picker sits in block wrappers: up to the one that is an item of the toolbar's flex row. */
  function inputAnchor(box: Element, trigger: Element): Element {
    let anchor: Element = trigger;
    for (let i = 0; i < 4 && anchor.parentElement && anchor.parentElement !== box; i++) {
      const d = cssOf(anchor.parentElement, 'display');
      if (d === 'flex' || d === 'inline-flex') break;
      anchor = anchor.parentElement;
    }
    return anchor;
  }
  /** Whether the draft no longer fits and the box scrolls. */
  function inputOverflows(): boolean {
    const scroller = inputScroller();
    if (!scroller) return false;
    const memo = look();
    if (memo?.overflow !== undefined) return memo.overflow;
    const over = scroller.scrollHeight > scroller.clientHeight + 4;
    if (memo) memo.overflow = over;
    return over;
  }
  function renderInput(): void {
    const box = inputBox();
    const trigger = box?.querySelector('[data-testid="model-selector-trigger"]');
    let host = document.querySelector('[data-zg="input"]') as HTMLElement | null;
    if (!cfg().features.inputBar || !box || !trigger) {
      host?.remove();
      document.querySelector('[data-zg="input-r"]')?.remove();
      inputSig = '';
      return;
    }
    const anchor = inputAnchor(box, trigger);
    if (!host || host.previousElementSibling !== anchor) {
      host?.remove();
      host = mark(el('span'), 'input');
      anchor.after(host);
      inputSig = '';
    }
    const conv = currentConv();
    // Context: a ring on the right of the footer, as in Claude; the number shows only when it matters.
    // With 上下文 in Antigravity's overview panel the ring would say it twice: there it is only a warning.
    const ctx = conv?.context;
    const rw = ctx?.runway;
    const turnsLeft = rw?.turns;
    // A few turns left says more than a percentage: the chip switches to it.
    const short = turnsLeft !== undefined && turnsLeft <= RUNWAY_CHIP_AT;
    const tone = sevTone(ctx?.severity ?? '');
    const urgent = short || tone === 'warn' || tone === 'critical';
    const label = trigger.getAttribute('aria-label') ?? trigger.textContent ?? '';
    const q = quotaFor(label);
    // Taller box: offered only once the draft no longer fits and the box scrolls,
    // and dropped again when the draft is sent or cleared.
    if (tall && !draft().trim()) {
      tall = false;
      applyTall();
    }
    const offerTall = tall || inputOverflows();
    const perm = box.querySelector('[data-testid="permissions-selector-trigger"]');
    // Everything the chips are made of: when none of it changed, nothing is built at all.
    const sig = JSON.stringify([
      cfg().lang,
      conv?.id ?? '',
      ctx ? [ctx.utilization, ctx.severity, turnsLeft ?? null, ovOn(cfg(), 'context')] : null,
      q ? [q.name, q.buckets] : null,
      tall,
      offerTall,
      !!cfg().features.palette,
      !!(cfg().ai?.enabled && cfg().ai?.promptEnhance),
    ]);
    const rnow = document.querySelector('[data-zg="input-r"]');
    if (sig === inputSig && !stale() && (!rnow || rnow.previousElementSibling === perm)) return;
    const parts: HTMLElement[] = [];
    const right: HTMLElement[] = [];
    if (ctx && (!ovOn(cfg(), 'context') || urgent)) {
      const c = chip('context', 'button');
      c.setAttribute('data-tone', short && tone === 'ok' ? 'notice' : tone);
      c.setAttribute('aria-label', `${t('ctxLabel')} ${pct(ctx.utilization)}${short ? ` · ${t('ctxTurnsShort', { n: num(turnsLeft) })}` : ''}`);
      c.append(ring(ctx.utilization));
      if (short) c.append(el('span', {}, t('ctxTurnsShort', { n: num(turnsLeft) })));
      else if (tone !== 'ok' && tone !== 'notice') c.append(el('span', {}, pct(ctx.utilization)));
      const build = contextPop(conv!.id);
      hoverPop(c, 'ctx', build);
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(c, 'ctx', build, { pinned: true });
      });
      right.push(c);
    }
    // Quota for the selected model
    if (q && q.buckets.length) {
      const f = minRemaining(q);
      const c = chip('quota', 'button');
      c.setAttribute('data-tone', quotaTone(f) === 'ok' ? 'ok' : quotaTone(f));
      c.setAttribute('aria-label', `${t('quotaLabel')} ${pct(f)}`);
      // Plenty left: the battery says enough. The number appears once it is worth watching.
      c.append(gauge(f));
      if (f <= QUOTA_NUMBER_AT) c.append(el('span', {}, pct(f)));
      hoverPop(c, 'quota', quotaPop(q.name));
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        openPop(c, 'quota', quotaPop(q.name), { pinned: true });
      });
      parts.push(c);
    }
    if (offerTall) {
      const c = chip('tall', 'button');
      c.setAttribute('aria-label', t(tall ? 'collapse' : 'expand'));
      c.setAttribute('title', t(tall ? 'collapse' : 'expand'));
      c.appendChild(icon(tall ? 'shrink' : 'expand', 13));
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        tall = !tall;
        applyTall();
        render();
      });
      parts.push(c);
    }
    // Prompt templates and past prompts, put at the end of the draft.
    if (cfg().features.palette) {
      const c = chip('prompts', 'button');
      c.setAttribute('aria-label', t('promptChip'));
      c.setAttribute('title', t('promptChip'));
      c.appendChild(icon('book', 13));
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        openPalette('prompts');
      });
      parts.push(c);
    }
    // M6: AI prompt enhancement button in the input bar
    if (cfg().ai?.enabled && cfg().ai?.promptEnhance) {
      const c = chip('enhance-prompt', 'button');
      c.setAttribute('aria-label', t('aiEnhanceChip'));
      c.setAttribute('title', t('aiEnhanceChip'));
      c.appendChild(icon('zap', 13));
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        const ed = box.querySelector('[contenteditable="true"]') as HTMLElement | null;
        const curText = (ed?.innerText ?? draft()).trim();
        if (!curText) {
          toast(t('aiEnhanceEmpty'));
          return;
        }
        openPop(
          c,
          'ai-enhance',
          (popBox) => {
            head(popBox, t('aiEnhanceTitle'));
            const pre = el('div', { class: 'zg-enhance-pre' }, t('aiEnhanceLoading'));
            const actions = el('div', { class: 'zg-editbox__actions' });
            popBox.append(pre, actions);
            void rpc<{ enhanced: string }>('aiEnhancePrompt', { draft: curText, lang: cfg().lang }, 30_000)
              .then((res) => {
                if (!popBox.isConnected) return;
                const text = (res?.enhanced ?? '').trim();
                if (!text) {
                  setText(pre, t('palEmpty'));
                  return;
                }
                setText(pre, text);
                const cancelBtn = el('button', { type: 'button', class: 'zg-editbox__btn' }, t('msgEditCancel'));
                cancelBtn.addEventListener('click', closePop);
                const applyBtn = el('button', { type: 'button', class: 'zg-editbox__btn zg-editbox__btn--pri' }, t('aiEnhanceApply'));
                applyBtn.addEventListener('click', () => {
                  closePop();
                  if (ed && ed.isConnected) {
                    const r = document.createRange();
                    r.selectNodeContents(ed);
                    void pasteInto(ed, text, r);
                  } else {
                    void putPrompt(text, undefined, false);
                  }
                });
                actions.replaceChildren(cancelBtn, applyBtn);
              })
              .catch((err) => {
                if (popBox.isConnected) setText(pre, errText(err));
              });
          },
          { pinned: true },
        );
      });
      parts.push(c);
    }
    // Right of the footer, after Antigravity's permissions picker; without it the ring stays on the left.
    let rhost = rnow as HTMLElement | null;
    let done = true;
    if (!perm) {
      rhost?.remove();
      parts.unshift(...right);
    } else if (!right.length) {
      rhost?.remove();
    } else {
      if (!rhost || rhost.previousElementSibling !== perm) {
        rhost?.remove();
        rhost = mark(el('span'), 'input-r');
        perm.after(rhost);
      }
      done = swapChips(rhost, right, conv?.id ?? '');
    }
    if (!swapChips(host, parts, conv?.id ?? '')) done = false;
    // A swap held back under an open popover has to be tried again, same data or not.
    inputSig = done ? sig : '';
  }
  /**
   * Swaps a chip host's children only when something changed, and never under an
   * open popover of the same conversation: it refreshes once the popover closes.
   * False when it was held back.
   */
  function swapChips(host: HTMLElement, parts: HTMLElement[], convId: string): boolean {
    const sig = parts.map((p) => p.outerHTML).join('');
    if (host.getAttribute('data-sig') === sig) return true;
    const open = pop();
    if (open && host.contains(open.anchor) && host.getAttribute('data-conv') === convId) {
      markStale();
      return false;
    }
    if (open && host.contains(open.anchor)) closePop();
    host.replaceChildren(...parts);
    host.setAttribute('data-sig', sig);
    host.setAttribute('data-conv', convId);
    return true;
  }
  /** The box that scrolls a long draft: the editable itself or its nearest ancestor with a max height. */
  function inputScroller(): HTMLElement | null {
    const ed = (inputBox()?.querySelector('[contenteditable="true"],[contenteditable=""]') ?? null) as HTMLElement | null;
    for (let e: HTMLElement | null = ed; e && e !== document.body; e = e.parentElement) {
      if (cssOf(e, 'maxHeight') !== 'none') return e;
    }
    return ed;
  }
  function applyTall(): void {
    for (const e of document.querySelectorAll('[data-zg-tall]')) if (!tall || !e.closest('[data-testid="agent-input-box"]')) e.removeAttribute('data-zg-tall');
    if (tall) inputScroller()?.setAttribute('data-zg-tall', '');
  }

  const parts: Part[] = [
    { name: 'input', on: ['input', 'overview', 'feed', 'route'], measure: measureInput, run: renderInput, off: ctx.removeOwn('[data-zg="input"],[data-zg="input-r"]') },
    { name: 'tall', on: ['input'], run: () => tall && applyTall() },
  ];
  return {
    parts,
    /** Configured again: the chips are built afresh. */
    rearm(): void {
      inputSig = '';
    },
    dispose(): void {
      inputSig = '';
      tall = false;
      try {
        for (const e of document.querySelectorAll('[data-zg-tall]')) e.removeAttribute('data-zg-tall');
      } catch {
        // best effort: cleanup never throws into the host
      }
    },
  };
}
