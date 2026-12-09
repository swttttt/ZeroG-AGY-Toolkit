import { DASHBOARD_CARDS, convertUsd, tokensUsed, type ContextAdvice, type DashboardCardId, type ContextGroup, type ContextSeverity, type QuotaBucket, type Settings, type TokenTotals, type UsageDay } from '../../../src/shared/api';
import type { Segment } from '../charts/charts';
import type { TipRow } from '../charts/ChartTip';
import type { I18n } from '../i18n';
import type { Fmt } from '../lib/format';

export const sumDays = (days: UsageDay[]): TokenTotals =>
  days.reduce((t, d) => ({ input: t.input + d.input, cacheRead: t.cacheRead + d.cacheRead, output: t.output + d.output, thinking: t.thinking + d.thinking, calls: t.calls + d.calls }), { input: 0, cacheRead: 0, output: 0, thinking: 0, calls: 0 });

/** The Token figure: input + output (thinking included); cache reads are shown on their own (see tokensUsed). */
export const fresh = (t: { input: number; output: number }) => tokensUsed(t);

/**
 * A chart tooltip for a bucket of calls: the Token figure first, then what it is made of, then
 * the cache reads it leaves out. Compact figures: eight-digit counts cannot be read at a glance.
 */
export function tokenTipRows(d: TokenTotals, t: I18n['t'], fmt: Fmt): TipRow[] {
  return [
    { label: t('common.tokens'), value: fmt.compact(fresh(d)) },
    { label: t('usage.input'), value: fmt.compact(d.input) },
    { label: t('usage.output'), value: fmt.compact(d.output) },
    ...(d.thinking ? [{ label: t('usage.thinking', { value: '' }).trim(), value: fmt.compact(d.thinking) }] : []),
    { label: t('usage.cacheRead'), value: fmt.compact(d.cacheRead) },
    { label: t('usage.calls'), value: fmt.num(d.calls) },
  ];
}

export function quotaTone(fraction: number): 'ok' | 'warn' | 'bad' {
  return fraction >= 0.4 ? 'ok' : fraction >= 0.15 ? 'warn' : 'bad';
}

export function windowLabel(bucket: QuotaBucket, t: I18n['t']): string {
  if (bucket.window === '5h') return t('dashboard.window5h');
  if (bucket.window === 'weekly') return t('dashboard.windowWeekly');
  return bucket.label || bucket.window;
}

/** Fixed categorical order — colour follows the context group, never its rank. */
const GROUP_ORDER = ['CHAT_MESSAGES', 'TOOLS', 'SYSTEM_PROMPT', 'SKILLS', 'SUBAGENTS', 'PLUGINS'];

export function groupColor(type: string): string {
  const i = GROUP_ORDER.indexOf(type);
  return `var(--series-${i >= 0 ? i + 1 : 8})`;
}

export function groupLabel(g: Pick<ContextGroup, 'type' | 'name'>, tx: I18n['tx']): string {
  return tx(`context.group${g.type}`, undefined, g.name);
}

export function contextSegments(groups: ContextGroup[], tx: I18n['tx']): Segment[] {
  return [...groups]
    .sort((a, b) => GROUP_ORDER.indexOf(a.type) - GROUP_ORDER.indexOf(b.type))
    .map((g) => ({ key: g.type || g.name, label: groupLabel(g, tx), value: g.tokens, color: groupColor(g.type) }));
}

export function severityTone(sev: 'ok' | 'notice' | 'warn' | 'critical'): 'ok' | 'info' | 'warn' | 'bad' {
  return sev === 'ok' ? 'ok' : sev === 'notice' ? 'info' : sev === 'warn' ? 'warn' : 'bad';
}

export function weekdayLabels(locale: string): string[] {
  const f = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2024, 0, 1 + i)));
}


/** Advice comes from the server as a stable id + params; the text is localised here. */
export function adviceText(advice: ContextAdvice, tx: I18n['tx']): string {
  return tx(advice.key, advice.params, advice.id);
}

export function severityLabel(sev: ContextSeverity, t: I18n['t']): string {
  return t(sev === 'ok' ? 'context.sevOk' : sev === 'notice' ? 'context.sevNotice' : sev === 'warn' ? 'context.sevWarn' : 'context.sevCritical');
}

/**
 * Server findings carry raw numbers; the parameter name says how to show them:
 * …Pct → percent, …Tokens → compact count, …Ms → duration, …At → time until/ago,
 * …Tps → tokens per second, window → the quota window's name.
 */
export function formatParams(params: Record<string, string | number>, fmt: Fmt, t: I18n['t'], now = Date.now()): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'number' && k.endsWith('Pct')) out[k] = fmt.pct(v, v < 0.1 ? 1 : 0);
    else if (typeof v === 'number' && k.endsWith('Tokens')) out[k] = fmt.compact(v);
    else if (typeof v === 'number' && k.endsWith('Ms')) out[k] = fmt.ms(v);
    else if (typeof v === 'number' && k.endsWith('Tps')) out[k] = t('common.perSecond', { n: Math.round(v) });
    else if (typeof v === 'string' && k.endsWith('At')) out[k] = Date.parse(v) > now ? fmt.until(v, now) : fmt.relative(v, now);
    else if (k === 'window' && typeof v === 'string') out[k] = v === '5h' ? t('dashboard.window5h') : v === 'weekly' ? t('dashboard.windowWeekly') : v;
    else out[k] = v;
  }
  return out;
}

/** Cost in the user's display currency (CNY converts at the rate they set). */
export function money(usd: number | undefined, settings: Pick<Settings, 'currency' | 'language' | 'fxRates'>, locale: string): string {
  if (usd === undefined || !Number.isFinite(usd)) return '—';
  const { amount: value, currency } = convertUsd(usd, settings);
  // Under one unit, three significant digits keep a column of small costs the same width and precision.
  const digits: Intl.NumberFormatOptions = value > 0 && value < 1 ? { minimumSignificantDigits: 3, maximumSignificantDigits: 3 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return new Intl.NumberFormat(locale, { style: 'currency', currency, ...digits }).format(value);
}

/** Saved order with unknown ids dropped and new cards inserted at their default place. */
export function resolveOrder(saved: readonly string[]): DashboardCardId[] {
  const known = saved.filter((id): id is DashboardCardId => (DASHBOARD_CARDS as readonly string[]).includes(id));
  const out = [...new Set(known)];
  DASHBOARD_CARDS.forEach((id, i) => {
    if (out.includes(id)) return;
    const prev = DASHBOARD_CARDS.slice(0, i).reverse().find((p) => out.includes(p));
    out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, id);
  });
  return out;
}

