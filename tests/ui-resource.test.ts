// @vitest-environment happy-dom
import { act, createElement, Fragment, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentsResponse, IndexStatus } from '../src/shared/api';
import type { Resource } from '../ui/src/lib/resource';

/*
 * The panel's shared fetch cache (ui/src/lib/resource.ts): one request and one poll timer per
 * endpoint however many components show it, a refresh after a change that never brings back
 * what the server said before the change, old data marked as such when a refresh fails, no
 * render for a poll that changed nothing, and entries nothing shows dropped after a while.
 * Each test loads a fresh copy of the module against a fake sidecar, with fake timers.
 */

type Mod = typeof import('../ui/src/lib/resource');

interface Call {
  url: string;
  reply: (body: unknown, status?: number) => void;
  /** Answers with this text as it is, not as JSON. */
  replyText: (text: string, status?: number) => void;
}

/** Requests the fake sidecar received; each waits until the test (or `auto`) answers it. */
let calls: Call[] = [];
/** Answers every request at once with this, when set. */
let auto: ((url: string) => { body: unknown; status?: number }) | null = null;

function fakeResponse(body: unknown, status = 200, text = JSON.stringify(body)): Response {
  return { ok: status < 400, status, text: () => Promise.resolve(text), headers: new Headers() } as unknown as Response;
}

function sidecarFetch(url: string): Promise<Response> {
  return new Promise((resolve) => {
    const call: Call = { url, reply: (body, status) => resolve(fakeResponse(body, status)), replyText: (text, status) => resolve(fakeResponse(undefined, status, text)) };
    calls.push(call);
    if (auto) {
      const r = auto(url);
      call.reply(r.body, r.status);
    }
  });
}

let mod: Mod;
let root: Root | null = null;
let host: HTMLElement | null = null;

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (window as unknown as { sidecar: unknown }).sidecar = { fetch: sidecarFetch };
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  calls = [];
  auto = null;
  setVisible(true);
  vi.resetModules();
  mod = await import('../ui/src/lib/resource');
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  vi.useRealTimers();
});

function setVisible(visible: boolean) {
  Object.defineProperty(document, 'visibilityState', { value: visible ? 'visible' : 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Lets replies come back and React render, then moves the clock on by `ms`. */
async function flush(ms = 0) {
  await act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
    if (ms) await vi.advanceTimersByTimeAsync(ms);
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
}

interface Seen {
  renders: number;
  res?: Resource<unknown>;
}

/** A component that shows one resource; `read` lists the fields it reads while rendering. */
function probe(key: string | null, opts: Parameters<Mod['useResource']>[1], seen: Seen, read: (keyof Resource<unknown>)[] = ['data']) {
  return function Probe() {
    const res = mod.useResource<unknown>(key, opts);
    seen.renders++;
    seen.res = res;
    for (const f of read) void res[f];
    return null;
  };
}

async function mount(...components: (() => null)[]) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement(Fragment, null, ...components.map((c, i) => createElement(c, { key: i })))));
}

const answered = () => calls.filter((c) => c.url === '/api/x').length;

describe('polling', () => {
  it('runs one timer per endpoint, at the shortest interval any subscriber asked for', async () => {
    let n = 0;
    auto = () => ({ body: { n: n++ } });
    const a: Seen = { renders: 0 };
    const b: Seen = { renders: 0 };
    await mount(probe('/api/x', { pollMs: 15_000 }, a), probe('/api/x', { pollMs: 10_000 }, b));
    await flush();
    expect(answered(), 'both mount: one request').toBe(1);
    for (let i = 0; i < 6; i++) await flush(10_000);
    // Two separate timers (every 10 s and every 15 s) would have made 1 + 6 + 4.
    expect(answered()).toBe(7);
    expect(a.res!.data).toEqual(b.res!.data);
  });

  it('counts from the last reply: a refresh in between moves the next poll back', async () => {
    auto = () => ({ body: { ok: true } });
    const a: Seen = { renders: 0 };
    await mount(probe('/api/x', { pollMs: 10_000 }, a));
    await flush();
    expect(answered()).toBe(1);
    await flush(6_000);
    await act(async () => void (await a.res!.reload()));
    expect(answered()).toBe(2);
    await flush(5_000); // 11 s after the start, 5 s after the refresh
    expect(answered(), 'data 5 s old is fresh enough').toBe(2);
    await flush(5_000);
    expect(answered()).toBe(3);
  });

  it('pauses while the panel is hidden and catches up when it shows again', async () => {
    auto = () => ({ body: { ok: true } });
    await mount(probe('/api/x', { pollMs: 10_000 }, { renders: 0 }));
    await flush();
    setVisible(false);
    await flush(60_000);
    expect(answered()).toBe(1);
    setVisible(true);
    await flush(1);
    expect(answered(), 'overdue: loads at once').toBe(2);
    await flush(9_000);
    expect(answered(), 'then on the usual beat').toBe(2);
    await flush(1_000);
    expect(answered()).toBe(3);
  });

  it('a poll interval can depend on the data (fast while something runs)', async () => {
    let running = true;
    auto = () => ({ body: { running } });
    await mount(probe('/api/x', { pollMs: (d) => ((d as { running?: boolean } | undefined)?.running ? 2_000 : 30_000) }, { renders: 0 }));
    await flush();
    await flush(2_000);
    await flush(2_000);
    expect(answered()).toBe(3);
    running = false;
    await flush(2_000);
    expect(answered()).toBe(4);
    await flush(20_000);
    expect(answered(), 'idle: every 30 s').toBe(4);
    await flush(10_000);
    expect(answered()).toBe(5);
  });
});

describe('rendering', () => {
  it('a poll that brings back the same reply keeps the data object and renders nothing', async () => {
    auto = () => ({ body: { same: [1, 2, 3] } });
    const a: Seen = { renders: 0 };
    await mount(probe('/api/x', { pollMs: 10_000 }, a, ['data', 'loading', 'error', 'stale']));
    await flush();
    const first = a.res!.data;
    const renders = a.renders;
    for (let i = 0; i < 3; i++) await flush(10_000);
    expect(answered()).toBe(4);
    expect(a.res!.data).toBe(first);
    expect(a.renders, 'no render for an unchanged poll').toBe(renders);
  });

  it('a component showing the time of the last reply renders once per poll, not twice', async () => {
    let n = 0;
    auto = () => ({ body: { n: n++ } });
    const a: Seen = { renders: 0 };
    await mount(probe('/api/x', { pollMs: 10_000 }, a, ['data', 'updatedAt', 'refreshing']));
    await flush();
    const renders = a.renders;
    await flush(10_000);
    await flush(10_000);
    expect(answered()).toBe(3);
    // StrictMode is off here, so one render per change.
    expect(a.renders - renders).toBe(2);
  });

  it('keeps showing the previous key’s data while the next one loads (keepPrevious)', async () => {
    const a: Seen = { renders: 0 };
    let setKey: (k: string) => void = () => {};
    function Search() {
      const [key, set] = useState('/api/x?q=ab');
      setKey = set;
      const res = mod.useResource<{ q: string }>(key, { keepPrevious: true });
      a.res = res as Resource<unknown>;
      void res.data;
      void res.loading;
      return null;
    }
    await mount(Search);
    calls[0]!.reply({ q: 'ab' });
    await flush();
    await act(async () => setKey('/api/x?q=abc'));
    expect(a.res!.data).toEqual({ q: 'ab' });
    expect(a.res!.loading, 'no skeleton while the next results load').toBe(false);
    calls[1]!.reply({ q: 'abc' });
    await flush();
    expect(a.res!.data).toEqual({ q: 'abc' });
  });
});

describe('refresh after a change', () => {
  it('fetches again when asked while a request from before the change is in flight', async () => {
    const a: Seen = { renders: 0 };
    await mount(probe('/api/x', {}, a));
    expect(calls.length).toBe(1);
    // The user stars a conversation while the list is loading; the change is saved, then:
    mod.invalidate('/api/x');
    expect(calls.length, 'waits for the request in flight').toBe(1);
    calls[0]!.reply({ starred: false }); // left before the change
    await flush();
    expect(calls.length, 'a second request, after the first settled').toBe(2);
    calls[1]!.reply({ starred: true });
    await flush();
    expect(a.res!.data).toEqual({ starred: true });
  });

  it('reload() resolves only once the data from after the call is in', async () => {
    const a: Seen = { renders: 0 };
    await mount(probe('/api/x', {}, a));
    let done = false;
    const p = a.res!.reload().then(() => (done = true));
    calls[0]!.reply({ v: 'old' });
    await flush();
    expect(done).toBe(false);
    calls[1]!.reply({ v: 'new' });
    await act(async () => void (await p));
    expect(done).toBe(true);
    expect(a.res!.data).toEqual({ v: 'new' });
  });

  it('a reply from before a primed value never replaces it', async () => {
    const a: Seen = { renders: 0 };
    await mount(probe('/api/x', {}, a));
    await act(async () => mod.primeResource('/api/x', { phase: 'downloading' }));
    calls[0]!.reply({ phase: 'idle' });
    await flush();
    expect(a.res!.data).toEqual({ phase: 'downloading' });
  });
});

describe('failed refresh', () => {
  it('keeps the old data, marks it stale and keeps the time it came back', async () => {
    const a: Seen = { renders: 0 };
    await mount(probe('/api/x', { pollMs: 10_000 }, a, ['data', 'stale', 'updatedAt', 'error']));
    calls[0]!.reply({ v: 1 });
    await flush();
    const at = a.res!.updatedAt;
    expect(at).toBeGreaterThan(0);
    expect(a.res!.stale).toBe(false);
    await flush(10_000);
    calls[1]!.reply({ error: 'boom', code: 'http' }, 500);
    await flush();
    expect(a.res!.data).toEqual({ v: 1 });
    expect(a.res!.error?.status).toBe(500);
    expect(a.res!.stale).toBe(true);
    expect(a.res!.updatedAt, 'not "updated just now"').toBe(at);
    await flush(10_000);
    calls[2]!.reply({ v: 2 });
    await flush();
    expect(a.res!.stale).toBe(false);
    expect(a.res!.updatedAt).toBeGreaterThan(at);
  });

  it('a failed first load is an error, not stale data', async () => {
    const a: Seen = { renders: 0 };
    await mount(probe('/api/x', {}, a, ['data', 'stale', 'error', 'loading']));
    calls[0]!.reply({ error: 'boom' }, 500);
    await flush();
    expect(a.res!.error).toBeDefined();
    expect(a.res!.stale).toBe(false);
    expect(a.res!.loading).toBe(false);
  });

  // Something in between (a proxy, a login page) answering 200 with a page of its own: the page
  // waiting for the data shows the failure and a retry instead of its placeholder for good.
  it('a 200 reply that is not JSON is an error, not a load that never ends', async () => {
    const a: Seen = { renders: 0 };
    await mount(probe('/api/x?q=secret', {}, a, ['data', 'error', 'loading']));
    calls[0]!.replyText('<!doctype html><title>Sign in</title>');
    await flush();
    expect(a.res!.loading).toBe(false);
    expect(a.res!.data).toBeUndefined();
    expect(a.res!.error).toMatchObject({ status: 200, code: 'bad_reply' });
    expect(a.res!.error!.message).toBe('The reply to /api/x is not JSON (HTTP 200)');
    // An empty success (nothing to say) is still no data rather than an error.
    const { request } = await import('../ui/src/lib/api');
    const empty = request('/api/empty');
    calls.at(-1)!.replyText('');
    await expect(empty).resolves.toBeUndefined();
  });
});

describe('cache size', () => {
  it('drops entries nothing has shown for five minutes', async () => {
    auto = (url) => ({ body: { url } });
    function Switch({ keyName }: { keyName: string }) {
      void mod.useResource(keyName).data;
      return null;
    }
    host = document.createElement('div');
    root = createRoot(host);
    await act(async () => root!.render(createElement(Switch, { keyName: '/api/a' })));
    await flush();
    await act(async () => root!.render(createElement(Switch, { keyName: '/api/b' })));
    await flush();
    expect(mod.cachedKeys().sort()).toEqual(['/api/a', '/api/b']);
    await flush(6 * 60_000);
    await act(async () => root!.render(createElement(Switch, { keyName: '/api/c' })));
    await flush();
    expect(mod.cachedKeys().sort(), '/api/a unwatched for 6 min; /api/b only just left').toEqual(['/api/b', '/api/c']);
  });

  it('keeps at most 40 unwatched entries, the most recent ones', async () => {
    auto = (url) => ({ body: { url } });
    for (let i = 0; i < 60; i++) {
      mod.primeResource(`/api/search?q=${i}`, { i });
      await flush(10);
    }
    await mount(probe('/api/x', {}, { renders: 0 }));
    await flush();
    const keys = mod.cachedKeys();
    expect(keys).toContain('/api/x');
    expect(keys.filter((k) => k.startsWith('/api/search')).length).toBe(40);
    expect(keys).toContain('/api/search?q=59');
    expect(keys).not.toContain('/api/search?q=0');
  });

  it('a change to something nothing shows drops the copy instead of fetching it', async () => {
    mod.primeResource('/api/y', { v: 1 });
    mod.invalidate('/api/y');
    expect(mod.cachedKeys()).not.toContain('/api/y');
    expect(calls.length).toBe(0);
  });
});

describe('search index catch-up', () => {
  // The explorer's GETs leave the index alone; the panel asks with a POST when a reply shows it behind.
  it('asks when the index is behind, at most once in 15 seconds', async () => {
    auto = () => ({ body: {} });
    const { catchUpIndex, indexBehind } = await import('../ui/src/lib/search-index');
    const behind: IndexStatus = { enabled: true, sessions: 3, indexed: 1, stale: 0, building: false, bytes: 0 };
    expect(indexBehind(behind)).toBe(true);
    expect(indexBehind({ ...behind, indexed: 3, stale: 1 })).toBe(true);
    for (const current of [{ ...behind, indexed: 3 }, { ...behind, building: true }, { ...behind, enabled: false }, undefined]) expect(indexBehind(current)).toBe(false);
    expect(catchUpIndex({ ...behind, indexed: 3 }, 1_000_000)).toBe(false);
    expect(catchUpIndex(behind, 1_000_000)).toBe(true);
    expect(catchUpIndex(behind, 1_005_000)).toBe(false);
    expect(catchUpIndex(behind, 1_016_000)).toBe(true);
    await flush();
    expect(calls.map((c) => c.url)).toEqual(['/api/explorer/index', '/api/explorer/index']);
  });
});

describe('task notices', () => {
  it('poll fast only while a task runs or waits', async () => {
    const { tasksActive } = await import('../ui/src/lib/task-notices');
    const base = { agents: [], background: [] } as unknown as AgentsResponse;
    expect(tasksActive(base)).toBe(false);
    expect(tasksActive({ ...base, agents: [{ id: 'a', state: 'waiting' }] } as unknown as AgentsResponse)).toBe(true);
    expect(tasksActive({ ...base, agents: [{ id: 'a', state: 'idle' }] } as unknown as AgentsResponse)).toBe(false);
    expect(tasksActive({ ...base, background: [{ id: 'b', state: 'running' }] } as unknown as AgentsResponse)).toBe(true);
    expect(tasksActive({ ...base, background: [{ id: 'b', state: 'done' }] } as unknown as AgentsResponse)).toBe(false);
  });
});
