// @vitest-environment happy-dom
// Long-run stability of the in-window components: hundreds of feed updates,
// Antigravity re-rendering its sidebar, and navigation between conversations
// must not leave extra elements, window/document listeners or timers behind.
// ZEROG_SOAK_CYCLES=5000 runs a longer soak (pnpm bench:soak).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import type { EnhanceApi } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeFeed, ToolKind } from '../src/shared/api';
import { SESSION_ID } from './helpers';

const OTHER = '99999999-2222-4333-8444-555555555555';
const THIRD = '77777777-2222-4333-8444-555555555555';
const g = globalThis as unknown as Record<string, unknown> & { __orbitxEnhance?: EnhanceApi };
const CYCLES = Number(process.env.ZEROG_SOAK_CYCLES) || 300;

const rows = (n: number) =>
  [OTHER, SESSION_ID, THIRD]
    .map((id, i) => `<div data-testid="conversation-row-sidebar" data-cascade-id="${id}"><a class="absolute inset-0"></a><div><span class="truncate">Chat ${i}-${n}</span></div></div>`)
    .join('');
const PAGE = `
<aside>${rows(0)}</aside>
<main>
  <div data-testid="pane-titlebar-toolbar"><div><button>native</button></div></div>
  <div data-testid="autoscroll-viewport">
    <div data-testid="user-message"><div data-testid="user-message-content">Fix the login bug</div></div>
    <div data-testid="worked-for-collapsible"><span>Worked for 2m</span></div>
  </div>
  <div style="position:relative"><div data-testid="agent-input-box"><div class="surface-composer"><div class="surface-composer-card"><div contenteditable="true"></div>
    <button data-testid="model-selector-trigger" aria-label="Select model, current: Gemini 3.1 Pro">Gemini 3.1 Pro</button></div></div></div></div>
</main>`;

const KINDS: ToolKind[] = ['command', 'edit', 'read', 'search', 'browser', 'mcp', 'plan', 'other'];
/** Ten distinct states, cycled: the run ends on the same one it warmed up on. */
function feed(i: number): NativeFeed {
  const v = i % 10;
  const state = v < 4 ? 'running' : v < 6 ? 'waiting' : 'idle';
  return {
    at: new Date(Date.UTC(2026, 11, 6, 2, 0, i)).toISOString(),
    quota: [{ name: 'Gemini', models: ['Gemini 3.1 Pro'], buckets: [{ window: '5h', remaining: 0.9 - v * 0.08, resetAt: '2026-12-06T05:00:00.000Z' }] }],
    rows: {
      ...(v % 3 ? { [OTHER]: { state: v % 2 ? 'running' : 'waiting', since: '2026-12-06T01:59:00.000Z', steps: v, background: 0 } } : {}),
      ...(state !== 'idle' ? { [SESSION_ID]: { state, since: '2026-12-06T01:58:00.000Z', steps: 3 + v, background: v % 2, current: { kind: KINDS[v % KINDS.length]!, target: `src/file-${v}.ts` } } } : {}),
    },
    groups: { [SESSION_ID]: { name: 'Ops', color: v % 4 } },
    conversation: {
      id: SESSION_ID,
      title: 'Report',
      state,
      stepCount: 4 + v,
      turns: 1 + (v % 3),
      context: { used: 50_000 + v * 9000, max: 200_000, utilization: 0.25 + v * 0.05, severity: v > 7 ? 'warn' : 'ok', compactions: 0, source: 'official' },
      tokens: { input: 1200 + v * 10, output: 300 + v, cacheRead: 5000, calls: 2 + v },
      workspace: { path: 'C:/work/proj', name: 'proj' },
      git: { branch: 'main', detached: false, changed: v, conflicts: 0 },
      marks: { starred: v % 2 === 0, pinned: false },
      summaries: [{ index: 0, key: 'Fix the login bug', step: 0, endStep: 5 + v, steps: 5 + v, tools: { command: 2, edit: v }, errors: v % 2, durationMs: 120_000 }],
    },
  } as NativeFeed;
}

afterEach(() => {
  g.__orbitxEnhance?.dispose();
  delete g[ENHANCE_BINDING];
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('long-run stability of the in-window components', () => {
  it(`stays flat over ${CYCLES} updates: elements, listeners, timers`, () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 6, 2)));
    // Listeners on window and document outlive every element: those are the ones that can leak.
    let held = 0;
    for (const target of [window, document] as EventTarget[]) {
      const add = target.addEventListener.bind(target);
      const remove = target.removeEventListener.bind(target);
      vi.spyOn(target, 'addEventListener').mockImplementation((...args: Parameters<EventTarget['addEventListener']>) => {
        held++;
        return add(...args);
      });
      vi.spyOn(target, 'removeEventListener').mockImplementation((...args: Parameters<EventTarget['removeEventListener']>) => {
        held--;
        return remove(...args);
      });
    }

    g[ENHANCE_BINDING] = () => {};
    history.pushState({}, '', `/c/${SESSION_ID}`);
    document.body.innerHTML = PAGE;
    (0, eval)(enhanceSource(enhanceConfig(DEFAULT_SETTINGS, 't', 'win32')!));
    const api = g.__orbitxEnhance!;

    const cycle = (i: number) => {
      api.feed(feed(i));
      // Antigravity re-renders its sidebar now and then, and the user moves between conversations.
      if (i % 7 === 0) document.querySelector('aside')!.innerHTML = rows(i);
      if (i % 25 === 0) history.pushState({}, '', `/c/${i % 50 ? OTHER : SESSION_ID}`);
      if (i % 25 === 3) history.pushState({}, '', `/c/${SESSION_ID}`);
      vi.advanceTimersByTime(1100);
    };

    // Both phases end on state 0 (running, with a tool in progress), so the visuals are part of the comparison.
    for (let i = 0; i <= 40; i++) cycle(i);
    const before = { nodes: api.stats().nodes ?? 0, held, timers: vi.getTimerCount(), renders: api.stats().renders };
    for (let i = 41; i <= 40 + Math.ceil(CYCLES / 10) * 10; i++) cycle(i);
    const after = api.stats();

    if (process.env.ZEROG_SOAK_CYCLES)
      console.info(
        `soak: ${CYCLES} cycles, ${after.renders - before.renders} renders, avg ${((after.busyMs - 0) / after.renders).toFixed(2)} ms (happy-dom), ` +
          `max ${after.maxMs.toFixed(1)} ms, nodes ${before.nodes}→${after.nodes}, window/document listeners ${before.held}→${held}, timers ${before.timers}→${vi.getTimerCount()}, mounted ${after.mounted.join(',')}`,
      );
    expect(before.held).toBeGreaterThan(3);
    expect(after.mounted).toEqual(expect.arrayContaining(['glow', 'phase', 'row', 'rowglow', 'input', 'footer']));
    expect(after.errors).toBe(0);
    expect(after.tripped).toBeNull();
    expect(after.renders - before.renders).toBeGreaterThanOrEqual(CYCLES);
    expect(before.nodes).toBeGreaterThan(20);
    expect(after.nodes).toBe(before.nodes);
    expect(held).toBe(before.held);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(before.timers + 1);

    api.dispose();
    expect(document.querySelectorAll('[data-zg]').length).toBe(0);
    // Everything the components hung on window and document is taken down again.
    expect(held).toBe(0);
  }, Math.max(10_000, CYCLES * 6));
});
