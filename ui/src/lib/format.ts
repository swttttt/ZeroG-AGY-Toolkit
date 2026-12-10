import type { Locale } from '../../../src/shared/api';

/** Shortest useful search query: one character for Chinese, Japanese or Korean, two otherwise. */
export const minQuery = (q: string): number => (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(q) ? 1 : 2);

const cache = new Map<string, Intl.NumberFormat>();
function nf(locale: Locale, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, options);
    cache.set(key, f);
  }
  return f;
}

export interface Fmt {
  num: (n: number | undefined) => string;
  compact: (n: number | undefined) => string;
  /** File sizes: 840 B, 722 kB, 1.4 MB. */
  bytes: (n: number | undefined) => string;
  pct: (fraction: number | undefined, digits?: number) => string;
  ms: (ms: number | undefined) => string;
  /** Human durations: 42 s, 35 min, 2 h 15 min. */
  duration: (ms: number | undefined) => string;
  /** Time of day, e.g. 14:05. */
  clock: (iso: string | number | undefined) => string;
  /** Short calendar day, e.g. 12/6. */
  shortDay: (iso: string | number | undefined) => string;
  usd: (n: number | undefined) => string;
  dateTime: (iso: string | undefined) => string;
  day: (ymd: string) => string;
  relative: (iso: string | undefined, now?: number) => string;
  until: (iso: string | undefined, now?: number) => string;
}

const DASH = '—';

const fmts = new Map<Locale, Fmt>();

/**
 * The formatters of a language, built once and shared: every row of a long
 * list asks for them, and building Intl objects is what costs.
 */
export function createFmt(locale: Locale): Fmt {
  let f = fmts.get(locale);
  if (!f) fmts.set(locale, (f = buildFmt(locale)));
  return f;
}

function buildFmt(locale: Locale): Fmt {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
  const dtf = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const dayf = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });
  const clockf = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const shortDayf = new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' });
  const unit = (u: 'day' | 'hour' | 'minute' | 'second', n: number) => nf(locale, { style: 'unit', unit: u, unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(n);

  return {
    num: (n) => (n === undefined || !Number.isFinite(n) ? DASH : nf(locale, { maximumFractionDigits: 0 }).format(n)),
    compact: (n) => {
      if (n === undefined || !Number.isFinite(n)) return DASH;
      if (Math.abs(n) < 10_000) return nf(locale, { maximumFractionDigits: 0 }).format(n);
      // Three significant digits read at a glance in every language: 6090万, 60.9M, 421万, 67.7K.
      return nf(locale, { notation: 'compact', maximumSignificantDigits: 3 }).format(n);
    },
    pct: (f, digits = 1) => {
      if (f === undefined || !Number.isFinite(f)) return DASH;
      // Just short of all is cut down, never rounded up to 100% (a quota window after a little use).
      const scale = 10 ** (digits + 2);
      const shown = f < 1 && Math.round(f * scale) >= scale ? Math.floor(f * scale) / scale : f;
      return nf(locale, { style: 'percent', maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(shown);
    },
    bytes: (n) => {
      if (n === undefined || !Number.isFinite(n)) return DASH;
      const [unit, div] = n < 1000 ? (['byte', 1] as const) : n < 1e6 ? (['kilobyte', 1e3] as const) : n < 1e9 ? (['megabyte', 1e6] as const) : (['gigabyte', 1e9] as const);
      return nf(locale, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: n / div < 10 && div > 1 ? 1 : 0 }).format(n / div);
    },
    ms: (ms) => {
      if (ms === undefined || !Number.isFinite(ms)) return DASH;
      if (ms < 1000) return nf(locale, { style: 'unit', unit: 'millisecond', unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(ms);
      return nf(locale, { style: 'unit', unit: 'second', unitDisplay: 'narrow', maximumFractionDigits: ms < 10_000 ? 2 : 1 }).format(ms / 1000);
    },
    duration: (ms) => {
      if (ms === undefined || !Number.isFinite(ms)) return DASH;
      const unit = (n: number, u: 'second' | 'minute' | 'hour') => nf(locale, { style: 'unit', unit: u, unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(n);
      if (ms < 60_000) return unit(Math.round(ms / 1000), 'second');
      const min = Math.round(ms / 60_000);
      if (min < 60) return unit(min, 'minute');
      const h = Math.floor(min / 60);
      const m = min % 60;
      return m ? `${unit(h, 'hour')} ${unit(m, 'minute')}` : unit(h, 'hour');
    },
    clock: (v) => {
      const d = v === undefined ? undefined : new Date(v);
      if (!d || Number.isNaN(d.getTime())) return DASH;
      return clockf.format(d);
    },
    shortDay: (v) => {
      const d = v === undefined ? undefined : new Date(v);
      if (!d || Number.isNaN(d.getTime())) return DASH;
      return shortDayf.format(d);
    },
    usd: (n) => {
      if (n === undefined || !Number.isFinite(n)) return DASH;
      return nf(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: n < 1 ? 4 : 2 }).format(n);
    },
    dateTime: (iso) => {
      if (!iso) return DASH;
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? DASH : dtf.format(d);
    },
    day: (ymd) => {
      const [y, m, d] = ymd.split('-').map(Number);
      return dayf.format(new Date(y!, (m ?? 1) - 1, d ?? 1));
    },
    relative: (iso, now = Date.now()) => {
      if (!iso) return DASH;
      const t = Date.parse(iso);
      if (!Number.isFinite(t)) return DASH;
      const s = Math.round((t - now) / 1000);
      const a = Math.abs(s);
      if (a < 45) return rtf.format(0, 'second');
      if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
      if (a < 86_400) return rtf.format(Math.round(s / 3600), 'hour');
      if (a < 86_400 * 30) return rtf.format(Math.round(s / 86_400), 'day');
      return dtf.format(new Date(t));
    },
    until: (iso, now = Date.now()) => {
      if (!iso) return DASH;
      const t = Date.parse(iso);
      if (!Number.isFinite(t)) return DASH;
      let s = Math.max(0, Math.round((t - now) / 1000));
      const d = Math.floor(s / 86_400);
      s -= d * 86_400;
      const h = Math.floor(s / 3600);
      s -= h * 3600;
      const m = Math.floor(s / 60);
      if (d > 0) return `${unit('day', d)} ${unit('hour', h)}`;
      if (h > 0) return `${unit('hour', h)} ${unit('minute', m)}`;
      if (m > 0) return unit('minute', m);
      return unit('second', s % 60);
    },
  };
}
