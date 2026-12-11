// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCometEngine, type CometEngine, type CometOptions } from '../src/shared/comet';

const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));

/** The engine as Antigravity's window gets it: rebuilt from its source text, nothing else in scope. */
function fromSource(): CometEngine {
  const make = new Function(`return (${createCometEngine.toString()})`)() as typeof createCometEngine;
  return make();
}

function composer(w = 768, h = 82, radius = 21): { host: HTMLElement; layer: HTMLElement } {
  const host = document.createElement('div');
  host.style.position = 'relative';
  host.style.borderRadius = `${radius}px`;
  host.style.background = 'rgb(249, 249, 249)';
  host.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h, toJSON: () => ({}) }) as DOMRect;
  const layer = document.createElement('span');
  host.append(layer);
  document.body.append(host);
  return { host, layer };
}

const RUNNING: CometOptions = { kind: 'ring', level: 'standard', palette: 'orbit', speed: 100, state: 'running', theme: 'a' };

describe('comet engine', () => {
  let engine: CometEngine | null = null;
  afterEach(() => {
    engine?.dispose();
    engine = null;
    document.body.replaceChildren();
  });

  it('runs from its own source text: it needs nothing outside itself', async () => {
    engine = fromSource();
    const { host, layer } = composer();
    engine.sync(layer, host, RUNNING);
    await wait();
    expect(layer.querySelector('svg rect')).not.toBeNull();
    expect(layer.querySelector('canvas')).not.toBeNull();
    expect(engine.stats().layers).toBe(1);
  });

  it('puts the light on the box edge, spilling just outside it', async () => {
    engine = createCometEngine();
    const { host, layer } = composer();
    engine.sync(layer, host, RUNNING);
    await wait();
    const rect = layer.querySelector('svg rect')!;
    // The layer reaches 6 px past the box on every side; the edge path follows the box exactly.
    expect(layer.style.inset).toBe('-6px');
    expect(rect.getAttribute('x')).toBe('6');
    expect(rect.getAttribute('width')).toBe('768');
    expect(rect.getAttribute('height')).toBe('82');
    expect(rect.getAttribute('rx')).toBe('21');
    expect(Number((rect as SVGRectElement).style.opacity)).toBeCloseTo(0.22);
    expect(layer.getAttribute('data-state')).toBe('running');
  });

  it('keeps a row’s light inside the row', async () => {
    engine = createCometEngine();
    const { host, layer } = composer(240, 32, 8);
    engine.sync(layer, host, { ...RUNNING, kind: 'row' });
    await wait();
    const rect = layer.querySelector('svg rect')!;
    expect(layer.style.inset).toBe('0px');
    // Half the line width in from the row's edge, so nothing pokes out.
    expect(Number(rect.getAttribute('x'))).toBeCloseTo(0.875);
    expect(Number(rect.getAttribute('width'))).toBeCloseTo(238.25);
  });

  it('shows something even at the lightest level when motion is reduced', async () => {
    const mm = vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({ matches: q.includes('reduced-motion'), media: q }) as MediaQueryList);
    try {
      engine = createCometEngine();
      const { host, layer } = composer();
      engine.sync(layer, host, { ...RUNNING, level: 'light' });
      await wait();
      expect(Number((layer.querySelector('svg rect') as SVGRectElement).style.opacity)).toBeGreaterThanOrEqual(0.45);
    } finally {
      mm.mockRestore();
    }
  });

  it('turns to the warning colour while waiting, and back', async () => {
    engine = createCometEngine();
    const { host, layer } = composer();
    engine.sync(layer, host, { ...RUNNING, state: 'waiting' });
    await wait();
    expect(layer.getAttribute('data-state')).toBe('waiting');
    expect(Number((layer.querySelector('svg rect') as SVGRectElement).style.opacity)).toBeCloseTo(0.75);
    engine.sync(layer, host, RUNNING);
    await wait();
    expect(layer.getAttribute('data-state')).toBe('running');
    expect(Number((layer.querySelector('svg rect') as SVGRectElement).style.opacity)).toBeCloseTo(0.22);
  });

  it('reuses its parts on every update instead of stacking them', async () => {
    engine = createCometEngine();
    const { host, layer } = composer();
    for (const level of ['light', 'bold', 'standard'] as const) engine.sync(layer, host, { ...RUNNING, level });
    await wait();
    expect(layer.querySelectorAll('svg')).toHaveLength(1);
    expect(layer.querySelectorAll('canvas')).toHaveLength(1);
    expect(layer.getAttribute('data-level')).toBe('standard');
  });

  it('fades a layer out, then removes it and forgets it', async () => {
    engine = createCometEngine();
    const { host, layer } = composer();
    engine.sync(layer, host, RUNNING);
    engine.leave(layer);
    expect(layer.hasAttribute('data-leaving')).toBe(true);
    await vi.waitFor(() => expect(layer.isConnected).toBe(false), { timeout: 3000 });
    expect(engine.stats().layers).toBe(0);
  });

  it('forgets layers someone else removed, and holds still while hidden', async () => {
    engine = createCometEngine();
    const a = composer();
    const b = composer();
    engine.sync(a.layer, a.host, RUNNING);
    engine.sync(b.layer, b.host, RUNNING);
    engine.hold(true);
    a.host.remove();
    engine.hold(false);
    await vi.waitFor(() => expect(engine?.stats().layers).toBe(1), { timeout: 3000 });
    engine.drop(b.layer);
    expect(engine.stats().layers).toBe(0);
  });

  it('takes over a lit box without fading in again or sending the comet back to the corner', async () => {
    // Where the comet's head is drawn each frame, and every fade the engine starts.
    const heads: Array<[number, number]> = [];
    const grad = { addColorStop: () => {} };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (o, k: string) =>
        k in o ? o[k] : k.startsWith('create') ? () => grad : k === 'arc' ? (x: number, y: number) => heads.push([x, y]) : k === 'getImageData' ? () => ({ data: [0, 0, 0, 0] }) : () => {},
      set: (o, k: string, v) => ((o[k] = v), true),
    });
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
    const fades: Array<[Element, unknown]> = [];
    const had = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value(this: Element, frames: Keyframe[]) {
        fades.push([this, frames[0]?.opacity]);
        return { finished: Promise.resolve(), cancel() {}, pause() {}, play() {} };
      },
    });
    try {
      engine = createCometEngine();
      const { host, layer } = composer();
      engine.sync(layer, host, RUNNING);
      // Frames until the head is well along the top edge.
      await vi.waitFor(() => expect(heads.at(-1)?.[0]).toBeGreaterThan(27 + 20), { timeout: 3000 });
      const fadeIns = () => fades.filter(([, from]) => from === 0).length;
      expect(fadeIns()).toBe(1);
      const before = heads.at(-1)!;
      // Well along the top edge by now, away from where a fresh comet starts (6 + 21, 6).
      expect(before[0]).toBeGreaterThan(27 + 20);

      // Someone threw the layer's insides away (the page re-rendered, or another copy drew into it).
      let mark = heads.length;
      layer.replaceChildren();
      engine.sync(layer, host, RUNNING);
      // A frame drawn since.
      await vi.waitFor(() => expect(heads.length).toBeGreaterThan(mark), { timeout: 3000 });
      expect(layer.querySelectorAll('canvas')).toHaveLength(1);
      expect(Math.hypot(heads[mark]![0] - before[0], heads[mark]![1] - before[1])).toBeLessThan(2);

      // The state dropped out for one update: the layer leaves and a new one comes for the same box.
      const last = heads.at(-1)!;
      mark = heads.length;
      engine.leave(layer);
      const next = document.createElement('span');
      host.append(next);
      engine.sync(next, host, RUNNING);
      await vi.waitFor(() => expect(heads.length).toBeGreaterThan(mark), { timeout: 3000 });
      expect(Math.hypot(heads.at(-1)![0] - last[0], heads.at(-1)![1] - last[1])).toBeLessThan(40);
      expect(fadeIns()).toBe(1);
    } finally {
      canvas.mockRestore();
      if (had) Object.defineProperty(Element.prototype, 'animate', had);
      else delete (Element.prototype as { animate?: unknown }).animate;
    }
  });

  it('resolves palette colours, CSS variables included', () => {
    engine = createCometEngine();
    const { host } = composer();
    host.style.setProperty('--primary', '#2f75c3');
    const orbit = engine.tones('orbit', host);
    expect(orbit.a).toEqual([91, 141, 239]);
    expect(orbit.b).toEqual([167, 123, 243]);
    expect(engine.swatch('dawn')).toContain('#f59e0b');
  });
});
