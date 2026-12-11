// The quota halo: what is left of the selected model's quota, as a line along the input box's edge.
import type { NativeQuotaGroup } from '../../shared/api.js';
import { el, mark, svgEl } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';
import type { EnhanceConfig } from './types.js';

/** 'one': the window with the least left. 'two': the shorter window on the edge, the longer one just outside. */
export function haloRings(cfg: EnhanceConfig, q: NativeQuotaGroup): NativeQuotaGroup['buckets'] {
  if (cfg.halo?.rings === 'two' && q.buckets.length > 1) {
    const rank = (w: string) => (w === '5h' ? 0 : w === 'daily' ? 1 : w === 'weekly' ? 2 : 3);
    return [...q.buckets].sort((a, b) => rank(a.window) - rank(b.window)).slice(0, 2);
  }
  return [q.buckets.reduce((a, b) => (b.remaining < a.remaining ? b : a))];
}

export function createHalo(ctx: EnhanceCtx, deps: { quotaFor(label: string): NativeQuotaGroup | null; measureShell(): void }) {
  const { cfg, inputBox, inputShell, cssOf, boxOf, schedule, comets, livePhase } = ctx;
  const { quotaFor } = deps;
  /** Above half the line keeps the theme's colour; it warms as the quota runs down. */
  const haloTone = (f: number) => (f <= 0.05 ? 'critical' : f <= 0.2 ? 'warn' : f <= 0.5 ? 'notice' : 'ok');
  /**
   * Half of the box's outline, from the middle of the top edge round one side to the middle of the
   * bottom. Two halves with the same share drawn grow out of the top like a gauge and meet at the
   * bottom when the quota is full. `o` moves the outline out (positive) or in.
   */
  function haloHalf(w: number, h: number, r: number, o: number, right: boolean): string {
    const x0 = -o;
    const y0 = -o;
    const x1 = w + o;
    const y1 = h + o;
    const R = Math.max(0, r + o);
    const cx = w / 2;
    const f = (n: number) => n.toFixed(2);
    return right
      ? `M${f(cx)} ${f(y0)}H${f(x1 - R)}A${f(R)} ${f(R)} 0 0 1 ${f(x1)} ${f(y0 + R)}V${f(y1 - R)}A${f(R)} ${f(R)} 0 0 1 ${f(x1 - R)} ${f(y1)}H${f(cx)}`
      : `M${f(cx)} ${f(y0)}H${f(x0 + R)}A${f(R)} ${f(R)} 0 0 0 ${f(x0)} ${f(y0 + R)}V${f(y1 - R)}A${f(R)} ${f(R)} 0 0 0 ${f(x0 + R)} ${f(y1)}H${f(cx)}`;
  }
  let haloObs: ResizeObserver | null = null;
  let haloShell: Element | null = null;
  function renderHalo(): void {
    const shell = inputShell();
    const trigger = inputBox()?.querySelector('[data-testid="model-selector-trigger"]');
    const q = cfg().features.quotaHalo && shell && trigger ? quotaFor(trigger.getAttribute('aria-label') ?? trigger.textContent ?? '') : null;
    const usable = !!shell && !!q && q.buckets.length > 0 && cssOf(shell, 'position') !== 'static';
    let h = usable ? (shell!.querySelector(':scope > [data-zg="halo"]') as HTMLElement | null) : null;
    for (const old of document.querySelectorAll('[data-zg="halo"]')) if (old !== h) old.remove();
    if (!usable || !shell || !q) {
      haloObs?.disconnect();
      haloObs = null;
      haloShell = null;
      return;
    }
    // The outline follows the box as it grows with the draft or the window is resized.
    if (haloShell !== shell) {
      haloObs?.disconnect();
      haloShell = shell;
      haloObs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => schedule('input')) : null;
      haloObs?.observe(shell);
    }
    if (!h) {
      h = mark(el('span', { 'aria-hidden': 'true' }), 'halo');
      shell.prepend(h);
    }
    // While the agent works the running light has the edge to itself.
    h.toggleAttribute('data-quiet', !!(cfg().features.runGlow && comets && livePhase()));
    const rings = haloRings(cfg(), q);
    const { w, h: hh } = boxOf(shell);
    const shares = rings.map((b) => Math.max(0, Math.min(1, b.remaining)));
    const geo = `${w}x${hh}r${cssOf(shell, 'borderTopLeftRadius')}n${rings.length}`;
    if (h.getAttribute('data-geo') !== geo) {
      h.setAttribute('data-geo', geo);
      if (w < 8 || hh < 8) {
        h.replaceChildren();
        return;
      }
      const radius = Math.max(0, Math.min(parseFloat(cssOf(shell, 'borderTopLeftRadius')) || 0, w / 2, hh / 2));
      const svg = svgEl('svg', { width: w, height: hh, viewBox: `0 0 ${w} ${hh}` });
      rings.forEach((_, i) => {
        // The first line lies on the edge of Antigravity's card (1 px inside the frame), over it, so the
        // box's own border takes the colour; the second runs 3 px outside the frame.
        const o = i === 0 ? -1 : 3;
        const g = svgEl('g', i ? { 'data-outer': '' } : {});
        for (const right of [true, false]) {
          const p = svgEl('path', { d: haloHalf(w, hh, radius, o, right), pathLength: 1 });
          p.style.strokeDasharray = `${shares[i]!.toFixed(4)} 1`;
          g.appendChild(p);
        }
        svg.appendChild(g);
      });
      h.replaceChildren(svg);
    }
    h.querySelectorAll('g').forEach((g, i) => {
      const f = shares[i];
      if (f === undefined) return;
      g.setAttribute('data-tone', haloTone(f));
      g.setAttribute('data-window', rings[i]!.window);
      g.toggleAttribute('data-empty', f <= 0.001);
      for (const p of g.querySelectorAll('path')) p.style.strokeDasharray = `${f.toFixed(4)} 1`;
    });
  }

  const parts: Part[] = [{ name: 'halo', on: ['input', 'feed', 'route'], measure: deps.measureShell, run: renderHalo, off: ctx.removeOwn('[data-zg="halo"]') }];
  return {
    parts,
    dispose(): void {
      haloObs?.disconnect();
      haloObs = null;
      haloShell = null;
    },
  };
}
