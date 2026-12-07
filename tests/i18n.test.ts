import { describe, expect, it } from 'vitest';
import { LOCALES } from '../src/shared/api';
import { formatMessage, guessLocale, type Messages } from '../ui/src/i18n/index';
import { zhCN } from '../ui/src/i18n/locales/zh-CN';

type Flat = Map<string, string>;
function flatten(node: object, prefix = '', out: Flat = new Map()): Flat {
  for (const [k, v] of Object.entries(node)) {
    if (typeof v === 'string') out.set(`${prefix}${k}`, v);
    else flatten(v as object, `${prefix}${k}.`, out);
  }
  return out;
}
// The set of names: a plural's branches may each repeat one.
const placeholders = (s: string) => [...new Set([...s.matchAll(/\{(\w+)[},]/g)].map((m) => m[1]))].sort();
const lines = (s: string) => s.split('\n').length;

const base = flatten(zhCN);
const others = LOCALES.filter((l) => l !== 'zh-CN');

describe('locale dictionaries', async () => {
  const loaded = await Promise.all(others.map(async (l) => [l, ((await import(`../ui/src/i18n/locales/${l}.ts`)) as { messages: Messages }).messages] as const));

  it.each(loaded)('%s has exactly the keys of zh-CN', (_l, messages) => {
    expect([...flatten(messages).keys()].sort()).toEqual([...base.keys()].sort());
  });

  it.each(loaded)('%s keeps every placeholder, plural and line break', (locale, messages) => {
    for (const [key, value] of flatten(messages)) {
      const source = base.get(key)!;
      expect(placeholders(value), `${locale} ${key}`).toEqual(placeholders(source));
      expect(value.includes(', plural,'), `${locale} ${key}`).toBe(source.includes(', plural,'));
      expect(lines(value), `${locale} ${key}`).toBe(lines(source));
      expect(value.trim().length, `${locale} ${key}`).toBeGreaterThan(0);
    }
  });

  it.each(loaded)('%s plural messages render for 0, 1, 2, 5, 21', (locale, messages) => {
    for (const [key, value] of flatten(messages)) {
      if (!value.includes(', plural,')) continue;
      // Other placeholders in the same message (a name, a tag) get a stand-in value.
      const others = Object.fromEntries([...value.matchAll(/\{(\w+)\}/g)].map((m) => [m[1]!, 'x']));
      for (const n of [0, 1, 2, 5, 21]) {
        const out = formatMessage(value, { ...others, n }, locale);
        expect(out, `${locale} ${key} n=${n}`).not.toMatch(/[{}]/);
        // Arabic says "no calls", "one call", "two calls" in words: the dual and the zero form carry no digit.
        const inWords = locale === 'ar' && ['zero', 'one', 'two'].includes(new Intl.PluralRules(locale).select(n));
        if (!inWords) expect(out, `${locale} ${key} n=${n}`).toContain(new Intl.NumberFormat(locale).format(n));
      }
    }
  });
});

describe('formatMessage', () => {
  it('picks CLDR plural categories', () => {
    const ru = '{n, plural, one {# сессия} few {# сессии} many {# сессий} other {# сессии}}';
    expect(formatMessage(ru, { n: 1 }, 'ru')).toBe('1 сессия');
    expect(formatMessage(ru, { n: 3 }, 'ru')).toBe('3 сессии');
    expect(formatMessage(ru, { n: 11 }, 'ru')).toBe('11 сессий');
    expect(formatMessage('{n, plural, one {# call} other {# calls}}', { n: 1 }, 'en')).toBe('1 call');
    expect(formatMessage('{n, plural, =0 {none} other {# calls}}', { n: 0 }, 'en')).toBe('none');
    expect(formatMessage('{n, plural, one {# file on {host}} other {# files on {host}}}', { n: 2, host: 'box' }, 'en')).toBe('2 files on box');
  });
  it('formats numbers by locale and leaves unknown placeholders alone', () => {
    expect(formatMessage('{n} / {missing}', { n: 12345 }, 'de')).toBe('12.345 / {missing}');
  });
});

describe('guessLocale', () => {
  it('falls back to English, the language Antigravity is written in', () => {
    expect(guessLocale([])).toBe('en');
    expect(guessLocale(['xx-YY'])).toBe('en');
  });
  it('maps browser languages', () => {
    expect(guessLocale(['zh-HK'])).toBe('zh-TW');
    expect(guessLocale(['pt-PT'])).toBe('pt-BR');
    expect(guessLocale(['ko-KR'])).toBe('ko');
  });
});
