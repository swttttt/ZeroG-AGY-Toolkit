import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NativeBridge, runtimeConfig } from '../src/native/bridge';
import { CUSTOM_DICT_FILE, CustomDictionary, DictionaryParseError, parseCustomDictionary } from '../src/native/custom-dict';
import { builtInTranslation, translationFor } from '../src/native/i18n';
import { registerNativeRoutes } from '../src/native/routes';
import { ShortcutManager } from '../src/native/launch';
import { ActionLog } from '../src/server/store/actions';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { Handler } from '../src/server/http';
import type { CustomDictionaryInfo, NativeAction, NativeMissesResponse, Settings } from '../src/shared/api';

const quiet = { info() {}, warn() {}, error() {}, debug() {}, recent: () => [] } as never;
// File events on a busy macOS runner can take several seconds; the wait ends as soon as the check passes.
const waitFor = async (check: () => boolean | Promise<boolean>, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};

describe('custom dictionary: parsing', () => {
  it('reads translations, menu/control scopes and blanks, and ignores notes', () => {
    const p = parseCustomDictionary(
      '﻿' +
        JSON.stringify({
          '//': 'a note',
          $schema: 'x',
          'zh-CN': { 'Agent  Manager ': '智能体管理器', Open: ['打开', 'menu'], 'Fill me': '', '// also a note': 'x' },
          ja: { Settings: '設定' },
        }),
    );
    expect(p.dicts['zh-CN']).toEqual({ 'Agent Manager': '智能体管理器', Open: ['打开', 'menu'] });
    expect(p.dicts.ja).toEqual({ Settings: '設定' });
    expect(p.blanks['zh-CN']).toEqual(['Fill me']);
    expect(p.issues).toEqual([]);
    expect(p.skipped).toBe(0);
  });

  it('skips malformed entries one by one and says which', () => {
    const p = parseCustomDictionary(
      JSON.stringify({
        klingon: { a: 'b' },
        de: ['not', 'an', 'object'],
        'zh-TW': { ' ': 'x', Ok: 3, Two: ['兩', 'tooltip'], Long: 'x'.repeat(900), Good: '好' },
      }),
    );
    expect(p.dicts['zh-TW']).toEqual({ Good: '好' });
    expect(p.issues.map((i) => [i.code, i.lang, i.key])).toEqual([
      ['unknown_lang', 'klingon', undefined],
      ['not_object', 'de', undefined],
      ['empty_key', 'zh-TW', ' '],
      ['bad_value', 'zh-TW', 'Ok'],
      ['bad_scope', 'zh-TW', 'Two'],
      ['too_long', 'zh-TW', 'Long'],
    ]);
    expect(p.skipped).toBe(4);
  });

  it('points at the line and column of a syntax error', () => {
    const text = '{\n  "zh-CN": {\n    "Open": "打开"\n    "Close": "关闭"\n  }\n}\n';
    try {
      parseCustomDictionary(text);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DictionaryParseError);
      const d = (error as DictionaryParseError).detail;
      expect(d.code).toBe('syntax');
      expect(d.line).toBe(4);
      expect(d.column).toBeGreaterThan(0);
    }
    expect(() => parseCustomDictionary('[1]')).toThrow(DictionaryParseError);
    expect(parseCustomDictionary('  ').dicts).toEqual({});
  });
});

describe('custom dictionary: merged translation', () => {
  it('puts the user over the built-in table and covers languages without one', () => {
    const base = builtInTranslation('zh-CN')!;
    const [someKey] = Object.keys(base.dict);
    const merged = translationFor('zh-CN', { dict: { [someKey!]: '我的译法', 'Brand New': '全新' }, revision: 1 })!;
    expect(merged.dict[someKey!]).toBe('我的译法');
    expect(merged.dict['Brand New']).toBe('全新');
    expect(merged.templates).toBe(base.templates);
    // The built-in table itself is untouched.
    expect(builtInTranslation('zh-CN')!.dict['Brand New']).toBeUndefined();
    // Same revision: the same object; a new one: rebuilt.
    expect(translationFor('zh-CN', { dict: {}, revision: 1 })).toBe(base);
    expect(translationFor('zh-CN', { dict: { a: 'b' }, revision: 2 })!.dict.a).toBe('b');

    expect(translationFor('it')).toBeNull();
    const it_ = translationFor('it', { dict: { Settings: 'Impostazioni' }, revision: 1 })!;
    expect(it_).toEqual({ lang: 'it', dict: { Settings: 'Impostazioni' }, templates: [], units: {} });
  });

  it('runs the window runtime for a custom-only language, or to collect texts for one', () => {
    const s = (over: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, nativeTranslate: true, ...over });
    const custom = { revision: 3, entries: (lang: string) => (lang === 'it' ? { Settings: 'Impostazioni' } : undefined) };
    expect(runtimeConfig(s({ language: 'it' }), 'v', {})).toBeNull();
    expect(runtimeConfig(s({ language: 'it' }), 'v', {}, custom)!.translate!.dict).toEqual({ Settings: 'Impostazioni' });
    const collect = runtimeConfig(s({ language: 'pl', nativeCollectMisses: true }), 'v', {})!;
    expect(collect.collectMisses).toBe(true);
    expect(collect.translate).toEqual({ lang: 'pl', dict: {}, templates: [], units: {} });
    expect(runtimeConfig(s({ language: 'pl', nativeCollectMisses: true, nativeTranslate: false }), 'v', {})).toBeNull();
  });
});

describe('custom dictionary: file and hot reload', () => {
  let dir: string;
  let dict: CustomDictionary;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerog-dict-'));
    dict = new CustomDictionary(dir, quiet);
    await dict.start();
  });
  afterAll(async () => {
    dict.stop();
    await rm(dir, { recursive: true, force: true });
  });

  it('starts empty without a file', () => {
    expect(dict.info()).toMatchObject({ exists: false, languages: [], error: null, revision: 0 });
  });

  it('picks up a new file, keeps the last good version through a broken save, and clears on delete', async () => {
    let changes = 0;
    const off = dict.onChange(() => changes++);
    await writeFile(join(dir, CUSTOM_DICT_FILE), JSON.stringify({ 'zh-CN': { Hello: '你好', Later: '' } }));
    expect(await waitFor(() => changes === 1)).toBe(true);
    expect(dict.entries('zh-CN')).toEqual({ Hello: '你好' });
    expect(dict.has('zh-CN', 'Later')).toBe(true);
    expect(dict.info().languages).toEqual([{ lang: 'zh-CN', entries: 1, blank: 1 }]);

    await writeFile(join(dir, CUSTOM_DICT_FILE), '{ "zh-CN": { "Hello": "你好", } ');
    expect(await waitFor(() => dict.info().error !== null)).toBe(true);
    expect(dict.info().error).toMatchObject({ code: 'syntax', line: 1 });
    expect(dict.entries('zh-CN')).toEqual({ Hello: '你好' });
    expect(changes).toBe(1);

    await writeFile(join(dir, CUSTOM_DICT_FILE), JSON.stringify({ 'zh-CN': { Hello: '您好' } }, null, 2));
    expect(await waitFor(() => changes === 2)).toBe(true);
    expect(dict.info().error).toBeNull();
    expect(dict.entries('zh-CN')).toEqual({ Hello: '您好' });

    await unlink(join(dir, CUSTOM_DICT_FILE));
    expect(await waitFor(() => changes === 3)).toBe(true);
    expect(dict.info().exists).toBe(false);
    expect(dict.entries('zh-CN')).toBeUndefined();
    off();
  });

  it('creates a file only when there is none', async () => {
    expect(await dict.create('ja', 'note')).toBe('created');
    expect(JSON.parse(await readFile(dict.path, 'utf8'))).toEqual({ '//': 'note', ja: {} });
    await writeFile(dict.path, JSON.stringify({ ja: { Settings: '設定' } }));
    expect(await dict.create('ja', 'other')).toBe('exists');
    expect(JSON.parse(await readFile(dict.path, 'utf8'))).toEqual({ ja: { Settings: '設定' } });
  });

  it('adds blanks without touching existing entries, after a backup', async () => {
    const before = await readFile(dict.path, 'utf8');
    expect(await dict.addBlanks('ja', ['Settings', 'Open  file', 'Open file', 'New'], 'n')).toBe(2);
    expect(await readFile(`${dict.path}.bak`, 'utf8')).toBe(before);
    expect(JSON.parse(await readFile(dict.path, 'utf8'))).toEqual({ ja: { Settings: '設定', 'Open file': '', New: '' } });
    expect(dict.info().languages).toEqual([{ lang: 'ja', entries: 1, blank: 2 }]);
    expect(await dict.addBlanks('ja', ['New'], 'n')).toBe(0);
    await writeFile(dict.path, '{ broken');
    await expect(dict.addBlanks('ja', ['X'], 'n')).rejects.toBeInstanceOf(DictionaryParseError);
    expect(await readFile(dict.path, 'utf8')).toBe('{ broken');
  });
});

describe('custom dictionary: routes', () => {
  let dir: string;
  let routes: Map<string, Handler>;
  let dict: CustomDictionary;
  const revealed: string[] = [];
  const settings: Settings = { ...DEFAULT_SETTINGS, nativeTranslate: true, language: 'zh-CN' };
  const call = async <T>(key: string, body: unknown = {}) => ((await routes.get(key)!({ url: new URL('http://x/'), method: key.startsWith('GET') ? 'GET' : 'POST', body: async () => body })) as { data: T }).data;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zerog-dict-routes-'));
    dict = new CustomDictionary(dir, quiet);
    await dict.load();
    const env = { ZEROG_DEVTOOLS_PORT_FILE: join(dir, 'none'), APPDATA: join(dir, 'none'), ZEROG_ANTIGRAVITY_EXE: join(dir, 'Antigravity.exe') };
    const bridge = new NativeBridge({ version: 't', dataDir: dir, settings: () => settings, log: quiet, env, custom: dict });
    routes = new Map();
    registerNativeRoutes(routes, {
      bridge,
      shortcuts: new ShortcutManager(join(dir, 'state')),
      stateDir: join(dir, 'state'),
      actions: new ActionLog<NativeAction>(dir, 'native-actions.json'),
      sessions: async () => [],
      log: quiet,
      env,
      custom: dict,
      reveal: async (path) => (revealed.push(path), 'ok'),
    });
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('reports, creates, reveals and fills the dictionary', async () => {
    expect((await call<CustomDictionaryInfo>('GET /api/native/dictionary')).exists).toBe(false);
    await call('POST /api/native/dictionary/reveal');
    expect(revealed).toEqual([dir]);
    await expect(call('POST /api/native/dictionary/create', { lang: 'xx' })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    const made = await call<{ result: string; info: CustomDictionaryInfo }>('POST /api/native/dictionary/create', { lang: 'zh-CN', note: '说明' });
    expect(made.result).toBe('created');
    expect(made.info.exists).toBe(true);
    await call('POST /api/native/dictionary/reveal');
    expect(revealed[1]).toBe(dict.path);

    await expect(call('POST /api/native/dictionary/blanks', { lang: 'zh-CN', sources: ['A'] })).rejects.toMatchObject({ status: 400, code: 'confirm_required' });
    await expect(call('POST /api/native/dictionary/blanks', { lang: 'zh-CN', sources: [], confirm: true })).rejects.toMatchObject({ status: 400, code: 'bad_param' });
    const filled = await call<{ added: number; info: CustomDictionaryInfo }>('POST /api/native/dictionary/blanks', { lang: 'zh-CN', sources: ['Alpha', 'Beta'], confirm: true });
    expect(filled.added).toBe(2);
    expect(filled.info.languages).toEqual([{ lang: 'zh-CN', entries: 0, blank: 2 }]);

    await writeFile(dict.path, '{');
    await expect(call('POST /api/native/dictionary/blanks', { lang: 'zh-CN', sources: ['C'], confirm: true })).rejects.toMatchObject({ status: 409, code: 'dictionary_invalid' });
    const reloaded = await call<CustomDictionaryInfo>('POST /api/native/dictionary/reload');
    expect(reloaded.error?.code).toBe('syntax');
  });

  it('lists nothing while not collecting, and the status counts custom entries', async () => {
    const misses = await call<NativeMissesResponse>('GET /api/native/misses');
    expect(misses).toEqual({ collecting: false, language: 'zh-CN', misses: [] });
    await writeFile(dict.path, JSON.stringify({ 'zh-CN': { Hello: '你好', There: '那里' } }));
    await dict.load(true);
    const status = await call<import('../src/shared/api').NativeStatus>('GET /api/native');
    expect(status.translate).toMatchObject({ available: true, builtIn: true, custom: 2, collecting: false });
  });
});
