import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LOCALES, RTL_LOCALES, type Locale, type MetaResponse } from '../../../src/shared/api';
import { FALLBACK_LOCALE, matchLocale } from '../../../src/shared/locale';
import { request } from '../lib/api';
import { useResource } from '../lib/resource';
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
const cache = new Map<Locale, Messages>([['zh-CN', zhCN]]);
const pending = new Map<Locale, Promise<Messages>>();

/**
 * A language's dictionary, fetched once: main.tsx starts this before the first
 * render, so the provider below finds it in the cache and the first paint is
 * already in the user's language.
 */
export function loadLocale(locale: Locale): Promise<Messages> {
  const cached = cache.get(locale);
  if (cached) return Promise.resolve(cached);
  let p = pending.get(locale);
  if (!p) {
    p = request<Messages>(`./locales/${locale}.json`)
      .then((messages) => {
        if (!messages || typeof messages !== 'object') throw new Error(`locales/${locale}.json holds no dictionary`);
        cache.set(locale, messages);
        return messages;
      })
      // A failure is not remembered: the next call asks again.
      .finally(() => pending.delete(locale));
    pending.set(locale, p);
  }
  return p;
}

/** The dictionary already loaded for `locale`, if any. */
export const loadedLocale = (locale: Locale): Messages | undefined => cache.get(locale);

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Best match for the browser language, used only before settings load. */
export function guessLocale(languages: readonly string[]): Locale {
  return matchLocale(languages) ?? FALLBACK_LOCALE;
}

function lookup(dict: Messages, key: string): string | undefined {
  let node: unknown = dict;
  for (const part of key.split('.')) {
    if (node && typeof node === 'object') node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof node === 'string' ? node : undefined;
}

// Built once per language: busy lists format thousands of messages, and building an Intl object costs far more than using one.
const numberFormats = new Map<Locale, Intl.NumberFormat>();
const pluralRulesOf = new Map<Locale, Intl.PluralRules>();
function numberFormat(locale: Locale): Intl.NumberFormat {
  let f = numberFormats.get(locale);
  if (!f) numberFormats.set(locale, (f = new Intl.NumberFormat(locale)));
  return f;
}
function pluralRules(locale: Locale): Intl.PluralRules {
  let r = pluralRulesOf.get(locale);
  if (!r) pluralRulesOf.set(locale, (r = new Intl.PluralRules(locale)));
  return r;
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
  if (!params || !template.includes('{')) return template;
  const nf = numberFormat(locale);
  let out = template.replace(PLURAL, (_m, name: string, body: string) => {
    const rules = pluralRules(locale);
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

/** The page's language and reading direction (main.tsx sets them before the first render too). */
export function applyDocumentLocale(locale: Locale): void {
  document.documentElement.lang = locale;
  document.documentElement.dir = RTL_LOCALES.includes(locale) ? 'rtl' : 'ltr';
}

/**
 * A dictionary that failed to load is asked for again when the panel shows again and when the
 * service answers again (the sidebar polls /api/meta): at most this many times for one language,
 * and never sooner than this after the last try, so a server that cannot serve it is not pressed.
 */
export const LOCALE_RETRIES = 5;
export const LOCALE_RETRY_GAP_MS = 10_000;

interface Shown {
  locale: Locale;
  messages: Messages;
}

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [dict, setDict] = useState<Shown>(() => {
    const own = cache.get(locale);
    if (own) return { locale, messages: own };
    // Until it loads: English if that has (the language ZeroG falls back to), else the built-in table.
    const fallback = cache.get(FALLBACK_LOCALE);
    return fallback ? { locale: FALLBACK_LOCALE, messages: fallback } : { locale: DEFAULT_LOCALE, messages: zhCN };
  });
  /** Only the built-in table has been shown, never one that was chosen or loaded: a failed load then switches to English. */
  const builtInOnly = useRef(dict.messages === zhCN && locale !== DEFAULT_LOCALE);
  /** The language whose dictionary failed to load, and when (cleared once one loads). */
  const [failed, setFailed] = useState<{ locale: Locale; at: number } | null>(null);
  /** Bumped to load the dictionary again. */
  const [attempt, setAttempt] = useState(0);
  const tries = useRef({ locale, count: 0, at: 0 });

  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry (a new attempt) loads the same language again
  useEffect(() => {
    let cancelled = false;
    const show = (next: Shown) => {
      builtInOnly.current = false;
      // Already showing it (main.tsx loaded it before the first render): nothing to change.
      setDict((d) => (d.locale === next.locale && d.messages === next.messages ? d : next));
    };
    const cached = cache.get(locale);
    if (cached) {
      show({ locale, messages: cached });
      setFailed(null);
      return;
    }
    if (tries.current.locale !== locale) tries.current = { locale, count: 0, at: 0 };
    tries.current.at = Date.now();
    loadLocale(locale).then(
      (messages) => {
        if (cancelled) return;
        show({ locale, messages });
        setFailed(null);
      },
      () => {
        if (cancelled) return;
        setFailed({ locale, at: Date.now() });
        // What is shown stays: the last dictionary that loaded. Only the built-in table, there because
        // nothing has loaded, gives way to English, the language ZeroG falls back to (src/shared/locale.ts).
        if (!builtInOnly.current || locale === FALLBACK_LOCALE) return;
        loadLocale(FALLBACK_LOCALE).then(
          (messages) => {
            if (!cancelled && builtInOnly.current) show({ locale: FALLBACK_LOCALE, messages });
          },
          () => {},
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [locale, attempt]);

  const retry = useCallback(() => {
    const t = tries.current;
    if (t.count >= LOCALE_RETRIES || Date.now() - t.at < LOCALE_RETRY_GAP_MS) return;
    t.count++;
    setAttempt((n) => n + 1);
  }, []);
  const missing = failed?.locale === locale ? failed : null;
  // The service answered (a poll of /api/meta came back after the failure): it may serve the file now.
  const answeredAt = useResource<MetaResponse>(missing ? '/api/meta' : null).updatedAt;
  useEffect(() => {
    if (missing && answeredAt > missing.at) retry();
  }, [missing, answeredAt, retry]);
  useEffect(() => {
    if (!missing) return;
    const onShow = () => {
      if (document.visibilityState === 'visible') retry();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [missing, retry]);

  // Before paint, so a right-to-left language never shows a frame laid out left to right.
  useLayoutEffect(() => applyDocumentLocale(dict.locale), [dict.locale]);

  const value = useMemo(() => makeI18n(dict.locale, dict.messages), [dict]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}
