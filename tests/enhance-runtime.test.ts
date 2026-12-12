// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openInWindow } from '../src/native/bridge';
import { ENHANCE_BINDING, enhanceConfig, enhanceSource } from '../src/native/enhance';
import type { EnhanceApi, EnhanceConfig } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { NativeFeed } from '../src/shared/api';
import { SESSION_ID } from './helpers';

const OTHER = '99999999-2222-4333-8444-555555555555';
const wait = (ms = 220) => new Promise((r) => setTimeout(r, ms));
const g = globalThis as unknown as Record<string, unknown> & { __zerogEnhance?: EnhanceApi };
const api = () => g.__zerogEnhance!;
let sent: Array<Record<string, unknown>> = [];

const PAGE = `
<aside>
  <button data-testid="new-conversation-button">New</button>
  <div data-testid="conversation-row-sidebar" data-cascade-id="${OTHER}"><div><span class="truncate">Busy</span></div></div>
  <div data-testid="conversation-row-sidebar" data-cascade-id="${SESSION_ID}"><div><span class="truncate">Report</span></div></div>
</aside>
<main>
  <div data-testid="pane-titlebar-toolbar"><div><button>native</button></div></div>
  <div data-testid="conversation-view"><div data-testid="autoscroll-viewport">
    <div data-testid="user-message"><div data-testid="user-message-content">Fix   the login bug</div></div>
    <div data-testid="worked-for-collapsible"><span>Worked for 2m</span></div>
  </div></div>
  <div style="position:relative"><div data-testid="agent-input-box"><div contenteditable="true"></div><div style="display:flex"><button>+</button><div class="pick"><div><button data-testid="model-selector-trigger" style="display:flex" aria-label="Select model, current: Gemini 3.1 Pro">Gemini 3.1 Pro</button></div></div></div></div></div>
</main>`;

const FEED: NativeFeed = {
  at: '2026-12-06T02:00:00.000Z',
  quota: [{ name: 'Gemini', models: ['Gemini 3.1 Pro'], buckets: [{ window: '5h', remaining: 0.42, resetAt: '2026-12-06T05:00:00.000Z' }] }],
  rows: { [OTHER]: { state: 'running', since: new Date(Date.now() - 65_000).toISOString(), steps: 3, background: 0 } },
  groups: { [SESSION_ID]: { name: 'Ops', color: 2 } },
  conversation: {
    id: SESSION_ID,
    title: 'Report',
    state: 'idle',
    stepCount: 4,
    turns: 1,
    context: { used: 50_000, max: 200_000, utilization: 0.25, severity: 'ok', compactions: 0, source: 'official' },
    tokens: { input: 1200, output: 300, cacheRead: 5000, calls: 2 },
    speed: { tps: 52.5, samples: 5, ttftMs: 820, model: 'Gemini 3.1 Pro' },
    workspace: { path: 'C:/work/proj', name: 'proj' },
    git: { branch: 'main', detached: false, changed: 2, conflicts: 0 },
    marks: { starred: false, pinned: false },
    summaries: [{ index: 0, key: 'Fix the login bug', step: 0, endStep: 5, steps: 5, tools: { command: 2, edit: 1 }, errors: 1, durationMs: 120_000 }],
  },
};

function config(over: Partial<EnhanceConfig> = {}): EnhanceConfig {
  return { ...enhanceConfig({ ...DEFAULT_SETTINGS, language: 'zh-CN' }, 't', 'win32')!, ...over };
}
function inject(cfg: EnhanceConfig): void {
  (0, eval)(enhanceSource(cfg));
}
const zg = (kind: string) => document.querySelectorAll(`[data-zg="${kind}"]`);

beforeEach(() => {
  sent = [];
  g[ENHANCE_BINDING] = (s: string) => sent.push(JSON.parse(s));
  history.pushState({}, '', `/c/${SESSION_ID}`);
  document.body.innerHTML = PAGE;
});

afterEach(() => {
  g.__zerogEnhance?.dispose();
  delete g[ENHANCE_BINDING];
  document.body.innerHTML = '';
});

describe('in-window components', () => {
  it('says hello with the conversation it is on', () => {
    inject(config());
    expect(sent[0]).toMatchObject({ op: 'hello', id: SESSION_ID });
  });

  it('fills missing model quotas in both menus and yields to the 2.40 picker when its own quota arrives', async () => {
    const panel = document.body.appendChild(document.createElement('div'));
    panel.setAttribute('data-testid', 'model-selector-panel');
    panel.innerHTML = `
      <div data-testid="model-selector-effort-group-row" data-model-base="Gemini 3.1 Pro"><span data-testid="model-selector-effort-group">Pro</span></div>
      <div data-testid="model-selector-picker-row" data-model-label="Gemini 3.1 Pro (High)"><span><span data-testid="model-selector-row-label">Pro</span></span></div>`;
    const trigger = document.querySelector('[data-testid="model-selector-trigger"]')!;
    trigger.setAttribute('data-model-label', 'Gemini 3.1 Pro');
    trigger.setAttribute('aria-label', 'Select a different model');
    inject(config());
    api().feed({ ...FEED, quota: [{ name: 'Other', models: ['Gemini'], buckets: [{ window: '5h', remaining: 0.15 }] }, ...FEED.quota!] });
    const tags = () => Array.from(zg('mq'), (node) => node.textContent);
    await vi.waitFor(() => expect(tags()).toEqual(['42%', '42%']));
    expect(zg('input')[0]!.textContent).toContain('42%');
    const picker = panel.lastElementChild!;
    picker.insertAdjacentHTML('beforeend', '<span data-testid="model-selector-picker-quota">41% left</span>');
    await vi.waitFor(() => expect(tags()).toEqual(['42%']));
    expect(picker.textContent).toBe('Pro41% left');
    picker.lastElementChild!.remove();
    await vi.waitFor(() => expect(tags()).toEqual(['42%', '42%']));
    picker.setAttribute('data-model-label', 'Gemini');
    await vi.waitFor(() => expect(tags()).toEqual(['42%', '15%']));
  });

  it('mounts every component from the feed, next to Antigravity’s own elements', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    const input = zg('input')[0]!;
    // Beside the picker in the toolbar's flex row, not under it inside its block wrappers.
    expect(input.previousElementSibling?.className).toBe('pick');
    // Plenty of room, and 上下文 is in the overview panel: no ring here. The quota battery shows its number.
    expect(document.querySelector('[data-zg-chip="context"]')).toBeNull();
    expect(input.textContent).toContain('42%');
    // Footer shows current folder, Git branch when inside a repo, and turn stats.
    const dirChip = zg('footer')[0]!.querySelector('.zg-foot-dir') as HTMLElement;
    expect(dirChip.textContent).toContain('proj');
    expect(dirChip.title).toContain('proj');
    const gitChip = zg('footer')[0]!.querySelector('.zg-foot-git') as HTMLElement;
    expect(gitChip.textContent).toContain('main');
    expect(gitChip.title).toContain('proj');
    // The footer is one short row: folder, branch, then one summary whose card holds the rest.
    const stats = zg('footer')[0]!.querySelector('.zg-foot-stats') as HTMLElement;
    expect(stats.textContent).toBe('4 步 · 1,500 Token');
    expect(zg('footer')[0]!.lastElementChild).toBe(stats);
    expect(input.textContent).not.toContain('tok/s');
    stats.click();
    const card = document.querySelector('.zg-pop')!;
    // Figures in a grid; how each was measured is in its tooltip, not in more text.
    const tile = (label: string) => [...card.querySelectorAll('.zg-tile')].find((e) => e.querySelector('span')!.textContent === label) as HTMLElement;
    expect(tile('输出速度').querySelector('b')!.textContent).toBe('53 tok/s');
    expect(tile('输出速度').title).toBe('最近 5 次中位数');
    expect(tile('执行用时').textContent).toContain('2分钟');
    expect(tile('Token').title).toContain('缓存读取');
    expect(card.querySelector('.zg-pop__more')!.textContent).toBe('查看全部');
    expect(card.querySelector('.zg-note')).toBeNull();
    expect(document.querySelector(`[data-cascade-id="${OTHER}"] [data-zg="row"]`)?.getAttribute('data-state')).toBe('running');
    expect(document.querySelector(`[data-cascade-id="${SESSION_ID}"] [data-zg="group"]`)).not.toBeNull();
    const turn = zg('turn')[0]!;
    expect(turn.textContent).toContain('命令 2');
    expect(turn.textContent).toContain('1 个失败');
    expect(document.querySelector('[data-testid="pane-titlebar-toolbar"] [data-zg="qa"]')).not.toBeNull();
    // Nothing ZeroG adds is translatable or touched by the translation runtime.
    for (const e of document.querySelectorAll('[data-zg]')) expect(e.getAttribute('translate')).toBe('no');
  });

  it('shows the quota as a battery, with a number only once it is worth watching', async () => {
    inject(config());
    api().feed({ ...FEED, quota: [{ ...FEED.quota![0]!, buckets: [{ window: '5h', remaining: 0.97 }] }] });
    await wait();
    const q = document.querySelector('[data-zg-chip="quota"]')!;
    expect(q.querySelector('[data-zg-gauge]')).not.toBeNull();
    expect(q.textContent).toBe('');
    expect(q.getAttribute('aria-label')).toContain('97%');
    api().feed({ ...FEED, at: 'x', quota: [{ ...FEED.quota![0]!, buckets: [{ window: '5h', remaining: 0.12 }] }] });
    await wait();
    const low = document.querySelector('[data-zg-chip="quota"]')!;
    expect(low.textContent).toBe('12%');
    expect(low.getAttribute('data-tone')).toBe('warn');
  });

  it('without the overview section, puts the context ring on the right of the footer and breaks the context down like Claude', async () => {
    // Antigravity's right-hand group: permissions picker, then the send button.
    const footer = document.querySelector('[data-testid="agent-input-box"] > div[style]')!;
    footer.insertAdjacentHTML('beforeend', '<div class="right"><button data-testid="permissions-selector-trigger">Ask</button><button class="send">Send</button></div>');
    inject(config({ features: { ...config().features, overview: false } }));
    const ctx = FEED.conversation!.context!;
    api().feed({
      ...FEED,
      conversation: {
        ...FEED.conversation!,
        context: {
          ...ctx,
          used: 97_720,
          max: 512_000,
          utilization: 0.19,
          compactions: 1,
          at: new Date(Date.now() - 3 * 60_000).toISOString(),
          parts: [
            { type: 'SYSTEM_PROMPT', tokens: 3_314 },
            { type: 'SUBAGENTS', tokens: 2_794 },
            { type: 'SKILLS', tokens: 2_099 },
            { type: 'PLUGINS', tokens: 1_647 },
            { type: 'TOOLS', tokens: 9_646 },
            { type: 'CHAT_MESSAGES', tokens: 78_220 },
            { type: 'MCP_SERVERS', tokens: 0 },
          ],
        },
      },
    });
    await wait();
    const right = zg('input-r')[0]!;
    expect(right.previousElementSibling?.getAttribute('data-testid')).toBe('permissions-selector-trigger');
    expect(right.nextElementSibling?.className).toBe('send');
    expect(zg('input')[0]!.querySelector('[data-zg-chip="context"]')).toBeNull();
    (right.querySelector('[data-zg-chip="context"]') as HTMLElement).click();
    const pop = document.querySelector('.zg-pop')!;
    expect(pop.querySelector('.zg-pop__title')!.textContent).toBe('上下文');
    expect(pop.querySelector('.zg-ctx__sum')!.textContent).toBe('已使用 19%9.77万 / 51.2万');
    // Fixed colours for the main groups, then the rest by size in one neutral; empty groups left out.
    const names = [...pop.querySelectorAll('.zg-parts__name')].map((e) => e.textContent);
    expect(names).toEqual(['消息', '工具', '系统提示词', 'Skills', '子智能体', '插件', '可用空间']);
    const parts = [...pop.querySelectorAll('.zg-stack > i')].map((e) => e.getAttribute('data-part'));
    expect(parts).toEqual(['msg', 'tools', 'sys', 'skills', 'other', 'other', 'free']);
    expect((pop.querySelector('.zg-stack > i') as HTMLElement).style.width).toMatch(/^15\.27/);
    const free = [...pop.querySelectorAll('.zg-parts > *')].slice(-4).map((e) => e.textContent);
    expect(free).toEqual(['', '可用空间', '41.4万', '81%']);
    expect(pop.querySelector('.zg-ctx__meta')!.textContent).toBe('更新于3分钟前 · 压缩过 1 次');
  });

  it('adds 上下文 to Antigravity’s overview panel as one of its own sections, foldable and kept last', async () => {
    // The 概览 card: Antigravity's rows, then its sections (here 子智能体, open).
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div data-testid="overview-panel"><div>概览</div><div class="list overflow-y-auto"><div class="rows"><button data-testid="overview-panel-row-files">文件</button></div>' +
        '<div class="p-1 host-section"><button aria-expanded="true" class="host-head"><span class="agy-hover-label host-label">子智能体</span><span class="host-badge">1</span><svg class="host-chev rotate-90"></svg></button></div></div></div>',
    );
    // 上下文 alone here; the other sections have their own test.
    inject(config({ ov: { context: true, task: false, subagents: false, keepOpen: false } }));
    const ctx = FEED.conversation!.context!;
    api().feed({ ...FEED, conversation: { ...FEED.conversation!, context: { ...ctx, parts: [{ type: 'CHAT_MESSAGES', tokens: 40_000 }, { type: 'TOOLS', tokens: 10_000 }] } } });
    await wait();
    const list = document.querySelector('[data-testid="overview-panel"] .list')!;
    const section = () => zg('ov')[0] as HTMLElement;
    expect(list.lastElementChild).toBe(section());
    // Antigravity's own classes, so it hovers and folds like its neighbours.
    expect(section().className).toBe('p-1 host-section');
    const head = () => section().querySelector('button[aria-expanded]') as HTMLElement;
    expect(head().className).toBe('host-head');
    expect(head().querySelector('.agy-hover-label')!.textContent).toBe('上下文');
    expect(head().querySelector('[data-zg-badge]')!.className).toBe('host-badge');
    expect(head().querySelector('[data-zg-badge]')!.textContent).toBe('25%');
    expect(head().getAttribute('aria-expanded')).toBe('true');
    expect(head().querySelector('[data-zg-chev]')!.classList.contains('rotate-90')).toBe(true);
    const body = () => section().querySelector('.zg-ov');
    expect(body()!.querySelector('.zg-ctx__sum')!.textContent).toBe('已使用 25%5万 / 20万');
    expect([...body()!.querySelectorAll('.zg-parts__name')].map((e) => e.textContent)).toEqual(['消息', '工具', '可用空间']);
    expect(body()!.querySelector('.zg-ov__more')!.textContent).toBe('查看全部');

    // Folds and unfolds; the badge stays.
    head().click();
    expect(body()).toBeNull();
    expect(head().getAttribute('aria-expanded')).toBe('false');
    expect(head().querySelector('[data-zg-chev]')!.classList.contains('rotate-90')).toBe(false);
    expect(head().querySelector('[data-zg-badge]')!.textContent).toBe('25%');
    head().click();
    expect(body()).not.toBeNull();

    // A section Antigravity adds later goes above ours.
    list.insertAdjacentHTML('beforeend', '<div class="p-1 late"><button aria-expanded="false">后台任务</button></div>');
    await wait();
    expect(list.lastElementChild).toBe(section());
    expect(list.querySelectorAll('[data-zg="ov"]')).toHaveLength(1);

    // Its own switch, and nothing to show without a context reading.
    api().configure(config({ features: { ...config().features, overview: false } }));
    await wait();
    expect(zg('ov')).toHaveLength(0);
    api().configure(config());
    await wait();
    expect(zg('ov')).toHaveLength(1);
    api().feed({ ...FEED, at: 'x', conversation: { ...FEED.conversation!, context: undefined } });
    await wait();
    expect(zg('ov')).toHaveLength(0);
  });

  it('keeps the ring out of the footer while 上下文 is in the overview panel, unless the context runs short', async () => {
    inject(config());
    const ctx = FEED.conversation!.context!;
    const conv = (over: Partial<typeof ctx>) => ({ ...FEED, at: String(Math.random()), conversation: { ...FEED.conversation!, context: { ...ctx, ...over } } });
    const chipEl = () => document.querySelector('[data-zg-chip="context"]') as HTMLElement | null;
    api().feed(conv({ runway: { turns: 12, low: 9, high: 15, perTurn: 12_500, samples: 6, remaining: 150_000, limit: 200_000, limitSource: 'max' } }));
    await wait();
    expect(chipEl()).toBeNull();
    // A mild notice is the panel's to show.
    api().feed(conv({ utilization: 0.7, severity: 'notice' }));
    await wait();
    expect(chipEl()).toBeNull();
    // A few turns left: the footer warns, on the right as before.
    api().feed(conv({ used: 120_000, utilization: 0.6, runway: { turns: 3, low: 2, high: 4, perTurn: 10_000, samples: 8, remaining: 30_000, limit: 150_000, limitSource: 'compaction' } }));
    await wait();
    expect(chipEl()!.textContent).toBe('约3轮');
    api().feed(conv({ used: 180_000, utilization: 0.9, severity: 'critical' }));
    await wait();
    expect(chipEl()!.textContent).toBe('90%');
    expect(chipEl()!.getAttribute('data-tone')).toBe('critical');
    // Back to plenty of room: gone again.
    api().feed(conv({}));
    await wait();
    expect(chipEl()).toBeNull();
  });

  it('says how many turns the context has left, with its basis, and shows turns on the ring when few are left', async () => {
    inject(config({ features: { ...config().features, overview: false } }));
    const ctx = FEED.conversation!.context!;
    const conv = (runway: NonNullable<typeof ctx.runway>, over = {}) => ({ ...FEED, at: String(Math.random()), conversation: { ...FEED.conversation!, context: { ...ctx, callsUntilFull: 40, runway, ...over } } });
    api().feed(conv({ turns: 12, low: 9, high: 15, perTurn: 12_500, samples: 6, remaining: 150_000, limit: 200_000, limitSource: 'max' }));
    await wait();
    const chipEl = () => document.querySelector('[data-zg-chip="context"]') as HTMLElement;
    expect(chipEl().textContent).toBe('');
    chipEl().click();
    const line = () => document.querySelector('.zg-pop .zg-ctx__line') as HTMLElement;
    const pop = document.querySelector('.zg-pop')!.textContent!;
    expect(pop).toContain('已使用 25%5万 / 20万');
    expect(line().textContent).toBe('约还能聊 9–15 轮');
    // The basis is one hover away, not more text in the card.
    expect(line().title).toContain('最近 6 轮每轮约增加 1.25万');
    expect(line().title).toContain('离上限还有 15万');
    expect(pop).not.toContain('最近 6 轮');
    // With a turn estimate the per-call one is left out.
    expect(pop).not.toContain('约还能调用');
    // No breakdown from the host: one segment for what is used.
    expect([...document.querySelectorAll('.zg-pop .zg-parts__name')].map((e) => e.textContent)).toEqual(['已用', '可用空间']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    // Close to the size it compacted at last time: the ring says turns.
    api().feed(conv({ turns: 3, low: 2, high: 4, perTurn: 10_000, samples: 8, remaining: 30_000, limit: 150_000, limitSource: 'compaction' }, { used: 120_000, utilization: 0.6 }));
    await wait();
    expect(chipEl().textContent).toBe('约3轮');
    expect(chipEl().getAttribute('data-tone')).toBe('notice');
    expect(chipEl().getAttribute('aria-label')).toContain('60%');
    chipEl().click();
    expect(line().textContent).toBe('约还能聊 2–4 轮');
    expect(line().getAttribute('data-tone')).toBe('warn');
    expect(line().title).toContain('离上次压缩时的大小还有 3万');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    // Nearly full: the ring shows the number.
    api().feed(conv({ perTurn: 0, samples: 1, needed: 2, remaining: 20_000, limit: 200_000, limitSource: 'max' }, { used: 180_000, utilization: 0.9, severity: 'critical' }));
    await wait();
    expect(chipEl().textContent).toBe('90%');
    chipEl().click();
    expect(line().textContent).toBe('约还能调用 40 次');
    expect(line().title).toContain('再聊 2 轮后可按轮数估算');
  });

  it('keeps the quota card to rows and bars: reset time and what is left, nothing else', async () => {
    inject(config());
    const H = 3_600_000;
    const now = Date.now();
    const pace = { perHour: 0.1, low: 0.05, high: 0.2, points: 12, spanHours: 2 };
    api().feed({
      ...FEED,
      quota: [
        {
          ...FEED.quota![0]!,
          buckets: [
            { window: '5h', remaining: 0.3, resetAt: new Date(now + 4 * H).toISOString(), pace, forecast: { beforeReset: true, emptyAt: new Date(now + 3 * H).toISOString() } },
            { window: 'weekly', remaining: 0.99, resetAt: new Date(now + 70 * H).toISOString() },
          ],
        },
        { name: 'Claude', models: ['Claude Opus 5.5'], buckets: [{ window: '5h', remaining: 0.9 }] },
      ],
    });
    await wait();
    (document.querySelector('[data-zg-chip="quota"]') as HTMLElement).click();
    const pop = document.querySelector('.zg-pop')!;
    // The reset as a clock time; the countdown is in its tooltip.
    expect(pop.querySelector('.zg-meter__val')!.textContent).toMatch(/^(\S+ )?\d\d:\d\d 重置30%$/);
    expect((pop.querySelector('.zg-meter__val') as HTMLElement).title).toMatch(/后重置$/);
    // The selected model's two windows, then the other group's one.
    expect(pop.querySelectorAll('.zg-meter')).toHaveLength(3);
    expect(pop.querySelector('.zg-meter__sub')).toBeNull();
    expect(pop.querySelector('.zg-pop__line')).toBeNull();
    expect(pop.textContent).not.toContain('用完');
  });

  it('opens a conversation from ZeroG the way the window’s own list does', () => {
    // Prefers the list's own link, so Antigravity runs its usual navigation.
    const row = document.querySelector(`[data-cascade-id="${OTHER}"]`)!;
    const a = document.createElement('a');
    let clicked = 0;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      clicked++;
    });
    row.appendChild(a);
    expect(openInWindow(OTHER, true)).toBe('link');
    expect(clicked).toBe(1);
    a.remove();
    // Not in the list: the first pass leaves this window alone, the fallback uses the router.
    const seen: string[] = [];
    const onPop = () => seen.push(location.pathname);
    window.addEventListener('popstate', onPop);
    expect(openInWindow(OTHER, true)).toBeNull();
    expect(openInWindow(OTHER, false)).toBe('route');
    window.removeEventListener('popstate', onPop);
    expect(seen).toEqual([`/c/${OTHER}`]);
  });

  it('marks a conversation that finished in the background until it is opened', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    const chip = () => document.querySelector(`[data-cascade-id="${OTHER}"] [data-zg="row"]`);
    expect(chip()?.getAttribute('data-state')).toBe('running');
    api().feed({ ...FEED, at: 'later', rows: {} });
    await wait();
    expect(chip()?.getAttribute('data-state')).toBe('done');
    expect(chip()?.getAttribute('title')).toBe('已在后台完成，尚未查看');
    history.pushState({}, '', `/c/${OTHER}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await wait();
    expect(chip()).toBeNull();
  });

  it('draws a rail with one mark per turn, explains a turn on hover and jumps to it on click', async () => {
    const view = document.querySelector('[data-testid="conversation-view"]') as HTMLElement;
    view.style.position = 'relative';
    const vp = document.querySelector('[data-testid="autoscroll-viewport"]') as HTMLElement;
    const rect = (top: number, height: number) => () => ({ top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => 400 });
    vp.getBoundingClientRect = rect(0, 400);
    const msg = document.querySelector('[data-testid="user-message"]') as HTMLElement;
    msg.getBoundingClientRect = rect(20, 30);
    const jumped = vi.fn();
    msg.scrollIntoView = jumped;
    const sum = (index: number, key: string, over = {}) => ({ index, key, step: index * 5, endStep: index * 5 + 4, steps: 4, tools: { read: 2 }, errors: 0, ...over });
    const summaries = [
      sum(0, 'Set up the project'),
      sum(1, 'Add tests', { errors: 2, tools: { command: 3 } }),
      sum(2, 'Refactor the auth module', { tools: { edit: 7, read: 1 }, durationMs: 90_000 }),
      sum(3, 'Fix the login bug'),
    ];
    inject(config());
    api().feed({ ...FEED, conversation: { ...FEED.conversation!, turns: 4, summaries } });
    await wait();
    const rail = zg('rail')[0] as HTMLElement;
    expect(rail.parentElement).toBe(view);
    // Left of the conversation's scrollbar, never on top of it.
    expect(rail.style.right).toBe('16px');
    const ticks = [...rail.querySelectorAll('i')];
    expect(ticks.map((i) => i.getAttribute('data-k'))).toEqual([null, 'err', 'edit', null]);
    // The newest turn's message is on screen.
    expect(ticks.map((i) => i.hasAttribute('data-in'))).toEqual([false, false, false, true]);
    const band = rail.querySelector('b') as HTMLElement;
    expect(band.hidden).toBe(false);
    expect(band.style.top).toBe('calc(75.000% - 1px)');
    expect(band.style.height).toBe('calc(25.000% + 2px)');

    rail.getBoundingClientRect = rect(8, 100);
    rail.dispatchEvent(new MouseEvent('mousemove', { clientY: 8 + 60, bubbles: true }));
    const card = document.querySelector('.zg-pop')!;
    expect(card.textContent).toBe('第 3 轮Refactor the auth module4 步 · 2分钟 · 编辑 7 · 读取 1');
    expect(ticks[2]!.hasAttribute('data-hot')).toBe(true);
    rail.dispatchEvent(new MouseEvent('mousemove', { clientY: 8 + 30, bubbles: true }));
    expect(document.querySelector('.zg-pop')!.querySelector('.zg-bad')!.textContent).toBe('2 个失败');
    rail.dispatchEvent(new MouseEvent('mouseleave'));
    expect(document.querySelector('.zg-pop')).toBeNull();

    // A drag that ends on the rail (aimed at the scrollbar) is not a click on a turn.
    rail.dispatchEvent(new MouseEvent('mousedown', { clientY: 8 + 20, bubbles: true }));
    rail.dispatchEvent(new MouseEvent('click', { clientY: 8 + 95, bubbles: true }));
    await wait(20);
    expect(jumped).not.toHaveBeenCalled();
    rail.dispatchEvent(new MouseEvent('mousedown', { clientY: 8 + 95, bubbles: true }));
    rail.dispatchEvent(new MouseEvent('click', { clientY: 8 + 96, bubbles: true }));
    await wait(20);
    expect(jumped).toHaveBeenCalled();

    // Too few turns for a rail, and gone as soon as it is turned off.
    api().feed({ ...FEED, at: 'short' });
    await wait();
    expect(zg('rail').length).toBe(0);
    api().feed({ ...FEED, at: 'long', conversation: { ...FEED.conversation!, turns: 4, summaries } });
    await wait();
    expect(zg('rail').length).toBe(1);
    api().configure(config({ features: { ...config().features, turnRail: false } }));
    await wait();
    expect(zg('rail').length).toBe(0);
  });

  it('removes a component as soon as it is turned off', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    expect(zg('footer').length).toBe(1);
    api().configure(config({ features: { ...config().features, footer: false, sidebar: false } }));
    await wait();
    expect(zg('footer').length).toBe(0);
    expect(zg('row').length).toBe(0);
    expect(zg('input').length).toBe(1);
  });

  it('opens the palette by shortcut and fills it from ZeroG', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true, bubbles: true }));
    const box = document.querySelector('.zg-pal');
    expect(box).not.toBeNull();
    await wait(20);
    const ask = sent.find((m) => m.op === 'palette') as { id: number } | undefined;
    expect(ask).toBeDefined();
    api().reply(ask!.id, true, { sessions: [{ id: OTHER, title: 'Busy', running: true }], hits: [] });
    await wait(50);
    expect(box!.textContent).toContain('Busy');
    // Typing finds this conversation's turns by what was asked.
    const input = box!.querySelector('input')!;
    input.value = 'login';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(box!.textContent).toContain('第 1 轮');
    await wait(200);
    expect(sent.filter((m) => m.op === 'palette').at(-1)).toMatchObject({ args: { q: 'login' } });
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.zg-pal')).toBeNull();
  });

  it('switches accounts from the palette, after asking in the window', async () => {
    inject(config());
    const accounts = { current: 're•••@gmail.com', busy: false, others: [{ id: 'aaaaaaaaaaaa', label: 'Work', plan: 'Google AI Ultra' }] };
    api().feed({ ...FEED, accounts });
    await wait();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true, bubbles: true }));
    await wait(20);
    const ask = sent.find((m) => m.op === 'palette') as { id: number };
    api().reply(ask.id, true, { sessions: [], hits: [] });
    await wait(50);
    const box = document.querySelector('.zg-pal')!;
    const labels = () => [...box.querySelectorAll('.zg-pal__label')].map((e) => e.textContent);
    expect(labels()).toContain('切换到 Work');
    expect(labels()).toContain('添加账号');
    // Found by the section's name too.
    const input = box.querySelector('input')!;
    input.value = '账号';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(labels().slice(0, 3)).toEqual(['打开账号中心', '切换到 Work', '添加账号']);
    const row = [...box.querySelectorAll('.zg-pal__item')].find((r) => r.textContent!.includes('切换到 Work')) as HTMLElement;
    row.click();
    await wait(20);
    // What a restart interrupts, asked first; nothing is sent until the user agrees.
    const check = sent.find((m) => m.op === 'accountCheck') as { id: number };
    api().reply(check.id, true, { running: 2 });
    await wait(20);
    const modal = document.querySelector('.zg-modal')!;
    expect(modal.querySelector('h3')!.textContent).toBe('切换到 Work？');
    expect([...modal.querySelectorAll('p')].map((e) => e.textContent)).toEqual([
      'Antigravity 会关闭并重新打开，大约十几秒，然后以 Work 登录。当前账号的登录会保存，随时可以切回来。',
      '正在运行的 2 个任务会被中断。',
    ]);
    expect(sent.some((m) => m.op === 'switchAccount')).toBe(false);
    (modal.querySelector('.zg-btn--primary') as HTMLElement).click();
    await wait(20);
    const go = sent.find((m) => m.op === 'switchAccount') as { id: number; args: unknown };
    expect(go.args).toEqual({ mode: 'switch', to: 'aaaaaaaaaaaa', force: true });
    api().reply(go.id, true, { ok: true });
    await wait(20);
    expect(document.querySelector('.zg-toast')!.textContent).toBe('正在切换，Antigravity 马上会关闭');

    // Cancelling sends nothing.
    sent = [];
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true, bubbles: true }));
    await wait(20);
    api().reply((sent.find((m) => m.op === 'palette') as { id: number }).id, true, { sessions: [], hits: [] });
    await wait(50);
    ([...document.querySelectorAll('.zg-pal__item')].find((r) => r.textContent!.includes('添加账号')) as HTMLElement).click();
    await wait(20);
    api().reply((sent.find((m) => m.op === 'accountCheck') as { id: number }).id, true, { running: 0 });
    await wait(20);
    expect(document.querySelectorAll('.zg-modal p')).toHaveLength(1);
    expect(document.querySelector('.zg-modal h3')!.textContent).toBe('添加账号？');
    (document.querySelector('.zg-modal .zg-btn:not(.zg-btn--primary)') as HTMLElement).click();
    await wait(20);
    expect(sent.some((m) => m.op === 'switchAccount')).toBe(false);
  });

  it('leaves accounts out of the palette while a switch runs or where switching does not work', async () => {
    inject(config());
    api().feed({ ...FEED, accounts: { busy: true, others: [{ id: 'aaaaaaaaaaaa', label: 'Work' }] } });
    await wait();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true, bubbles: true }));
    await wait(20);
    api().reply((sent.find((m) => m.op === 'palette') as { id: number }).id, true, { sessions: [], hits: [] });
    await wait(50);
    const text = document.querySelector('.zg-pal')!.textContent!;
    expect(text).not.toContain('切换到');
    expect(text).not.toContain('添加账号');
    // Opening the accounts page is always there.
    expect(text).toContain('打开账号中心');
  });

  it('offers a saved account with room in the quota card once this one is used up, never on its own', async () => {
    inject(config());
    const hour = 3_600_000;
    const others = [
      { id: 'aaaaaaaaaaaa', label: 'Low', quota: { at: new Date(Date.now() - hour).toISOString(), groups: [{ name: 'Gemini', remaining: 0.1 }] } },
      { id: 'bbbbbbbbbbbb', label: 'Roomy', quota: { at: new Date(Date.now() - 2 * hour).toISOString(), groups: [{ name: 'Gemini', remaining: 0.8 }] } },
      { id: 'cccccccccccc', label: 'Other group', quota: { at: new Date().toISOString(), groups: [{ name: 'Claude', remaining: 1 }] } },
    ];
    const feed = (remaining: number) => ({ ...FEED, at: String(Math.random()), quota: [{ ...FEED.quota![0]!, buckets: [{ window: '5h', remaining }] }], accounts: { busy: false, others } });
    api().feed(feed(0.3));
    await wait();
    (document.querySelector('[data-zg-chip="quota"]') as HTMLElement).click();
    expect(document.querySelector('.zg-pop .zg-swap')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    api().feed(feed(0.02));
    await wait();
    (document.querySelector('[data-zg-chip="quota"]') as HTMLElement).click();
    const swap = document.querySelector('.zg-pop .zg-swap')!;
    const text = swap.querySelector('span')!;
    expect(text.textContent).toBe('Roomy 上次还剩 80%');
    // An old reading, and it says so.
    expect(text.title).toContain('2小时前');
    expect(sent.some((m) => m.op === 'accountCheck' || m.op === 'switchAccount')).toBe(false);
    (swap.querySelector('button') as HTMLElement).click();
    await wait(20);
    api().reply((sent.find((m) => m.op === 'accountCheck') as { id: number }).id, true, { running: 0 });
    await wait(20);
    expect(document.querySelector('.zg-modal h3')!.textContent).toBe('切换到 Roomy？');
    expect(sent.some((m) => m.op === 'switchAccount')).toBe(false);
  });

  it('lights the composer, the sidebar rows and the phase orb from the feed only: running, waiting, then gone', async () => {
    // Antigravity's composer: a 1 px ring around the card; sidebar rows are positioned.
    const box = document.querySelector('[data-testid="agent-input-box"]')!;
    box.innerHTML = `<div class="surface-composer" style="position:relative"><div class="surface-composer-card">${box.innerHTML}</div></div>`;
    for (const row of document.querySelectorAll('[data-testid="conversation-row-sidebar"]')) (row as HTMLElement).style.position = 'relative';
    inject(config());
    const conv = (state: 'running' | 'waiting' | 'idle') => ({ ...FEED.conversation!, state });
    api().feed({
      ...FEED,
      rows: { [SESSION_ID]: { state: 'running', steps: 5, background: 0, current: { kind: 'edit', target: 'C:/work/proj/src/auth/session.ts' } }, [OTHER]: { state: 'waiting', steps: 2, background: 0 } },
      conversation: conv('running'),
    });
    await wait();
    const shell = document.querySelector('.surface-composer')!;
    const glow = () => zg('glow')[0] as HTMLElement | undefined;
    // Under the card, so only the ring and its outside light up: a tint, and a canvas the comet runs on.
    // The quota halo lies on the same edge and steps back while the agent works.
    const layers = [...shell.children];
    expect(layers.indexOf(glow()!)).toBeLessThan(layers.indexOf(shell.querySelector('.surface-composer-card')!));
    expect(layers[0]).toBe(zg('halo')[0]);
    expect(zg('halo')[0]!.hasAttribute('data-quiet')).toBe(true);
    expect(glow()!.getAttribute('data-state')).toBe('running');
    expect(glow()!.getAttribute('data-level')).toBe('standard');
    expect(glow()!.querySelector('svg rect')).not.toBeNull();
    expect(glow()!.querySelector('canvas')).not.toBeNull();
    const sheen = (id: string) => document.querySelector(`[data-cascade-id="${id}"] > [data-zg="rowglow"]`)?.getAttribute('data-state');
    expect(sheen(SESSION_ID)).toBe('running');
    expect(sheen(OTHER)).toBe('waiting');
    // The orb leads the line under the box: what the agent does, the file by its name, the full path on hover.
    const phase = () => zg('phase')[0] as HTMLElement | undefined;
    expect(zg('footer')[0]!.firstElementChild).toBe(phase());
    expect(phase()!.querySelector('canvas')).not.toBeNull();
    expect(phase()!.textContent).toBe('编辑session.ts');
    expect(phase()!.title).toBe('编辑: C:/work/proj/src/auth/session.ts');
    expect(zg('footer')[0]!.textContent).toContain('main');

    // Waiting for approval: amber, and it says so.
    api().feed({ ...FEED, at: 'w', rows: { [SESSION_ID]: { state: 'waiting', steps: 5, background: 0 } }, conversation: conv('waiting') });
    await wait();
    expect(glow()!.getAttribute('data-state')).toBe('waiting');
    expect(sheen(SESSION_ID)).toBe('waiting');
    expect(phase()!.getAttribute('data-state')).toBe('waiting');
    expect(phase()!.textContent).toBe('等你批准');

    // A command: the label follows the step kind, the command as typed.
    api().feed({ ...FEED, at: 'c', rows: { [SESSION_ID]: { state: 'running', steps: 6, background: 0, current: { kind: 'command', target: 'pnpm test' } } }, conversation: conv('running') });
    await wait();
    expect(phase()!.textContent).toBe('运行命令pnpm test');

    // Done: everything fades out and goes, nothing lingers.
    api().feed({ ...FEED, at: 'i', rows: {}, conversation: conv('idle') });
    await wait(500);
    expect(glow()).toBeUndefined();
    expect(phase()).toBeUndefined();
    expect(document.querySelectorAll('[data-zg="rowglow"]')).toHaveLength(0);
    expect(zg('footer')[0]!.textContent).toContain('main');
  });

  it('gives each running visual its own switch, and keeps the orb without the stats line', async () => {
    const box = document.querySelector('[data-testid="agent-input-box"]')!;
    box.innerHTML = `<div class="surface-composer" style="position:relative"><div class="surface-composer-card">${box.innerHTML}</div></div>`;
    for (const row of document.querySelectorAll('[data-testid="conversation-row-sidebar"]')) (row as HTMLElement).style.position = 'relative';
    const features = config().features;
    inject(config({ features: { ...features, runGlow: false, rowGlow: false, footer: false } }));
    api().feed({ ...FEED, rows: { [SESSION_ID]: { state: 'running', steps: 5, background: 0 } }, conversation: { ...FEED.conversation!, state: 'running' } });
    await wait();
    expect(zg('glow')).toHaveLength(0);
    expect(zg('rowglow')).toHaveLength(0);
    // Thinking (no tool step yet), alone in the line.
    expect(zg('footer')[0]!.children).toHaveLength(1);
    expect(zg('phase')[0]!.textContent).toBe('思考中');
    api().configure(config({ features: { ...features, phaseOrb: false, footer: false } }));
    await wait();
    expect(zg('phase')).toHaveLength(0);
    expect(zg('footer')).toHaveLength(0);
    expect(zg('glow')).toHaveLength(1);
    expect(zg('rowglow').length).toBeGreaterThan(0);
  });

  it('holds the running visuals still only while the window is hidden, not when it just lost focus', async () => {
    const box = document.querySelector('[data-testid="agent-input-box"]')!;
    box.innerHTML = `<div class="surface-composer" style="position:relative"><div class="surface-composer-card">${box.innerHTML}</div></div>`;
    for (const row of document.querySelectorAll('[data-testid="conversation-row-sidebar"]')) (row as HTMLElement).style.position = 'relative';
    let hidden = false;
    const vis = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    try {
      inject(config());
      api().feed({ ...FEED, rows: { [SESSION_ID]: { state: 'running', steps: 5, background: 0 } }, conversation: { ...FEED.conversation!, state: 'running' } });
      await wait();
      const stillOnes = () => [...document.querySelectorAll('[data-zg="glow"],[data-zg="rowglow"]')].map((e) => e.hasAttribute('data-still'));
      expect(stillOnes().length).toBeGreaterThan(1);
      expect(stillOnes().every((v) => !v)).toBe(true);
      // Another window in front: the agent is still working, so the light keeps moving.
      window.dispatchEvent(new Event('blur'));
      expect(stillOnes().every((v) => !v)).toBe(true);
      hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(stillOnes().every(Boolean)).toBe(true);
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(stillOnes().every((v) => !v)).toBe(true);
    } finally {
      vis.mockRestore();
    }
  });

  it('follows the effect settings, and falls back to the default look on bad values', async () => {
    const box = document.querySelector('[data-testid="agent-input-box"]')!;
    box.innerHTML = `<div class="surface-composer" style="position:relative"><div class="surface-composer-card">${box.innerHTML}</div></div>`;
    for (const row of document.querySelectorAll('[data-testid="conversation-row-sidebar"]')) (row as HTMLElement).style.position = 'relative';
    inject(config({ effects: { level: 'bold', palette: 'dawn', speed: 150 } }));
    api().feed({ ...FEED, rows: { [SESSION_ID]: { state: 'running', steps: 5, background: 0 } }, conversation: { ...FEED.conversation!, state: 'running' } });
    await wait();
    expect(zg('glow')[0]!.getAttribute('data-level')).toBe('bold');
    expect(document.querySelector(`[data-cascade-id="${SESSION_ID}"] > [data-zg="rowglow"]`)!.getAttribute('data-level')).toBe('bold');
    api().configure(config({ effects: { level: 'loud' as never, palette: 'neon' as never, speed: Number.NaN } }));
    await wait();
    expect(zg('glow')[0]!.getAttribute('data-level')).toBe('standard');
    // The same layer is reused, not stacked.
    expect(zg('glow')).toHaveLength(1);
  });

  it('shows the current folder name even outside a Git repository, and hides Git chip', async () => {
    inject(config());
    api().feed({ ...FEED, conversation: { ...FEED.conversation!, git: undefined } as never });
    await wait();
    const footer = zg('footer')[0]!;
    expect(footer.querySelector('.zg-foot-git')).toBeNull();
    const dirChip = footer.querySelector('.zg-foot-dir') as HTMLElement;
    expect(dirChip).not.toBeNull();
    expect(dirChip.textContent).toContain('proj');
    expect(footer.children).toHaveLength(2);
    // When there is no workspace at all, only stats remain.
    api().feed({ ...FEED, conversation: { ...FEED.conversation!, workspace: undefined, git: undefined } as never });
    await wait();
    expect(footer.querySelector('.zg-foot-dir')).toBeNull();
    expect(footer.children).toHaveLength(1);
  });

  it('lets clicks through the footer strip but not through its controls', () => {
    inject(config());
    const css = document.querySelector('style[data-zg="style"]')!.textContent!;
    // The strip sits over Antigravity's own padding, so it ignores the mouse; its controls opt back in.
    // `all:unset` would otherwise inherit "none" and the hover card could never open.
    expect(css).toContain('[data-zg="footer"]{position:absolute');
    expect(css).toMatch(/\[data-zg="footer"\]\{[^}]*pointer-events:none/);
    for (const rule of css.match(/\[data-zg="footer"\][^{]*\{[^}]*all:unset[^}]*\}/g) ?? []) expect(rule).toContain('pointer-events:auto');
  });

  it('applies typography through one stylesheet', () => {
    inject(config({ style: { density: 'compact', fontFamily: '"Inter", sans-serif', fontWeight: 0, fontSize: 15, codeFont: '', userMessage: 'accent' } }));
    const css = document.querySelector('style[data-zg="style"]')!.textContent!;
    expect(css).toContain('"Inter", sans-serif');
    expect(css).toContain('15px');
  });

  it('puts a picked font over Antigravity\'s own font rules, on the plain weight scale', () => {
    // Antigravity's rules, as 2.38 ships them: its font on body[data-agy-font], ordinary text at 350, its
    // variable font narrowed and italics drawn upright.
    const host = document.head.appendChild(document.createElement('style'));
    host.textContent = `body[data-agy-font="google-sans"],body[data-agy-font="google-sans"] :where(.font-sans){--font-weight-normal:350;--agy-gsf-italic:normal;font-variation-settings:"wdth" 92}
body[data-agy-font="google-sans"]{--font-sans:"Google Sans Flex",sans-serif}`;
    document.body.dataset.agyFont = 'google-sans';
    try {
      inject(config({ style: { density: 'native', fontFamily: '"Noto Sans SC", sans-serif', fontWeight: 0, fontSize: 0, codeFont: '', userMessage: 'native' } }));
      let css = document.querySelector('style[data-zg="style"]')!.textContent!;
      const rule = css.match(/body,body :where\(\.font-sans\)\{([^}]*)\}/)?.[1] ?? '';
      expect(rule).toContain('--font-sans:"Noto Sans SC", sans-serif!important');
      expect(rule).toContain('--font-weight-normal:400!important');
      expect(rule).toContain('--agy-gsf-italic:italic!important');
      expect(rule).toContain('font-variation-settings:normal!important');
      // Code is left to Antigravity's own rules.
      expect(css).not.toMatch(/code[^{]*\{[^}]*--font-weight-normal/);

      inject(config({ style: { density: 'native', fontFamily: '"Noto Sans SC", sans-serif', fontWeight: 300, fontSize: 0, codeFont: '', userMessage: 'native' } }));
      css = document.querySelector('style[data-zg="style"]')!.textContent!;
      expect(css).toContain('--font-weight-normal:300!important');

      // A weight alone keeps Antigravity's font and only moves ordinary text.
      inject(config({ style: { density: 'native', fontFamily: '', fontWeight: 450, fontSize: 0, codeFont: '', userMessage: 'native' } }));
      css = document.querySelector('style[data-zg="style"]')!.textContent!;
      expect(css).toContain('body,body :where(.font-sans){--font-weight-normal:450!important}');
      expect(css).not.toContain('--font-sans');
    } finally {
      host.remove();
      delete document.body.dataset.agyFont;
    }
  });

  it('offers a taller input box only while the draft overflows it', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable]') as HTMLElement;
    const type = async (text: string, scroll: number) => {
      Object.defineProperty(ed, 'isContentEditable', { value: true, configurable: true });
      Object.defineProperty(ed, 'innerText', { value: text, configurable: true });
      Object.defineProperty(ed, 'scrollHeight', { value: scroll, configurable: true });
      Object.defineProperty(ed, 'clientHeight', { value: 120, configurable: true });
      ed.dispatchEvent(new Event('input', { bubbles: true }));
      await wait();
    };
    const button = () => document.querySelector('[data-zg-chip="tall"]') as HTMLElement | null;
    await type('a short question', 120);
    expect(button()).toBeNull();
    await type('a long draft that no longer fits', 400);
    expect(button()?.getAttribute('aria-label')).toBe('加高输入框');
    button()!.click();
    expect(ed.hasAttribute('data-zg-tall')).toBe(true);
    expect(button()?.getAttribute('aria-label')).toBe('恢复输入框高度');
    // Sent: the box goes back to its own height and the button leaves.
    await type('', 120);
    expect(ed.hasAttribute('data-zg-tall')).toBe(false);
    expect(button()).toBeNull();
  });

  it('leaves nothing behind when disposed', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    (document.querySelector('[data-zg-chip="tall"]') as HTMLElement | null)?.click();
    api().dispose();
    expect(document.querySelectorAll('[data-zg]').length).toBe(0);
    expect(document.querySelectorAll('[data-zg-tall]').length).toBe(0);
    expect(g.__zerogEnhance).toBeUndefined();
    expect(document.body.innerHTML.replace(/\s+/g, ' ')).toBe(PAGE.replace(/\s+/g, ' '));
  });

  it('a second injection with the same code reconfigures instead of duplicating', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    inject(config({ strings: { ...config().strings, kCommand: 'CMD' } }));
    await wait();
    expect(zg('input').length).toBe(1);
    expect(zg('turn')[0]!.textContent).toContain('CMD 2');
  });
});

describe('prompts in the window', () => {
  // Antigravity's editor takes a paste as typed text; this stands in for it.
  function editor(initial = ''): HTMLElement {
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement;
    ed.textContent = initial;
    ed.addEventListener('paste', (e) => {
      ed.textContent = (ed.textContent ?? '') + ((e as ClipboardEvent).clipboardData?.getData('text/plain') ?? '');
    });
    Object.defineProperty(ed, 'innerText', { configurable: true, get: () => ed.textContent ?? '' });
    return ed;
  }
  const TEMPLATES = [
    { id: 'p-aaaaaaaaaaaa', title: 'Review a file', body: 'Review {{file}} in {{project}}', favorite: true, variables: ['file', 'project'] },
    { id: 'builtin-docs', title: 'Write docs', body: 'Write the docs', favorite: false, variables: [] },
  ];
  async function openPrompts() {
    inject(config());
    api().feed(FEED);
    await wait();
    (document.querySelector('[data-zg-chip="prompts"]') as HTMLElement).click();
    await wait(20);
    const ask = sent.find((m) => m.op === 'prompts') as { id: number; args: Record<string, unknown> };
    return ask;
  }

  it('opens from the input bar with templates first, then past prompts', async () => {
    editor();
    const ask = await openPrompts();
    // Only this project's templates, and past prompts too.
    expect(ask.args).toEqual({ q: '', history: true, project: 'C:/work/proj' });
    api().reply(ask.id, true, { templates: TEMPLATES, history: [{ text: 'Fix the flaky upload test', title: 'Uploads', count: 2 }] });
    await wait(30);
    const pal = document.querySelector('.zg-pal')!;
    expect((pal.querySelector('input') as HTMLInputElement).placeholder).toBe('搜索提示词模板和写过的提示词…');
    const groups = [...pal.querySelectorAll('.zg-pal__group')].map((e) => e.textContent);
    expect(groups).toEqual(['提示词', '我写过的']);
    expect(pal.textContent).toContain('Review a file');
    // The project is filled in already in the line under the title.
    expect(pal.textContent).toContain('Review {{file}} in proj');
    expect(pal.textContent).toContain('2 次');
  });

  it('puts a template without blanks after the draft, a blank line between, and counts it', async () => {
    const ed = editor('draft');
    const ask = await openPrompts();
    api().reply(ask.id, true, { templates: TEMPLATES, history: [] });
    await wait(30);
    (document.querySelectorAll('.zg-pal__item')[1] as HTMLElement).click();
    await wait(150);
    expect(ed.textContent).toBe('draft\n\nWrite the docs');
    expect(document.querySelector('.zg-pal')).toBeNull();
    expect(sent.find((m) => m.op === 'promptUsed')).toMatchObject({ args: { id: 'builtin-docs' } });
    // Nothing was sent: no message left the input box.
    expect(sent.some((m) => m.op === 'send')).toBe(false);
  });

  it('asks for the blanks first, with a live preview, and inserts on Enter', async () => {
    const ed = editor();
    const ask = await openPrompts();
    api().reply(ask.id, true, { templates: TEMPLATES, history: [] });
    await wait(30);
    (document.querySelector('.zg-pal__item') as HTMLElement).click();
    await wait(20);
    const dialog = document.querySelector('.zg-fill')!;
    const inputs = dialog.querySelectorAll('input');
    // project comes from the conversation; only file is asked for.
    expect(inputs.length).toBe(1);
    expect(dialog.querySelector('.zg-fill__preview')!.textContent).toBe('Review {{file}} in proj');
    inputs[0]!.value = 'auth.ts';
    inputs[0]!.dispatchEvent(new Event('input', { bubbles: true }));
    expect(dialog.querySelector('.zg-fill__preview')!.textContent).toBe('Review auth.ts in proj');
    inputs[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(150);
    expect(document.querySelector('.zg-fill')).toBeNull();
    expect(ed.textContent).toBe('Review auth.ts in proj');
  });

  it('says so when there is no input box to put it in', async () => {
    expect(await (async () => {
      inject(config());
      document.querySelector('[data-testid="agent-input-box"]')!.remove();
      return api().insert('hello');
    })()).toBe('no-input');
    // The editor ignored the paste: reported, not assumed.
    document.body.innerHTML = PAGE;
    expect(await api().insert('hello')).toBe('failed');
  });
});

describe('system notifications from the window', () => {
  type Made = { title: string; body?: string; tag?: string; onclick: (() => void) | null; closed: boolean };
  function fakeNotification(permission: string) {
    const made: Made[] = [];
    class FakeNotification {
      static permission = permission;
      onclick: (() => void) | null = null;
      closed = false;
      body?: string;
      tag?: string;
      constructor(
        public title: string,
        opts: { body?: string; tag?: string },
      ) {
        this.body = opts.body;
        this.tag = opts.tag;
        made.push(this);
      }
      close() {
        this.closed = true;
      }
    }
    vi.stubGlobal('Notification', FakeNotification);
    return made;
  }
  afterEach(() => vi.unstubAllGlobals());

  it('shows quota and context notices, and a click opens the conversation', () => {
    const made = fakeNotification('granted');
    inject(config());
    const r = api().notify([
      { kind: 'quota-low', group: 'Gemini', window: '5h', remaining: 0.18 },
      { kind: 'context', sessionId: OTHER, title: 'Busy', utilization: 0.87 },
    ]);
    expect(r).toBe('shown');
    expect(made.map((n) => [n.title, n.body])).toEqual([
      ['额度偏低', 'Gemini（5 小时）剩 18%'],
      ['上下文快满了', 'Busy · 已用 87%'],
    ]);
    expect(made[0]!.tag).toBe('zerog-quota-Gemini-5h');
    made[1]!.onclick!();
    expect(location.pathname).toBe(`/c/${OTHER}`);
    expect(made[1]!.closed).toBe(true);
    // Nothing was sent to Antigravity: a click only opens the conversation.
    expect(sent.some((m) => m.op === 'send')).toBe(false);
  });

  it('says so when Antigravity may not notify', () => {
    const made = fakeNotification('default');
    inject(config());
    expect(api().notify([{ kind: 'test' }])).toBe('denied');
    expect(made).toEqual([]);
  });
});

describe('compatibility report from the window', () => {
  it('reports each part of Antigravity it finds once, including ones that appear later', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    const reported = () => sent.filter((m) => m.op === 'anchors').flatMap((m) => m.ids as string[]);
    expect(reported().sort()).toEqual(['chatViewport', 'composer', 'modelTrigger', 'newConversation', 'sidebarRow', 'titlebarToolbar', 'userMessage', 'userMessageText', 'workedFor']);
    const panel = document.createElement('div');
    panel.setAttribute('data-testid', 'model-selector-panel');
    document.body.append(panel);
    await wait(1200);
    expect(reported()).toContain('modelMenu');
    expect(reported().filter((id) => id === 'composer')).toHaveLength(1);
    const stats = api().stats();
    expect(stats.anchors).toContain('modelMenu');
    expect(stats.anchors).not.toContain('overviewPanel');
    expect(stats.nodes).toBeGreaterThan(stats.mounted.length);
  });
});

describe('turn figures, charts and the quota halo', () => {
  const usage = (over: Record<string, unknown> = {}) => ({
    calls: 3,
    input: 1000,
    cacheRead: 11_400,
    output: 600,
    retries: 1,
    models: [{ label: 'Gemini 3.8 Flash', calls: 3 }],
    cost: { amount: 0.0312, currency: 'USD' as const },
    tps: 80,
    ttftMs: 900,
    ...over,
  });
  const usd = (n: number) => new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'USD', maximumFractionDigits: 3 }).format(n);
  const turn = (index: number, step: number, endStep: number, u?: ReturnType<typeof usage>) => ({ index, key: `Turn ${index}`, step, endStep, steps: endStep - step, tools: {}, errors: 0, ...(u ? { usage: u } : {}) });
  function chat(): void {
    document.querySelector('[data-testid="autoscroll-viewport"]')!.innerHTML = `
      <div data-testid="user-message"><div data-testid="user-message-content">Turn 0</div></div>
      <div class="px-2 py-1" data-step-index="1"><div data-step-index="1">first thoughts</div></div>
      <div data-testid="worked-for-collapsible"><span>Worked for 1m</span></div>
      <div class="px-2 py-1" data-step-index="4"><p>Done.</p></div>
      <div data-testid="user-message"><div data-testid="user-message-content">Turn 1</div></div>
      <div class="px-2 py-1" data-step-index="6"><p>Working…</p></div>`;
  }
  const rect = (left: number, width: number) => () => ({ left, width, top: 0, height: 50, right: left + width, bottom: 50, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;

  it('puts each finished turn’s model, tokens, cache hits and cost under its last message', async () => {
    chat();
    inject(config());
    const conversation = { ...FEED.conversation!, state: 'running' as const, turns: 2, summaries: [turn(0, 0, 4, usage()), turn(1, 5, 6, usage({ models: [{ label: 'Gemini 3.8 Flash', calls: 2 }, { label: 'Claude Sonnet 5', calls: 1 }], cost: undefined }))] };
    api().feed({ ...FEED, conversation });
    await wait();
    const block = (n: number) => document.querySelector(`.px-2[data-step-index="${n}"]`)!;
    // Under the turn's last message, by Antigravity's own step numbers; never inside an inner block.
    expect(block(4).lastElementChild).toBe(zg('reply')[0]);
    expect(block(1).querySelector('[data-zg="reply"]')).toBeNull();
    // The turn still running gets its line once it is done.
    expect(zg('reply')).toHaveLength(1);
    const line = zg('reply')[0]!.textContent;
    expect(line).toBe(`Gemini 3.8 Flash·1,600 Token·缓存 92%·≈ ${usd(0.0312)}`);
    api().feed({ ...FEED, at: 'done', conversation: { ...conversation, state: 'idle' } });
    await wait();
    expect(zg('reply')).toHaveLength(2);
    // Two models: the most used one, and how many more; no cost while one call has no price.
    expect(block(6).querySelector('[data-zg="reply"]')!.textContent).toMatch(/^Gemini 3\.8 Flash \+1·.+ Token·缓存 92%$/);

    // The card: figures first, then each call's prompt split into cache hits and new input.
    (zg('reply')[0]!.querySelector('button') as HTMLButtonElement).click();
    const card = document.querySelector('.zg-pop')!;
    expect(card.querySelector('.zg-pop__title')!.textContent).toBe('第 1 轮回复');
    const tile = (label: string) => [...card.querySelectorAll('.zg-tile')].find((e) => e.querySelector('span')!.textContent === label) as HTMLElement;
    expect(tile('模型调用').querySelector('b')!.textContent).toBe('3');
    expect(tile('模型调用').title).toBe('重试 1 次');
    expect(tile('缓存命中').querySelector('b')!.textContent).toBe('92%');
    expect(tile('预估费用').querySelector('b')!.textContent).toBe(`≈ ${usd(0.0312)}`);
    expect(card.querySelector('.zg-later')!.textContent).toBe('正在读取…');
    await wait(20);
    const ask = sent.find((m) => m.op === 'calls') as { id: number; args: { id: string } };
    expect(ask.args).toEqual({ id: SESSION_ID });
    const call = (n: number, step: number, cacheRead: number, input: number) => ({ n, step, model: 'Gemini 3.8 Flash', input, cacheRead, output: 200, retries: 0 });
    api().reply(ask.id, true, { calls: [call(1, 2, 3000, 800), call(2, 3, 3800, 100), call(3, 4, 4600, 100), call(4, 6, 5000, 300)], total: 4 });
    await wait(20);
    const chart = card.querySelector('svg.zg-chart') as unknown as SVGSVGElement;
    // Only this turn's calls (steps 0–4), one column each, hits below new input.
    expect(chart.querySelectorAll('.zg-col')).toHaveLength(3);
    expect(chart.querySelectorAll('rect[data-k="hit"]')).toHaveLength(3);
    const read = card.querySelector('.zg-chart__read')!;
    expect(read.textContent).toBe('3 次调用，提示合计命中缓存 92%');
    chart.getBoundingClientRect = rect(0, 300);
    chart.dispatchEvent(new MouseEvent('mousemove', { clientX: 150, bubbles: true }));
    expect(read.textContent).toBe('第 2 次调用 · 步骤 3 · 命中 3,800 · 新输入 100 · 输出 200');
    expect(chart.querySelectorAll('.zg-col')[1]!.hasAttribute('data-on')).toBe(true);
    chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(read.textContent).toContain('第 3 次调用');
    chart.dispatchEvent(new MouseEvent('mouseleave'));
    expect(read.textContent).toBe('3 次调用，提示合计命中缓存 92%');
    // The same figures are asked for once while the conversation stays the same.
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    (zg('reply')[0]!.querySelector('button') as HTMLButtonElement).click();
    await wait(20);
    expect(sent.filter((m) => m.op === 'calls')).toHaveLength(1);
    expect(document.querySelector('.zg-pop svg.zg-chart')).not.toBeNull();

    api().configure(config({ features: { ...config().features, replyStats: false } }));
    await wait();
    expect(zg('reply')).toHaveLength(0);
  });

  it('mounts the reply line inside the vertical column when [data-step-index] is a horizontal flex row', async () => {
    chat();
    const step4 = document.querySelector('.px-2[data-step-index="4"]') as HTMLElement;
    step4.style.display = 'flex';
    step4.style.flexDirection = 'row';
    step4.innerHTML = '<div id="col-wrap" style="display:flex;flex-direction:column"><div data-testid="planner-response-text">Answer body</div></div>';
    const step6 = document.querySelector('.px-2[data-step-index="6"]') as HTMLElement;
    step6.style.display = 'flex';
    step6.style.flexDirection = 'row';
    step6.innerHTML = '<span style="display:inline-flex">A</span><span style="display:inline-flex">B</span>';

    inject(config());
    const conversation = { ...FEED.conversation!, state: 'idle' as const, turns: 2, summaries: [turn(0, 0, 4, usage()), turn(1, 5, 6, usage())] };
    api().feed({ ...FEED, conversation });
    await wait();

    // Descends into the vertical flex-col wrapper so prose is never squeezed sideways.
    const colWrap = document.getElementById('col-wrap')!;
    expect(colWrap.lastElementChild?.getAttribute('data-zg')).toBe('reply');
    expect(step4.hasAttribute('data-zg-rwrap')).toBe(false);

    // Fallback: when a horizontal flex step has no single vertical child, wrap onto a new row.
    expect(step6.lastElementChild?.getAttribute('data-zg')).toBe('reply');
    expect(step6.hasAttribute('data-zg-rwrap')).toBe(true);

    // Turning replyStats off cleans up both the reply nodes and the wrap attribute.
    api().configure(config({ features: { ...config().features, replyStats: false } }));
    await wait();
    expect(step6.hasAttribute('data-zg-rwrap')).toBe(false);
  });

  it('finds where every line goes before writing any, once per block, and by step number', async () => {
    chat();
    for (const n of [1, 4, 6]) {
      const step = document.querySelector(`.px-2[data-step-index="${n}"]`) as HTMLElement;
      step.style.display = 'flex';
      step.style.flexDirection = 'row';
      step.innerHTML = `<div style="display:flex;flex-direction:column"><div data-testid="planner-response-text">Answer ${n}</div></div>`;
    }
    const events: string[] = [];
    const style = window.getComputedStyle.bind(window);
    vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((e: Element, pseudo?: string | null) => {
      if (e.closest?.('[data-step-index]')) events.push('read');
      return style(e, pseudo);
    });
    const append = Node.prototype.appendChild;
    vi.spyOn(Node.prototype, 'appendChild').mockImplementation(function (this: Node, child: Node) {
      if ((child as Element).getAttribute?.('data-zg') === 'reply') events.push('write');
      return append.call(this, child) as never;
    } as never);
    try {
      inject(config());
      // Blocks at steps 1, 4 and 6: the middle turn (steps 2–3) has none of its own.
      const summaries = [turn(0, 0, 1, usage()), turn(1, 2, 3, usage()), turn(2, 4, 6, usage())];
      api().feed({ ...FEED, conversation: { ...FEED.conversation!, state: 'idle', turns: 3, summaries } });
      await wait();
      const block = (n: number) => document.querySelector(`.px-2[data-step-index="${n}"]`)!;
      expect(block(1).querySelector('[data-zg="reply"]')).not.toBeNull();
      expect(block(4).querySelector('[data-zg="reply"]')).toBeNull();
      expect(block(6).querySelector('[data-zg="reply"]')).not.toBeNull();
      expect(zg('reply')).toHaveLength(2);
      expect(events.filter((e) => e === 'write')).toHaveLength(2);
      expect(events.lastIndexOf('read')).toBeLessThan(events.indexOf('write'));
      // New figures for the same blocks: written again, without reading their styles again.
      events.length = 0;
      api().feed({ ...FEED, at: 'later', conversation: { ...FEED.conversation!, state: 'idle', turns: 3, summaries: summaries.map((s) => ({ ...s, usage: usage({ calls: 9 }) })) } });
      await wait();
      expect(zg('reply')).toHaveLength(2);
      expect(events.filter((e) => e === 'read')).toEqual([]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('keeps a hover card open while the pointer moves onto it, and closes it once the pointer leaves both', async () => {
    chat();
    inject(config());
    api().feed({ ...FEED, conversation: { ...FEED.conversation!, turns: 1, summaries: [turn(0, 0, 4, usage())] } });
    await wait();
    const btn = zg('reply')[0]!.querySelector('button')!;
    btn.dispatchEvent(new MouseEvent('mouseenter'));
    await wait(300);
    const card = document.querySelector('.zg-pop')!;
    expect(card).not.toBeNull();
    btn.dispatchEvent(new MouseEvent('mouseleave'));
    card.dispatchEvent(new MouseEvent('mouseenter'));
    await wait(300);
    expect(document.querySelector('.zg-pop')).toBe(card);
    card.dispatchEvent(new MouseEvent('mouseleave'));
    await wait(300);
    expect(document.querySelector('.zg-pop')).toBeNull();
  });

  it('holds a card above its anchor by the bottom edge, so a readout that wraps grows it upward', async () => {
    chat();
    inject(config());
    api().feed({ ...FEED, conversation: { ...FEED.conversation!, turns: 1, summaries: [turn(0, 0, 4, usage())] } });
    await wait();
    const btn = zg('reply')[0]!.querySelector('button')!;
    const at = (top: number) => () => ({ left: 100, width: 200, top, height: 20, right: 300, bottom: top + 20, x: 100, y: top, toJSON: () => ({}) }) as DOMRect;
    btn.getBoundingClientRect = at(600);
    btn.click();
    await wait(20);
    let card = document.querySelector('.zg-pop') as HTMLElement;
    expect(card.style.top).toBe('auto');
    expect(card.style.bottom).toBe(`${innerHeight - 592}px`);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await wait(20);
    expect(document.querySelector('.zg-pop')).toBeNull();
    // No room above: it opens below, held by its top edge as before.
    btn.getBoundingClientRect = at(0);
    btn.click();
    await wait(20);
    card = document.querySelector('.zg-pop') as HTMLElement;
    expect(card.style.top).toBe('28px');
    expect(card.style.bottom).toBe('');
  });

  it('draws the speed of every call in the stats card: dots, a moving average, retries ringed, a crosshair', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    (zg('footer')[0]!.querySelector('.zg-foot-stats') as HTMLElement).click();
    await wait(20);
    const ask = sent.find((m) => m.op === 'calls') as { id: number };
    const call = (n: number, tps: number | undefined, ttftMs: number, retries = 0) => ({ n, step: n, at: `2026-12-06T0${n}:30:00.000Z`, model: 'Gemini 3.1 Pro', input: 10, cacheRead: 90, output: 500, ttftMs, retries, ...(tps !== undefined ? { tps } : {}) });
    api().reply(ask.id, true, { calls: [call(1, 40, 900), call(2, 60, 1100), call(3, undefined, 700), call(4, 50, 1300, 2), call(5, 80, 800), call(6, 70, 1000)], total: 6 });
    await wait(20);
    const card = document.querySelector('.zg-pop')!;
    const chart = () => card.querySelector('svg.zg-chart') as unknown as SVGSVGElement;
    expect(card.querySelector('.zg-chart__title')!.textContent).toBe('速度走势');
    // A call too short to time is left out, not drawn as zero.
    expect(chart().querySelectorAll('.zg-pt')).toHaveLength(5);
    expect(chart().querySelectorAll('.zg-pt--retry')).toHaveLength(1);
    expect(chart().querySelector('polyline.zg-avg')!.getAttribute('points')!.split(' ')).toHaveLength(5);
    expect(card.querySelector('.zg-legend')!.textContent).toBe('每次调用5 次移动平均有重试');
    const read = () => card.querySelector('.zg-chart__read')!.textContent;
    expect(read()).toBe('5 次调用，中位数 60 tok/s');
    chart().getBoundingClientRect = rect(0, 320);
    chart().dispatchEvent(new MouseEvent("mousemove", { clientX: 160, bubbles: true }));
    expect(read()).toMatch(/^第 4 次 · \d\d:30 · Gemini 3\.1 Pro · 50 tok\/s · 首 Token 延迟 1\.3秒 · 重试 2 次$/);
    expect(chart().querySelector('.zg-cross')!.hasAttribute('data-off')).toBe(false);
    // The same calls by time to first token: every one has it.
    const [, ttft] = [...card.querySelectorAll('.zg-seg button')] as HTMLButtonElement[];
    ttft!.click();
    expect(ttft!.getAttribute('aria-pressed')).toBe('true');
    expect(chart().querySelectorAll('.zg-pt')).toHaveLength(6);
    expect(read()).toBe('6 次调用，中位数 1秒');
  });

  it('says so when the calls cannot be read or are too few to draw', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    (zg('footer')[0]!.querySelector('.zg-foot-stats') as HTMLElement).click();
    await wait(20);
    api().reply((sent.find((m) => m.op === 'calls') as { id: number }).id, false, 'boom');
    await wait(20);
    expect(document.querySelector('.zg-pop .zg-later')!.textContent).toBe('读取失败');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    // A failed read is asked for again next time.
    (zg('footer')[0]!.querySelector('.zg-foot-stats') as HTMLElement).click();
    await wait(20);
    const again = sent.filter((m) => m.op === 'calls');
    expect(again).toHaveLength(2);
    api().reply((again[1] as { id: number }).id, true, { calls: [{ n: 1, step: 1, model: 'm', input: 1, cacheRead: 1, output: 1, retries: 0, tps: 30 }], total: 1 });
    await wait(20);
    expect(document.querySelector('.zg-pop .zg-later')!.textContent).toContain('能计时的调用还不到 2 次');
  });

  it('traces the selected model’s quota along the input box, warming as it runs down', async () => {
    const box = document.querySelector('[data-testid="agent-input-box"]')!;
    box.innerHTML = `<div class="surface-composer" style="position:relative;border-radius:21px"><div class="surface-composer-card">${box.innerHTML}</div></div>`;
    const shell = document.querySelector('.surface-composer') as HTMLElement;
    Object.defineProperty(shell, 'offsetWidth', { value: 768, configurable: true });
    Object.defineProperty(shell, 'offsetHeight', { value: 118, configurable: true });
    inject(config());
    const quota = (buckets: Array<{ window: string; remaining: number }>) => [{ name: 'Gemini', models: ['Gemini 3.1 Pro'], buckets }];
    api().feed({ ...FEED, quota: quota([{ window: '5h', remaining: 0.42 }]) });
    await wait();
    const halo = () => zg('halo')[0] as HTMLElement | undefined;
    expect(shell.firstElementChild).toBe(halo());
    expect(halo()!.getAttribute('aria-hidden')).toBe('true');
    const groups = () => [...halo()!.querySelectorAll('g')];
    expect(groups()).toHaveLength(1);
    const [right, left] = [...groups()[0]!.querySelectorAll('path')];
    // Both halves start at the middle of the top edge, on the card's own border 1 px inside the frame.
    expect(right!.getAttribute('d')).toMatch(/^M384\.00 1\.00H/);
    expect(left!.getAttribute('d')).toMatch(/^M384\.00 1\.00H/);
    expect(right!.getAttribute('pathLength')).toBe('1');
    expect(right!.style.strokeDasharray).toBe('0.4200 1');
    expect(groups()[0]!.getAttribute('data-tone')).toBe('notice');
    for (const [remaining, tone] of [[0.8, 'ok'], [0.12, 'warn'], [0.03, 'critical']] as const) {
      api().feed({ ...FEED, at: String(remaining), quota: quota([{ window: '5h', remaining }]) });
      await wait();
      expect(groups()[0]!.getAttribute('data-tone')).toBe(tone);
    }
    // The same paths are kept, so a change slides along the edge instead of redrawing.
    expect(groups()[0]!.querySelector('path')).toBe(right);
    expect(right!.style.strokeDasharray).toBe('0.0300 1');
    // One line by default: the window with the least left.
    api().feed({ ...FEED, at: 'two', quota: quota([{ window: 'weekly', remaining: 0.3 }, { window: '5h', remaining: 0.7 }]) });
    await wait();
    expect(groups()).toHaveLength(1);
    expect(groups()[0]!.getAttribute('data-window')).toBe('weekly');
    // Two lines: the short window on the edge, the weekly one just outside, and the quota card says which is which.
    api().configure(config({ halo: { rings: 'two' } }));
    await wait();
    expect(groups().map((g) => [g.getAttribute('data-window'), g.hasAttribute('data-outer')])).toEqual([
      ['5h', false],
      ['weekly', true],
    ]);
    expect(groups()[1]!.querySelector('path')!.getAttribute('d')).toMatch(/^M384\.00 -3\.00H/);
    (document.querySelector('[data-zg-chip="quota"]') as HTMLElement).click();
    expect(document.querySelector('.zg-pop')!.textContent).toContain('输入框外框 · 贴边：5 小时 · 外圈：每周');
    // Another model with no quota of its own, or the switch off: no halo.
    document.querySelector('[data-testid="model-selector-trigger"]')!.setAttribute('aria-label', 'Select model, current: Other');
    document.querySelector('[data-testid="model-selector-trigger"]')!.textContent = 'Other';
    api().feed({ ...FEED, at: 'other', quota: quota([{ window: '5h', remaining: 0.5 }]) });
    await wait();
    expect(halo()).toBeUndefined();
    api().configure(config({ features: { ...config().features, quotaHalo: false } }));
    await wait();
    expect(halo()).toBeUndefined();
  });
});

describe('overview panel: task, quota, subagents, staying open', () => {
  const SUB = 'abcdef12-2222-4333-8444-555555555555';
  const panel = (subagents = '') =>
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div data-testid="overview-panel"><div>概览</div><div class="list overflow-y-auto"><div class="rows"><button data-testid="overview-panel-row-files">文件</button></div>' +
        `<div class="p-1 host-section"><button aria-expanded="true" class="host-head"><span class="agy-hover-label host-label">子智能体</span><span class="host-badge">1</span><svg class="host-chev rotate-90"></svg></button><div>${subagents}</div></div></div></div>`,
    );
  const started = () => new Date(Date.now() - 125_000).toISOString();
  const task = (at = started()) => ({
    step: 10,
    startedAt: at,
    lastAt: new Date(Date.parse(at) + 125_000).toISOString(),
    steps: 12,
    tools: { edit: 2, read: 3, command: 1 },
    errors: 1,
    plan: {
      items: [
        { title: 'Read the code', status: 'done' as const },
        { title: 'Fix the bug', status: 'active' as const },
        { title: 'Run the tests', status: 'pending' as const },
      ],
      done: 1,
      total: 3,
    },
    current: { kind: 'edit' as const, target: 'C:/work/proj/src/auth.ts', since: at, waiting: false },
    trail: [
      { step: 11, kind: 'read' as const, state: 'done' as const, target: 'C:/work/proj/src/a.ts', ms: 300 },
      { step: 12, kind: 'command' as const, state: 'error' as const, target: 'pnpm test', ms: 4200 },
      { step: 13, kind: 'edit' as const, state: 'running' as const, target: 'C:/work/proj/src/auth.ts' },
    ],
    earlier: 0,
    background: 1,
  });
  const running = (): NativeFeed => {
    const at = started();
    return {
      ...FEED,
      rows: { [SESSION_ID]: { state: 'running', since: at, steps: 12, background: 1, current: { kind: 'edit', target: 'C:/work/proj/src/auth.ts' } } },
      conversation: { ...FEED.conversation!, state: 'running', task: task(at) },
    };
  };

  it('adds 任务 and 上下文 below Antigravity’s own sections, in that order, and no quota section', async () => {
    panel();
    inject(config());
    api().feed(running());
    await wait();
    const list = document.querySelector('[data-testid="overview-panel"] .list')!;
    expect([...list.children].slice(-2).map((e) => e.getAttribute('data-zg'))).toEqual(['ov-task', 'ov']);
    // The quota card at the input box shows the quota; the panel does not repeat it.
    expect(zg('ov-quota')).toHaveLength(0);
    // Each in Antigravity's own classes.
    expect((zg('ov-task')[0] as HTMLElement).className).toBe('p-1 host-section');
    const badge = (name: string) => zg(name)[0]!.querySelector('[data-zg-badge]')!.textContent;
    expect(badge('ov-task')).toBe('1/3');

    // A section Antigravity adds later goes above all of ours.
    list.insertAdjacentHTML('beforeend', '<div class="p-1 late"><button aria-expanded="false">后台任务</button></div>');
    await wait();
    expect([...list.children].slice(-2).map((e) => e.getAttribute('data-zg'))).toEqual(['ov-task', 'ov']);

    // Each part has its own switch.
    api().configure(config({ ov: { context: true, task: false, subagents: true, keepOpen: true } }));
    await wait();
    expect([...list.children].slice(-2).map((e) => e.getAttribute('data-zg'))).toEqual([null, 'ov']);
    expect(zg('ov-task')).toHaveLength(0);
  });

  it('shows what the agent is doing, its plan and every step of the run, with a readout per step', async () => {
    panel();
    inject(config());
    api().feed(running());
    await wait();
    const sec = zg('ov-task')[0] as HTMLElement;
    const now = sec.querySelector('.zg-task__now')!;
    expect(now.getAttribute('data-state')).toBe('running');
    expect(now.querySelector('.zg-task__what')!.textContent).toBe('编辑');
    // A path reads by its file name; the full path is in the tooltip.
    expect(now.querySelector('.zg-task__target')!.textContent).toBe('auth.ts');
    expect((now.querySelector('.zg-task__target') as HTMLElement).title).toBe('C:/work/proj/src/auth.ts');
    expect(now.querySelector('.zg-task__clock')!.textContent).toMatch(/^2:0\d$/);

    expect(sec.querySelector('.zg-plan__n')!.textContent).toBe('1/3');
    expect([...sec.querySelectorAll('.zg-plan__bar i')].map((e) => e.getAttribute('data-s'))).toEqual(['done', 'active', 'pending']);
    expect([...sec.querySelectorAll('.zg-plan__list li')].map((e) => e.textContent)).toEqual(['Read the code', 'Fix the bug', 'Run the tests']);

    // Changes stand tall, looking around sits lower, a failure is red with a mark above it; the step in hand pulses.
    const cells = [...sec.querySelectorAll('.zg-trail .zg-col')];
    expect(cells.map((c) => c.querySelector('rect')!.getAttribute('data-k'))).toEqual(['look', 'error', 'change']);
    expect(cells[1]!.querySelectorAll('rect')).toHaveLength(2);
    expect(cells[2]!.hasAttribute('data-live')).toBe(true);
    expect(sec.querySelector('.zg-legend')!.textContent).toBe('改动命令查看失败');
    const raw = () => sec.querySelector('.zg-trail .zg-chart__read')!.textContent!;
    const read = () => raw().replace(/\u00a0/g, ' ');
    expect(read()).toBe('编辑 2 · 命令 1 · 读取 3 · 1 个失败');
    // A count never breaks between its number and its word.
    expect(raw()).toContain('1\u00a0个失败');
    const svg = sec.querySelector('.zg-trail svg') as unknown as SVGSVGElement;
    svg.getBoundingClientRect = () => ({ left: 0, width: 264, top: 0, height: 14, right: 264, bottom: 14, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    svg.dispatchEvent(new MouseEvent('mousemove', { clientX: 11, bubbles: true }));
    expect(read()).toMatch(/^第 12 步 · 命令 pnpm test · 4\.2\s?秒 · 失败$/);
    svg.dispatchEvent(new MouseEvent('mouseleave'));
    expect(read()).toBe('编辑 2 · 命令 1 · 读取 3 · 1 个失败');
    // Arrow keys walk the steps too.
    svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(read()).toMatch(/^第 13 步 · 编辑 auth\.ts · 进行中$/);

    expect(sec.querySelector('.zg-ov__foot')!.textContent).toBe('1 个后台任务查看全部');
    // Folds like Antigravity's own sections.
    (sec.querySelector('button[aria-expanded]') as HTMLElement).click();
    expect(sec.querySelector('.zg-task')).toBeNull();
    expect(sec.querySelector('[data-zg-badge]')!.textContent).toBe('1/3');
  });

  it('says when the last run ended and how long it took, with no live clock', async () => {
    panel();
    inject(config());
    const t = task();
    const { current: _current, ...done } = t;
    api().feed({ ...FEED, rows: {}, conversation: { ...FEED.conversation!, state: 'idle', task: { ...done, trail: t.trail.map((s) => ({ ...s, state: s.state === 'running' ? ('cancelled' as const) : s.state })) } } });
    await wait();
    const sec = zg('ov-task')[0] as HTMLElement;
    expect(sec.querySelector('.zg-task__now')!.getAttribute('data-state')).toBe('idle');
    expect(sec.querySelector('.zg-task__what')!.textContent).toBe('已结束');
    expect(sec.querySelector('[data-zg-since]')).toBeNull();
    expect(sec.querySelector('.zg-task__clock')!.textContent).toBe('2分钟');
    expect([...sec.querySelectorAll('.zg-trail .zg-col rect')].map((r) => r.getAttribute('data-k'))).toEqual(['look', 'error', 'error', 'cancelled']);
  });

  it('puts every model group in the quota card, the selected model’s first and marked', async () => {
    inject(config());
    const claude = { name: 'Claude and GPT models', models: ['Claude Opus 5.5', 'GPT-OSS 120B'], buckets: [{ window: 'weekly', remaining: 0.9 }, { window: '5h', remaining: 1 }] };
    api().feed({ ...FEED, quota: [claude, ...FEED.quota!], accounts: { current: 'a***@example.com', others: [], busy: false } });
    await wait();
    (document.querySelector('[data-zg-chip="quota"]') as HTMLElement).click();
    const card = document.querySelector('.zg-pop')!;
    // No title row: each group under its name, one meter per window.
    expect(card.querySelector('.zg-pop__head')).toBeNull();
    expect(card.textContent).not.toContain('a***@example.com');
    expect([...card.querySelectorAll('.zg-qgroup__name')].map((e) => e.textContent)).toEqual(['Gemini当前模型', 'Claude and GPT models']);
    expect([...card.querySelectorAll('.zg-meter__label')].map((e) => e.textContent)).toEqual(['5 小时', '每周', '5 小时']);
    expect((card.querySelectorAll('.zg-qgroup__name > span')[2] as HTMLElement).title).toBe('Claude Opus 5.5\nGPT-OSS 120B');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    // One group alone: its name, and nothing to mark as the selected one.
    api().feed({ ...FEED, at: 'one', accounts: { current: 'a***@example.com', others: [], busy: false } });
    await wait();
    (document.querySelector('[data-zg-chip="quota"]') as HTMLElement).click();
    const one = document.querySelector('.zg-pop')!;
    expect([...one.querySelectorAll('.zg-qgroup__name')].map((e) => e.textContent)).toEqual(['Gemini']);
    expect(one.querySelectorAll('.zg-meter')).toHaveLength(1);
  });

  it('puts each subagent’s model, tokens, cost and context on Antigravity’s own row, details on hover', async () => {
    panel(`<div data-testid="subagent-node" data-cascade-id="${SUB}"><span>browser</span></div>`);
    inject(config());
    api().feed(running());
    await wait();
    const ask = sent.find((m) => m.op === 'subagents') as { id: number; args: { id: string; ids: string[] } } | undefined;
    expect(ask?.args).toEqual({ id: SESSION_ID, ids: [SUB] });
    api().reply(ask!.id, true, {
      items: [{ id: SUB, calls: 4, input: 1000, cacheRead: 9000, output: 500, retries: 0, models: [{ label: 'Gemini 3.1 Pro', calls: 4 }], cost: { amount: 0.0123, currency: 'USD' }, context: { used: 30_000, max: 200_000, utilization: 0.15, severity: 'ok' }, at: new Date().toISOString() }],
    });
    await wait();
    const line = document.querySelector(`[data-cascade-id="${SUB}"] > [data-zg="ov-sub"]`) as HTMLElement;
    expect(line.textContent).toBe('Gemini 3.1 Pro·1,500 Token·≈ US$0.012·上下文 15%');
    // Asked again only after a while, not on every pass.
    await wait();
    expect(sent.filter((m) => m.op === 'subagents')).toHaveLength(1);
    line.dispatchEvent(new MouseEvent('mouseenter'));
    await wait(300);
    const card = document.querySelector('.zg-pop')!;
    expect(card.querySelector('.zg-pop__title')!.textContent).toBe('子智能体用量');
    expect(card.querySelector('.zg-meter__label')!.textContent).toBe('上下文');
    expect([...card.querySelectorAll('.zg-pop__line')].map((e) => e.textContent)[0]).toBe('模型：Gemini 3.1 Pro');

    // On the conversation's own model the row leaves the model out; the card still names it.
    api().feed({ ...running(), conversation: { ...running().conversation!, context: { ...FEED.conversation!.context!, model: 'Gemini 3.1 Pro' } } });
    await wait();
    expect((document.querySelector('[data-zg="ov-sub"]') as HTMLElement).textContent).toBe('1,500 Token·≈ US$0.012·上下文 15%');

    api().configure(config({ ov: { context: true, task: true, subagents: false, keepOpen: true } }));
    await wait();
    expect(zg('ov-sub')).toHaveLength(0);
  });

  it('opens the panel again after a switch when it was open, once, and never against the user’s own click', async () => {
    document.querySelector('[data-testid="pane-titlebar-toolbar"]')!.insertAdjacentHTML('beforeend', '<button data-testid="toggle-overview-panel" aria-pressed="true">overview</button>');
    const toggle = document.querySelector('[data-testid="toggle-overview-panel"]') as HTMLElement;
    let clicks = 0;
    toggle.addEventListener('click', () => {
      clicks++;
      toggle.setAttribute('aria-pressed', String(toggle.getAttribute('aria-pressed') !== 'true'));
    });
    inject(config());
    api().feed(FEED);
    await wait();
    // A change in the window that no region claims: every part looks.
    const nudge = () => document.querySelector('main')!.appendChild(document.createElement('i'));

    // Open when leaving; Antigravity closes it in the next conversation: opened again.
    history.pushState({}, '', `/c/${OTHER}`);
    toggle.setAttribute('aria-pressed', 'false');
    nudge();
    await wait(800);
    expect(clicks).toBe(1);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    // The user closes it, then switches: it stays closed.
    toggle.click();
    clicks = 0;
    nudge();
    await wait();
    history.pushState({}, '', `/c/${SESSION_ID}`);
    nudge();
    await wait(800);
    expect(clicks).toBe(0);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    // Open again; on the next switch the user's own click on the toggle wins over the reopen.
    toggle.click();
    clicks = 0;
    nudge();
    await wait();
    history.pushState({}, '', `/c/${OTHER}`);
    toggle.setAttribute('aria-pressed', 'false');
    nudge();
    await wait(200);
    toggle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await wait(800);
    expect(clicks).toBe(0);
  });

  it('leaves the panel closed after a switch when it was shown over the conversation (narrow window)', async () => {
    document.querySelector('[data-testid="pane-titlebar-toolbar"]')!.insertAdjacentHTML('beforeend', '<button data-testid="toggle-overview-panel" aria-pressed="true">overview</button>');
    panel();
    const rect = (left: number, width: number) => () => ({ left, width, right: left + width, top: 0, bottom: 500, height: 500, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
    (document.querySelector('[data-testid="overview-panel"]') as HTMLElement).getBoundingClientRect = rect(300, 320);
    (document.querySelector('[data-testid="autoscroll-viewport"]') as HTMLElement).getBoundingClientRect = rect(0, 640);
    const toggle = document.querySelector('[data-testid="toggle-overview-panel"]') as HTMLElement;
    let clicks = 0;
    toggle.addEventListener('click', () => clicks++);
    inject(config());
    api().feed(FEED);
    await wait();
    history.pushState({}, '', `/c/${OTHER}`);
    toggle.setAttribute('aria-pressed', 'false');
    document.querySelector('main')!.appendChild(document.createElement('i'));
    await wait(800);
    expect(clicks).toBe(0);
  });

  it('keeps the context ring by the input box when 上下文 is not in the overview', async () => {
    inject(config({ ov: { context: false, task: true, subagents: true, keepOpen: true } }));
    api().feed(FEED);
    await wait();
    expect(document.querySelector('[data-zg-chip="context"]')).not.toBeNull();
  });
});

describe('sidebar and title bar: subagents, unread count, today, quiet dots', () => {
  const day = (offset: number) => {
    const at = new Date();
    at.setHours(12, 0, 0, 0);
    at.setDate(at.getDate() - offset);
    return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  };
  const TODAY = {
    today: { calls: 12, input: 40_000, cacheRead: 160_000, output: 10_000 },
    cost: { amount: 0.42, currency: 'USD' as const },
    partial: true,
    days: [6, 5, 4, 3, 2, 1, 0].map((o) => ({ date: day(o), tokens: o === 3 ? 0 : 100_000 + o * 10_000, calls: o === 3 ? 0 : 5 })),
    at: new Date().toISOString(),
  };
  const todayBtn = () => zg('today')[0] as HTMLElement | undefined;

  it('counts running subagents on a running row, and drops the count when they finish', async () => {
    inject(config());
    api().feed({ ...FEED, rows: { [OTHER]: { ...FEED.rows[OTHER]!, subagents: 2 } } });
    await wait();
    const chip = document.querySelector(`[data-cascade-id="${OTHER}"] [data-zg="row"]`) as HTMLElement;
    expect(chip.querySelector('.zg-sub')!.textContent).toBe('2');
    expect(chip.querySelector('.zg-sub svg')).not.toBeNull();
    expect(chip.title).toContain('2 个子智能体在运行');
    api().feed(FEED);
    await wait();
    expect(chip.querySelector('.zg-sub')).toBeNull();
    expect(chip.title).not.toContain('子智能体');
  });

  it('puts the unread count before the window title, keeps it when Antigravity retitles, and takes only its own off', async () => {
    document.title = 'Report - proj - Antigravity';
    inject(config());
    api().feed({ ...FEED, unread: 3 });
    await wait();
    expect(document.title).toBe('(3) Report - proj - Antigravity');
    // Antigravity sets its own title when the conversation changes.
    document.title = 'Busy - proj - Antigravity';
    await wait(30);
    expect(document.title).toBe('(3) Busy - proj - Antigravity');
    api().feed({ ...FEED, unread: 140 });
    await wait();
    expect(document.title).toBe('(99+) Busy - proj - Antigravity');
    api().feed({ ...FEED, unread: 0 });
    await wait();
    expect(document.title).toBe('Busy - proj - Antigravity');
    // A title that happens to start like a count is the host's: left alone.
    document.title = '(7) Busy - proj - Antigravity';
    api().feed({ ...FEED, unread: 0 });
    await wait();
    expect(document.title).toBe('(7) Busy - proj - Antigravity');
    document.title = 'Busy - proj - Antigravity';
    api().feed({ ...FEED, unread: 1 });
    await wait();
    expect(document.title).toBe('(1) Busy - proj - Antigravity');
    // Switched off, then on again and gone with ZeroG.
    api().configure(config({ features: { ...config().features, titleUnread: false } }));
    api().feed({ ...FEED, unread: 1 });
    await wait();
    expect(document.title).toBe('Busy - proj - Antigravity');
    api().configure(config());
    api().feed({ ...FEED, unread: 1 });
    await wait();
    expect(document.title).toBe('(1) Busy - proj - Antigravity');
    api().dispose();
    expect(document.title).toBe('Busy - proj - Antigravity');
    document.title = 'Report - proj - Antigravity';
    await wait(30);
    expect(document.title).toBe('Report - proj - Antigravity');
  });

  it('offers a newer ZeroG in the title bar and opens its card in the corner once you are here: update now, then the steps, then done', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const notes: NonNullable<NonNullable<NativeFeed['update']>['notes']> = [
      { kind: 'added', text: 'Twelve languages' },
      { kind: 'fixed', text: 'No more freezes' },
    ];
    const offer = (u: Partial<NonNullable<NativeFeed['update']>> = {}): NativeFeed => ({
      ...FEED,
      at: String(Math.random()),
      update: { version: '9.9.9', current: '0.4.4', state: 'available', installable: true, signed: true, size: 4_812_345, notes, noteCount: 5, ...u },
    });
    inject(config());
    api().feed(offer());
    await wait();
    const btn = zg('upd')[0] as HTMLElement;
    const holder = document.querySelector('[data-testid="pane-titlebar-toolbar"] > div')!;
    // Today's usage, quick actions, then the update; Antigravity's own buttons stay after them.
    expect([...holder.children].map((e) => e.getAttribute('data-zg') ?? e.textContent)).toEqual(['today', 'qa', 'upd', 'native']);
    expect(btn.textContent).toBe('v9.9.9');
    expect(btn.title).toBe('ZeroG 有新版本: ZeroG v9.9.9 已发布，在 ZeroG 面板中一键更新');
    expect(btn.getAttribute('translate')).toBe('no');
    // In the background the system notification speaks; the card waits until you are back.
    expect(zg('upd-dock')).toHaveLength(0);
    focus.mockReturnValue(true);
    api().feed(offer());
    await wait();
    const card = () => zg('upd-dock')[0] as HTMLElement | undefined;
    expect(card()!.getAttribute('role')).toBe('dialog');
    expect(card()!.querySelector('.zg-uc__title')!.textContent).toBe('ZeroG 有新版本');
    // The versions are separate parts, so the arrow never runs into a number, even right to left.
    const ver = card()!.querySelector('.zg-uc__ver')!;
    expect(ver.getAttribute('dir')).toBe('ltr');
    expect([...ver.children].map((e) => e.textContent)).toEqual(['0.4.4', '→', '9.9.9']);
    // What is new, each with its kind; the rest is one click away.
    expect([...card()!.querySelectorAll('.zg-uc__note')].map((li) => [li.querySelector('.zg-uc__kind')!.textContent, li.querySelector('.zg-uc__text')!.textContent])).toEqual([
      ['新增', 'Twelve languages'],
      ['修复', 'No more freezes'],
    ]);
    expect(card()!.querySelector('.zg-uc__more')!.textContent).toBe('另有 3 项更新更新说明');
    expect(card()!.querySelector('.zg-uc__trust')!.textContent).toMatch(/^已签名.*4\.6.*无需重启 Antigravity$/);
    const buttons = () => [...card()!.querySelectorAll('.zg-uc__actions button')] as HTMLButtonElement[];
    expect(buttons().map((b) => b.textContent)).toEqual(['跳过此版本', '稍后', '立即更新']);

    buttons()[2]!.click();
    expect(sent.find((m) => m.op === 'updateNow')).toBeTruthy();
    await wait();
    // Busy at once, before ZeroG answers: the steps take the buttons' place, the bar moves without a number.
    expect(buttons()).toHaveLength(0);
    const steps = () => [...card()!.querySelectorAll('.zg-uc__step')].map((s) => `${s.textContent}:${s.getAttribute('data-s')}`);
    expect(steps()).toEqual(['下载:active', '校验:pending', '安装:pending', '重启:pending']);
    expect(card()!.querySelector('.zg-uc__bar')!.hasAttribute('data-indet')).toBe(true);
    expect(btn.textContent).toBe('正在更新…');
    api().reply((sent.find((m) => m.op === 'updateNow') as { id: number }).id, true, { ok: true });
    api().feed(offer({ state: 'updating', stage: 'download', progress: 0.42, eta: 3 }));
    await wait();
    expect(btn.textContent).toBe('42%');
    expect(btn.querySelector('svg.zg-ring')).not.toBeNull();
    const line = card()!.querySelector('.zg-uc__progline')!;
    expect(line.getAttribute('role')).toBe('status');
    expect(line.firstElementChild!.textContent).toBe('正在下载 42%');
    expect(line.lastElementChild!.textContent).toMatch(/^剩余 /);
    // One bar for the whole update: the download is most of it.
    expect(card()!.querySelector('.zg-uc__bar')!.hasAttribute('data-indet')).toBe(false);
    expect((card()!.querySelector('.zg-uc__bar > i') as HTMLElement).style.width).toBe('30.2%');
    // More progress is filled in place, without drawing the card again.
    const drawn = card()!.querySelector('.zg-uc__steps');
    api().feed(offer({ state: 'updating', stage: 'download', progress: 0.8 }));
    await wait();
    expect(card()!.querySelector('.zg-uc__steps')).toBe(drawn);
    expect(btn.textContent).toBe('80%');
    expect(card()!.querySelector('[data-p="eta"]')!.textContent).toBe('');
    api().feed(offer({ state: 'updating', stage: 'verify', progress: 1 }));
    await wait();
    expect(steps()).toEqual(['下载:done', '校验:active', '安装:pending', '重启:pending']);
    expect(card()!.querySelector('[data-p="label"]')!.textContent).toBe('正在校验签名和文件…');
    expect(btn.textContent).toBe('正在更新…');
    // Closed with Esc, it stays closed while the update goes on; the button opens it under itself.
    card()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(card()).toBeUndefined();
    api().feed(offer({ state: 'updating', stage: 'install', progress: 1 }));
    await wait();
    expect(card()).toBeUndefined();
    btn.click();
    await wait(30);
    const popped = document.querySelector('.zg-uc-pop') as HTMLElement;
    expect([...popped.querySelectorAll('.zg-uc__step')].map((s) => s.getAttribute('data-s'))).toEqual(['done', 'done', 'active', 'pending']);
    btn.click();
    await wait(30);
    expect(document.querySelector('.zg-uc-pop')).toBeNull();
    // The new version runs: the corner card says so once, with what is new; the button is gone.
    api().feed({ ...FEED, at: 'done', update: { version: '9.9.9', current: '9.9.9', state: 'updated', installable: false, notes, noteCount: 2 } });
    await wait();
    expect(zg('upd')).toHaveLength(0);
    expect(card()!.querySelector('.zg-uc__title')!.textContent).toBe('ZeroG 已更新到 v9.9.9');
    expect(card()!.querySelector('.zg-uc__badge')!.getAttribute('data-tone')).toBe('ok');
    expect(card()!.querySelector('.zg-uc__ver')).toBeNull();
    expect(card()!.querySelector('.zg-uc__actions')).toBeNull();
    expect(card()!.querySelectorAll('.zg-uc__note')).toHaveLength(2);
    (card()!.querySelector('.zg-uc__x') as HTMLElement).click();
    expect(card()).toBeUndefined();
    api().feed({ ...FEED, at: 'done2', update: { version: '9.9.9', current: '9.9.9', state: 'updated', installable: false } });
    await wait();
    expect(card()).toBeUndefined();
    focus.mockRestore();
  });

  it('puts an update off with "later" or "skip", says why one cannot or did not install, and restarts into an installed one', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    inject(config());
    api().feed({ ...FEED, update: { version: '9.9.9', current: '0.4.4', state: 'available', installable: true, channel: 'beta', importance: 'critical', publishedAt: new Date(Date.now() - 3 * 3_600_000).toISOString() } });
    await wait();
    const card = () => zg('upd-dock')[0] as HTMLElement | undefined;
    const buttons = () => [...card()!.querySelectorAll('.zg-uc__actions button')] as HTMLButtonElement[];
    // A beta, an important one, and when it came out.
    const sub = card()!.querySelector('.zg-uc__sub')!;
    expect([...sub.querySelectorAll('.zg-uc__tag')].map((e) => [e.textContent, e.getAttribute('data-tone')])).toEqual([
      ['测试版', null],
      ['重要', 'bad'],
    ]);
    expect(sub.lastElementChild!.textContent).toBe('3小时前发布');
    // No highlights: only the way to the notes.
    expect(card()!.querySelector('.zg-uc__notes')).toBeNull();
    expect(card()!.querySelector('.zg-uc__more')!.textContent).toBe('更新说明');
    buttons()[1]!.click();
    expect(sent.find((m) => m.op === 'updateLater')).toMatchObject({ args: { version: '9.9.9' } });
    await wait();
    // Gone here at once, before the next feed.
    expect(card()).toBeUndefined();
    expect(zg('upd')).toHaveLength(0);
    api().feed({ ...FEED, at: 'later' });
    await wait();
    expect(zg('upd')).toHaveLength(0);

    // The next one is skipped for good.
    api().feed({ ...FEED, at: 's', update: { version: '9.9.10', current: '0.4.4', state: 'available', installable: true } });
    await wait();
    buttons()[0]!.click();
    expect(sent.find((m) => m.op === 'updateSkip')).toMatchObject({ args: { version: '9.9.10' } });
    await wait();
    expect(card()).toBeUndefined();
    expect(zg('upd')).toHaveLength(0);

    // Not installable here (a development copy, or a version that was rolled back): no "update now", a line that says so, the way to the notes.
    api().feed({ ...FEED, at: 'x', update: { version: '9.9.11', current: '0.4.4', state: 'available', installable: false } });
    await wait();
    expect(buttons().map((b) => b.textContent)).toEqual(['跳过此版本', '稍后']);
    expect(card()!.querySelector('.zg-uc__note-line')!.textContent).toBe('这个版本不能在这里一键安装，请查看更新说明');
    (card()!.querySelector('.zg-uc__link') as HTMLElement).click();
    expect(sent.find((m) => m.op === 'openZeroG')).toMatchObject({ args: { route: 'updates' } });
    expect(card()).toBeUndefined();

    // A failed update says why in the window's words, the technical message on hover, and offers to try again.
    const failed = (error: string, errorCode?: string): NativeFeed => ({ ...FEED, at: String(Math.random()), update: { version: '9.9.12', current: '0.4.4', state: 'available', installable: true, error, ...(errorCode ? { errorCode } : {}) } });
    api().feed(failed('download failed: getaddrinfo ENOTFOUND objects.githubusercontent.com', 'offline'));
    await wait();
    const err = () => card()!.querySelector('.zg-uc__err') as HTMLElement;
    expect([...err().querySelectorAll('b, span')].map((e) => e.textContent)).toEqual(['更新没有完成，当前版本保持不变', '连不上 GitHub，检查网络后重试']);
    expect(err().title).toContain('ENOTFOUND');
    expect(card()!.querySelector('.zg-uc__badge')!.getAttribute('data-tone')).toBe('bad');
    expect(buttons().map((b) => b.textContent)).toEqual(['跳过此版本', '稍后', '重试']);
    // A failure with no known code shows its own message.
    api().feed(failed('the release signature does not match'));
    await wait();
    expect(err().querySelector('span')!.textContent).toBe('the release signature does not match');
    (card()!.querySelector('.zg-uc__x') as HTMLElement).click();
    expect(card()).toBeUndefined();

    // Installed in the background: the card opens again, even on the welcome page with no title bar for the button.
    document.querySelector('[data-testid="pane-titlebar-toolbar"]')!.remove();
    api().feed({ ...FEED, at: 'y', update: { version: '9.9.12', current: '0.4.4', state: 'ready', installable: true } });
    await wait();
    expect(zg('upd')).toHaveLength(0);
    expect(card()!.querySelector('.zg-uc__title')!.textContent).toBe('ZeroG v9.9.12 已就绪');
    expect(buttons().map((b) => b.textContent)).toEqual(['稍后', '立即重启']);
    buttons()[1]!.click();
    expect(sent.filter((m) => m.op === 'updateNow')).toHaveLength(1);
    // A failed request says so and offers the buttons again.
    api().reply((sent.find((m) => m.op === 'updateNow') as { id: number }).id, false, 'restart refused');
    await wait();
    expect(document.querySelector('.zg-toast')!.textContent).toContain('restart refused');
    expect(buttons().map((b) => b.textContent)).toEqual(['稍后', '立即重启']);
    // "Later" on an installed one only closes the card: nothing to put off before the restart.
    buttons()[0]!.click();
    expect(card()).toBeUndefined();
    expect(sent.filter((m) => m.op === 'updateLater')).toHaveLength(1);
    focus.mockRestore();
  });

  it('shows today’s estimated cost in the title bar, with the figures and the last 7 days in its card', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    const btn = todayBtn()!;
    expect(btn.parentElement).toBe(document.querySelector('[data-testid="pane-titlebar-toolbar"] > div'));
    expect(btn.textContent).toBe('');
    const ask = sent.find((m) => m.op === 'today') as { id: number };
    expect(sent.filter((m) => m.op === 'today')).toHaveLength(1);
    api().reply(ask.id, true, TODAY);
    api().feed(FEED);
    await wait();
    expect(btn.textContent).toContain('0.42');
    expect(btn.textContent!.startsWith('≈ ')).toBe(true);
    expect(btn.getAttribute('aria-label')).toContain('5万 Token');
    // A new feed does not ask again within minutes.
    api().feed(FEED);
    await wait();
    expect(sent.filter((m) => m.op === 'today')).toHaveLength(1);

    btn.click();
    const card = document.querySelector('.zg-pop')!;
    expect(card.querySelector('.zg-pop__title')!.textContent).toBe('今天');
    const tile = (label: string) => [...card.querySelectorAll('.zg-tile')].find((e) => e.querySelector('span')!.textContent === label) as HTMLElement | undefined;
    // One row of three, the cost first; the cache hit rate is in the Token tooltip.
    expect([...card.querySelectorAll('.zg-tile > span')].map((e) => e.textContent)).toEqual(['预估费用', 'Token', '模型调用']);
    expect(tile('模型调用')!.querySelector('b')!.textContent).toBe('12');
    expect(tile('Token')!.querySelector('b')!.textContent).toBe('5万');
    // What the figure is made of, then the cache reads it leaves out, in figures one can read.
    expect(tile('Token')!.title).toBe('输入 4万\n输出 1万\n缓存读取 16万（不计入 Token）\n缓存命中 80%');
    expect(tile('预估费用')!.title).toContain('没有价格');
    // Seven days, today last and marked; the readout sums them and reads one day when pointed at.
    const bars = [...card.querySelectorAll('.zg-week rect')];
    expect(bars).toHaveLength(7);
    expect(bars.map((b) => b.getAttribute('data-k'))).toEqual(['day', 'day', 'day', 'day', 'day', 'day', 'today']);
    expect(Number(bars[3]!.getAttribute('height'))).toBe(1);
    expect(card.querySelector('.zg-week__days [data-today]')!.textContent).toBe('今天');
    const read = card.querySelector('.zg-week .zg-chart__read')!;
    expect(read.textContent).toBe('7 天共 78万 Token · 日均 11.1万');
    const svg = card.querySelector('.zg-week svg')!;
    svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(read.textContent).toMatch(/· 10万 Token · 5 次调用$/);
    svg.dispatchEvent(new FocusEvent('blur'));
    expect(read.textContent).toBe('7 天共 78万 Token · 日均 11.1万');
    // The selected model's quota, as in the overview panel.
    expect(card.querySelector('.zg-todayq__name')!.textContent).toBe('Gemini 额度');
    expect(card.querySelectorAll('.zg-todayq .zg-bar').length).toBeGreaterThan(0);
  });

  it('shows tokens when no price applies, says so when reading fails, and goes with its switch', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    const ask = sent.find((m) => m.op === 'today') as { id: number };
    const { cost: _cost, ...noCost } = TODAY;
    api().reply(ask.id, true, { ...noCost, partial: false });
    api().feed(FEED);
    await wait();
    expect(todayBtn()!.textContent).toBe('5万 Token');
    todayBtn()!.click();
    // Without a cost, the cache hit rate has its own tile.
    expect([...document.querySelectorAll('.zg-pop .zg-tile > span')].map((e) => e.textContent)).toEqual(['Token', '模型调用', '缓存命中']);
    todayBtn()!.click();

    api().dispose();
    sent = [];
    g[ENHANCE_BINDING] = (s: string) => sent.push(JSON.parse(s));
    inject(config());
    api().feed(FEED);
    await wait();
    api().reply((sent.find((m) => m.op === 'today') as { id: number }).id, false, 'boom');
    await wait();
    todayBtn()!.click();
    expect(document.querySelector('.zg-pop .zg-later__msg')!.textContent).toBe('读取失败');
    // A failed reading is tried again after half a minute, not five.
    const asks = () => sent.filter((m) => m.op === 'today').length;
    expect(asks()).toBe(1);
    const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000);
    api().feed(FEED);
    await wait();
    later.mockRestore();
    expect(asks()).toBe(2);

    api().configure(config({ features: { ...config().features, todayUsage: false } }));
    api().feed(FEED);
    await wait();
    expect(todayBtn()).toBeUndefined();
  });

  it('lets the comet stand in for Antigravity’s loading dots, unless asked not to', async () => {
    inject(config());
    expect(document.documentElement.hasAttribute('data-zg-quiet')).toBe(true);
    api().configure(config({ effects: { ...config().effects!, hideSpinner: false } }));
    api().feed(FEED);
    await wait();
    expect(document.documentElement.hasAttribute('data-zg-quiet')).toBe(false);
    api().configure(config());
    api().feed(FEED);
    await wait();
    expect(document.documentElement.hasAttribute('data-zg-quiet')).toBe(true);
    api().dispose();
    expect(document.documentElement.hasAttribute('data-zg-quiet')).toBe(false);
  });
});

describe('export dialog', () => {
  const exportAsks = () => sent.filter((m) => m.op === 'export') as Array<{ id: number; args: Record<string, unknown> }>;
  const dialog = () => document.querySelector('.zg-export') as HTMLElement | null;
  const button = (label: string) => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
  const open = async () => {
    (document.querySelector('[data-zg="qa"]') as HTMLElement).click();
    const item = [...document.querySelectorAll('.zg-menu button')].find((b) => b.textContent === '导出对话…') as HTMLElement;
    item.click();
    await wait(10);
  };

  it('replaces the three copy and export items with one dialog', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    (document.querySelector('[data-zg="qa"]') as HTMLElement).click();
    const labels = [...document.querySelectorAll('.zg-menu button')].map((b) => b.textContent);
    expect(labels.filter((l) => /导出|Markdown/.test(l ?? ''))).toEqual(['导出对话…']);
  });

  it('copies or saves with the chosen format and options, and remembers them', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await open();
    expect(dialog()!.getAttribute('role')).toBe('dialog');
    expect(dialog()!.querySelector('h3')!.textContent).toBe('导出对话');
    expect(dialog()!.querySelector('.zg-export__about')!.textContent).toBe('Report');
    expect(dialog()!.textContent).toContain('不含文件内容和命令输出');
    const boxes = [...dialog()!.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
    expect(button('Markdown').getAttribute('aria-pressed')).toBe('true');

    button('JSON').click();
    boxes[1]!.click();
    button('复制').click();
    const ask = exportAsks()[0]!;
    expect(ask.args).toEqual({ id: SESSION_ID, format: 'json', tools: true, thinking: true, copy: true });
    // One request at a time.
    expect(button('复制').disabled && button('存到下载文件夹').disabled).toBe(true);
    button('存到下载文件夹').click();
    expect(exportAsks()).toHaveLength(1);
    api().reply(ask.id, true, { text: '{"conversations":[]}' });
    await wait(10);
    expect(writeText).toHaveBeenCalledWith('{"conversations":[]}');
    expect(dialog()).toBeNull();
    expect(document.querySelector('.zg-toast')!.textContent).toBe('已复制');

    // Opened again: as it was left.
    await open();
    expect(button('JSON').getAttribute('aria-pressed')).toBe('true');
    expect(([...dialog()!.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[]).map((b) => b.checked)).toEqual([true, true]);
    button('存到下载文件夹').click();
    const save = exportAsks()[1]!;
    expect(save.args).toMatchObject({ format: 'json', copy: false });
    api().reply(save.id, true, { path: 'C:\\Users\\me\\Downloads\\zerog-conversation-1111.json' });
    await wait(10);
    expect(dialog()).toBeNull();
    expect(document.querySelector('.zg-toast')!.textContent).toContain('zerog-conversation-1111.json');
  });

  it('keeps the dialog open when the conversation is too long to copy', async () => {
    inject(config());
    api().feed(FEED);
    await wait();
    await open();
    button('复制').click();
    api().reply(exportAsks()[0]!.id, true, { tooLarge: true });
    await wait(10);
    expect(dialog()).not.toBeNull();
    expect(document.querySelector('.zg-toast')!.textContent).toBe('对话太长，复制不了，请存到下载文件夹');
    expect(button('复制').disabled).toBe(false);
    expect(document.activeElement).toBe(button('存到下载文件夹'));
    // Escape closes it.
    dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog()).toBeNull();
  });
});

describe('files in replies and long pastes', () => {
  /** One of Antigravity's file pills in a reply. */
  function pill(uri: string, where = '[data-testid="autoscroll-viewport"]'): HTMLElement {
    const b = document.createElement('button');
    b.setAttribute('data-uri', uri);
    b.setAttribute('data-quotable-inline', 'true');
    b.textContent = uri.split('/').pop()!;
    document.querySelector(where)!.appendChild(b);
    return b;
  }
  const rightClick = (target: Element) => {
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    return ev;
  };
  const menu = () => [...document.querySelectorAll('.zg-menu button')] as HTMLElement[];
  const item = (label: string) => menu().find((b) => b.textContent === label)!;
  const withWorkspace = { ...FEED, conversation: { ...FEED.conversation!, workspace: { path: 'd:/work/app', name: 'app' } } };
  /** Antigravity's editor stand-in: a paste replaces the selection when it is inside, else goes at the end. */
  function editor(initial = ''): HTMLElement {
    const ed = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"]') as HTMLElement;
    ed.textContent = initial;
    ed.addEventListener('paste', (e) => {
      const text = (e as ClipboardEvent).clipboardData?.getData('text/plain') ?? '';
      const sel = getSelection();
      if (sel && sel.rangeCount && ed.contains(sel.getRangeAt(0).startContainer)) {
        const r = sel.getRangeAt(0);
        r.deleteContents();
        r.insertNode(document.createTextNode(text));
        ed.normalize();
      } else ed.append(text);
    });
    Object.defineProperty(ed, 'innerText', { configurable: true, get: () => ed.textContent ?? '' });
    return ed;
  }
  /** A paste as the user makes it; `trusted: false`, one a script in the page made up. */
  const userPaste = (ed: HTMLElement, text: string, trusted = true) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const ev = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    // happy-dom has no isTrusted of its own.
    Object.defineProperty(ev, 'isTrusted', { value: trusted });
    ed.dispatchEvent(ev);
    return ev;
  };
  const LOG = Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n');
  const SAVED = 'D:\\work\\app\\.zerog\\pasted\\paste-20261206-193015.txt';

  it('offers a menu on a file in a reply: show it, copy its path or relative path, put it in the message', async () => {
    inject(config());
    api().feed(withWorkspace);
    await wait();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const ed = editor('See');
    const file = pill('file:///d%3A/work/app/src/auth.ts#L12-20');
    expect(rightClick(file).defaultPrevented).toBe(true);
    expect(menu().map((b) => b.textContent)).toEqual(['打开文件', '在资源管理器中显示', '复制路径', '复制相对路径', '复制文件名', '插入到输入框']);
    item('打开文件').click();
    await wait(10);
    const openAsk = sent.find((m) => m.op === 'openFile') as { id: number; args: Record<string, unknown> };
    expect(openAsk.args).toEqual({ path: 'D:\\work\\app\\src\\auth.ts' });
    api().reply(openAsk.id, true, { ok: true });
    rightClick(file);
    item('复制路径').click();
    await wait(10);
    expect(writeText).toHaveBeenLastCalledWith('D:\\work\\app\\src\\auth.ts');
    rightClick(file);
    item('复制相对路径').click();
    await wait(10);
    expect(writeText).toHaveBeenLastCalledWith('src/auth.ts');
    rightClick(file);
    item('复制文件名').click();
    await wait(10);
    expect(writeText).toHaveBeenLastCalledWith('auth.ts');
    rightClick(file);
    item('插入到输入框').click();
    await wait(150);
    // In line with what is typed, with the lines it points at.
    expect(ed.textContent).toBe('See src/auth.ts:12-20');
    rightClick(file);
    item('在资源管理器中显示').click();
    await wait(10);
    const ask = sent.find((m) => m.op === 'reveal') as { id: number; args: Record<string, unknown> };
    expect(ask.args).toEqual({ path: 'D:\\work\\app\\src\\auth.ts' });
    api().reply(ask.id, true, { ok: false, code: 'missing' });
    await wait(10);
    expect(document.querySelector('.zg-toast')!.textContent).toBe('找不到这个文件，可能已被移动或删除');
  });

  it('names Finder on a Mac and leaves out the relative path outside the workspace', async () => {
    inject(config({ mac: true }));
    api().feed(withWorkspace);
    await wait();
    rightClick(pill('file:///Users/me/notes/plan.md'));
    expect(menu().map((b) => b.textContent)).toEqual(['打开文件', '在访达中显示', '复制路径', '复制文件名', '插入到输入框']);
  });

  it('supports markdown file:// links, hover quick-action bar, and OS clipboard RPC fallback', async () => {
    inject(config({ mac: true }));
    api().feed({ ...FEED, conversation: { ...FEED.conversation!, workspace: { path: '/Users/me/app', name: 'app' } } });
    await wait();
    // Simulate a sandboxed clipboard where both browser APIs fail so OS clipboard RPC runs.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => { throw new Error('denied'); }) }, configurable: true });
    const execOrig = document.execCommand;
    document.execCommand = vi.fn(() => false);
    try {
      const link = document.createElement('a');
      link.href = 'file:///Users/me/app/src/index.ts#L10-L20';
      link.textContent = 'index.ts';
      document.querySelector('[data-testid="autoscroll-viewport"]')!.appendChild(link);

      // Hover quick-action bar appears with open, reveal, copy, insert buttons.
      link.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await wait(240);
      const barBtns = [...document.querySelectorAll('.zg-filebar button')] as HTMLElement[];
      expect(barBtns.map((b) => b.title)).toEqual(['打开文件', '在访达中显示', '复制相对路径', '插入到输入框']);
      barBtns[2]!.click();
      await wait(20);
      const clipAsk = sent.find((m) => m.op === 'clipboard') as { id: number; args: Record<string, unknown> };
      expect(clipAsk.args).toEqual({ text: 'src/index.ts' });
      api().reply(clipAsk.id, true, { ok: true });
      await wait(10);
      expect(document.querySelector('.zg-toast')!.textContent).toBe('已复制');

      // Right-clicking the file:// link opens ZeroG's full menu instead of a greyed-out host Copy menu.
      expect(rightClick(link).defaultPrevented).toBe(true);
      expect(menu().map((b) => b.textContent)).toEqual(['打开文件', '在访达中显示', '复制路径', '复制相对路径', '复制文件名', '插入到输入框']);
    } finally {
      document.execCommand = execOrig;
    }
  });

  it('leaves web links, the input box and a turned-off menu alone, while overriding host contextmenu on local file pills (including Text node targets)', async () => {
    inject(config());
    api().feed(withWorkspace);
    await wait();
    expect(rightClick(pill('https://example.com/a.ts')).defaultPrevented).toBe(false);
    expect(rightClick(pill('file:///d%3A/work/app/a.ts', '[data-testid="agent-input-box"]')).defaultPrevented).toBe(false);
    // Capture-phase interception on window runs before a host listener on the pill, so Electron's greyed-out Copy menu never blocks ZeroG's file menu.
    const own = pill('file:///d%3A/work/app/b.ts');
    let hostFired = false;
    own.addEventListener('contextmenu', () => {
      hostFired = true;
    });
    const textNode = own.firstChild!;
    const textEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    textNode.dispatchEvent(textEv);
    expect(textEv.defaultPrevented).toBe(true);
    expect(hostFired).toBe(false);
    expect(menu().length).toBeGreaterThanOrEqual(5);
    api().configure(config({ features: { ...config().features, fileMenu: false } }));
    expect(rightClick(pill('file:///d%3A/work/app/c.ts')).defaultPrevented).toBe(false);
  });

  it('saves a long paste as a file, puts its path in the message, and undoes it', async () => {
    inject(config({ features: { ...config().features, pasteToFile: true } }));
    api().feed(FEED);
    await wait();
    const ed = editor('Why does this fail? ');
    // Short text pastes as usual.
    expect(userPaste(ed, 'short').defaultPrevented).toBe(false);
    expect(ed.textContent).toBe('Why does this fail? short');
    ed.textContent = 'Why does this fail? ';
    const ev = userPaste(ed, LOG);
    expect(ev.defaultPrevented).toBe(true);
    expect(ed.textContent).toBe('Why does this fail? ');
    const ask = sent.find((m) => m.op === 'paste') as { id: number; args: Record<string, unknown> };
    expect(ask.args).toEqual({ id: SESSION_ID, text: LOG });
    api().reply(ask.id, true, { ok: true, path: SAVED, lines: 60 });
    await wait(150);
    const ref = `[粘贴的 60 行文本已存为文件：${SAVED}]`;
    expect(ed.textContent).toBe(`Why does this fail? ${ref}`);
    const note = document.querySelector('.zg-toast')!;
    expect(note.querySelector('.zg-toast__text')!.textContent).toBe('长文本已存为 paste-20261206-193015.txt');
    (note.querySelector('button') as HTMLElement).click();
    await wait(150);
    expect(ed.textContent).toBe(`Why does this fail? ${LOG}`);
    expect((sent.find((m) => m.op === 'pasteUndo') as { args: unknown }).args).toEqual({ path: SAVED });
  });

  it('never loses a paste: pasted as usual when saving fails or there is no workspace', async () => {
    inject(config({ features: { ...config().features, pasteToFile: true } }));
    api().feed(FEED);
    await wait();
    const ed = editor();
    userPaste(ed, LOG);
    api().reply((sent.find((m) => m.op === 'paste') as { id: number }).id, false, 'disk full');
    await wait(150);
    expect(ed.textContent).toBe(LOG);
    expect(document.querySelector('.zg-toast')!.getAttribute('data-tone')).toBe('bad');
    ed.textContent = '';
    sent = [];
    userPaste(ed, LOG);
    api().reply((sent.find((m) => m.op === 'paste') as { id: number }).id, true, { ok: false, code: 'no_workspace' });
    await wait(150);
    expect(ed.textContent).toBe(LOG);
    expect(document.querySelector('.zg-toast')!.textContent).toBe('这个对话没有本地工作区，已按原样粘贴');
  });

  it('leaves its own pastes and a turned-off setting alone', async () => {
    inject(config({ features: { ...config().features, pasteToFile: true } }));
    api().feed(FEED);
    await wait();
    const ed = editor();
    // A long prompt template ZeroG inserts is typed in, not saved.
    await api().insert(LOG);
    expect(ed.textContent).toBe(LOG);
    expect(sent.some((m) => m.op === 'paste')).toBe(false);
    api().configure(config());
    ed.textContent = '';
    expect(userPaste(ed, LOG).defaultPrevented).toBe(false);
    expect(ed.textContent).toBe(LOG);
  });

  it('leaves a paste or a file drop a script in the page made up to Antigravity', async () => {
    inject(config({ features: { ...config().features, pasteToFile: true } }));
    api().feed(withWorkspace);
    await wait();
    const ed = editor();
    expect(userPaste(ed, LOG, false).defaultPrevented).toBe(false);
    expect(ed.textContent).toBe(LOG);
    // A drop of a log file onto the input box: a made-up one is not read or sent, the user's own is.
    const drop = (trusted: boolean) => {
      const ev = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
      ev.dataTransfer = { files: [new File(['ERROR boom\n'], 'server.log', { type: 'text/plain' })], types: ['Files'], getData: () => '' };
      Object.defineProperty(ev, 'isTrusted', { value: trusted });
      ed.dispatchEvent(ev);
      return ev;
    };
    expect(drop(false).defaultPrevented).toBe(false);
    await wait(50);
    expect(sent.filter((m) => m.op === 'paste' || m.op === 'pasteFile')).toEqual([]);
    expect(drop(true).defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(sent.filter((m) => m.op === 'pasteFile')).toHaveLength(1));
  });

  it('saves a dropped file byte for byte, and turns one past the limit away with a message', async () => {
    inject(config({ features: { ...config().features, pasteToFile: true } }));
    api().feed(withWorkspace);
    await wait();
    const ed = editor();
    const drop = (file: File) => {
      const ev = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
      ev.dataTransfer = { files: [file], types: ['Files'], getData: () => '' };
      Object.defineProperty(ev, 'isTrusted', { value: true });
      ed.dispatchEvent(ev);
      return ev;
    };
    // Every byte value, and a length that is no multiple of three.
    const bytes = Uint8Array.from({ length: 3001 }, (_, i) => (i * 37) & 255);
    // Encoded by the browser, not a character at a time in script.
    const chars = vi.spyOn(String, 'fromCharCode');
    expect(drop(new File([bytes], 'dump.log', { type: 'application/octet-stream' })).defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(sent.filter((m) => m.op === 'pasteFile')).toHaveLength(1));
    expect(chars.mock.calls.length).toBeLessThan(bytes.length);
    chars.mockRestore();
    const args = (sent.find((m) => m.op === 'pasteFile') as { args: { name: string; contentBase64: string } }).args;
    expect(args.name).toBe('dump.log');
    expect(args.contentBase64).toBe(Buffer.from(bytes).toString('base64'));
    // An empty file is saved as one.
    drop(new File([], 'empty.txt', { type: 'text/plain' }));
    await vi.waitFor(() => expect(sent.filter((m) => m.op === 'pasteFile')).toHaveLength(2));
    expect((sent.filter((m) => m.op === 'pasteFile')[1] as { args: { contentBase64: string } }).args.contentBase64).toBe('');
    // Past 5 MB: not read, and the user is told.
    const big = new File(['x'], 'huge.log', { type: 'text/plain' });
    Object.defineProperty(big, 'size', { value: 5_000_001 });
    expect(drop(big).defaultPrevented).toBe(true);
    await wait(50);
    expect(sent.filter((m) => m.op === 'pasteFile')).toHaveLength(2);
    expect(document.querySelector('.zg-toast')!.textContent).toContain('huge.log');
  });
});
