// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { CONFLICT_PROBE, runtimeSource } from '../src/native/bridge';
import { translationFor } from '../src/native/i18n';
import type { NativeRuntimeApi, RuntimeConfig, RuntimeStats } from '../src/native/runtime';

const flush = () => new Promise((r) => setTimeout(r, 0));
const api = () => (globalThis as unknown as { __zerogNative?: NativeRuntimeApi }).__zerogNative;

const config = (over: Partial<RuntimeConfig['translate']> = {}, version = 't1'): RuntimeConfig => ({
  version,
  translate: {
    lang: 'zh-CN',
    dict: { Settings: '设置', 'New chat': '新建聊天', Inbox: ['收件箱', 'control'], Hide: ['隐藏', 'menu'], Search: '搜索' },
    templates: [
      ['^Thought for (.+)$', '', '思考了 {1|dur}'],
      ['^(\\d+) tasks? running$', '', '{1} 个任务运行中'],
      ['^Open (.+)$', '', '打开{1|t}'],
    ],
    units: { s: '秒', m: '分钟', h: '小时', d: '天', w: '周', mo: '个月', y: '年' },
    ...over,
  },
});

/** Runs the exact string the bridge injects, so serialisation is tested too. */
function inject(cfg: RuntimeConfig): RuntimeStats {
  return (0, eval)(runtimeSource(cfg)) as RuntimeStats;
}

afterEach(() => {
  api()?.dispose();
  document.body.innerHTML = '';
});

describe('native runtime', () => {
  it('translates exact UI strings and keeps surrounding whitespace', () => {
    document.body.innerHTML = '<nav><span> Settings </span><button>New chat</button><span>Unknown label</span></nav>';
    const stats = inject(config());
    expect(document.querySelector('span')!.textContent).toBe(' 设置 ');
    expect(document.querySelector('button')!.textContent).toBe('新建聊天');
    expect(document.querySelectorAll('span')[1]!.textContent).toBe('Unknown label');
    expect(stats.applied).toBe(2);
    expect(stats.active).toBe(true);
    expect(stats.lang).toBe('zh-CN');
  });

  it('applies dynamic templates, including durations and nested lookups', () => {
    document.body.innerHTML = '<p id="a">Thought for 1m 5s</p><p id="b">3 tasks running</p><p id="c">Open Settings</p>';
    inject(config());
    expect(document.getElementById('a')!.textContent).toBe('思考了 1 分钟 5 秒');
    expect(document.getElementById('b')!.textContent).toBe('3 个任务运行中');
    expect(document.getElementById('c')!.textContent).toBe('打开设置');
  });

  it('matches strings React split into sibling text nodes, and follows updates', async () => {
    document.body.innerHTML = '<p id="p"></p><p id="q"></p>';
    const p = document.getElementById('p')!;
    p.append('3', ' tasks running');
    const q = document.getElementById('q')!;
    q.append('No ', 'automations', ' yet');
    inject(config({ dict: { 'No automations yet': '暂无自动化任务' } }));
    expect(p.textContent).toBe('3 个任务运行中');
    expect(q.textContent).toBe('暂无自动化任务');
    // The host updates only the number node.
    (p.firstChild as Text).nodeValue = '4';
    await flush();
    expect(p.textContent).toBe('4 个任务运行中');
    // …and to something unknown: everything goes back to the host's text.
    (q.childNodes[1] as Text).nodeValue = 'rules';
    await flush();
    expect(q.textContent).toBe('No rules yet');
    api()!.dispose();
    expect(p.textContent).toBe('4 tasks running');
  });

  it('respects menu and control scopes', () => {
    document.body.innerHTML = '<p id="p">Inbox</p><button id="b">Inbox</button><p id="h">Hide</p><div role="menu"><div role="menuitem" id="m">Hide</div></div>';
    inject(config());
    expect(document.getElementById('p')!.textContent).toBe('Inbox');
    expect(document.getElementById('b')!.textContent).toBe('收件箱');
    expect(document.getElementById('h')!.textContent).toBe('Hide');
    expect(document.getElementById('m')!.textContent).toBe('隐藏');
  });

  it('never touches conversation content, code, editable fields or titles', () => {
    document.body.innerHTML = [
      '<div data-markdown-root><p id="md">Settings</p></div>',
      '<div data-testid="user-input-step"><div data-testid="user-message-bubble"><span id="user">Settings</span></div><div data-testid="user-message-actions"><span id="act">Search</span></div></div>',
      '<nav><ol><li><span data-testid="breadcrumb-segment" role="button"><span id="crumb">Settings</span></span></li></ol></nav>',
      '<div contenteditable="true"><p id="edit">Settings</p></div>',
      '<pre id="pre">Settings</pre><code id="code">Search</code>',
      '<nav><a href="/c/123"><span id="title">Settings</span></a></nav>',
      '<div data-testid="conversation-row-sidebar"><span id="row">Search</span><button id="rowbtn">Settings</button></div>',
      '<span translate="no" id="no">Settings</span>',
      '<div role="option" data-testid="fastpick-item-90f744d9-5b52-4c37-b735-f7a8a99b059d"><span id="pick">Settings</span></div>',
      '<div role="option" data-testid="fastpick-item-open-settings"><span id="cmd">Search</span></div>',
      '<span id="ok">Settings</span>',
    ].join('');
    inject(config());
    expect(document.getElementById('act')!.textContent).toBe('搜索');
    expect(document.getElementById('cmd')!.textContent).toBe('搜索');
    for (const id of ['md', 'user', 'crumb', 'edit', 'pre', 'code', 'title', 'row', 'no', 'pick']) expect(document.getElementById(id)!.textContent, id).toMatch(/^(Settings|Search)$/);
    expect(document.getElementById('rowbtn')!.textContent).toBe('设置');
    expect(document.getElementById('ok')!.textContent).toBe('设置');
  });

  it('keeps 2.40 queued messages, side questions and invited project names as written, as well as older threads', () => {
    document.body.innerHTML = `
      <div data-queued-msg-id="1"><div><span title="Search">Settings</span></div><button>Search</button></div>
      <div data-testid="queued-message-drag-overlay">Settings</div>
      <div data-testid="side-question-question"><span>Search</span><span>Settings</span></div>
      <div data-testid="side-question-followup-user">Settings</div>
      <div data-testid="project-invite-row-123"><div><span class="truncate">Settings</span><span>Search</span></div></div>
      <div data-testid="teammate-message-bubble">Settings</div>
      <div data-testid="session-ref-title">Settings</div>`;
    inject(config());
    expect(document.body.textContent?.match(/Settings/g)).toHaveLength(7);
    expect(document.querySelector('[title]')!.getAttribute('title')).toBe('Search');
    expect(document.body.textContent?.match(/搜索/g)).toHaveLength(3);
  });

  it('translates 2.40 model, reset and invitation labels without changing names or counts', () => {
    document.body.innerHTML = '<p>Models for Fast</p><p>Out of quota · resets in 2h 15m</p><p>3 project invitations</p><p>Invited by @Zero</p>';
    inject({ version: 'test', translate: translationFor('zh-CN') });
    expect(Array.from(document.querySelectorAll('p'), (p) => p.textContent)).toEqual(['Fast 的模型', '额度已用完，2 小时 15 分钟后重置', '3 份项目邀请', '由 @Zero 邀请']);
  });

  it('translates a field placeholder but never what is typed in it', async () => {
    document.body.innerHTML = '<input id="i" placeholder="Search" value="Settings"><textarea id="t" placeholder="Search">Settings</textarea><div contenteditable="true"><span id="in" title="Search">Settings</span></div>';
    inject(config());
    const input = document.getElementById('i') as HTMLInputElement;
    const area = document.getElementById('t') as HTMLTextAreaElement;
    expect(input.placeholder).toBe('搜索');
    expect(input.value).toBe('Settings');
    expect(area.placeholder).toBe('搜索');
    expect(area.value).toBe('Settings');
    expect(document.getElementById('in')!.title).toBe('Search');
    const late = document.createElement('input');
    late.placeholder = 'Search';
    document.body.append(late);
    await flush();
    expect(late.placeholder).toBe('搜索');
  });

  it('translates title and placeholder but not aria-label', () => {
    document.body.innerHTML = '<button id="b" title="Settings" aria-label="Settings">x</button><div id="d" placeholder="Search"></div>';
    inject(config());
    const b = document.getElementById('b')!;
    expect(b.getAttribute('title')).toBe('设置');
    expect(b.getAttribute('aria-label')).toBe('Settings');
    expect(document.getElementById('d')!.getAttribute('placeholder')).toBe('搜索');
  });

  it('follows the host: new nodes, text updates and attribute changes', async () => {
    document.body.innerHTML = '<div id="root"><span id="t">Thought for 5s</span></div>';
    inject(config());
    const t = document.getElementById('t')!;
    expect(t.textContent).toBe('思考了 5 秒');
    // The host updates the same text node (React does this every second).
    t.firstChild!.nodeValue = 'Thought for 6s';
    await flush();
    expect(t.textContent).toBe('思考了 6 秒');
    // …or replaces it with something unknown: left alone.
    t.firstChild!.nodeValue = 'Compiling';
    await flush();
    expect(t.textContent).toBe('Compiling');
    const added = document.createElement('button');
    added.textContent = 'New chat';
    added.title = 'Search';
    document.getElementById('root')!.append(added);
    await flush();
    expect(added.textContent).toBe('新建聊天');
    expect(added.title).toBe('搜索');
    added.title = 'Settings';
    await flush();
    expect(added.title).toBe('设置');
  });

  it('restores the original text and attributes on dispose', async () => {
    document.body.innerHTML = '<span id="a">Settings</span><button id="b" title="Search">New chat</button>';
    inject(config());
    const added = document.createElement('span');
    added.textContent = 'Search';
    document.body.append(added);
    await flush();
    expect(added.textContent).toBe('搜索');
    api()!.dispose();
    expect(document.getElementById('a')!.textContent).toBe('Settings');
    expect(document.getElementById('b')!.textContent).toBe('New chat');
    expect(document.getElementById('b')!.title).toBe('Search');
    expect(added.textContent).toBe('Search');
    expect(api()).toBeUndefined();
    // Nothing is translated any more after dispose.
    const late = document.createElement('span');
    late.textContent = 'Settings';
    document.body.append(late);
    await flush();
    expect(late.textContent).toBe('Settings');
  });

  it('does not restore text the host changed after translation', () => {
    document.body.innerHTML = '<span id="a">Settings</span>';
    inject(config());
    const a = document.getElementById('a')!;
    a.firstChild!.nodeValue = 'Hosted';
    api()!.dispose();
    expect(a.textContent).toBe('Hosted');
  });

  it('gives the host’s own text and attributes back to ZeroG’s window components', () => {
    document.body.innerHTML = '<div id="d"><button id="b">Thought for 4s</button><p id="p"></p><input id="i" placeholder="Search"></div>';
    const p = document.getElementById('p')!;
    p.append('3', ' tasks running');
    inject(config());
    const b = document.getElementById('b')!;
    const i = document.getElementById('i')!;
    expect(b.textContent).toBe('思考了 4 秒');
    expect(p.textContent).toBe('3 个任务运行中');
    expect(i.getAttribute('placeholder')).toBe('搜索');
    expect(api()!.source(document.getElementById('d')!)).toBe('Thought for 4s3 tasks running');
    expect(api()!.source(b.firstChild!)).toBe('Thought for 4s');
    expect(api()!.sourceAttr(i, 'placeholder')).toBe('Search');
    expect(api()!.sourceAttr(i, 'title')).toBeNull();
    // Text the host writes after the translation is its own.
    (b.firstChild as Text).nodeValue = 'Working';
    expect(api()!.source(b)).toBe('Working');
  });

  it('re-injection of the same version reconfigures instead of stacking', () => {
    document.body.innerHTML = '<span id="a">Settings</span>';
    inject(config());
    const first = api();
    inject(config({ dict: { Settings: '設定' }, lang: 'zh-TW' }));
    expect(api()).toBe(first);
    expect(document.getElementById('a')!.textContent).toBe('設定');
    expect(api()!.stats().lang).toBe('zh-TW');
  });

  it('a new version replaces the old runtime cleanly', () => {
    document.body.innerHTML = '<span id="a">Settings</span>';
    inject(config({}, 'v1'));
    const first = api();
    inject(config({ dict: { Settings: '设置项' } }, 'v2'));
    expect(api()).not.toBe(first);
    expect(api()!.version).toBe('v2');
    expect(document.getElementById('a')!.textContent).toBe('设置项');
    api()!.dispose();
    expect(document.getElementById('a')!.textContent).toBe('Settings');
  });

  it('with translation off nothing runs', () => {
    document.body.innerHTML = '<span id="a">Settings</span>';
    const stats = inject({ version: 't1', translate: null });
    expect(stats.active).toBe(false);
    expect(document.getElementById('a')!.textContent).toBe('Settings');
  });

  it('collects untranslated UI strings only when asked', async () => {
    document.body.innerHTML = '<button>Open Folder</button><div data-markdown-root><p>Model said hello</p></div>';
    inject({ ...config(), collectMisses: true });
    expect(api()!.misses()).toEqual(['Open Folder']);
  });

  it('works with the real zh-CN and zh-TW tables', () => {
    document.body.innerHTML = '<span id="a">Settings</span><span id="b">Ran 3 commands</span><span id="c">Resets in 2h 5m</span><span id="d">8d ago</span><button id="e">Extra High</button><span id="f">Small holiday details through Jan 1</span><span id="g">Leaving on March 3, 2027</span>';
    inject({ version: 'real', translate: translationFor('zh-CN') });
    expect(document.getElementById('a')!.textContent).not.toBe('Settings');
    expect(document.getElementById('b')!.textContent).toBe('运行了 3 条命令');
    expect(document.getElementById('c')!.textContent).toBe('2 小时 5 分钟后重置');
    expect(document.getElementById('d')!.textContent).toBe('8 天前');
    expect(document.getElementById('e')!.textContent).toBe('超高');
    expect(document.getElementById('f')!.textContent).toBe('节日小装饰（持续到 1 月 1 日）');
    expect(document.getElementById('g')!.textContent).toBe('将于 2027 年 3 月 3 日下线。');
    inject({ version: 'real', translate: translationFor('zh-TW') });
    expect(document.getElementById('b')!.textContent).toBe('執行了 3 條命令');
    expect(document.getElementById('c')!.textContent).toBe('2 小時 5 分鐘後重置');
  });

  it('works with the real tables of the other languages: texts, counts, durations and dates in local form', () => {
    document.body.innerHTML = '<span id="a">Settings</span><span id="b">Ran 3 commands</span><span id="c">Resets in 2h 5m</span><span id="g">Leaving on March 3, 2027</span><button id="e">Extra High</button>';
    const text = (id: string) => document.getElementById(id)!.textContent;
    inject({ version: 'real', translate: translationFor('ja') });
    expect(text('a')).toBe('設定');
    expect(text('b')).toBe('3 件のコマンドを実行');
    expect(text('c')).toBe('2 時間 5 分後にリセット');
    expect(text('g')).toBe('2027年3月3日に提供終了予定です。');
    expect(text('e')).toBe('最高');
    inject({ version: 'real', translate: translationFor('fr') });
    expect(text('b')).toBe('Commandes exécutées : 3');
    expect(text('c')).toBe('Réinitialisation dans 2 h 5 min');
    expect(text('g')).toBe('Retrait prévu le 3/3/2027.');
    // Switching back to English puts the page's own text back.
    inject({ version: 'real', translate: null });
    expect(text('a')).toBe('Settings');
    expect(text('c')).toBe('Resets in 2h 5m');
  });
});

describe('quota and banked-reset strings', () => {
  it('translates the usage popover and the composed Gemini labels', () => {
    document.body.innerHTML = [
      '<span id="a">5h limit</span><span id="b">Weekly limit</span><span id="c">Daily limit</span>',
      '<span id="d">Gemini 5h + Weekly</span><span id="e">Gemini 5-hour and weekly limits</span>',
      '<span id="f">Redeemed Gemini quota reset! Gemini 5-hour and weekly limits are back to 100%.</span>',
      '<span id="g">3 banked resets</span><span id="h">2 agents are busy</span>',
    ].join('');
    inject({ version: 'real', translate: translationFor('zh-CN') });
    const text = (id: string) => document.getElementById(id)!.textContent;
    expect(text('a')).toBe('5 小时限额');
    expect(text('b')).toBe('周限额');
    expect(text('c')).toBe('每日限额');
    expect(text('d')).toBe('Gemini 5 小时 + 每周');
    expect(text('e')).toBe('Gemini 5 小时和每周限额');
    expect(text('f')).toBe('已兑换Gemini 额度重置！Gemini 5 小时和每周限额已恢复到 100%。');
    expect(text('g')).toBe('3 次储备重置');
    expect(text('h')).toBe('2 个智能体繁忙');
  });

  it('nested lookups stop after one level', () => {
    document.body.innerHTML = '<span id="x">Redeemed Something unknown! Gemini 5-hour and weekly limits are back to 100%.</span>';
    inject({ version: 'real', translate: translationFor('zh-CN') });
    expect(document.getElementById('x')!.textContent).toBe('Redeemed Something unknown! Gemini 5-hour and weekly limits are back to 100%.');
  });
});

describe('native runtime with a custom dictionary', () => {
  it('re-translates in place when the dictionary changes, and puts back text an entry no longer covers', () => {
    document.body.innerHTML = '<nav><span id="s">Settings</span><span id="k">Knowledge</span></nav>';
    inject(config());
    expect(document.getElementById('s')!.textContent).toBe('设置');
    expect(document.getElementById('k')!.textContent).toBe('Knowledge');
    // The user's wording over the built-in one, plus a text the built-in table lacks.
    api()!.configure(config({ dict: { ...config().translate!.dict, Settings: '偏好设置', Knowledge: '知识库' } }));
    expect(document.getElementById('s')!.textContent).toBe('偏好设置');
    expect(document.getElementById('k')!.textContent).toBe('知识库');
    // The entry removed again: the original English comes back.
    api()!.configure(config());
    expect(document.getElementById('s')!.textContent).toBe('设置');
    expect(document.getElementById('k')!.textContent).toBe('Knowledge');
  });

  it('translates a language that has only custom entries, leaving durations in English', () => {
    document.body.innerHTML = '<span id="s">Settings</span><span id="o">Other</span>';
    inject({ version: 't', translate: translationFor('it', { dict: { Settings: 'Impostazioni' }, revision: 1 }) });
    expect(document.getElementById('s')!.textContent).toBe('Impostazioni');
    expect(document.getElementById('o')!.textContent).toBe('Other');
  });

  it('collects untranslated texts on an empty table', () => {
    document.body.innerHTML = '<nav><button>Agent Manager</button><span>Planning mode</span><span>x</span></nav>';
    inject({ version: 't', translate: { lang: 'ko', dict: {}, templates: [], units: {} }, collectMisses: true });
    expect(api()!.misses().sort()).toEqual(['Agent Manager', 'Planning mode']);
  });
});

describe('coexistence with other window plugins and mutation loop breakers', () => {
  it('skips ZeroG and third-party plugin DOM roots and externally owned attributes', () => {
    document.body.innerHTML = [
      '<div data-zg="bar"><span id="zg">Settings</span><button id="zg-btn" title="Search">New chat</button></div>',
      '<div data-agy-powertools-root><span id="pt">Settings</span><button id="pt-btn" title="Search">New chat</button></div>',
      '<div data-agy-beta-root><span id="beta">Settings</span></div>',
      '<button id="owned" title="Search" data-agy-original-title="Search">New chat</button>',
      '<span id="host">Settings</span>',
    ].join('');
    inject(config());
    expect(document.getElementById('zg')!.textContent).toBe('Settings');
    expect(document.getElementById('zg-btn')!.getAttribute('title')).toBe('Search');
    expect(document.getElementById('pt')!.textContent).toBe('Settings');
    expect(document.getElementById('pt-btn')!.getAttribute('title')).toBe('Search');
    expect(document.getElementById('beta')!.textContent).toBe('Settings');
    expect(document.getElementById('owned')!.getAttribute('title')).toBe('Search');
    expect(document.getElementById('owned')!.textContent).toBe('新建聊天');
    expect(document.getElementById('host')!.textContent).toBe('设置');
  });

  it('yields a text node when another observer keeps rewriting it back, without freezing or stopping other nodes', async () => {
    document.body.innerHTML = '<span id="fight">Settings</span><span id="ok">New chat</span>';
    const fight = document.getElementById('fight')!;
    let reverts = 0;
    const other = new MutationObserver(() => {
      if (fight.firstChild && fight.firstChild.nodeValue !== 'Settings' && reverts < 200) {
        reverts++;
        fight.firstChild.nodeValue = 'Settings';
      }
    });
    other.observe(fight, { characterData: true, childList: true, subtree: true });
    try {
      inject(config());
      await flush();
      expect(reverts).toBeLessThanOrEqual(10);
      expect(fight.textContent).toBe('Settings');
      expect(api()!.stats().active).toBe(true);
      expect(api()!.stats().tripped).toBeNull();
      // Other unrelated UI nodes still translate normally.
      const extra = document.createElement('button');
      extra.textContent = 'Search';
      document.body.append(extra);
      await flush();
      expect(extra.textContent).toBe('搜索');
    } finally {
      other.disconnect();
    }
  });

  it('yields an attribute when another observer keeps reverting it, without freezing', async () => {
    document.body.innerHTML = '<button id="b" title="Search">x</button>';
    const btn = document.getElementById('b')!;
    let reverts = 0;
    const other = new MutationObserver(() => {
      if (btn.getAttribute('title') !== 'Search' && reverts < 200) {
        reverts++;
        btn.setAttribute('title', 'Search');
      }
    });
    other.observe(btn, { attributes: true, attributeFilter: ['title'] });
    try {
      inject(config());
      await flush();
      expect(reverts).toBeLessThanOrEqual(10);
      expect(btn.getAttribute('title')).toBe('Search');
      expect(api()!.stats().active).toBe(true);
    } finally {
      other.disconnect();
    }
  });

  it('trips and pauses translation on a mutation-driven node replacement storm', async () => {
    document.body.innerHTML = '<div id="box"><span>Settings</span></div>';
    const box = document.getElementById('box')!;
    let cycles = 0;
    const storm = new MutationObserver(() => {
      if (cycles < 200 && box.textContent === '设置') {
        cycles++;
        const next = document.createElement('span');
        next.textContent = 'Settings';
        box.replaceChildren(next);
      }
    });
    storm.observe(box, { characterData: true, childList: true, subtree: true });
    try {
      inject(config());
      await flush();
      expect(cycles).toBeLessThan(40);
      expect(api()!.stats().active).toBe(false);
      expect(api()!.stats().tripped).toContain('translation paused');
    } finally {
      storm.disconnect();
    }
  });

  it('CONFLICT_PROBE detects third-party window globals and DOM markers without mutating the page', () => {
    const g = globalThis as unknown as Record<string, unknown>;
    expect((0, eval)(CONFLICT_PROBE)).toBeNull();
    g.__agyPowertools = {};
    try {
      expect((0, eval)(CONFLICT_PROBE)).toBe('agy-powertools');
    } finally {
      delete g.__agyPowertools;
    }
    expect((0, eval)(CONFLICT_PROBE)).toBeNull();
    document.body.innerHTML = '<div data-agy-powertools-root></div>';
    expect((0, eval)(CONFLICT_PROBE)).toBe('agy-powertools');
  });
});
