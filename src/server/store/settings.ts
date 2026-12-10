import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { EFFECT_SPEED_MAX, EFFECT_SPEED_MIN } from '../../shared/comet.js';
import { z } from 'zod';
import {
  ACCOUNT_REFRESH_INTERVALS,
  CONTEXT_TARGETS,
  CURRENCIES,
  DASHBOARD_CARDS,
  DEFAULT_AI_SETTINGS,
  DEFAULT_NATIVE_SHORTCUTS,
  DEFAULT_NATIVE_UI,
  LOCAL_SETTINGS,
  LOCALES,
  NATIVE_KEY_ACTIONS,
  type Locale,
  SETTINGS_FILE_FORMAT,
  SIDEBAR_PROJECT_LIMITS,
  STALL_ALERT_SECS,
  type NativeKeyAction,
  type NativeUi,
  type Settings,
  type SettingsBackup,
  type SettingsBackupReason,
  type SettingsChangeResult,
  type SettingsImportPreview,
  type SettingsSkip,
} from '../../shared/api.js';
import { validShortcut } from '../../shared/shortcuts.js';
import { FALLBACK_LOCALE } from '../../shared/locale.js';
import type { Logger } from '../logger.js';
import { HttpError } from '../http.js';
import type { SecretKeyStore } from '../settings-key.js';
import { readJson, writeFileAtomic } from './atomic.js';
import { DEFAULT_UPDATE_SETTINGS, UPDATE_INTERVALS } from '../../shared/update.js';

const PriceRule = z.object({
  pattern: z.string().trim().min(1).max(120),
  inputPerMTok: z.number().min(0).max(10_000),
  outputPerMTok: z.number().min(0).max(10_000),
  cacheReadPerMTok: z.number().min(0).max(10_000),
});

const Shortcut = z.string().max(40).refine(validShortcut, 'not a shortcut');
const PROXY_SCHEMES = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);
const ProxyUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    if (!v) return true;
    if (/[\s\0\r\n"']/.test(v)) return false;
    try {
      const u = new URL(v);
      return PROXY_SCHEMES.has(u.protocol) && !!u.hostname;
    } catch {
      return false;
    }
  }, 'proxy must be http://, https://, socks5:// or socks5h:// with a host');
/** CSS font-family list: names, quotes, commas and spaces only (no url(), no semicolons, no braces). */
const FontFamily = z
  .string()
  .trim()
  .max(200)
  .refine((v) => [...v].every((c) => c === ' ' || c === ',' || c === "'" || c === '"' || c === '-' || c === '_' || /[\p{L}\p{N}]/u.test(c)), 'not a font-family list');

export { DEFAULT_NATIVE_SHORTCUTS, DEFAULT_NATIVE_UI };

const NativeUiShape = z.object({
  inputBar: z.boolean(),
  overview: z.boolean(),
  ovContext: z.boolean(),
  ovTask: z.boolean(),
  ovSubagents: z.boolean(),
  ovKeepOpen: z.boolean(),
  ovPinNarrow: z.boolean(),
  footer: z.boolean(),
  sidebar: z.boolean(),
  sidebarDate: z.boolean(),
  sidebarActiveGroup: z.boolean(),
  sidebarProjectLimit: z.number().int().refine((n) => (SIDEBAR_PROJECT_LIMITS as readonly number[]).includes(n), 'unsupported sidebar limit'),
  contextTarget: z.number().int().refine((n) => (CONTEXT_TARGETS as readonly number[]).includes(n), 'unsupported context target'),
  stallAlertSec: z.number().int().refine((n) => (STALL_ALERT_SECS as readonly number[]).includes(n), 'unsupported stall alert threshold'),
  autoExpandThinking: z.boolean(),
  autoCollapseMcp: z.boolean(),
  themePreset: z.enum(['native', 'oled', 'grayscale', 'nord', 'warm']),
  accentColor: z.string().trim().refine((v) => v === '' || /^#[0-9a-f]{6}$/i.test(v), 'accent color must be empty or #rrggbb'),
  borderRadius: z.number().int().min(-1).max(20),
  customCss: z.string().max(16_384),
  turnSummary: z.boolean(),
  turnRail: z.boolean(),
  modelQuota: z.boolean(),
  quickActions: z.boolean(),
  todayUsage: z.boolean(),
  titleUnread: z.boolean(),
  fileMenu: z.boolean(),
  pasteToFile: z.boolean(),
  palette: z.boolean(),
  runGlow: z.boolean(),
  rowGlow: z.boolean(),
  rowGlowHideSpinner: z.boolean(),
  phaseOrb: z.boolean(),
  replyStats: z.boolean(),
  quotaHalo: z.boolean(),
  haloRings: z.enum(['one', 'two']),
  effectLevel: z.enum(['light', 'standard', 'bold']),
  effectPalette: z.enum(['orbit', 'dawn', 'lagoon', 'ink', 'host']),
  effectSpeed: z.number().int().min(EFFECT_SPEED_MIN).max(EFFECT_SPEED_MAX),
  density: z.enum(['native', 'compact']),
  fontFamily: FontFamily,
  fontWeight: z.number().int().refine((n) => n === 0 || (n >= 100 && n <= 900), 'font weight must be 0 or 100–900'),
  fontSize: z.number().int().refine((n) => n === 0 || (n >= 11 && n <= 22), 'font size must be 0 or 11–22'),
  codeFont: FontFamily,
  userMessage: z.enum(['native', 'accent', 'wide']),
  shortcuts: z.object(Object.fromEntries(NATIVE_KEY_ACTIONS.map((a) => [a, Shortcut])) as Record<NativeKeyAction, typeof Shortcut>),
});


const AiProviderSchema = z.object({
  id: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(80),
  protocol: z.enum(['openai', 'openai-responses', 'anthropic', 'gemini']),
  baseUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => !v || /^https?:\/\//i.test(v), 'baseUrl must start with http:// or https://'),
  apiKey: z.string().max(500),
  model: z.string().trim().min(1).max(160),
  enabled: z.boolean(),
});

const CustomCliSchema = z.object({
  id: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(80),
  command: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine((v) => !/[\0\r\n"%]/.test(v), 'command contains forbidden characters'),
  args: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(120)
        .refine((v) => !/[\0\r\n]/.test(v), 'argument contains forbidden characters'),
    )
    .max(20),
  enabled: z.boolean(),
});

const AiSettingsSchema = z.object({
  defaultProviderId: z.string().max(60),
  translateThinking: z.boolean(),
  translateTitles: z.boolean(),
  tabComplete: z.boolean(),
  promptEnhance: z.boolean(),
  providers: z.array(AiProviderSchema).max(20),
  allowMcpDelegation: z.boolean().optional(),
  allowExternalToAgy: z.boolean().optional(),
  customClis: z.array(CustomCliSchema).max(20).optional(),
});

/** Field rules without defaults, shared by the full schema and the patch. */
const Fields = {
  language: z.enum(LOCALES),
  languageFollowsSystem: z.boolean(),
  theme: z.enum(['system', 'dark', 'light']),
  motion: z.enum(['full', 'reduced', 'off']),
  density: z.enum(['comfortable', 'compact']),
  pricing: z.array(PriceRule).max(100),
  pricingNote: z.string().max(500),
  pricingSource: z.enum(['preset', 'custom']),
  pricingMode: z.enum(['current', 'standard']),
  taskNotify: z.enum(['all', 'approval', 'off']),
  nativeTranslate: z.boolean(),
  nativeCollectMisses: z.boolean(),
  agentRuleProgress: z.boolean(),
  agentRuleEfficientIO: z.boolean(),
  currency: z.enum(CURRENCIES),
  // Units per US dollar; KRW and similar run into the thousands.
  fxRates: z.partialRecord(
    z.enum(CURRENCIES),
    z.object({ rate: z.number().min(0.0001).max(1_000_000), source: z.enum(['manual', 'ecb']), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).strict(),
  ),
  fxAuto: z.boolean(),
  fxFetchedAt: z.union([z.literal(''), z.iso.datetime()]),
  // Absolute folder the user syncs between computers themselves; "" = not shared.
  shareDir: z.string().trim().max(1000),
  shareDeviceName: z.string().trim().max(60),
  shareTitles: z.boolean(),
  dashboard: z.object({
    order: z.array(z.enum(DASHBOARD_CARDS)).max(DASHBOARD_CARDS.length),
    hidden: z.array(z.enum(DASHBOARD_CARDS)).max(DASHBOARD_CARDS.length),
    layout: z.enum(['detailed', 'compact']),
  }),
  quotaAlerts: z.object({ lowAt: z.number().min(0.05).max(0.9), notifyRecovered: z.boolean() }),
  systemNotify: z.object({ quota: z.boolean(), context: z.boolean() }),
  sessionIndex: z.boolean(),
  nativeUi: NativeUiShape,
  accountRefresh: z.object({ enabled: z.boolean(), intervalMin: z.number().int().refine((n) => (ACCOUNT_REFRESH_INTERVALS as readonly number[]).includes(n), 'not an offered interval') }),
  accountAutoSwitch: z.object({ mode: z.enum(['off', 'suggest', 'auto']), threshold: z.number().min(0).max(0.5) }),
  tray: z.object({ enabled: z.boolean() }),
  proxy: z.object({ enabled: z.boolean(), url: ProxyUrl, forceHttp1: z.boolean() }),
  nativeAutoRelaunchMac: z.boolean(),
  quotaView: z.enum(['all', 'gemini-dual']),
  includeCliUsage: z.boolean(),
  sshUsageHosts: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(320)
        .regex(/^(?:[A-Za-z0-9_][A-Za-z0-9._-]{0,63}@)?(?:[A-Za-z0-9_][A-Za-z0-9._-]{0,252}|\[[0-9A-Fa-f:.]{2,45}\])(?::[0-9]{1,5})?$/, 'invalid ssh host'),
    )
    .max(20),
  ai: AiSettingsSchema,
  updates: z.object({
    autoCheck: z.boolean(),
    channel: z.enum(['stable', 'beta']),
    intervalHours: z.number().int().refine((n) => (UPDATE_INTERVALS as readonly number[]).includes(n), 'not an offered interval'),
    notifyBeforeDownload: z.boolean(),
    autoApply: z.boolean(),
    autoRollback: z.boolean(),
  }),
};

export const SettingsSchema = z.object({
  // The interface follows the computer's display language (English when ZeroG does not have it)
  // until the user picks one; `language` always holds the language in use.
  language: Fields.language.default(FALLBACK_LOCALE),
  languageFollowsSystem: Fields.languageFollowsSystem.default(true),
  theme: Fields.theme.default('system'),
  motion: Fields.motion.default('full'),
  density: Fields.density.default('comfortable'),
  pricing: Fields.pricing.default([]),
  pricingNote: Fields.pricingNote.default(''),
  // Built-in list prices with their sources; a table saved before 0.3.2 switches this to custom on load.
  pricingSource: Fields.pricingSource.default('preset'),
  pricingMode: Fields.pricingMode.default('current'),
  taskNotify: Fields.taskNotify.default('all'),
  // Experimental native-UI features are off until the user turns them on.
  // Antigravity's own interface is translated out of the box into the ZeroG language, where ZeroG has a table for it.
  nativeTranslate: Fields.nativeTranslate.default(true),
  nativeCollectMisses: Fields.nativeCollectMisses.default(false),
  // Rules change how the agent works, so they stay off until the user turns them on.
  agentRuleProgress: Fields.agentRuleProgress.default(false),
  agentRuleEfficientIO: Fields.agentRuleEfficientIO.default(false),
  // Costs show in US dollars, the currency the price lists use, in every interface
  // language. Another currency is the user's choice, and the UI shows which rate is in use.
  currency: Fields.currency.default('USD'),
  fxRates: Fields.fxRates.default({ CNY: { rate: 7.2, source: 'manual' } }),
  // Fetching rates goes online, so it happens only when the user asks or turns this on.
  fxAuto: Fields.fxAuto.default(false),
  fxFetchedAt: Fields.fxFetchedAt.default(''),
  // Multi-device usage: off until the user picks a folder; titles stay out unless asked for.
  shareDir: Fields.shareDir.default(''),
  shareDeviceName: Fields.shareDeviceName.default(''),
  shareTitles: Fields.shareTitles.default(false),
  dashboard: Fields.dashboard.default({ order: [...DASHBOARD_CARDS], hidden: [], layout: 'detailed' }),
  quotaAlerts: Fields.quotaAlerts.default({ lowAt: 0.2, notifyRecovered: true }),
  // Only real changes notify, and only while Antigravity is in the background.
  systemNotify: Fields.systemNotify.default({ quota: true, context: true }),
  // Local search index of conversations (kept in ZeroG's data folder, never uploaded).
  sessionIndex: Fields.sessionIndex.default(true),
  // In-window components follow Antigravity's look; typography stays Antigravity's until the user changes it.
  nativeUi: Fields.nativeUi.default(DEFAULT_NATIVE_UI),
  // Checks GitHub every hour on the stable channel; installing always waits for the user.
  updates: Fields.updates.default(DEFAULT_UPDATE_SETTINGS),
  // Reading other accounts' quota runs Antigravity's CLI with their sign-in: only when the user turns it on.
  accountRefresh: Fields.accountRefresh.default({ enabled: false, intervalMin: 60 }),
  // A notification when the signed-in account runs low and a saved one has more; switching by itself only when asked.
  accountAutoSwitch: Fields.accountAutoSwitch.default({ mode: 'suggest', threshold: 0.1 }),
  tray: Fields.tray.default({ enabled: false }),
  proxy: Fields.proxy.default({ enabled: false, url: '', forceHttp1: false }),
  nativeAutoRelaunchMac: Fields.nativeAutoRelaunchMac.default(false),
  quotaView: Fields.quotaView.default('all'),
  includeCliUsage: Fields.includeCliUsage.default(true),
  sshUsageHosts: Fields.sshUsageHosts.default([]),
  ai: Fields.ai.default(DEFAULT_AI_SETTINGS),
});

/**
 * Partial update accepted from the UI: every field optional, nothing unknown.
 * Built from the default-free fields on purpose — in Zod 4 `.partial()` keeps
 * inner defaults, which would silently reset every field the patch omits.
 */
export const SettingsPatch = z.object(Fields).partial().strict();

export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({});

const SCHEMA_VERSION = 1;
const FileShape = z.object({ version: z.number().int(), settings: z.unknown() });

/** Brings a settings object written by an older version up to date; changes `source` in place. */
function migrate(source: Record<string, unknown>): void {
  // Before 0.3.2: a price table of one's own was the only source, and CNY had a single rate.
  if (source.pricingSource === undefined && Array.isArray(source.pricing) && source.pricing.length > 0) source.pricingSource = 'custom';
  if (source.fxRates === undefined && typeof source.usdToCny === 'number') source.fxRates = { CNY: { rate: source.usdToCny, source: 'manual' } };
  // "Automatic" (pick by interface language) is gone: costs stay in US dollars unless a currency is chosen.
  if (source.currency === 'auto') source.currency = 'USD';
  // Before the language could follow the system it was always a choice (Chinese unless changed): keep it.
  if (source.languageFollowsSystem === undefined && source.language !== undefined) source.languageFollowsSystem = false;
}

const LOCAL = new Set<string>(LOCAL_SETTINGS);
/** Settings that came in a file before 0.3.2 and are read only to migrate, or are gone. */
const RETIRED = new Set(['usdToCny']);
/** Window options that are gone (the overview's 额度 section: the quota card shows the same). */
const RETIRED_UI = new Set(['ovQuota']);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Deep equality for settings values (plain JSON). */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => k in b && same(a[k], b[k]));
  }
  return false;
}

export class SettingsFileError extends Error {}

// ── Secrets ─────────────────────────────────────────────────────────────
// AI provider keys and the proxy password are the only secrets in the settings. With a
// credential store (settings-key.ts) settings.json holds them encrypted with a key kept
// there, under "sealed", and blank in their usual places; without one they stay in place in
// plain text, as before. Both are local settings: export, backups, the shared folder and the
// SSH push never carry them either way.

/** Encrypted secrets as settings.json keeps them (AES-256-GCM). */
const SealedShape = z.object({ v: z.literal(1), iv: z.string().max(64), tag: z.string().max(64), data: z.string().max(200_000) });
type Sealed = z.infer<typeof SealedShape>;
const SecretsShape = z.object({
  providers: z.array(z.object({ id: z.string(), protocol: z.string(), baseUrl: z.string(), apiKey: z.string() })),
  proxyUrl: z.string().optional(),
});
type Secrets = z.infer<typeof SecretsShape>;
/** Binds the ciphertext to what it is, so it cannot pass for anything else sealed with the same key. */
const SEAL_AAD = Buffer.from('zerog-settings-secrets-v1');

function seal(key: Buffer, secrets: Secrets): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(SEAL_AAD);
  const data = Buffer.concat([cipher.update(JSON.stringify(secrets), 'utf8'), cipher.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

/** The secrets, or an error when the key is not the one they were sealed with. */
function unseal(key: Buffer, sealed: Sealed): Secrets {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(sealed.iv, 'base64'));
  decipher.setAAD(SEAL_AAD);
  decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
  const text = Buffer.concat([decipher.update(Buffer.from(sealed.data, 'base64')), decipher.final()]).toString('utf8');
  return SecretsShape.parse(JSON.parse(text));
}

/**
 * A proxy URL without its password, written exactly as it was otherwise
 * (`http://user:pw@host:8080` → `http://user@host:8080`); unchanged when it has none.
 */
export function stripProxyPassword(url: string): string {
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)(.*)$/is.exec(url);
  if (!m) return url;
  const [, scheme, authority, rest] = m as unknown as [string, string, string, string];
  const at = authority.lastIndexOf('@');
  const colon = at < 0 ? -1 : authority.slice(0, at).indexOf(':');
  if (colon < 0) return url;
  return `${scheme}${authority.slice(0, colon)}${authority.slice(at)}${rest}`;
}

/** Settings with their secrets taken out (what settings.json holds when they are sealed), and the secrets. */
export function splitSecrets(s: Settings): { open: Settings; secrets: Secrets | null } {
  const keyed = s.ai.providers.filter((p) => p.apiKey !== '');
  const bareProxy = stripProxyPassword(s.proxy.url);
  if (!keyed.length && bareProxy === s.proxy.url) return { open: s, secrets: null };
  return {
    open: { ...s, proxy: { ...s.proxy, url: bareProxy }, ai: { ...s.ai, providers: s.ai.providers.map((p) => (p.apiKey ? { ...p, apiKey: '' } : p)) } },
    secrets: {
      providers: keyed.map((p) => ({ id: p.id, protocol: p.protocol, baseUrl: p.baseUrl, apiKey: p.apiKey })),
      ...(bareProxy !== s.proxy.url ? { proxyUrl: s.proxy.url } : {}),
    },
  };
}

/**
 * Sealed secrets put back into settings read from the file, each only where it still belongs:
 * a key goes to the provider it was saved for, at the same protocol and address, and the proxy
 * password to the same proxy. A secret typed into the file by hand wins.
 */
export function mergeSecrets(s: Settings, secrets: Secrets): Settings {
  const providers = s.ai.providers.map((p) => {
    if (p.apiKey) return p;
    const saved = secrets.providers.find((x) => x.id === p.id && x.protocol === p.protocol && x.baseUrl === p.baseUrl);
    return saved ? { ...p, apiKey: saved.apiKey } : p;
  });
  const url = secrets.proxyUrl !== undefined && stripProxyPassword(secrets.proxyUrl) === s.proxy.url ? secrets.proxyUrl : s.proxy.url;
  return { ...s, proxy: { ...s.proxy, url }, ai: { ...s.ai, providers } };
}

/** Where the secrets in the settings are kept right now (diagnostics and the documentation). */
export type SecretStorage = 'none' | 'vault' | 'plain' | 'unavailable';

/** Every setting except this computer's own, in the form 导出设置 writes. */
export function exportSettings(settings: Settings, app: string, now = new Date()): { format: string; version: number; exportedAt: string; app: string; settings: Partial<Settings> } {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(settings)) if (!LOCAL.has(k)) out[k] = v;
  return { format: SETTINGS_FILE_FORMAT, version: SCHEMA_VERSION, exportedAt: now.toISOString(), app, settings: out as Partial<Settings> };
}

/** A fingerprint of a settings file as it was read, so that a pull applies only the file its preview showed. */
export function settingsDigest(raw: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(raw) ?? '')
    .digest('hex');
}

export interface ImportPlan extends SettingsImportPreview {
  patch: Partial<Settings>;
}

/**
 * What a settings file would change, setting by setting: one bad value never stops the rest,
 * this computer's own settings are never taken, and window options missing from an older file
 * keep their current values. Takes an exported file or ZeroG's own settings.json.
 */
export function planImport(raw: unknown, current: Settings): ImportPlan {
  if (!isObject(raw) || !isObject(raw.settings) || (raw.format !== undefined && raw.format !== SETTINGS_FILE_FORMAT) || (raw.format === undefined && typeof raw.version !== 'number')) {
    throw new SettingsFileError('not a ZeroG settings file');
  }
  const source: Record<string, unknown> = { ...raw.settings };
  migrate(source);
  const patch: Record<string, unknown> = {};
  const changed: string[] = [];
  const skipped: SettingsSkip[] = [];
  for (const [key, value] of Object.entries(source)) {
    if (LOCAL.has(key)) {
      skipped.push({ key, reason: 'local' });
      continue;
    }
    if (RETIRED.has(key)) continue;
    if (!(key in DEFAULT_SETTINGS)) {
      skipped.push({ key, reason: 'unknown' });
      continue;
    }
    if (key === 'nativeUi') {
      if (!isObject(value)) {
        skipped.push({ key, reason: 'invalid' });
        continue;
      }
      const ui: Record<string, unknown> = { ...current.nativeUi, shortcuts: { ...current.nativeUi.shortcuts } };
      for (const [k, v] of Object.entries(value)) {
        const name = `nativeUi.${k}`;
        if (RETIRED_UI.has(k)) continue;
        if (!(k in DEFAULT_NATIVE_UI)) {
          skipped.push({ key: name, reason: 'unknown' });
        } else if (k === 'shortcuts') {
          if (!isObject(v)) {
            skipped.push({ key: name, reason: 'invalid' });
            continue;
          }
          for (const [action, keys] of Object.entries(v)) {
            const sub = `${name}.${action}`;
            if (!(NATIVE_KEY_ACTIONS as readonly string[]).includes(action)) skipped.push({ key: sub, reason: 'unknown' });
            else if (Shortcut.safeParse(keys).success) (ui.shortcuts as Record<string, unknown>)[action] = keys;
            else skipped.push({ key: sub, reason: 'invalid' });
          }
        } else {
          const field = NativeUiShape.shape[k as keyof typeof NativeUiShape.shape].safeParse(v);
          if (field.success) ui[k] = field.data;
          else skipped.push({ key: name, reason: 'invalid' });
        }
      }
      const next = NativeUiShape.safeParse(ui);
      if (!next.success) {
        skipped.push({ key, reason: 'invalid' });
        continue;
      }
      for (const k of Object.keys(DEFAULT_NATIVE_UI) as (keyof NativeUi)[]) {
        if (k === 'shortcuts') {
          for (const a of NATIVE_KEY_ACTIONS) if (next.data.shortcuts[a] !== current.nativeUi.shortcuts[a]) changed.push(`nativeUi.shortcuts.${a}`);
        } else if (!same(next.data[k], current.nativeUi[k])) changed.push(`nativeUi.${k}`);
      }
      if (!same(next.data, current.nativeUi)) patch.nativeUi = next.data;
      continue;
    }
    const field = SettingsSchema.shape[key as keyof Settings].safeParse(value);
    if (!field.success) {
      skipped.push({ key, reason: 'invalid' });
      continue;
    }
    if (same(field.data, current[key as keyof Settings])) continue;
    patch[key] = field.data;
    changed.push(key);
  }
  // A file that follows the system brings no language of its own: this computer's is used.
  const follows = (patch.languageFollowsSystem as boolean | undefined) ?? current.languageFollowsSystem;
  if (follows && 'language' in patch) {
    delete patch.language;
    changed.splice(changed.indexOf('language'), 1);
  }
  return {
    patch: patch as Partial<Settings>,
    changed,
    skipped,
    ...(typeof raw.exportedAt === 'string' ? { exportedAt: raw.exportedAt } : {}),
    ...(typeof raw.app === 'string' ? { app: raw.app } : {}),
  };
}

/** Backups kept; the oldest goes when a new one is taken. */
const KEEP_BACKUPS = 10;
const BACKUP_ID = /^(\d{8})-(\d{6})-(\d{3})-(import|reset|restore)$/;

export interface SettingsStoreOptions {
  /** The computer's display language as a ZeroG language (src/platform/system-locale.ts); English when not given. */
  systemLocale?: () => Locale;
  /**
   * Where the key that seals the secrets is kept (server/settings-key.ts), looked up the first
   * time a secret is read or saved; null or absent: secrets stay in settings.json in plain text.
   */
  secretKeys?: () => Promise<SecretKeyStore | null>;
  log?: Pick<Logger, 'info' | 'warn'>;
}

export class SettingsStore {
  private current: Settings = DEFAULT_SETTINGS;
  private readonly file: string;
  private readonly dir: string;
  private readonly systemLocale: () => Locale;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<(next: Settings, prev: Settings) => void>();
  private readonly secretKeys?: () => Promise<SecretKeyStore | null>;
  private keys?: Promise<SecretKeyStore | null>;
  /**
   * The key once read: the secrets it opens are in memory anyway, and asking the store on every
   * save would start PowerShell each time on Windows (about 0.2 s).
   */
  private key: Buffer | null = null;
  private readonly log?: Pick<Logger, 'info' | 'warn'>;
  /** Secrets in the file that could not be opened (the credential store did not answer): kept as they are. */
  private unread: Sealed | null = null;
  private storage: SecretStorage = 'none';

  constructor(dataDir: string, opts: SettingsStoreOptions = {}) {
    this.dir = dataDir;
    this.file = join(dataDir, 'settings.json');
    this.systemLocale = opts.systemLocale ?? (() => FALLBACK_LOCALE);
    this.secretKeys = opts.secretKeys;
    this.log = opts.log;
  }

  /** The credential store for the key, asked for once. */
  private keyStore(): Promise<SecretKeyStore | null> {
    this.keys ??= this.secretKeys ? this.secretKeys().catch(() => null) : Promise.resolve(null);
    return this.keys;
  }

  /** Where the secrets are kept now: nowhere (there are none), sealed with the vault's key, in plain text, or sealed but unreadable. */
  secretStorage(): SecretStorage {
    return this.storage;
  }

  /**
   * What settings.json gets for `next`: the secrets sealed when there is a credential store, else
   * as they are. `keepUnread`: secrets that could not be opened stay in the file untouched.
   */
  private async fileBody(next: Settings, keepUnread: boolean): Promise<{ body: { version: number; settings: Settings; sealed?: Sealed }; storage: SecretStorage }> {
    const { open, secrets } = splitSecrets(next);
    const store = secrets ? await this.keyStore() : null;
    if (secrets && store) {
      // No key can be read (the store does not answer): the save fails instead of putting the secrets in plain text.
      try {
        this.key ??= await store.obtain();
      } catch (error) {
        throw new HttpError(503, `The system credential store did not answer, so nothing was saved: ${(error as Error).message}`.slice(0, 300), 'credential_store');
      }
      const sealed = seal(this.key, secrets);
      return { body: { version: SCHEMA_VERSION, settings: open, sealed }, storage: 'vault' };
    }
    const unread = keepUnread ? this.unread : null;
    return { body: { version: SCHEMA_VERSION, settings: next, ...(unread ? { sealed: unread } : {}) }, storage: unread ? 'unavailable' : secrets ? 'plain' : 'none' };
  }

  private async writeFile(next: Settings, keepUnread = true): Promise<void> {
    const { body, storage } = await this.fileBody(next, keepUnread);
    await writeFileAtomic(this.file, JSON.stringify(body, null, 2));
    this.storage = storage;
  }

  /**
   * Opens sealed secrets with the key from the credential store. Returns the settings with them
   * put back, or null when they cannot be opened now (they are then kept for later).
   */
  private async openSealed(sealed: Sealed, into: Settings): Promise<Settings | null> {
    const store = await this.keyStore();
    if (!store) return null;
    let key = this.key;
    try {
      key ??= await store.read();
    } catch (error) {
      this.log?.warn('settings', `the credential store did not answer, saved secrets stay sealed: ${(error as Error).message}`);
      return null;
    }
    try {
      if (!key) throw new Error('no key');
      const secrets = unseal(key, sealed);
      this.key = key;
      return mergeSecrets(into, secrets);
    } catch {
      // Sealed with a key that is gone: nothing can open them again.
      this.log?.warn('settings', 'saved AI provider keys and proxy password could not be opened with the key in the credential store; enter them again');
      return into;
    }
  }

  /**
   * Keeps `language` in step with `languageFollowsSystem`: following, it is the system's language;
   * a patch that picks a language (and says nothing about following) stops following.
   */
  private withLanguage(next: Settings, patch: Partial<Settings> = {}): Settings {
    const follows = patch.language !== undefined && patch.languageFollowsSystem === undefined ? false : next.languageFollowsSystem;
    return { ...next, languageFollowsSystem: follows, language: follows ? this.systemLocale() : next.language };
  }

  async load(): Promise<Settings> {
    const raw = await readJson(this.file);
    const shape = FileShape.safeParse(raw);
    // Field-by-field fallback: one bad value never resets the whole file.
    const source = shape.success && isObject(shape.data.settings) ? shape.data.settings : {};
    const merged: Record<string, unknown> = {};
    // Native-UI options added in later versions fill in from the defaults instead of resetting the rest.
    const ui = source.nativeUi;
    if (ui && typeof ui === 'object') {
      const shortcuts = (ui as { shortcuts?: unknown }).shortcuts;
      source.nativeUi = { ...DEFAULT_NATIVE_UI, ...ui, shortcuts: { ...DEFAULT_NATIVE_SHORTCUTS, ...(shortcuts && typeof shortcuts === 'object' ? shortcuts : {}) } };
    }
    migrate(source);
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      const field = SettingsSchema.shape[key].safeParse(source[key]);
      merged[key] = field.success ? field.data : DEFAULT_SETTINGS[key];
    }
    let settings = this.withLanguage(SettingsSchema.parse(merged));
    // Secrets in plain text: from a version before they were sealed, or where there is no credential store.
    const plain = splitSecrets(settings).secrets !== null;
    const sealed = isObject(raw) ? SealedShape.safeParse(raw.sealed) : null;
    this.unread = null;
    if (sealed?.success) {
      const opened = await this.openSealed(sealed.data, settings);
      if (opened) settings = opened;
      else this.unread = sealed.data;
    }
    this.current = settings;
    const hasSecrets = splitSecrets(settings).secrets !== null;
    this.storage = this.unread ? 'unavailable' : !hasSecrets ? 'none' : plain ? 'plain' : 'vault';
    if (plain && (await this.keyStore())) {
      // Into the credential store with them; if it does not answer, they stay where they are until the next start.
      try {
        await this.serial(() => this.writeFile(this.current));
        this.log?.info('settings', 'AI provider keys and the proxy password moved out of settings.json into the credential store');
      } catch (error) {
        this.storage = 'plain';
        this.log?.warn('settings', `secrets stay in settings.json for now: ${(error as Error).message}`);
      }
    }
    return this.current;
  }

  /** Runs `job` after every write before it, and before any after it. */
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => {});
    return run;
  }

  get(): Settings {
    return this.current;
  }

  /**
   * Takes what a settings file changes, after saving a copy of the current settings.
   * Nothing is saved, and no copy is taken, when the file changes nothing.
   */
  async import(raw: unknown): Promise<SettingsChangeResult> {
    const plan = planImport(raw, this.current);
    return this.apply(plan, 'import');
  }

  /** Every setting back to its default, except the interface language (and whether it follows the system) and this computer's own. */
  async reset(): Promise<SettingsChangeResult> {
    return this.apply(this.planReset(), 'reset');
  }

  /** The settings a reset would change. */
  resetPlan(): string[] {
    return this.planReset().changed;
  }

  private planReset(): ImportPlan {
    const defaults: Record<string, unknown> = { ...DEFAULT_SETTINGS, language: this.current.language, languageFollowsSystem: this.current.languageFollowsSystem };
    return planImport({ format: SETTINGS_FILE_FORMAT, settings: Object.fromEntries(Object.entries(defaults).filter(([k]) => !LOCAL.has(k))) }, this.current);
  }

  /** Puts back a copy taken earlier; the settings it replaces are copied first, so a restore can be undone too. */
  async restore(id: string): Promise<SettingsChangeResult> {
    if (!BACKUP_ID.test(id)) throw new SettingsFileError('no such backup');
    const raw = await readJson(join(this.backupDir, `${id}.json`));
    if (raw === undefined) throw new SettingsFileError('no such backup');
    return this.apply(planImport(raw, this.current), 'restore');
  }

  /** Copies taken before imports, resets and restores, newest first. */
  async backups(): Promise<SettingsBackup[]> {
    let names: string[];
    try {
      names = await readdir(this.backupDir);
    } catch {
      return [];
    }
    const out: SettingsBackup[] = [];
    for (const name of names) {
      const m = BACKUP_ID.exec(name.replace(/\.json$/, ''));
      if (!m || !name.endsWith('.json')) continue;
      const [, d, t, ms, reason] = m;
      const at = new Date(Date.UTC(+d!.slice(0, 4), +d!.slice(4, 6) - 1, +d!.slice(6, 8), +t!.slice(0, 2), +t!.slice(2, 4), +t!.slice(4, 6), +ms!));
      out.push({ id: name.slice(0, -5), at: at.toISOString(), reason: reason as SettingsBackupReason });
    }
    return out.sort((a, b) => b.id.localeCompare(a.id));
  }

  private get backupDir(): string {
    return join(this.dir, 'settings-backups');
  }

  private async apply(plan: ImportPlan, reason: SettingsBackupReason): Promise<SettingsChangeResult> {
    if (!plan.changed.length) return { settings: this.current, changed: [], skipped: plan.skipped, backup: null };
    const backup = await this.backup(reason);
    const settings = await this.update(plan.patch);
    return { settings, changed: plan.changed, skipped: plan.skipped, backup };
  }

  private async backup(reason: SettingsBackupReason): Promise<SettingsBackup> {
    const now = new Date();
    const iso = now.toISOString();
    const id = `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}-${iso.slice(20, 23)}-${reason}`;
    // Two in the same millisecond: the later one waits its turn.
    const taken = new Set((await this.backups()).map((b) => b.id));
    if (taken.has(id)) {
      await new Promise((r) => setTimeout(r, 2));
      return this.backup(reason);
    }
    await writeFileAtomic(join(this.backupDir, `${id}.json`), JSON.stringify({ ...exportSettings(this.current, 'backup', now), reason }, null, 2));
    const all = [...taken, id].sort().reverse();
    for (const old of all.slice(KEEP_BACKUPS)) await rm(join(this.backupDir, `${old}.json`), { force: true }).catch(() => {});
    return { id, at: iso, reason };
  }

  /** Called after every successful update. */
  subscribe(fn: (next: Settings, prev: Settings) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * Validates, applies and persists a patch. Updates run one at a time, each on the settings the
   * one before it left, and the settings in memory change only once the file has them: after a
   * failed write both still hold the old values, and no listener has run.
   */
  async update(patch: unknown): Promise<Settings> {
    const parsed = SettingsPatch.parse(patch);
    const { next, prev } = await this.serial(async () => {
      const prev = this.current;
      // The credential store may answer now: the secrets it seals come back before anything is saved over them.
      const opened = this.unread ? await this.openSealed(this.unread, prev) : null;
      const next = this.withLanguage(SettingsSchema.parse({ ...(opened ?? prev), ...parsed }), parsed);
      await this.writeFile(next, opened === null);
      this.current = next;
      if (opened) this.unread = null;
      return { next, prev };
    });
    for (const fn of this.listeners) {
      try {
        fn(next, prev);
      } catch {
        // a listener never fails the update
      }
    }
    return next;
  }
}
