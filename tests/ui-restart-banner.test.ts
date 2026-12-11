// @vitest-environment happy-dom
import { act, createElement, type ComponentType, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativeBrief } from '../src/shared/api';
import * as fx from './ui-fixtures';

/*
 * The banner that offers to restart Antigravity in enhanced mode (ui/src/shell/RestartBanner.tsx),
 * on every page of the panel: it polls the brief native status, never the full one whose launch
 * scan starts PowerShell on Windows; every 30 s while ZeroG is not attached to Antigravity's window,
 * every 5 minutes once it is; and nothing at all while the translation is off or after the user
 * closed it. Fresh modules against a fake sidecar, with fake timers.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;

let requests: string[] = [];
let attached = false;
let translate = true;

const brief = (): NativeBrief => {
  const base = fx.nativeBrief('en');
  return attached ? base : { ...base, endpoint: { state: 'missing', port: null, browser: null }, windows: [] };
};

async function sidecarFetch(url: string): Promise<Response> {
  requests.push(url);
  await Promise.resolve();
  if (url === '/api/settings') return Response.json({ ...fx.settings('en'), nativeTranslate: translate });
  if (url === '/api/native/brief') return Response.json(brief());
  if (url === '/api/native') return Response.json(fx.native('en'));
  return Response.json({ error: 'not found', code: 'not_found' }, { status: 404 });
}

const asked = (url: string) => requests.filter((u) => u === url).length;

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (window as unknown as { sidecar: unknown }).sidecar = { fetch: sidecarFetch };
});

afterAll(() => {
  delete (window as unknown as { sidecar?: unknown }).sidecar;
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  requests = [];
  attached = false;
  translate = true;
  sessionStorage.clear();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  vi.resetModules();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  vi.useRealTimers();
});

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount() {
  // As the panel remembers it from its last run, so the first render already knows the setting.
  localStorage.setItem('zerog.prefs.v1', JSON.stringify({ ...fx.settings('en'), nativeTranslate: translate }));
  const { PrefsProvider } = (await import('../ui/src/lib/prefs')) as { PrefsProvider: ComponentType<{ onError: (m: string) => void; children: ReactNode }> };
  const { RestartBanner } = (await import('../ui/src/shell/RestartBanner')) as { RestartBanner: ComponentType };
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement(PrefsProvider, { onError: () => {}, children: createElement(RestartBanner) })));
  await pass(0);
}

const banner = () => host!.querySelector('.restart-banner');

describe('restart banner', () => {
  it('polls the brief status every 30 s while Antigravity is not attached, never the launch scan', async () => {
    await mount();
    expect(banner()).not.toBeNull();
    expect(asked('/api/native/brief')).toBe(1);
    await pass(30 * SECOND);
    expect(asked('/api/native/brief')).toBe(2);
    await pass(30 * SECOND);
    expect(asked('/api/native/brief')).toBe(3);
    expect(asked('/api/native'), 'the full status lists the shortcuts with PowerShell').toBe(0);
  });

  it('looks only every 5 minutes once Antigravity is attached, and hides', async () => {
    await mount();
    expect(banner()).not.toBeNull();
    attached = true;
    await pass(30 * SECOND);
    expect(asked('/api/native/brief')).toBe(2);
    expect(banner()).toBeNull();
    await pass(4 * MINUTE + 59 * SECOND);
    expect(asked('/api/native/brief'), 'nothing more while attached').toBe(2);
    await pass(SECOND);
    expect(asked('/api/native/brief')).toBe(3);
  });

  it('asks for nothing while the translation is off', async () => {
    translate = false;
    await mount();
    await pass(2 * MINUTE);
    expect(asked('/api/native/brief')).toBe(0);
    expect(banner()).toBeNull();
  });

  it('stops polling for the rest of the session once the user closes it', async () => {
    await mount();
    const buttons = host!.querySelectorAll<HTMLButtonElement>('.restart-banner button');
    await act(async () => buttons[buttons.length - 1]!.click());
    expect(banner()).toBeNull();
    expect(sessionStorage.getItem('zerog.restartBanner.dismissed')).toBe('1');
    await pass(2 * MINUTE);
    expect(asked('/api/native/brief')).toBe(1);
  });
});
