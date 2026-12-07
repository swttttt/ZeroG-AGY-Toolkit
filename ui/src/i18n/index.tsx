import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LOCALES, RTL_LOCALES, type Locale } from '../../../src/shared/api';
import { request } from '../lib/api';
import { zhCN } from './locales/zh-CN';

/** Same shape as the base dictionary, any string values. */
export type Dict<T> = { [K in keyof T]: T[K] extends string ? string : Dict<T[K]> };
export type Messages = Dict<typeof zhCN>;

type Paths<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];
export type MessageKey = Paths<typeof zhCN>;
export type Params = Record<string, string | number>;

export const DEFAULT_LOCALE: Locale = 'zh-CN';

/** Native names: a language is always listed in its own script. */
export const LOCALE_NAMES: Record<Locale, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  'pt-BR': 'Português (Brasil)',
  ru: 'Русский',
  it: 'Italiano',
  vi: 'Tiếng Việt',
  tr: 'Türkçe',
  pl: 'Polski',
  cs: 'Čeština',
  ar: 'العربية',
  id: 'Bahasa Indonesia',
  th: 'ไทย',
};

/**
 * The other languages are JSON files next to the page (locales/<locale>.json,
 * written from ./locales by vite.config.ts), fetched like the API: an import()
 * would be turned away by Antigravity's gateway (see vite.config.ts).
 */
const loadLocale = (locale: Exclude<Locale, 'zh-CN'>): Promise<Messages> => request<Messages>(`./locales/${locale}.json`);

const cache = new Map<Locale, Messages>([['zh-CN', zhCN]]);

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Best match for the browser language, used only before settings load. */
export function guessLocale(languages: readonly string[]): Locale {
  for (const raw of languages) {
    const tag = raw.toLowerCase();
    if (tag.startsWith('zh')) return /tw|hk|mo|hant/.test(tag) ? 'zh-TW' : 'zh-CN';
    if (tag.startsWith('pt')) return 'pt-BR';
    const base = tag.split('-')[0];
    const hit = LOCALES.find((l) => l.toLowerCase() === base);
    if (hit) return hit;
  }
  return DEFAULT_LOCALE;
}

function lookup(dict: Messages, key: string): string | undefined {
  let node: unknown = dict;
  for (const part of key.split('.')) {
    if (node && typeof node === 'object') node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof node === 'string' ? node : undefined;
}

// A branch may hold other {placeholders} (one level), filled in after the branch is picked.
const PLURAL = /\{(\w+), plural, ((?:[=\w]+ \{(?:[^{}]|\{\w+\})*\}\s*)+)\}/g;
const CASE = /([=\w]+) \{((?:[^{}]|\{\w+\})*)\}/g;

/**
 * Formats a message: `{name}` placeholders and an ICU-style plural subset
 * (`{n, plural, one {# item} other {# items}}`) using Intl.PluralRules, so
 * Russian, French and the rest get their own plural categories.
 */
export function formatMessage(template: string, params: Params | undefined, locale: Locale): string {
  if (!params) return template;
  const nf = new Intl.NumberFormat(locale);
  const rules = new Intl.PluralRules(locale);
  let out = template.replace(PLURAL, (_m, name: string, body: string) => {
    const value = Number(params[name] ?? 0);
    const cases = new Map<string, string>();
    for (const c of body.matchAll(CASE)) cases.set(c[1]!, c[2]!);
    const chosen = cases.get(`=${value}`) ?? cases.get(rules.select(value)) ?? cases.get('other') ?? '';
    return chosen.replace(/#/g, nf.format(value));
  });
  out = out.replace(/\{(\w+)\}/g, (m, name: string) => {
    const v = params[name];
    if (v === undefined) return m;
    return typeof v === 'number' ? nf.format(v) : v;
  });
  return out;
}

export interface I18n {
  locale: Locale;
  t: (key: MessageKey, params?: Params) => string;
  /** For keys built at runtime (e.g. host-provided enum names); falls back to `fallback`. */
  tx: (key: string, params?: Params, fallback?: string) => string;
}

function makeI18n(locale: Locale, dict: Messages): I18n {
  const tx = (key: string, params?: Params, fallback?: string) => {
    const template = lookup(dict, key) ?? lookup(zhCN, key);
    return template === undefined ? (fallback ?? key) : formatMessage(template, params, locale);
  };
  return { locale, t: tx as I18n['t'], tx };
}

const I18nContext = createContext<I18n>(makeI18n(DEFAULT_LOCALE, zhCN));

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [dict, setDict] = useState<{ locale: Locale; messages: Messages }>(() => ({
    locale: cache.has(locale) ? locale : DEFAULT_LOCALE,
    messages: cache.get(locale) ?? zhCN,
  }));

  useEffect(() => {
    let cancelled = false;
    const cached = cache.get(locale);
    if (cached) {
      setDict({ locale, messages: cached });
    } else if (locale !== 'zh-CN') {
      loadLocale(locale)
        .then((messages) => {
          cache.set(locale, messages);
          if (!cancelled) setDict({ locale, messages });
        })
        .catch(() => {
          if (!cancelled) setDict({ locale: DEFAULT_LOCALE, messages: zhCN });
        });
    }
    return () => {
      cancelled = true;
    };
  }, [locale]);

  useEffect(() => {
    document.documentElement.lang = dict.locale;
    document.documentElement.dir = RTL_LOCALES.includes(dict.locale) ? 'rtl' : 'ltr';
  }, [dict.locale]);

  const value = useMemo(() => makeI18n(dict.locale, dict.messages), [dict]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}
