// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LOCALES, type Locale } from '../src/shared/api';
import { LOCALE_NAMES, type Messages } from '../ui/src/i18n';
import { zhCN } from '../ui/src/i18n/locales/zh-CN';
import { messages as en } from '../ui/src/i18n/locales/en';
import * as fx from './ui-fixtures';
import { SESSION_ID } from './helpers';

/*
 * Smoke test of every page of the panel: the whole App (prefs, i18n, toasts, router, sidebar,
 * watchers) rendered in happy-dom against a fake sidecar (tests/ui-fixtures.ts), in every
 * interface language (all pages in zh-CN and en, a sample in the others: see routesFor), with
 * Antigravity running and with it closed (host-backed endpoints answer 503 host_unreachable, as
 * the sidecar does). Each page must render without React errors, console errors or warnings,
 * ask only for endpoints the fake sidecar knows, show its own text, and show no message key,
 * unfilled {placeholder} or (in a language that is not Chinese or Japanese) Chinese text.
 */

/** Every page, and the sub-views a link can open directly. */
const ROUTES = [
  '',
  'usage',
  'context',
  'quota',
  'sessions',
  `sessions?id=${SESSION_ID}`,
  'tasks',
  `tasks?id=${SESSION_ID}`,
  'accounts',
  'instances',
  'workspace',
  'workbench',
  'prompts',
  'prompts?tab=history',
  'updates',
  'settings',
  'settings?section=native',
  'settings?section=network',
  'settings?section=ai',
  'settings?section=agent',
  'settings?section=pricing',
  'settings?section=privacy',
  'settings?section=updates',
  'settings?section=diagnostics',
  'settings?section=about',
] as const;

// ── The fake sidecar ────────────────────────────────────────────────────

type Reply = { status?: number; body: unknown };

const api = {
  up: true,
  locale: 'zh-CN' as Locale,
  /** GETs no fixture answers: the page asked for something this test does not know. */
  unhandled: [] as string[],
  inflight: 0,
  /** Held long polls (NavigateWatcher), let go when the panel is unmounted. */
  held: [] as (() => void)[],
};
const dictionaries = new Map<Locale, Messages>([['zh-CN', zhCN]]);

const HOST_DOWN: Reply = { status: 503, body: { error: 'unreachable', code: 'host_unreachable' } };
/** Endpoints that read Antigravity: with it closed the sidecar answers them 503 (src/server/routes.ts). */
const HOST_BACKED = new Set(['/api/sessions', '/api/search', '/api/usage', '/api/usage/requests', '/api/context', '/api/agents', '/api/agents/states', '/api/agents/session', '/api/quota', '/api/explorer', '/api/explorer/find', '/api/explorer/turns', '/api/workspace', '/api/projects', '/api/projects/detail', '/api/prompts', '/api/prompts/history']);

function get(path: string, q: URLSearchParams): Reply | undefined {
  if (!api.up && HOST_BACKED.has(path)) return HOST_DOWN;
  const ok = (body: unknown): Reply => ({ body });
  switch (path) {
    case '/api/meta':
      return ok(fx.meta(api.up));
    case '/api/host':
      return ok(fx.host(api.up));
    case '/api/settings':
      return ok(fx.settings(api.locale));
    case '/api/sessions':
      return ok(fx.sessions);
    case '/api/search':
      return ok(fx.search);
    case '/api/usage':
      return ok(fx.usage(Number(q.get('days')) || Number(/^(\d+)d$/.exec(q.get('range') ?? '')?.[1]) || 30));
    case '/api/usage/requests':
      return ok(fx.usageRequests);
    case '/api/context':
      return ok(fx.context);
    case '/api/quota':
      return ok(fx.quota);
    case '/api/attention':
      return ok(fx.attention(api.up));
    case '/api/workspace':
      return ok(fx.workspace);
    case '/api/projects':
      return ok(fx.projects);
    case '/api/projects/detail':
      return ok(fx.projectDetail);
    case '/api/explorer':
      return ok(fx.explorer);
    case '/api/explorer/turns':
      return ok(fx.turns);
    case '/api/explorer/find':
      return ok(fx.find);
    case '/api/agents':
      return ok(fx.agents);
    case '/api/agents/states':
      return ok(fx.agentStates);
    case '/api/agents/session':
      return ok(fx.agentDetail);
    case '/api/agents/actions':
      return ok(fx.agentActions);
    case '/api/accounts':
      return ok(fx.accounts(api.up));
    case '/api/accounts/health':
      return ok(fx.accountHealth);
    case '/api/accounts/switch-check':
      return ok(fx.switchCheck);
    case '/api/ssh/hosts':
      return ok(fx.sshHosts);
    case '/api/ssh/log':
      return ok(fx.sshLog);
    case '/api/ssh/remote':
      return ok(fx.sshRemote);
    case '/api/wsl/status':
      return ok(fx.wsl);
    case '/api/instances':
      return ok(fx.instances);
    case '/api/prompts':
      return ok(fx.prompts);
    case '/api/prompts/history':
      return ok(fx.promptHistory);
    case '/api/ai/status':
      return ok(fx.aiStatus);
    case '/api/ai/subagents':
      return ok(fx.subagents);
    case '/api/ai/cli-models':
      return ok(q.get('target') ? fx.cliModelsAll[q.get('target') as keyof typeof fx.cliModelsAll] : fx.cliModelsAll);
    case '/api/native':
      return ok(fx.native(api.locale));
    case '/api/native/brief':
      return ok(fx.nativeBrief(api.locale));
    case '/api/native/actions':
      return ok(fx.nativeActions);
    case '/api/native/dictionary':
      return ok(fx.dictionary(api.locale));
    case '/api/native/misses':
      return ok(fx.misses(api.locale));
    case '/api/fonts':
      return ok(fx.fonts);
    case '/api/agent-rules':
      return ok(fx.agentRules);
    case '/api/cli':
      return ok(fx.cli);
    case '/api/proxy':
      return ok(fx.proxy);
    case '/api/share':
      return ok(fx.share);
    case '/api/settings/backups':
      return ok(fx.backups);
    case '/api/diagnostics':
      return ok(fx.diagnostics);
    case '/api/update':
      return ok(fx.update);
    case '/api/update/history':
      return ok(fx.updateHistory);
  }
  return undefined;
}

function post(path: string, body: Record<string, unknown>): Reply {
  if (path === '/api/settings') return { body: { ...fx.settings(api.locale), ...body } };
  if (path === '/api/ai/providers/models') return { body: { models: [{ id: 'gpt-4o-mini', label: 'GPT-4o mini', isDefault: true, source: 'live' }], fetchedAt: new Date().toISOString() } };
  return { body: { ok: true } };
}

async function sidecarFetch(url: string, init?: RequestInit): Promise<Response> {
  const [path = '', query = ''] = url.split('?');
  const q = new URLSearchParams(query);
  // "Open in ZeroG" from Antigravity's window: the server holds this request until there is something to open.
  if (path === '/api/native/navigate') {
    await new Promise<void>((resolve) => api.held.push(resolve));
    return Response.json({ seq: Number(q.get('after')) || 0, route: null });
  }
  api.inflight++;
  try {
    await Promise.resolve();
    const locale = /^\.\/locales\/([\w-]+)\.json$/.exec(path)?.[1] as Locale | undefined;
    let reply: Reply | undefined;
    if (locale) reply = dictionaries.has(locale) ? { body: dictionaries.get(locale) } : undefined;
    else if (init?.method === 'POST') reply = post(path, JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>);
    else reply = get(path, q);
    if (!reply) {
      api.unhandled.push(url);
      reply = { status: 404, body: { error: 'not found', code: 'not_found' } };
    }
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  } finally {
    api.inflight--;
  }
}

// ── Rendering ───────────────────────────────────────────────────────────

/** ResizeObserver that reports a chart-sized box once, so charts draw (happy-dom lays nothing out). */
class SizedResizeObserver {
  constructor(private readonly cb: ResizeObserverCallback) {}
  observe(target: Element) {
    queueMicrotask(() => this.cb([{ target, contentRect: { width: 720, height: 240 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver));
  }
  unobserve() {}
  disconnect() {}
}

let problems: string[] = [];
let root: Root | null = null;
let host: HTMLElement | null = null;
const say = (args: unknown[]) => args.map((a) => (a instanceof Error ? (a.stack ?? a.message) : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
const onWindowError = (e: ErrorEvent) => problems.push(`window error: ${e.message}`);
const onRejection = (e: PromiseRejectionEvent) => problems.push(`unhandled rejection: ${say([e.reason])}`);

beforeAll(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as Record<string, unknown>).ResizeObserver = SizedResizeObserver;
  (window as unknown as { sidecar: unknown }).sidecar = { fetch: sidecarFetch };
  for (const locale of LOCALES) {
    if (locale === 'zh-CN') continue;
    const mod = (await import(`../ui/src/i18n/locales/${locale}.ts`)) as { messages: Messages };
    dictionaries.set(locale, mod.messages);
  }
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void problems.push(`console.error: ${say(args)}`));
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => void problems.push(`console.warn: ${say(args)}`));
  window.addEventListener('error', onWindowError);
  window.addEventListener('unhandledrejection', onRejection);
});

afterAll(() => {
  window.removeEventListener('error', onWindowError);
  window.removeEventListener('unhandledrejection', onRejection);
  vi.restoreAllMocks();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  for (const release of api.held.splice(0)) release();
});

/** Lets every request the page made come back and render, until nothing has been in flight for two turns. */
async function settle() {
  let quiet = 0;
  for (let i = 0; i < 200 && quiet < 2; i++) {
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    quiet = api.inflight === 0 ? quiet + 1 : 0;
  }
}

/** A fresh copy of the panel's modules, so one scenario's cached responses never show in another. */
async function loadPanel(): Promise<ComponentType> {
  vi.resetModules();
  return (await import('../ui/src/App')).App;
}

async function show(App: ComponentType, locale: Locale, route: string) {
  api.locale = locale;
  api.unhandled = [];
  problems = [];
  localStorage.clear();
  sessionStorage.clear();
  // What the panel remembers from its last run: the first paint is already in this language.
  localStorage.setItem('zerog.prefs.v1', JSON.stringify({ language: locale, languageFollowsSystem: false, theme: 'dark', motion: 'off', density: 'comfortable' }));
  history.replaceState(null, '', `/#/${route}`);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host, {
    onUncaughtError: (error) => problems.push(`uncaught: ${say([error])}`),
    onCaughtError: (error) => problems.push(`caught by a boundary: ${say([error])}`),
    onRecoverableError: (error) => problems.push(`recoverable: ${say([error])}`),
  });
  await act(async () => root!.render(createElement(App)));
  await settle();
}

// ── What the page shows ─────────────────────────────────────────────────

/** Text nodes one per line (so neighbours never run together), plus the text people read in attributes. */
function shownText(el: Element): string {
  const out: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) out.push(node.textContent ?? '');
    else if (node.nodeType === 1) {
      const e = node as Element;
      if (e.tagName === 'STYLE' || e.tagName === 'SCRIPT') return;
      for (const a of ['title', 'aria-label', 'placeholder', 'alt']) {
        const v = e.getAttribute(a);
        if (v) out.push(v);
      }
      e.childNodes.forEach(walk);
    }
  };
  walk(el);
  return out.join('\n');
}

const NAMESPACES = Object.keys(zhCN);
/** `usage.insight.spikeToday`: what t() shows for a key no dictionary has. */
const KEY = new RegExp(`\\b(?:${NAMESPACES.join('|')})\\.[A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)*\\b`, 'g');
/** File names that happen to start like a namespace (synced-settings.json). */
const FILE = /\.(?:json|md|ts|js|mjs|txt|log|csv|ya?ml|exe|cmd|lnk|app|sh|ps1)$/i;
/** A placeholder formatMessage could not fill (`{name}`), or plural syntax it did not parse; `{{var}}` is a prompt variable. */
const PLACEHOLDER = /(?<!\{)\{[A-Za-z_]\w*\}(?!\})|\{\w+, ?(?:plural|select)\b/g;
/** A character class of code point ranges, e.g. chars([0x4e00, 0x9fff]). */
const chars = (...ranges: [number, number][]) => `[${ranges.map(([a, b]) => `${String.fromCodePoint(a)}-${String.fromCodePoint(b)}`).join('')}]`;
/** Chinese characters (CJK Ext. A and Unified Ideographs). */
const IDEOGRAPH = new RegExp(chars([0x3400, 0x4dbf], [0x4e00, 0x9fff]));
/** The punctuation and full-width forms that come with Chinese text: 、。「」（）＋ … */
const CJK_PUNCTUATION = new RegExp(chars([0x3000, 0x303f], [0xff01, 0xff5e]));
/** Korean quotes with 「」 and 『』 (낫표) as Chinese does: only the rest counts there. */
const KOREAN_QUOTES = new RegExp(chars([0x300c, 0x300f]), 'g');
const HAN_LOCALES: readonly Locale[] = ['zh-CN', 'zh-TW', 'ja'];
const NATIVE_NAMES = Object.values(LOCALE_NAMES);

interface Leaks {
  keys: string[];
  placeholders: string[];
  chinese: string[];
}

/**
 * Known and left as they are, so the rest of each page is still checked:
 * - EffectPreview draws Antigravity's "add" button with a full-width ＋ (a glyph, aria-hidden).
 */
const KNOWN = [/＋/g];

function leaks(text: string, locale: Locale): Leaks {
  text = KNOWN.reduce((s, re) => s.replace(re, ' '), text);
  const lines = text.split('\n');
  const keys = [...text.matchAll(KEY)].map((m) => m[0]).filter((k) => !FILE.test(k));
  const placeholders = lines.filter((l) => new RegExp(PLACEHOLDER.source).test(l));
  let chinese: string[] = [];
  if (!HAN_LOCALES.includes(locale)) {
    // The language picker lists each language in its own script.
    chinese = lines.filter((l) => {
      let rest = NATIVE_NAMES.reduce((s, n) => s.split(n).join(''), l);
      if (locale === 'ko') rest = rest.replace(KOREAN_QUOTES, '');
      return IDEOGRAPH.test(rest) || CJK_PUNCTUATION.test(rest);
    });
  }
  return { keys: [...new Set(keys)], placeholders: [...new Set(placeholders)], chinese: [...new Set(chinese)] };
}

async function check(App: ComponentType, locale: Locale, route: string) {
  await show(App, locale, route);
  const app = host!.querySelector('.app');
  expect(app, 'the panel is on screen').not.toBeNull();
  const main = host!.querySelector('main')!;
  const title = main.querySelector('.page-head h1')?.textContent?.trim();
  expect(title, 'the page has a title').toBeTruthy();
  expect(shownText(main).replace(/\s+/g, ' ').trim().length, 'the page shows more than its title').toBeGreaterThan(title!.length + 20);
  expect(problems, 'React errors, console errors and warnings').toEqual([]);
  expect(api.unhandled, 'requests no fixture answers').toEqual([]);
  // The whole panel (sidebar, toasts and dialogs included) and the window title.
  const text = `${shownText(host!)}\n${document.title}`;
  expect(leaks(text, locale)).toEqual({ keys: [], placeholders: [], chinese: [] });
}

// ── The tests ───────────────────────────────────────────────────────────

/*
 * Every page in Chinese (the base dictionary) and English; each other language renders every
 * fourth page, a different quarter per language, so each page is seen in four of them (about
 * 90 ms a render: all 18 x 25 would take over 40 s). tests/i18n.test.ts already checks every
 * dictionary for keys, placeholders and plurals; what a render adds per language is its own
 * formatting (Intl, plural rules, right to left) and its own text on screen.
 * ZEROG_UI_ALL_LOCALES=1 renders every page in every language.
 */
const FULL: readonly Locale[] = ['zh-CN', 'en'];
const ALL_LOCALES = process.env.ZEROG_UI_ALL_LOCALES === '1';
function routesFor(locale: Locale): string[] {
  if (ALL_LOCALES || FULL.includes(locale)) return [...ROUTES];
  const i = LOCALES.indexOf(locale);
  return ROUTES.filter((_, r) => (r + i) % 4 === 0);
}

describe('the fake sidecar', () => {
  // The panel shows a finding's id when its key is unknown (tx's fallback), which no text check can tell from a translation.
  it('sends only message keys the panel has, so findings show their own text', () => {
    const keys = [
      ...fx.usage(30).insights.flatMap((i) => [i.key, i.basisKey]),
      ...fx.context.advice.map((a) => a.key),
      ...fx.attention(true).items.map((a) => a.key),
      ...fx.attention(false).items.map((a) => a.key),
      ...fx.quota.plan.map((p) => p.key),
    ];
    expect(keys.length).toBeGreaterThan(5);
    const known = (key: string) => typeof key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], zhCN) === 'string';
    expect(keys.filter((k) => !known(k))).toEqual([]);
  });
});

describe('panel pages, Antigravity running', () => {
  let App: ComponentType;
  beforeAll(async () => {
    App = await loadPanel();
    api.up = true;
  });
  describe.each([...LOCALES])('%s', (locale) => {
    it.each(routesFor(locale))('#/%s', (route) => check(App, locale, route));
  });

  // An account with a note is named "note (address)" with the brackets of the language (was always （）).
  it('account events name an account without Chinese brackets in English', async () => {
    await show(App, 'en', 'accounts');
    expect(shownText(host!)).not.toMatch(/[（）]/);
    expect(shownText(host!), 'a note followed by the address in ASCII brackets').toMatch(/ \([^()]*@[^()]*\)/);
  });

  // The fixture's workspace has one conflict; the message used to put any count in the plural.
  it('counts one Git conflict in the singular', async () => {
    await show(App, 'en', '');
    expect(shownText(host!)).toMatch(/has 1 unresolved Git conflict\b/);
  });

  // An instance saved with an argument this version no longer takes says so, and that it is left out.
  it('shows the arguments an instance keeps but no longer passes', async () => {
    await show(App, 'en', 'instances');
    const refused = host!.querySelector('.inst__refused');
    expect(refused?.textContent).toContain('--no-sandbox');
    expect(refused?.textContent).toContain(en.instances.refusedArgsHint);
    expect(shownText(host!)).toContain(en.instances.refusedArgs);
  });
});

describe('reading a saved account from the accounts page', () => {
  beforeAll(() => {
    api.up = true;
  });

  it('shows the account being read, explains a busy reader and restores the button on the next update', async () => {
    const data = fx.accounts(true);
    data.agy.running = data.accounts[1]!.id;
    const sidecar = vi.spyOn(window.sidecar!, 'fetch').mockImplementation((path, init) => (path === '/api/accounts' ? Promise.resolve(Response.json(data)) : sidecarFetch(path, init)));
    try {
      await show(await loadPanel(), 'en', 'accounts');
      const { invalidate } = await import('../ui/src/lib/resource');
      const button = () => host!.querySelector<HTMLButtonElement>(`button[aria-label="${en.accounts.refreshQuota}"]`)!;
      expect(button().getAttribute('aria-busy')).toBe('true');
      expect(button().disabled).toBe(true);
      data.agy.running = 'another-account';
      await act(async () => invalidate('/api/accounts'));
      await settle();
      expect(button().title).toBe(en.accounts.rErr_busy);
      expect(button().disabled).toBe(true);
      data.agy.running = null;
      await act(async () => invalidate('/api/accounts'));
      await settle();
      expect(button().disabled).toBe(false);
      expect(button().title).toBe(en.accounts.refreshQuota);
    } finally {
      sidecar.mockRestore();
    }
  });

  it('explains a missing agy and lets the same button retry after installation', async () => {
    const data = fx.accounts(true);
    const saved = data.accounts[1]!;
    const ready = data.agy;
    data.agy = { found: false, supported: false, version: null, running: null };
    const posts: unknown[] = [];
    const sidecar = vi.spyOn(window.sidecar!, 'fetch').mockImplementation(async (path, init) => {
      if (path === '/api/accounts') return Response.json(data);
      if (path === '/api/accounts/refresh-quota') {
        posts.push(JSON.parse(String(init?.body)));
        return Response.json(posts.length === 1 ? { ok: false, code: 'cli-missing' } : { ok: true });
      }
      return sidecarFetch(path, init);
    });
    try {
      await show(await loadPanel(), 'en', 'accounts');
      const rows = () => host!.querySelectorAll<HTMLButtonElement>(`button[aria-label="${en.accounts.refreshQuota}"]`);
      expect(rows()).toHaveLength(1);
      expect(rows()[0]!.disabled).toBe(false);
      expect(rows()[0]!.title).toContain(en.accounts.agyMissing);
      const guide = 'a[href*="antigravity.google/docs/getting-started"]';
      expect(host!.querySelector(guide)).toBeTruthy();
      await act(async () => rows()[0]!.click());
      await settle();
      expect(host!.querySelector('.toast--bad')?.textContent).toContain(en.accounts.rErr_cli_missing);

      data.agy = ready;
      await act(async () => rows()[0]!.click());
      await settle();
      expect(posts).toEqual([{ id: saved.id }, { id: saved.id }]);
      expect(host!.querySelector('.toast--ok')?.textContent).toContain(saved.masked);
      expect(host!.querySelector(guide)).toBeNull();
      expect(rows()[0]!.title).toBe(en.accounts.refreshQuota);
    } finally {
      sidecar.mockRestore();
    }
  });
});

// The pages' 503 handling does not depend on the language: English (where Chinese text would also show).
describe('panel pages, Antigravity closed', () => {
  let App: ComponentType;
  beforeAll(async () => {
    App = await loadPanel();
    api.up = false;
  });
  describe('en', () => {
    it.each([...ROUTES])('#/%s', (route) => check(App, 'en', route));
  });

  // The session list cannot load without Antigravity; the picker used to say "Loading…" for good.
  it('the context page says its session list failed to load', async () => {
    await show(App, 'en', 'context');
    expect(host!.querySelector('select.session-select')?.textContent).toBe('Failed to load');
  });
});
