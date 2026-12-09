// Currencies and exchange rates.
import type { Settings } from './settings.js';

export const CURRENCIES = ['USD', 'EUR', 'CNY', 'JPY', 'GBP', 'KRW', 'HKD', 'TWD', 'SGD', 'AUD', 'CAD', 'CHF', 'INR', 'BRL', 'RUB', 'MXN'] as const;

export type CurrencyCode = (typeof CURRENCIES)[number];

/** Display currency; US dollars unless the user picks another (the official prices are in US dollars). */
export type Currency = CurrencyCode;

/** The European Central Bank publishes no reference rate for these; their rate is typed in. */
export const ECB_MISSING: readonly CurrencyCode[] = ['TWD', 'RUB'];

/** One exchange rate: typed in by the user, or the European Central Bank reference rate of `date`. */
export interface FxRate {
  rate: number;
  source: 'manual' | 'ecb';
  date?: string;
}

/** The currency the user asked for, whether or not it has a rate yet. */
export const wantedCurrency = (s: Pick<Settings, 'currency'>): CurrencyCode => s.currency;

/** The currency a cost is shown in: the wanted one when it has a rate, else US dollars. */
export function displayCurrency(s: Pick<Settings, 'currency' | 'fxRates'>): CurrencyCode {
  const want = wantedCurrency(s);
  return want === 'USD' || (s.fxRates[want]?.rate ?? 0) > 0 ? want : 'USD';
}

/** A USD estimate in the display currency. */
export function convertUsd(usd: number, s: Pick<Settings, 'currency' | 'fxRates'>): { amount: number; currency: CurrencyCode } {
  const currency = displayCurrency(s);
  return { amount: currency === 'USD' ? usd : usd * (s.fxRates[currency]?.rate ?? 1), currency };
}

/** Response of POST /api/fx/refresh. */
export interface FxRefreshResponse {
  date: string;
  fetchedAt: string;
  updated: CurrencyCode[];
  /** Currencies the ECB does not publish; their typed-in rates were kept. */
  kept: CurrencyCode[];
}
