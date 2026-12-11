// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AgentsResponse, ExplorerResponse, Locale, Settings } from '../src/shared/api';
import { SESSION_ID } from './helpers';
import { messages as ar } from '../ui/src/i18n/locales/ar';
import { messages as en } from '../ui/src/i18n/locales/en';
import * as fx from './ui-fixtures';

/*
 * The panel's shell in the whole App against a fake sidecar (the fixtures of tests/ui-fixtures.ts):
 * the first render waits for the user's language, so no frame shows another one; the command
 * palette keeps Tab inside itself, gives focus back when it closes and names its groups the way a
 * listbox allows; a new page's heading takes focus unless the user is typing; the conversation
 * list draws a page of rows at a time.
 */

const api = {
  inflight: 0,
  held: [] as (() => void)[],
  /** Dictionary requests held until the test lets them go. */
  locales: [] as { locale: string; release: () => void }[],
  holdLocales: false,
  explorer: fx.explorer as ExplorerResponse,
  agents: fx.agents as AgentsResponse,
  /** Changes to the settings the sidecar answers with. */
  settings: {} as Partial<Settings>,
  /** Every GET, in order. */
  gets: [] as string[],
};

const GET: Record<string, () => unknown> = {
  '/api/meta': () => fx.meta(true),
  '/api/host': () => fx.host(true),
  '/api/settings': () => ({ ...fx.settings(currentLocale), ...api.settings }),
  '/api/explorer/turns': () => fx.turns,
  '/api/attention': () => fx.attention(true),
  '/api/accounts': () => fx.accounts(true),
  '/api/accounts/health': () => fx.accountHealth,
  '/api/accounts/switch-check': () => fx.switchCheck,
  '/api/sessions': () => fx.sessions,
  '/api/agents': () => api.agents,
  '/api/agents/states': () => fx.agentStates,
  '/api/agents/actions': () => fx.agentActions,
  '/api/quota': () => fx.quota,
  '/api/context': () => fx.context,
  '/api/workspace': () => fx.workspace,
  '/api/usage': () => fx.usage(30),
  '/api/usage/requests': () => fx.usageRequests,
  '/api/explorer': () => api.explorer,
  '/api/native': () => fx.native(currentLocale),
  '/api/native/brief': () => fx.nativeBrief(currentLocale),
  '/api/update': () => fx.update,
  '/api/update/history': () => fx.updateHistory,
};
const DICTS: Record<string, unknown> = { en, ar };
let currentLocale: Locale = 'en';

async function sidecarFetch(url: string, init?: RequestInit): Promise<Response> {
  const [path = ''] = url.split('?');
  if (path === '/api/native/navigate') {
    await new Promise<void>((resolve) => api.held.push(resolve));
    return Response.json({ seq: 0, route: null });
  }
  const locale = /^\.\/locales\/([\w-]+)\.json$/.exec(path)?.[1];
  if (locale && api.holdLocales) await new Promise<void>((release) => api.locales.push({ locale, release }));
  api.inflight++;
  try {
    await Promise.resolve();
    if (locale) return Response.json(DICTS[locale]);
    if (init?.method === 'POST') return Response.json({ ok: true });
    api.gets.push(url);
    const body = GET[path]?.();
    return body === undefined ? Response.json({ error: 'not found', code: 'not_found' }, { status: 404 }) : Response.json(body);
  } finally {
    api.inflight--;
  }
}

class SizedResizeObserver {
  constructor(private readonly cb: ResizeObserverCallback) {}
  observe(target: Element) {
    queueMicrotask(() => this.cb([{ target, contentRect: { width: 720, height: 240 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver));
  }
  unobserve() {}
  disconnect() {}
}

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as Record<string, unknown>).ResizeObserver = SizedResizeObserver;
  (window as unknown as { sidecar: unknown }).sidecar = { fetch: sidecarFetch };
  // The shell moves focus only while the panel's window has it.
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});

afterAll(() => {
  vi.restoreAllMocks();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  for (const release of api.held.splice(0)) release();
  for (const l of api.locales.splice(0)) l.release();
  api.holdLocales = false;
  api.explorer = fx.explorer;
  api.agents = fx.agents;
  api.settings = {};
  api.gets = [];
});

async function settle() {
  let quiet = 0;
  for (let i = 0; i < 200 && quiet < 2; i++) {
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    quiet = api.inflight === 0 ? quiet + 1 : 0;
  }
}

function remember(locale: Locale, more: Partial<Settings> = {}) {
  currentLocale = locale;
  localStorage.clear();
  localStorage.setItem('zerog.prefs.v1', JSON.stringify({ language: locale, languageFollowsSystem: false, theme: 'dark', motion: 'off', density: 'comfortable', ...more }));
}

async function show(route: string, locale: Locale = 'en', more: Partial<Settings> = {}) {
  remember(locale, more);
  history.replaceState(null, '', `/#/${route}`);
  vi.resetModules();
  const { App } = (await import('../ui/src/App')) as { App: ComponentType };
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement(App)));
  await settle();
}

async function go(route: string) {
  await act(async () => {
    window.location.hash = `#/${route}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await settle();
}

const CJK = /[㐀-鿿]/;

describe('first render', () => {
  it('waits for the saved language, so nothing shows in Chinese first', async () => {
    remember('en');
    api.holdLocales = true;
    history.replaceState(null, '', '/#/');
    vi.resetModules();
    const { startPanel } = await import('../ui/src/boot');
    host = document.createElement('div');
    document.body.appendChild(host);
    const texts: string[] = [];
    const watch = new MutationObserver(() => texts.push(host!.textContent ?? ''));
    watch.observe(host, { childList: true, subtree: true, characterData: true });
    let started: Root | undefined;
    const boot = startPanel(host).then((r) => (started = r));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(api.locales.map((l) => l.locale), 'the dictionary is asked for before the first render').toEqual(['en']);
    expect(host.childNodes.length, 'nothing rendered while it loads').toBe(0);
    await act(async () => {
      api.locales.splice(0).forEach((l) => l.release());
      await boot;
    });
    root = started!;
    await settle();
    watch.disconnect();
    expect(host.querySelector('.page-head h1')?.textContent).toBe(en.dashboard.title);
    expect(texts.filter((t) => CJK.test(t)), 'no frame in Chinese').toEqual([]);
  });

  it('lays out right to left before the first render in Arabic', async () => {
    remember('ar');
    api.holdLocales = true;
    vi.resetModules();
    const { startPanel } = await import('../ui/src/boot');
    host = document.createElement('div');
    document.body.appendChild(host);
    const boot = startPanel(host);
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
    await act(async () => {
      api.locales.splice(0).forEach((l) => l.release());
      root = await boot;
    });
    await settle();
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('opens in English, not Chinese, when the saved language’s dictionary does not load', async () => {
    // The fake sidecar has no French dictionary: its request fails.
    remember('fr');
    history.replaceState(null, '', '/#/');
    vi.resetModules();
    const { startPanel } = await import('../ui/src/boot');
    host = document.createElement('div');
    document.body.appendChild(host);
    const texts: string[] = [];
    const watch = new MutationObserver(() => texts.push(host!.textContent ?? ''));
    watch.observe(host, { childList: true, subtree: true, characterData: true });
    await act(async () => {
      root = await startPanel(host!);
    });
    await settle();
    watch.disconnect();
    expect(host.querySelector('.page-head h1')?.textContent).toBe(en.dashboard.title);
    expect(document.documentElement.lang).toBe('en');
    expect(texts.filter((t) => CJK.test(t)), 'no frame in Chinese').toEqual([]);
  });

  it('renders anyway when the dictionary is slow, and switches when it comes', async () => {
    remember('en');
    api.holdLocales = true;
    vi.resetModules();
    const { startPanel } = await import('../ui/src/boot');
    host = document.createElement('div');
    document.body.appendChild(host);
    await act(async () => {
      root = await startPanel(host!, 30);
    });
    expect(host.childNodes.length, 'rendered after the wait').toBeGreaterThan(0);
    await act(async () => api.locales.splice(0).forEach((l) => l.release()));
    await settle();
    expect(host.querySelector('.page-head h1')?.textContent).toBe(en.dashboard.title);
  });
});

describe('command palette', () => {
  const key = (target: Element, k: string, shiftKey = false) => {
    const e = new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };

  it('keeps Tab inside, and gives focus back when it closes', async () => {
    await show('');
    const opener = host!.querySelector<HTMLButtonElement>('.sidebar__search')!;
    opener.focus();
    await act(async () => opener.click());
    const input = host!.querySelector<HTMLInputElement>('.palette input')!;
    expect(document.activeElement).toBe(input);
    for (const shift of [false, true]) {
      let e!: KeyboardEvent;
      await act(async () => void (e = key(input, 'Tab', shift)));
      expect(e.defaultPrevented, `${shift ? 'Shift+' : ''}Tab is held in the dialog`).toBe(true);
      expect(host!.querySelector('.palette')!.contains(document.activeElement)).toBe(true);
    }
    await act(async () => void key(input, 'Escape'));
    expect(host!.querySelector('.palette')).toBeNull();
    expect(document.activeElement, 'back on the button that opened it').toBe(opener);
  });

  it('puts options in labelled groups, with no headings among them', async () => {
    await show('');
    await act(async () => host!.querySelector<HTMLButtonElement>('.sidebar__search')!.click());
    const list = host!.querySelector('[role="listbox"]')!;
    const children = [...list.children];
    expect(children.length).toBeGreaterThan(1);
    for (const g of children) {
      expect(g.getAttribute('role')).toBe('group');
      const label = document.getElementById(g.getAttribute('aria-labelledby') ?? '');
      expect(label?.textContent?.trim()).toBeTruthy();
      for (const c of g.children) expect(c === label || c.getAttribute('role') === 'option', c.outerHTML.slice(0, 80)).toBe(true);
    }
    const input = host!.querySelector<HTMLInputElement>('.palette input')!;
    const active = input.getAttribute('aria-activedescendant');
    expect(active && document.getElementById(active)?.getAttribute('role')).toBe('option');
  });
});

describe('page change', () => {
  it('moves focus to the new page’s heading', async () => {
    await show('');
    await go('usage');
    const h1 = host!.querySelector('main .page-head h1');
    expect(h1?.textContent).toBe(en.usage.title);
    expect(document.activeElement).toBe(h1);
  });

  it('leaves focus in a box the user is typing in', async () => {
    await show('');
    const box = document.createElement('input');
    document.body.appendChild(box);
    box.focus();
    await go('quota');
    expect(document.activeElement).toBe(box);
    box.remove();
  });

  it('does not take focus when the panel first opens', async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    await show('usage');
    expect(document.activeElement?.tagName).not.toBe('H1');
  });
});

describe('what pages ask for', () => {
  it('a hidden dashboard card fetches nothing', async () => {
    api.settings = { dashboard: { ...fx.settings('en').dashboard, hidden: ['tokens', 'activity'] } };
    // As the panel remembers it from its last run, so the first paint has the same layout.
    await show('', 'en', api.settings);
    expect(api.gets.some((u) => u.startsWith('/api/usage?range=30d')), 'shown cards still load').toBe(true);
    expect(api.gets.filter((u) => u.startsWith('/api/usage?range=90d')), 'only the two hidden cards use 90 days').toEqual([]);
  });

  it('the dashboard’s 30 days are the usage page’s: opening it after the dashboard asks for nothing new', async () => {
    await show('');
    expect(api.gets.filter((u) => u.startsWith('/api/usage?'))).toEqual(['/api/usage?range=30d', '/api/usage?range=90d']);
    await go('usage');
    expect(api.gets.filter((u) => u === '/api/usage?range=30d')).toHaveLength(1);
    expect(api.gets.some((u) => u.includes('days=30')), 'no second key for the same report').toBe(false);
  });

  it('the task notices poll the conversations’ states, not the Task Center’s data', async () => {
    await show('');
    expect(api.gets.filter((u) => u.startsWith('/api/agents'))).toEqual(['/api/agents/states']);
  });

  it('a conversation’s usage is asked for that conversation only', async () => {
    await show(`sessions?id=${SESSION_ID}`);
    expect(api.gets).toContain(`/api/usage?days=365&session=${SESSION_ID}`);
    expect(api.gets).not.toContain('/api/usage?days=365');
  });

  it('settings read again unchanged re-render nothing', async () => {
    remember('en');
    vi.resetModules();
    const { PrefsProvider, usePrefs } = await import('../ui/src/lib/prefs');
    let renders = 0;
    function Probe() {
      void usePrefs().settings;
      renders++;
      return null;
    }
    host = document.createElement('div');
    root = createRoot(host);
    await act(async () => root!.render(createElement(PrefsProvider, { onError: () => {}, children: createElement(Probe) })));
    await settle();
    const before = renders;
    const reads = api.gets.filter((u) => u === '/api/settings').length;
    // Coming back to the panel reads the settings again (the server may have changed them).
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await settle();
    expect(api.gets.filter((u) => u === '/api/settings').length).toBe(reads + 1);
    expect(renders).toBe(before);
  });
});

describe('conversation list', () => {
  it('draws 200 rows at a time, with a button for the rest', async () => {
    const base = fx.explorer.sessions[1]!;
    const many = Array.from({ length: 450 }, (_, i) => ({ ...base, id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, title: `Conversation ${i}` }));
    api.explorer = { ...fx.explorer, sessions: many };
    await show('sessions');
    const rows = () => host!.querySelectorAll('.xp-list > li').length;
    const more = () => [...host!.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Show more'));
    expect(rows()).toBe(200);
    expect(more()?.textContent).toBe('Show more (250 left)');
    await act(async () => more()!.click());
    expect(rows()).toBe(400);
    await act(async () => more()!.click());
    expect(rows()).toBe(450);
    expect(more()).toBeUndefined();
    expect(host!.textContent, 'the count is of every match, not of the rows drawn').toContain('450 sessions');
  });
});

describe('task list', () => {
  it('draws 100 conversations at a time in the timeline and the list, and starts over in another window', async () => {
    const base = fx.agents.agents[1]!;
    const many = Array.from({ length: 230 }, (_, i) => ({ ...base, id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, title: `Task ${i}` }));
    api.agents = { ...fx.agents, agents: many };
    await show('tasks');
    const rows = () => host!.querySelectorAll('.task-list > li').length;
    const lanes = () => host!.querySelectorAll('.timeline__lanes > li').length;
    const more = () => [...host!.querySelectorAll('button')].filter((b) => b.textContent?.startsWith('Show more'));
    expect([rows(), lanes()]).toEqual([100, 100]);
    expect(more().map((b) => b.textContent)).toEqual(['Show more (130 left)', 'Show more (130 left)']);
    await act(async () => more()[1]!.click());
    expect([rows(), lanes()], 'one batch more in both').toEqual([200, 200]);
    await act(async () => more()[0]!.click());
    expect([rows(), lanes()]).toEqual([230, 230]);
    expect(more()).toEqual([]);
    expect(host!.textContent, 'the count is of every conversation, not of the rows drawn').toContain('230');
    const week = [...host!.querySelectorAll('button')].find((b) => b.textContent === '7 days')!;
    await act(async () => week.click());
    await settle();
    expect([rows(), lanes()]).toEqual([100, 100]);
  });
});
