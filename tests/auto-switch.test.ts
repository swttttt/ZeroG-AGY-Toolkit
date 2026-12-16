import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AutoSwitch, groupLeft, pickAccount } from '../src/server/auto-switch';
import { createLogger } from '../src/server/logger';
import { AccountBook } from '../src/server/store/accounts';
import { accountHash } from '../src/server/store/quota-history';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { Account, AccountRecord, QuotaGroup, Settings, SystemNotice } from '../src/shared/api';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const NOW = Date.parse('2026-12-07T10:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

const rec = (id: string, groups: { name: string; remaining: number; resetAt?: string }[], at = iso(NOW - 60_000), extra: Partial<AccountRecord> = {}): AccountRecord => ({
  id,
  masked: `${id}•••@x`,
  firstSeen: at,
  lastSeen: at,
  days: [],
  quota: { at, groups },
  ...extra,
});

describe('picking an account', () => {
  it('counts a window whose reset has passed as full', () => {
    const r = rec('a', [{ name: 'G', remaining: 0.05, resetAt: iso(NOW - 1000) }]);
    expect(groupLeft(r, 'G', NOW)).toBe(1);
    expect(groupLeft(r, 'Other', NOW)).toBeNull();
  });

  it('suggests the saved account with the most left in the low groups', () => {
    const active = rec('a', [
      { name: 'Claude', remaining: 0.05 },
      { name: 'Gemini', remaining: 0.9 },
    ]);
    const others = [rec('b', [{ name: 'Claude', remaining: 0.5 }]), rec('c', [{ name: 'Claude', remaining: 0.8 }]), rec('d', [{ name: 'Gemini', remaining: 1 }])];
    const s = pickAccount(active, others, 0.1, NOW)!;
    expect(s).toMatchObject({ from: 'a', to: 'c', groups: ['Claude'], remaining: 0.05, candidateRemaining: 0.8 });
  });

  it('wants a clear margin, skips dead sign-ins and too-old readings', () => {
    const active = rec('a', [{ name: 'G', remaining: 0.1 }]);
    expect(pickAccount(active, [rec('b', [{ name: 'G', remaining: 0.25 }])], 0.1, NOW)).toBeNull();
    const dead = rec('b', [{ name: 'G', remaining: 0.9 }], iso(NOW - 3_600_000), { refreshError: { at: iso(NOW - 60_000), code: 'invalid-grant' } });
    expect(pickAccount(active, [dead], 0.1, NOW)).toBeNull();
    expect(pickAccount(active, [{ ...dead, refreshError: { at: iso(NOW), code: 'identity-mismatch' } }], 0.1, NOW)).toBeNull();
    const old = rec('b', [{ name: 'G', remaining: 0.9 }], iso(NOW - 48 * 3_600_000));
    expect(pickAccount(active, [old], 0.1, NOW)).not.toBeNull();
    expect(pickAccount(active, [old], 0.1, NOW, 24 * 3_600_000)).toBeNull();
    // Not low: nothing to suggest.
    expect(pickAccount(rec('a', [{ name: 'G', remaining: 0.5 }]), [rec('b', [{ name: 'G', remaining: 1 }])], 0.1, NOW)).toBeNull();
  });
});

describe('automatic switching', () => {
  const ALICE: Account = { name: 'Alice', email: 'alice@example.com' };
  const BOB: Account = { name: 'Bob', email: 'bob@example.com' };
  const A = accountHash(ALICE.email)!;
  const B = accountHash(BOB.email)!;
  const q = (remaining: number): QuotaGroup[] => [{ name: 'Gemini', buckets: [{ id: 'g', label: '5h', window: '5h', remainingFraction: remaining }] }];

  async function setup(mode: Settings['accountAutoSwitch']['mode'], running = 0) {
    const accounts = new AccountBook(mkdtempSync(join(tmpdir(), 'zerog-auto-')));
    await accounts.load();
    let clock = NOW;
    accounts.observe({ connected: true, account: BOB, auth: null, quota: q(0.9) }, clock - 3_600_000);
    accounts.observe({ connected: true, account: ALICE, auth: null, quota: q(0.05) }, clock);
    const started: string[] = [];
    const notices: SystemNotice[] = [];
    const settings: Settings = { ...DEFAULT_SETTINGS, accountAutoSwitch: { mode, threshold: 0.1 } };
    const auto = new AutoSwitch({
      accounts,
      settings: () => settings,
      saved: async () => [A, B],
      running: async () => running,
      start: async (to) => void started.push(to),
      notify: async (n) => void notices.push(n),
      log: quiet,
      now: () => clock,
    });
    return { auto, started, notices, tick: (ms: number) => (clock += ms) };
  }

  it('suggests once per low spell', async () => {
    const { auto, started, notices } = await setup('suggest');
    expect((await auto.check())?.to).toBe(B);
    expect(await auto.check()).not.toBeNull();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ kind: 'account-suggest', group: 'Gemini', remaining: 0.05 });
    expect(started).toEqual([]);
    auto.dismiss();
    expect(auto.suggestion()).toBeNull();
  });

  it('switches by itself only while nothing runs, and not again within half an hour', async () => {
    const busy = await setup('auto', 2);
    await busy.auto.check();
    expect(busy.started).toEqual([]);
    expect(busy.notices).toHaveLength(1);

    const idle = await setup('auto');
    await idle.auto.check();
    expect(idle.started).toEqual([B]);
    idle.tick(10 * 60_000);
    await idle.auto.check();
    expect(idle.started).toEqual([B]);
  });

  it('does nothing when turned off', async () => {
    const { auto, started, notices } = await setup('off');
    expect(await auto.check()).toBeNull();
    expect(started).toEqual([]);
    expect(notices).toEqual([]);
  });
});
