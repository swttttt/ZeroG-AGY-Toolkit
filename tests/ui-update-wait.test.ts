// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UpdateStatus } from '../src/shared/update';
import * as fx from './ui-fixtures';

/*
 * The panel following ZeroG's restarts: one shared wait for the service to come back however
 * many parts of the panel wait (ui/src/lib/update.ts), slow while the panel is hidden; and the
 * notice card's guard (ui/src/shell/UpdateWatcher.tsx) that loads a panel older than the service
 * afresh once per version and tab, never in a loop. Each test loads fresh modules against a fake
 * sidecar.
 */

type UpdateMod = typeof import('../ui/src/lib/update');

/** What /api/meta does: answer as the old or the new version, or not at all (restarting). */
let service: 'old' | 'down' | 'new' = 'old';
let status: UpdateStatus = fx.update;
let requests: string[] = [];
let reload: ReturnType<typeof vi.fn>;

const OLD = '1.0.0';
const NEW = '1.1.0';

async function sidecarFetch(url: string): Promise<Response> {
  requests.push(url);
  await Promise.resolve();
  if (url === '/api/meta') {
    if (service === 'down') throw new TypeError('Failed to fetch');
    return Response.json({ ...fx.meta(true), version: service === 'new' ? NEW : OLD });
  }
  if (url === '/api/update') return Response.json(status);
  return Response.json({ error: 'not found', code: 'not_found' }, { status: 404 });
}

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (window as unknown as { sidecar: unknown }).sidecar = { fetch: sidecarFetch };
});

afterAll(() => {
  delete (window as unknown as { sidecar?: unknown }).sidecar;
  vi.restoreAllMocks();
});

beforeEach(() => {
  service = 'old';
  status = fx.update;
  requests = [];
  reload = vi.fn();
  vi.spyOn(window.location, 'reload').mockImplementation(reload as () => void);
  window.__ZEROG_MCP_APP__ = undefined;
  sessionStorage.clear();
  setVisible(true);
  vi.resetModules();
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

const metaAsks = () => requests.filter((u) => u === '/api/meta').length;

describe('waiting for a restart', () => {
  let mod: UpdateMod;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    mod = await import('../ui/src/lib/update');
  });

  /** Lets replies come back, then moves the clock on by `ms`. */
  async function flush(ms = 0) {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    if (ms) await vi.advanceTimersByTimeAsync(ms);
    for (let i = 0; i < 10; i++) await Promise.resolve();
  }

  it('asks once a second however many wait', async () => {
    let live = true;
    void mod.waitForRestart(NEW);
    void mod.waitForRestart(NEW, 15 * 60_000, () => !live);
    await flush(1200);
    expect(metaAsks()).toBe(1);
    await flush(10 * mod.RESTART_POLL_MS);
    // Two loops of their own would have asked twice as often.
    expect(metaAsks()).toBe(11);
    live = false;
  });

  it('asks rarely while the panel is hidden, and at once when it shows again', async () => {
    void mod.waitForRestart(NEW, 15 * 60_000);
    await flush(1200);
    expect(metaAsks()).toBe(1);
    setVisible(false);
    await flush(mod.RESTART_POLL_MS); // the pause already under way ends on time
    expect(metaAsks()).toBe(2);
    await flush(3 * mod.RESTART_POLL_HIDDEN_MS);
    expect(metaAsks()).toBe(5);
    await flush(mod.RESTART_POLL_HIDDEN_MS / 2);
    expect(metaAsks()).toBe(5);
    setVisible(true);
    await flush();
    expect(metaAsks()).toBe(6);
    await flush(mod.RESTART_POLL_MS);
    expect(metaAsks()).toBe(7);
  });

  it('reloads the panel once the new version answers, and every wait ends', async () => {
    const a = mod.waitForRestart(NEW);
    const b = mod.waitForRestart(NEW, 15 * 60_000);
    await flush(1200);
    await flush(mod.RESTART_POLL_MS);
    expect(reload, 'the old version still answers').not.toHaveBeenCalled();
    service = 'down';
    await flush(mod.RESTART_POLL_MS);
    expect(reload).not.toHaveBeenCalled();
    service = 'new';
    await flush(mod.RESTART_POLL_MS);
    expect(reload).toHaveBeenCalledTimes(1);
    await expect(a).resolves.toBe(true);
    await expect(b).resolves.toBe(true);
    const asked = metaAsks();
    await flush(10 * mod.RESTART_POLL_MS);
    expect(metaAsks(), 'nothing left to wait for').toBe(asked);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('with no version to wait for, the service has to go away and answer again', async () => {
    const back = mod.waitForRestart(null);
    await flush(1200);
    await flush(3 * mod.RESTART_POLL_MS);
    expect(reload, 'answering all along is not a restart').not.toHaveBeenCalled();
    service = 'down';
    await flush(mod.RESTART_POLL_MS);
    service = 'old';
    await flush(mod.RESTART_POLL_MS);
    expect(reload).toHaveBeenCalledTimes(1);
    await expect(back).resolves.toBe(true);
  });

  it('a wait that is called off or runs out ends false, and the asking stops with the last one', async () => {
    let live = true;
    const stopped = mod.waitForRestart(NEW, 15 * 60_000, () => !live);
    const short = mod.waitForRestart(NEW, 5_000);
    await flush(1200);
    live = false;
    await flush(mod.RESTART_POLL_MS);
    await expect(stopped).resolves.toBe(false);
    await flush(5_000);
    await expect(short).resolves.toBe(false);
    const asked = metaAsks();
    await flush(10 * mod.RESTART_POLL_MS);
    expect(metaAsks()).toBe(asked);
    // A later wait starts the asking again.
    const again = mod.waitForRestart(NEW);
    await flush(1200);
    expect(metaAsks()).toBe(asked + 1);
    service = 'new';
    await flush(mod.RESTART_POLL_MS);
    await expect(again).resolves.toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('inside the MCP app it does not reload, and ends only the waits that are over', async () => {
    window.__ZEROG_MCP_APP__ = true;
    const forNew = mod.waitForRestart(NEW);
    let other: boolean | undefined;
    void mod.waitForRestart('2.0.0', 5_000).then((v) => (other = v));
    service = 'new';
    await flush(1200);
    await expect(forNew).resolves.toBe(true);
    expect(other).toBeUndefined();
    await flush(5_000);
    expect(other).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('a panel older than the service', () => {
  /** The version the panel was built as (vite.config.ts `define`). */
  const PANEL = fx.VERSION;

  async function showWatcher(current: string) {
    status = { ...fx.update, current, available: null, rollbackTo: null };
    const { UpdateWatcher } = await import('../ui/src/shell/UpdateWatcher');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement(UpdateWatcher)));
    for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
  }

  async function closeWatcher() {
    await act(async () => root?.unmount());
    root = null;
    host?.remove();
    host = null;
    vi.resetModules();
  }

  it('loads afresh once per version, never again in the same tab', async () => {
    await showWatcher('9.0.0');
    expect(reload).toHaveBeenCalledTimes(1);
    // The page that loaded is still this old panel (the service did not switch it): no second reload.
    await closeWatcher();
    await showWatcher('9.0.0');
    expect(reload).toHaveBeenCalledTimes(1);
    // A version newer still: once more, and again only once.
    await closeWatcher();
    await showWatcher('9.0.1');
    expect(reload).toHaveBeenCalledTimes(2);
    await closeWatcher();
    await showWatcher('9.0.1');
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never for the version it was built as, a development version or inside the MCP app', async () => {
    await showWatcher(PANEL);
    await closeWatcher();
    await showWatcher('9.0.0-dev');
    await closeWatcher();
    window.__ZEROG_MCP_APP__ = true;
    await showWatcher('9.0.0');
    expect(reload).not.toHaveBeenCalled();
  });

  it('never when it cannot remember having done so (no session storage)', async () => {
    // As in a sandboxed frame: touching the storage at all throws.
    const own = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('The document is sandboxed', 'SecurityError');
      },
    });
    try {
      await showWatcher('9.0.0');
      expect(reload).not.toHaveBeenCalled();
    } finally {
      if (own) Object.defineProperty(window, 'sessionStorage', own);
      else delete (window as unknown as { sessionStorage?: Storage }).sessionStorage;
    }
    expect(() => sessionStorage.getItem('x')).not.toThrow();
  });
});
