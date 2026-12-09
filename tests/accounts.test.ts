import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { HostAdapter } from '../src/host/adapter';
import { accountHealth, registerAccountRoutes } from '../src/server/account-routes';
import type { Handler } from '../src/server/http';
import { AccountBook, cleanText, maskEmail, quotaSnap } from '../src/server/store/accounts';
import { accountHash } from '../src/server/store/quota-history';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { Account, AccountEvent, AccountRecord, AccountsResponse, HostConnection, QuotaGroup } from '../src/shared/api';
import { accountNotices, eventText, planLabel } from '../ui/src/lib/accounts';
import { session } from './helpers';

const A: Account = { name: 'Alex Example', email: 'alex.example@gmail.com', planName: 'Pro', tierName: 'Google AI Pro', teamsTier: 'TEAMS_TIER_PRO' };
const B: Account = { name: 'Work', email: 'bo@corp.example', planName: 'Ultra' };
const quota = (remaining: number, reset = '2026-12-06T08:00:00Z'): QuotaGroup[] => [
  { name: 'Gemini', buckets: [{ id: '5h', label: '5h', window: '5h', remainingFraction: remaining, resetTime: reset }, { id: 'w', label: 'weekly', window: 'weekly', remainingFraction: 0.9 }] },
];
const T0 = Date.parse('2026-12-06T02:00:00Z');
const min = (n: number) => T0 + n * 60_000;

async function book() {
  const dir = mkdtempSync(join(tmpdir(), 'zerog-acct-'));
  const b = new AccountBook(dir);
  await b.load();
  return { b, dir };
}

describe('account book', () => {
  it('masks addresses and cleans the user’s own text', () => {
    expect(maskEmail('alex.example@Gmail.com')).toBe('al•••@gmail.com');
    expect(maskEmail('bo@corp.example')).toBe('b•••@corp.example');
    expect(maskEmail('Just A Name')).toBe('J•••');
    expect(cleanText('  work\u0007 account \n', 40)).toBe('work  account');
    expect(cleanText('   ', 40)).toBeUndefined();
    expect(quotaSnap(quota(0.3))).toEqual([
      {
        name: 'Gemini',
        remaining: 0.3,
        resetAt: '2026-12-06T08:00:00Z',
        windows: [
          { window: '5h', remaining: 0.3, resetAt: '2026-12-06T08:00:00Z' },
          { window: 'weekly', remaining: 0.9 },
        ],
      },
    ]);
    // A group with a 5-hour and a weekly window keeps both, the lowest standing for the group.
    const two = quotaSnap([
      {
        name: 'Gemini',
        buckets: [
          { id: 'a', label: '5h', window: '5h', remainingFraction: 0.71, resetTime: '2026-12-06T10:00:00Z' },
          { id: 'b', label: 'week', window: 'weekly', remainingFraction: 0.34, resetTime: '2026-12-11T00:00:00Z' },
        ],
      },
    ]);
    expect(two).toEqual([
      {
        name: 'Gemini',
        remaining: 0.34,
        resetAt: '2026-12-11T00:00:00Z',
        windows: [
          { window: '5h', remaining: 0.71, resetAt: '2026-12-06T10:00:00Z' },
          { window: 'weekly', remaining: 0.34, resetAt: '2026-12-11T00:00:00Z' },
        ],
      },
    ]);
  });

  it('records accounts and what happens to them, storing no name or address', async () => {
    const { b, dir } = await book();
    b.observe({ connected: true, account: A, auth: { valid: true, scopes: 9 }, quota: quota(0.5) }, min(0));
    b.observe({ connected: true, account: A, auth: { valid: true, scopes: 9 }, quota: quota(0) }, min(1));
    b.observe({ connected: true, account: A, auth: { valid: false, scopes: 0 }, quota: quota(0) }, min(2));
    b.observe({ connected: true, account: A, auth: { valid: true, scopes: 9 }, quota: quota(0.2) }, min(3));
    // Host down: says nothing about accounts.
    b.observe({ connected: false, account: null, auth: null, quota: null }, min(4));
    b.observe({ connected: true, account: B, auth: { valid: true, scopes: 9 }, quota: quota(1) }, min(5));
    b.observe({ connected: true, account: null, auth: null, quota: null }, min(6));
    b.observe({ connected: true, account: { ...A, planName: 'Ultra' }, auth: { valid: true, scopes: 9 }, quota: quota(1) }, min(7));
    const a = accountHash(A.email)!;
    const bo = accountHash(B.email)!;
    expect(
      b
        .history()
        .reverse()
        .map((e) => `${e.kind}${e.account === a ? ':A' : e.account === bo ? ':B' : ''}${e.detail ? `(${e.detail === a ? 'A' : e.detail})` : ''}`),
    ).toEqual(['first-seen:A', 'quota-empty:A(Gemini)', 'auth-lost:A', 'auth-restored:A', 'quota-back:A(Gemini)', 'first-seen:B', 'switched:B(A)', 'signed-out:B', 'signed-in:A', 'plan-changed:A(Pro)']);
    expect(b.activeId).toBe(a);
    const rec = b.list().find((r) => r.id === a)!;
    expect(rec).toMatchObject({ masked: 'al•••@gmail.com', plan: { name: 'Ultra', tier: 'Google AI Pro', teamsTier: 'TEAMS_TIER_PRO' }, days: ['2026-12-06'] });
    await b.flush();
    const raw = readFileSync(join(dir, 'accounts.json'), 'utf8');
    expect(raw).not.toContain('alex.example');
    expect(raw).not.toContain('Alex Example');
    expect(raw).not.toContain('bo@corp');
    // Reloads into the same state.
    const again = new AccountBook(dir);
    await again.load();
    expect(again.list().map((r) => r.id).sort()).toEqual([a, bo].sort());
    expect(again.activeId).toBe(a);
    expect(again.history().length).toBe(10);
  });

  it('keeps notes and groups, and forgets only accounts that are not signed in', async () => {
    const { b } = await book();
    b.observe({ connected: true, account: A, auth: null, quota: null }, min(0));
    b.observe({ connected: true, account: B, auth: null, quota: null }, min(1));
    const a = accountHash(A.email)!;
    const bo = accountHash(B.email)!;
    expect(b.update(a, { note: ' personal ', group: 'Home' })).toMatchObject({ note: 'personal', group: 'Home' });
    expect(b.groups()).toEqual(['Home']);
    expect(b.update(a, { group: null })!.group).toBeUndefined();
    expect(b.update('000000000000', { note: 'x' })).toBeNull();
    expect(b.forget(bo)).toBe(false); // signed in now
    b.observe({ connected: true, account: A, auth: null, quota: null }, min(2));
    expect(b.forget(bo)).toBe(true);
    expect(b.list().map((r) => r.id)).toEqual([a]);
    expect(b.history().some((e) => e.account === bo || e.detail === bo)).toBe(false);
  });
});

function fakeAdapter(o: { connected?: boolean; account?: Account | null | 'fail'; auth?: { valid: boolean; scopes: number } | 'fail'; quota?: QuotaGroup[] | 'fail'; models?: number } = {}): HostAdapter {
  const conn: HostConnection = { connected: o.connected ?? true, source: 'daemon-file', lsVersion: '2.38.0', checkedAt: '', ...(o.connected === false ? { error: 'not-found' as const } : {}) };
  const val = <T>(v: T | 'fail' | undefined, d: T) => (v === 'fail' ? Promise.reject(new Error('boom')) : Promise.resolve(v === undefined ? d : v));
  return {
    connection: async () => conn,
    authStatus: () => val(o.auth, { valid: true, scopes: 9 }),
    account: () => val(o.account, A),
    quota: () => val(o.quota, quota(0.8)),
    models: async () => Array.from({ length: o.models ?? 3 }, (_, i) => ({ id: `m${i}` })),
  } as unknown as HostAdapter;
}

describe('account health', () => {
  const ids = (h: Awaited<ReturnType<typeof accountHealth>>) => Object.fromEntries(h.checks.map((c) => [c.id, c.status]));

  it('passes when everything answers', async () => {
    expect(ids(await accountHealth(fakeAdapter(), 0.2))).toEqual({ host: 'ok', auth: 'ok', scopes: 'ok', plan: 'ok', quota: 'ok', quotaLevel: 'ok', models: 'ok' });
  });

  it('says what is wrong without guessing', async () => {
    expect(ids(await accountHealth(fakeAdapter({ connected: false }), 0.2))).toEqual({ host: 'bad', auth: 'skip', scopes: 'skip', plan: 'skip', quota: 'skip', quotaLevel: 'skip', models: 'skip' });
    const h = await accountHealth(fakeAdapter({ auth: { valid: false, scopes: 0 }, account: null, quota: quota(0), models: 0 }), 0.2);
    expect(ids(h)).toEqual({ host: 'ok', auth: 'bad', scopes: 'warn', plan: 'bad', quota: 'ok', quotaLevel: 'bad', models: 'warn' });
    expect(h.checks.find((c) => c.id === 'quotaLevel')!.params).toMatchObject({ group: 'Gemini', pct: 0, reset: '2026-12-06T08:00:00Z' });
    expect(ids(await accountHealth(fakeAdapter({ auth: 'fail', quota: 'fail', account: 'fail' }), 0.2))).toMatchObject({ auth: 'warn', scopes: 'skip', plan: 'warn', quota: 'bad', quotaLevel: 'skip' });
    expect(ids(await accountHealth(fakeAdapter({ quota: quota(0.1) }), 0.2)).quotaLevel).toBe('warn');
  });
});

describe('account routes', () => {
  async function setup() {
    const { b } = await book();
    const routes = new Map<string, Handler>();
    const adapter = fakeAdapter();
    registerAccountRoutes(routes, {
      adapter,
      accounts: b,
      host: async () => {
        b.observe({ connected: true, account: A, auth: { valid: true, scopes: 9 }, quota: quota(0.8) });
        return { connection: await adapter.connection(), account: A, auth: { valid: true, scopes: 9 }, quota: quota(0.8), models: [], sidecars: [], fetchedAt: '' };
      },
      sessions: async () => [session({ running: true }), session({ id: '22222222-2222-4333-8444-555555555555' })],
      settings: () => DEFAULT_SETTINGS,
    });
    const call = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
      try {
        const r = (await routes.get(`${method} ${path}`)!({ url: new URL(`http://x${path}`), method, body: async () => body })) as { data: unknown; status: number };
        return { status: r.status, data: r.data as Record<string, unknown> };
      } catch (e) {
        return { status: (e as { status: number }).status, data: { code: (e as { code: string }).code } };
      }
    };
    return { b, call };
  }

  it('lists the signed-in account first, without its address', async () => {
    const { call } = await setup();
    const r = (await call('GET', '/api/accounts')).data as unknown as AccountsResponse;
    expect(r.current).toMatchObject({ id: accountHash(A.email), name: 'Alex Example', auth: { valid: true } });
    expect(JSON.stringify(r)).not.toContain('alex.example@');
    expect(r.accounts[0]!.masked).toBe('al•••@gmail.com');
  });

  it('checks ids and asks for confirmation before forgetting', async () => {
    const { call } = await setup();
    await call('GET', '/api/accounts');
    const id = accountHash(A.email)!;
    expect((await call('POST', '/api/accounts/meta', { id: 'nope', note: 'x' })).status).toBe(400);
    expect((await call('POST', '/api/accounts/meta', { id, note: 42 })).status).toBe(400);
    expect((await call('POST', '/api/accounts/meta', { id, note: 'mine' })).data).toMatchObject({ note: 'mine' });
    expect((await call('POST', '/api/accounts/forget', { id })).data).toEqual({ code: 'confirm_required' });
    expect((await call('POST', '/api/accounts/forget', { id, confirm: true })).data).toEqual({ code: 'active_account' });
    expect((await call('GET', '/api/accounts/switch-check')).data).toMatchObject({ running: 1, hostConnected: true, tasks: [{ title: expect.any(String) }] });
  });

  it('offers no one-click switching without the Windows Credential Manager', async () => {
    const { call } = await setup();
    const r = (await call('GET', '/api/accounts')).data as unknown as AccountsResponse;
    expect(r.vault).toEqual({ supported: false, saved: [], backup: false });
    expect(r.switchJob).toBeNull();
    const id = accountHash(A.email)!;
    expect((await call('POST', '/api/accounts/save', { id })).data).toEqual({ code: 'confirm_required' });
    expect((await call('POST', '/api/accounts/save', { id, confirm: true })).data).toEqual({ code: 'unsupported' });
    expect((await call('POST', '/api/accounts/switch', { to: id, confirm: true })).data).toEqual({ code: 'unsupported' });
  });
});

describe('account notices in the panel', () => {
  const ev = (kind: AccountEvent['kind'], at: string, account = 'aaaaaaaaaaaa', detail?: string): AccountEvent => ({ kind, at, account, ...(detail ? { detail } : {}) });
  const now = Date.parse('2026-12-06T12:00:00Z');

  it('reports only news since the last look, never on the first one', () => {
    const events = [ev('auth-lost', '2026-12-06T11:00:00Z'), ev('quota-empty', '2026-12-06T10:30:00Z', undefined, 'Gemini'), ev('first-seen', '2026-12-06T10:00:00Z'), ev('switched', '2026-12-04T10:00:00Z')];
    expect(accountNotices(events, null, now)).toEqual([]);
    // Quota has its own watcher, a first sighting is not news, and two days back is too old.
    expect(accountNotices(events, '2026-01-01T00:00:00Z', now).map((e) => e.kind)).toEqual(['auth-lost']);
    expect(accountNotices(events, '2026-12-06T11:00:00Z', now)).toEqual([]);
    const many = ['signed-out', 'signed-in', 'plan-changed', 'auth-lost', 'auth-restored'].map((k, i) => ev(k as AccountEvent['kind'], `2026-12-06T11:0${i}:00Z`));
    expect(accountNotices(many, '2026-12-06T00:00:00Z', now).map((e) => e.kind)).toEqual(['plan-changed', 'auth-lost', 'auth-restored']);
  });

  it('names accounts by note or masked address, and says when one is gone', () => {
    const rec = (id: string, extra: Partial<AccountRecord> = {}): AccountRecord => ({ id, masked: `${id.slice(0, 2)}•••@gmail.com`, firstSeen: '', lastSeen: '', days: [], ...extra });
    const byId = new Map([rec('aaaaaaaaaaaa', { note: '个人', plan: { name: 'Ultra', tier: 'ultra' } }), rec('bbbbbbbbbbbb')].map((r) => [r.id, r]));
    // Fills accounts.noteAndAddress as the English dictionary does; any other key shows with its parameters.
    const t = ((k: string, p?: Record<string, unknown>) => (k === 'accounts.noteAndAddress' ? `${p!.note} (${p!.address})` : `${k}${p ? JSON.stringify(p) : ''}`)) as unknown as Parameters<typeof eventText>[2];
    expect(eventText(ev('switched', '', 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'), byId, t)).toBe('accounts.e_switched{"account":"个人 (aa•••@gmail.com)","from":"bb•••@gmail.com"}');
    expect(eventText(ev('plan-changed', '', 'aaaaaaaaaaaa', 'Pro'), byId, t)).toBe('accounts.e_planChanged{"account":"个人 (aa•••@gmail.com)","from":"Pro","to":"Ultra"}');
    expect(eventText(ev('signed-out', '', 'cccccccccccc'), byId, t)).toBe('accounts.e_signedOut{"account":"accounts.removedAccount"}');
    expect(planLabel({ name: 'Pro', tier: 'Google AI Pro' })).toBe('Pro · Google AI Pro');
    expect(planLabel({ teamsTier: 'TEAMS_TIER_PRO' })).toBe('PRO');
    expect(planLabel(undefined)).toBeNull();
  });
});
