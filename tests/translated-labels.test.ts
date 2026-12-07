// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runtimeSource } from '../src/native/bridge';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import type { EnhanceApi } from '../src/native/enhance-runtime';
import { translationFor } from '../src/native/i18n';
import type { NativeRuntimeApi } from '../src/native/runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { Locale, NativeFeed } from '../src/shared/api';
import { SESSION_ID } from './helpers';

// The window components recognise some of Antigravity's own labels by their text. With
// Antigravity's interface translated by ZeroG, the page shows the translation: they must
// still find "Thought for 4s" and the conversation search box in every language.

const wait = (ms = 260) => new Promise((r) => setTimeout(r, ms));
const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi; __zerogNative?: NativeRuntimeApi };
let sent: Array<{ id?: number; op: string; args?: Record<string, unknown> }> = [];

const PAGE = `
<div data-testid="conversation-view"><div data-testid="autoscroll-viewport">
  <div><button id="think-btn" aria-expanded="false">Thought for 4s</button></div>
  <details id="think-open" open><summary>Thought for 5s</summary><p>We should inspect the socket timeout and retry behavior in proxy.ts carefully.</p></details>
</div></div>
<div role="dialog"><input id="search" type="text" placeholder="Search conversations"></div>
<div style="position:relative"><div data-testid="agent-input-box"><div contenteditable="true"></div></div></div>`;

const FEED: NativeFeed = { at: '2026-12-07T02:00:00.000Z', quota: null, rows: {}, groups: {}, conversation: null };

beforeEach(() => {
  sent = [];
  g[ENHANCE_BINDING] = (raw: string) => {
    const msg = JSON.parse(raw) as { id?: number; op: string; args?: Record<string, unknown> };
    sent.push(msg);
    if (msg.op === 'aiTranslate' && msg.id) g.__zerogEnhance?.reply(msg.id, true, { translated: 'translated thinking' });
    else if (msg.op === 'palette' && msg.id) g.__zerogEnhance?.reply(msg.id, true, { hits: [] });
  };
  history.pushState({}, '', `/c/${SESSION_ID}`);
  document.body.innerHTML = PAGE;
});

afterEach(() => {
  g.__zerogEnhance?.dispose();
  g.__zerogNative?.dispose();
  delete g[ENHANCE_BINDING];
  document.body.innerHTML = '';
});

function start(lang: Locale): void {
  const translate = translationFor(lang);
  expect(translate).not.toBeNull();
  (0, eval)(runtimeSource({ version: 't', translate }));
  const cfg = enhanceConfig(
    {
      ...DEFAULT_SETTINGS,
      language: lang,
      nativeUi: { ...DEFAULT_SETTINGS.nativeUi, autoExpandThinking: true, palette: true },
      ai: {
        ...DEFAULT_SETTINGS.ai,
        defaultProviderId: 'p1',
        translateThinking: true,
        providers: [{ id: 'p1', name: 'OAI', protocol: 'openai', baseUrl: '', apiKey: 'sk-1', model: 'gpt-4o-mini', enabled: true }],
      },
    },
    't',
    'win32',
  )!;
  (0, eval)(enhanceSource(cfg));
  g.__zerogEnhance!.feed(FEED);
}

describe('window components with Antigravity translated by ZeroG', () => {
  it.each<Locale>(['zh-CN', 'zh-TW', 'ja', 'ko', 'de', 'es'])('%s: finds thinking blocks and the conversation search box', async (lang) => {
    const thinkBtn = document.getElementById('think-btn')!;
    let thinkClicks = 0;
    thinkBtn.addEventListener('click', () => {
      thinkClicks++;
      thinkBtn.setAttribute('aria-expanded', 'true');
    });
    start(lang);
    await wait();

    // The page reads in the user's language…
    expect(thinkBtn.textContent).not.toMatch(/^Thought/);
    expect(document.querySelector('#think-open summary')!.textContent).not.toMatch(/^Thought/);
    const search = document.getElementById('search') as HTMLInputElement;
    expect(search.placeholder).not.toBe('Search conversations');

    // …and the components still recognise Antigravity's labels.
    expect(thinkClicks).toBe(1);
    expect(sent.some((m) => m.op === 'aiTranslate' && m.args?.kind === 'thinking')).toBe(true);
    expect(document.querySelector('#think-open [data-zg="think-tr"]')).not.toBeNull();

    search.value = 'timeout';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await wait();
    expect(sent.some((m) => m.op === 'palette' && m.args?.q === 'timeout')).toBe(true);
  });

  it('reads the page as it is when the translation runtime is not there', async () => {
    const thinkBtn = document.getElementById('think-btn')!;
    let thinkClicks = 0;
    thinkBtn.addEventListener('click', () => thinkClicks++);
    const cfg = enhanceConfig({ ...DEFAULT_SETTINGS, language: 'en', nativeUi: { ...DEFAULT_SETTINGS.nativeUi, autoExpandThinking: true } }, 't', 'win32')!;
    (0, eval)(enhanceSource(cfg));
    g.__zerogEnhance!.feed(FEED);
    await wait();
    expect(g.__zerogNative).toBeUndefined();
    expect(thinkClicks).toBe(1);
  });
});
