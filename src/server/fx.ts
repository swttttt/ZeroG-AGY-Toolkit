import { z } from 'zod';
import { CURRENCIES, ECB_MISSING, type CurrencyCode, type FxRate, type FxRefreshResponse } from '../shared/api.js';
import type { Logger } from './logger.js';
import type { SettingsStore } from './store/settings.js';

/**
 * European Central Bank reference rates, served as JSON by Frankfurter (no key, no account).
 * The request carries only the currency list; nothing about the user or their usage.
 */
export const ECB_RATES_URL = 'https://api.frankfurter.dev/v1/latest';

const Reply = z.object({
  base: z.literal('USD'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rates: z.record(z.string(), z.number().positive().max(1_000_000)),
});

/** Currencies the ECB publishes, among those ZeroG can show. */
export const ECB_CURRENCIES = CURRENCIES.filter((c) => c !== 'USD' && !ECB_MISSING.includes(c));

export async function fetchEcbRates(fetchImpl: typeof fetch = fetch): Promise<{ date: string; rates: Partial<Record<CurrencyCode, number>> }> {
  const url = `${ECB_RATES_URL}?base=USD&symbols=${ECB_CURRENCIES.join(',')}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`rate service answered HTTP ${res.status}`);
  const reply = Reply.parse(await res.json());
  const rates: Partial<Record<CurrencyCode, number>> = {};
  for (const c of ECB_CURRENCIES) {
    const v = reply.rates[c];
    if (v !== undefined) rates[c] = v;
  }
  if (!Object.keys(rates).length) throw new Error('rate service returned no usable rates');
  return { date: reply.date, rates };
}

/** Replaces the ECB-covered rates; typed-in rates for currencies the ECB does not publish stay. */
export async function refreshFx(settings: SettingsStore, fetchImpl: typeof fetch = fetch, now = new Date()): Promise<FxRefreshResponse> {
  const { date, rates } = await fetchEcbRates(fetchImpl);
  const prev = settings.get().fxRates;
  const next: Partial<Record<CurrencyCode, FxRate>> = { ...prev };
  for (const [c, rate] of Object.entries(rates) as [CurrencyCode, number][]) next[c] = { rate, source: 'ecb', date };
  const fetchedAt = now.toISOString();
  await settings.update({ fxRates: next, fxFetchedAt: fetchedAt });
  return { date, fetchedAt, updated: Object.keys(rates) as CurrencyCode[], kept: ECB_MISSING.filter((c) => prev[c] !== undefined) };
}

const DAY_MS = 86_400_000;

/**
 * Daily refresh while the user has it on. Checks hourly; fetches when the last fetch is a day old.
 * Failures are logged and retried at the next check, never surfaced as errors in the UI.
 */
export function startFxAuto(settings: SettingsStore, log: Logger, fetchImpl: typeof fetch = fetch): () => void {
  let busy = false;
  const tick = async () => {
    const s = settings.get();
    if (!s.fxAuto || busy) return;
    const last = s.fxFetchedAt ? Date.parse(s.fxFetchedAt) : 0;
    if (Date.now() - last < DAY_MS - 60_000) return;
    busy = true;
    try {
      const r = await refreshFx(settings, fetchImpl);
      log.info('fx', `ECB rates of ${r.date} fetched (${r.updated.length} currencies)`);
    } catch (error) {
      log.warn('fx', `rate refresh failed: ${(error as Error).message}`);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void tick(), 3_600_000);
  timer.unref?.();
  const off = settings.subscribe((next, prev) => {
    if (next.fxAuto && !prev.fxAuto) void tick();
  });
  void tick();
  return () => {
    clearInterval(timer);
    off();
  };
}
