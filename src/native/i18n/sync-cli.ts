import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { NATIVE_TRANSLATION_LOCALES, type Locale } from '../../shared/api.js';
import { nativeSource } from './index.js';
import { complete, placeholders, tableGaps, UNIT_KEYS, type NativeSource, type NativeTable, type TableGaps } from './table.js';
import { NATIVE_TABLES } from './tables/index.js';

/*
 * pnpm i18n:native <command> [options]
 *
 * Keeps the built-in translations of Antigravity's interface complete. The Chinese
 * tables (zh-cn-*.ts, templates.ts) list what ZeroG translates; every language in
 * tables/ must translate all of it, and tests/native-i18n.test.ts fails until it does.
 *
 *   status             what each language still lacks; exit code 1 when one lacks anything
 *   todo [--out FILE]  write a work file with every text a language lacks, with the Chinese
 *                      for context (default native-i18n-todo.json); fill in the empty strings
 *   merge FILE         take the filled-in translations into tables/<lang>.ts; entries whose
 *                      English is no longer translated are dropped, and every table is
 *                      rewritten in the source's order
 *   --lang ja,ko       only these languages (status, todo)
 */

export const TODO_FORMAT = 'zerog-native-i18n-todo';

/** The languages with a table of their own (Chinese is the source, Traditional is converted from it). */
export function tableLocales(): Locale[] {
  return NATIVE_TRANSLATION_LOCALES.filter((l) => l !== 'zh-CN' && l !== 'zh-TW');
}

const NAMES: Partial<Record<Locale, string>> = {
  ja: 'Japanese',
  ko: 'Korean',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  'pt-BR': 'Brazilian Portuguese',
  ru: 'Russian',
  it: 'Italian',
  vi: 'Vietnamese',
  tr: 'Turkish',
  pl: 'Polish',
  cs: 'Czech',
  ar: 'Arabic',
  id: 'Indonesian',
  th: 'Thai',
  en: 'English',
};

const EMPTY: NativeTable = { units: {}, templates: {}, dict: {} };
const ident = (lang: Locale) => lang.replace(/-(\w)/g, (_m, c: string) => c.toUpperCase());
const q = (s: string) => JSON.stringify(s);

export interface TodoFile {
  format: typeof TODO_FORMAT;
  howTo: string;
  context: { dict: Record<string, { zh: string; scope?: string }>; templates: Record<string, string> };
  languages: Partial<Record<Locale, { dict: Record<string, string>; templates: Record<string, string>; units: Record<string, string> }>>;
}

/** Every text the languages lack, as a work file to fill in. */
export function buildTodo(langs: Locale[], tables: Partial<Record<Locale, NativeTable>>, src: NativeSource): TodoFile {
  const todo: TodoFile = {
    format: TODO_FORMAT,
    howTo:
      'Fill in every empty string with the translation of its English key (the key of the Chinese tables), then run `pnpm i18n:native merge <this file>`. ' +
      'context has the Chinese for each text: it shows how an ambiguous text was understood; scope "menu"/"control" marks short labels shown only in menus or buttons. ' +
      'Templates keep exactly the Chinese placeholders ({1} as is, {1|dur} a duration, {1|date} a date, {1|t} a looked-up text). Units: s m h d w mo y after a number; md and ymd are date patterns with {y} {m} {d}. ' +
      'Keep product names, code, keys and shortcuts as they are. Empty strings are left for later.',
    context: { dict: {}, templates: {} },
    languages: {},
  };
  const zhTemplates = new Map(src.templates.map(([p, , zh]) => [p, zh]));
  for (const lang of langs) {
    const gaps = tableGaps(lang, tables[lang] ?? EMPTY, src);
    if (!gaps.missing.length && !gaps.missingTemplates.length && !gaps.missingUnits.length) continue;
    todo.languages[lang] = {
      dict: Object.fromEntries(gaps.missing.map((en) => [en, ''])),
      templates: Object.fromEntries(gaps.missingTemplates.map((p) => [p, ''])),
      units: Object.fromEntries(gaps.missingUnits.map((k) => [k, ''])),
    };
    for (const en of gaps.missing) {
      const v = src.dict[en]!;
      todo.context.dict[en] = typeof v === 'string' ? { zh: v } : { zh: v[0], scope: v[1] };
    }
    for (const p of gaps.missingTemplates) todo.context.templates[p] = zhTemplates.get(p)!;
  }
  return todo;
}

export interface MergeResult {
  tables: Partial<Record<Locale, NativeTable>>;
  added: Partial<Record<Locale, number>>;
  /** Entries not taken, with the reason. */
  rejected: string[];
}

/** Takes a filled-in work file into copies of the tables. Empty strings stay to do; wrong entries are rejected. */
export function mergeTodo(todo: unknown, tables: Partial<Record<Locale, NativeTable>>, src: NativeSource): MergeResult {
  const t = todo as Partial<TodoFile> | null;
  if (!t || t.format !== TODO_FORMAT || !t.languages || typeof t.languages !== 'object') throw new Error(`not a ${TODO_FORMAT} file`);
  const out: Partial<Record<Locale, NativeTable>> = {};
  for (const lang of tableLocales()) {
    const tb = tables[lang] ?? EMPTY;
    out[lang] = { units: { ...tb.units }, templates: { ...tb.templates }, dict: { ...tb.dict } };
  }
  const zhTemplates = new Map(src.templates.map(([p, , zh]) => [p, zh]));
  const added: Partial<Record<Locale, number>> = {};
  const rejected: string[] = [];
  for (const [lang, part] of Object.entries(t.languages) as [Locale, NonNullable<TodoFile['languages'][Locale]>][]) {
    const table = out[lang];
    if (!table) {
      rejected.push(`${lang}: not a language with a table (add it to NATIVE_TRANSLATION_LOCALES first)`);
      continue;
    }
    let n = 0;
    for (const [en, value] of Object.entries(part.dict ?? {})) {
      if (typeof value !== 'string' || !value.trim()) continue;
      if (!(en in src.dict)) rejected.push(`${lang}: ${q(en)} is not in the Chinese tables`);
      else {
        table.dict[en] = value.trim();
        n++;
      }
    }
    for (const [pattern, value] of Object.entries(part.templates ?? {})) {
      if (typeof value !== 'string' || !value.trim()) continue;
      const zh = zhTemplates.get(pattern);
      if (zh === undefined) rejected.push(`${lang}: template ${pattern} is not in templates.ts`);
      else if (placeholders(value) !== placeholders(zh)) rejected.push(`${lang}: template ${pattern} has ${placeholders(value) || 'no placeholders'}, needs ${placeholders(zh)}`);
      else {
        table.templates[pattern] = value.trim();
        n++;
      }
    }
    for (const [k, value] of Object.entries(part.units ?? {})) {
      if (typeof value !== 'string' || !value.trim()) continue;
      if (!(UNIT_KEYS as readonly string[]).includes(k)) rejected.push(`${lang}: unknown unit ${k}`);
      else {
        table.units[k] = value.trim();
        n++;
      }
    }
    added[lang] = n;
  }
  return { tables: out, added, rejected };
}

/** A language table as its source file: units, then templates and texts in the source's order. */
export function renderTable(lang: Locale, table: NativeTable, src: NativeSource): string {
  const lines = [
    `// Antigravity's interface in ${NAMES[lang] ?? lang} (${lang}): what ZeroG shows in place of its English texts.`,
    '// Keys are the English texts of the Chinese tables (../zh-cn-*.ts, ../templates.ts), which also decide',
    '// where a short text applies. Kept complete by `pnpm i18n:native` (see docs/COMPATIBILITY.md).',
    "import type { NativeTable } from '../table.js';",
    '',
    '// A function, so that only the language in use is ever built in memory.',
    'export const table = (): NativeTable => ({',
    `  units: {${UNIT_KEYS.filter((k) => table.units[k]).map((k) => ` ${k}: ${q(table.units[k]!)}`).join(',')} },`.replace('{ }', '{}'),
    '  templates: {',
    ...src.templates.filter(([p]) => table.templates[p]).map(([p]) => `    ${q(p)}: ${q(table.templates[p]!)},`),
    '  },',
    '  dict: {',
    ...Object.keys(src.dict)
      .filter((en) => table.dict[en])
      .map((en) => `    ${q(en)}: ${q(table.dict[en]!)},`),
    '  },',
    '});',
    '',
  ];
  return lines.join('\n');
}

/** tables/index.ts for the languages that have a table. */
export function renderIndex(langs: Locale[]): string {
  return [
    '// The language tables besides Chinese, one per language in NATIVE_TRANSLATION_LOCALES.',
    '// Written by `pnpm i18n:native merge`.',
    "import type { Locale } from '../../../shared/api.js';",
    "import type { NativeTable } from '../table.js';",
    ...langs.map((l) => `import { table as ${ident(l)} } from './${l}.js';`),
    '',
    `export const NATIVE_TABLES: Partial<Record<Locale, () => NativeTable>> = { ${langs.map((l) => (ident(l) === l ? l : `'${l}': ${ident(l)}`)).join(', ')} };`,
    '',
  ].join('\n');
}

/** Every language table, built. */
export function loadTables(): Partial<Record<Locale, NativeTable>> {
  return Object.fromEntries(Object.entries(NATIVE_TABLES).map(([lang, build]) => [lang, build!()]));
}

function summary(lang: Locale, gaps: TableGaps, src: NativeSource): string {
  const total = Object.keys(src.dict).length;
  const parts = [
    `${String(total - gaps.missing.length).padStart(5)}/${total} texts`,
    `${src.templates.length - gaps.missingTemplates.length}/${src.templates.length} templates`,
    gaps.missingUnits.length ? `units missing: ${gaps.missingUnits.join(' ')}` : 'units ✓',
  ];
  if (gaps.extra.length + gaps.extraTemplates.length) parts.push(`${gaps.extra.length + gaps.extraTemplates.length} no longer used`);
  if (gaps.invalid.length) parts.push(`${gaps.invalid.length} to fix`);
  return `${complete(gaps) ? '✓' : '✗'} ${lang.padEnd(6)} ${parts.join(' · ')}`;
}

/** One line per language, for `status` and `pnpm compat:scan`. */
export function statusLines(langs: Locale[] = tableLocales(), tables = loadTables(), src = nativeSource()): { lines: string[]; ok: boolean } {
  let ok = true;
  const lines: string[] = [];
  for (const lang of langs) {
    const gaps = tableGaps(lang, tables[lang] ?? EMPTY, src);
    if (!complete(gaps)) ok = false;
    lines.push(summary(lang, gaps, src));
  }
  return { lines, ok };
}

function option(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

export async function main(argv: string[], root: string): Promise<number> {
  const [command, arg] = argv;
  const src = nativeSource();
  const only = option(argv, '--lang')?.split(',').map((s) => s.trim()) as Locale[] | undefined;
  const langs = tableLocales().filter((l) => !only || only.includes(l));
  const dir = join(root, 'src', 'native', 'i18n', 'tables');
  const tables = loadTables();

  if (command === 'status' || command === undefined) {
    const { lines, ok } = statusLines(langs, tables, src);
    for (const line of lines) console.log(line);
    for (const lang of langs) {
      const gaps = tableGaps(lang, tables[lang] ?? EMPTY, src);
      for (const p of gaps.invalid.slice(0, 20)) console.log(`  ${lang}: ${p}`);
    }
    if (!ok) console.log('\nRun `pnpm i18n:native todo`, translate the work file, then `pnpm i18n:native merge <file>`.');
    return ok ? 0 : 1;
  }

  if (command === 'todo') {
    const out = resolve(option(argv, '--out') ?? 'native-i18n-todo.json');
    const todo = buildTodo(langs, tables, src);
    const count = Object.values(todo.languages).reduce((n, l) => n + Object.keys(l!.dict).length + Object.keys(l!.templates).length + Object.keys(l!.units).length, 0);
    if (!count) {
      console.log('Every language is complete; nothing to translate.');
      return 0;
    }
    await writeFile(out, `${JSON.stringify(todo, null, 2)}\n`);
    for (const [lang, l] of Object.entries(todo.languages)) console.log(`${lang.padEnd(6)} ${Object.keys(l!.dict).length} texts, ${Object.keys(l!.templates).length} templates, ${Object.keys(l!.units).length} units`);
    console.log(`\nWrote ${out}. Fill in the empty strings, then run: pnpm i18n:native merge ${out}`);
    return 0;
  }

  if (command === 'merge') {
    if (!arg) throw new Error('usage: pnpm i18n:native merge <file>');
    const todo = JSON.parse(await readFile(resolve(arg), 'utf8')) as unknown;
    const result = mergeTodo(todo, tables, src);
    const all = tableLocales();
    for (const lang of all) await writeFile(join(dir, `${lang}.ts`), renderTable(lang, result.tables[lang]!, src));
    await writeFile(join(dir, 'index.ts'), renderIndex(all));
    for (const [lang, n] of Object.entries(result.added)) console.log(`${lang.padEnd(6)} ${n} taken`);
    for (const r of result.rejected) console.log(`  not taken: ${r}`);
    const { lines, ok } = statusLines(all, result.tables, src);
    console.log('');
    for (const line of lines) console.log(line);
    return result.rejected.length || !ok ? 1 : 0;
  }

  throw new Error(`unknown command ${command}; use status, todo or merge`);
}
