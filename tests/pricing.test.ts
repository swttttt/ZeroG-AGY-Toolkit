import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { estimateCost } from '../src/core/usage';
import { refreshFx, fetchEcbRates, ECB_CURRENCIES } from '../src/server/fx';
import { DEFAULT_SETTINGS, SettingsStore } from '../src/server/store/settings';
import { convertUsd, displayCurrency, wantedCurrency, type Settings } from '../src/shared/api';
import { activePricing, launchesInUse, launchInEffect, presetModelFor, PRICE_PRESET } from '../src/shared/pricing';

const dir = () => mkdtempSync(join(tmpdir(), 'zerog-pricing-'));
const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);
const call = (model: string, input: number, output: number, cacheRead = 0) => ({ model, input, output, cacheRead });
const preset = (mode: Settings['pricingMode']) => ({ ...DEFAULT_SETTINGS, pricingSource: 'preset' as const, pricingMode: mode });

describe('built-in prices', () => {
  it('matches the model ids Antigravity reports, effort suffixes included', () => {
    expect(presetModelFor('gemini-4-neon')?.label).toBe('Gemini 4 Neon');
    expect(presetModelFor('gemini-4-carbon-xhigh')?.label).toBe('Gemini 4 Carbon');
    expect(presetModelFor('gemini-3.8-flash-n')?.label).toBe('Gemini 3.8 Flash');
    expect(presetModelFor('gemini-pro-orchestrator-neon')?.label).toBe('Orchestrator (Neon)');
    expect(presetModelFor('gemini-pro-orchestrator')?.label).toBe('Orchestrator (Carbon)');
    // Narrower patterns win: Flash-Lite ids are not priced as Flash.
    expect(presetModelFor('gemini-3.1-flash-lite')?.label).toBe('Gemini 3.1 Flash-Lite');
    expect(presetModelFor('gemini-2.5-flash-lite')?.basis).toBe('host-label');
    expect(presetModelFor('some-unknown-model')).toBeUndefined();
  });

  it('every price is positive and every launch has an end date', () => {
    for (const m of PRICE_PRESET.models) {
      for (const p of [m.standard, m.launch, m.longContext].filter(Boolean)) {
        expect(p!.inputPerMTok).toBeGreaterThan(0);
        expect(p!.outputPerMTok).toBeGreaterThan(0);
        expect(p!.cacheReadPerMTok).toBeGreaterThan(0);
      }
      if (m.launch) expect(m.launch.until).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('uses the launch price through its last day, then the standard price', () => {
    const flash = presetModelFor('gemini-3.8-flash')!;
    const last = flash.launch!.until.split('-').map(Number) as [number, number, number];
    expect(launchInEffect(flash, local(last[0], last[1], last[2], 23))).toBe(true);
    expect(launchInEffect(flash, local(last[0], last[1], last[2] + 1, 0))).toBe(false);

    const r = call('gemini-3.8-flash', 1_000_000, 1_000_000);
    const during = local(last[0], last[1], last[2]);
    const after = local(last[0], last[1], last[2] + 1);
    expect(estimateCost(r, activePricing(preset('current'), during))).toBeCloseTo(0.75 + 3.75);
    expect(estimateCost(r, activePricing(preset('current'), after))).toBeCloseTo(1.5 + 7.5);
    // "Standard" ignores the launch price even while it runs.
    expect(estimateCost(r, activePricing(preset('standard'), during))).toBeCloseTo(1.5 + 7.5);
    expect(launchesInUse(preset('current'), during).map((m) => m.label)).toContain('Gemini 3.8 Flash');
    expect(launchesInUse(preset('standard'), during)).toEqual([]);
    expect(launchesInUse(preset('current'), after)).toEqual([]);
  });

  it('moves the whole call to the long-context tier above the threshold', () => {
    const rules = activePricing(preset('current'));
    // 200k prompt tokens: base tier. 150k fresh + 60k cached = 210k: the whole call at the higher tier.
    expect(estimateCost(call('gemini-3.1-pro', 200_000, 1_000_000), rules)).toBeCloseTo(0.2 * 2 + 12);
    expect(estimateCost(call('gemini-3.1-pro', 150_000, 1_000_000, 60_000), rules)).toBeCloseTo(0.15 * 4 + 18 + 0.06 * 0.4);
  });

  it('uses the user table, and only it, when the source is custom', () => {
    const own = [{ pattern: 'gemini-4-*', inputPerMTok: 9, outputPerMTok: 9, cacheReadPerMTok: 9 }];
    const custom = { ...DEFAULT_SETTINGS, pricingSource: 'custom' as const, pricing: own };
    expect(activePricing(custom)).toBe(own);
    expect(estimateCost(call('gemini-4-neon', 1_000_000, 0), activePricing(custom))).toBe(9);
    expect(estimateCost(call('gemini-3-flash', 1_000_000, 0), activePricing(custom))).toBeUndefined();
  });

  it('prices with the table in the settings now, not one from before a change', async () => {
    const store = new SettingsStore(dir());
    await store.load();
    const cost = (model: string) => estimateCost(call(model, 1_000_000, 0), activePricing(store.get()));
    expect(cost('gemini-4-neon')).toBe(3);
    await store.update({ pricingSource: 'custom', pricing: [{ pattern: 'gemini-4-*', inputPerMTok: 9, outputPerMTok: 9, cacheReadPerMTok: 9 }] });
    expect(cost('gemini-4-neon')).toBe(9);
    expect(cost('gemini-3-flash')).toBeUndefined();
    await store.update({ pricing: [{ pattern: 'gemini-4-neon', inputPerMTok: 7, outputPerMTok: 7, cacheReadPerMTok: 7 }, { pattern: 'gemini-*', inputPerMTok: 1, outputPerMTok: 1, cacheReadPerMTok: 1 }] });
    expect(cost('gemini-4-neon')).toBe(7);
    expect(cost('gemini-3-flash')).toBe(1);
    await store.update({ pricingSource: 'preset' });
    expect(cost('gemini-4-neon')).toBe(3);
  });
});

describe('display currency', () => {
  const base = { currency: 'USD' as const, fxRates: {} };

  it('is US dollars by default, whatever the interface language', () => {
    expect(DEFAULT_SETTINGS.currency).toBe('USD');
    expect(convertUsd(2, DEFAULT_SETTINGS)).toEqual({ amount: 2, currency: 'USD' });
    expect(wantedCurrency({ currency: 'JPY' })).toBe('JPY');
  });

  it('loads the old "automatic" choice as US dollars', async () => {
    const d = dir();
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ version: 1, settings: { currency: 'auto', language: 'zh-CN' } }));
    const s = await new SettingsStore(d).load();
    expect(s.currency).toBe('USD');
    expect(s.language).toBe('zh-CN');
  });

  it('shows US dollars until the wanted currency has a rate', () => {
    expect(displayCurrency({ ...base, currency: 'EUR' })).toBe('USD');
    expect(convertUsd(2, { ...base, currency: 'EUR' })).toEqual({ amount: 2, currency: 'USD' });
    const withRate = { ...base, currency: 'EUR' as const, fxRates: { EUR: { rate: 0.9, source: 'manual' as const } } };
    expect(convertUsd(2, withRate)).toEqual({ amount: 1.8, currency: 'EUR' });
  });
});

describe('settings migration (before 0.3.2)', () => {
  it('keeps an existing price table in use and carries the old CNY rate over', async () => {
    const d = dir();
    const pricing = [{ pattern: 'gemini-*', inputPerMTok: 1, outputPerMTok: 2, cacheReadPerMTok: 0.1 }];
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ version: 1, settings: { pricing, usdToCny: 6.95, currency: 'CNY' } }));
    const s = await new SettingsStore(d).load();
    expect(s.pricingSource).toBe('custom');
    expect(s.pricing).toEqual(pricing);
    expect(s.fxRates).toEqual({ CNY: { rate: 6.95, source: 'manual' } });
    expect(s).not.toHaveProperty('usdToCny');
  });

  it('starts users without a table on the built-in prices', async () => {
    const d = dir();
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ version: 1, settings: { pricing: [], usdToCny: 7.1 } }));
    const s = await new SettingsStore(d).load();
    expect(s.pricingSource).toBe('preset');
    expect(s.pricingMode).toBe('current');
    expect(s.fxRates.CNY?.rate).toBe(7.1);
  });

  it('rejects malformed rates', async () => {
    const store = new SettingsStore(dir());
    await store.load();
    await expect(store.update({ fxRates: { EUR: { rate: -1, source: 'manual' } } })).rejects.toThrow();
    await expect(store.update({ fxRates: { XXX: { rate: 1, source: 'manual' } } })).rejects.toThrow();
    await expect(store.update({ fxRates: { EUR: { rate: 1, source: 'manual', extra: 1 } } })).rejects.toThrow();
    expect(store.get().fxRates).toEqual(DEFAULT_SETTINGS.fxRates);
  });
});

describe('ECB rate refresh', () => {
  const reply = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;

  it('asks only for currency codes', async () => {
    let asked = '';
    const spy = (async (url: string | URL) => {
      asked = String(url);
      return new Response(JSON.stringify({ base: 'USD', date: '2026-12-04', rates: { EUR: 0.92 } }));
    }) as unknown as typeof fetch;
    await fetchEcbRates(spy);
    const u = new URL(asked);
    expect(u.origin + u.pathname).toBe('https://api.frankfurter.dev/v1/latest');
    expect([...u.searchParams.keys()].sort()).toEqual(['base', 'symbols']);
    expect(u.searchParams.get('symbols')!.split(',').sort()).toEqual([...ECB_CURRENCIES].sort());
  });

  it('updates ECB currencies and keeps typed-in rates for the rest', async () => {
    const store = new SettingsStore(dir());
    await store.load();
    await store.update({ fxRates: { CNY: { rate: 7, source: 'manual' }, TWD: { rate: 32, source: 'manual' } } });
    const r = await refreshFx(store, reply({ base: 'USD', date: '2026-12-04', rates: { CNY: 7.08, EUR: 0.92, XYZ: 3 } }), new Date('2026-12-06T08:00:00Z'));
    expect(r).toMatchObject({ date: '2026-12-04', updated: ['EUR', 'CNY'], kept: ['TWD'] });
    expect(store.get().fxRates).toEqual({
      CNY: { rate: 7.08, source: 'ecb', date: '2026-12-04' },
      EUR: { rate: 0.92, source: 'ecb', date: '2026-12-04' },
      TWD: { rate: 32, source: 'manual' },
    });
    expect(store.get().fxFetchedAt).toBe('2026-12-06T08:00:00.000Z');
  });

  it('changes nothing when the service fails or answers nonsense', async () => {
    const store = new SettingsStore(dir());
    await store.load();
    const before = store.get();
    await expect(refreshFx(store, reply({ error: 'x' }, 503))).rejects.toThrow(/503/);
    await expect(refreshFx(store, reply({ base: 'EUR', date: '2026-12-04', rates: { CNY: 7 } }))).rejects.toThrow();
    await expect(refreshFx(store, reply({ base: 'USD', date: '2026-12-04', rates: { XYZ: 1 } }))).rejects.toThrow(/no usable/);
    expect(store.get()).toEqual(before);
  });
});
