import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { folderTag, PosixKeyStore, WindowsKeyStore, type SecretKeyStore } from '../src/server/settings-key';
import { DEFAULT_SETTINGS, exportSettings, mergeSecrets, SettingsStore, splitSecrets, stripProxyPassword } from '../src/server/store/settings';
import type { SecretStore } from '../src/server/vault-posix';
import type { Settings } from '../src/shared/api';

const fresh = () => mkdtempSync(join(tmpdir(), 'zerog-secrets-'));
const KEY = 'sk-very-secret-key-123';
const PROXY = 'http://me:pa55word@127.0.0.1:7890';
const provider = (over: Partial<Settings['ai']['providers'][number]> = {}) => ({ id: 'p1', name: 'OpenAI', protocol: 'openai' as const, baseUrl: '', apiKey: KEY, model: 'gpt-4o-mini', enabled: true, ...over });
const ai = (providers = [provider()]) => ({ ...DEFAULT_SETTINGS.ai, defaultProviderId: 'p1', providers });
const secretsPatch = { ai: ai(), proxy: { enabled: true, url: PROXY, forceHttp1: false } };

/** A credential store kept in memory: `down` makes it stop answering. */
class MemoryKeys implements SecretKeyStore {
  readonly kind = 'credential-manager' as const;
  key: Buffer | null = null;
  down = false;
  reads = 0;
  async read(): Promise<Buffer | null> {
    this.reads++;
    if (this.down) throw new Error('store locked');
    return this.key;
  }
  async obtain(): Promise<Buffer> {
    if (this.down) throw new Error('store locked');
    this.key ??= randomBytes(32);
    return this.key;
  }
}

const quiet = () => ({ info: vi.fn(), warn: vi.fn() });
const fileText = (dir: string) => readFileSync(join(dir, 'settings.json'), 'utf8');

describe('settings: updates', () => {
  it('changes the settings in memory only once the file has them', async () => {
    const dir = fresh();
    const keys = new MemoryKeys();
    const s = new SettingsStore(dir, { secretKeys: async () => keys, log: quiet() });
    await s.load();
    await s.update({ currency: 'EUR' });
    const heard = vi.fn();
    s.subscribe(heard);
    keys.down = true;
    // Saving a key needs the credential store; it does not answer, so nothing changes anywhere.
    await expect(s.update({ currency: 'JPY', ...secretsPatch })).rejects.toThrow(/store locked/);
    expect(s.get().currency).toBe('EUR');
    expect(s.get().ai.providers).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
    expect(JSON.parse(fileText(dir)).settings.currency).toBe('EUR');
    // The queue goes on after a failure.
    keys.down = false;
    expect((await s.update({ currency: 'GBP' })).currency).toBe('GBP');
  });

  it('runs updates sent together one after another, each on the one before', async () => {
    const dir = fresh();
    const s = new SettingsStore(dir);
    await s.load();
    const [a, b] = await Promise.all([s.update({ currency: 'EUR' }), s.update({ theme: 'light' })]);
    expect(a.currency).toBe('EUR');
    expect(b).toMatchObject({ currency: 'EUR', theme: 'light' });
    const again = new SettingsStore(dir);
    expect(await again.load()).toMatchObject({ currency: 'EUR', theme: 'light' });
  });
});

describe('settings: secrets in the credential store', () => {
  it('keeps AI keys and the proxy password out of settings.json, sealed with the store’s key', async () => {
    const dir = fresh();
    const keys = new MemoryKeys();
    const s = new SettingsStore(dir, { secretKeys: async () => keys, log: quiet() });
    await s.load();
    expect(s.secretStorage()).toBe('none');
    await s.update(secretsPatch);
    // The running service still has them, as before.
    expect(s.get().ai.providers[0]!.apiKey).toBe(KEY);
    expect(s.get().proxy.url).toBe(PROXY);
    expect(s.secretStorage()).toBe('vault');
    const text = fileText(dir);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain('pa55word');
    const file = JSON.parse(text);
    expect(file.settings.ai.providers[0].apiKey).toBe('');
    expect(file.settings.proxy.url).toBe('http://me@127.0.0.1:7890');
    expect(file.sealed).toMatchObject({ v: 1 });

    const again = new SettingsStore(dir, { secretKeys: async () => keys, log: quiet() });
    const loaded = await again.load();
    expect(loaded.ai.providers[0]!.apiKey).toBe(KEY);
    expect(loaded.proxy.url).toBe(PROXY);
    // Export never carried them and still does not.
    expect(JSON.stringify(exportSettings(loaded, 'test'))).not.toContain(KEY);
  });

  it('asks the store once, not on every save', async () => {
    const keys = new MemoryKeys();
    const obtain = vi.spyOn(keys, 'obtain');
    const s = new SettingsStore(fresh(), { secretKeys: async () => keys, log: quiet() });
    await s.load();
    await s.update(secretsPatch);
    await s.update({ currency: 'EUR' });
    await s.update({ theme: 'dark' });
    expect(obtain).toHaveBeenCalledTimes(1);
  });

  it('moves plain-text secrets of an earlier version into the store on load', async () => {
    const dir = fresh();
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ version: 1, settings: { ...secretsPatch, currency: 'EUR' } }));
    const keys = new MemoryKeys();
    const log = quiet();
    const s = new SettingsStore(dir, { secretKeys: async () => keys, log });
    const loaded = await s.load();
    expect(loaded.ai.providers[0]!.apiKey).toBe(KEY);
    expect(loaded.currency).toBe('EUR');
    expect(fileText(dir)).not.toContain(KEY);
    expect(s.secretStorage()).toBe('vault');
    expect(log.info).toHaveBeenCalledWith('settings', expect.stringMatching(/moved out of settings\.json/));
  });

  it('leaves them in plain text where there is no credential store, as before', async () => {
    const dir = fresh();
    const s = new SettingsStore(dir, { secretKeys: async () => null });
    await s.load();
    await s.update(secretsPatch);
    expect(JSON.parse(fileText(dir)).settings.ai.providers[0].apiKey).toBe(KEY);
    expect(JSON.parse(fileText(dir)).sealed).toBeUndefined();
    expect(s.secretStorage()).toBe('plain');
  });

  it('keeps sealed secrets it cannot open yet, and opens them once the store answers', async () => {
    const dir = fresh();
    const keys = new MemoryKeys();
    const first = new SettingsStore(dir, { secretKeys: async () => keys, log: quiet() });
    await first.load();
    await first.update(secretsPatch);

    keys.down = true;
    const s = new SettingsStore(dir, { secretKeys: async () => keys, log: quiet() });
    const loaded = await s.load();
    expect(loaded.ai.providers[0]!.apiKey).toBe('');
    expect(s.secretStorage()).toBe('unavailable');
    // A save meanwhile keeps them in the file untouched.
    await s.update({ currency: 'EUR' });
    expect(JSON.parse(fileText(dir)).sealed).toBeTruthy();

    keys.down = false;
    const next = await s.update({ theme: 'light' });
    expect(next.ai.providers[0]!.apiKey).toBe(KEY);
    expect(next.proxy.url).toBe(PROXY);
    expect(next).toMatchObject({ currency: 'EUR', theme: 'light' });
    expect(s.secretStorage()).toBe('vault');
  });

  it('drops secrets sealed with a key that is gone, and says so', async () => {
    const dir = fresh();
    const keys = new MemoryKeys();
    const first = new SettingsStore(dir, { secretKeys: async () => keys, log: quiet() });
    await first.load();
    await first.update(secretsPatch);
    keys.key = randomBytes(32);
    const log = quiet();
    const s = new SettingsStore(dir, { secretKeys: async () => keys, log });
    const loaded = await s.load();
    expect(loaded.ai.providers[0]!.apiKey).toBe('');
    expect(loaded.proxy.url).toBe('http://me@127.0.0.1:7890');
    expect(log.warn).toHaveBeenCalledWith('settings', expect.stringMatching(/enter them again/));
  });

  it('gives a sealed key back only to the provider it was saved for', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, ...secretsPatch };
    const { open, secrets } = splitSecrets(s);
    expect(open.ai.providers[0]!.apiKey).toBe('');
    // The address changed in the file: the key is not sent to the new one.
    const moved = { ...open, ai: ai([provider({ apiKey: '', baseUrl: 'https://elsewhere.example/v1' })]) };
    expect(mergeSecrets(moved, secrets!).ai.providers[0]!.apiKey).toBe('');
    expect(mergeSecrets(open, secrets!).ai.providers[0]!.apiKey).toBe(KEY);
    // Another proxy: its password is not the saved one's.
    expect(mergeSecrets({ ...open, proxy: { ...open.proxy, url: 'http://me@10.0.0.1:3128' } }, secrets!).proxy.url).toBe('http://me@10.0.0.1:3128');
    // Typed into the file by hand: that one wins.
    const typed = { ...open, ai: ai([provider({ apiKey: 'sk-typed' })]) };
    expect(mergeSecrets(typed, secrets!).ai.providers[0]!.apiKey).toBe('sk-typed');
  });

  it('takes only the password out of a proxy address', () => {
    expect(stripProxyPassword('http://me:pw@host:8080')).toBe('http://me@host:8080');
    expect(stripProxyPassword('socks5://me:p@ss@host:1080/x')).toBe('socks5://me@host:1080/x');
    expect(stripProxyPassword('http://me@host:8080')).toBe('http://me@host:8080');
    expect(stripProxyPassword('http://host:8080')).toBe('http://host:8080');
    expect(stripProxyPassword('')).toBe('');
  });
});

describe('settings key stores', () => {
  it('names one key per data folder', () => {
    expect(folderTag('C:\\Users\\A\\.zerog', 'win32')).toBe(folderTag('c:\\users\\a\\.zerog', 'win32'));
    expect(folderTag('/home/a/.zerog', 'linux')).not.toBe(folderTag('/home/a/.zerog-dev', 'linux'));
    expect(folderTag('/home/a/.zerog', 'linux')).toMatch(/^[0-9a-f]{12}$/);
  });

  it('makes a key in the keyring once and reads it back', async () => {
    const kept = new Map<string, string>();
    const store: SecretStore = {
      kind: 'secret-service',
      get: async (service, user) => kept.get(`${service}/${user}`) ?? null,
      set: async (service, user, value) => void kept.set(`${service}/${user}`, value),
      delete: async (service, user) => kept.delete(`${service}/${user}`),
    } as SecretStore;
    const keys = new PosixKeyStore(store, 'settings-key-abc');
    expect(await keys.read()).toBeNull();
    const key = await keys.obtain();
    expect(key).toHaveLength(32);
    expect(await keys.obtain()).toEqual(key);
    expect(kept.has('zerog-agy/settings-key-abc')).toBe(true);
    kept.set('zerog-agy/settings-key-abc', 'c2hvcnQ=');
    await expect(keys.read()).rejects.toThrow(/damaged/);
  });

  it('reads the Windows key from what the PowerShell script prints', async () => {
    const key = randomBytes(32);
    const run = vi.fn(async (_script: string, input: unknown) => ((input as { op: string }).op === 'obtain' ? `{"key":"${key.toString('base64')}"}` : '{"key":null}'));
    const keys = new WindowsKeyStore('zerog-agy:settings-key:abc', run);
    expect(await keys.read()).toBeNull();
    expect(await keys.obtain()).toEqual(key);
    expect(run.mock.calls[1]![1]).toEqual({ op: 'obtain', target: 'zerog-agy:settings-key:abc' });
    // The key is made inside PowerShell: it is never in the input, the environment or the arguments.
    expect(JSON.stringify(run.mock.calls)).not.toContain(key.toString('base64'));
  });
});
