// @vitest-environment happy-dom
// Long messages from the in-window components to ZeroG: a pasted file or a long paste is far past
// the 16 KB one binding call may carry, so it goes out in parts and is put back together.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NativeBridge } from '../src/native/bridge';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import { createInbox, MAX_CALL_CHARS, MAX_OPEN_MESSAGES, MAX_PARTED_CHARS, PART_CHARS, PART_PREFIX, PART_TTL_MS, splitMessage } from '../src/native/enhance/wire';
import type { EnhanceApi } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeFeed } from '../src/shared/api';
import { SESSION_ID } from './helpers';

const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const quiet = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;

describe('message parts', () => {
  it('cuts a long message into calls the bridge takes and puts it back exactly', () => {
    // Emoji are surrogate pairs: a cut between the halves would arrive as U+FFFD on the other side.
    const data = JSON.stringify({ id: 7, op: 'paste', args: { text: '日志😀'.repeat(20_000) } });
    const parts = splitMessage(data, 1, 7);
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(MAX_CALL_CHARS);
      expect(part.startsWith(PART_PREFIX)).toBe(true);
      const body = part.slice(part.indexOf('\n') + 1);
      const last = body.charCodeAt(body.length - 1);
      expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
    }
    const inbox = createInbox();
    // Parts may come in any order.
    const shuffled = [...parts].reverse();
    let whole: string | undefined;
    for (const part of shuffled) {
      const got = inbox.take(part, 0);
      expect(got.failed).toEqual([]);
      if (got.message !== undefined) whole = got.message;
    }
    expect(whole).toBe(data);
    expect(inbox.held()).toBe(0);
  });

  it('keeps short messages whole', () => {
    expect(splitMessage('x'.repeat(PART_CHARS), 1)).toHaveLength(1);
  });

  it('turns away more unfinished messages than a window may have, and fails their request', () => {
    const inbox = createInbox();
    const big = 'y'.repeat(PART_CHARS * 2);
    for (let m = 1; m <= MAX_OPEN_MESSAGES; m++) expect(inbox.take(splitMessage(big, m, m)[0]!, 0).failed).toEqual([]);
    const over = inbox.take(splitMessage(big, 99, 42)[0]!, 0);
    expect(over.failed).toEqual([{ request: 42, reason: expect.stringContaining('too many') }]);
  });

  it('gives up a message that stopped arriving and frees what it held', () => {
    const inbox = createInbox();
    const parts = splitMessage('z'.repeat(PART_CHARS * 3), 5, 11);
    inbox.take(parts[0]!, 1000);
    expect(inbox.held()).toBe(PART_CHARS);
    expect(inbox.expire(1000 + PART_TTL_MS - 1)).toEqual([]);
    expect(inbox.expire(1000 + PART_TTL_MS)).toEqual([{ request: 11, reason: expect.stringContaining('stopped') }]);
    expect(inbox.held()).toBe(0);
    // The rest of it, arriving late, never makes a message.
    expect(inbox.take(parts[1]!, 1000 + PART_TTL_MS).message).toBeUndefined();
  });

  it('refuses parts that do not add up', () => {
    const inbox = createInbox();
    expect(inbox.take(`${PART_PREFIX}1:0:1:3\nx`, 0).failed).toEqual([{ request: 3, reason: expect.any(String) }]);
    expect(inbox.take(`${PART_PREFIX}1:5:2:3\nx`, 0).failed).toHaveLength(1);
    expect(inbox.take(`${PART_PREFIX}1:0:2:3\n${'x'.repeat(PART_CHARS + 1)}`, 0).failed).toHaveLength(1);
    expect(inbox.take(`${PART_PREFIX}garbage`, 0)).toEqual({ failed: [] });
    expect(inbox.held()).toBe(0);
  });
});

describe('a long paste from the window', () => {
  const calls: string[] = [];
  beforeEach(() => {
    calls.length = 0;
    g[ENHANCE_BINDING] = (s: string) => calls.push(s);
    history.pushState({}, '', `/c/${SESSION_ID}`);
    document.body.innerHTML = `<main><div data-testid="agent-input-box"><div class="surface-composer"><div contenteditable="true"></div></div></div></main>`;
    (0, eval)(enhanceSource(enhanceConfig({ ...DEFAULT_SETTINGS, language: 'en', nativeUi: { ...DEFAULT_SETTINGS.nativeUi, pasteToFile: true } }, 't', 'win32')!));
    g.__zerogEnhance!.feed({ at: '2026-12-06T02:00:00.000Z', quota: [], rows: {}, groups: {} } as unknown as NativeFeed);
  });
  afterEach(() => {
    g.__zerogEnhance?.dispose();
    delete g[ENHANCE_BINDING];
    document.body.innerHTML = '';
  });
  const paste = (text: string) => {
    const ed = document.querySelector('[contenteditable="true"]') as HTMLElement;
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const ev = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    // The user's own paste: the components take no other (happy-dom has no isTrusted of its own).
    Object.defineProperty(ev, 'isTrusted', { value: true });
    ed.dispatchEvent(ev);
    return ev;
  };

  it('reaches ZeroG whole, in parts no larger than one binding call', () => {
    const text = Array.from({ length: 3000 }, (_, i) => `line ${i} 😀 ${'x'.repeat(30)}`).join('\n');
    expect(paste(text).defaultPrevented).toBe(true);
    const parts = calls.filter((c) => c.startsWith(PART_PREFIX));
    expect(parts.length).toBeGreaterThan(1);
    expect(calls.every((c) => c.length <= MAX_CALL_CHARS)).toBe(true);
    const inbox = createInbox();
    let whole: string | undefined;
    for (const c of parts) whole = inbox.take(c, 0).message ?? whole;
    const msg = JSON.parse(whole!) as { id: number; op: string; args: { id: string; text: string } };
    expect(msg.op).toBe('paste');
    expect(msg.args).toEqual({ id: SESSION_ID, text });
  });

  it('fails at once when the message is past what the bridge takes', async () => {
    const text = 'x'.repeat(MAX_PARTED_CHARS + 10);
    const ed = document.querySelector('[contenteditable="true"]') as HTMLElement;
    ed.addEventListener('paste', (e) => ed.append((e as ClipboardEvent).clipboardData?.getData('text/plain') ?? ''));
    const before = calls.length;
    paste(text);
    // The text goes back into the box first (pasteInto waits 40 ms for the editor), then the toast.
    await wait(150);
    // Nothing went out, the text was pasted as usual and the toast says why.
    expect(calls.length).toBe(before);
    expect(ed.textContent?.length).toBe(text.length);
    expect(document.querySelector('.zg-toast')?.textContent).toContain('Too large to hand to ZeroG');
  });
});

describe('the bridge', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerog-parts-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function fakePage() {
    const sent: Array<{ method: string; params: Record<string, unknown> }> = [];
    const page = {
      id: 'p1',
      origin: 'https://127.0.0.1:4881',
      path: '/',
      session: {
        isOpen: true,
        send: vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
          sent.push({ method, params });
          if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'f1', url: 'https://127.0.0.1:4881/' } } };
          if (method === 'Page.createIsolatedWorld') return { executionContextId: 5 };
          return { result: { value: true } };
        }),
      },
      bindingCtx: 5,
      ctxId: null,
      ctxAsk: null,
      inbox: createInbox(),
      lastFeed: '',
    };
    return { page, sent };
  }

  it('puts a long request back together, answers it, and asks for the world only once', async () => {
    const bridge = new NativeBridge({ version: 't', dataDir: dir, settings: () => DEFAULT_SETTINGS, log: quiet, env: {} });
    const call = vi.fn(async (_op: string, args: Record<string, unknown>) => ({ ok: true, length: (args.text as string).length }));
    bridge.setServices({ call } as never);
    const { page, sent } = fakePage();
    const text = 'å'.repeat(70_000);
    const parts = splitMessage(JSON.stringify({ id: 3, op: 'paste', args: { id: SESSION_ID, text } }), 1, 3);
    const onBinding = (payload: string) => (bridge as unknown as { onBinding(p: unknown, a: unknown): void }).onBinding(page, { name: ENHANCE_BINDING, payload, executionContextId: 5 });
    for (const part of parts) onBinding(part);
    onBinding(JSON.stringify({ id: 4, op: 'paste', args: { text: 'short' } }));
    await wait();
    expect(call).toHaveBeenCalledWith('paste', { id: SESSION_ID, text });
    const replies = sent.filter((s) => s.method === 'Runtime.callFunctionOn');
    expect(replies.map((r) => (r.params.arguments as Array<{ value: unknown }>).map((a) => a.value))).toEqual([
      [3, true, { ok: true, length: 70_000 }],
      [4, true, { ok: true, length: 5 }],
    ]);
    expect(sent.filter((s) => s.method === 'Page.createIsolatedWorld')).toHaveLength(1);
    await bridge.shutdown();
  });

  it('fails a request whose message it turns away, without waiting for its timeout', async () => {
    const bridge = new NativeBridge({ version: 't', dataDir: dir, settings: () => DEFAULT_SETTINGS, log: quiet, env: {} });
    const { page, sent } = fakePage();
    const onBinding = (payload: string) => (bridge as unknown as { onBinding(p: unknown, a: unknown): void }).onBinding(page, { name: ENHANCE_BINDING, payload, executionContextId: 5 });
    const big = 'q'.repeat(PART_CHARS * 2);
    for (let m = 1; m <= MAX_OPEN_MESSAGES + 1; m++) onBinding(splitMessage(big, m, 100 + m)[0]!);
    await wait();
    const replies = sent.filter((s) => s.method === 'Runtime.callFunctionOn').map((r) => (r.params.arguments as Array<{ value: unknown }>).map((a) => a.value));
    expect(replies).toEqual([[100 + MAX_OPEN_MESSAGES + 1, false, expect.stringContaining('too many')]]);
    await bridge.shutdown();
  });
});
