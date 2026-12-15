import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { isValidBranchName, listGitBranches, switchGitBranch } from '../src/core/git';
import { weeklyPaceRef } from '../src/core/quota';
import { enhanceConfig, enhanceWanted } from '../src/native/enhance';
import { nativeEnhance, type EnhanceApi, type EnhanceConfig } from '../src/native/enhance-runtime';
import { DEFAULT_SETTINGS, SettingsSchema } from '../src/server/store/settings';
import type { NativeFeed } from '../src/shared/api';

const wait = (ms = 220) => new Promise((r) => setTimeout(r, ms));

describe('M3: weekly 7-day uniform pace reference', () => {
  it('computes expected remaining fraction, delta and elapsed day accurately', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    // 3.5 days until reset -> halfway through 7-day cycle -> expected remaining = 0.5
    const half = weeklyPaceRef(0.65, new Date(now + 84 * 3_600_000).toISOString(), now)!;
    expect(half.expectedRemaining).toBeCloseTo(0.5, 4);
    expect(half.delta).toBeCloseTo(0.15, 4);
    expect(half.dayElapsed).toBeCloseTo(3.5, 4);

    // Faster burn than uniform pace -> negative delta
    const fast = weeklyPaceRef(0.2, new Date(now + 126 * 3_600_000).toISOString(), now)!;
    expect(fast.expectedRemaining).toBeCloseTo(0.75, 4);
    expect(fast.delta).toBeCloseTo(-0.55, 4);

    expect(weeklyPaceRef(0.5, undefined, now)).toBeUndefined();
  });
});

describe('M3: git branch listing and safe switching', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('validates branch names strictly against flags and traversal', () => {
    expect(isValidBranchName('main')).toBe(true);
    expect(isValidBranchName('feat/m3-enhancements')).toBe(true);
    expect(isValidBranchName('--exec=evil')).toBe(false);
    expect(isValidBranchName('a..b')).toBe(false);
    expect(isValidBranchName('bad name')).toBe(false);
    expect(isValidBranchName('')).toBe(false);
  });

  it('lists local branches and switches safely in a real Git repository', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-git-m3-'));
    dirs.push(dir);
    // stdio 'pipe': execFileSync passes git's stderr ("Switched to a new branch", line-ending
    // warnings) to the test output unless told otherwise.
    const run = (args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@example.com' } });
    run(['init', '-b', 'main']);
    writeFileSync(join(dir, 'a.txt'), 'hello\n');
    run(['add', 'a.txt']);
    run(['commit', '-m', 'init']);
    run(['checkout', '-b', 'feat/demo']);
    writeFileSync(join(dir, 'b.txt'), 'world\n');
    run(['add', 'b.txt']);
    run(['commit', '-m', 'feat']);

    const list = await listGitBranches(dir);
    expect(list.map((b) => b.name)).toEqual(['feat/demo', 'main']);
    expect(list[0]!.current).toBe(true);
    expect(list[1]!.current).toBe(false);

    const switched = await switchGitBranch(dir, 'main');
    expect(switched).toEqual({ ok: true, branch: 'main' });
    const after = await listGitBranches(dir);
    expect(after[0]!.name).toBe('main');
    expect(after[0]!.current).toBe(true);

    await expect(switchGitBranch(dir, 'does-not-exist')).rejects.toThrow(/does not exist/);
  });
});

describe('M3: settings schema & enhanceConfig', () => {
  it('validates M3 settings and activates enhanceWanted for standalone theme/CSS/auto-fold options', () => {
    const parsed = SettingsSchema.parse({
      quotaView: 'gemini-dual',
      nativeUi: {
        ...DEFAULT_SETTINGS.nativeUi,
        ovPinNarrow: true,
        sidebarDate: true,
        sidebarActiveGroup: true,
        sidebarProjectLimit: 5,
        contextTarget: 256_000,
        stallAlertSec: 30,
        autoExpandThinking: true,
        autoCollapseMcp: true,
        themePreset: 'oled',
        accentColor: '#10b981',
        borderRadius: 12,
        customCss: 'body { opacity: 0.99; }',
      },
    });
    expect(parsed.quotaView).toBe('gemini-dual');
    expect(parsed.nativeUi.themePreset).toBe('oled');
    expect(SettingsSchema.safeParse({ nativeUi: { ...DEFAULT_SETTINGS.nativeUi, accentColor: 'not-a-hex' } }).success).toBe(false);
    expect(SettingsSchema.safeParse({ nativeUi: { ...DEFAULT_SETTINGS.nativeUi, contextTarget: 999 } }).success).toBe(false);

    const allOff = {
      ...DEFAULT_SETTINGS.nativeUi,
      inputBar: false,
      overview: false,
      runGlow: false,
      rowGlow: false,
      phaseOrb: false,
      footer: false,
      sidebar: false,
      turnSummary: false,
      turnRail: false,
      modelQuota: false,
      quickActions: false,
      todayUsage: false,
      titleUnread: false,
      fileMenu: false,
      pasteToFile: false,
      palette: false,
      replyStats: false,
      quotaHalo: false,
    };
    expect(enhanceWanted({ ...DEFAULT_SETTINGS, nativeUi: allOff })).toBe(false);
    expect(enhanceWanted({ ...DEFAULT_SETTINGS, nativeUi: { ...allOff, themePreset: 'oled' } })).toBe(true);
    expect(enhanceWanted({ ...DEFAULT_SETTINGS, nativeUi: { ...allOff, autoExpandThinking: true } })).toBe(true);
    expect(enhanceWanted({ ...DEFAULT_SETTINGS, nativeUi: { ...allOff, customCss: 'body{}' } })).toBe(true);
    const cfg = enhanceConfig(parsed, '0.5.0', 'darwin')!;
    expect(cfg.quotaView).toBe('gemini-dual');
    expect(cfg.sidebar).toEqual({ showDate: true, activeGroup: true, projectLimit: 5 });
    expect(cfg.contextTarget).toBe(256_000);
    expect(cfg.stallAlertSec).toBe(30);
    expect(cfg.ov?.pinNarrow).toBe(true);
  });
});

describe('M3: in-window runtime features (happy-dom)', () => {
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    Event: globalThis.Event,
    getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  let win: Window | null = null;

  function mountDom(html: string, path = '/c/11111111-2222-4333-8444-555555555555') {
    win = new Window({ url: `https://antigravity.local${path}` });
    win.document.body.innerHTML = html;
    Object.assign(globalThis, {
      window: win,
      document: win.document,
      location: win.location,
      MutationObserver: win.MutationObserver,
      HTMLElement: win.HTMLElement,
      Node: win.Node,
      Event: win.Event,
      getComputedStyle: win.getComputedStyle.bind(win),
      requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    });
    return win;
  }

  afterEach(() => {
    const g = globalThis as unknown as { __zerogEnhance?: EnhanceApi; __zerogSend?: unknown };
    g.__zerogEnhance?.dispose();
    delete g.__zerogEnhance;
    delete g.__zerogSend;
    win?.close();
    win = null;
    Object.assign(globalThis, prev);
  });

  it('injects theme presets, sanitized custom CSS, sidebar 4-pack, auto-fold, stall alert, Gemini dual quota and Git branch switcher', async () => {
    const CID = '11111111-2222-4333-8444-555555555555';
    const OTHER1 = '22222222-2222-4333-8444-555555555555';
    const OTHER2 = '33333333-2222-4333-8444-555555555555';
    const OTHER3 = '44444444-2222-4333-8444-555555555555';

    mountDom(
      `
      <div class="sidebar">
        <div class="project-list">
          <div data-testid="conversation-row-sidebar" data-cascade-id="${CID}"><div><span class="truncate">Current Chat</span></div></div>
          <div data-testid="conversation-row-sidebar" data-cascade-id="${OTHER1}"><div><span class="truncate">Running Chat</span></div></div>
          <div data-testid="conversation-row-sidebar" data-cascade-id="${OTHER2}"><div><span class="truncate">Old Chat 1</span></div></div>
          <div data-testid="conversation-row-sidebar" data-cascade-id="${OTHER3}"><div><span class="truncate">Old Chat 2</span></div></div>
        </div>
      </div>
      <div data-testid="autoscroll-viewport">
        <button id="think-btn" aria-expanded="false">Thought for 4s</button>
        <div data-testid="turn-cards-container">
          <div class="card"><button id="mcp-done" aria-expanded="true">MCP: fetch_docs</button></div>
          <div class="card"><button id="mcp-run" aria-expanded="true">MCP: live_query</button><span data-testid="status-loading-spinner"></span></div>
        </div>
      </div>
      <div class="composer-wrap" style="position:relative">
        <div data-testid="agent-input-box">
          <div class="toolbar" style="display:flex">
            <button data-testid="model-selector-trigger" aria-label="Gemini 3.1 Pro">Gemini 3.1 Pro</button>
            <button data-testid="permissions-selector-trigger">Auto</button>
          </div>
        </div>
      </div>
      <div data-testid="overview-panel"></div>
    `,
      `/c/${CID}`,
    );

    const thinkBtn = document.getElementById('think-btn')!;
    let thinkClicks = 0;
    thinkBtn.addEventListener('click', () => {
      thinkClicks++;
      thinkBtn.setAttribute('aria-expanded', 'true');
    });
    const mcpDone = document.getElementById('mcp-done')!;
    let mcpDoneClicks = 0;
    mcpDone.addEventListener('click', () => {
      mcpDoneClicks++;
      mcpDone.setAttribute('aria-expanded', 'false');
    });
    const mcpRun = document.getElementById('mcp-run')!;
    let mcpRunClicks = 0;
    mcpRun.addEventListener('click', () => {
      mcpRunClicks++;
    });

    const sent: Array<{ id?: number; op: string; args?: Record<string, unknown> }> = [];
    (globalThis as unknown as Record<string, unknown>).__zerogSend = (raw: string) => {
      const msg = JSON.parse(raw) as { id?: number; op: string; args?: Record<string, unknown> };
      sent.push(msg);
      const api = (globalThis as unknown as { __zerogEnhance: EnhanceApi }).__zerogEnhance;
      if (msg.op === 'gitBranches' && msg.id) {
        api.reply(msg.id, true, {
          current: 'main',
          detached: false,
          changed: 0,
          workspacePath: '/tmp/proj',
          branches: [
            { name: 'main', current: true, hash: 'abc1234' },
            { name: 'feat/m3', current: false, hash: 'def5678' },
          ],
        });
      } else if (msg.op === 'gitSwitch' && msg.id) {
        api.reply(msg.id, true, { ok: true, branch: msg.args?.branch });
      }
    };

    const cfg: EnhanceConfig = enhanceConfig(
      {
        ...DEFAULT_SETTINGS,
        language: 'zh-CN',
        quotaView: 'gemini-dual',
        nativeUi: {
          ...DEFAULT_SETTINGS.nativeUi,
          ovPinNarrow: true,
          sidebarDate: true,
          sidebarActiveGroup: true,
          sidebarProjectLimit: 2,
          autoExpandThinking: true,
          autoCollapseMcp: true,
          stallAlertSec: 1,
          themePreset: 'oled',
          accentColor: '#22c55e',
          borderRadius: 10,
          customCss: '.custom-ok { color: red; }</style><script>bad()</script>',
        },
      },
      '0.5.0',
      'darwin',
    )!;
    // Lower threshold to 1s in runtime config for quick stall test
    cfg.stallAlertSec = 1;

    nativeEnhance(cfg);
    const api = (globalThis as unknown as { __zerogEnhance: EnhanceApi }).__zerogEnhance;

    const feed: NativeFeed = {
      at: new Date().toISOString(),
      quota: [
        {
          name: 'Gemini',
          models: ['Gemini 3.1 Pro'],
          buckets: [
            { window: '5h', remaining: 0.4, resetAt: new Date(Date.now() + 2 * 3_600_000).toISOString() },
            { window: 'weekly', remaining: 0.35, resetAt: new Date(Date.now() + 84 * 3_600_000).toISOString(), weeklyRef: { expectedRemaining: 0.5, delta: -0.15, dayElapsed: 3.5 } },
          ],
        },
        {
          name: 'Claude',
          models: ['Claude 4.5'],
          buckets: [{ window: '5h', remaining: 0.9 }],
        },
      ],
      rows: {
        [CID]: { state: 'running', since: new Date(Date.now() - 5000).toISOString(), steps: 2, background: 0 },
        [OTHER1]: { state: 'waiting', since: new Date(Date.now() - 10_000).toISOString(), steps: 3, background: 0, subagents: 4 },
      },
      groups: {},
      dates: {
        [CID]: '2026-12-06T10:00:00Z',
        [OTHER1]: '2026-12-05T10:00:00Z',
        [OTHER2]: '2026-12-04T10:00:00Z',
        [OTHER3]: '2026-12-03T10:00:00Z',
      },
      titles: {
        [CID]: 'Current Chat',
        [OTHER1]: 'Running Chat',
      },
      conversation: {
        id: CID,
        title: 'Current Chat',
        state: 'running',
        stepCount: 2,
        turns: 1,
        marks: { starred: false, pinned: false },
        summaries: [],
        workspace: { path: '/tmp/proj', name: 'proj' },
        git: { branch: 'main', detached: false, changed: 1, conflicts: 0 },
        context: { used: 120_000, max: 256_000, target: 256_000, utilization: 0.47, severity: 'ok', compactions: 0, source: 'official' },
      },
    };
    api.feed(feed);
    await wait(250);

    // 1. Theme preset + accent + radius + sanitized custom CSS
    const styleText = document.querySelector('style[data-zg="style"]')?.textContent ?? '';
    expect(styleText).toContain('--background:#000000');
    expect(styleText).toContain('--primary:#22c55e');
    expect(styleText).toContain('--radius:10px');
    expect(styleText).toContain('.custom-ok { color: red; }');
    expect(styleText).not.toContain('</style>');

    // 2. Auto-expand thinking once & auto-collapse completed MCP once (not running MCP)
    expect(thinkClicks).toBe(1);
    expect(mcpDoneClicks).toBe(1);
    expect(mcpRunClicks).toBe(0);

    // 3. Sidebar 4-pack: date, active monitor group, per-project fold, pinned narrow overview
    expect(document.querySelector(`[data-cascade-id="${CID}"] [data-zg="row-date"]`)?.textContent).toBe('12/06');
    const activeGroup = document.querySelector('[data-zg="active-group"]');
    expect(activeGroup?.textContent).toContain('进行中 (2)');
    // Swarm workers and subagents are counted on the conversation that started them, not listed.
    const agItems = [...(activeGroup?.querySelectorAll('.zg-ag__item') ?? [])];
    expect(agItems.map((b) => b.querySelector('.zg-ag__title')?.textContent)).toEqual(['Current Chat', 'Running Chat']);
    expect(agItems[0]!.querySelector('.zg-sub')).toBeNull();
    expect(agItems[1]!.querySelector('.zg-sub')?.textContent).toBe('4');
    expect(document.querySelector(`[data-cascade-id="${OTHER3}"]`)?.hasAttribute('data-zg-folded')).toBe(true);
    const moreBtn = document.querySelector('[data-zg="proj-more"]') as HTMLButtonElement | null;
    expect(moreBtn).not.toBeNull();
    moreBtn!.click();
    expect(document.querySelector(`[data-cascade-id="${OTHER3}"]`)?.hasAttribute('data-zg-folded')).toBe(false);
    expect(document.documentElement.hasAttribute('data-zg-ov-pin')).toBe(true);

    // 4. Quota popover: Gemini dual side-by-side hides Claude & shows 7-day pace ticks
    const quotaChip = document.querySelector('[data-zg-chip="quota"]') as HTMLButtonElement;
    quotaChip.click();
    const qPop = document.querySelector('.zg-pop')!;
    expect(qPop.querySelector('.zg-qdual')).not.toBeNull();
    expect(qPop.textContent).toContain('Gemini');
    expect(qPop.textContent).not.toContain('Claude');
    expect(qPop.querySelector('.zg-bar__ref')).not.toBeNull();
    expect(qPop.querySelectorAll('.zg-bar__ticks span')).toHaveLength(7);

    // 5. Git branch switcher popover: search & switch
    const gitChip = document.querySelector('.zg-foot-git') as HTMLButtonElement;
    gitChip.click();
    await wait(50);
    const filter = document.querySelector('.zg-git-filter') as HTMLInputElement;
    expect(filter).not.toBeNull();
    filter.value = 'feat';
    filter.dispatchEvent(new Event('input'));
    const items = [...document.querySelectorAll('.zg-git-item')];
    expect(items).toHaveLength(1);
    expect(items[0]!.textContent).toContain('feat/m3');
    (items[0] as HTMLButtonElement).click();
    await wait(50);
    expect(sent.some((m) => m.op === 'gitSwitch' && m.args?.branch === 'feat/m3')).toBe(true);

    // 6. Stream stall alert appears after 1s of silence while running
    await wait(1150);
    expect(document.querySelector('[data-zg="stall"]')).not.toBeNull();
  });
});
