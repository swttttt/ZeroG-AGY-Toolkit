import type { Locale } from '../../shared/api.js';
import type { Dictionary, Template } from '../runtime.js';

/**
 * A built-in translation of Antigravity's interface into one language besides Chinese.
 *
 * The English texts, where each applies (menus, controls) and the order of the
 * templates come from the Chinese tables (zh-cn-*.ts, templates.ts): they are the
 * one list of what ZeroG translates. A language table only says how each reads in
 * that language, and `pnpm i18n:native` keeps every table complete against that list.
 */
export interface NativeTable {
  /** Duration units after a number (s, m, h, d, w, mo, y) and numeric date patterns (md, ymd with {y}/{m}/{d}). */
  units: Record<string, string>;
  /** Template pattern source (as in templates.ts) → replacement with the Chinese one's placeholders. */
  templates: Record<string, string>;
  /** English text (a key of the Chinese tables) → translation. */
  dict: Record<string, string>;
}

/** What every language table translates: the Chinese tables' entries and templates. */
export interface NativeSource {
  dict: Dictionary;
  templates: Template[];
}

export const UNIT_KEYS = ['s', 'm', 'h', 'd', 'w', 'mo', 'y', 'md', 'ymd'] as const;

/** The placeholders of a template replacement, sorted: "{1|dur} {2}". */
export function placeholders(replacement: string): string {
  return (replacement.match(/\{\d(?:\|(?:dur|date|t))?\}/g) ?? []).sort().join(' ');
}

/** Parts of an English text that must come through a translation unchanged. */
export function protectedTokens(en: string): string[] {
  return en.match(/(\{[^{}\s]+\}|%[sd]|\$\d|https?:\/\/\S+|`[^`]+`|\b(?:Ctrl|Cmd|Alt|Shift|Option)\+\S+|⌘\S*)/g) ?? [];
}

const SCRIPTS: Array<[RegExp, string, readonly Locale[]]> = [
  [/[㐀-鿿]/, 'Chinese characters', ['zh-CN', 'zh-TW', 'ja']],
  [/[぀-ヿ]/, 'kana', ['ja']],
  [/[가-힯]/, 'Hangul', ['ko']],
  [/[฀-๿]/, 'Thai script', ['th']],
  [/[Ѐ-ӿ]/, 'Cyrillic', ['ru']],
];

export interface TableGaps {
  /** English texts with no translation yet. */
  missing: string[];
  /** Template patterns with no replacement yet. */
  missingTemplates: string[];
  /** Unit keys not set. */
  missingUnits: string[];
  /** Entries whose English text is no longer in the source (reworded or gone in Antigravity). */
  extra: string[];
  extraTemplates: string[];
  /** Entries present but wrong: lost placeholders or tokens, another language's script. */
  invalid: string[];
}

/** Everything a language table lacks or gets wrong against the source. */
export function tableGaps(lang: Locale, table: NativeTable, source: NativeSource): TableGaps {
  const gaps: TableGaps = { missing: [], missingTemplates: [], missingUnits: [], extra: [], extraTemplates: [], invalid: [] };
  const foreign = (text: string) => SCRIPTS.find(([re, , own]) => !own.includes(lang) && re.test(text))?.[1] ?? null;
  for (const en of Object.keys(source.dict)) {
    const t = table.dict[en];
    if (typeof t !== 'string' || !t.trim()) {
      gaps.missing.push(en);
      continue;
    }
    const lost = protectedTokens(en).filter((tok) => !t.includes(tok));
    if (lost.length) gaps.invalid.push(`${JSON.stringify(en)}: ${lost.join(', ')} missing from ${JSON.stringify(t)}`);
    const script = foreign(t);
    if (script && !foreign(en)) gaps.invalid.push(`${JSON.stringify(en)}: ${script} in ${JSON.stringify(t)}`);
  }
  for (const en of Object.keys(table.dict)) if (!(en in source.dict)) gaps.extra.push(en);
  const patterns = new Set(source.templates.map(([p]) => p));
  for (const [pattern, , zh] of source.templates) {
    const r = table.templates[pattern];
    if (typeof r !== 'string' || !r.trim()) gaps.missingTemplates.push(pattern);
    else if (placeholders(r) !== placeholders(zh)) gaps.invalid.push(`template ${pattern}: placeholders ${placeholders(r) || '(none)'} instead of ${placeholders(zh)}`);
    else if (foreign(r)) gaps.invalid.push(`template ${pattern}: ${foreign(r)} in ${JSON.stringify(r)}`);
  }
  for (const p of Object.keys(table.templates)) if (!patterns.has(p)) gaps.extraTemplates.push(p);
  for (const k of UNIT_KEYS) if (typeof table.units[k] !== 'string' || !table.units[k]!.trim()) gaps.missingUnits.push(k);
  if (table.units.md && !(table.units.md.includes('{m}') && table.units.md.includes('{d}'))) gaps.invalid.push('units.md needs {m} and {d}');
  if (table.units.ymd && !['{y}', '{m}', '{d}'].every((p) => table.units.ymd!.includes(p))) gaps.invalid.push('units.ymd needs {y}, {m} and {d}');
  return gaps;
}

export function complete(gaps: TableGaps): boolean {
  return Object.values(gaps).every((list) => list.length === 0);
}

/** The runtime form of a language table: the source's entries in its order, each with its scope. */
export function buildDictionary(table: NativeTable, source: NativeSource): { dict: Dictionary; templates: Template[] } {
  const dict: Dictionary = {};
  for (const [en, value] of Object.entries(source.dict)) {
    const t = table.dict[en];
    if (!t) continue;
    dict[en] = typeof value === 'string' ? t : [t, value[1]];
  }
  const templates: Template[] = [];
  for (const [pattern, flags] of source.templates) {
    const r = table.templates[pattern];
    if (r) templates.push([pattern, flags, r]);
  }
  return { dict, templates };
}
