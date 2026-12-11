// Text and numbers in the in-window components, in the language of ZeroG's settings.
import type { CurrencyCode } from '../../shared/api.js';
import type { EnhanceConfig } from './types.js';

/** `current` gives the configuration in force: it changes when the settings do. */
export function createFormat(current: () => Pick<EnhanceConfig, 'lang' | 'strings'>) {
  function t(key: string, params?: Record<string, string | number>): string {
    let s = current().strings[key] ?? key;
    if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
    return s;
  }
  // Building a formatter costs far more than using one, and a pass formats hundreds of figures:
  // each is made once per language and set of options, and the lot goes when the language changes.
  const made = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat>();
  let madeFor = '';
  function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat>(kind: string, opts: object, make: (lang: string) => T): T {
    const lang = current().lang;
    if (lang !== madeFor) {
      made.clear();
      madeFor = lang;
    }
    const key = `${kind}${JSON.stringify(opts)}`;
    let f = made.get(key) as T | undefined;
    if (!f) made.set(key, (f = make(lang)));
    return f;
  }
  const nf = (opts: Intl.NumberFormatOptions) => cached('n', opts, (lang) => new Intl.NumberFormat(lang, opts));
  const df = (opts: Intl.DateTimeFormatOptions) => cached('d', opts, (lang) => new Intl.DateTimeFormat(lang, opts));
  const rtf = (opts: Intl.RelativeTimeFormatOptions) => cached('r', opts, (lang) => new Intl.RelativeTimeFormat(lang, opts));
  const num = (n: number) => nf({ maximumFractionDigits: 0 }).format(n);
  // Three significant digits read at a glance in every language: 6090万, 60.9M, 421万, 67.7K.
  const compact = (n: number) => (Math.abs(n) < 10_000 ? num(n) : nf({ notation: 'compact', maximumSignificantDigits: 3 }).format(n));
  /** The Token figure: new input plus output (thinking included), as tokensUsed in shared/api.ts. Cache reads are shown beside it, never added in. */
  const used = (u: { input: number; output: number }) => u.input + u.output;
  /** A Token tooltip: what the figure is made of, then the cache reads it leaves out. */
  const tokenTitle = (u: { input: number; cacheRead: number; output: number }, ...more: string[]) =>
    [`${t('statInput')} ${compact(u.input)}`, `${t('statOutput')} ${compact(u.output)}`, `${t('statCache')} ${t('notInTokens', { n: compact(u.cacheRead) })}`, ...more].filter(Boolean).join('\n');
  /**
   * A share as a percentage, whole above 10%. Just short of all keeps a decimal, cut down, never rounded up:
   * a little use leaves the 5-hour window at 99.5%, which must not read as an untouched 100%.
   */
  const pct = (f: number) => {
    const nearAll = f > 0.99 && f < 1;
    return nf({ style: 'percent', maximumFractionDigits: (f < 0.1 && f > 0) || nearAll ? 1 : 0 }).format(nearAll ? Math.floor(f * 1000) / 1000 : f);
  };
  const money = (c: { amount: number; currency: CurrencyCode }) => nf({ style: 'currency', currency: c.currency, maximumFractionDigits: c.amount < 1 ? 3 : 2 }).format(c.amount);
  const secs = (ms: number) => nf({ style: 'unit', unit: 'second', unitDisplay: 'narrow', maximumFractionDigits: 1 }).format(ms / 1000);
  function duration(ms: number): string {
    const unit = (n: number, u: string) => nf({ style: 'unit', unit: u, unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(n);
    if (ms < 60_000) return unit(Math.max(0, Math.round(ms / 1000)), 'second');
    const min = Math.round(ms / 60_000);
    if (min < 60) return unit(min, 'minute');
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h >= 48) return unit(Math.round(h / 24), 'day');
    return m ? `${unit(h, 'hour')} ${unit(m, 'minute')}` : unit(h, 'hour');
  }
  /** 0:42, 12:05, 1:02:05 — for live timers. */
  function clock(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const two = (n: number) => String(n).padStart(2, '0');
    return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
  }
  /** 14:20 today, 周日 00:00 within the week, else the date. */
  function resetClock(iso: string | undefined): string | null {
    const at = new Date(iso ?? '');
    if (!Number.isFinite(at.getTime())) return null;
    const now = new Date();
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((day(at) - day(now)) / 86_400_000);
    const hm = df({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
    if (days <= 0) return hm;
    if (days < 7) return `${df({ weekday: 'short' }).format(at)} ${hm}`;
    return df({ month: 'short', day: 'numeric' }).format(at);
  }
  function until(iso: string | undefined): string | null {
    const at = Date.parse(iso ?? '');
    if (!Number.isFinite(at)) return null;
    return duration(Math.max(0, at - Date.now()));
  }
  /** "3 minutes ago", in the window's language; under a minute reads as one. */
  function ago(iso: string | undefined): string | null {
    const at = Date.parse(iso ?? '');
    if (!Number.isFinite(at)) return null;
    const sec = Math.max(0, (Date.now() - at) / 1000);
    const f = rtf({ numeric: 'auto' });
    if (sec < 3600) return f.format(-Math.max(1, Math.round(sec / 60)), 'minute');
    if (sec < 86_400) return f.format(-Math.round(sec / 3600), 'hour');
    return f.format(-Math.round(sec / 86_400), 'day');
  }
  return { t, nf, df, rtf, num, compact, used, tokenTitle, pct, money, secs, duration, clock, resetClock, until, ago };
}

/** Whitespace collapsed, ends trimmed. */
export const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

export type Format = ReturnType<typeof createFormat>;
