import { LOCALES, type Locale } from './api.js';

/** The language used when the system's own is not one ZeroG has: the one Antigravity is written in. */
export const FALLBACK_LOCALE: Locale = 'en';

/**
 * The first supported language in a list of language tags, most preferred first:
 * BCP 47 ("zh-Hans-CN", "pt-PT") or POSIX ("de_DE.UTF-8", "sr_RS@latin").
 * Null when none of them is supported.
 */
export function matchLocale(tags: readonly string[]): Locale | null {
  for (const raw of tags) {
    const tag = raw
      .trim()
      .replace(/[.@].*$/, '')
      .replace(/_/g, '-')
      .toLowerCase();
    if (!tag || tag === 'c' || tag === 'posix') continue;
    const parts = tag.split('-');
    if (parts[0] === 'zh') return parts.some((p) => p === 'tw' || p === 'hk' || p === 'mo' || p === 'hant') ? 'zh-TW' : 'zh-CN';
    // Portuguese has one table, written for Brazil.
    if (parts[0] === 'pt') return 'pt-BR';
    const hit = LOCALES.find((l) => l.toLowerCase() === parts[0]);
    if (hit) return hit;
  }
  return null;
}
