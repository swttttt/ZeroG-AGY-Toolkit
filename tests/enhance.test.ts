import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NativeBridge, validRoute } from '../src/native/bridge';
import { ENHANCE_BINDING, enhanceConfig, enhanceWanted } from '../src/native/enhance';
import { ENHANCE_STRINGS } from '../src/native/enhance-strings';
import { HttpError } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import { callsReply, createNativeServices, recentSpeed, taskOf, turnUsages, type NativeUpdater } from '../src/server/native-services';
import { openCommand, revealCommand, revealablePath } from '../src/server/reveal';
import { localDay } from '../src/core/usage';
import type { CompactStep } from '../src/agents/steps';
import type { GenerationRecord } from '../src/telemetry/generations';
import { DEFAULT_SETTINGS, SettingsStore } from '../src/server/store/settings';
import { DEFAULT_NATIVE_UI, LOCALES, MAX_NATIVE_CALLS, MAX_TASK_TRAIL, type NativeTodayReply, type NativeUpdate, type SessionSummary, type Settings } from '../src/shared/api';
import { canonical, formatShortcut, fromEvent, needsModifier, parseKeycap, shortcutConflicts, shortcutParts, validShortcut } from '../src/shared/shortcuts';
import { metadata, SESSION_ID, session } from './helpers';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });

describe('in-window strings', () => {
  const base = Object.keys(ENHANCE_STRINGS['zh-CN']).sort();
  const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

  it('every language has every key with the same placeholders', () => {
    for (const l of LOCALES) {
      expect(Object.keys(ENHANCE_STRINGS[l]).sort(), l).toEqual(base);
      for (const k of base) expect(params(ENHANCE_STRINGS[l][k as keyof (typeof ENHANCE_STRINGS)['en']]), `${l}.${k}`).toEqual(params(ENHANCE_STRINGS['zh-CN'][k as keyof (typeof ENHANCE_STRINGS)['en']]));
    }
  });

  it('covers every key the runtime asks for', () => {
    // The runtime and its modules in src/native/enhance/.
    const modules = join(__dirname, '../src/native/enhance');
    const src = [join(__dirname, '../src/native/enhance-runtime.ts'), ...readdirSync(modules).map((f) => join(modules, f))].map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(src).toContain("t('chartNoCalls')");
    const used = new Set<string>();
    for (const m of src.matchAll(/\bt\('([A-Za-z_]+)'/g)) used.add(m[1]!);
    for (const m of src.matchAll(/:\s*'(k[A-Z][a-z]+)'/g)) used.add(m[1]!);
    for (const m of src.matchAll(/'(cmd[A-Z]\w+)'/g)) used.add(m[1]!);
    for (const s of ['ok', 'notice', 'warn', 'critical']) used.add(`sev_${s}`);
    for (const s of ['official', 'parsed', 'estimated']) used.add(`tier_${s}`);
    const missing = [...used].filter((k) => !(k in ENHANCE_STRINGS['zh-CN']));
    expect(missing).toEqual([]);
  });
});

describe('shortcuts', () => {
  it('accepts canonical notation only', () => {
    expect(validShortcut('Mod+Shift+K')).toBe(true);
    expect(validShortcut('Alt+ArrowUp')).toBe(true);
    expect(validShortcut('')).toBe(true);
    expect(validShortcut('Shift+Mod+K')).toBe(false);
    expect(validShortcut('Mod+Mod+K')).toBe(false);
    expect(validShortcut('Mod+ä')).toBe(false);
  });

  it('reads key events by physical key and maps Mod per platform', () => {
    const e = { key: 'k', code: 'KeyK', ctrlKey: true, altKey: false, shiftKey: true, metaKey: false };
    expect(fromEvent(e, false)).toBe('Mod+Shift+K');
    expect(fromEvent({ ...e, ctrlKey: false, metaKey: true }, true)).toBe('Mod+Shift+K');
    expect(fromEvent({ ...e, key: 'Shift', code: 'ShiftLeft' }, false)).toBeNull();
    expect(needsModifier('K')).toBe(true);
    expect(needsModifier('Shift+K')).toBe(true);
    expect(needsModifier('F6')).toBe(false);
    expect(canonical('Mod+K', true)).toBe('Meta+K');
    expect(canonical('Mod+K', false)).toBe('Ctrl+K');
  });

  it('formats like Antigravity does', () => {
    expect(formatShortcut('Mod+Shift+K', false)).toBe('Ctrl+Shift+K');
    expect(formatShortcut('Mod+Shift+K', true)).toBe('⌘⇧K');
    expect(shortcutParts('Alt+ArrowUp', false)).toEqual(['Alt', '↑']);
    expect(parseKeycap('Ctrl+N', false)).toBe('Mod+N');
    expect(parseKeycap('⌘⇧P', true)).toBe('Mod+Shift+P');
    expect(parseKeycap('not a key', false)).toBeNull();
  });

  it('finds duplicates and clashes with Antigravity', () => {
    const c = shortcutConflicts({ palette: 'Mod+Shift+K', quickActions: 'Mod+Shift+K', focusInput: 'Mod+L', prevTurn: 'Alt+P' }, false, ['Alt+P']);
    expect(c.palette).toEqual({ value: 'Mod+Shift+K', with: 'quickActions' });
    expect(c.quickActions).toEqual({ value: 'Mod+Shift+K', with: 'palette' });
    expect(c.focusInput?.with).toBe('host');
    expect(c.prevTurn?.with).toBe('host');
    // Ctrl on a Mac is not ⌘: no clash there.
    expect(shortcutConflicts({ palette: 'Ctrl+N' }, true)).toEqual({});
  });
});

describe('native UI settings', () => {
  it('fills options added later and keeps the user’s own', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-set-'));
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ version: 1, settings: { nativeUi: { footer: false, shortcuts: { palette: 'Mod+Shift+P' } } } }));
    const store = new SettingsStore(dir);
    const s = await store.load();
    expect(s.nativeUi.footer).toBe(false);
    expect(s.nativeUi.inputBar).toBe(true);
    expect(s.nativeUi.shortcuts.palette).toBe('Mod+Shift+P');
    expect(s.nativeUi.shortcuts.prevTurn).toBe('Alt+ArrowUp');
  });

  it('rejects CSS injection in fonts and bad shortcuts', async () => {
    const store = new SettingsStore(mkdtempSync(join(tmpdir(), 'zerog-set-')));
    await store.load();
    const ui = store.get().nativeUi;
    await expect(store.update({ nativeUi: { ...ui, fontFamily: 'x;} body{display:none' } })).rejects.toThrow();
    await expect(store.update({ nativeUi: { ...ui, codeFont: 'url(http://a)' } })).rejects.toThrow();
    await expect(store.update({ nativeUi: { ...ui, fontSize: 40 } })).rejects.toThrow();
    await expect(store.update({ nativeUi: { ...ui, shortcuts: { ...ui.shortcuts, palette: 'Shift+Mod+K' } } })).rejects.toThrow();
    const ok = await store.update({ nativeUi: { ...ui, fontFamily: '"HarmonyOS Sans SC", sans-serif', fontSize: 15 } });
    expect(ok.nativeUi.fontFamily).toBe('"HarmonyOS Sans SC", sans-serif');
  });
  it('keeps the effect settings in range and passes them to the window', async () => {
    const store = new SettingsStore(mkdtempSync(join(tmpdir(), 'zerog-set-')));
    await store.load();
    const ui = store.get().nativeUi;
    expect([ui.effectLevel, ui.effectPalette, ui.effectSpeed]).toEqual(['standard', 'orbit', 100]);
    await expect(store.update({ nativeUi: { ...ui, effectSpeed: 30 } })).rejects.toThrow();
    await expect(store.update({ nativeUi: { ...ui, effectSpeed: 250 } })).rejects.toThrow();
    await expect(store.update({ nativeUi: { ...ui, effectLevel: 'loud' as never } })).rejects.toThrow();
    await expect(store.update({ nativeUi: { ...ui, effectPalette: 'neon' as never } })).rejects.toThrow();
    const ok = await store.update({ nativeUi: { ...ui, effectLevel: 'bold', effectPalette: 'host', effectSpeed: 150 } });
    expect(enhanceConfig(ok, 't', 'win32')!.effects).toEqual({ level: 'bold', palette: 'host', speed: 150, hideSpinner: true });
  });
});

describe('component config', () => {
  const off: Settings['nativeUi'] = { ...DEFAULT_NATIVE_UI, inputBar: false, overview: false, runGlow: false, rowGlow: false, phaseOrb: false, footer: false, sidebar: false, turnSummary: false, turnRail: false, modelQuota: false, quickActions: false, todayUsage: false, titleUnread: false, fileMenu: false, pasteToFile: false, palette: false, replyStats: false, quotaHalo: false };

  it('is off only when every component and style option is off', () => {
    expect(enhanceWanted({ ...DEFAULT_SETTINGS, nativeUi: off })).toBe(false);
    expect(enhanceConfig({ ...DEFAULT_SETTINGS, nativeUi: off }, 't')).toBeNull();
    expect(enhanceWanted({ ...DEFAULT_SETTINGS, nativeUi: { ...off, density: 'compact' } })).toBe(true);
  });

  it('carries the language, platform and binding', () => {
    const c = enhanceConfig({ ...DEFAULT_SETTINGS, language: 'ja' }, '1.0', 'darwin')!;
    expect(c.mac).toBe(true);
    expect(c.lang).toBe('ja');
    expect(c.binding).toBe(ENHANCE_BINDING);
    expect(c.strings.palTitle).toBe(ENHANCE_STRINGS.ja.palTitle);
    expect(c.version.startsWith('1.0+')).toBe(true);
  });
});

describe('open in ZeroG', () => {
  it('accepts only ZeroG page names with a simple query', () => {
    expect(validRoute('sessions?id=11111111-2222-4333-8444-555555555555')).toBe(true);
    expect(validRoute('')).toBe(true);
    expect(validRoute('settings?section=native')).toBe(true);
    expect(validRoute('javascript:alert(1)')).toBe(false);
    expect(validRoute('../x')).toBe(false);
    expect(validRoute('a?b=<script>')).toBe(false);
  });

  it('hands each request to waiting panels once', async () => {
    const bridge = new NativeBridge({ version: 't', dataDir: mkdtempSync(join(tmpdir(), 'zerog-nav-')), settings: () => DEFAULT_SETTINGS, log: quiet, env: {} });
    expect(await bridge.nextNavigation(0, 10)).toEqual({ seq: 0, route: null });
    const waiting = bridge.nextNavigation(0, 5000);
    bridge.navigate('quota');
    const got = await waiting;
    expect(got.route).toBe('quota');
    // Numbers grow across restarts, so a panel that remembers an older one still follows.
    expect(got.seq).toBeGreaterThan(Date.now() - 60_000);
    expect(await bridge.nextNavigation(got.seq, 10)).toEqual({ seq: got.seq, route: null });
    // A panel opened right after the click still gets it.
    expect(await bridge.nextNavigation(0, 10)).toEqual({ seq: got.seq, route: 'quota' });
    await bridge.shutdown();
  });

  it('opens a conversation in Antigravity only through an attached window', async () => {
    const bridge = new NativeBridge({ version: 't', dataDir: mkdtempSync(join(tmpdir(), 'zerog-open-')), settings: () => DEFAULT_SETTINGS, log: quiet, env: {} });
    expect(await bridge.openConversation(SESSION_ID)).toEqual({ opened: false });
    await bridge.shutdown();
  });

  it('shows system notifications only through an attached window', async () => {
    const bridge = new NativeBridge({ version: 't', dataDir: mkdtempSync(join(tmpdir(), 'zerog-notify-')), settings: () => DEFAULT_SETTINGS, log: quiet, env: {} });
    expect(await bridge.notify([{ kind: 'test' }], true)).toBe('no-window');
    await bridge.shutdown();
  });
});

describe('in-window services', () => {
  const OTHER = '99999999-2222-4333-8444-555555555555';
  function setup(
    extra: {
      quotaHistory?: unknown;
      resetTime?: string;
      steps?: CompactStep[];
      more?: SessionSummary[];
      meta?: (id: string) => unknown;
      settings?: Partial<Settings>;
      reveal?: (path: string) => Promise<'ok' | 'missing'>;
      openFile?: (path: string) => Promise<'ok' | 'revealed' | 'missing'>;
      clipboard?: (text: string) => Promise<boolean>;
      failList?: () => boolean;
      failSteps?: () => boolean;
      updates?: NativeUpdater;
    } = {},
  ) {
    const running = session({ id: OTHER, title: 'Busy', running: true, status: 'CASCADE_RUN_STATUS_RUNNING', stepCount: 3, lastUserInputAt: '2026-12-06T01:00:00.000Z' });
    const idle = session({ title: 'Report draft', stepCount: 4, workspaces: ['proj'] });
    const routes = new Map();
    const calls: string[] = [];
    routes.set('GET /api/explorer/export', async ({ url }: { url: URL }) => {
      const q = url.searchParams;
      calls.push(`export ${q.get('format')} ${q.get('ids')} tools=${q.get('tools')} thinking=${q.get('thinking')}`);
      return { kind: 'file', contentType: 'text/markdown', filename: 'zerog-conversation-1111.md', data: q.get('ids') === OTHER ? 'x'.repeat(2_000_001) : '# Report\n' };
    });
    routes.set('POST /api/explorer/marks', async ({ body }: { body: () => Promise<unknown> }) => {
      const b = (await body()) as { ids: string[]; starred: boolean };
      calls.push(`mark ${b.starred}`);
      return { kind: 'json', data: { updated: b.ids, failed: [] } };
    });
    routes.set('POST /api/explorer/fork', async ({ body }: { body: () => Promise<unknown> }) => {
      const b = (await body()) as { step: number; confirm: boolean };
      calls.push(`fork ${b.step} ${b.confirm}`);
      return { kind: 'json', data: { newId: OTHER, step: b.step, warnings: [] } };
    });
    const data = mkdtempSync(join(tmpdir(), 'zerog-svc-'));
    let settings: Settings = { ...DEFAULT_SETTINGS, ...extra.settings };
    const services = createNativeServices({
      paths: { appDataDir: data, dataDir: data } as never,
      adapter: { steps: vi.fn(async () => []) } as never,
      telemetry: { metadata: async (id: string) => (extra.meta?.(id) as never) ?? { metadata: { generatorMetadata: [] }, stepTimes: new Map() } } as never,
      settings: { get: () => settings, update: async (p: Partial<Settings>) => (settings = { ...settings, ...p }) } as never,
      tracker: {
        steps: async () => {
          if (extra.failSteps?.()) throw new Error('steps: timed out');
          return extra.steps ?? [];
        },
      } as never,
      log: quiet,
      routes,
      host: async () => ({ quota: [{ name: 'Gemini', description: 'Models within this group: Gemini 3.1 Pro, Gemini 3 Flash', buckets: [{ id: 'a', label: '5h', window: '5h', remainingFraction: 0.4, resetTime: extra.resetTime ?? '2026-12-06T05:00:00.000Z' }] }] }) as never,
      sessions: async () => {
        if (extra.failList?.()) throw new Error('GetAllCascadeTrajectories: timed out');
        return [running, idle, ...(extra.more ?? [])];
      },
      workspacePath: (_l, raw) => raw,
      downloadsDir: data,
      quotaHistory: extra.quotaHistory as never,
      reveal: extra.reveal ?? (async () => 'ok'),
      openFile: extra.openFile ?? (async () => 'ok'),
      clipboard: extra.clipboard ?? (async () => true),
      ...(extra.updates ? { updates: () => extra.updates! } : {}),
    });
    return { services, calls, data, routes, settings: () => settings };
  }

  it('feeds quota groups, running rows and the open conversation', async () => {
    const { services } = setup();
    const feed = await services.feed(SESSION_ID);
    expect(feed.quota).toEqual([{ name: 'Gemini', models: ['Gemini 3.1 Pro', 'Gemini 3 Flash'], buckets: [{ window: '5h', remaining: 0.4, resetAt: '2026-12-06T05:00:00.000Z' }] }]);
    expect(Object.keys(feed.rows)).toEqual(['99999999-2222-4333-8444-555555555555']);
    expect(feed.rows['99999999-2222-4333-8444-555555555555']).toMatchObject({ state: 'running', since: '2026-12-06T01:00:00.000Z' });
    expect(feed.conversation).toMatchObject({ id: SESSION_ID, title: 'Report draft', stepCount: 4, workspace: { path: 'proj', name: 'proj' }, marks: { starred: false } });
    expect((await services.feed(null)).conversation).toBeNull();
  });

  it('adds the pace and forecast from recorded readings to each quota bucket', async () => {
    const now = Date.now();
    const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
    const reading = (h: number, remaining: number) => ({ at: at(h), samples: [{ key: 'Gemini|a', group: 'Gemini', label: '5h', window: '5h', remaining }] });
    // 0.1 an hour over the last two hours; 0.4 left lasts 4 h and the reset is 5 h away.
    const history = [reading(2, 0.6), reading(1.5, 0.55), reading(1, 0.5), reading(0.5, 0.45)];
    const { services } = setup({ quotaHistory: { list: () => history }, resetTime: new Date(now + 5 * 3_600_000).toISOString() });
    const [b] = (await services.feed(null)).quota![0]!.buckets;
    expect(b!.pace!.perHour).toBeCloseTo(0.1, 2);
    expect(b!.forecast).toMatchObject({ beforeReset: true });
    expect(Math.abs(Date.parse(b!.forecast!.emptyAt!) - (now + 4 * 3_600_000))).toBeLessThan(60_000);
    // Without recorded readings there is nothing to estimate from.
    const [plain] = (await setup().services.feed(null)).quota![0]!.buckets;
    expect(plain!.pace).toBeUndefined();
    expect(plain!.forecast).toBeUndefined();
  });

  it('reports speed as a median and leaves out output that arrived in one burst', () => {
    const rec = (output: number, streamMs: number, ttftMs = 8000) => ({ sessionId: SESSION_ID, model: 'm', input: 1, cacheRead: 0, output, thinking: 0, ttftMs, streamMs, contextUsed: 0, contextMax: 0, checkpointIndex: 0, retries: 0 }) as GenerationRecord;
    // The real case: 252 tokens timed at 68 ms would read as 3,706 tok/s.
    const speed = recentSpeed([rec(1000, 10_000), rec(1500, 10_000), rec(2000, 10_000), rec(252, 68)]);
    expect(speed).toMatchObject({ tps: 150, samples: 3, ttftMs: 8000 });
    expect(recentSpeed([rec(252, 68), rec(10, 500)])).toBeUndefined();
    const many = Array.from({ length: 9 }, (_, i) => rec(100 * (i + 1), 1000));
    expect(recentSpeed(many)).toMatchObject({ samples: 5, tps: 700 });
  });

  it('gives each turn its own calls by step, with the cost only when every call has a price', () => {
    const rec = (stepIndex: number, over: Partial<GenerationRecord> = {}) =>
      ({ sessionId: SESSION_ID, ordinal: stepIndex, stepIndex, model: 'gemini-3.8-flash', modelLabel: 'Gemini 3.8 Flash', input: 100, cacheRead: 900, output: 50, thinking: 0, ttftMs: 1000, streamMs: 2000, contextUsed: 0, contextMax: 0, checkpointIndex: 0, retries: 0, ...over }) as GenerationRecord;
    const turns = [{ step: 0, endStep: 4 }, { step: 5, endStep: 9 }, { step: 10, endStep: 12 }];
    const records = [rec(1), rec(3, { retries: 2, output: 150 }), rec(4, { modelLabel: 'Claude Sonnet 5', model: 'claude-sonnet-5' }), rec(6), rec(-1), rec(40)];
    const price = (r: GenerationRecord) => (r.model.startsWith('claude') ? undefined : 0.01);
    const [a, b, c] = turnUsages(records, turns, price);
    expect(a).toMatchObject({ calls: 3, input: 300, cacheRead: 2700, output: 250, retries: 2, models: [{ label: 'Gemini 3.8 Flash', calls: 2 }, { label: 'Claude Sonnet 5', calls: 1 }], ttftMs: 1000 });
    // One call without a price: a partial sum would mislead, so no cost.
    expect(a!.usd).toBeUndefined();
    expect(b).toMatchObject({ calls: 1, usd: 0.01, tps: 25 });
    // Calls outside every listed turn (and ones without a step) count nowhere.
    expect(c).toBeUndefined();
  });

  it('sends per-call figures for the charts, newest last, numbered across the conversation', () => {
    const rec = (i: number) => ({ sessionId: SESSION_ID, ordinal: i, stepIndex: i * 2, time: `2026-12-06T01:0${i}:00.000Z`, model: 'm', modelLabel: 'M', input: 10, cacheRead: 90, output: 1000, thinking: 0, ttftMs: 500, streamMs: i ? 4000 : 100, contextUsed: 0, contextMax: 0, checkpointIndex: 0, retries: i === 2 ? 1 : 0 }) as GenerationRecord;
    const reply = callsReply([0, 1, 2].map(rec));
    expect(reply.total).toBe(3);
    expect(reply.calls[0]).toEqual({ n: 1, step: 0, at: '2026-12-06T01:00:00.000Z', model: 'M', input: 10, cacheRead: 90, output: 1000, ttftMs: 500, retries: 0 });
    expect(reply.calls[1]!.tps).toBe(250);
    expect(reply.calls[2]).toMatchObject({ n: 3, step: 4, retries: 1 });
    const many = callsReply(Array.from({ length: MAX_NATIVE_CALLS + 5 }, (_, i) => rec(i % 3)));
    expect(many.calls).toHaveLength(MAX_NATIVE_CALLS);
    expect(many.calls[0]!.n).toBe(6);
    expect(many.total).toBe(MAX_NATIVE_CALLS + 5);
  });

  const step = (index: number, over: Partial<CompactStep> = {}): CompactStep => ({ index, type: 'TOOL', state: 'done', ...over });
  const t = (s: number) => new Date(Date.parse('2026-12-06T01:00:00.000Z') + s * 1000).toISOString();

  it('sums up the latest run: after the last message, its own plan, every tool step with its outcome', () => {
    const steps: CompactStep[] = [
      step(0, { type: 'USER_INPUT', createdAt: t(0) }),
      step(1, { tool: 'update_steps', kind: 'plan', plan: [{ title: 'old', status: 'active' }] }),
      step(2, { type: 'USER_INPUT', createdAt: t(10) }),
      step(3, { type: 'PLANNER_RESPONSE', model: true }),
      step(4, { tool: 'view_file', kind: 'read', target: 'C:/a.ts', startedAt: t(11), completedAt: t(11.3) }),
      step(5, { tool: 'run_command', kind: 'command', target: 'pnpm test', exitCode: 1, startedAt: t(12), completedAt: t(16) }),
      step(6, { tool: 'replace_file_content', kind: 'edit', target: 'x'.repeat(300), state: 'running', startedAt: t(17) }),
    ];
    const live = taskOf(steps, { state: 'running', current: { kind: 'edit', target: 'C:/a.ts', since: t(17), state: 'running' }, backgroundTasks: 2 })!;
    expect(live).toMatchObject({ step: 2, startedAt: t(10), steps: 4, tools: { read: 1, command: 1, edit: 1 }, errors: 1, earlier: 0, background: 2 });
    // The plan from the earlier run may no longer apply.
    expect(live.plan).toBeUndefined();
    expect(live.current).toEqual({ kind: 'edit', target: 'C:/a.ts', since: t(17), waiting: false });
    expect(live.trail.map((s) => [s.step, s.kind, s.state, s.ms])).toEqual([
      [4, 'read', 'done', 300],
      [5, 'command', 'error', 4000],
      [6, 'edit', 'running', undefined],
    ]);
    expect(live.trail[2]!.target).toHaveLength(120);

    // Stopped: what was still open did not finish, and nothing is current.
    const stopped = taskOf(steps, { state: 'idle', current: { kind: 'edit', state: 'running' }, backgroundTasks: 0 })!;
    expect(stopped.trail[2]!.state).toBe('cancelled');
    expect(stopped.current).toBeUndefined();

    // A plan written in this run counts.
    const planned = taskOf([...steps, step(7, { tool: 'update_steps', kind: 'plan', plan: [{ title: 'a', status: 'done' }, { title: 'b', status: 'active' }] })], { state: 'waiting', backgroundTasks: 0 })!;
    expect(planned.plan).toMatchObject({ done: 1, total: 2 });
    // No message yet, no run.
    expect(taskOf([step(0, { tool: 'view_file' })], { state: 'idle', backgroundTasks: 0 })).toBeUndefined();
    // A long run keeps its latest steps and says how many came before.
    const long = taskOf([step(0, { type: 'USER_INPUT' }), ...Array.from({ length: MAX_TASK_TRAIL + 7 }, (_, i) => step(i + 1, { tool: 'view_file', kind: 'read' }))], { state: 'idle', backgroundTasks: 0 })!;
    expect(long.trail).toHaveLength(MAX_TASK_TRAIL);
    expect(long.trail[0]!.step).toBe(8);
    expect(long.earlier).toBe(7);
  });

  it('keeps running rows through a session list or a steps read that failed', async () => {
    let failList = false;
    let failSteps = false;
    const { services } = setup({ failList: () => failList, failSteps: () => failSteps, steps: [step(0, { type: 'USER_INPUT' }), step(1, { tool: 'run_command', kind: 'command', state: 'waiting' })] });
    const first = await services.feed(SESSION_ID);
    expect(first.rows[OTHER]).toMatchObject({ state: 'waiting' });
    // The language server did not answer in time: the same rows, not an empty list for one update.
    failList = true;
    const busy = await services.feed(SESSION_ID);
    expect(busy.rows).toEqual(first.rows);
    expect(busy.conversation).toMatchObject({ id: SESSION_ID });
    // Steps could not be read: the row keeps waiting rather than turning back to running for a moment.
    failList = false;
    failSteps = true;
    expect((await services.feed(SESSION_ID)).rows[OTHER]).toMatchObject({ state: 'waiting' });
  });

  it('feeds the open conversation’s run with the rest of the conversation', async () => {
    const { services } = setup({ steps: [step(0, { type: 'USER_INPUT', createdAt: t(0) }), step(1, { tool: 'view_file', kind: 'read', state: 'running' })] });
    const feed = await services.feed(SESSION_ID);
    // The conversation is not running, so its open step did not finish.
    expect(feed.conversation!.task).toMatchObject({ step: 0, steps: 1, trail: [{ step: 1, kind: 'read', state: 'cancelled' }] });
  });

  it('gives figures only for subagents of the conversation asked about', async () => {
    const CHILD = 'cccccccc-1111-4222-8333-444444444444';
    const LOADED = 'dddddddd-1111-4222-8333-444444444444';
    const STRANGER = 'eeeeeeee-1111-4222-8333-444444444444';
    const asked: string[] = [];
    const { services } = setup({
      steps: [step(0, { type: 'USER_INPUT' }), step(1, { tool: 'invoke_subagent', children: [CHILD] })],
      more: [session({ id: LOADED, title: 'sub', rootId: SESSION_ID }), session({ id: STRANGER, title: 'other' })],
      meta: (id) => {
        asked.push(id);
        return { metadata: metadata([{ step: 1, input: 100, cacheRead: 900, output: 50, used: 30_000, max: 200_000 }, { step: 3, input: 10, output: 5, used: 40_000, max: 200_000 }]), stepTimes: new Map() };
      },
    });
    const reply = (await services.call('subagents', { id: SESSION_ID, ids: [CHILD.toUpperCase(), LOADED, STRANGER, 'junk'] })) as { items: { id: string; calls: number; input: number; output: number; context?: { used: number; max: number } }[] };
    expect(reply.items.map((i) => i.id)).toEqual([CHILD, LOADED]);
    expect(asked).toEqual([CHILD, LOADED]);
    expect(reply.items[0]).toMatchObject({ calls: 2, input: 110, output: 55, context: { used: 40_000, max: 200_000 } });
    await expect(services.call('subagents', { id: '12345678-1111-4222-8333-444444444444', ids: [CHILD] })).rejects.toThrow();
  });

  it('counts each running conversation’s running subagents', async () => {
    const { services } = setup({
      more: [
        session({ id: 'a1111111-1111-4222-8333-444444444444', title: 'sub 1', rootId: OTHER, running: true }),
        session({ id: 'a2222222-1111-4222-8333-444444444444', title: 'sub 2', rootId: OTHER, running: true }),
        session({ id: 'a3333333-1111-4222-8333-444444444444', title: 'sub 3', rootId: OTHER, running: false }),
      ],
    });
    const feed = await services.feed(null);
    expect(feed.rows[OTHER]!.subagents).toBe(2);
    expect(feed.rows['a1111111-1111-4222-8333-444444444444']?.subagents).toBeUndefined();
  });

  it('keeps swarm workers out of the running rows and counts them on the conversation that started them', async () => {
    const worker = (n: number, rootId: string) => session({ id: `f${n}000000-1111-4222-8333-444444444444`, title: `Swarm Worker (w${n})`, rootId, hidden: true, running: true, status: 'CASCADE_RUN_STATUS_RUNNING' });
    const W1 = 'f1000000-1111-4222-8333-444444444444';
    const listed = (n: number) => session({ id: `e${n}000000-1111-4222-8333-444444444444`, title: `Chat ${n}`, running: true, status: 'CASCADE_RUN_STATUS_RUNNING' });
    const { services } = setup({
      more: [
        // Four workers of the swarm OTHER coordinates, and one of a swarm that worker 1 started.
        worker(1, OTHER),
        worker(2, OTHER),
        worker(3, OTHER),
        worker(4, OTHER),
        worker(5, W1),
        // Unlisted without a link to follow (a battle-mode fork): no row, counted nowhere.
        session({ id: 'f6000000-1111-4222-8333-444444444444', title: 'fork', hidden: true, running: true }),
        ...[1, 2, 3, 4, 5, 6, 7].map(listed),
      ],
    });
    const feed = await services.feed(null);
    // Only conversations of Antigravity's list, as many as before: the workers take none of the places.
    expect(Object.keys(feed.rows)).toEqual([OTHER, ...[1, 2, 3, 4, 5, 6, 7].map((n) => `e${n}000000-1111-4222-8333-444444444444`)]);
    expect(Object.keys(feed.rows).some((id) => id.startsWith('f'))).toBe(false);
    expect(feed.rows[OTHER]!.subagents).toBe(5);
    expect(Object.keys(feed.titles ?? {}).some((id) => id.startsWith('f'))).toBe(false);
  });

  it('counts unread conversations by Antigravity’s own rule', async () => {
    const id = (n: number) => `b${n}000000-1111-4222-8333-444444444444`;
    const view = (iso: string) => `last_user_view_time {\n  seconds: ${Date.parse(iso) / 1000}\n}\n`;
    const { services, data, settings } = setup({
      more: [
        session({ id: id(1), title: 'changed since viewed', modifiedAt: '2026-12-05T10:00:00.000Z' }),
        session({ id: id(2), title: 'viewed since', modifiedAt: '2026-12-05T10:00:00.000Z' }),
        session({ id: id(3), title: 'marked unread', modifiedAt: '2026-12-05T10:00:00.000Z' }),
        session({ id: id(4), title: 'archived', modifiedAt: '2026-12-05T10:00:00.000Z' }),
        session({ id: id(5), title: 'never opened', modifiedAt: '2026-12-05T10:00:00.000Z' }),
        session({ id: id(6), title: 'a subagent', modifiedAt: '2026-12-05T10:00:00.000Z', rootId: id(2) }),
        session({ id: id(8), title: 'a side question', modifiedAt: '2026-12-05T10:00:00.000Z', hidden: true }),
        session({ id: id(7), title: 'same second', modifiedAt: '2026-12-05T10:00:00.400Z' }),
      ],
    });
    const dir = join(data, 'annotations');
    mkdirSync(dir);
    const ann = (n: number | string, text: string) => writeFileSync(join(dir, `${typeof n === 'number' ? id(n) : n}.pbtxt`), text);
    ann(1, view('2026-12-05T09:00:00.000Z'));
    ann(2, view('2026-12-05T11:00:00.000Z'));
    ann(3, `marked_as_unread: true\n${view('2026-12-05T11:00:00.000Z')}`);
    ann(4, `archived: true\n${view('2026-12-05T09:00:00.000Z')}`);
    ann(7, view('2026-12-05T10:00:00.000Z'));
    ann(SESSION_ID, view('2026-12-05T11:00:00.000Z'));
    // Unread: 1 (changed), 3 (marked), 5 (never opened). Not: running, archived, subagents, unlisted, same second.
    expect((await services.feed(null)).unread).toBe(3);
    const now = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // Opened in Antigravity: read again within seconds.
      ann(1, view('2026-12-05T12:00:00.000Z'));
      vi.setSystemTime(now + 6_000);
      expect((await services.feed(null)).unread).toBe(2);
      // Marked unread from Antigravity's menu, which leaves the conversation as it was: within 20 seconds.
      ann(2, `marked_as_unread: true\n${view('2026-12-05T11:00:00.000Z')}`);
      ann(SESSION_ID, `marked_as_unread: true\n${view('2026-12-05T11:00:00.000Z')}`);
      expect((await services.feed(null)).unread).toBe(2);
      vi.setSystemTime(now + 21_000);
      expect((await services.feed(null)).unread).toBe(4);
      // The conversation open in the window does not count.
      expect((await services.feed(SESSION_ID)).unread).toBe(3);
    } finally {
      vi.useRealTimers();
    }
    // Switched off: no count at all.
    settings().nativeUi.titleUnread = false;
    expect((await services.feed(null)).unread).toBeUndefined();
  });

  it('gives today’s usage from the Usage page’s own figures, cached for a minute', async () => {
    const asked: string[] = [];
    const report = (range: string) => ({
      totals: range === 'today' ? { calls: 4, input: 1_000, cacheRead: 3_000, output: 500 } : { calls: 9, input: 2_000, cacheRead: 6_000, output: 900 },
      daily: [
        { date: localDay(new Date()), calls: 4, input: 1_000, cacheRead: 3_000, output: 500 },
        { date: localDay(new Date(Date.now() - 2 * 86_400_000)), calls: 5, input: 1_000, cacheRead: 3_000, output: 400 },
      ],
      estimatedCostUsd: 0.25,
      unpricedModels: range === 'today' ? ['mystery-model'] : [],
    });
    const { services, routes } = setup();
    routes.set('GET /api/usage', async ({ url }: { url: URL }) => {
      asked.push(url.searchParams.get('range')!);
      return { kind: 'json', data: report(url.searchParams.get('range')!) };
    });
    const r = (await services.call('today', {})) as NativeTodayReply;
    expect(asked.sort()).toEqual(['7d', 'today']);
    expect(r.today).toEqual({ calls: 4, input: 1_000, cacheRead: 3_000, output: 500 });
    expect(r.cost).toEqual({ amount: 0.25, currency: 'USD' });
    expect(r.partial).toBe(true);
    expect(r.days).toHaveLength(7);
    expect(r.days[6]).toEqual({ date: localDay(new Date()), tokens: 1_500, calls: 4 });
    expect(r.days[4]).toMatchObject({ tokens: 1_400, calls: 5 });
    expect(r.days[5]).toMatchObject({ tokens: 0, calls: 0 });
    expect(new Set(r.days.map((d) => d.date)).size).toBe(7);
    await services.call('today', {});
    expect(asked).toHaveLength(2);
  });

  it('leaves the cost out without a price table and does not keep a failed reading', async () => {
    let fail = true;
    const { services, routes } = setup({ settings: { pricingSource: 'custom', pricing: [] } });
    routes.set('GET /api/usage', async () => {
      if (fail) throw new Error('down');
      return { kind: 'json', data: { totals: { calls: 1, input: 1, cacheRead: 0, output: 1 }, daily: [], estimatedCostUsd: 0, unpricedModels: ['m'] } };
    });
    await expect(services.call('today', {})).rejects.toThrow();
    fail = false;
    const r = (await services.call('today', {})) as NativeTodayReply;
    expect(r.cost).toBeUndefined();
    expect(r.days.every((d) => d.tokens === 0)).toBe(true);
  });

  it('palette lists recent conversations, running first, and searches titles', async () => {
    const { services } = setup();
    const all = (await services.call('palette', { q: '' })) as { sessions: { title: string }[] };
    expect(all.sessions.map((s) => s.title)).toEqual(['Busy', 'Report draft']);
    const hit = (await services.call('palette', { q: 'report' })) as { sessions: { title: string }[]; indexOff?: boolean };
    expect(hit.sessions.map((s) => s.title)).toEqual(['Report draft']);
    expect(hit.indexOff).toBe(true);
  });

  it('exports into the downloads folder without overwriting', async () => {
    const { services, data, calls } = setup();
    const a = (await services.call('export', { id: SESSION_ID, format: 'md' })) as { path: string };
    const b = (await services.call('export', { id: SESSION_ID, format: 'md' })) as { path: string };
    expect(a.path).toBe(join(data, 'zerog-conversation-1111.md'));
    expect(b.path).toBe(join(data, 'zerog-conversation-1111 (2).md'));
    expect(readFileSync(a.path, 'utf8')).toBe('# Report\n');
    expect(calls[0]).toBe(`export md ${SESSION_ID} tools=1 thinking=0`);
  });

  it('uses each system\'s own file manager to show a file', () => {
    // explorer.exe takes /select,"path" as one argument, passed as written.
    expect(revealCommand('C:\\a b\\c.txt', false, 'win32')).toEqual({ cmd: 'explorer.exe', args: ['/select,"C:\\a b\\c.txt"'], verbatim: true });
    expect(revealCommand('/Users/me/a.txt', false, 'darwin')).toEqual({ cmd: 'open', args: ['-R', '/Users/me/a.txt'], verbatim: false });
    expect(revealCommand('/home/me/a.txt', false, 'linux')).toEqual({ cmd: 'xdg-open', args: ['/home/me'], verbatim: false });
    expect(revealCommand('/home/me/dir', true, 'linux').args).toEqual(['/home/me/dir']);
    expect(revealablePath('C:\\a\\b.txt', 'win32')).toBe(true);
    // Never a network share (checking one exists would send the user's sign-in to that host; tests/reveal.test.ts).
    expect(revealablePath('\\\\server\\share\\b.txt', 'win32')).toBe(false);
    // Never a relative path, a quote that could end the argument, or a line break.
    for (const bad of ['a\\b.txt', 'C:a.txt', 'C:\\a"b.txt', 'C:\\a\nb.txt', '']) expect(revealablePath(bad, 'win32')).toBe(false);
    expect(revealablePath('/tmp/a.txt', 'linux')).toBe(true);
    expect(revealablePath('tmp/a.txt', 'darwin')).toBe(false);
  });

  it('shows a file in the file manager, or says it is gone', async () => {
    const shown: string[] = [];
    const { services } = setup({ reveal: async (p) => (shown.push(p), p.endsWith('gone.ts') ? 'missing' : 'ok') });
    expect(await services.call('reveal', { path: 'D:\\work\\a.ts' })).toEqual({ ok: true });
    expect(await services.call('reveal', { path: 'D:\\work\\gone.ts' })).toEqual({ ok: false, code: 'missing' });
    await expect(services.call('reveal', {})).rejects.toThrow();
    expect(shown).toEqual(['D:\\work\\a.ts', 'D:\\work\\gone.ts']);
  });

  it('opens a file in the default app and supports OS clipboard fallback', async () => {
    expect(openCommand('/Users/me/a.ts', 'darwin')).toEqual({ cmd: 'open', args: ['/Users/me/a.ts'] });
    expect(openCommand('C:\\a\\b.ts', 'win32')).toEqual({ cmd: 'explorer.exe', args: ['C:\\a\\b.ts'] });
    expect(openCommand('/home/me/a.ts', 'linux')).toEqual({ cmd: 'xdg-open', args: ['/home/me/a.ts'] });
    const opened: string[] = [];
    const copied: string[] = [];
    const { services } = setup({
      openFile: async (p) => (opened.push(p), p.endsWith('gone.ts') ? 'missing' : p.endsWith('.exe') ? 'revealed' : 'ok'),
      clipboard: async (text) => (copied.push(text), true),
    });
    expect(await services.call('openFile', { path: '/Users/me/a.ts' })).toEqual({ ok: true });
    expect(await services.call('openFile', { path: '/Users/me/gone.ts' })).toEqual({ ok: false, code: 'missing' });
    // A program is shown in its folder instead of being run, and the window is told so.
    expect(await services.call('openFile', { path: 'C:\\Downloads\\setup.exe' })).toEqual({ ok: true, revealed: true });
    expect(await services.call('clipboard', { text: 'src/a.ts' })).toEqual({ ok: true });
    expect(opened).toEqual(['/Users/me/a.ts', '/Users/me/gone.ts', 'C:\\Downloads\\setup.exe']);
    expect(copied).toEqual(['src/a.ts']);
  });

  it('saves a long paste in the workspace, git-ignored, and undoes only its own files', async () => {
    const PASTER = '33333333-2222-4333-8444-555555555555';
    const root = mkdtempSync(join(tmpdir(), 'zerog-ws-'));
    const more = [session({ id: PASTER, title: 'Logs', workspaces: [root] })];
    // Off unless the user turned it on.
    expect(await setup({ more }).services.call('paste', { id: PASTER, text: 'x'.repeat(5000) })).toEqual({ ok: false, code: 'off' });
    const { services } = setup({ more, settings: { nativeUi: { ...DEFAULT_SETTINGS.nativeUi, pasteToFile: true } } });
    const log = Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n');
    const r = (await services.call('paste', { id: PASTER, text: log })) as { ok: boolean; path: string; lines: number };
    expect(r).toMatchObject({ ok: true, lines: 50 });
    expect(r.path.startsWith(join(root, '.zerog', 'pasted', 'paste-'))).toBe(true);
    expect(r.path.endsWith('.txt')).toBe(true);
    expect(readFileSync(r.path, 'utf8')).toBe(log);
    expect(readFileSync(join(root, '.zerog', '.gitignore'), 'utf8')).toMatch(/^\*$/m);
    const j = (await services.call('paste', { id: PASTER, text: JSON.stringify({ rows: Array.from({ length: 400 }, (_, i) => i) }) })) as { path: string };
    expect(j.path.endsWith('.json')).toBe(true);
    // Undo removes the file it saved, and nothing else.
    expect(await services.call('pasteUndo', { path: r.path })).toEqual({ ok: true });
    expect(existsSync(r.path)).toBe(false);
    expect(await services.call('pasteUndo', { path: r.path })).toEqual({ ok: false, code: 'unknown' });
    expect(await services.call('pasteUndo', { path: join(root, '.zerog', '.gitignore') })).toEqual({ ok: false, code: 'unknown' });
    expect(existsSync(join(root, '.zerog', '.gitignore'))).toBe(true);
    // No local folder (the default fixture's is just a name) or nothing to save: the window pastes as usual.
    expect(await services.call('paste', { id: SESSION_ID, text: log })).toEqual({ ok: false, code: 'no_workspace' });
    expect(await services.call('paste', { id: PASTER, text: '   ' })).toEqual({ ok: false, code: 'size' });
  });

  describe('pastes in a workspace that links elsewhere', () => {
    const PASTER = '33333333-2222-4333-8444-555555555555';
    const LOG = Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n');
    const links: string[] = [];
    afterEach(() => {
      // The links only, never what they point at.
      for (const l of links.splice(0)) rmSync(l, { force: true });
    });
    /** A link to a folder: a junction on Windows (no rights needed), a symlink elsewhere; false where neither can be made. */
    const linkDir = (target: string, path: string) => {
      try {
        symlinkSync(target, path, 'junction');
        links.push(path);
        return true;
      } catch {
        return false;
      }
    };
    function workspace() {
      const root = mkdtempSync(join(tmpdir(), 'zerog-ws-'));
      const outside = mkdtempSync(join(tmpdir(), 'zerog-out-'));
      const { services } = setup({ more: [session({ id: PASTER, title: 'Logs', workspaces: [root] })], settings: { nativeUi: { ...DEFAULT_SETTINGS.nativeUi, pasteToFile: true } } });
      const pasteFile = (name: string, text: string) => services.call('pasteFile', { id: PASTER, name, contentBase64: Buffer.from(text).toString('base64') }) as Promise<{ ok: boolean; path: string; rel: string }>;
      return { root, outside, services, pasteFile };
    }

    it('saves nothing through a .zerog or .zerog/pasted that leads out of the workspace', async ({ skip }) => {
      const a = workspace();
      mkdirSync(join(a.root, '.zerog'));
      if (!linkDir(a.outside, join(a.root, '.zerog', 'pasted'))) skip();
      await expect(a.services.call('paste', { id: PASTER, text: LOG })).rejects.toThrow('.zerog/pasted in the workspace is not a folder inside it');
      await expect(a.pasteFile('notes.txt', 'hello')).rejects.toThrow('not a folder inside');
      expect(readdirSync(a.outside)).toEqual([]);
      const b = workspace();
      linkDir(b.outside, join(b.root, '.zerog'));
      await expect(b.services.call('paste', { id: PASTER, text: LOG })).rejects.toThrow('.zerog in the workspace is not a folder inside it');
      // Not even the .gitignore, nor the pasted folder.
      expect(readdirSync(b.outside)).toEqual([]);
      // A link that stays inside the workspace is fine: the file lands in the folder it leads to.
      const c = workspace();
      mkdirSync(join(c.root, 'scratch'));
      linkDir(join(c.root, 'scratch'), join(c.root, '.zerog'));
      const saved = await c.pasteFile('notes.txt', 'hello');
      expect(saved).toMatchObject({ ok: true, path: join(c.root, '.zerog', 'pasted', 'notes.txt'), rel: '.zerog/pasted/notes.txt' });
      expect(readFileSync(join(c.root, 'scratch', 'pasted', 'notes.txt'), 'utf8')).toBe('hello');
      expect(await c.services.call('pasteUndo', { path: saved.path })).toEqual({ ok: true });
      expect(existsSync(join(c.root, 'scratch', 'pasted', 'notes.txt'))).toBe(false);
    });

    it('creates each file new: never over a file that is there, nor through a link that points out', async ({ skip }) => {
      const { root, outside, pasteFile } = workspace();
      const first = await pasteFile('notes.txt', 'first');
      expect(first.rel).toBe('.zerog/pasted/notes.txt');
      const second = await pasteFile('notes.txt', 'second');
      expect(second.rel).toBe('.zerog/pasted/notes (2).txt');
      expect(readFileSync(first.path, 'utf8')).toBe('first');
      // A link to a file that is not there yet (on Windows only with the right to make links).
      try {
        symlinkSync(join(outside, 'planted.txt'), join(root, '.zerog', 'pasted', 'error.log'), 'file');
      } catch {
        skip();
      }
      links.push(join(root, '.zerog', 'pasted', 'error.log'));
      const saved = await pasteFile('error.log', 'secret');
      expect(saved.rel).toBe('.zerog/pasted/error (2).log');
      expect(readFileSync(join(root, '.zerog', 'pasted', 'error (2).log'), 'utf8')).toBe('secret');
      expect(existsSync(join(outside, 'planted.txt'))).toBe(false);
      // The same for the .gitignore of a workspace that brings one as a link.
      const other = workspace();
      mkdirSync(join(other.root, '.zerog'));
      symlinkSync(join(other.outside, 'ignore'), join(other.root, '.zerog', '.gitignore'), 'file');
      links.push(join(other.root, '.zerog', '.gitignore'));
      await other.pasteFile('notes.txt', 'x');
      expect(readdirSync(other.outside)).toEqual([]);
    });
  });

  it('copies an export with the chosen options, and not one too long for the clipboard', async () => {
    const { services, calls } = setup();
    expect(await services.call('export', { id: SESSION_ID, format: 'json', tools: false, thinking: true, copy: true })).toEqual({ text: '# Report\n' });
    expect(calls.at(-1)).toBe(`export json ${SESSION_ID} tools=0 thinking=1`);
    expect(await services.call('export', { id: OTHER, format: 'md', copy: true })).toEqual({ tooLarge: true });
  });

  it('goes through the explorer routes for marks and branches', async () => {
    const { services, calls } = setup();
    expect(await services.call('mark', { id: SESSION_ID, starred: true })).toEqual({ ok: true });
    expect(await services.call('fork', { id: SESSION_ID })).toEqual({ id: OTHER });
    expect(calls).toEqual(['mark true', 'fork 3 true']);
  });

  it('feeds the accounts with a saved sign-in and starts a switch only through the confirmed route', async () => {
    const { services, routes } = setup();
    const acct = (id: string, masked: string, extra = {}) => ({ id, masked, firstSeen: 'x', lastSeen: 'x', days: [], ...extra });
    let job: { state: string } | null = null;
    routes.set('GET /api/accounts', async () => ({
      kind: 'json',
      data: {
        hostConnected: true,
        current: { id: 'aaaaaaaaaaaa', name: 'Someone', auth: null },
        accounts: [acct('aaaaaaaaaaaa', 'me•••@x.com'), acct('bbbbbbbbbbbb', 'wo•••@x.com', { note: 'Work', plan: { name: 'Google AI Ultra' }, quota: { at: '2026-12-06T00:00:00.000Z', groups: [{ name: 'Gemini', remaining: 0.9 }] } }), acct('cccccccccccc', 'ol•••@x.com')],
        events: [],
        groups: [],
        vault: { supported: true, saved: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], backup: false },
        switchJob: job,
      },
    }));
    const sent: unknown[] = [];
    routes.set('GET /api/accounts/switch-check', async () => ({ kind: 'json', data: { running: 1, hostConnected: true, tasks: [{ id: OTHER, title: 'Busy' }] } }));
    routes.set('POST /api/accounts/switch', async ({ body }: { body: () => Promise<unknown> }) => {
      const b = (await body()) as { to?: string };
      sent.push(b);
      if (b.to === 'cccccccccccc') throw new HttpError(404, 'no saved sign-in', 'not_saved');
      job = { state: 'starting' };
      return { kind: 'json', status: 202, data: { job } };
    });
    // Only accounts with a saved sign-in, other than the signed-in one; the note stands in for the address.
    const feed = await services.feed(null);
    expect(feed.accounts).toEqual({ current: 'me•••@x.com', busy: false, others: [{ id: 'bbbbbbbbbbbb', label: 'Work', plan: 'Google AI Ultra', quota: { at: '2026-12-06T00:00:00.000Z', groups: [{ name: 'Gemini', remaining: 0.9 }] } }] });
    expect(await services.call('accountCheck', {})).toEqual({ running: 1 });
    expect(await services.call('switchAccount', { mode: 'switch', to: 'bbbbbbbbbbbb', force: true })).toEqual({ ok: true });
    expect(sent[0]).toEqual({ mode: 'switch', to: 'bbbbbbbbbbbb', confirm: true, force: true });
    // A refusal comes back as its code for the window to say.
    expect(await services.call('switchAccount', { mode: 'switch', to: 'cccccccccccc' })).toEqual({ ok: false, code: 'not_saved' });
    expect(await services.call('switchAccount', { mode: 'add' })).toEqual({ ok: true });
    expect(sent[2]).toEqual({ mode: 'add', confirm: true, force: false });
    // The running switch shows on the next read.
    expect((await services.feed(null)).accounts?.busy).toBe(true);
    await expect(services.call('switchAccount', { mode: 'switch', to: '../x' })).rejects.toThrow();
    await expect(services.call('switchAccount', { mode: 'restore' })).rejects.toThrow();
  });

  it('feeds no accounts where switching does not work', async () => {
    const { services, routes } = setup();
    routes.set('GET /api/accounts', async () => ({ kind: 'json', data: { hostConnected: true, current: null, accounts: [], events: [], groups: [], vault: { supported: false, saved: [], backup: false }, switchJob: null } }));
    expect((await services.feed(null)).accounts).toBeUndefined();
    // No accounts route at all (accounts off): the same.
    expect((await setup().services.feed(null)).accounts).toBeUndefined();
  });

  it('feeds the update for the title bar and passes "update now", "later" and "skip" to the update manager', async () => {
    const calls: string[] = [];
    const offer: NativeUpdate = { version: '1.1.0', current: '1.0.0', state: 'available', installable: true, notes: [{ kind: 'added', text: 'New' }], noteCount: 4 };
    const updates: NativeUpdater = {
      forWindow: () => offer,
      updateNow: async () => calls.push('now'),
      later: (v) => calls.push(`later ${v}`),
      skip: (v) => calls.push(`skip ${v}`),
    };
    const { services } = setup({ updates });
    expect((await services.feed(null)).update).toEqual(offer);
    expect(await services.call('updateNow', {})).toEqual({ ok: true });
    expect(await services.call('updateLater', { version: '1.1.0' })).toEqual({ ok: true });
    expect(await services.call('updateSkip', { version: '1.1.0' })).toEqual({ ok: true });
    expect(calls).toEqual(['now', 'later 1.1.0', 'skip 1.1.0']);
    await expect(services.call('updateSkip', { version: '../1.1.0' })).rejects.toThrow('version must be a version number');
    await expect(services.call('updateSkip', {})).rejects.toThrow();
    // A manager that fails to answer leaves the rest of the feed alone; none at all offers nothing.
    const broken = setup({ updates: { ...updates, forWindow: () => { throw new Error('boom'); } } });
    const feed = await broken.services.feed(null);
    expect(feed.update).toBeUndefined();
    expect(feed.quota).toHaveLength(1);
    await expect(setup().services.call('updateSkip', { version: '1.1.0' })).rejects.toThrow('updates are not available here');
    expect(calls).toHaveLength(3);
  });

  it('rejects bad arguments and unknown requests', async () => {
    const { services, settings } = setup();
    await expect(services.call('export', { id: '../../etc', format: 'md' })).rejects.toThrow();
    await expect(services.call('export', { id: SESSION_ID, format: 'exe' })).rejects.toThrow();
    await expect(services.call('mark', { id: SESSION_ID })).rejects.toThrow();
    await expect(services.call('rm', {})).rejects.toThrow();
    await services.call('density', { value: 'compact' });
    expect(settings().nativeUi.density).toBe('compact');
  });
});
