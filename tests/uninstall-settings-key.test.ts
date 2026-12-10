import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { forgetSettingsKeys, locations } from '../src/installer/lib.js';
import { folderTag } from '../src/server/settings-key.js';
import type { SecretStore } from '../src/server/vault-posix.js';

const silent = () => {};

describe('uninstall --remove-data: the settings key', () => {
  it('Windows: deletes the keys of the data folders being removed, and no other', async () => {
    const loc = locations({}, 'C:\\Users\\someone');
    const mine = `zerog-agy:settings-key:${folderTag(loc.sidecarData, 'win32')}`;
    const standalone = `zerog-agy:settings-key:${folderTag(join(loc.data, 'standalone', 'data'), 'win32')}`;
    const listing = [
      'Currently stored credentials:',
      '    Target: LegacyGeneric:target=gemini:antigravity',
      `    Target: LegacyGeneric:target=${mine}`,
      '    Target: LegacyGeneric:target=zerog-agy:settings-key:0123456789ab',
      '    Target: LegacyGeneric:target=zerog-agy:acct:0123456789ab',
    ].join('\r\n');
    const calls: string[][] = [];
    const run = async (args: string[]) => {
      calls.push(args);
      return args[0] === '/list' ? listing : 'ok';
    };
    expect(await forgetSettingsKeys({ loc, run, log: silent, platform: 'win32' })).toBe(1);
    // The standalone key is not in the listing, so only the installed copy's goes.
    expect(calls.slice(1)).toEqual([[`/delete:${mine}`]]);
    expect(calls.flat()).not.toContain(`/delete:${standalone}`);
  });

  it('macOS / Linux: deletes both keys from the keyring', async () => {
    const loc = locations({}, '/home/someone');
    const deleted: string[] = [];
    const store: SecretStore = {
      kind: 'secret-service',
      get: async () => null,
      set: async () => {},
      delete: async (service, user) => {
        deleted.push(`${service}/${user}`);
        return user.endsWith(folderTag(loc.sidecarData, 'linux'));
      },
    };
    expect(await forgetSettingsKeys({ loc, store, log: silent, platform: 'linux' })).toBe(1);
    expect(deleted).toEqual([`zerog-agy/settings-key-${folderTag(loc.sidecarData, 'linux')}`, `zerog-agy/settings-key-${folderTag(join(loc.data, 'standalone', 'data'), 'linux')}`]);
  });

  it('without a keyring there is nothing to delete', async () => {
    const loc = locations({}, '/home/someone');
    expect(await forgetSettingsKeys({ loc, store: null, log: silent, platform: 'linux' })).toBe(0);
  });
});
