import { describe, expect, it } from 'vitest';
import { builtInTranslation, nativeSource, ZH_CN_TABLES } from '../src/native/i18n';
import { buildTodo, mergeTodo, renderIndex, renderTable, tableLocales, TODO_FORMAT } from '../src/native/i18n/sync-cli';
import { buildDictionary, complete, placeholders, tableGaps, type NativeSource, type NativeTable } from '../src/native/i18n/table';
import { NATIVE_TABLES } from '../src/native/i18n/tables';
import { LOCALES, NATIVE_TRANSLATION_LOCALES } from '../src/shared/api';

const HOW = 'run `pnpm i18n:native todo`, translate the work file, then `pnpm i18n:native merge <file>` (docs/COMPATIBILITY.md)';

describe('built-in translations of the Antigravity interface', () => {
  it('has a table for every listed language besides Chinese, in LOCALES order', () => {
    expect(Object.keys(NATIVE_TABLES).sort()).toEqual(tableLocales().sort());
    expect(NATIVE_TRANSLATION_LOCALES).toEqual(LOCALES.filter((l) => NATIVE_TRANSLATION_LOCALES.includes(l)));
  });

  // The Chinese tables are the list of what ZeroG translates. When a new Antigravity
  // version brings new text, it goes there first, and every language must follow.
  it.each(tableLocales())('%s translates every text, template and unit of the Chinese tables', (lang) => {
    const gaps = tableGaps(lang, NATIVE_TABLES[lang]!(), nativeSource());
    expect(gaps.missing.length, `${lang} lacks ${gaps.missing.length} text(s), e.g. ${JSON.stringify(gaps.missing.slice(0, 3))}: ${HOW}`).toBe(0);
    expect(gaps.missingTemplates, `${lang} lacks templates: ${HOW}`).toEqual([]);
    expect(gaps.missingUnits, `${lang} lacks units: ${HOW}`).toEqual([]);
    expect(gaps.extra.concat(gaps.extraTemplates), `${lang} has entries the Chinese tables no longer have: run \`pnpm i18n:native merge\` on any work file to drop them`).toEqual([]);
    expect(gaps.invalid).toEqual([]);
  });

  // Chinese is the one language built from several tables (Traditional Chinese is converted from
  // them, every other language has one table). A text in two of them would keep only the later
  // table's translation, without a word: each text is in exactly one.
  it('has no English text in two of the Chinese tables', () => {
    const where = new Map<string, string>();
    const twice: string[] = [];
    for (const [file, dict] of ZH_CN_TABLES) {
      for (const en of Object.keys(dict)) {
        const first = where.get(en);
        if (first) twice.push(`${JSON.stringify(en)} is in ${first} and ${file}`);
        else where.set(en, file);
      }
    }
    expect(twice).toEqual([]);
    expect(Object.keys(nativeSource().dict).length).toBe(where.size);
  });

  it.each(tableLocales())('%s builds a runtime table with the Chinese scopes and template order', (lang) => {
    const cfg = builtInTranslation(lang)!;
    const src = nativeSource();
    expect(cfg.lang).toBe(lang);
    expect(Object.keys(cfg.dict)).toEqual(Object.keys(src.dict));
    expect(cfg.templates.map(([p]) => p)).toEqual(src.templates.map(([p]) => p));
    for (const [en, value] of Object.entries(src.dict)) {
      if (typeof value !== 'string') expect(cfg.dict[en], en).toEqual([NATIVE_TABLES[lang]!().dict[en], value[1]]);
    }
    for (const [source, flags, replacement] of cfg.templates) {
      expect(() => new RegExp(source, flags)).not.toThrow();
      expect(placeholders(replacement)).toBe(placeholders(src.templates.find(([p]) => p === source)![2]));
    }
    expect(builtInTranslation(lang)).toBe(cfg);
  });
});

describe('pnpm i18n:native', () => {
  const src: NativeSource = {
    dict: { Open: ['打开', 'control'], 'Open file': '打开文件', 'Press Shift+Enter to send': '按 Shift+Enter 发送' },
    templates: [
      ['^(\\d+) files?$', '', '{1} 个文件'],
      ['^Resets in (.+)$', '', '{1|dur}后重置'],
    ],
  };
  const units = { s: 's', m: 'min', h: 'h', d: 'j', w: 'sem.', mo: 'mois', y: 'an', md: '{d}/{m}', ymd: '{d}/{m}/{y}' };

  it('lists what a table lacks, with the Chinese for context', () => {
    const table: NativeTable = { units, templates: { '^(\\d+) files?$': 'Fichiers : {1}' }, dict: { Open: 'Ouvrir' } };
    const todo = buildTodo(['fr'], { fr: table }, src);
    expect(todo.format).toBe(TODO_FORMAT);
    expect(todo.languages.fr).toEqual({ dict: { 'Open file': '', 'Press Shift+Enter to send': '' }, templates: { '^Resets in (.+)$': '' }, units: {} });
    expect(todo.context.dict['Open file']).toEqual({ zh: '打开文件' });
    expect(todo.context.templates['^Resets in (.+)$']).toBe('{1|dur}后重置');
    expect(buildTodo(['fr'], { fr: { units, templates: { '^(\\d+) files?$': 'x {1}', '^Resets in (.+)$': 'y {1|dur}' }, dict: { Open: 'a', 'Open file': 'b', 'Press Shift+Enter to send': 'c Shift+Enter' } } }, src).languages).toEqual({});
  });

  it('merges a filled work file, keeps empty strings for later and rejects what does not fit', () => {
    const todo = {
      format: TODO_FORMAT,
      languages: {
        fr: {
          dict: { 'Open file': ' Ouvrir le fichier ', 'Press Shift+Enter to send': '', 'Not a source text': 'x' },
          templates: { '^Resets in (.+)$': 'Réinitialisé dans {1}', '^(\\d+) files?$': 'Fichiers : {1}' },
          units: { s: 's', bogus: 'x' },
        },
        it: { dict: { Open: 'Apri' } },
      },
    };
    const result = mergeTodo(todo, {}, src);
    expect(result.tables.fr!.dict).toEqual({ 'Open file': 'Ouvrir le fichier' });
    expect(result.tables.fr!.templates).toEqual({ '^(\\d+) files?$': 'Fichiers : {1}' });
    expect(result.tables.fr!.units).toEqual({ s: 's' });
    expect(result.added.fr).toBe(3);
    expect(result.rejected).toEqual([
      'fr: "Not a source text" is not in the Chinese tables',
      'fr: template ^Resets in (.+)$ has {1}, needs {1|dur}',
      'fr: unknown unit bogus',
      'it: not a language with a table (add it to NATIVE_TRANSLATION_LOCALES first)',
    ]);
    expect(() => mergeTodo({ format: 'other' }, {}, src)).toThrow(TODO_FORMAT);
  });

  it('finds lost tokens, wrong placeholders and another language’s script', () => {
    const table: NativeTable = {
      units: { ...units, ymd: '{d}/{m}' },
      templates: { '^(\\d+) files?$': 'Fichiers', '^Resets in (.+)$': '{1|dur}后' },
      dict: { Open: 'Ouvrir', 'Open file': 'Ouvrir le fichier', 'Press Shift+Enter to send': 'Appuyez sur Maj+Entrée', Gone: 'Parti' },
    };
    const gaps = tableGaps('fr', table, src);
    expect(gaps.extra).toEqual(['Gone']);
    expect(gaps.invalid).toEqual([
      '"Press Shift+Enter to send": Shift+Enter missing from "Appuyez sur Maj+Entrée"',
      'template ^(\\d+) files?$: placeholders (none) instead of {1}',
      'template ^Resets in (.+)$: Chinese characters in "{1|dur}后"',
      'units.ymd needs {y}, {m} and {d}',
    ]);
    expect(complete(gaps)).toBe(false);
  });

  it('writes tables in the source order, without entries the source no longer has', () => {
    const table: NativeTable = { units, templates: { '^Resets in (.+)$': 'Réinitialisé dans {1|dur}', '^(\\d+) files?$': 'Fichiers : {1}' }, dict: { 'Open file': 'Ouvrir « le » "fichier"', Open: 'Ouvrir', Gone: 'x' } };
    const text = renderTable('fr', table, src);
    expect(text).toContain("import type { NativeTable } from '../table.js';");
    expect(text).toContain('export const table = (): NativeTable => ({');
    expect(text.indexOf('"^(\\\\d+) files?$"')).toBeLessThan(text.indexOf('"^Resets in (.+)$"'));
    expect(text.indexOf('"Open": "Ouvrir"')).toBeLessThan(text.indexOf('"Open file": "Ouvrir « le » \\"fichier\\""'));
    expect(text).not.toContain('Gone');
    expect(renderIndex(['ja', 'pt-BR'])).toContain("export const NATIVE_TABLES: Partial<Record<Locale, () => NativeTable>> = { ja, 'pt-BR': ptBR };");
    expect(buildDictionary(table, src).dict).toEqual({ Open: ['Ouvrir', 'control'], 'Open file': 'Ouvrir « le » "fichier"' });
  });
});
