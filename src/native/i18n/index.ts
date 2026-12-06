import type { Locale } from '../../shared/api.js';
import type { Dictionary, Template, TranslateConfig } from '../runtime.js';
import { ZH_CN_TEMPLATES, ZH_CN_UNITS, ZH_TW_UNITS } from './templates.js';
import { ZH_CN_BASE } from './zh-cn-dict.js';
import { ZH_CN_EXTRA } from './zh-cn-extra.js';
import { ZH_CN_SWEEP } from './zh-cn-sweep.js';
import { ZH_CN_SWEEP2 } from './zh-cn-sweep2.js';
import { toZhTw } from './zh-tw.js';

/** ZeroG languages that have an Antigravity UI translation. */
export const NATIVE_TRANSLATION_LOCALES: readonly Locale[] = ['zh-CN', 'zh-TW'];

const cache = new Map<Locale, TranslateConfig>();

function convert(dict: Dictionary, fn: (s: string) => string): Dictionary {
  const out: Dictionary = {};
  for (const [en, value] of Object.entries(dict)) out[en] = typeof value === 'string' ? fn(value) : [fn(value[0]), value[1]];
  return out;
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

/** The tables ZeroG ships for a language, or null when it has none. */
export function builtInTranslation(lang: Locale): TranslateConfig | null {
  if (!NATIVE_TRANSLATION_LOCALES.includes(lang)) return null;
  const hit = cache.get(lang);
  if (hit) return hit;
  // Hand-checked additions win over the sweep, which wins over the base table.
  const zh: Dictionary = { ...ZH_CN_BASE, ...ZH_CN_SWEEP, ...ZH_CN_SWEEP2, ...ZH_CN_EXTRA };
  const config: TranslateConfig =
    lang === 'zh-CN'
      ? { lang, dict: zh, templates: ZH_CN_TEMPLATES, units: ZH_CN_UNITS }
      : {
          lang,
          dict: convert(zh, toZhTw),
          templates: ZH_CN_TEMPLATES.map(([source, flags, replacement]): Template => [source, flags, toZhTw(replacement)]),
          units: ZH_TW_UNITS,
        };
  cache.set(lang, config);
  return config;
}
