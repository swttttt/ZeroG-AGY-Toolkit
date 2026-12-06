import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { builtinTemplates, fillPrompt, promptHistory, promptVariables } from '../src/core/prompts';
import type { HttpError, Handler, Reply } from '../src/server/http';
import { createLogger } from '../src/server/logger';
import { createNativeServices } from '../src/server/native-services';
import { registerPromptRoutes, type PromptRouteDeps } from '../src/server/prompt-routes';
import { PromptStore } from '../src/server/store/prompts';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import { PROMPT_SCENES, type PromptInsertResult, type SessionTurn, type Settings } from '../src/shared/api';
import { SESSION_ID, session } from './helpers';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const OTHER = '99999999-2222-4333-8444-555555555555';
const turn = (prompt: string, at: string, index = 0): SessionTurn => ({ index, step: index * 3, endStep: index * 3 + 2, at, prompt, steps: 3, tools: {} });

describe('prompt templates', () => {
  it('lists placeholders once, in order, and fills only the ones with a value', () => {
    const body = 'Fix {{ bug }} in {{project}} on {{branch}}; see {{bug}} and {{日志}}.';
    expect(promptVariables(body)).toEqual(['bug', 'project', 'branch', '日志']);
    expect(fillPrompt(body, { bug: 'the crash', project: 'zerog', branch: '' })).toBe('Fix the crash in zerog on {{branch}}; see the crash and {{日志}}.');
    // Braces that are not a placeholder are left alone.
    expect(promptVariables('const a = {b: {c}}; {{}} {{ }}')).toEqual([]);
  });

  it('ships one template per scene in each language, falling back to English', () => {
    for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja']) {
      const list = builtinTemplates(lang);
      expect(list.map((t) => t.scene)).toEqual([...PROMPT_SCENES]);
      expect(list.map((t) => t.id)).toEqual(PROMPT_SCENES.map((s) => `builtin-${s}`));
      for (const t of list) expect(promptVariables(t.body).length, `${lang} ${t.scene}`).toBeGreaterThan(0);
    }
    expect(builtinTemplates('ja')).toEqual(builtinTemplates('en'));
    expect(builtinTemplates('zh-CN')[0]!.title).not.toBe(builtinTemplates('zh-TW')[0]!.title);
  });
});

describe('prompt history', () => {
  const a = session({ title: 'Old', modifiedAt: '2026-12-01T00:00:00.000Z' });
  const b = session({ id: OTHER, title: 'New', modifiedAt: '2026-12-05T00:00:00.000Z' });
  const turns: Record<string, SessionTurn[]> = {
    [a.id]: [turn('Refactor the   quota page', '2026-12-01T01:00:00.000Z'), turn('ok', '2026-12-01T02:00:00.000Z', 1)],
    [b.id]: [turn('refactor the quota page', '2026-12-05T01:00:00.000Z'), turn('Write tests for the runway', '2026-12-05T02:00:00.000Z', 1)],
  };

  it('collects past prompts newest first, counting the same text once and skipping short replies', () => {
    const r = promptHistory([a, b], (id) => turns[id], {});
    expect(r.items.map((i) => [i.text, i.count, i.title])).toEqual([
      ['Write tests for the runway', 1, 'New'],
      ['refactor the quota page', 2, 'New'],
    ]);
    expect(r).toMatchObject({ total: 2, indexed: 2 });
  });

  it('searches by every word and leaves out conversations that are not indexed', () => {
    expect(promptHistory([a, b], (id) => turns[id], { q: 'QUOTA refactor' }).items).toHaveLength(1);
    expect(promptHistory([a, b], (id) => turns[id], { q: 'quota tests' }).items).toHaveLength(0);
    const only = promptHistory([a, b], (id) => (id === a.id ? turns[id] : undefined), {});
    expect(only).toMatchObject({ total: 1, indexed: 1 });
    expect(only.items[0]!.text).toBe('Refactor the   quota page');
  });
});

describe('prompt store', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'zerog-prompts-'));

  it('saves, edits, favourites, counts uses and survives a reload', async () => {
    const d = dir();
    const store = new PromptStore(d);
    await store.load();
    const id = store.save({ title: ' Review ', body: 'Review {{file}}', scene: 'review' }, new Date('2026-12-06T00:00:00Z'));
    expect(id).toMatch(/^p-[a-z0-9-]{12}$/);
    store.save({ id, title: 'Review a file', body: 'Review {{file}} for {{goal}}', scene: null });
    store.setFavorite(id, true);
    store.used(id, new Date('2026-12-06T01:00:00Z'));
    store.used('builtin-docs', new Date('2026-12-06T02:00:00Z'));
    await store.persist();

    const again = new PromptStore(d);
    await again.load();
    const mine = again.list('en').find((t) => t.id === id)!;
    expect(mine).toMatchObject({ title: 'Review a file', builtin: false, favorite: true, uses: 1, variables: ['file', 'goal'] });
    expect(mine.scene).toBeUndefined();
    expect(again.list('en').find((t) => t.id === 'builtin-docs')).toMatchObject({ builtin: true, uses: 1, lastUsedAt: '2026-12-06T02:00:00.000Z' });
    // Unfavouriting an unused template leaves no state behind.
    again.setFavorite(id, false);
    again.used(id);
    expect(JSON.parse(JSON.stringify(again)).data.state[id]).toMatchObject({ uses: 2 });
  });

  it('refuses to change shipped templates and checks every field', () => {
    const store = new PromptStore(dir());
    expect(() => store.save({ id: 'builtin-docs', title: 'x', body: 'y' })).toThrow(RangeError);
    expect(() => store.delete('builtin-docs')).toThrow(/cannot be deleted/);
    expect(() => store.save({ title: '', body: 'y' })).toThrow();
    expect(() => store.save({ title: 'x', body: '   ' })).toThrow();
    expect(() => store.save({ title: 'x'.repeat(81), body: 'y' })).toThrow();
    expect(() => store.save({ title: 'x', body: 'y', scene: 'cooking' as never })).toThrow();
    expect(() => store.save({ id: 'p-000000000000', title: 'x', body: 'y' })).toThrow(/no such/);
  });

  it('returns what it deleted so it can be put back', () => {
    const store = new PromptStore(dir());
    const id = store.save({ title: 'Mine', body: 'Do {{it}}', scene: 'docs', project: 'D:\\work\\app' });
    store.setFavorite(id, true);
    expect(store.delete(id)).toEqual({ title: 'Mine', body: 'Do {{it}}', scene: 'docs', project: 'D:\\work\\app' });
    expect(store.has(id, 'en')).toBe(false);
  });

  it('ignores a damaged file instead of failing to start', async () => {
    const d = dir();
    writeFileSync(join(d, 'prompts.json'), '{"version":1,"templates":[{"id":"BAD"}]}');
    const store = new PromptStore(d);
    await store.load();
    expect(store.list('en').every((t) => t.builtin)).toBe(true);
  });
});

function routeSetup(extra: Partial<PromptRouteDeps> = {}) {
  const d = mkdtempSync(join(tmpdir(), 'zerog-prompt-routes-'));
  const store = new PromptStore(d);
  const routes = new Map<string, Handler>();
  let settings: Settings = { ...DEFAULT_SETTINGS, language: 'en' };
  const list = [session({ title: 'Report draft', workspaces: ['D:\\work\\app'] }), session({ id: OTHER, title: 'Other', workspaces: ['D:\\work\\site'] })];
  const turns: Record<string, SessionTurn[]> = { [SESSION_ID]: [turn('Please write the release notes', '2026-12-05T01:00:00.000Z')] };
  registerPromptRoutes(routes, {
    store,
    sessions: async () => list,
    settings: () => settings,
    index: { get: (id: string) => (turns[id] ? { turns: turns[id] } : undefined) } as never,
    branchOf: async () => 'main',
    ...extra,
  });
  const call = async (key: string, payload?: unknown, query = ''): Promise<Reply> => {
    const [method, path] = key.split(' ') as [string, string];
    return routes.get(key)!({ url: new URL(`http://127.0.0.1${path}${query}`), method, body: async () => payload });
  };
  const data = async (key: string, payload?: unknown, query = '') => ((await call(key, payload, query)) as { data: unknown }).data as never;
  return { routes, store, call, data, file: join(d, 'prompts.json'), setSettings: (p: Partial<Settings>) => (settings = { ...settings, ...p }) };
}

describe('prompt routes', () => {
  it('lists templates with the current project and branch', async () => {
    const { data } = routeSetup();
    const r = (await data('GET /api/prompts')) as { templates: { id: string }[]; projects: { name: string }[]; context: unknown };
    expect(r.templates).toHaveLength(PROMPT_SCENES.length);
    expect(r.projects.map((p) => p.name).sort()).toEqual(['app', 'site']);
    expect(r.context).toMatchObject({ branch: 'main' });
  });

  it('only ties a template to a project Antigravity knows', async () => {
    const { call, data, file } = routeSetup();
    await expect(call('POST /api/prompts/save', { title: 'x', body: 'y', project: 'C:\\Windows' })).rejects.toMatchObject({ status: 400, code: 'unknown_project' } satisfies Partial<HttpError>);
    await expect(call('POST /api/prompts/save', { title: '', body: 'y' })).rejects.toMatchObject({ status: 400, code: 'invalid_prompt' });
    const saved = (await data('POST /api/prompts/save', { title: 'Notes', body: 'Notes for {{version}}', project: 'D:\\work\\app' })) as { id: string; variables: string[] };
    expect(saved.variables).toEqual(['version']);
    expect(JSON.parse(readFileSync(file, 'utf8')).templates).toHaveLength(1);
    const fav = (await data('POST /api/prompts/favorite', { id: saved.id, favorite: true })) as { favorite: boolean };
    expect(fav.favorite).toBe(true);
    const del = (await data('POST /api/prompts/delete', { id: saved.id })) as { removed: { title: string } };
    expect(del.removed.title).toBe('Notes');
    await expect(call('POST /api/prompts/delete', { id: 'builtin-docs' })).rejects.toMatchObject({ status: 400 });
    await expect(call('POST /api/prompts/favorite', { id: '../../x', favorite: true })).rejects.toMatchObject({ code: 'bad_param' });
    await expect(call('POST /api/prompts/used', { id: 'p-000000000000' })).rejects.toMatchObject({ status: 404 });
  });

  it('searches past prompts only when the session index is on', async () => {
    const { data, setSettings } = routeSetup();
    setSettings({ sessionIndex: true });
    const on = (await data('GET /api/prompts/history', undefined, '?q=release')) as { items: { text: string }[]; indexOff: boolean };
    expect(on.items.map((i) => i.text)).toEqual(['Please write the release notes']);
    expect(on.indexOff).toBe(false);
    setSettings({ sessionIndex: false });
    expect(await data('GET /api/prompts/history')).toMatchObject({ items: [], indexOff: true, sessions: 2 });
  });

  it('inserts through the window and counts a template as used only when it landed', async () => {
    const insert = vi.fn(async (): Promise<PromptInsertResult> => ({ inserted: true }));
    const { data, store } = routeSetup({ insert });
    expect(await data('POST /api/prompts/insert', { text: 'Hello there', id: 'builtin-docs' })).toEqual({ inserted: true });
    expect(insert).toHaveBeenCalledWith('Hello there');
    expect(store.list('en').find((t) => t.id === 'builtin-docs')!.uses).toBe(1);
    insert.mockResolvedValueOnce({ inserted: false, reason: 'no-input' });
    expect(await data('POST /api/prompts/insert', { text: 'Hi', id: 'builtin-docs' })).toEqual({ inserted: false, reason: 'no-input' });
    expect(store.list('en').find((t) => t.id === 'builtin-docs')!.uses).toBe(1);
    const none = routeSetup();
    expect(await none.data('POST /api/prompts/insert', { text: 'Hi' })).toEqual({ inserted: false, reason: 'no-window' });
    await expect(none.call('POST /api/prompts/insert', { text: '  ' })).rejects.toMatchObject({ code: 'bad_param' });
  });
});

describe('prompts in the window', () => {
  function services(settings: Partial<Settings> = {}) {
    const r = routeSetup();
    r.setSettings(settings);
    const svc = createNativeServices({
      paths: { appDataDir: tmpdir(), dataDir: tmpdir() } as never,
      adapter: { steps: async () => [] } as never,
      telemetry: { metadata: async () => ({ metadata: { generatorMetadata: [] }, stepTimes: new Map() }) } as never,
      settings: { get: () => ({ ...DEFAULT_SETTINGS, ...settings }), update: async () => {} } as never,
      tracker: { steps: async () => [] } as never,
      log: quiet,
      routes: r.routes,
      host: async () => ({ quota: [] }) as never,
      sessions: async () => [],
      workspacePath: (_l, raw) => raw,
    });
    return { ...r, svc };
  }
  type Pick = { templates: { id: string; title: string; favorite: boolean }[]; history: { text: string }[]; indexOff?: boolean };

  it('puts favourites and this project first and hides other projects', async () => {
    const { svc, store } = services();
    const here = store.save({ title: 'App notes', body: 'x', project: 'D:\\work\\app' });
    const there = store.save({ title: 'Site notes', body: 'y', project: 'D:\\work\\site' });
    store.setFavorite('builtin-security', true);
    const r = (await svc.call('prompts', { q: '', project: 'd:/work/app/' })) as Pick;
    expect(r.templates[0]!.id).toBe('builtin-security');
    expect(r.templates[1]!.id).toBe(here);
    expect(r.templates.some((t) => t.id === there)).toBe(false);
    expect(r.history).toEqual([]);
    const q = (await svc.call('prompts', { q: 'notes', project: 'D:\\work\\site' })) as Pick;
    expect(q.templates.map((t) => t.id)).toContain(there);
    expect(q.templates.map((t) => t.id)).not.toContain(here);
  });

  it('adds past prompts when asked and records a use', async () => {
    const { svc, store } = services({ sessionIndex: true });
    const r = (await svc.call('prompts', { q: 'release', history: true })) as Pick;
    expect(r.history.map((h) => h.text)).toEqual(['Please write the release notes']);
    expect(await svc.call('promptUsed', { id: 'builtin-testing' })).toEqual({ ok: true });
    expect(store.list('en').find((t) => t.id === 'builtin-testing')!.uses).toBe(1);
    await expect(svc.call('promptUsed', {})).rejects.toThrow();
  });
});
