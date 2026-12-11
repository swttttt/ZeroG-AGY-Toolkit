import { NATIVE_TRANSLATION_LOCALES, type Locale } from '../../shared/api.js';
import type { Dictionary, Template, TranslateConfig } from '../runtime.js';
import { buildDictionary, type NativeSource } from './table.js';
import { NATIVE_TABLES } from './tables/index.js';
import { ZH_CN_TEMPLATES, ZH_CN_UNITS, ZH_TW_UNITS } from './templates.js';
import { ZH_CN_BASE } from './zh-cn-dict.js';
import { ZH_CN_EXTRA } from './zh-cn-extra.js';
import { ZH_CN_SWEEP } from './zh-cn-sweep.js';
import { ZH_CN_SWEEP2 } from './zh-cn-sweep2.js';
import { toZhTw } from './zh-tw.js';

/** ZeroG languages that have an Antigravity UI translation. */
export { NATIVE_TRANSLATION_LOCALES };

const cache = new Map<Locale, TranslateConfig>();

function convert(dict: Dictionary, fn: (s: string) => string): Dictionary {
  const out: Dictionary = {};
  for (const [en, value] of Object.entries(dict)) out[en] = typeof value === 'string' ? fn(value) : [fn(value[0]), value[1]];
  return out;
}

let source: NativeSource | null = null;

/**
 * The Simplified Chinese tables, by file. No English text is in two of them
 * (tests/native-i18n.test.ts): a later table would silently replace the earlier
 * one's entry, so a correction is made where the text already is.
 */
export const ZH_CN_TABLES: ReadonlyArray<readonly [file: string, dict: Dictionary]> = [
  ['zh-cn-dict.ts', ZH_CN_BASE],
  ['zh-cn-sweep.ts', ZH_CN_SWEEP],
  ['zh-cn-sweep2.ts', ZH_CN_SWEEP2],
  ['zh-cn-extra.ts', ZH_CN_EXTRA],
];

/** What ZeroG translates: the Simplified Chinese tables. Every other language follows this list. */
export function nativeSource(): NativeSource {
  source ??= { dict: Object.assign({}, ...ZH_CN_TABLES.map(([, dict]) => dict)) as Dictionary, templates: ZH_CN_TEMPLATES };
  return source;
}

const merged = new Map<Locale, { revision: number; config: TranslateConfig }>();

/**
 * The translation for a ZeroG language: the built-in tables with the user's custom
 * dictionary over them. A language without built-in tables is translated from the
 * custom dictionary alone. Null when neither has anything for it.
 */
export function translationFor(lang: Locale, custom?: { dict: Dictionary; revision: number }): TranslateConfig | null {
  const base = builtInTranslation(lang);
  if (!custom || !Object.keys(custom.dict).length) return base;
  const hit = merged.get(lang);
  if (hit && hit.revision === custom.revision) return hit.config;
  // Durations and dates stay in English where ZeroG has no units for the language.
  const config: TranslateConfig = base ? { ...base, dict: { ...base.dict, ...custom.dict } } : { lang, dict: { ...custom.dict }, templates: [], units: {} };
  merged.set(lang, { revision: custom.revision, config });
  return config;
}

/**
 * Whether ZeroG ships tables for a language, without building or reading them (in the built
 * server each language's table is a file that is read the first time it is used).
 */
export function hasBuiltInTranslation(lang: Locale): boolean {
  return NATIVE_TRANSLATION_LOCALES.includes(lang) && (lang === 'zh-CN' || lang === 'zh-TW' || NATIVE_TABLES[lang] !== undefined);
}

/** The tables ZeroG ships for a language, or null when it has none. */
export function builtInTranslation(lang: Locale): TranslateConfig | null {
  if (!NATIVE_TRANSLATION_LOCALES.includes(lang)) return null;
  const hit = cache.get(lang);
  if (hit) return hit;
  const zh = nativeSource();
  let config: TranslateConfig;
  if (lang === 'zh-CN') config = { lang, dict: zh.dict, templates: zh.templates, units: ZH_CN_UNITS };
  else if (lang === 'zh-TW') {
    config = {
      lang,
      dict: convert(zh.dict, toZhTw),
      templates: zh.templates.map(([pattern, flags, replacement]): Template => [pattern, flags, toZhTw(replacement)]),
      units: ZH_TW_UNITS,
    };
  } else {
    // Built only when the language is in use; the runtime form keeps the strings, not the table.
    const table = NATIVE_TABLES[lang]?.();
    if (!table) return null;
    config = { lang, ...buildDictionary(table, zh), units: table.units };
  }
  cache.set(lang, config);
  return config;
}
