// The language this computer shows its own interface in, for the "follow the
// system" language setting. Read-only, and every input can be replaced in tests.
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import type { Locale } from '../shared/api.js';
import { FALLBACK_LOCALE, matchLocale } from '../shared/locale.js';

/** Runs a program and gives its output, or null when it failed or is missing. */
export type OutputOf = (file: string, args: string[]) => Promise<string | null>;

const outputOf: OutputOf = (file, args) =>
  new Promise((resolve) => {
    execFile(file, args, { timeout: 3000, windowsHide: true, encoding: 'utf8' }, (error, stdout) => resolve(error ? null : stdout));
  });

/** The tags of a REG_MULTI_SZ value in `reg query` output, where the parts are joined by a literal "\0". */
export function parseRegMultiSz(output: string | null, name: string): string[] {
  if (!output) return [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^\s*(\S+)\s+REG_MULTI_SZ\s+(.*)$/.exec(line);
    if (m && m[1]!.toLowerCase() === name.toLowerCase()) return m[2]!.split('\\0').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

/** The tags in `defaults read -g AppleLanguages` output: ( "zh-Hans-CN", "en-US" ). */
export function parseAppleLanguages(output: string | null): string[] {
  if (!output) return [];
  return [...output.matchAll(/^\s*"?([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*)"?\s*,?\s*$/gm)].map((m) => m[1]!);
}

export interface SystemLocaleInput {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  run?: OutputOf;
  /** The JavaScript runtime's own locale, the last resort. */
  intl?: () => string;
}

/**
 * The computer's display languages, most preferred first. Windows: the display
 * language chosen for the user, then the system's; macOS: the language list in
 * System Settings; Linux and others: LANGUAGE, LC_ALL, LC_MESSAGES and LANG.
 * The runtime's own locale comes last everywhere.
 */
export async function systemLanguages(input: SystemLocaleInput = {}): Promise<string[]> {
  const platform = input.platform ?? process.platform;
  const env = input.env ?? process.env;
  const run = input.run ?? outputOf;
  const out: string[] = [];
  if (platform === 'win32') {
    const reg = join(env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
    out.push(...parseRegMultiSz(await run(reg, ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'PreferredUILanguages']), 'PreferredUILanguages'));
    if (!out.length) out.push(...parseRegMultiSz(await run(reg, ['query', 'HKCU\\Control Panel\\Desktop\\MuiCached', '/v', 'MachinePreferredUILanguages']), 'MachinePreferredUILanguages'));
  } else if (platform === 'darwin') {
    out.push(...parseAppleLanguages(await run('/usr/bin/defaults', ['read', '-g', 'AppleLanguages'])));
  } else {
    if (env.LANGUAGE) out.push(...env.LANGUAGE.split(':'));
    for (const name of ['LC_ALL', 'LC_MESSAGES', 'LANG'] as const) if (env[name]) out.push(env[name]!);
  }
  try {
    out.push((input.intl ?? (() => Intl.DateTimeFormat().resolvedOptions().locale))());
  } catch {
    // no locale from the runtime either
  }
  return out.filter(Boolean);
}

/** The ZeroG language for this computer: its display language when ZeroG has it, English otherwise. */
export async function systemLocale(input: SystemLocaleInput = {}): Promise<Locale> {
  return matchLocale(await systemLanguages(input)) ?? FALLBACK_LOCALE;
}
