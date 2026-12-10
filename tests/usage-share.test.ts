import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { aggregateUsage } from '../src/core/usage';
import { buildRequests, matchesFilters, usageFacets } from '../src/core/usage-requests';
import { createLogger } from '../src/server/logger';
import { SettingsStore } from '../src/server/store/settings';
import { checkShareFolder, SHARE_FOLDER, ShareError, UsageShare, type ShareSource } from '../src/server/usage-share';
import type { SessionSummary } from '../src/shared/api';
import type { GenerationRecord } from '../src/telemetry/generations';
import { session } from './helpers';

const tmp = (p: string) => mkdtempSync(join(tmpdir(), `zerog-share-${p}-`));
const quiet = createLogger('error', 10, { log() {}, info() {}, warn() {}, error() {}, debug() {} } as unknown as Console);
const NOW = new Date('2026-12-06T10:00:00Z');
const ACCOUNT = 'a1b2c3d4e5f6';

const rec = (sessionId: string, ordinal: number, o: Partial<GenerationRecord> = {}): GenerationRecord => ({
  sessionId,
  ordinal,
  stepIndex: ordinal * 2,
  time: new Date(NOW.getTime() - 3600_000 + ordinal * 1000).toISOString(),
  model: 'gemini-4-neon',
  input: 1000,
  cacheRead: 9000,
  output: 200,
  thinking: 50,
  contextUsed: 10_000,
  contextMax: 1_000_000,
  checkpointIndex: 0,
  retries: 0,
  ...o,
});

/** One simulated computer: its own data folder, settings and conversations. */
async function computer(name: string, sessions: SessionSummary[], records: GenerationRecord[], shareDir: string, extra: Record<string, unknown> = {}) {
  const dataDir = tmp(name);
  const settings = new SettingsStore(dataDir);
  await settings.load();
  await settings.update({ shareDir, shareDeviceName: name, ...extra });
  const source: ShareSource = {
    sessions: async () => sessions,
    records: async (list) => records.filter((r) => list.some((s) => s.id === r.sessionId)),
    accountAt: () => () => ACCOUNT,
  };
  return { share: new UsageShare({ dataDir, settings, source, log: quiet, now: () => NOW }), settings, sessions, records };
}

const A1 = '11111111-0000-4000-8000-00000000000a';
const B1 = '22222222-0000-4000-8000-00000000000b';

describe('shared usage folder', () => {
  it('refuses folders it cannot use', async () => {
    const file = join(tmp('f'), 'x.txt');
    writeFileSync(file, '');
    await expect(checkShareFolder('relative/path')).rejects.toMatchObject({ code: 'not_absolute' });
    await expect(checkShareFolder(join(tmp('m'), 'missing'))).rejects.toMatchObject({ code: 'not_found' });
    await expect(checkShareFolder(file)).rejects.toBeInstanceOf(ShareError);
    const ok = tmp('ok');
    expect(await checkShareFolder(ok)).toBe(join(ok, SHARE_FOLDER));
    expect(readdirSync(join(ok, SHARE_FOLDER))).toEqual([]); // the write check leaves nothing behind
  });

  it('writes only token numbers, folder names and account hashes — no titles unless asked', async () => {
    const dir = tmp('dir');
    const a = await computer('Laptop', [session({ id: A1, title: 'Secret plan', workspaces: ['C:\\Users\\me\\Work\\Orbit'] })], [rec(A1, 0), rec(A1, 1)], dir);
    await a.share.write();
    const [name] = readdirSync(join(dir, SHARE_FOLDER));
    const text = readFileSync(join(dir, SHARE_FOLDER, name!), 'utf8');
    const file = JSON.parse(text);
    expect(name).toBe(`${await a.share.deviceId()}.json`);
    expect(file.device).toMatchObject({ name: 'Laptop', id: await a.share.deviceId() });
    expect(file.sessions).toEqual([{ id: A1, workspace: 'Orbit', modifiedAt: expect.any(String) }]);
    expect(file.records).toHaveLength(2);
    expect(file.records[0]).toMatchObject({ sessionId: A1, input: 1000, account: ACCOUNT });
    expect(text).not.toContain('Secret plan');
    expect(text).not.toContain('Users');

    await a.settings.update({ shareTitles: true });
    await a.share.write();
    expect(readFileSync(join(dir, SHARE_FOLDER, name!), 'utf8')).toContain('Secret plan');
  });

  it("merges another computer's calls, tagged with its device, joining same-named project folders", async () => {
    const dir = tmp('dir');
    const a = await computer('Laptop', [session({ id: A1, workspaces: ['/home/me/Orbit'] })], [rec(A1, 0), rec(A1, 1)], dir);
    const b = await computer('Desk', [session({ id: B1, workspaces: ['D:\\Code\\Orbit'] })], [rec(B1, 0)], dir);
    await a.share.write();
    await b.share.write();

    const fromB = await b.share.remote(b.sessions);
    const aId = await a.share.deviceId();
    expect(fromB.names.get(aId)).toBe('Laptop');
    expect(fromB.records.map((r) => [r.sessionId, r.device, r.account])).toEqual([
      [A1, aId, ACCOUNT],
      [A1, aId, ACCOUNT],
    ]);
    // "Orbit" from the laptop joins this computer's D:\Code\Orbit.
    expect(fromB.sessions[0]!.workspaces).toEqual(['D:\\Code\\Orbit']);
    // B never reads its own file back.
    expect(fromB.records.some((r) => r.sessionId === B1)).toBe(false);

    const status = await b.share.status();
    expect(status.devices.map((d) => [d.name, d.local, d.records])).toEqual([
      ['Desk', true, 1],
      ['Laptop', false, 2],
    ]);
  });

  it("signs other computers' files, so a caller can tell when to read them again", async () => {
    const dir = tmp('dir');
    const a = await computer('Laptop', [session({ id: A1 })], [rec(A1, 0)], dir);
    const b = await computer('Desk', [session({ id: B1 })], [rec(B1, 0)], dir);
    await b.share.write();
    const none = await b.share.signature();
    // Its own file does not count.
    b.records.push(rec(B1, 1));
    await b.share.write();
    expect(await b.share.signature()).toBe(none);
    await a.share.write();
    const one = await b.share.signature();
    expect(one).not.toBe(none);
    expect(await b.share.signature()).toBe(one);
    a.records.push(rec(A1, 1));
    await new Promise((r) => setTimeout(r, 20));
    await a.share.write();
    expect(await b.share.signature()).not.toBe(one);
  });

  it('skips a conversation this computer also has, so nothing counts twice', async () => {
    const dir = tmp('dir');
    const a = await computer('Laptop', [session({ id: A1 })], [rec(A1, 0)], dir);
    const b = await computer('Desk', [session({ id: A1 })], [rec(A1, 0)], dir);
    await a.share.write();
    expect((await b.share.remote(b.sessions)).records).toEqual([]);
  });

  it('reports bad files without failing and never touches other devices on removal', async () => {
    const dir = tmp('dir');
    const a = await computer('Laptop', [session({ id: A1 })], [rec(A1, 0)], dir);
    await a.share.write();
    const sub = join(dir, SHARE_FOLDER);
    writeFileSync(join(sub, 'aaaaaaaaaaaa.json'), '{"format":"zerog-usage","version":1,"device":{"id":"aaaaaaaaaaaa"}}');
    writeFileSync(join(sub, 'bbbbbbbbbbbb.json'), '{"format":"zerog-usage","version":9}');
    writeFileSync(join(sub, 'cccccccccccc.json'), '{ half-synced');
    writeFileSync(join(sub, 'notes.txt'), 'ignored');
    mkdirSync(join(sub, 'dddddddddddd.json.d'));

    const b = await computer('Desk', [session({ id: B1 })], [rec(B1, 0)], dir);
    const others = await b.share.others();
    const byId = (x: [string, unknown], y: [string, unknown]) => x[0].localeCompare(y[0]);
    expect(others.devices.map((d): [string, unknown] => [d.id, d.problem]).sort(byId)).toEqual(
      (
        [
          ['aaaaaaaaaaaa', 'invalid'],
          ['bbbbbbbbbbbb', 'version'],
          ['cccccccccccc', 'unreadable'],
          [await a.share.deviceId(), undefined],
        ] as [string, unknown][]
      ).sort(byId),
    );
    expect(others.files).toHaveLength(1);

    await b.share.write();
    expect(await b.share.removeOwn()).toBe(true);
    expect(readdirSync(sub).sort()).toEqual(['aaaaaaaaaaaa.json', 'bbbbbbbbbbbb.json', 'cccccccccccc.json', `${await a.share.deviceId()}.json`, 'dddddddddddd.json.d', 'notes.txt'].sort());
  });

  it('keeps the same device id across restarts', async () => {
    const dir = tmp('dir');
    const a = await computer('Laptop', [], [], dir);
    const id = await a.share.deviceId();
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    const again = new UsageShare({ dataDir: (a.share as unknown as { o: { dataDir: string } }).o.dataDir, settings: a.settings, source: { sessions: async () => [], records: async () => [], accountAt: () => () => undefined }, log: quiet });
    expect(await again.deviceId()).toBe(id);
  });
});

describe('usage with devices', () => {
  const LOCAL = 'aaaaaaaaaaaa';
  const OTHER = 'bbbbbbbbbbbb';
  const sessions = new Map([
    [A1, session({ id: A1 })],
    [B1, session({ id: B1, status: 'remote' })],
  ]);
  const records = [rec(A1, 0), rec(A1, 1), rec(B1, 0, { device: OTHER, account: ACCOUNT })];
  const devices = { local: LOCAL, name: (id: string) => (id === LOCAL ? 'Desk' : 'Laptop') };

  it('tags rows, filters and counts by device', () => {
    const rows = buildRequests(records, sessions, { pricing: [], localDevice: LOCAL });
    expect(rows.map((r) => [r.device, r.remote ?? false])).toEqual([
      [LOCAL, false],
      [LOCAL, false],
      [OTHER, true],
    ]);
    expect(rows.find((r) => r.remote)!.account).toBe(ACCOUNT);
    expect(rows.filter((r) => matchesFilters(r, { device: OTHER }))).toHaveLength(1);
    const facets = usageFacets(rows, {}, () => undefined, devices);
    expect(facets.devices.map((d) => [d.label, d.calls])).toEqual([
      ['Desk', 2],
      ['Laptop', 1],
    ]);
    expect(facets.accounts.find((a) => a.key === ACCOUNT)!.label).toBe(`#${ACCOUNT.slice(0, 6)}`);
  });

  it('breaks the report down by device only while sharing is on', () => {
    const opts = { from: new Date(NOW.getTime() - 86_400_000), to: NOW, now: NOW, pricing: [], sessionsScanned: 2, sessionsFailed: 0 };
    expect(aggregateUsage(records, sessions, opts).byDevice).toBeUndefined();
    const report = aggregateUsage(records, sessions, { ...opts, devices });
    expect(report.localDevice).toBe(LOCAL);
    expect(report.byDevice!.map((d) => [d.label, d.calls])).toEqual([
      ['Desk', 2],
      ['Laptop', 1],
    ]);
    expect(report.totals.calls).toBe(3);
  });
});
