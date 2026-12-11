// @vitest-environment happy-dom
// How often the in-window components look at Antigravity's window, and how much of it.
// A reply streaming into the conversation changes the page dozens of times a second: only
// the parts that live in the conversation are worth another look, never the whole set.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import type { EnhanceApi } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeFeed } from '../src/shared/api';
import { SESSION_ID } from './helpers';

const OTHER = '99999999-2222-4333-8444-555555555555';
const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
const sent: Array<{ id?: number; op: string; args?: Record<string, unknown> }> = [];
const api = () => g.__zerogEnhance!;
const wait = (ms = 220) => new Promise((r) => setTimeout(r, ms));

const PAGE = `
<aside>
  <div data-testid="conversation-row-sidebar" data-cascade-id="${OTHER}"><a class="absolute inset-0"></a><div><span class="truncate">Busy</span></div></div>
  <div data-testid="conversation-row-sidebar" data-cascade-id="${SESSION_ID}"><a class="absolute inset-0"></a><div><span class="truncate">Report</span></div></div>
</aside>
<main>
  <div data-testid="pane-titlebar-toolbar"><div><button>native</button></div></div>
  <div style="position:relative"><div data-testid="autoscroll-viewport">
    <div data-testid="user-message"><div data-testid="user-message-content">Fix the login bug</div></div>
    <div data-testid="worked-for-collapsible"><span>Worked for 2m</span></div>
    <div data-step-index="3"><div data-testid="planner-response-text" id="reply">Looking</div></div>
  </div></div>
  <div style="position:relative"><div data-testid="agent-input-box"><div class="surface-composer" style="position:relative"><div contenteditable="true"></div>
    <div style="display:flex"><button data-testid="model-selector-trigger" aria-label="Select model, current: Gemini 3.1 Pro">Gemini 3.1 Pro</button></div></div></div></div>
</main>`;

const FEED: NativeFeed = {
  at: '2026-12-06T02:00:00.000Z',
  quota: [{ name: 'Gemini', models: ['Gemini 3.1 Pro'], buckets: [{ window: '5h', remaining: 0.42, resetAt: '2026-12-06T05:00:00.000Z' }] }],
  rows: {
    [OTHER]: { state: 'running', since: '2026-12-06T01:59:00.000Z', steps: 3, background: 0 },
    [SESSION_ID]: { state: 'running', since: '2026-12-06T01:58:00.000Z', steps: 4, background: 0, current: { kind: 'edit', target: 'src/a.ts' } },
  },
  groups: {},
  conversation: {
    id: SESSION_ID,
    title: 'Report',
    state: 'running',
    stepCount: 4,
    turns: 2,
    context: { used: 50_000, max: 200_000, utilization: 0.25, severity: 'ok', compactions: 0, source: 'official' },
    tokens: { input: 1200, output: 300, cacheRead: 5000, calls: 2 },
    workspace: { path: 'C:/work/proj', name: 'proj' },
    git: { branch: 'main', detached: false, changed: 2, conflicts: 0 },
    marks: { starred: false, pinned: false },
    summaries: [{ index: 0, key: 'Fix the login bug', step: 0, endStep: 5, steps: 5, tools: { command: 2, edit: 1 }, errors: 0, durationMs: 120_000 }],
  },
} as NativeFeed;

beforeEach(() => {
  sent.length = 0;
  g[ENHANCE_BINDING] = (raw: string) => sent.push(JSON.parse(raw));
  history.pushState({}, '', `/c/${SESSION_ID}`);
  document.body.innerHTML = PAGE;
});

afterEach(() => {
  g.__zerogEnhance?.dispose();
  delete g[ENHANCE_BINDING];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

// The compatibility check looks for every known part of the window once a second until it has
// seen them all; this page has only some, so it is left out to keep the lookups countable.
const CONFIG = { ...enhanceConfig({ ...DEFAULT_SETTINGS, language: 'en', nativeUi: { ...DEFAULT_SETTINGS.nativeUi, palette: true, titleUnread: true } }, 't', 'win32')!, anchors: [] };
function inject(): void {
  (0, eval)(enhanceSource(CONFIG));
}
function setHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}
/** Every selector the components ask the whole document for. */
function watchQueries(): string[] {
  const asked: string[] = [];
  for (const name of ['querySelector', 'querySelectorAll'] as const) {
    const real = document[name].bind(document) as (s: string) => unknown;
    vi.spyOn(document, name).mockImplementation(((s: string) => {
      asked.push(s);
      return real(s);
    }) as never);
  }
  return asked;
}

/** Counts queries over the whole document: what one look at the window costs. */
function countQueries(): { n: number } {
  const count = { n: 0 };
  for (const name of ['querySelector', 'querySelectorAll'] as const) {
    const real = document[name].bind(document) as (s: string) => unknown;
    vi.spyOn(document, name).mockImplementation(((s: string) => {
      count.n++;
      return real(s);
    }) as never);
  }
  return count;
}

describe('a reply streaming into the conversation', () => {
  it('reports passes per second and their cost', async () => {
    inject();
    api().feed(FEED);
    await wait(300);
    const reply = document.getElementById('reply')!;
    const before = api().stats();
    const queries = countQueries();
    const t0 = performance.now();
    // About 30 tokens a second for two seconds.
    for (let i = 0; i < 60; i++) {
      reply.appendChild(document.createElement('span')).textContent = ` token${i}`;
      await wait(33);
    }
    await wait(300);
    const secs = (performance.now() - t0) / 1000;
    const after = api().stats();
    const passes = after.renders - before.renders;
    const ms = after.busyMs - before.busyMs;
    console.info(`streaming: ${(passes / secs).toFixed(1)} passes/s, ${(ms / Math.max(1, passes)).toFixed(2)} ms/pass (happy-dom), ${(queries.n / Math.max(1, passes)).toFixed(0)} document queries/pass`);
    expect(after.errors).toBe(0);
  });

  it('looks at the conversation only, not the sidebar, the input bar or the title bar', async () => {
    inject();
    // Nothing running: the clocks of running rows tick every second on their own, apart from any pass.
    api().feed({ ...FEED, rows: {}, conversation: { ...FEED.conversation!, state: 'idle' } } as NativeFeed);
    await wait(300);
    const asked = watchQueries();
    const before = api().stats().renders;
    const reply = document.getElementById('reply')!;
    for (let i = 0; i < 5; i++) {
      reply.appendChild(document.createElement('span')).textContent = ` token${i}`;
      await wait(200);
    }
    expect(api().stats().renders).toBeGreaterThan(before);
    expect(asked.filter((s) => s.includes('conversation-row-sidebar'))).toEqual([]);
    expect(asked.filter((s) => s.includes('pane-titlebar-toolbar'))).toEqual([]);
    expect(asked.filter((s) => s.includes('[data-zg="input"]'))).toEqual([]);
    expect(asked.some((s) => s.includes('user-message'))).toBe(true);
  });

  it('looks up each host element once a pass, whoever asks', async () => {
    inject();
    api().feed(FEED);
    await wait(300);
    const asked = watchQueries();
    const before = api().stats().renders;
    api().feed({ ...FEED, at: '2026-12-06T02:00:05.000Z' });
    await wait(300);
    expect(api().stats().renders - before).toBe(1);
    expect(asked.filter((s) => s === '[data-testid="agent-input-box"]')).toHaveLength(1);
    expect(asked.filter((s) => s === '[data-testid="user-message"]')).toHaveLength(1);
  });
});

describe('changes outside the regions the parts follow', () => {
  const idle = { ...FEED, rows: {}, conversation: { ...FEED.conversation!, state: 'idle' } } as NativeFeed;
  /** Something that keeps changing: a line at a time, the way a terminal or an editor redraws. */
  async function churn(box: Element, times = 6): Promise<void> {
    for (let i = 0; i < times; i++) {
      box.appendChild(document.createElement('div')).textContent = `line ${i}`;
      if (box.children.length > 3) box.firstElementChild!.remove();
      await wait(60);
    }
    await wait(300);
  }

  it('a terminal or an editor redrawing itself asks for no pass, in the conversation or beside it', async () => {
    document.querySelector('main')!.insertAdjacentHTML(
      'beforeend',
      '<div data-testid="standalone-terminal-view"><div class="xterm"><div class="xterm-rows" id="term"></div></div></div><div class="monaco-editor"><div class="view-lines" id="lines"></div></div>',
    );
    document.getElementById('reply')!.insertAdjacentHTML('afterend', '<div data-testid="terminal-tab-surface"><div class="xterm-rows" id="step-term"></div></div>');
    inject();
    // Nothing running: no clocks ticking on their own, so every pass here comes from a change.
    api().feed(idle);
    await wait(300);
    const before = api().stats().renders;
    for (const id of ['term', 'lines', 'step-term']) await churn(document.getElementById(id)!);
    expect(api().stats().renders).toBe(before);
    // The conversation itself still does.
    document.getElementById('reply')!.append(' more');
    document.getElementById('reply')!.appendChild(document.createElement('span'));
    await wait(300);
    expect(api().stats().renders).toBeGreaterThan(before);
  });

  it('a tooltip or a hover card over the window has only menus and dialogs look', async () => {
    inject();
    api().feed(idle);
    await wait(300);
    const asked = watchQueries();
    const before = api().stats().renders;
    const tip = document.body.appendChild(document.createElement('div'));
    tip.innerHTML = '<div role="tooltip">Copy</div>';
    await wait(300);
    await churn(tip.firstElementChild!);
    tip.remove();
    await wait(300);
    expect(api().stats().renders).toBeGreaterThan(before);
    expect(asked.some((s) => s.includes('model-selector-panel'))).toBe(true);
    for (const region of ['conversation-row-sidebar', 'pane-titlebar-toolbar', '[data-zg="input"]', 'user-message']) expect(asked.filter((s) => s.includes(region))).toEqual([]);
  });

  it('a menu opening over the window, or the overview pane, wakes the parts that follow them', async () => {
    inject();
    api().feed(idle);
    await wait(300);
    const asked = watchQueries();
    const menu = document.body.appendChild(document.createElement('div'));
    menu.innerHTML = '<div data-testid="model-selector-panel"></div>';
    await wait(300);
    expect(asked.some((s) => s.includes('model-selector-panel'))).toBe(true);
    expect(asked.filter((s) => s.includes('conversation-row-sidebar'))).toEqual([]);
    asked.length = 0;
    document.querySelector('main')!.insertAdjacentHTML('afterbegin', '<div data-testid="overview-panel"></div>');
    await wait(300);
    expect(asked.some((s) => s.includes('overview-panel'))).toBe(true);
    expect(asked.filter((s) => s.includes('conversation-row-sidebar'))).toEqual([]);
  });

  it('anything else in the window still has every part look', async () => {
    inject();
    api().feed(idle);
    await wait(300);
    const asked = watchQueries();
    document.querySelector('main')!.appendChild(document.createElement('div')).textContent = 'banner';
    await wait(300);
    expect(asked.some((s) => s.includes('conversation-row-sidebar'))).toBe(true);
    expect(asked.some((s) => s.includes('pane-titlebar-toolbar'))).toBe(true);
  });
});

describe('a hidden window', () => {
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).hidden;
  });

  it('keeps only its title up to date, and catches up in full when it shows', async () => {
    inject();
    api().feed(FEED);
    await wait(300);
    setHidden(true);
    const asked = watchQueries();
    // A conversation finishes while nobody looks: the rows wait, the title count does not.
    api().feed({ ...FEED, rows: { [SESSION_ID]: FEED.rows[SESSION_ID]! }, unread: 1 } as NativeFeed);
    await wait(300);
    expect(document.title).toMatch(/^\(1\)/);
    expect(asked.filter((s) => s.includes('conversation-row-sidebar'))).toEqual([]);
    expect(document.querySelector(`[data-cascade-id="${OTHER}"] [data-zg="rowglow"]`)).not.toBeNull();
    setHidden(false);
    await wait(50);
    expect(asked.some((s) => s.includes('conversation-row-sidebar'))).toBe(true);
    expect(document.querySelector(`[data-cascade-id="${OTHER}"] [data-zg="rowglow"]:not([data-leaving])`)).toBeNull();
  });
});

describe('a part that keeps failing', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Makes the sidebar rows part throw on every pass, the rest of the window untouched. */
  function breakRows(): void {
    const real = document.querySelectorAll.bind(document);
    vi.spyOn(document, 'querySelectorAll').mockImplementation(((s: string) => {
      if (s.includes('conversation-row-sidebar') && s.includes('data-cascade-id]') && !s.includes(' ')) throw new Error('rows moved');
      return real(s);
    }) as never);
  }

  it('switches itself off and takes its elements along; the others go on, and a settings change re-arms it', async () => {
    inject();
    api().feed(FEED);
    await wait(300);
    expect(document.querySelector('[data-zg="rowglow"]')).not.toBeNull();
    breakRows();
    // Ten failed passes within the minute (slower machines may fold two feeds into one pass).
    for (let i = 0; i < 30 && !api().stats().tripped; i++) {
      api().feed({ ...FEED, at: `2026-12-06T02:01:${String(10 + i)}.000Z` });
      await wait(200);
    }
    const st = api().stats() as ReturnType<EnhanceApi['stats']> & { off?: string[] };
    expect(st.off).toEqual(['rows']);
    expect(st.tripped).toMatch(/^rows: rows moved/);
    expect(st.active).toBe(true);
    expect(document.querySelector('[data-zg="rowglow"]')).toBeNull();
    // Everything else still follows the feed.
    expect(document.querySelector('[data-zg="input"]')).not.toBeNull();
    const renders = st.renders;
    api().feed({ ...FEED, at: '2026-12-06T02:02:00.000Z' });
    await wait(300);
    expect(api().stats().renders).toBeGreaterThan(renders);
    // Settings changed: every part gets another chance.
    vi.restoreAllMocks();
    api().configure(CONFIG);
    const again = api().stats() as ReturnType<EnhanceApi['stats']> & { off?: string[] };
    expect(again.tripped).toBeNull();
    expect(again.off).toEqual([]);
    expect(document.querySelector('[data-zg="rowglow"]')).not.toBeNull();
  });

  it('forgets errors after a minute: an occasional one never adds up', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    inject();
    api().feed(FEED);
    await wait(300);
    breakRows();
    // A few failed passes a minute, never ten: the per-second row clocks add one or two of their own.
    for (let round = 0; round < 4; round++) {
      for (let i = 0; i < 4; i++) {
        api().feed({ ...FEED, at: `2026-12-06T02:0${round}:${String(10 + i)}.000Z` });
        await wait(200);
      }
      vi.setSystemTime(Date.now() + 61_000);
    }
    expect(api().stats().errors).toBeGreaterThanOrEqual(12);
    expect(api().stats().tripped).toBeNull();
  });
});

describe('the input bar', () => {
  it('is not built again when nothing it shows has changed', async () => {
    inject();
    // Nothing running: no clocks ticking on their own, so every element made here comes from a pass.
    const idle = { ...FEED, rows: {}, conversation: { ...FEED.conversation!, state: 'idle' } } as NativeFeed;
    api().feed(idle);
    await wait(300);
    expect(document.querySelector('[data-zg="input"]')!.children.length).toBeGreaterThan(0);
    const made = { n: 0 };
    for (const name of ['createElement', 'createElementNS'] as const) {
      const real = document[name].bind(document) as (...a: unknown[]) => unknown;
      vi.spyOn(document, name).mockImplementation(((...a: unknown[]) => {
        made.n++;
        return real(...a);
      }) as never);
    }
    const chip = document.querySelector('[data-zg="input"]')!.firstElementChild;
    api().feed({ ...idle, at: '2026-12-06T02:00:09.000Z' });
    await wait(300);
    expect(document.querySelector('[data-zg="input"]')!.firstElementChild).toBe(chip);
    expect(made.n).toBe(0);
    // New figures: built again.
    vi.restoreAllMocks();
    api().feed({ ...idle, conversation: { ...idle.conversation!, context: { ...FEED.conversation!.context!, utilization: 0.93, severity: 'critical' } } } as NativeFeed);
    await wait(300);
    expect(document.querySelector('[data-zg="input"]')!.textContent).toContain('93');
  });
});

describe('the stylesheet', () => {
  it('stays last in <head>, but stops trading places with something else that wants to be last', async () => {
    inject();
    await wait(50);
    const ours = document.querySelector('style[data-zg="style"]')!;
    let moves = 0;
    for (let i = 0; i < 9; i++) {
      document.head.appendChild(document.createElement('style')).textContent = `.x${i}{}`;
      await wait(200);
      if (document.head.lastElementChild === ours) moves++;
    }
    expect(moves).toBe(5);
    expect(api().stats().errors).toBe(0);
  });
});

describe('search in Antigravity’s dialogs', () => {
  it('also searches ZeroG’s index without holding on to the dialog', async () => {
    inject();
    await wait(50);
    const added = vi.spyOn(HTMLInputElement.prototype, 'addEventListener');
    for (let i = 0; i < 3; i++) {
      const dlg = document.body.appendChild(document.createElement('div'));
      dlg.setAttribute('role', 'dialog');
      dlg.innerHTML = '<input type="search" placeholder="Search conversations">';
      await wait(300);
      const input = dlg.querySelector('input')!;
      input.value = `bug ${i}`;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(250);
      expect(sent.filter((m) => m.op === 'palette').at(-1)?.args).toEqual({ q: `bug ${i}`, limit: 12 });
      dlg.remove();
    }
    // Nothing was added to the inputs themselves: the dialog goes when Antigravity drops it.
    expect(added).not.toHaveBeenCalled();
  });
});
