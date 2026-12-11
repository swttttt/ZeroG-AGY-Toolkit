// @vitest-environment happy-dom
// Disposing the in-window components takes everything they started with them: every listener on the
// window and the document, every timer, interval, frame and observer, and what each feature kept.
// A start after a dispose then looks exactly like a first start.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import type { EnhanceApi, EnhanceConfig } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeFeed } from '../src/shared/api';
import { SESSION_ID } from './helpers';

const OTHER = '99999999-2222-4333-8444-555555555555';
const T0 = new Date('2026-12-06T02:00:00.000Z');
const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
const api = () => g.__zerogEnhance!;
let sent: Array<Record<string, unknown>> = [];

const PAGE = `
<aside>
  <button data-testid="new-conversation-button">New</button>
  <div data-testid="conversation-row-sidebar" data-cascade-id="${OTHER}"><a class="absolute inset-0"></a><div><span class="truncate">Busy</span></div></div>
  <div data-testid="conversation-row-sidebar" data-cascade-id="${SESSION_ID}"><a class="absolute inset-0"></a><div><span class="truncate">Report</span></div></div>
</aside>
<main>
  <div data-testid="pane-titlebar-toolbar"><div><button>native</button></div></div>
  <div style="position:relative"><div data-testid="autoscroll-viewport">
    <div data-testid="user-message"><div data-testid="user-message-content">Fix the login bug</div></div>
    <details open><summary>Thought for 3s</summary><p>Looking at how the session cookie is checked before the redirect happens.</p></details>
    <div data-testid="worked-for-collapsible"><span>Worked for 2m</span></div>
    <div data-step-index="3"><div data-testid="planner-response-text">Changed <a id="pill" data-uri="file:///C:/work/proj/src/a.ts#L12">a.ts</a></div></div>
  </div></div>
  <div style="position:relative"><div data-testid="agent-input-box"><div class="surface-composer" style="position:relative"><div contenteditable="true"></div>
    <div style="display:flex"><button data-testid="model-selector-trigger" aria-label="Select model, current: Gemini 3.1 Pro">Gemini 3.1 Pro</button><button data-testid="permissions-selector-trigger">Ask</button></div></div></div></div>
</main>`;

const CONVERSATION: NativeFeed['conversation'] = {
  id: SESSION_ID,
  title: 'Report',
  state: 'running',
  stepCount: 4,
  turns: 1,
  context: { used: 50_000, max: 200_000, utilization: 0.25, severity: 'ok', compactions: 0, source: 'official' },
  tokens: { input: 1200, output: 300, cacheRead: 5000, calls: 2 },
  workspace: { path: 'C:/work/proj', name: 'proj' },
  git: { branch: 'main', detached: false, changed: 2, conflicts: 0 },
  marks: { starred: false, pinned: false },
  summaries: [{ index: 0, key: 'Fix the login bug', step: 0, endStep: 5, steps: 5, tools: { command: 2, edit: 1 }, errors: 0, durationMs: 120_000 }],
};
/** Another conversation running in the background, and the open one running too. */
const RUNNING: NativeFeed = {
  at: '2026-12-06T02:00:00.000Z',
  quota: [{ name: 'Gemini', models: ['Gemini 3.1 Pro'], buckets: [{ window: '5h', remaining: 0.42, resetAt: '2026-12-06T05:00:00.000Z' }] }],
  rows: {
    [OTHER]: { state: 'running', since: '2026-12-06T01:59:00.000Z', steps: 3, background: 0 },
    [SESSION_ID]: { state: 'running', since: '2026-12-06T01:58:00.000Z', steps: 4, background: 0, current: { kind: 'edit', target: 'src/a.ts' } },
  },
  groups: {},
  conversation: CONVERSATION,
} as NativeFeed;
/** Both runs over: the background one is marked as finished-while-away until it is opened. */
const DONE: NativeFeed = { ...RUNNING, at: '2026-12-06T02:01:00.000Z', rows: {}, conversation: { ...CONVERSATION, state: 'idle' } } as NativeFeed;

/** Every feature on, the AI ones included, so each of them has something to clean up. */
function config(): EnhanceConfig {
  const base = enhanceConfig({ ...DEFAULT_SETTINGS, language: 'en' }, 't', 'win32')!;
  const features = Object.fromEntries(Object.keys(base.features).map((k) => [k, true])) as unknown as EnhanceConfig['features'];
  return { ...base, features, ai: { enabled: true, translateThinking: true, translateTitles: true, tabComplete: true, promptEnhance: true } };
}
const inject = () => (0, eval)(enhanceSource(config()));
/** Every attribute ZeroG put on an element of the page, and every element it added. */
const leftovers = () =>
  [...document.querySelectorAll('*')].flatMap((e) => [...(e.hasAttribute('data-zg') ? [`<${e.tagName.toLowerCase()} data-zg>`] : []), ...e.getAttributeNames().filter((n) => n.startsWith('data-zg'))]);

beforeEach(() => {
  sent = [];
  g[ENHANCE_BINDING] = (s: string) => sent.push(JSON.parse(s));
  history.pushState({}, '', `/c/${SESSION_ID}`);
  document.body.innerHTML = PAGE;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  g.__zerogEnhance?.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete g[ENHANCE_BINDING];
  document.body.innerHTML = '';
});

describe('disposing the in-window components', () => {
  it('takes every listener, timer, interval, frame and observer with it', async () => {
    // Listeners on the window and the document, counted by what removing one takes: the target,
    // the type, the function and the capture flag.
    const listening = new Map<string, number>();
    const fnIds = new WeakMap<object, number>();
    const key = (target: EventTarget, type: string, fn: object, capture: boolean | AddEventListenerOptions | undefined) => {
      const cap = typeof capture === 'object' ? !!capture.capture : !!capture;
      return `${target === window ? 'window' : 'document'} ${type} #${fnIds.get(fn)} ${cap ? 'capture' : 'bubble'}`;
    };
    let nextFn = 0;
    for (const target of [window, document] as EventTarget[]) {
      const add = target.addEventListener.bind(target);
      const remove = target.removeEventListener.bind(target);
      vi.spyOn(target, 'addEventListener').mockImplementation((type, fn, capture) => {
        if (fn) {
          if (!fnIds.has(fn)) fnIds.set(fn, nextFn++);
          const k = key(target, type, fn, capture);
          listening.set(k, (listening.get(k) ?? 0) + 1);
        }
        add(type, fn, capture);
      });
      vi.spyOn(target, 'removeEventListener').mockImplementation((type, fn, capture) => {
        const k = fn ? key(target, type, fn, capture) : '';
        if (listening.has(k)) listening.set(k, listening.get(k)! - 1);
        remove(type, fn, capture);
      });
    }
    // Observers watching something.
    const watching = new Set<object>();
    for (const name of ['MutationObserver', 'ResizeObserver', 'IntersectionObserver'] as const) {
      const Base = (globalThis as unknown as Record<string, new (...a: never[]) => { observe(...a: unknown[]): void; disconnect(): void }>)[name];
      if (typeof Base !== 'function') continue;
      vi.stubGlobal(
        name,
        class extends Base {
          override observe(...a: unknown[]) {
            watching.add(this);
            return super.observe(...a);
          }
          override disconnect() {
            watching.delete(this);
            return super.disconnect();
          }
        },
      );
    }

    inject();
    api().feed(RUNNING);
    // Long enough for the running thinking block to stand still and be sent for translation.
    await vi.advanceTimersByTimeAsync(2000);
    expect(document.querySelector('[data-zg="input"]')).not.toBeNull();
    expect(document.querySelector('[data-zg="think-tr"]')).not.toBeNull();
    // Leave work under way everywhere: a completion asked for, a file bar about to show, the
    // palette searching, a thinking block waiting to stand still.
    const ed = document.querySelector('[contenteditable="true"]') as HTMLElement;
    ed.textContent = 'please refactor the session handling';
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(600);
    expect(sent.some((m) => m.op === 'aiComplete')).toBe(true);
    (document.querySelector('[data-zg-chip="prompts"]') as HTMLElement).click();
    expect(document.querySelector('.zg-pal')).not.toBeNull();
    document.getElementById('pill')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    expect(watching.size).toBeGreaterThan(0);
    expect([...listening.values()].some((n) => n > 0)).toBe(true);

    api().dispose();

    expect(vi.getTimerCount()).toBe(0);
    expect(watching.size).toBe(0);
    expect([...listening].filter(([, n]) => n > 0).map(([k]) => k)).toEqual([]);
    expect(leftovers()).toEqual([]);
    expect(document.head.querySelector('[data-zg]')).toBeNull();
    // Nothing wakes up later: no message to ZeroG, nothing put back on the page.
    sent = [];
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent).toEqual([]);
    expect(leftovers()).toEqual([]);
  });

  it('keeps nothing a feature learned: started again, it looks like a first start', async () => {
    inject();
    const first = api();
    first.feed(RUNNING);
    await vi.advanceTimersByTimeAsync(1000);
    first.feed(DONE);
    await vi.advanceTimersByTimeAsync(1000);
    // The background run that finished is marked on its row (the rows feature remembers it).
    const marked = document.body.innerHTML;
    first.dispose();
    expect(leftovers()).toEqual([]);
    // Requests the dispose turned down settle before anything starts again.
    await vi.advanceTimersByTimeAsync(0);

    // The same instance started again (configured after its dispose)…
    vi.setSystemTime(T0);
    first.configure(config());
    first.feed(DONE);
    await vi.advanceTimersByTimeAsync(1000);
    const restarted = document.body.innerHTML;
    const restartedTitle = document.title;
    first.dispose();
    expect(leftovers()).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);

    // …against a new one that never saw the earlier feeds.
    vi.setSystemTime(T0);
    inject();
    api().feed(DONE);
    await vi.advanceTimersByTimeAsync(1000);
    expect(restarted).toBe(document.body.innerHTML);
    expect(restartedTitle).toBe(document.title);
    expect(restarted).not.toBe(marked);
  });
});
