import type { HostAdapter } from '../host/adapter.js';
import type { AccountHealth, AccountHealthCheck, AccountsResponse, AccountSwitchCheck, AccountVaultInfo, AgyInfo, AuthStatus, HostGate, HostSnapshot, SessionSummary, Settings } from '../shared/api.js';
import type { AgyQuota } from './agy-quota.js';
import type { AccountSwitcher } from './account-switch.js';
import type { AutoSwitch } from './auto-switch.js';
import type { AccountVault } from './account-vault.js';
import { HttpError, type Handler, type Reply } from './http.js';
import { accountId, type AccountBook } from './store/accounts.js';

export interface AccountRouteDeps {
  adapter: HostAdapter;
  accounts: AccountBook;
  /** The shared, briefly cached host reading (it also feeds the account book). */
  host: () => Promise<HostSnapshot>;
  sessions: () => Promise<SessionSummary[]>;
  settings: () => Settings;
  /** One-click switching; absent where it is not offered. */
  vault?: AccountVault;
  switcher?: AccountSwitcher;
  /** Saved accounts' quota through Antigravity's CLI. */
  agy?: AgyQuota;
  /** Low-quota suggestions and automatic switching. */
  auto?: AutoSwitch;
  /** Whether the running Antigravity version is cleared for switching. */
  gate?: () => Promise<HostGate>;
}

const json = (data: unknown, status = 200): Reply => ({ kind: 'json', data, status });
const ID = /^[0-9a-f]{12}$/;

/** Checks run against fresh host answers; each says only what was actually observed. */
export async function accountHealth(adapter: HostAdapter, lowAt: number): Promise<AccountHealth> {
  const checks: AccountHealthCheck[] = [];
  const connection = await adapter.connection();
  checks.push(connection.connected ? { id: 'host', status: 'ok', params: { version: connection.lsVersion ?? '' } } : { id: 'host', status: 'bad', params: { error: connection.error ?? '' } });
  if (!connection.connected) {
    for (const id of ['auth', 'scopes', 'plan', 'quota', 'quotaLevel', 'models'] as const) checks.push({ id, status: 'skip' });
    return { at: new Date().toISOString(), checks };
  }
  const [auth, account, quota, models] = await Promise.all([
    adapter.authStatus().catch(() => null),
    adapter.account().catch(() => undefined),
    adapter.quota().catch(() => null),
    adapter.models().catch(() => null),
  ]);
  if (!auth) checks.push({ id: 'auth', status: 'warn', params: { reason: 'unavailable' } }, { id: 'scopes', status: 'skip' });
  else {
    checks.push({ id: 'auth', status: auth.valid ? 'ok' : 'bad' });
    checks.push({ id: 'scopes', status: auth.scopes > 0 ? 'ok' : 'warn', params: { n: auth.scopes } });
  }
  if (account === undefined) checks.push({ id: 'plan', status: 'warn', params: { reason: 'unavailable' } });
  else if (!account) checks.push({ id: 'plan', status: 'bad', params: { reason: 'signedOut' } });
  else {
    const plan = account.planName ?? account.tierName ?? account.teamsTier;
    checks.push(plan ? { id: 'plan', status: 'ok', params: { plan } } : { id: 'plan', status: 'warn', params: { reason: 'unknown' } });
  }
  if (quota === null) checks.push({ id: 'quota', status: 'bad', params: { reason: 'unavailable' } }, { id: 'quotaLevel', status: 'skip' });
  else if (!quota.length) checks.push({ id: 'quota', status: 'warn', params: { reason: 'empty' } }, { id: 'quotaLevel', status: 'skip' });
  else {
    checks.push({ id: 'quota', status: 'ok', params: { n: quota.length } });
    let low: { group: string; remaining: number; reset?: string } | null = null;
    for (const g of quota) for (const b of g.buckets) if (!low || b.remainingFraction < low.remaining) low = { group: g.name, remaining: b.remainingFraction, reset: b.resetTime };
    if (!low) checks.push({ id: 'quotaLevel', status: 'skip' });
    else {
      const status = low.remaining <= 0 ? 'bad' : low.remaining <= lowAt ? 'warn' : 'ok';
      checks.push({ id: 'quotaLevel', status, params: { group: low.group, pct: Math.round(low.remaining * 100), ...(low.reset ? { reset: low.reset } : {}) } });
    }
  }
  checks.push(models === null ? { id: 'models', status: 'warn', params: { reason: 'unavailable' } } : { id: 'models', status: models.length ? 'ok' : 'warn', params: { n: models.length } });
  return { at: new Date().toISOString(), checks };
}

/** What the account routes give the server's own timers (the tray). */
export interface AccountRoutesHandle {
  /** The body of GET /api/accounts. */
  body: () => Promise<AccountsResponse>;
}

export function registerAccountRoutes(routes: Map<string, Handler>, deps: AccountRouteDeps): AccountRoutesHandle {
  const { adapter, accounts, vault, switcher } = deps;

  async function vaultInfo(): Promise<AccountVaultInfo> {
    if (!vault?.supported) return { supported: false, saved: [], backup: false };
    try {
      return { supported: true, kind: vault.kind, ...(await vault.list()) };
    } catch (error) {
      return { supported: true, kind: vault.kind, saved: [], backup: false, error: (error as Error).message.slice(0, 200) };
    }
  }
  async function agyInfo(): Promise<AgyInfo> {
    if (!deps.agy) return { found: false, version: null, supported: false, running: null };
    const s = await deps.agy.status().catch(() => null);
    const last = deps.agy.lastRunAt;
    return { found: !!s?.bin, version: s?.version ?? null, supported: !!s?.supported, running: s?.running ?? null, ...(last ? { lastRunAt: last } : {}) };
  }
  const confirmed = (input: { confirm?: unknown } | undefined, what: string) => {
    if (input?.confirm !== true) throw new HttpError(400, `${what} needs confirm: true`, 'confirm_required');
  };
  const needVault = (): AccountVault => {
    if (!vault?.supported) throw new HttpError(501, 'saved sign-ins need the Windows Credential Manager, the macOS Keychain or a Linux keyring', 'unsupported');
    return vault;
  };

  const accountsBody = async (): Promise<AccountsResponse> => {
    const snap = await deps.host();
    const a = snap.account;
    const id = a ? accountId(a) : undefined;
    const body: AccountsResponse = {
      hostConnected: snap.connection.connected,
      current:
        a && id
          ? { id, name: a.name, ...(a.avatarDataUrl ? { avatarDataUrl: a.avatarDataUrl } : {}), ...(a.features ? { features: a.features } : {}), auth: (snap.auth ?? null) as AuthStatus | null }
          : null,
      accounts: [...accounts.list()].sort((x, y) => (x.id === id ? -1 : y.id === id ? 1 : y.lastSeen.localeCompare(x.lastSeen))),
      events: accounts.history(100),
      groups: accounts.groups(),
      vault: await vaultInfo(),
      switchJob: switcher ? await switcher.status().catch(() => null) : null,
      suggestion: deps.auto?.suggestion() ?? null,
      agy: await agyInfo(),
    };
    return body;
  };
  routes.set('GET /api/accounts', async () => json(await accountsBody()));

  // Keeps the signed-in account's sign-in for one-click switching (the user asked for it).
  routes.set('POST /api/accounts/save', async ({ body }) => {
    const input = (await body()) as { id?: unknown; confirm?: unknown } | undefined;
    if (typeof input?.id !== 'string' || !ID.test(input.id)) throw new HttpError(400, 'id must be an account id', 'bad_param');
    confirmed(input, 'saving a sign-in');
    const v = needVault();
    const snap = await deps.host();
    const current = snap.account ? accountId(snap.account) : undefined;
    if (input.id !== current) throw new HttpError(409, 'only the signed-in account can be saved', 'not_current');
    const result = await v.save(input.id);
    if (result !== 'saved') throw new HttpError(409, `the sign-in could not be saved (${result})`, result.replace('-', '_'));
    return json({ ok: true });
  });

  routes.set('POST /api/accounts/unsave', async ({ body }) => {
    const input = (await body()) as { id?: unknown; confirm?: unknown } | undefined;
    if (typeof input?.id !== 'string' || !ID.test(input.id)) throw new HttpError(400, 'id must be an account id', 'bad_param');
    confirmed(input, 'removing a saved sign-in');
    return json({ ok: await needVault().forget(input.id) });
  });

  routes.set('GET /api/accounts/switch', async () => json({ job: switcher ? await switcher.status() : null }));

  // Closes Antigravity, puts the chosen sign-in in place and starts it again.
  routes.set('POST /api/accounts/switch', async ({ body }) => {
    const input = (await body()) as { to?: unknown; mode?: unknown; confirm?: unknown; force?: unknown; allowHost?: unknown } | undefined;
    confirmed(input, 'switching accounts');
    needVault();
    if (!switcher) throw new HttpError(501, 'switching is not available here', 'unsupported');
    const mode = input?.mode === 'add' ? 'add' : input?.mode === 'restore' ? 'restore' : 'switch';
    const job = await switcher.start({ mode, ...(typeof input?.to === 'string' ? { to: input.to } : {}), force: input?.force === true, allowHost: input?.allowHost === true });
    return json({ job }, 202);
  });

  routes.set('POST /api/accounts/meta', async ({ body }) => {
    const input = (await body()) as { id?: unknown; note?: unknown; group?: unknown; proxy?: unknown } | undefined;
    if (typeof input?.id !== 'string' || !ID.test(input.id)) throw new HttpError(400, 'id must be an account id', 'bad_param');
    const text = (v: unknown, name: string) => {
      if (v === undefined || v === null) return v;
      if (typeof v !== 'string') throw new HttpError(400, `${name} must be text`, 'bad_param');
      return v;
    };
    let rec;
    try {
      rec = accounts.update(input.id, { note: text(input.note, 'note'), group: text(input.group, 'group'), proxy: text(input.proxy, 'proxy') });
    } catch (error) {
      if ((error as Error).message === 'bad proxy') throw new HttpError(400, 'proxy must be http://, https://, socks5:// or socks5h:// host:port, without a user name or password', 'bad_proxy');
      throw error;
    }
    if (!rec) throw new HttpError(404, 'no such account', 'not_found');
    return json(rec);
  });

  routes.set('POST /api/accounts/forget', async ({ body }) => {
    const input = (await body()) as { id?: unknown; confirm?: unknown } | undefined;
    if (typeof input?.id !== 'string' || !ID.test(input.id)) throw new HttpError(400, 'id must be an account id', 'bad_param');
    if (input.confirm !== true) throw new HttpError(400, 'forgetting an account needs confirm: true', 'confirm_required');
    if (input.id === accounts.activeId) throw new HttpError(409, 'the signed-in account cannot be forgotten', 'active_account');
    if (!accounts.forget(input.id)) throw new HttpError(404, 'no such account', 'not_found');
    // Forgetting an account also drops its saved sign-in.
    if (vault?.supported) await vault.forget(input.id).catch(() => false);
    return json({ ok: true });
  });

  // Reads saved accounts' quota through agy, now (the user pressed refresh): one account, or all of them.
  routes.set('POST /api/accounts/refresh-quota', async ({ body }) => {
    const input = (await body()) as { id?: unknown } | undefined;
    needVault();
    if (!deps.agy) throw new HttpError(501, "reading other accounts needs Antigravity's CLI (agy)", 'unsupported');
    if (input?.id !== undefined) {
      if (typeof input.id !== 'string' || !ID.test(input.id)) throw new HttpError(400, 'id must be an account id', 'bad_param');
      if (input.id === accounts.activeId) throw new HttpError(409, 'the signed-in account is read from Antigravity', 'active_account');
      const r = await deps.agy.refresh(input.id);
      void deps.auto?.check();
      return json(r.ok ? { ok: true } : { ok: false, code: r.code });
    }
    const n = await deps.agy.refreshAll(accounts.activeId);
    void deps.auto?.check();
    return json({ ok: true, read: n });
  });

  routes.set('POST /api/accounts/suggestion/dismiss', async () => {
    deps.auto?.dismiss();
    return json({ ok: true });
  });

  routes.set('GET /api/accounts/health', async () => json(await accountHealth(adapter, deps.settings().quotaAlerts.lowAt)));

  // What switching would interrupt. The switch itself happens in Antigravity's own sign-in.
  routes.set('GET /api/accounts/switch-check', async () => {
    const connected = (await adapter.connection()).connected;
    const list = connected ? (await deps.sessions().catch(() => [])).filter((s) => s.running) : [];
    const host = deps.gate ? await deps.gate().catch(() => undefined) : undefined;
    const body: AccountSwitchCheck = { running: list.length, hostConnected: connected, tasks: list.slice(0, 8).map((s) => ({ id: s.id, title: s.title || s.id.slice(0, 8) })), ...(host ? { host } : {}) };
    return json(body);
  });
  return { body: accountsBody };
}
