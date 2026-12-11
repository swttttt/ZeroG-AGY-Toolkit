// Running visuals: the light along the input box's edge while the agent works, the phase orb in the
// line under the box, and the stillness of a hidden window that they and the sidebar's comets share.
import type { EffectLevel, EffectPalette } from '../../shared/comet.js';
import { el, mark, reducedMotion, setText } from './dom.js';
import type { EnhanceCtx, Part } from './feature.js';

/** What the agent is doing, by the kind of its step: the words for it in the window. */
export const PHASE_KEY: Record<string, string> = { think: 'phThink', command: 'phCommand', edit: 'phEdit', read: 'phRead', search: 'phSearch', browser: 'phBrowser', mcp: 'phMcp', plan: 'phPlan', wait: 'phWaiting' };

export function createVisuals(ctx: EnhanceCtx) {
  const { cfg, comets, inputShell, cssOf, boxOf, livePhase } = ctx;
  const { t } = ctx.fmt;
  /**
   * A hidden window (minimised, or another tab in front) holds every effect still. A window that
   * is visible but not focused keeps moving: that is exactly when a glance should tell you the
   * agent is still working.
   */
  let still = false;
  function updateStill(): void {
    const next = document.hidden;
    if (next === still) return;
    still = next;
    comets?.hold(still);
    for (const e of document.querySelectorAll('[data-zg="glow"],[data-zg="rowglow"]')) e.toggleAttribute('data-still', still);
    if (!still) orbKick();
  }
  const FX_LEVELS = ['light', 'standard', 'bold'];
  const FX_PALETTES = ['orbit', 'dawn', 'lagoon', 'ink', 'host'];
  /** The effect settings, checked: a bad value falls back to the default look. */
  function fx(): { level: EffectLevel; palette: EffectPalette; speed: number } {
    const e = cfg().effects;
    return {
      level: (e && FX_LEVELS.includes(e.level) ? e.level : 'standard') as EffectLevel,
      palette: (e && FX_PALETTES.includes(e.palette) ? e.palette : 'orbit') as EffectPalette,
      speed: e && Number.isFinite(e.speed) ? Math.max(50, Math.min(200, e.speed)) : 100,
    };
  }
  /** Changes whenever Antigravity's theme does, so the effect's colours are worked out again. */
  function themeKey(): string {
    const cs = getComputedStyle(document.documentElement);
    return `${cs.getPropertyValue('--background')}|${cs.getPropertyValue('--primary')}|${cs.getPropertyValue('--warning')}|${document.documentElement.className}`;
  }
  /**
   * A comet along the edge of Antigravity's composer. Its layer sits under the composer's card, so
   * the light shows on the 1 px ring and just outside it, never over what you type.
   */
  /** The input box's outline and the running light around it: one look at the box for both. */
  function measureShell(): void {
    const shell = inputShell();
    if (!shell || !(cfg().features.runGlow || cfg().features.quotaHalo)) return;
    if (cssOf(shell, 'position') === 'static') return;
    if (cfg().features.quotaHalo) {
      boxOf(shell);
      cssOf(shell, 'borderTopLeftRadius');
    }
  }
  function renderGlow(): void {
    const shell = inputShell();
    const ph = cfg().features.runGlow && comets ? livePhase() : null;
    const usable = !!shell && !!ph && cssOf(shell, 'position') !== 'static';
    let g = usable ? (shell!.querySelector(':scope > [data-zg="glow"]:not([data-leaving])') as HTMLElement | null) : null;
    for (const old of document.querySelectorAll('[data-zg="glow"]:not([data-leaving])')) if (old !== g) comets ? comets.leave(old as HTMLElement) : old.remove();
    if (!usable || !shell || !ph || !comets) return;
    if (!g) {
      g = mark(el('span', { 'aria-hidden': 'true' }), 'glow');
      shell.prepend(g);
    }
    g.toggleAttribute('data-still', still);
    comets.sync(g, shell, { kind: 'ring', ...fx(), state: ph.state, theme: themeKey() });
  }

  const ORB_N = 9;
  /** The orb's points, from the effect palette's first colour to its second. */
  let orbColors: string[] = [];
  let orbColorsFor = '';
  function orbPalette(where: Element): string[] {
    const key = `${fx().palette}|${themeKey()}`;
    if (key === orbColorsFor && orbColors.length) return orbColors;
    const { a, b }: { a: [number, number, number]; b: [number, number, number] } = comets ? comets.tones(fx().palette, where) : { a: [91, 141, 239], b: [167, 123, 243] };
    orbColors = Array.from({ length: ORB_N }, (_, i) => {
      const f = i / (ORB_N - 1);
      const mix = (x: number, y: number) => Math.round(x + (y - x) * f);
      return `rgb(${mix(a[0], b[0])},${mix(a[1], b[1])},${mix(a[2], b[2])})`;
    });
    orbColorsFor = key;
    return orbColors;
  }
  let orb: { el: HTMLElement; canvas: HTMLCanvasElement; what: HTMLElement; target: HTMLElement; pts: Array<{ x: number; y: number; a: number }>; shape: string; frame: number; last: number; colors: string[] } | null = null;
  /** Where particle i sits at time t (seconds) in a 16 px box, and how bright it is. Each shape stands for one kind of step. */
  function orbPoint(shape: string, t: number, i: number): { x: number; y: number; a: number } {
    const n = ORB_N;
    const ang = (i / n) * Math.PI * 2;
    const wave = (v: number) => 0.5 + 0.5 * Math.sin(v);
    switch (shape) {
      case 'wait': {
        // Gathered into one small point that breathes.
        const r = 1.4 + 0.8 * wave(t * 2.4);
        return { x: 8 + Math.cos(ang) * r, y: 8 + Math.sin(ang) * r, a: 0.45 + 0.55 * wave(t * 2.4) };
      }
      case 'command': {
        // A ring turning fast, its head bright.
        const a = ang + t * 4.2;
        return { x: 8 + Math.cos(a) * 5.4, y: 8 + Math.sin(a) * 5.4, a: 0.15 + 0.85 * ((i + 1) / n) };
      }
      case 'edit': {
        // A grid filling in, cell by cell, like typing.
        const col = i % 3;
        const row = Math.floor(i / 3);
        const typed = Math.floor(t * 5) % (n + 4);
        return { x: 8 + (col - 1) * 4.4, y: 8 + (row - 1) * 4.4, a: i < typed ? 0.95 : 0.2 };
      }
      case 'read':
      case 'plan': {
        // Lines of text, long to short, a highlight passing over them.
        const row = i < 4 ? 0 : i < 7 ? 1 : 2;
        const col = i < 4 ? i : i < 7 ? i - 4 : i - 7;
        const x = 2.6 + col * 3.6;
        const y = 8 + (row - 1) * 4.4;
        const sweep = -2 + ((t * 0.75) % 1) * 20;
        const near = Math.max(0, 1 - Math.abs(x + row * 3 - sweep) / 4);
        return { x, y, a: shape === 'plan' && col === 0 ? 0.95 : 0.34 + 0.66 * near };
      }
      case 'search': {
        // Points scattered on a disc, lit as a radar sweep passes.
        const r = 1.6 + 4 * Math.sqrt((i + 0.5) / n);
        const th = i * 2.39996;
        const sweep = t * 3.2;
        const d = Math.abs(((th - sweep) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
        return { x: 8 + Math.cos(th) * r, y: 8 + Math.sin(th) * r, a: 0.18 + 0.82 * Math.max(0, 1 - d / 1.3) };
      }
      case 'browser': {
        // A globe: two orbits crossing.
        const flat = i < 5;
        const ph = t * 1.8 + (flat ? i : i - 5) * (Math.PI * 2) / (flat ? 5 : 4);
        const rx = flat ? 5.6 : 2.2;
        const ry = flat ? 2.2 : 5.6;
        return { x: 8 + Math.cos(ph) * rx, y: 8 + Math.sin(ph) * ry, a: 0.3 + 0.7 * wave(ph) };
      }
      case 'mcp': {
        // A hub and its spokes, pulses running outward.
        if (i === 0) return { x: 8, y: 8, a: 1 };
        const a = ((i - 1) / (n - 1)) * Math.PI * 2;
        const pulse = wave(t * 3.4 - i * 0.9);
        const r = 3.6 + 2 * pulse;
        return { x: 8 + Math.cos(a) * r, y: 8 + Math.sin(a) * r, a: 0.3 + 0.7 * pulse };
      }
      default: {
        // Thinking: a loose cloud drifting and breathing.
        const dir = i % 2 ? 1 : -1;
        const a = ang + t * (0.55 + 0.2 * (i % 3)) * dir;
        const r = 2.2 + 3.2 * wave(t * 1.3 + i * 1.7);
        return { x: 8 + Math.cos(a) * r, y: 8 + Math.sin(a) * r * 0.9, a: 0.4 + 0.6 * wave(t * 2 + i) };
      }
    }
  }
  function drawOrb(t: number, follow: number): void {
    if (!orb) return;
    const c = orb.canvas;
    const dpr = Math.max(1, Math.min(3, devicePixelRatio || 1));
    const px = Math.round(16 * dpr);
    if (c.width !== px) {
      c.width = px;
      c.height = px;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, 16, 16);
    const waiting = orb.shape === 'wait';
    const amber = waiting ? getComputedStyle(orb.el).color : '';
    const colors = waiting ? [] : orb.colors;
    for (let i = 0; i < ORB_N; i++) {
      const to = orbPoint(orb.shape, t, i);
      const p = orb.pts[i]!;
      // Each point eases toward its place: a new kind of step morphs the orb instead of cutting to it.
      p.x += (to.x - p.x) * follow;
      p.y += (to.y - p.y) * follow;
      p.a += (to.a - p.a) * follow;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.a));
      ctx.fillStyle = waiting ? amber : (colors[i] ?? amber);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function orbTick(now: number): void {
    if (!orb) return;
    orb.frame = 0;
    if (!orb.el.isConnected || still) return;
    if (reducedMotion()) {
      // One still picture of the shape.
      drawOrb(0, 1);
      return;
    }
    // About 30 frames a second is plenty for 9 points; the rest of the time the window is left alone.
    if (orb.last && now - orb.last < 32) {
      orb.frame = requestAnimationFrame(orbTick);
      return;
    }
    const dt = orb.last ? Math.min(0.2, (now - orb.last) / 1000) : 1;
    orb.last = now;
    drawOrb(now / 1000, 1 - Math.exp(-dt * 7));
    orb.frame = requestAnimationFrame(orbTick);
  }
  function orbKick(): void {
    if (!orb || orb.frame) return;
    orb.last = 0;
    orb.frame = requestAnimationFrame(orbTick);
  }
  function stopOrb(): void {
    if (!orb) return;
    if (orb.frame) cancelAnimationFrame(orb.frame);
    orb.el.remove();
    orb = null;
  }
  /** The orb and what the agent is doing, for the line under the input box; null when it is not working. */
  function phaseView(): HTMLElement | null {
    const ph = cfg().features.phaseOrb ? livePhase() : null;
    if (!ph) {
      stopOrb();
      return null;
    }
    if (!orb) {
      const e = mark(el('span'), 'phase');
      const canvas = el('canvas', { 'aria-hidden': 'true' }) as HTMLCanvasElement;
      const what = el('span', { class: 'zg-phase__what' });
      const target = el('span', { class: 'zg-phase__target' });
      e.append(canvas, what, target);
      orb = { el: e, canvas, what, target, pts: Array.from({ length: ORB_N }, () => ({ x: 8, y: 8, a: 0 })), shape: '', frame: 0, last: 0, colors: [] };
    }
    // Worked out where the orb will sit (the footer), so the theme's variables apply.
    const footer = document.querySelector('[data-zg="footer"]') ?? document.body;
    orb.colors = orbPalette(footer);
    const shape = ph.state === 'waiting' ? 'wait' : ph.kind && ph.kind !== 'other' ? ph.kind : 'think';
    if (orb.shape !== shape) {
      orb.shape = shape;
      // A still orb is redrawn once in its new shape.
      if (reducedMotion() || still) requestAnimationFrame(() => orb && drawOrb(0, 1));
    }
    orb.el.setAttribute('data-state', ph.state);
    const what = t(PHASE_KEY[shape] ?? 'phThink');
    // Paths read best by their file name; commands as typed.
    const full = ph.state === 'waiting' ? '' : (ph.target ?? '').trim();
    const short = full && (shape === 'edit' || shape === 'read') && /[\\/]/.test(full) ? full.split(/[\\/]/).filter(Boolean).pop() ?? full : full;
    setText(orb.what, what);
    setText(orb.target, short.slice(0, 80));
    const title = full ? `${what}: ${full}` : what;
    if (orb.el.title !== title) orb.el.title = title;
    orbKick();
    return orb.el;
  }

  const parts: Part[] = [{ name: 'glow', on: ['input', 'feed', 'route'], measure: measureShell, run: renderGlow, off: ctx.removeOwn('[data-zg="glow"]') }];
  return {
    parts,
    start(): void {
      still = document.hidden;
      comets?.hold(still);
    },
    dispose(): void {
      if (orb?.frame) cancelAnimationFrame(orb.frame);
      orb = null;
      orbColors = [];
      orbColorsFor = '';
      still = false;
      for (const e of document.querySelectorAll('[data-zg="glow"],[data-zg="rowglow"]')) comets?.drop(e as HTMLElement);
    },
    /** A hidden window: every effect holds still. */
    still: () => still,
    fx,
    themeKey,
    measureShell,
    phaseView,
    stopOrb,
    updateStill,
  };
}

export type Visuals = ReturnType<typeof createVisuals>;
