import { EventEmitter } from 'node:events';
import { Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { enhanceConfig } from '../src/native/enhance';
import { nativeEnhance, type EnhanceApi } from '../src/native/enhance-runtime';
import { AiHelperService, callProvider, maskApiKey, testProvider } from '../src/server/ai-client';
import { ExternalSubagentManager, findBinary } from '../src/server/external-agent';
import { createLogger } from '../src/server/logger';
import { DEFAULT_SETTINGS, exportSettings } from '../src/server/store/settings';
import type { AiProviderConfig, NativeFeed } from '../src/shared/api';

const wait = (ms = 220) => new Promise((r) => setTimeout(r, ms));

describe('M6: multi-protocol LLM client (OpenAI, OpenAI Responses, Anthropic, Gemini)', () => {
  it('masks API keys safely and sends native wire payloads for all 4 protocols', async () => {
    expect(maskApiKey('sk-ant-1234567890')).toBe('sk-a•••7890');
    expect(maskApiKey('short')).toBe('••••');
    expect(maskApiKey('')).toBe('');

    const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      calls.push({ url: u, headers, body });

      if (u.endsWith('/chat/completions')) {
        return new Response(JSON.stringify({ model: 'gpt-4o-mini', choices: [{ message: { content: 'hello-openai' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 });
      }
      if (u.endsWith('/responses')) {
        return new Response(JSON.stringify({ model: 'gpt-4.1-mini', output_text: 'hello-responses', usage: { input_tokens: 12, output_tokens: 6 } }), { status: 200 });
      }
      if (u.endsWith('/v1/messages')) {
        return new Response(JSON.stringify({ model: 'claude-3-5-haiku', content: [{ type: 'text', text: 'hello-claude' }], usage: { input_tokens: 11, output_tokens: 4 } }), { status: 200 });
      }
      if (u.includes(':generateContent')) {
        return new Response(JSON.stringify({ modelVersion: 'gemini-2.5-flash', candidates: [{ content: { parts: [{ text: 'hello-gemini' }] } }] }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;

    const pOpenAI: AiProviderConfig = { id: 'p1', name: 'OAI', protocol: 'openai', baseUrl: '', apiKey: 'sk-test1', model: 'gpt-4o-mini', enabled: true };
    const pResp: AiProviderConfig = { id: 'p2', name: 'Resp', protocol: 'openai-responses', baseUrl: '', apiKey: 'sk-test2', model: 'gpt-4.1-mini', enabled: true };
    const pAnth: AiProviderConfig = { id: 'p3', name: 'Anth', protocol: 'anthropic', baseUrl: '', apiKey: 'sk-ant-test3', model: 'claude-3-5-haiku', enabled: true };
    const pGem: AiProviderConfig = { id: 'p4', name: 'Gem', protocol: 'gemini', baseUrl: '', apiKey: 'AIzaTestKey1234567890', model: 'gemini-2.5-flash', enabled: true };

    expect((await callProvider(pOpenAI, { prompt: 'hi', fetchFn: mockFetch })).text).toBe('hello-openai');
    expect((await callProvider(pResp, { prompt: 'hi', fetchFn: mockFetch })).text).toBe('hello-responses');
    expect((await callProvider(pAnth, { prompt: 'hi', fetchFn: mockFetch })).text).toBe('hello-claude');
    expect((await callProvider(pGem, { prompt: 'hi', fetchFn: mockFetch })).text).toBe('hello-gemini');

    // Gemini API key must travel in x-goog-api-key header, NEVER in URL query string
    expect(calls[3]!.url).not.toContain('AIzaTestKey');
    expect(calls[3]!.headers['x-goog-api-key']).toBe('AIzaTestKey1234567890');
    expect(calls[2]!.headers['x-api-key']).toBe('sk-ant-test3');

    const ping = await testProvider(pOpenAI, mockFetch);
    expect(ping.ok).toBe(true);
    expect(ping.reply).toBe('hello-openai');
  });

  it('caches translations, strips repeated draft prefixes in Tab completion, and excludes AI keys from exported settings', async () => {
    let hitCount = 0;
    const mockFetch = (async (_u: string | URL, init?: RequestInit) => {
      hitCount++;
      const body = JSON.parse(String(init?.body ?? '{}')) as { messages: Array<{ content: string }> };
      const sys = body.messages[0]!.content;
      if (sys.includes('autocomplete')) {
        return new Response(JSON.stringify({ choices: [{ message: { content: 'Refactor the login handler to use async/await.' } }] }), { status: 200 });
      }
      if (sys.includes('prompt engineer')) {
        return new Response(JSON.stringify({ choices: [{ message: { content: '1. Audit auth.ts\n2. Add tests' } }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: '修复登录卡顿问题' } }] }), { status: 200 });
    }) as unknown as typeof fetch;

    const p: AiProviderConfig = { id: 'p1', name: 'OAI', protocol: 'openai', baseUrl: '', apiKey: 'sk-1234567890', model: 'gpt-4o-mini', enabled: true };
    const ai = new AiHelperService(mockFetch);

    const t1 = await ai.translate(p, { text: 'Fix login freeze issue', targetLang: 'zh-CN', kind: 'title' });
    const t2 = await ai.translate(p, { text: 'Fix login freeze issue', targetLang: 'zh-CN', kind: 'title' });
    expect(t1).toEqual({ translated: '修复登录卡顿问题', cached: false });
    expect(t2).toEqual({ translated: '修复登录卡顿问题', cached: true });
    expect(hitCount).toBe(1);

    const comp = await ai.complete(p, { draft: 'Refactor the login handler', lang: 'en' });
    expect(comp.completion).toBe(' to use async/await.');

    const enh = await ai.enhancePrompt(p, { draft: 'fix auth', lang: 'en' });
    expect(enh.enhanced).toContain('Audit auth.ts');

    const exported = exportSettings({ ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai, providers: [p] } }, '0.5.0');
    expect('ai' in exported.settings).toBe(false);
  });
});

describe('M6: external subagents (Codex CLI, Claude Code CLI & custom provider)', () => {
  it('detects local codex/claude binaries and runs CLI & custom-provider subagent delegations', async () => {
    const log = createLogger('error');
    const existing = new Set(['/usr/local/bin/codex', '/opt/homebrew/bin/claude']);
    expect(findBinary('codex', { PATH: '/usr/local/bin' }, 'darwin', '/home/u', (p) => existing.has(p))).toBe('/usr/local/bin/codex');
    expect(findBinary('claude', { PATH: '' }, 'darwin', '/home/u', (p) => existing.has(p))).toBe('/opt/homebrew/bin/claude');
    expect(findBinary('codex', { APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32', 'C:\\Users\\u', (p) => p === 'C:\\Users\\u\\AppData\\Roaming\\npm\\codex.cmd')).toBe(
      'C:\\Users\\u\\AppData\\Roaming\\npm\\codex.cmd',
    );

    const spawned: Array<{ file: string; args: string[] }> = [];
    const fakeSpawn = ((file: string, args: string[]) => {
      spawned.push({ file, args });
      const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; kill: () => void };
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => {};
      setTimeout(() => {
        child.stdout.emit('data', Buffer.from(`Done from ${file}`));
        child.emit('close', 0);
      }, 10);
      return child;
    }) as unknown as typeof import('node:child_process').spawn;

    const mgr = new ExternalSubagentManager({
      log,
      platform: 'darwin',
      env: { PATH: '/usr/local/bin:/opt/homebrew/bin' },
      exists: (p) => existing.has(p),
      spawnFn: fakeSpawn,
      fetchFn: (async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Provider solution' } }] }), { status: 200 })) as unknown as typeof fetch,
    });

    expect(mgr.detect()).toEqual({
      codex: { available: true, path: '/usr/local/bin/codex' },
      claude: { available: true, path: '/opt/homebrew/bin/claude' },
    });

    const rCodex = await mgr.run({ target: 'codex', prompt: 'Audit tests' });
    expect(rCodex).toMatchObject({ target: 'codex', status: 'done', output: 'Done from /usr/local/bin/codex' });
    // The task goes in on stdin, not on the command line.
    expect(spawned[0]!.args).toEqual(['exec', '--skip-git-repo-check', '-']);

    const rClaude = await mgr.run({ target: 'claude', prompt: 'Explain diff' });
    expect(rClaude).toMatchObject({ target: 'claude', status: 'done', output: 'Done from /opt/homebrew/bin/claude' });
    expect(spawned[1]!.args).toEqual(['-p', '--output-format', 'text']);

    const rProv = await mgr.run({
      target: 'provider',
      prompt: 'Draft SQL',
      provider: { id: 'p1', name: 'OAI', protocol: 'openai', baseUrl: '', apiKey: 'sk-1', model: 'gpt-4o-mini', enabled: true },
    });
    expect(rProv).toMatchObject({ target: 'provider', status: 'done', output: 'Provider solution' });
    expect(mgr.list()).toHaveLength(3);
  });
});

describe('M6: in-window thinking translation, title translation, Tab prediction & prompt boost', () => {
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    Element: globalThis.Element,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    Event: globalThis.Event,
    KeyboardEvent: globalThis.KeyboardEvent,
    getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    innerWidth: (globalThis as Record<string, unknown>).innerWidth,
    innerHeight: (globalThis as Record<string, unknown>).innerHeight,
  };
  let win: Window | null = null;

  afterEach(() => {
    const g = globalThis as unknown as { __zerogEnhance?: EnhanceApi; __zerogSend?: unknown };
    g.__zerogEnhance?.dispose();
    delete g.__zerogEnhance;
    delete g.__zerogSend;
    win?.close();
    win = null;
    Object.assign(globalThis, prev);
  });

  it('translates thinking blocks & sidebar titles, shows Tab ghost completion, and opens AI prompt boost', async () => {
    const CID = '11111111-2222-4333-8444-555555555555';
    win = new Window({ url: `https://antigravity.local/c/${CID}` });
    win.document.body.innerHTML = `
      <aside>
        <div data-testid="conversation-row-sidebar" data-cascade-id="${CID}"><div><span id="row-title" class="truncate">Fix Network Timeout Bug</span></div></div>
      </aside>
      <div data-testid="autoscroll-viewport">
        <details open><summary>Thought for 5s</summary><p>We should inspect the socket timeout and retry behavior in proxy.ts carefully.</p></details>
      </div>
      <div style="position:relative">
        <div data-testid="agent-input-box">
          <div id="composer" contenteditable="true"></div>
          <div style="display:flex"><button data-testid="model-selector-trigger" aria-label="Gemini">Gemini</button></div>
        </div>
      </div>
    `;
    Object.assign(globalThis, {
      window: win,
      document: win.document,
      location: win.location,
      MutationObserver: win.MutationObserver,
      Element: win.Element,
      HTMLElement: win.HTMLElement,
      Node: win.Node,
      Event: win.Event,
      KeyboardEvent: win.KeyboardEvent,
      getComputedStyle: win.getComputedStyle.bind(win),
      requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
      innerWidth: 1280,
      innerHeight: 800,
    });

    (globalThis as unknown as Record<string, unknown>).__zerogSend = (raw: string) => {
      const msg = JSON.parse(raw) as { id?: number; op: string; args?: Record<string, unknown> };
      const api = (globalThis as unknown as { __zerogEnhance: EnhanceApi }).__zerogEnhance;
      if (msg.op === 'aiTranslate' && msg.id) {
        api.reply(msg.id, true, { translated: msg.args?.kind === 'title' ? '修复网络超时缺陷' : '我们应仔细检查 proxy.ts 中的超时重试逻辑。', cached: false });
      } else if (msg.op === 'aiComplete' && msg.id) {
        api.reply(msg.id, true, { completion: '并补充单元测试' });
      } else if (msg.op === 'aiEnhancePrompt' && msg.id) {
        api.reply(msg.id, true, { enhanced: '请排查超时问题并补充完整单测。' });
      }
    };

    const cfg = enhanceConfig(
      {
        ...DEFAULT_SETTINGS,
        language: 'zh-CN',
        ai: {
          defaultProviderId: 'p1',
          translateThinking: true,
          translateTitles: true,
          tabComplete: true,
          promptEnhance: true,
          providers: [{ id: 'p1', name: 'OAI', protocol: 'openai', baseUrl: '', apiKey: 'sk-1', model: 'gpt-4o-mini', enabled: true }],
        },
      },
      '0.5.0',
      'darwin',
    )!;
    nativeEnhance(cfg);
    const api = (globalThis as unknown as { __zerogEnhance: EnhanceApi }).__zerogEnhance;
    const feed: NativeFeed = { at: new Date().toISOString(), quota: null, rows: {}, groups: {}, conversation: null };
    api.feed(feed);
    await wait(260);

    // 1. Thinking block translated inline
    expect(document.querySelector('[data-zg="think-tr"]')?.textContent).toContain('检查 proxy.ts');

    // 2. Sidebar English title translated to Chinese with original preserved
    const titleEl = document.getElementById('row-title')!;
    expect(titleEl.textContent).toBe('修复网络超时缺陷');
    expect(titleEl.getAttribute('data-zg-title-orig')).toBe('Fix Network Timeout Bug');

    // 3. Input box Tab ghost-text prediction
    const ed = document.getElementById('composer')!;
    ed.innerText = '帮我修复代理超时问题';
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(650);
    const ghost = document.querySelector('[data-zg="ghost"]');
    expect(ghost?.textContent).toContain('并补充单元测试');

    // 4. AI prompt boost chip opens preview popover
    const boostBtn = document.querySelector('[data-zg-chip="enhance-prompt"]') as HTMLButtonElement;
    expect(boostBtn).not.toBeNull();
    boostBtn.click();
    await wait(60);
    expect(document.querySelector('.zg-pop')?.textContent).toContain('请排查超时问题并补充完整单测。');

    // 5. Dispose restores original sidebar title cleanly
    api.dispose();
    expect(titleEl.textContent).toBe('Fix Network Timeout Bug');
  });
});
