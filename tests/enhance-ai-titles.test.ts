// @vitest-environment happy-dom
// AI-translated conversation titles in Antigravity's sidebar. React owns the title's text node and
// writes a rename into that very node: the translation has to live in it, not in a new one.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import type { EnhanceApi } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeFeed } from '../src/shared/api';

const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
const api = () => g.__zerogEnhance!;
const wait = (ms = 260) => new Promise((r) => setTimeout(r, ms));
const ID = '22222222-3333-4444-8555-666666666666';
const asked: string[] = [];

const config = enhanceConfig(
  {
    ...DEFAULT_SETTINGS,
    language: 'zh-CN',
    ai: {
      defaultProviderId: 'p1',
      translateThinking: false,
      translateTitles: true,
      tabComplete: false,
      promptEnhance: false,
      providers: [{ id: 'p1', name: 'OAI', protocol: 'openai', baseUrl: '', apiKey: 'sk-1', model: 'm', enabled: true }],
    },
  },
  't',
  'win32',
)!;

beforeEach(() => {
  asked.length = 0;
  g[ENHANCE_BINDING] = (raw: string) => {
    const msg = JSON.parse(raw) as { id?: number; op: string; args?: { text?: string } };
    if (msg.op !== 'aiTranslate' || !msg.id) return;
    asked.push(msg.args?.text ?? '');
    const zh: Record<string, string> = { 'Fix Network Timeout Bug': '修复网络超时缺陷', 'Refactor The Login Flow': '重构登录流程' };
    api().reply(msg.id, true, { translated: zh[msg.args?.text ?? ''] ?? '' });
  };
  document.body.innerHTML = `<aside><div data-testid="conversation-row-sidebar" data-cascade-id="${ID}"><a class="absolute inset-0"></a><span class="truncate" id="t">Fix Network Timeout Bug</span></div></aside>`;
});
afterEach(() => {
  g.__zerogEnhance?.dispose();
  delete g[ENHANCE_BINDING];
  document.body.innerHTML = '';
});

describe('a translated sidebar title', () => {
  it('goes into the text node React keeps, follows a rename, and comes back exactly on dispose', async () => {
    const span = document.getElementById('t')!;
    const node = span.firstChild as Text;
    (0, eval)(enhanceSource(config));
    api().feed({ at: '2026-12-06T02:00:00.000Z', quota: null, rows: {}, groups: {}, conversation: null } as unknown as NativeFeed);
    await wait();
    // Same node, new text: React's handle on it still works.
    expect(span.firstChild).toBe(node);
    expect(span.childNodes).toHaveLength(1);
    expect(node.nodeValue).toBe('修复网络超时缺陷');
    expect(span.getAttribute('data-zg-title-orig')).toBe('Fix Network Timeout Bug');
    expect(span.title).toBe('Fix Network Timeout Bug');
    // React renames the conversation in its own node: that is the new original, translated in turn.
    node.nodeValue = 'Refactor The Login Flow';
    span.parentElement!.appendChild(document.createElement('i'));
    await wait();
    expect(asked).toEqual(['Fix Network Timeout Bug', 'Refactor The Login Flow']);
    expect(span.firstChild).toBe(node);
    expect(node.nodeValue).toBe('重构登录流程');
    expect(span.getAttribute('data-zg-title-orig')).toBe('Refactor The Login Flow');
    expect(span.title).toBe('Refactor The Login Flow');
    api().dispose();
    expect(span.firstChild).toBe(node);
    expect(node.nodeValue).toBe('Refactor The Login Flow');
    expect(span.hasAttribute('data-zg-title-orig')).toBe(false);
    // The hover title was ZeroG's: it goes too.
    expect(span.hasAttribute('title')).toBe(false);
  });

  it('does not ask again on every pass when the translation fails or comes back empty', async () => {
    const answers: Array<[boolean, unknown]> = [
      [false, 'no_provider'],
      [true, { translated: '' }],
    ];
    for (const [ok, result] of answers) {
      asked.length = 0;
      g[ENHANCE_BINDING] = (raw: string) => {
        const msg = JSON.parse(raw) as { id?: number; op: string; args?: { text?: string } };
        if (msg.op !== 'aiTranslate' || !msg.id) return;
        asked.push(msg.args?.text ?? '');
        api().reply(msg.id, ok, result);
      };
      (0, eval)(enhanceSource(config));
      // The sidebar pass runs on every feed (every 2 s while something runs).
      for (let i = 0; i < 4; i++) {
        api().feed({ at: `2026-12-06T02:00:0${i}.000Z`, quota: null, rows: {}, groups: {}, conversation: null } as unknown as NativeFeed);
        await wait();
      }
      expect(asked).toEqual(['Fix Network Timeout Bug']);
      expect(document.getElementById('t')!.textContent).toBe('Fix Network Timeout Bug');
      api().dispose();
    }
  });

  it('keeps a hover title Antigravity set itself, and leaves a title with more than text in it alone', async () => {
    const span = document.getElementById('t')!;
    span.title = 'Antigravity tip';
    document.querySelector('aside')!.insertAdjacentHTML(
      'beforeend',
      `<div data-testid="conversation-row-sidebar" data-cascade-id="33333333-3333-4444-8555-666666666666"><span class="truncate" id="mixed">Fix Network <b>Timeout</b> Bug</span></div>`,
    );
    (0, eval)(enhanceSource(config));
    api().feed({ at: '2026-12-06T02:00:00.000Z', quota: null, rows: {}, groups: {}, conversation: null } as unknown as NativeFeed);
    await wait();
    expect(span.textContent).toBe('修复网络超时缺陷');
    expect(span.title).toBe('Antigravity tip');
    expect(document.getElementById('mixed')!.innerHTML).toBe('Fix Network <b>Timeout</b> Bug');
    api().dispose();
    expect(span.textContent).toBe('Fix Network Timeout Bug');
    expect(span.title).toBe('Antigravity tip');
  });
});
