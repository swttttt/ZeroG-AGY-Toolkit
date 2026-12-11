// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AiChatMessage, AiChatResponse } from '../src/shared/api';
import { messages as en } from '../ui/src/i18n/locales/en';
import * as fx from './ui-fixtures';

/*
 * The Model Workbench (ui/src/pages/Workbench.tsx and its workbench-* parts) in the whole App,
 * against a fake sidecar (the fixtures of tests/ui-fixtures.ts, as in tests/ui-pages.test.ts):
 * the chat outlives a visit to another page; a reply still on its way is aborted when a new message
 * is sent or the page goes away, and then adds nothing and reports nothing; a run's header is a
 * button that says whether the run's output is open.
 */

interface ChatCall {
  body: { providerId: string; model?: string; system?: string; messages: AiChatMessage[] };
  signal: AbortSignal | undefined;
  reply: (res?: Partial<AiChatResponse>) => void;
}

const api = {
  /** Every POST /api/ai/chat, held until the test replies (or the panel aborts it). */
  chats: [] as ChatCall[],
  inflight: 0,
  /** Held long polls (NavigateWatcher), let go when the panel is unmounted. */
  held: [] as (() => void)[],
};

const GET: Record<string, () => unknown> = {
  '/api/meta': () => fx.meta(true),
  '/api/host': () => fx.host(true),
  '/api/settings': () => fx.settings('en'),
  '/api/attention': () => fx.attention(true),
  '/api/accounts': () => fx.accounts(true),
  '/api/accounts/health': () => fx.accountHealth,
  '/api/accounts/switch-check': () => fx.switchCheck,
  '/api/sessions': () => fx.sessions,
  '/api/agents': () => fx.agents,
  '/api/agents/states': () => fx.agentStates,
  '/api/quota': () => fx.quota,
  '/api/projects': () => fx.projects,
  '/api/native': () => fx.native('en'),
  '/api/native/brief': () => fx.nativeBrief('en'),
  '/api/update': () => fx.update,
  '/api/update/history': () => fx.updateHistory,
  '/api/ai/status': () => fx.aiStatus,
  '/api/ai/subagents': () => fx.subagents,
  '/api/ai/cli-models': () => fx.cliModelsAll,
};

function chat(init: RequestInit | undefined): Promise<Response> {
  const signal = init?.signal ?? undefined;
  return new Promise((resolve, reject) => {
    // As fetch does: an aborted request rejects.
    signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
    api.chats.push({
      body: JSON.parse(String(init?.body)) as ChatCall['body'],
      signal,
      reply: (res) => resolve(Response.json({ text: 'Hello back', model: 'gpt-4o-mini', providerId: 'p1', providerName: 'OpenRouter', latencyMs: 12, ...res })),
    });
  });
}

async function sidecarFetch(url: string, init?: RequestInit): Promise<Response> {
  const [path = ''] = url.split('?');
  if (path === '/api/native/navigate') {
    await new Promise<void>((resolve) => api.held.push(resolve));
    return Response.json({ seq: 0, route: null });
  }
  if (path === '/api/ai/chat') return chat(init);
  api.inflight++;
  try {
    await Promise.resolve();
    if (path === './locales/en.json') return Response.json(en);
    if (path === '/api/ai/providers/models') return Response.json({ models: [{ id: 'gpt-4o-mini', label: 'GPT-4o mini', isDefault: true, source: 'live' }], fetchedAt: new Date(fx.NOW).toISOString() });
    if (init?.method === 'POST') return Response.json({ ok: true });
    const body = GET[path]?.();
    return body === undefined ? Response.json({ error: 'not found', code: 'not_found' }, { status: 404 }) : Response.json(body);
  } finally {
    api.inflight--;
  }
}

class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let root: Root | null = null;
let host: HTMLElement | null = null;
let errors: string[] = [];

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as Record<string, unknown>).ResizeObserver ??= NoResizeObserver;
  (window as unknown as { sidecar: unknown }).sidecar = { fetch: sidecarFetch };
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void errors.push(args.map(String).join(' ')));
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
  api.chats = [];
});

/** Lets every request but the held chats come back and render. */
async function settle() {
  let quiet = 0;
  for (let i = 0; i < 200 && quiet < 2; i++) {
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    quiet = api.inflight === 0 ? quiet + 1 : 0;
  }
}

/** A fresh copy of the panel's modules (the Workbench's stores included) for each test. */
async function loadPanel() {
  vi.resetModules();
  const App: ComponentType = (await import('../ui/src/App')).App;
  const store = await import('../ui/src/pages/workbench-store');
  return { App, store };
}

async function mount(App: ComponentType, route: string) {
  errors = [];
  localStorage.clear();
  localStorage.setItem('zerog.prefs.v1', JSON.stringify({ language: 'en', languageFollowsSystem: false, theme: 'dark', motion: 'off', density: 'comfortable' }));
  history.replaceState(null, '', `/#/${route}`);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement(App)));
  await settle();
}

/** Goes to another page as the sidebar does (App renders `<main key={route.page}>`: the page remounts). */
async function go(route: string) {
  await act(async () => {
    history.replaceState(null, '', `/#/${route}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await settle();
}

const $ = <T extends Element = HTMLElement>(selector: string) => host!.querySelector<T>(selector);
const composer = () => $<HTMLTextAreaElement>('.wb-chat .wb-composer__area')!;
const sendButton = () => $<HTMLButtonElement>('.wb-chat .wb-composer__foot .btn--primary')!;
const turns = () => [...host!.querySelectorAll('.wb-msg:not(.wb-msg--pending) .wb-msg__body')].map((el) => el.textContent);
const waiting = () => $('.wb-msg--pending') !== null;
const errorToasts = () => host!.querySelectorAll('.toast--bad').length;

/** Types into a React-controlled text box. */
async function type(el: HTMLTextAreaElement, text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function send(text: string) {
  await type(composer(), text);
  await act(async () => sendButton().click());
}

describe('the Model Workbench', () => {
  it('keeps the chat when the user goes to another page and comes back', async () => {
    const { App } = await loadPanel();
    await mount(App, 'workbench');
    expect($<HTMLSelectElement>('#wb-target-select')!.value, 'the default provider is picked').toBe('provider:p1');

    await send('What is 2 + 2?');
    expect(api.chats).toHaveLength(1);
    expect(api.chats[0]!.body).toMatchObject({ providerId: 'p1', messages: [{ role: 'user', content: 'What is 2 + 2?' }] });
    await act(async () => api.chats[0]!.reply({ text: '4' }));
    await settle();
    expect(turns()).toEqual(['What is 2 + 2?', '4']);
    await type(composer(), 'And 3 + 3?');

    await go('updates');
    expect($('.wb-messages'), 'the Workbench is gone').toBeNull();
    await go('workbench');
    expect(turns()).toEqual(['What is 2 + 2?', '4']);
    expect(composer().value, 'the unsent draft too').toBe('And 3 + 3?');
    expect($<HTMLSelectElement>('#wb-target-select')!.value).toBe('provider:p1');
    expect(errors).toEqual([]);
  });

  it('a message sent while a reply is on its way aborts that request', async () => {
    const { App } = await loadPanel();
    await mount(App, 'workbench');
    await send('first');
    expect(waiting()).toBe(true);
    expect(sendButton().disabled, 'nothing new to send yet').toBe(true);

    await type(composer(), 'second');
    expect(sendButton().disabled, 'a new message can be sent').toBe(false);
    // Ctrl+Enter, as the placeholder says.
    await act(async () => composer().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })));
    expect(api.chats).toHaveLength(2);
    expect(api.chats[0]!.signal?.aborted, 'the first request is aborted').toBe(true);
    expect(api.chats[1]!.signal?.aborted).toBe(false);
    expect(api.chats[1]!.body.messages, 'the first message goes along as context').toEqual([
      { role: 'user', content: 'first' },
      { role: 'user', content: 'second' },
    ]);
    await settle();
    expect(waiting(), 'still waiting for the second reply').toBe(true);

    await act(async () => api.chats[1]!.reply({ text: 'Both answered' }));
    await settle();
    expect(turns()).toEqual(['first', 'second', 'Both answered']);
    expect(waiting()).toBe(false);
    expect(errorToasts(), 'the aborted request reports nothing').toBe(0);
    expect(errors).toEqual([]);
  });

  it('aborts a reply on its way when the page goes away, and keeps the message', async () => {
    const { App, store } = await loadPanel();
    await mount(App, 'workbench');
    await send('Still there?');
    expect(waiting()).toBe(true);

    await go('updates');
    expect(api.chats[0]!.signal?.aborted).toBe(true);
    expect(store.chatStore.get().busy, 'the chat is not left busy').toBe(false);
    await go('workbench');
    expect(turns()).toEqual(['Still there?']);
    expect(waiting()).toBe(false);
    expect(errorToasts()).toBe(0);

    // Closing the whole panel does the same.
    await send('Once more');
    await act(async () => root!.unmount());
    root = null;
    expect(api.chats[1]!.signal?.aborted).toBe(true);
    await settle();
    expect(store.chatStore.get()).toMatchObject({ busy: false, turns: [{ content: 'Still there?' }, { content: 'Once more' }] });
    expect(errors).toEqual([]);
  });

  it("a run's header is a button that opens and closes the run's output", async () => {
    const { App } = await loadPanel();
    await mount(App, 'workbench');
    const toggles = [...host!.querySelectorAll<HTMLButtonElement>('.wb-run__main')];
    expect(toggles.map((b) => [b.tagName, b.type])).toEqual([
      ['BUTTON', 'button'],
      ['BUTTON', 'button'],
    ]);
    const toggle = toggles[0]!;
    expect(toggle.querySelector('button'), "the run's own buttons are beside it, not in it").toBeNull();
    const out = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(out.textContent).toBe(fx.subagents.runs[0]!.output);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(out.hidden).toBe(true);
    await act(async () => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(out.hidden).toBe(false);
    await act(async () => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(out.hidden).toBe(true);
    expect(errors).toEqual([]);
  });
});
