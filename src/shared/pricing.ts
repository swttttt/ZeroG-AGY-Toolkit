import type { PresetModel, PresetPrice, PriceRule, PricingMode, PricingPresetInfo, Settings } from './api.js';

const p = (inputPerMTok: number, outputPerMTok: number, cacheReadPerMTok: number): PresetPrice => ({ inputPerMTok, outputPerMTok, cacheReadPerMTok });

/**
 * List prices in US dollars per million tokens (standard paid tier), copied from the providers'
 * own pages on `checkedAt`. Effort variants (Low, High, XHigh) share their model's price, so every
 * pattern ends in `*`. Order matters: the first matching pattern wins, so narrower ones come first.
 *
 * Gemini: Google's Gemini API price page. Claude: Anthropic's own API prices — Google's partner-model
 * page did not load when checked, and Google Cloud may price Claude differently.
 */
export const PRICE_PRESET: PricingPresetInfo = {
  checkedAt: '2026-12-06',
  sources: [
    { provider: 'google', url: 'https://ai.google.dev/gemini-api/docs/pricing' },
    { provider: 'anthropic', url: 'https://platform.claude.com/docs/en/about-claude/pricing' },
  ],
  models: [
    { label: 'Gemini 4 Carbon', patterns: ['gemini-4-carbon*'], provider: 'google', standard: p(4, 20, 0.2) },
    // Retired: from 2026-12-15 Google serves Argon requests with Carbon, at Carbon's (identical) price.
    { label: 'Gemini 4 Argon', patterns: ['gemini-4-argon*'], provider: 'google', standard: p(4, 20, 0.2) },
    { label: 'Gemini 4 Neon', patterns: ['gemini-4-neon*'], provider: 'google', standard: p(3, 15, 0.15) },
    { label: 'Gemini 4 Hydrogen', patterns: ['gemini-4-hydrogen*'], provider: 'google', standard: p(1.5, 7.5, 0.075) },
    // Antigravity labels these Orchestrator (Argon / Neon / Carbon).
    { label: 'Orchestrator (Argon)', patterns: ['gemini-pro-orchestrator-argon*'], provider: 'google', standard: p(4, 20, 0.2), basis: 'host-label' },
    { label: 'Orchestrator (Neon)', patterns: ['gemini-pro-orchestrator-neon*'], provider: 'google', standard: p(3, 15, 0.15), basis: 'host-label' },
    { label: 'Orchestrator (Carbon)', patterns: ['gemini-pro-orchestrator'], provider: 'google', standard: p(4, 20, 0.2), basis: 'host-label' },
    { label: 'Gemini 3.8 Flash', patterns: ['gemini-3.8-flash*'], provider: 'google', standard: p(1.5, 7.5, 0.15), launch: { ...p(0.75, 3.75, 0.075), until: '2026-12-31' } },
    { label: 'Gemini 3.6 Flash', patterns: ['gemini-3.6-flash*'], provider: 'google', standard: p(1.5, 7.5, 0.15), launch: { ...p(0.75, 3.75, 0.075), until: '2026-12-31' } },
    { label: 'Gemini 3.5 Flash-Lite', patterns: ['gemini-3.5-flash-lite*'], provider: 'google', standard: p(0.3, 2.5, 0.03) },
    { label: 'Gemini 3.1 Pro', patterns: ['gemini-3.1-pro*'], provider: 'google', standard: p(2, 12, 0.2), longContext: { ...p(4, 18, 0.4), above: 200_000 } },
    { label: 'Gemini 3.1 Flash-Lite', patterns: ['gemini-3.1-flash-lite*'], provider: 'google', standard: p(0.25, 1.5, 0.025) },
    { label: 'Gemini 3 Flash', patterns: ['gemini-3-flash*'], provider: 'google', standard: p(0.5, 3, 0.05) },
    // Antigravity shows these old ids as "Gemini 3.5 Flash Lite", so they are priced as that model.
    { label: 'Gemini 3.5 Flash-Lite', patterns: ['gemini-2.5-flash*'], provider: 'google', standard: p(0.3, 2.5, 0.03), basis: 'host-label' },
    { label: 'Claude Opus 5.5', patterns: ['claude-opus-5-5*'], provider: 'anthropic', standard: p(4, 20, 0.2) },
    { label: 'Claude Sonnet 5.5', patterns: ['claude-sonnet-5-5*'], provider: 'anthropic', standard: p(2, 10, 0.1) },
  ],
};

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Whether a launch price is still in effect on `now` (the provider's last day, by this computer's calendar). */
export const launchInEffect = (m: PresetModel, now: Date): boolean => !!m.launch && day(now) <= m.launch.until;

function rulesFor(m: PresetModel, mode: PricingMode, now: Date): PriceRule[] {
  const price = mode === 'current' && launchInEffect(m, now) ? m.launch! : m.standard;
  return m.patterns.map((pattern) => ({
    pattern,
    inputPerMTok: price.inputPerMTok,
    outputPerMTok: price.outputPerMTok,
    cacheReadPerMTok: price.cacheReadPerMTok,
    ...(m.longContext ? { longContext: { above: m.longContext.above, inputPerMTok: m.longContext.inputPerMTok, outputPerMTok: m.longContext.outputPerMTok, cacheReadPerMTok: m.longContext.cacheReadPerMTok } } : {}),
  }));
}

/** Compiled once per pattern: a usage report prices every call, and a call is tried against rule after rule. */
const globs = new Map<string, RegExp>();
/** Typed-in tables (at most 100 rules) come and go with the settings; patterns no longer used are not kept forever. */
const GLOBS_KEPT = 512;

/** A price pattern (`*` for any run of characters, case ignored) as a regular expression. */
export function globRegExp(pattern: string): RegExp {
  let re = globs.get(pattern);
  if (!re) {
    if (globs.size >= GLOBS_KEPT) globs.clear();
    re = new RegExp(`^${pattern.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');
    globs.set(pattern, re);
  }
  return re;
}

/** The built-in model a model id is priced as, if any. */
export const presetModelFor = (model: string): PresetModel | undefined => PRICE_PRESET.models.find((m) => m.patterns.some((p) => globRegExp(p).test(model)));

/** The price rules every cost estimate uses. */
export function activePricing(s: Pick<Settings, 'pricing' | 'pricingSource' | 'pricingMode'>, now = new Date()): PriceRule[] {
  if (s.pricingSource === 'custom') return s.pricing;
  return PRICE_PRESET.models.flatMap((m) => rulesFor(m, s.pricingMode, now));
}

/** Built-in models whose launch price is what estimates use today. */
export const launchesInUse = (s: Pick<Settings, 'pricingSource' | 'pricingMode'>, now = new Date()): PresetModel[] =>
  s.pricingSource === 'preset' && s.pricingMode === 'current' ? PRICE_PRESET.models.filter((m) => launchInEffect(m, now)) : [];
