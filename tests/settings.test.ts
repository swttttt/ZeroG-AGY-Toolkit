import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SettingsStore } from '../src/server/store/settings';

const dir = () => mkdtempSync(join(tmpdir(), 'zerog-settings-'));

describe('SettingsStore', () => {
  it('defaults to the system language (English when none is known), system theme and no prices', async () => {
    const s = await new SettingsStore(dir()).load();
    expect(s).toEqual(DEFAULT_SETTINGS);
    expect(s.language).toBe('en');
    expect(s.languageFollowsSystem).toBe(true);
    expect(s.theme).toBe('system');
    expect(s.pricing).toEqual([]);
  });

  it('persists a valid patch atomically and reloads it', async () => {
    const d = dir();
    const store = new SettingsStore(d);
    await store.load();
    await store.update({ language: 'ja', pricing: [{ pattern: 'gemini-*', inputPerMTok: 1, outputPerMTok: 2, cacheReadPerMTok: 0.1 }] });
    expect(readdirSync(d).filter((f) => f.includes('.tmp'))).toEqual([]);
    const again = await new SettingsStore(d).load();
    expect(again.language).toBe('ja');
    expect(again.pricing).toHaveLength(1);
  });

  it('changes only the fields a patch names', async () => {
    const store = new SettingsStore(dir());
    await store.load();
    await store.update({ theme: 'light', density: 'compact' });
    const after = await store.update({ language: 'en' });
    expect(after).toMatchObject({ language: 'en', theme: 'light', density: 'compact', motion: 'full' });
    await store.update({ pricingNote: 'x' });
    expect(store.get()).toMatchObject({ language: 'en', theme: 'light', density: 'compact', pricingNote: 'x' });
  });

  it('rejects unknown fields and invalid values without changing anything', async () => {
    const store = new SettingsStore(dir());
    await store.load();
    await expect(store.update({ language: 'xx' })).rejects.toThrow();
    await expect(store.update({ apiKey: 'sk-123' })).rejects.toThrow();
    await expect(store.update({ pricing: [{ pattern: '', inputPerMTok: -1, outputPerMTok: 0, cacheReadPerMTok: 0 }] })).rejects.toThrow();
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps the good fields of a partly corrupted file', async () => {
    const d = dir();
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ version: 1, settings: { language: 'de', theme: 'neon', density: 'compact' } }));
    const s = await new SettingsStore(d).load();
    expect(s).toMatchObject({ language: 'de', theme: 'system', density: 'compact' });
  });

  it('moves an unreadable file aside instead of crashing', async () => {
    const d = dir();
    writeFileSync(join(d, 'settings.json'), '{not json');
    const s = await new SettingsStore(d).load();
    expect(s).toEqual(DEFAULT_SETTINGS);
    expect(readdirSync(d).some((f) => f.startsWith('settings.json.corrupt'))).toBe(true);
    expect(() => readFileSync(join(d, 'settings.json'))).toThrow();
  });
});
