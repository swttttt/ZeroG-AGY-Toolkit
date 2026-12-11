// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Locale } from '../src/shared/api';
import { messages as de } from '../ui/src/i18n/locales/de';
import { messages as en } from '../ui/src/i18n/locales/en';
import { messages as fr } from '../ui/src/i18n/locales/fr';
import { zhCN } from '../ui/src/i18n/locales/zh-CN';
import * as fx from './ui-fixtures';

/*
 * The panel's language when a dictionary does not load (ui/src/i18n): the last dictionary that
 * loaded stays; with none, English (the fallback language, src/shared/locale.ts) rather than the
 * built-in Chinese; and the dictionary is asked for again when the panel shows again or the
 * service answers again, a limited number of times. Each test loads fresh modules against a fake
 * sidecar; the clock is moved by hand.
 */

type I18nMod = typeof import('../ui/src/i18n');
type ResourceMod = typeof import('../ui/src/lib/resource');

const DICTS: Record<string, unknown> = { en, de, fr };
/** Languages whose file the fake service does not serve. */
let broken = new Set<string>();
/** Every request, in order. */
let requests: string[] = [];

async function sidecarFetch(url: string): Promise<Response> {
  requests.push(url);
  await Promise.resolve();
  const locale = /^\.\/locales\/([\w-]+)\.json$/.exec(url)?.[1];
  if (locale) return broken.has(locale) || !DICTS[locale] ? new Response('Not found', { status: 404 }) : Response.json(DICTS[locale]);
  if (url === '/api/meta') return Response.json(fx.meta(true));
  return Response.json({ error: 'not found', code: 'not_found' }, { status: 404 });
}

let i18n: I18nMod;
let resource: ResourceMod;
let root: Root | null = null;
let host: HTMLElement | null = null;
let shown: { locale: Locale; title: string } | null = null;
let now = 0;

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (window as unknown as { sidecar: unknown }).sidecar = { fetch: sidecarFetch };
});

afterAll(() => {
  delete (window as unknown as { sidecar?: unknown }).sidecar;
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  now = Date.UTC(2026, 11, 1);
  vi.setSystemTime(now);
  broken = new Set();
  requests = [];
  shown = null;
  setVisible(true);
  vi.resetModules();
  i18n = await import('../ui/src/i18n');
  resource = await import('../ui/src/lib/resource');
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

function Probe() {
  const { locale, t } = i18n.useI18n();
  shown = { locale, title: t('nav.dashboard') };
  return null;
}

/** Lets requests come back and React render. */
async function settle() {
  for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function render(locale: Locale) {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  await act(async () => root!.render(createElement(i18n.I18nProvider, { locale, children: createElement(Probe) })));
  await settle();
}

function later(ms: number) {
  now += ms;
  vi.setSystemTime(now);
}

const asked = (locale: string) => requests.filter((u) => u === `./locales/${locale}.json`).length;

describe('a dictionary that does not load', () => {
  it('shows English, not Chinese, when nothing else has loaded', async () => {
    broken.add('fr');
    await render('fr');
    expect(shown).toEqual({ locale: 'en', title: en.nav.dashboard });
    expect(document.documentElement.lang).toBe('en');
  });

  it('keeps the dictionary it shows when the next one fails', async () => {
    broken.add('fr');
    await render('de');
    expect(shown).toEqual({ locale: 'de', title: de.nav.dashboard });
    await render('fr');
    expect(shown).toEqual({ locale: 'de', title: de.nav.dashboard });
    expect(asked('en'), 'German stays: no need for English').toBe(0);
  });

  it('keeps Chinese when the user had chosen it', async () => {
    broken.add('fr');
    await render('zh-CN');
    await render('fr');
    expect(shown).toEqual({ locale: 'zh-CN', title: zhCN.nav.dashboard });
  });

  it('shows the built-in table only when English does not load either', async () => {
    broken = new Set(['fr', 'en']);
    await render('fr');
    expect(shown).toEqual({ locale: 'zh-CN', title: zhCN.nav.dashboard });
  });
});

describe('asking again', () => {
  it('when the panel shows again and when the service answers again, not sooner than the gap', async () => {
    broken = new Set(['fr', 'en']);
    await render('fr');
    expect(asked('fr')).toBe(1);

    // Hidden and shown again at once: too soon after the last try.
    setVisible(false);
    setVisible(true);
    await settle();
    expect(asked('fr')).toBe(1);

    later(i18n.LOCALE_RETRY_GAP_MS);
    setVisible(false);
    await settle();
    expect(asked('fr'), 'not while hidden').toBe(1);
    setVisible(true);
    await settle();
    expect(asked('fr')).toBe(2);

    // The service is back with the file: the next answer to the sidebar's poll brings it.
    broken.delete('fr');
    later(i18n.LOCALE_RETRY_GAP_MS);
    await act(async () => resource.invalidate('/api/meta'));
    await settle();
    expect(asked('fr')).toBe(3);
    expect(shown).toEqual({ locale: 'fr', title: fr.nav.dashboard });
    expect(document.documentElement.lang).toBe('fr');

    // Loaded: no more asking.
    later(i18n.LOCALE_RETRY_GAP_MS);
    setVisible(true);
    await act(async () => resource.invalidate('/api/meta'));
    await settle();
    expect(asked('fr')).toBe(3);
  });

  it(`stops after a few tries, until the language changes`, async () => {
    broken = new Set(['fr', 'en']);
    await render('fr');
    for (let i = 0; i < 12; i++) {
      later(i18n.LOCALE_RETRY_GAP_MS);
      setVisible(true);
      await act(async () => resource.invalidate('/api/meta'));
      await settle();
    }
    expect(asked('fr')).toBe(1 + i18n.LOCALE_RETRIES);
    await render('de');
    expect(shown).toEqual({ locale: 'de', title: de.nav.dashboard });
  });
});
