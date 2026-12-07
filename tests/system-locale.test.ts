import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAppleLanguages, parseRegMultiSz, systemLanguages, systemLocale, type OutputOf } from '../src/platform/system-locale';
import { DEFAULT_SETTINGS, exportSettings, planImport, SettingsStore } from '../src/server/store/settings';
import { matchLocale } from '../src/shared/locale';

describe('matchLocale', () => {
  it('maps BCP 47 and POSIX tags to ZeroG languages', () => {
    expect(matchLocale(['zh-Hans-CN'])).toBe('zh-CN');
    expect(matchLocale(['zh-SG'])).toBe('zh-CN');
    expect(matchLocale(['zh-Hant-TW'])).toBe('zh-TW');
    expect(matchLocale(['zh_HK.UTF-8'])).toBe('zh-TW');
    expect(matchLocale(['pt-PT'])).toBe('pt-BR');
    expect(matchLocale(['de_DE.UTF-8'])).toBe('de');
    expect(matchLocale(['sr_RS@latin', 'ja_JP'])).toBe('ja');
    expect(matchLocale(['en-GB'])).toBe('en');
  });

  it('skips what it does not have, and C/POSIX', () => {
    expect(matchLocale(['C', 'POSIX', 'nb-NO', 'ko-KR'])).toBe('ko');
    expect(matchLocale(['nb-NO', 'sv'])).toBeNull();
    expect(matchLocale([])).toBeNull();
  });
});

describe('system language', () => {
  it('reads REG_MULTI_SZ values from reg query output', () => {
    const out = '\r\nHKEY_CURRENT_USER\\Control Panel\\Desktop\\MuiCached\r\n    MachinePreferredUILanguages    REG_MULTI_SZ    zh-CN\\0en-US\r\n\r\n';
    expect(parseRegMultiSz(out, 'MachinePreferredUILanguages')).toEqual(['zh-CN', 'en-US']);
    expect(parseRegMultiSz(out, 'PreferredUILanguages')).toEqual([]);
    expect(parseRegMultiSz(null, 'x')).toEqual([]);
  });

  it('reads the macOS language list', () => {
    expect(parseAppleLanguages('(\n    "zh-Hans-CN",\n    "en-CN",\n    ja\n)\n')).toEqual(['zh-Hans-CN', 'en-CN', 'ja']);
    expect(parseAppleLanguages(null)).toEqual([]);
  });

  it('Windows: the user’s display language first, then the system’s, then the runtime’s', async () => {
    const calls: string[] = [];
    const run: OutputOf = async (_file, args) => {
      calls.push(args[1]!);
      if (args[3] === 'PreferredUILanguages') return null;
      return '    MachinePreferredUILanguages    REG_MULTI_SZ    ja-JP\n';
    };
    expect(await systemLanguages({ platform: 'win32', env: {}, run, intl: () => 'en-US' })).toEqual(['ja-JP', 'en-US']);
    expect(calls).toEqual(['HKCU\\Control Panel\\Desktop', 'HKCU\\Control Panel\\Desktop\\MuiCached']);
    const chosen: OutputOf = async () => '    PreferredUILanguages    REG_MULTI_SZ    fr-FR\n';
    expect(await systemLocale({ platform: 'win32', env: {}, run: chosen, intl: () => 'zh-CN' })).toBe('fr');
  });

  it('macOS: the language list in System Settings', async () => {
    const run: OutputOf = async (file) => (file === '/usr/bin/defaults' ? '(\n    "zh-Hant-TW",\n    "en-US"\n)\n' : null);
    expect(await systemLocale({ platform: 'darwin', env: {}, run, intl: () => 'en-US' })).toBe('zh-TW');
  });

  it('Linux: LANGUAGE, then LC_ALL, LC_MESSAGES and LANG', async () => {
    const run: OutputOf = async () => null;
    expect(await systemLocale({ platform: 'linux', env: { LANGUAGE: 'nb:vi', LANG: 'de_DE.UTF-8' }, run, intl: () => 'en-US' })).toBe('vi');
    expect(await systemLocale({ platform: 'linux', env: { LC_ALL: 'C', LANG: 'th_TH.UTF-8' }, run, intl: () => 'en-US' })).toBe('th');
  });

  it('falls back to English when nothing matches or nothing can be read', async () => {
    const run: OutputOf = async () => null;
    expect(await systemLocale({ platform: 'linux', env: { LANG: 'nb_NO.UTF-8' }, run, intl: () => 'sv-SE' })).toBe('en');
    expect(
      await systemLocale({
        platform: 'win32',
        env: {},
        run,
        intl: () => {
          throw new Error('no ICU');
        },
      }),
    ).toBe('en');
  });
});

describe('interface language that follows the system', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'zerog-syslang-'));
  const saved = (d: string) => (JSON.parse(readFileSync(join(d, 'settings.json'), 'utf8')) as { settings: Record<string, unknown> }).settings;

  it('a new install uses the system language', async () => {
    const s = await new SettingsStore(dir(), { systemLocale: () => 'ja' }).load();
    expect(s).toMatchObject({ language: 'ja', languageFollowsSystem: true });
  });

  it('settings from before keep the language they had', async () => {
    const d = dir();
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ version: 1, settings: { language: 'zh-CN', theme: 'dark' } }));
    const s = await new SettingsStore(d, { systemLocale: () => 'en' }).load();
    expect(s).toMatchObject({ language: 'zh-CN', languageFollowsSystem: false, theme: 'dark' });
  });

  it('a new system language is picked up on the next start', async () => {
    const d = dir();
    await new SettingsStore(d, { systemLocale: () => 'de' }).load().then(() => undefined);
    const store = new SettingsStore(d, { systemLocale: () => 'de' });
    await store.load();
    await store.update({ theme: 'light' });
    expect(saved(d)).toMatchObject({ language: 'de', languageFollowsSystem: true });
    expect((await new SettingsStore(d, { systemLocale: () => 'ko' }).load()).language).toBe('ko');
  });

  it('picking a language stops following; following again takes the system’s', async () => {
    const store = new SettingsStore(dir(), { systemLocale: () => 'fr' });
    await store.load();
    expect(await store.update({ language: 'th' })).toMatchObject({ language: 'th', languageFollowsSystem: false });
    expect(await store.update({ languageFollowsSystem: true })).toMatchObject({ language: 'fr', languageFollowsSystem: true });
    // Following wins over a language sent with it.
    expect(await store.update({ language: 'ru', languageFollowsSystem: true })).toMatchObject({ language: 'fr', languageFollowsSystem: true });
    expect(await store.update({ language: 'ru', languageFollowsSystem: false })).toMatchObject({ language: 'ru', languageFollowsSystem: false });
  });

  it('a file that follows the system brings no language; an older file brings its own', async () => {
    const here = { ...DEFAULT_SETTINGS, language: 'es' as const, languageFollowsSystem: true };
    const following = exportSettings({ ...DEFAULT_SETTINGS, language: 'ko', languageFollowsSystem: true }, 'x');
    expect(planImport(following, here).changed).toEqual([]);
    const older = { format: 'zerog-settings', settings: { language: 'de' } };
    const plan = planImport(older, here);
    expect(plan.patch).toEqual({ language: 'de', languageFollowsSystem: false });
    expect(plan.changed.sort()).toEqual(['language', 'languageFollowsSystem']);
  });

  it('a reset keeps the language and whether it follows the system', async () => {
    const store = new SettingsStore(dir(), { systemLocale: () => 'vi' });
    await store.load();
    await store.update({ language: 'tr', theme: 'dark' });
    await store.reset();
    expect(store.get()).toMatchObject({ language: 'tr', languageFollowsSystem: false, theme: 'system' });
  });
});
