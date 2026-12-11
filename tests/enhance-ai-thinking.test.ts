// @vitest-environment happy-dom
// AI translation of the thinking blocks in Antigravity's conversation. A block is translated once its
// text is final (its turn is over, or it has stood still for a second), a few requests at a time,
// and a text already translated is never asked for again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import type { EnhanceApi } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeFeed } from '../src/shared/api';
import { SESSION_ID } from './helpers';

const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
const api = () => g.__zerogEnhance!;
const wait = (ms = 260) => new Promise((r) => setTimeout(r, ms));

/** The texts the window asked to have translated, in order, with their request ids. */
let asked: Array<{ id: number; text: string }> = [];
/** How a request is answered: [ok, data], or null to hold it (answered later with api().reply). */
let answer: (text: string) => [boolean, unknown] | null = () => null;
const tr = (text: string) => `译文：${text}`;

const config = (over: Partial<typeof DEFAULT_SETTINGS.ai> = {}) =>
  enhanceConfig(
    {
      ...DEFAULT_SETTINGS,
      language: 'zh-CN',
      ai: {
        defaultProviderId: 'p1',
        translateThinking: true,
        translateTitles: false,
        tabComplete: false,
        promptEnhance: false,
        providers: [{ id: 'p1', name: 'OAI', protocol: 'openai', baseUrl: '', apiKey: 'sk-1', model: 'm', enabled: true }],
        ...over,
      },
    },
    't',
    'win32',
  )!;

const IDLE: NativeFeed = { at: '2026-12-11T02:00:00.000Z', quota: null, rows: {}, groups: {}, conversation: null };
/** The open conversation is running. */
const RUNNING: NativeFeed = { ...IDLE, at: '2026-12-11T02:00:01.000Z', rows: { [SESSION_ID]: { state: 'running', steps: 3, background: 0 } } };

const block = (id: string, text: string) => `<details open id="${id}"><summary>Thought for 3s</summary><p>${text}</p></details>`;
const user = (text: string) => `<div data-testid="user-message"><div data-testid="user-message-content">${text}</div></div>`;
const shown = (id: string) => document.querySelector(`#${id} [data-zg="think-tr"] .zg-t`)?.textContent ?? null;
const inject = () => (0, eval)(enhanceSource(config()));

beforeEach(() => {
  asked = [];
  answer = (text) => [true, { translated: tr(text) }];
  g[ENHANCE_BINDING] = (raw: string) => {
    const msg = JSON.parse(raw) as { id?: number; op: string; args?: { text?: string; kind?: string } };
    if (msg.op !== 'aiTranslate' || !msg.id || msg.args?.kind !== 'thinking') return;
    const text = msg.args.text ?? '';
    asked.push({ id: msg.id, text });
    const a = answer(text);
    if (a) api().reply(msg.id, a[0], a[1]);
  };
  history.pushState({}, '', `/c/${SESSION_ID}`);
});
afterEach(() => {
  g.__zerogEnhance?.dispose();
  delete g[ENHANCE_BINDING];
  document.body.innerHTML = '';
});

describe('a thinking block', () => {
  it('is translated once its turn is over, or once it stood still for a second while the turn runs, and again if it grew', async () => {
    const DONE = 'Earlier turn: the cache key must include the locale.';
    const START = 'Now looking at the proxy timeout';
    document.body.innerHTML = `<div data-testid="autoscroll-viewport">${user('First question')}${block('t1', DONE)}${user('Second question')}${block('t2', START)}</div>`;
    const live = document.querySelector('#t2 p')!;
    inject();
    api().feed(RUNNING);
    await wait();
    // The earlier turn is over: translated at once. The running one is not, while it may still be written.
    expect(asked.map((a) => a.text)).toEqual([DONE]);
    expect(shown('t1')).toBe(tr(DONE));
    expect(shown('t2')).toBeNull();
    // It streams on for a while: nothing is sent mid-stream.
    for (let i = 0; i < 6; i++) {
      live.append(` step${i}`);
      await wait(200);
    }
    expect(asked).toHaveLength(1);
    const first = `${START} step0 step1 step2 step3 step4 step5`;
    // A second without a change: translated as it stands.
    await vi.waitFor(() => expect(asked.map((a) => a.text)).toEqual([DONE, first]), { timeout: 3000 });
    expect(shown('t2')).toBe(tr(first));
    // It grew after all: translated again, the earlier translation shown meanwhile.
    live.append(' and the retry logic.');
    await wait(400);
    expect(asked).toHaveLength(2);
    expect(shown('t2')).toBe(tr(first));
    await vi.waitFor(() => expect(asked.map((a) => a.text).at(-1)).toBe(`${first} and the retry logic.`), { timeout: 3000 });
    expect(shown('t2')).toBe(tr(`${first} and the retry logic.`));
    // The run ends: the text is the same, so nothing more is asked.
    api().feed({ ...IDLE, at: '2026-12-11T02:00:09.000Z' });
    await wait();
    expect(asked).toHaveLength(3);
    // Exactly one box per block, after the block's own text.
    expect(document.querySelectorAll('#t2 [data-zg="think-tr"]')).toHaveLength(1);
    expect(document.querySelector('#t2')!.lastElementChild!.getAttribute('data-zg')).toBe('think-tr');
  });

  it('of a turn that ended is translated without waiting', async () => {
    const TEXT = 'Checking the retry behaviour in proxy.ts carefully.';
    document.body.innerHTML = `<div data-testid="autoscroll-viewport">${user('Question')}${block('t1', TEXT)}</div>`;
    inject();
    api().feed(IDLE);
    await wait();
    expect(asked.map((a) => a.text)).toEqual([TEXT]);
    expect(shown('t1')).toBe(tr(TEXT));
  });
});

describe('a long conversation opened', () => {
  it('asks for a few blocks at a time, the rest as answers come in', async () => {
    const texts = Array.from({ length: 10 }, (_, i) => `Thinking number ${i}: weighing the options for the fix.`);
    document.body.innerHTML = `<div data-testid="autoscroll-viewport">${texts.map((t, i) => user(`Q${i}`) + block(`b${i}`, t)).join('')}</div>`;
    answer = () => null;
    inject();
    api().feed(IDLE);
    await wait();
    expect(asked).toHaveLength(3);
    let answered = 0;
    let most = asked.length;
    while (answered < texts.length) {
      await vi.waitFor(() => expect(asked.length).toBeGreaterThan(answered), { timeout: 2000 });
      const next = asked[answered]!;
      api().reply(next.id, true, { translated: tr(next.text) });
      answered++;
      await wait(250);
      most = Math.max(most, asked.length - answered);
      // Never more than three out at a time.
      expect(asked.length - answered).toBeLessThanOrEqual(3);
    }
    expect(most).toBe(3);
    expect(asked.map((a) => a.text).sort()).toEqual([...texts].sort());
    for (let i = 0; i < texts.length; i++) expect(shown(`b${i}`)).toBe(tr(texts[i]!));
  });

  it('asks for the same text once, and not again when a block is built anew', async () => {
    const TEXT = 'The same reasoning shows up in two places here.';
    document.body.innerHTML = `<div data-testid="autoscroll-viewport">${user('Q')}${block('a', TEXT)}${user('Q again')}${block('b', TEXT)}</div>`;
    inject();
    api().feed(IDLE);
    await wait();
    expect(asked).toHaveLength(1);
    expect(shown('a')).toBe(tr(TEXT));
    expect(shown('b')).toBe(tr(TEXT));
    // Antigravity renders the block again (the conversation opened again): known, so no request.
    document.getElementById('b')!.outerHTML = block('b', TEXT);
    await wait();
    expect(asked).toHaveLength(1);
    expect(shown('b')).toBe(tr(TEXT));
  });
});

describe('a translation that fails', () => {
  it('is not asked for again on every pass, and its box goes; a settings change asks again', async () => {
    const TEXT = 'Considering whether the cache should be invalidated.';
    document.body.innerHTML = `<div data-testid="autoscroll-viewport">${user('Q')}${block('t1', TEXT)}</div>`;
    answer = () => [false, 'no_provider'];
    inject();
    for (let i = 0; i < 4; i++) {
      api().feed({ ...IDLE, at: `2026-12-11T02:00:0${i}.000Z` });
      document.querySelector('[data-testid="autoscroll-viewport"]')!.append(document.createElement('div'));
      await wait();
    }
    expect(asked).toHaveLength(1);
    expect(document.querySelector('#t1 [data-zg="think-tr"]')).toBeNull();
    // Fixed (another key, another provider): asked again, and shown.
    answer = (text) => [true, { translated: tr(text) }];
    api().configure(config());
    await wait();
    expect(asked).toHaveLength(2);
    expect(shown('t1')).toBe(tr(TEXT));
  });
});
