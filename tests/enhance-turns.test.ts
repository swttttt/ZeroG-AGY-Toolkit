// @vitest-environment happy-dom
// Turn labels on Antigravity's "Worked for" rows: matched to ZeroG's turn summaries by the first
// 40 characters of each user message, even when a message is a pasted log of megabytes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import { createFormat } from '../src/native/enhance/format';
import type { EnhanceApi } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeFeed } from '../src/shared/api';
import { SESSION_ID } from './helpers';

const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
const api = () => g.__zerogEnhance!;
const wait = (ms = 260) => new Promise((r) => setTimeout(r, ms));

const LOG = `Traceback   (most recent call last):\n${'    at frame '.repeat(5)}${'x'.repeat(1_000_000)}`;
const key = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 40);
const turn = (index: number, text: string, edits: number) => ({ index, key: key(text), step: index * 3, endStep: index * 3 + 2, steps: 2, tools: { edit: edits }, errors: 0 });

beforeEach(() => {
  g[ENHANCE_BINDING] = () => {};
  history.pushState({}, '', `/c/${SESSION_ID}`);
  const message = (text: string) => `<div data-testid="user-message"><div data-testid="user-message-content">${text}</div></div>`;
  const worked = (s: string) => `<div data-testid="worked-for-collapsible"><span>${s}</span></div>`;
  document.body.innerHTML = `<main><div data-testid="autoscroll-viewport">
    ${message('Fix the login bug')}${worked('Worked for 1m')}${worked('Worked for 2m')}
    ${message('')}${worked('Worked for 3m')}
    ${message('Now add tests')}${worked('Worked for 4m')}
  </div></main>`;
  // A pasted log as the second message: set as text, too long for the markup above.
  document.querySelectorAll('[data-testid="user-message-content"]')[1]!.textContent = LOG;
});
afterEach(() => {
  g.__zerogEnhance?.dispose();
  delete g[ENHANCE_BINDING];
  document.body.innerHTML = '';
});

describe('turn labels', () => {
  it('go on the first "Worked for" row of each turn, a megabyte-long message included', async () => {
    (0, eval)(enhanceSource(enhanceConfig({ ...DEFAULT_SETTINGS, language: 'en' }, 't', 'win32')!));
    const summaries = [turn(0, 'Fix the login bug', 1), turn(1, LOG, 2), turn(2, 'Now add tests', 3)];
    api().feed({ at: 'x', quota: null, rows: {}, groups: {}, conversation: { id: SESSION_ID, title: 'T', state: 'idle', stepCount: 9, turns: 3, marks: { starred: false, pinned: false }, summaries } } as unknown as NativeFeed);
    await wait();
    const rows = [...document.querySelectorAll('[data-testid="worked-for-collapsible"]')];
    const label = (i: number) => rows[i]!.querySelector('[data-zg="turn"]')?.textContent ?? null;
    expect(label(0)).toContain('1');
    // One label per turn: the second row of the first turn has none.
    expect(label(1)).toBeNull();
    expect(label(2)).toContain('2');
    expect(label(3)).toContain('3');
    expect(api().stats().errors).toBe(0);
  });

  it('read only the head of each message, and follow a message whose text changes in place', async () => {
    // Where the page reads an element's whole text.
    let proto: object | null = Object.getPrototypeOf(document.createElement('div'));
    while (proto && !Object.getOwnPropertyDescriptor(proto, 'textContent')) proto = Object.getPrototypeOf(proto);
    const whole = Object.getOwnPropertyDescriptor(proto!, 'textContent')!;
    let read = 0;
    Object.defineProperty(proto!, 'textContent', {
      ...whole,
      get(this: Element) {
        if (this.matches?.('[data-testid="user-message-content"]')) read++;
        return whole.get!.call(this);
      },
    });
    try {
      const contents = document.querySelectorAll('[data-testid="user-message-content"]');
      // The key runs across several text nodes and the whitespace between them.
      contents[0]!.innerHTML = '<b>Fix</b>   the\n  login <i>bug</i>';
      (0, eval)(enhanceSource(enhanceConfig({ ...DEFAULT_SETTINGS, language: 'en' }, 't', 'win32')!));
      const feed = (summaries: unknown[], at: string) =>
        api().feed({ at, quota: null, rows: {}, groups: {}, conversation: { id: SESSION_ID, title: 'T', state: 'idle', stepCount: 9, turns: 3, marks: { starred: false, pinned: false }, summaries } } as unknown as NativeFeed);
      feed([turn(0, 'Fix the login bug', 1), turn(1, LOG, 2), turn(2, 'Now add tests', 3)], 'x');
      await wait();
      const label = (i: number) => document.querySelectorAll('[data-testid="worked-for-collapsible"]')[i]!.querySelector('[data-zg="turn"]')?.textContent ?? null;
      expect(label(0)).toContain('1');
      expect(label(2)).toContain('2');
      expect(label(3)).toContain('3');
      // Antigravity puts new text into the same element: the next pass keys it by that.
      (contents[2]!.firstChild as Text).data = 'Now add the integration tests';
      feed([turn(0, 'Fix the login bug', 1), turn(1, LOG, 2), turn(2, 'Now add the integration tests', 7)], 'y');
      await wait();
      expect(label(3)).toContain('7');
      expect(read).toBe(0);
      expect(api().stats().errors).toBe(0);
    } finally {
      Object.defineProperty(proto!, 'textContent', whole);
    }
  });
});

describe('number and date formats', () => {
  it('are made once per language and options, and again when the language changes', () => {
    let lang = 'en';
    const f = createFormat(() => ({ lang, strings: {} }));
    expect(f.nf({ maximumFractionDigits: 0 })).toBe(f.nf({ maximumFractionDigits: 0 }));
    expect(f.df({ weekday: 'short' })).toBe(f.df({ weekday: 'short' }));
    expect(f.nf({ maximumFractionDigits: 1 })).not.toBe(f.nf({ maximumFractionDigits: 0 }));
    expect(f.num(1234567)).toBe('1,234,567');
    const before = f.nf({ maximumFractionDigits: 0 });
    lang = 'de';
    expect(f.nf({ maximumFractionDigits: 0 })).not.toBe(before);
    expect(f.num(1234567)).toBe('1.234.567');
  });
});
