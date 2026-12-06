import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverLanguageServer } from '../src/host/discovery';

function appData() {
  const dir = mkdtempSync(join(tmpdir(), 'orbitx-disc-'));
  mkdirSync(join(dir, 'daemon'));
  return dir;
}

function hub(dir: string, name: string, body: object, ageSec: number) {
  const file = join(dir, 'daemon', name);
  writeFileSync(file, JSON.stringify(body));
  const t = Date.now() / 1000 - ageSec;
  utimesSync(file, t, t);
}

describe('discoverLanguageServer', () => {
  it('prefers the sidecar environment the host injects', () => {
    const ep = discoverLanguageServer(appData(), { ANTIGRAVITY_LS_ADDRESS: 'http://127.0.0.1:5000', ANTIGRAVITY_CSRF_TOKEN: 'csrf-token-1' });
    expect(ep).toEqual({ address: '127.0.0.1:5000', csrfToken: 'csrf-token-1', source: 'sidecar-env' });
  });

  it('picks the newest hub file whose process is alive', () => {
    const dir = appData();
    hub(dir, 'hub_1.json', { pid: 10, httpPort: 6001, csrfToken: 'aaaaaaaaaa', lsVersion: '1.0' }, 10);
    hub(dir, 'hub_2.json', { pid: 20, httpPort: 6002, csrfToken: 'bbbbbbbbbb', lsVersion: '2.0' }, 1);
    const ep = discoverLanguageServer(dir, {}, (pid) => pid === 10);
    expect(ep).toMatchObject({ address: '127.0.0.1:6001', source: 'daemon-file', lsVersion: '1.0', pid: 10 });
  });

  it('skips malformed and stale files and returns null when nothing is alive', () => {
    const dir = appData();
    writeFileSync(join(dir, 'daemon', 'hub_3.json'), '{"pid": "x"');
    hub(dir, 'hub_4.json', { pid: 40, httpPort: 6004, csrfToken: 'cccccccccc' }, 1);
    hub(dir, 'other.json', { pid: 50, httpPort: 6005, csrfToken: 'dddddddddd' }, 0);
    expect(discoverLanguageServer(dir, {}, () => false)).toBeNull();
  });

  it('returns null when the daemon folder does not exist', () => {
    expect(discoverLanguageServer(join(tmpdir(), 'orbitx-missing-dir'), {})).toBeNull();
  });
});
