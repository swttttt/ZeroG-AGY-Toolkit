import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/server/logger';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import { DEFAULT_SETTINGS, exportSettings, planImport, SettingsFileError, SettingsStore } from '../src/server/store/settings';
import type { Settings } from '../src/shared/api';

const fresh = () => mkdtempSync(join(tmpdir(), 'zerog-setfile-'));
/** This computer's own settings, which a file never carries or changes. */
const LOCAL = {
  shareDir: 'D:\\Sync\\zerog',
  shareDeviceName: 'Desk',
  fxFetchedAt: '2026-12-01T08:00:00.000Z',
  proxy: { enabled: true, url: 'http://user:pw@127.0.0.1:7890', forceHttp1: false },
  sshUsageHosts: ['dev-box'],
  ai: { defaultProviderId: 'p1', translateThinking: true, translateTitles: false, tabComplete: false, promptEnhance: false, providers: [{ id: 'p1', name: 'OpenAI', protocol: 'openai' as const, baseUrl: '', apiKey: 'sk-secret-key', model: 'gpt-4o-mini', enabled: true }] },
};

async function store(patch: Partial<Settings> = {}): Promise<{ s: SettingsStore; dir: string }> {
  const dir = fresh();
  const s = new SettingsStore(dir);
  await s.load();
  await s.update({ ...LOCAL, ...patch });
  return { s, dir };
}

describe('settings files', () => {
  it('exports everything but this computer’s own settings', () => {
    const file = exportSettings({ ...DEFAULT_SETTINGS, ...LOCAL, currency: 'EUR' }, '0.3.2', new Date('2026-12-06T10:00:00Z'));
    expect(file).toMatchObject({ format: 'zerog-settings', version: 1, exportedAt: '2026-12-06T10:00:00.000Z', app: '0.3.2' });
    expect(file.settings.currency).toBe('EUR');
    for (const k of Object.keys(LOCAL)) expect(file.settings).not.toHaveProperty(k);
    expect(Object.keys(file.settings)).toHaveLength(Object.keys(DEFAULT_SETTINGS).length - Object.keys(LOCAL).length);
  });

  it('plans an import setting by setting: bad values, unknown and local ones are named and left out', () => {
    const current = { ...DEFAULT_SETTINGS, ...LOCAL };
    const plan = planImport(
      {
        format: 'zerog-settings',
        version: 1,
        exportedAt: '2026-12-05T10:00:00.000Z',
        app: '0.3.1',
        settings: {
          currency: 'JPY',
          theme: 'purple',
          shareDir: 'E:\\other',
          futureThing: 1,
          motion: DEFAULT_SETTINGS.motion,
          nativeUi: { fontFamily: 'Inter', fontSize: 99, notAnOption: true, shortcuts: { palette: 'Mod+Shift+P', nope: 'Mod+X', focusInput: 'garbage+' } },
        },
      },
      current,
    );
    expect(plan.changed).toEqual(['currency', 'nativeUi.fontFamily', 'nativeUi.shortcuts.palette']);
    expect(plan.skipped).toEqual([
      { key: 'theme', reason: 'invalid' },
      { key: 'shareDir', reason: 'local' },
      { key: 'futureThing', reason: 'unknown' },
      { key: 'nativeUi.fontSize', reason: 'invalid' },
      { key: 'nativeUi.notAnOption', reason: 'unknown' },
      { key: 'nativeUi.shortcuts.nope', reason: 'unknown' },
      { key: 'nativeUi.shortcuts.focusInput', reason: 'invalid' },
    ]);
    // Window options the file does not have keep their current values.
    expect(plan.patch.nativeUi).toEqual({ ...DEFAULT_SETTINGS.nativeUi, fontFamily: 'Inter', shortcuts: { ...DEFAULT_SETTINGS.nativeUi.shortcuts, palette: 'Mod+Shift+P' } });
    expect(plan).toMatchObject({ exportedAt: '2026-12-05T10:00:00.000Z', app: '0.3.1' });
  });

  it('reads ZeroG’s own settings.json and older files, and refuses anything else', () => {
    const current = DEFAULT_SETTINGS;
    // Before 0.3.2: one CNY rate and an automatic currency.
    const old = planImport({ version: 1, settings: { usdToCny: 7.1, currency: 'auto', pricing: [{ pattern: 'gemini', inputPerMTok: 1, outputPerMTok: 2, cacheReadPerMTok: 0.1 }] } }, current);
    expect(old.changed.sort()).toEqual(['fxRates', 'pricing', 'pricingSource']);
    expect(old.patch.fxRates).toEqual({ CNY: { rate: 7.1, source: 'manual' } });
    expect(old.skipped).toEqual([]);
    for (const bad of [null, [], 'text', {}, { settings: {} }, { format: 'something-else', settings: {} }, { format: 'zerog-settings', settings: [] }]) {
      expect(() => planImport(bad, current)).toThrow(SettingsFileError);
    }
  });

  it('imports after keeping a copy, and a restore puts it back (and can itself be undone)', async () => {
    const { s, dir } = await store({ currency: 'EUR', nativeUi: { ...DEFAULT_SETTINGS.nativeUi, fontFamily: 'Georgia' } });
    const before = s.get();
    const result = await s.import({ format: 'zerog-settings', version: 1, settings: { currency: 'JPY', nativeUi: { fontFamily: 'Inter' }, shareDeviceName: 'Laptop' } });
    expect(result.changed).toEqual(['currency', 'nativeUi.fontFamily']);
    expect(result.backup).toMatchObject({ reason: 'import' });
    expect(s.get()).toMatchObject({ currency: 'JPY', shareDeviceName: 'Desk', shareDir: LOCAL.shareDir });
    expect(s.get().nativeUi.fontFamily).toBe('Inter');
    const listed = await s.backups();
    expect(listed.map((b) => b.id)).toEqual([result.backup!.id]);
    expect(Math.abs(Date.parse(listed[0]!.at) - Date.now())).toBeLessThan(60_000);

    const back = await s.restore(result.backup!.id);
    expect(back.changed.sort()).toEqual(['currency', 'nativeUi.fontFamily']);
    expect(s.get()).toEqual(before);
    expect(back.backup).toMatchObject({ reason: 'restore' });
    expect(readdirSync(join(dir, 'settings-backups'))).toHaveLength(2);
    // The settings survive a restart.
    expect(await new SettingsStore(dir).load()).toEqual(before);
  });

  it('changes nothing, and keeps no copy, when the file is the same', async () => {
    const { s, dir } = await store({ currency: 'EUR' });
    const result = await s.import(exportSettings(s.get(), 'x'));
    expect(result).toMatchObject({ changed: [], backup: null });
    expect(existsSync(join(dir, 'settings-backups'))).toBe(false);
  });

  it('resets to defaults but keeps the language and this computer’s own settings', async () => {
    const { s } = await store({ language: 'en', currency: 'EUR', theme: 'dark', nativeUi: { ...DEFAULT_SETTINGS.nativeUi, pasteToFile: true } });
    const result = await s.reset();
    expect(result.changed.sort()).toEqual(['currency', 'nativeUi.pasteToFile', 'theme']);
    expect(s.get()).toEqual({ ...DEFAULT_SETTINGS, ...LOCAL, language: 'en', languageFollowsSystem: false });
    expect(result.backup).toMatchObject({ reason: 'reset' });
  });

  it('keeps the ten newest copies and refuses ids that are not backups', async () => {
    const { s, dir } = await store();
    for (let i = 0; i < 12; i++) await s.import({ format: 'zerog-settings', settings: { currency: i % 2 ? 'USD' : 'EUR' } });
    const ids = (await s.backups()).map((b) => b.id);
    expect(ids).toHaveLength(10);
    expect([...ids].sort().reverse()).toEqual(ids);
    expect(readdirSync(join(dir, 'settings-backups'))).toHaveLength(10);
    for (const bad of ['../settings', '20261206-101010-000-import/../../x', 'nope']) await expect(s.restore(bad)).rejects.toThrow(SettingsFileError);
    await expect(s.restore('20200101-000000-000-reset')).rejects.toThrow(SettingsFileError);
    // A file that is not a backup in that folder is not listed.
    writeFileSync(join(dir, 'settings-backups', 'notes.json'), '{}');
    expect(await s.backups()).toHaveLength(10);
  });

  it('serves the file, the preview, the import and the restore', async () => {
    const { s } = await store({ currency: 'EUR' });
    const log = createLogger('error', 50, { ...console, log: () => {}, error: () => {} });
    const routes = createRoutes({ adapter: { mode: 'sidecar' }, settings: s, log, telemetry: {}, actions: {}, paths: { dataDir: null }, version: '9.9.9', startedAt: new Date().toISOString() } as unknown as RouteDeps);
    const call = (key: string, body: unknown = {}) => routes.get(key)!({ url: new URL(`http://x${key.split(' ')[1]}`), method: key.split(' ')[0], body: async () => body } as never) as Promise<{ data: unknown; kind?: string; filename?: string }>;
    const file = (await call('GET /api/settings/export')) as unknown as { kind: string; filename: string; data: string };
    expect(file.kind).toBe('file');
    expect(file.filename).toMatch(/^zerog-settings-\d{8}\.json$/);
    const parsed = JSON.parse(file.data);
    expect(parsed).toMatchObject({ format: 'zerog-settings', app: '9.9.9' });
    expect(parsed.settings).not.toHaveProperty('shareDir');
    parsed.settings.currency = 'GBP';
    const preview = (await call('POST /api/settings/import', { file: parsed })).data;
    expect(preview).toEqual({ changed: ['currency'], skipped: [], exportedAt: parsed.exportedAt, app: '9.9.9' });
    expect(s.get().currency).toBe('EUR');
    const done = (await call('POST /api/settings/import', { file: parsed, apply: true })).data as { changed: string[]; backup: { id: string } };
    expect(s.get().currency).toBe('GBP');
    expect(((await call('GET /api/settings/backups')).data as { backups: unknown[] }).backups).toHaveLength(1);
    await call('POST /api/settings/restore', { id: done.backup.id });
    expect(s.get().currency).toBe('EUR');
    await expect(call('POST /api/settings/import', { file: { hello: 1 } })).rejects.toMatchObject({ status: 400, code: 'not_settings' });
    await expect(call('POST /api/settings/restore', { id: 'nope' })).rejects.toMatchObject({ status: 404, code: 'no_backup' });
    await expect(call('POST /api/settings/restore', {})).rejects.toMatchObject({ status: 400 });
    // Asked first, then done.
    expect((await call('POST /api/settings/reset')).data).toEqual({ changed: ['currency'], skipped: [] });
    expect(s.get().currency).toBe('EUR');
    const reset = (await call('POST /api/settings/reset', { apply: true })).data as { changed: string[] };
    expect(reset.changed).toEqual(['currency']);
    expect(s.get().currency).toBe('USD');
  });
});
