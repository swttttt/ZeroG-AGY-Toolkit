/**
 * The running effect: a comet that travels the edge of Antigravity's input box (and of running
 * sidebar rows) at a constant speed, over a faint tint in the same colours. While the agent waits
 * for approval the comet stops and the edge breathes in the warning colour.
 *
 * One engine serves two places: Antigravity's window, where it arrives as source text
 * (`createCometEngine.toString()`, see native/enhance), and the settings preview. So the function
 * must stay self-contained: no imports and no references to anything outside its own body.
 */

export type EffectLevel = 'light' | 'standard' | 'bold';
export type EffectPalette = 'orbit' | 'dawn' | 'lagoon' | 'ink' | 'host';
export const EFFECT_LEVELS: readonly EffectLevel[] = ['light', 'standard', 'bold'];
export const EFFECT_PALETTES: readonly EffectPalette[] = ['orbit', 'dawn', 'lagoon', 'ink', 'host'];
export const EFFECT_SPEED_MIN = 50;
export const EFFECT_SPEED_MAX = 200;

export interface CometOptions {
  /** ring: around the input box, light spilling just outside it; row: inside a sidebar row. */
  kind: 'ring' | 'row';
  level: EffectLevel;
  palette: EffectPalette;
  /** Percent of the normal speed (about 300 px a second), 50–200. */
  speed: number;
  state: 'running' | 'waiting';
  /** Anything that changes with the window's theme: when it changes, colours are worked out again. */
  theme: string;
}

export interface CometTones {
  /** Tail and head colours as [r, g, b]. */
  a: [number, number, number];
  b: [number, number, number];
}

export interface CometEngine {
  /** Builds or updates the effect inside `layer`, a child of `host` that the engine positions and sizes itself. */
  sync(layer: HTMLElement, host: HTMLElement, opts: CometOptions): void;
  /** Fades the layer out and removes it. */
  leave(layer: HTMLElement): void;
  /** Stops drawing into a layer (it was removed by someone else). */
  drop(layer: HTMLElement): void;
  /** Hidden window: nothing moves until it shows again. */
  hold(still: boolean): void;
  /** The palette's two colours as they resolve inside `where` (CSS variables included). */
  tones(palette: EffectPalette, where: Element): CometTones;
  /** A CSS gradient showing the palette, for pickers. */
  swatch(palette: EffectPalette): string;
  /** Frames drawn and the time they took, for the diagnostics page. */
  stats(): { layers: number; frames: number; ms: number };
  dispose(): void;
}

export function createCometEngine(): CometEngine {
  type Rgb = [number, number, number];
  interface Spec {
    tint: number;
    halo: number;
    fill: number;
    width: number;
    comets: number;
  }
  interface Layer {
    layer: HTMLElement;
    host: HTMLElement;
    opts: CometOptions;
    sig: string;
    svg: SVGSVGElement;
    tint: SVGRectElement;
    stops: SVGStopElement[];
    glowEl: HTMLElement;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D | null;
    dirty: boolean;
    visible: boolean;
    dpr: number;
    cw: number;
    ch: number;
    geo: { x: number; y: number; w: number; h: number; r: number } | null;
    per: number;
    spec: Spec;
    head: Rgb;
    tail: Rgb;
    glow: Rgb;
    dark: boolean;
    d: number;
    trace: Trace;
    last: number;
    drawn: boolean;
    breath: Animation | null;
  }
  /** Where a box's comet was and when the box was last lit; it outlives the box's layers. */
  interface Trace {
    d: number;
    at: number;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  /** How far the input box's light may spill outside it. */
  const RING_PAD = 6;
  const BASE_SPEED = 300;
  // Colours may be CSS (variables included); they are resolved where the effect is drawn.
  const PALETTES: Record<string, { a: string; b: string; headLight: string; headDark: string }> = {
    orbit: { a: '#5b8def', b: '#a77bf3', headLight: '#a77bf3', headDark: '#d8ccff' },
    dawn: { a: '#f59e0b', b: '#f43f5e', headLight: '#f43f5e', headDark: '#ffe2c2' },
    lagoon: { a: '#14b8a6', b: '#38bdf8', headLight: '#0ea5e9', headDark: '#c9f7ff' },
    ink: { a: 'var(--muted-foreground, #71717a)', b: 'var(--foreground, #0a0a0c)', headLight: 'var(--foreground, #0a0a0c)', headDark: 'var(--foreground, #f4f4f5)' },
    host: {
      a: 'var(--primary, #2f75c3)',
      b: 'color-mix(in srgb, var(--primary, #2f75c3) 62%, #a77bf3)',
      headLight: 'var(--primary, #2f75c3)',
      headDark: 'color-mix(in srgb, var(--primary, #2f75c3) 30%, #ffffff)',
    },
  };
  const LEVELS: Record<string, { ring: Spec; row: Spec }> = {
    light: { ring: { tint: 0, halo: 0, fill: 0, width: 2, comets: 1 }, row: { tint: 0, halo: 0, fill: 0, width: 1.5, comets: 1 } },
    standard: { ring: { tint: 0.22, halo: 0.16, fill: 0, width: 2.5, comets: 1 }, row: { tint: 0.3, halo: 0, fill: 0.07, width: 1.75, comets: 1 } },
    bold: { ring: { tint: 0.34, halo: 0.26, fill: 0, width: 3, comets: 2 }, row: { tint: 0.45, halo: 0, fill: 0.11, width: 2, comets: 1 } },
  };
  const FALLBACK_A: Rgb = [91, 141, 239];
  const FALLBACK_B: Rgb = [167, 123, 243];
  const FALLBACK_WARN: Rgb = [217, 119, 6];

  const layers = new Map<HTMLElement, Layer>();
  /**
   * A layer built again for a box that was lit a moment ago (the page re-rendered it, or the
   * agent's state dropped out for one update) takes over where the light was. Starting over with a
   * fade-in from nothing and the comet back at the corner reads as a flash, many times a second
   * when it keeps happening.
   */
  const traces = new WeakMap<HTMLElement, Trace>();
  const CARRY_MS = 1500;
  const clock = () => (typeof performance === 'object' ? performance.now() : Date.now());
  let frame = 0;
  let still = false;
  let frames = 0;
  let spent = 0;
  let gradientIds = 0;
  let readback: CanvasRenderingContext2D | null | undefined;

  const motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!motionQuery?.matches;
  const raf = (fn: FrameRequestCallback) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : 0);
  /** Starts an animation whose cancellation is expected, never an error. */
  const play = (e: Element, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation | null => {
    if (typeof e.animate !== 'function') return null;
    const a = e.animate(frames, opts);
    a.finished?.catch?.(() => {});
    return a;
  };
  const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

  const resizes =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
          for (const entry of entries) for (const L of layers.values()) if (L.host === entry.target) L.dirty = true;
          kick();
        })
      : null;
  const sights =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          for (const entry of entries) for (const L of layers.values()) if (L.host === entry.target) L.visible = entry.isIntersecting;
          kick();
        })
      : null;

  /** A colour as [r, g, b], whatever syntax the browser reports it in. */
  function parse(c: string): Rgb | null {
    let m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(c);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    m = /color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)/.exec(c);
    if (m) return [m[1], m[2], m[3]].map((v) => Math.round(Math.max(0, Math.min(1, Number(v))) * 255)) as Rgb;
    if (readback === undefined) {
      const cv = document.createElement('canvas');
      cv.width = 1;
      cv.height = 1;
      readback = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null;
    }
    if (!readback || !c) return null;
    readback.clearRect(0, 0, 1, 1);
    readback.fillStyle = '#000';
    readback.fillStyle = c;
    readback.fillRect(0, 0, 1, 1);
    const px = readback.getImageData(0, 0, 1, 1).data;
    return px[3] ? [px[0]!, px[1]!, px[2]!] : null;
  }
  function resolve(value: string, where: Element): Rgb | null {
    const probe = document.createElement('i');
    probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none';
    // Marked like everything else ZeroG adds, so watchers of the page can tell it apart.
    probe.setAttribute('data-zg', 'probe');
    probe.style.color = value;
    where.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return parse(c);
  }
  /** Dark theme: the first solid background behind the host is dark. */
  function darkBehind(host: Element): boolean {
    let e: Element | null = host;
    for (let i = 0; e && i < 14; i++, e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      const alpha = /rgba\([^)]*,\s*([\d.]+)\)/.exec(getComputedStyle(e).backgroundColor);
      if (!c || (alpha && Number(alpha[1]) < 0.5)) continue;
      return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 < 0.45;
    }
    return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  }

  /** Point at distance d along a rounded rectangle's edge, clockwise from the top-left straight. */
  function edgePoint(x: number, y: number, w: number, h: number, r: number, d: number): [number, number] {
    const sw = w - 2 * r;
    const sh = h - 2 * r;
    const q = (Math.PI * r) / 2;
    const P = 2 * (sw + sh) + 4 * q;
    d = ((d % P) + P) % P;
    const arc = (cx: number, cy: number, a0: number, t: number): [number, number] => {
      const a = a0 + (q ? t / q : 0) * (Math.PI / 2);
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    };
    if (d < sw) return [x + r + d, y];
    d -= sw;
    if (d < q) return arc(x + w - r, y + r, -Math.PI / 2, d);
    d -= q;
    if (d < sh) return [x + w, y + r + d];
    d -= sh;
    if (d < q) return arc(x + w - r, y + h - r, 0, d);
    d -= q;
    if (d < sw) return [x + w - r - d, y + h];
    d -= sw;
    if (d < q) return arc(x + r, y + h - r, Math.PI / 2, d);
    d -= q;
    if (d < sh) return [x, y + h - r - d];
    d -= sh;
    return arc(x + r, y + r, Math.PI, d);
  }

  function build(layer: HTMLElement, host: HTMLElement, opts: CometOptions): Layer {
    let trace = traces.get(host);
    const lit = [...layers.values()].some((o) => o.host === host) || (!!trace && clock() - trace.at < CARRY_MS);
    if (!trace) {
      trace = { d: 0, at: 0 };
      traces.set(host, trace);
    }
    trace.at = clock();
    layer.replaceChildren();
    const glowEl = document.createElement('i');
    glowEl.style.cssText = 'position:absolute;pointer-events:none;transition:box-shadow .4s ease,background .4s ease';
    const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none';
    const id = `zg-comet-${(gradientIds += 1)}-${Math.random().toString(36).slice(2, 7)}`;
    const defs = document.createElementNS(SVG_NS, 'defs');
    const grad = document.createElementNS(SVG_NS, 'linearGradient');
    grad.setAttribute('id', id);
    grad.setAttribute('x1', '0');
    grad.setAttribute('y1', '0');
    grad.setAttribute('x2', '1');
    grad.setAttribute('y2', '0');
    const stops = [0, 1].map((o) => {
      const s = document.createElementNS(SVG_NS, 'stop') as SVGStopElement;
      s.setAttribute('offset', String(o));
      grad.append(s);
      return s;
    });
    defs.append(grad);
    const tint = document.createElementNS(SVG_NS, 'rect') as SVGRectElement;
    tint.setAttribute('fill', 'none');
    tint.setAttribute('stroke', `url(#${id})`);
    tint.style.transition = 'opacity .4s ease';
    svg.append(defs, tint);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    layer.append(glowEl, svg, canvas);
    const L: Layer = {
      layer,
      host,
      opts,
      sig: '',
      svg,
      tint,
      stops,
      glowEl,
      canvas,
      ctx: canvas.getContext('2d'),
      dirty: true,
      visible: true,
      dpr: 1,
      cw: 0,
      ch: 0,
      geo: null,
      per: 0,
      spec: LEVELS.standard!.ring,
      head: FALLBACK_B,
      tail: FALLBACK_A,
      glow: FALLBACK_B,
      dark: false,
      d: trace.d,
      trace,
      last: 0,
      drawn: false,
      breath: null,
    };
    resizes?.observe(host);
    sights?.observe(host);
    // Appears softly rather than switching on; a box that is already lit just stays lit.
    if (!reduced() && !lit) play(layer, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
    return L;
  }

  /** Sizes, colours and the still parts (tint, halo, fill); the comet itself is drawn every frame. */
  function paint(L: Layer): void {
    L.dirty = false;
    const { layer, host, opts } = L;
    const ring = opts.kind === 'ring';
    const hr = host.getBoundingClientRect();
    const w = hr.width;
    const h = hr.height;
    if (w < 8 || h < 8) {
      L.geo = null;
      return;
    }
    const cs = getComputedStyle(host);
    const radius = Math.max(0, Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2));
    const level = LEVELS[opts.level] ?? LEVELS.standard!;
    const spec = ring ? level.ring : level.row;
    const pad = ring ? RING_PAD : 0;
    // A row's light stays inside the row; the box's light sits on its edge.
    const inset = ring ? 0 : spec.width / 2;
    const geo = { x: pad + inset, y: pad + inset, w: w - 2 * inset, h: h - 2 * inset, r: Math.max(0, radius - inset) };
    const ls = layer.style;
    ls.position = 'absolute';
    ls.inset = `${-pad}px`;
    ls.pointerEvents = 'none';
    ls.borderRadius = `${radius + pad}px`;
    if (ring) ls.zIndex = '0';

    const p = PALETTES[opts.palette] ?? PALETTES.orbit!;
    const dark = darkBehind(host);
    const a = resolve(p.a, layer) ?? FALLBACK_A;
    const b = resolve(p.b, layer) ?? FALLBACK_B;
    const head = resolve(dark ? p.headDark : p.headLight, layer) ?? b;
    const warn = resolve('var(--warning, #d97706)', layer) ?? FALLBACK_WARN;
    const waiting = opts.state === 'waiting';
    const calm = reduced();

    L.tint.setAttribute('x', String(geo.x));
    L.tint.setAttribute('y', String(geo.y));
    L.tint.setAttribute('width', String(Math.max(0, geo.w)));
    L.tint.setAttribute('height', String(Math.max(0, geo.h)));
    L.tint.setAttribute('rx', String(geo.r));
    L.tint.setAttribute('stroke-width', String(Math.max(1, spec.width - 0.5)));
    L.stops[0]!.setAttribute('stop-color', rgba(waiting ? warn : a, 1));
    L.stops[1]!.setAttribute('stop-color', rgba(waiting ? warn : b, 1));
    // Without motion the tint carries the whole effect, so it is never invisible.
    const tintOpacity = waiting ? 0.75 : calm ? Math.max(spec.tint, 0.45) : spec.tint;
    L.tint.style.opacity = String(tintOpacity);

    const gs = L.glowEl.style;
    gs.inset = `${pad}px`;
    gs.borderRadius = `${radius}px`;
    if (ring) {
      gs.background = 'none';
      gs.boxShadow = waiting
        ? `0 0 18px 1px ${rgba(warn, 0.26)}`
        : spec.halo
          ? `0 0 16px 0 ${rgba(a, spec.halo)}, 0 0 3px 0 ${rgba(b, spec.halo * 1.2)}`
          : 'none';
    } else {
      gs.boxShadow = 'none';
      gs.background = waiting ? rgba(warn, 0.08) : spec.fill ? `linear-gradient(90deg, ${rgba(a, spec.fill)}, ${rgba(b, spec.fill * 0.7)})` : 'none';
    }

    // Waiting for approval: the edge breathes; with reduced motion it just stays lit.
    if (waiting && !calm) {
      if (!L.breath) {
        L.breath = play(L.tint, [{ opacity: 0.3 }, { opacity: 1 }, { opacity: 0.3 }], { duration: 2600, iterations: Infinity, easing: 'ease-in-out' });
        if (still) L.breath?.pause?.();
      }
    } else if (L.breath) {
      L.breath.cancel?.();
      L.breath = null;
    }

    const dpr = Math.max(1, Math.min(3, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1));
    const cw = w + 2 * pad;
    const ch = h + 2 * pad;
    const pw = Math.round(cw * dpr);
    const ph = Math.round(ch * dpr);
    if (L.canvas.width !== pw) L.canvas.width = pw;
    if (L.canvas.height !== ph) L.canvas.height = ph;
    L.dpr = dpr;
    L.cw = cw;
    L.ch = ch;
    L.geo = geo;
    L.per = 2 * (geo.w - 2 * geo.r + geo.h - 2 * geo.r) + 2 * Math.PI * geo.r;
    L.spec = spec;
    L.head = head;
    L.tail = a;
    L.glow = b;
    L.dark = dark;
  }

  function draw(L: Layer, dt: number): void {
    const { ctx, geo } = L;
    if (!ctx || !geo) return;
    ctx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    ctx.clearRect(0, 0, L.cw, L.ch);
    L.drawn = true;
    const speed = Math.max(50, Math.min(200, L.opts.speed || 100)) / 100;
    L.d = (L.d + dt * BASE_SPEED * speed) % Math.max(1, L.per);
    L.trace.d = L.d;
    const ring = L.opts.kind === 'ring';
    const len = Math.min(ring ? 150 : 60, L.per * 0.35);
    const n = Math.max(1, L.spec.comets);
    const width = L.spec.width;
    const STEPS = 24;
    for (let k = 0; k < n; k++) {
      const d0 = L.d + (k * L.per) / n;
      // One continuous path drawn twice, a wide soft glow and a bright core,
      // each fading from nothing at the tail to full colour at the head.
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= STEPS; i++) pts.push(edgePoint(geo.x, geo.y, geo.w, geo.h, geo.r, d0 - len + (len * i) / STEPS));
      const [tx, ty] = pts[0]!;
      const [ex, ey] = pts[STEPS]!;
      const pass = (lineWidth: number, alpha: number) => {
        const g = ctx.createLinearGradient(tx, ty, ex, ey);
        g.addColorStop(0, rgba(L.tail, 0));
        g.addColorStop(0.5, rgba(L.tail, 0.35 * alpha));
        g.addColorStop(0.88, rgba(L.head, 0.85 * alpha));
        g.addColorStop(1, rgba(L.head, alpha));
        ctx.strokeStyle = g;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = 'butt';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        for (let i = 1; i <= STEPS; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
        ctx.stroke();
      };
      pass(width * 3, L.dark ? 0.22 : 0.16);
      pass(width, 1);
      const rad = width * 3.2;
      const hg = ctx.createRadialGradient(ex, ey, 0, ex, ey, rad);
      hg.addColorStop(0, rgba(L.head, 1));
      hg.addColorStop(0.35, rgba(L.glow, 0.55));
      hg.addColorStop(1, rgba(L.glow, 0));
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(ex, ey, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  /** Wipes the comet (waiting, reduced motion, out of sight); the tint and halo stay. */
  function clear(L: Layer): void {
    if (!L.drawn || !L.ctx) return;
    L.ctx.setTransform(1, 0, 0, 1, 0, 0);
    L.ctx.clearRect(0, 0, L.canvas.width, L.canvas.height);
    L.drawn = false;
  }

  /** One frame loop for every layer; it stops by itself when nothing moves. */
  function tick(now: number): void {
    frame = 0;
    if (still) return;
    const t0 = typeof performance === 'object' ? performance.now() : now;
    const dpr = (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1;
    const calm = reduced();
    let moving = false;
    for (const L of [...layers.values()]) {
      if (!L.layer.isConnected) {
        forget(L);
        continue;
      }
      L.trace.at = now;
      if (L.dirty || Math.abs(Math.max(1, Math.min(3, dpr)) - L.dpr) > 0.01) paint(L);
      const dt = L.last ? Math.min(0.1, Math.max(0, (now - L.last) / 1000)) : 0;
      L.last = now;
      if (L.opts.state !== 'running' || calm || !L.geo || !L.visible) {
        clear(L);
        continue;
      }
      draw(L, dt);
      moving = true;
    }
    if (moving) {
      frames += 1;
      spent += (typeof performance === 'object' ? performance.now() : now) - t0;
      frame = raf(tick);
    }
  }
  function kick(): void {
    if (frame || still || !layers.size) return;
    for (const L of layers.values()) L.last = 0;
    frame = raf(tick);
  }
  function forget(L: Layer): void {
    layers.delete(L.layer);
    L.trace.at = clock();
    L.breath?.cancel?.();
    if (![...layers.values()].some((o) => o.host === L.host)) {
      resizes?.unobserve(L.host);
      sights?.unobserve(L.host);
    }
  }

  return {
    sync(layer, host, opts) {
      let L = layers.get(layer);
      if (!L || L.host !== host || !layer.contains(L.canvas)) {
        if (L) forget(L);
        L = build(layer, host, opts);
        layers.set(layer, L);
      }
      const sig = `${opts.kind}|${opts.level}|${opts.palette}|${opts.state}|${opts.theme}`;
      L.opts = opts;
      L.trace.at = clock();
      if (sig !== L.sig) {
        L.sig = sig;
        L.dirty = true;
      }
      if (layer.getAttribute('data-state') !== opts.state) layer.setAttribute('data-state', opts.state);
      if (layer.getAttribute('data-level') !== opts.level) layer.setAttribute('data-level', opts.level);
      kick();
    },
    leave(layer) {
      if (layer.hasAttribute('data-leaving')) return;
      layer.setAttribute('data-leaving', '');
      if (typeof layer.animate === 'function' && !reduced() && !still) {
        play(layer, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
        setTimeout(() => {
          const L = layers.get(layer);
          if (L) forget(L);
          layer.remove();
        }, 200);
      } else {
        const L = layers.get(layer);
        if (L) forget(L);
        layer.remove();
      }
    },
    drop(layer) {
      const L = layers.get(layer);
      if (L) forget(L);
    },
    hold(next) {
      if (next === still) return;
      still = next;
      for (const L of layers.values()) {
        if (still) L.breath?.pause?.();
        else L.breath?.play?.();
      }
      if (still) {
        if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
        frame = 0;
      } else kick();
    },
    tones(palette, where) {
      const p = PALETTES[palette] ?? PALETTES.orbit!;
      return { a: resolve(p.a, where) ?? FALLBACK_A, b: resolve(p.b, where) ?? FALLBACK_B };
    },
    swatch(palette) {
      const p = PALETTES[palette] ?? PALETTES.orbit!;
      return `linear-gradient(135deg, ${p.a}, ${p.b})`;
    },
    stats() {
      return { layers: layers.size, frames, ms: Math.round(spent * 10) / 10 };
    },
    dispose() {
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      frame = 0;
      for (const L of layers.values()) L.breath?.cancel?.();
      layers.clear();
      resizes?.disconnect();
      sights?.disconnect();
    },
  };
}
