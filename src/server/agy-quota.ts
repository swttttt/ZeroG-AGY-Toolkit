import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { killProcessTree, treeSpawnOptions } from '../platform/process-tree.js';
import type { QuotaGroup } from '../shared/api.js';
import type { AccountVault } from './account-vault.js';
import type { Logger } from './logger.js';
import type { AccountBook } from './store/accounts.js';
import { accountHash } from './store/quota-history.js';

/**
 * Read saved accounts with Antigravity's bundled language server first. The optional fallback
 * is agy ≥ 1.5.22 (`agy usage --json`). Each runs in a private, temporary home that holds only that
 * account's saved sign-in, so the request is made by Antigravity's own client exactly as when you
 * run it yourself. ZeroG holds no OAuth secret and calls no Google service. When either renews the
 * tokens, the saved sign-in keeps the new ones. The temporary home is deleted afterwards.
 *
 * A reading only counts when agy's log shows it used that profile and signed in as that account:
 * otherwise (an agy that read the system keyring instead) it would report the signed-in account.
 */

export const MIN_AGY: readonly [number, number, number] = [1, 5, 22];
const OUTPUT_LIMIT = 256 * 1024;

export type AgyCode =
  | 'cli-missing'
  | 'cli-outdated'
  | 'cli-version'
  | 'not-saved'
  | 'auth-required'
  | 'invalid-grant'
  | 'verification-required'
  | 'subscription-required'
  | 'region'
  | 'identity-mismatch'
  | 'timeout'
  | 'bad-response'
  | 'failed'
  | 'busy';

export class AgyError extends Error {
  constructor(readonly code: AgyCode) {
    super(code);
  }
}

/** Where agy is: ZEROG_AGY_BIN, its installer's folder, or PATH. */
export function findAgy(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir(), exists: (p: string) => boolean = existsSync): string | null {
  if (env.ZEROG_AGY_BIN && exists(env.ZEROG_AGY_BIN)) return env.ZEROG_AGY_BIN;
  const win = platform === 'win32';
  const guesses = win ? (env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')] : []) : [join(home, '.local', 'bin', 'agy')];
  for (const g of guesses) if (exists(g)) return g;
  const name = win ? 'agy.exe' : 'agy';
  for (const dir of (env.PATH ?? env.Path ?? '').split(win ? ';' : ':')) {
    if (!dir) continue;
    const p = join(dir, name);
    if (exists(p)) return p;
  }
  return null;
}

export function parseAgyVersion(text: string): [number, number, number] | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export const versionOk = (v: readonly number[]): boolean => {
  for (let i = 0; i < 3; i++) if (v[i] !== MIN_AGY[i]) return v[i]! > MIN_AGY[i]!;
  return true;
};

const REGION = 'is not currently available in your location';

/** What a failed agy call means, from its JSON error and its error output (never stored as text). */
export function classifyAgy(stdout: string, stderr: string): AgyCode {
  let error = '';
  try {
    error = String((JSON.parse(stdout) as { error?: unknown }).error ?? '');
  } catch {
    error = '';
  }
  const m = `${error}\n${stderr}`.toLowerCase();
  if (m.includes('invalid_grant')) return 'invalid-grant';
  if (m.includes('validation_required') || m.includes('verify your account')) return 'verification-required';
  if (m.includes('subscription_required') || m.includes('subscription required')) return 'subscription-required';
  if (m.includes(REGION)) return 'region';
  if (m.includes('authentication required') || m.includes('not authenticated') || m.includes('not logged into antigravity')) return 'auth-required';
  return 'failed';
}

interface UsageOut {
  status?: string;
  command?: { name?: string; data?: { groups?: { name?: string; description?: string; buckets?: { id?: string; name?: string; window?: string; remaining_fraction?: number; reset_time?: string; disabled?: boolean }[] }[] } };
}

/** `agy usage --json` → ZeroG's quota groups (the same shape Antigravity's language server reports). */
export function parseAgyUsage(stdout: string): QuotaGroup[] {
  let o: UsageOut;
  try {
    o = JSON.parse(stdout) as UsageOut;
  } catch {
    throw new AgyError('bad-response');
  }
  if (o.status !== 'SUCCESS' || (o.command?.name ?? '').replace(/^\//, '') !== 'usage') throw new AgyError('bad-response');
  const groups: QuotaGroup[] = [];
  for (const g of o.command?.data?.groups ?? []) {
    const buckets = (g.buckets ?? []).flatMap((b) => {
      const f = b.remaining_fraction;
      if (b.disabled || !b.id?.trim() || typeof f !== 'number' || !(f >= 0 && f <= 1)) return [];
      return [{ id: b.id, label: b.name || b.id, window: b.window ?? '', remainingFraction: f, ...(b.reset_time ? { resetTime: b.reset_time } : {}) }];
    });
    if (g.name && buckets.length) groups.push({ name: g.name, ...(g.description ? { description: g.description } : {}), buckets });
  }
  if (!groups.length) throw new AgyError('bad-response');
  return groups;
}

/** The account agy signed in as, and whether it used the profile's file (cli.log). */
export function agyIdentity(log: string): { email: string; fileStorage: boolean } | null {
  let email: string | null = null;
  for (const line of log.split('\n').reverse()) {
    const at = line.indexOf('applyAuthResult: email=');
    if (at < 0 || !line.includes('server_oauth.go:')) continue;
    const word = line.slice(at + 'applyAuthResult: email='.length).trim().split(/\s+/)[0]?.replace(/^["']|["',;]+$/g, '');
    if (word && /^[^@\s]+@[^@\s]+$/.test(word)) {
      email = word;
      break;
    }
  }
  if (!email) return null;
  const fileStorage = log.split('\n').some((l) => l.includes('composite_token_storage.go:') && l.includes('Using file-based token storage'));
  return { email, fileStorage };
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}
export type AgyRunner = (bin: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number }) => Promise<RunResult>;

/** How long agy and what it started get between SIGTERM and SIGKILL after a timeout. */
const KILL_GRACE_MS = 2000;

export const runAgy: AgyRunner = (bin, args, opts) =>
  new Promise((resolve) => {
    let child: ChildProcess;
    try {
      // A process group of its own (macOS, Linux), so a timeout reaches whatever agy started too.
      child = spawn(bin, args, { cwd: opts.cwd, env: opts.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...treeSpawnOptions() });
    } catch {
      resolve({ code: null, stdout: '', stderr: '', timedOut: false });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const done = (code: number | null, timedOut: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };
    const take = (cur: string, d: Buffer) => (cur.length < OUTPUT_LIMIT ? cur + d.toString('utf8') : cur);
    child.stdout!.on('data', (d: Buffer) => (stdout = take(stdout, d)));
    child.stderr!.on('data', (d: Buffer) => (stderr = take(stderr, d)));
    timer = setTimeout(() => {
      // Settled now, not once agy has gone: an agy that hangs, or ignores SIGTERM, or whose
      // children keep its output open, must not keep the account refresh busy until a restart.
      killProcessTree(child, { graceMs: KILL_GRACE_MS });
      done(null, true);
    }, opts.timeoutMs);
    child.on('error', () => done(null, false));
    child.on('close', (code) => done(code, false));
  });

/**
 * Removes agy's private home. A timed-out agy may still be ending and hold files in it (Windows
 * then refuses to delete the folder), so a failed attempt is made again a little later.
 */
async function removeHome(home: string, log: Logger): Promise<void> {
  const attempt = () => rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  try {
    await attempt();
  } catch {
    setTimeout(() => void attempt().catch((error) => log.warn('accounts', `agy's temporary folder not removed: ${home} (${(error as Error).message})`)), 15_000).unref();
  }
}

/** agy's environment: a private home, no API keys or endpoints of the user's own, no updates, no prompts. */
export function agyEnv(base: NodeJS.ProcessEnv, home: string, proxy?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) {
    if (/^(ELECTRON_|ANTIGRAVITY_|ZEROG_|VSCODE_|AGY_(?!CA_CERT$)|GEMINI_|GOOGLE_|CLOUDSDK_|XDG_|CLOUD_CODE_URL$)/i.test(k)) continue;
    env[k] = v;
  }
  Object.assign(env, {
    HOME: home,
    USERPROFILE: home,
    TMPDIR: home,
    TMP: home,
    TEMP: home,
    APPDATA: home,
    LOCALAPPDATA: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    GEMINI_HOME: join(home, '.gemini'),
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
    AGY_CLI_NONINTERACTIVE_HEADLESS: '1',
    AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
  });
  if (proxy) {
    for (const k of Object.keys(env)) if (/^no_proxy$/i.test(k)) delete env[k];
    for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'https_proxy', 'http_proxy', 'all_proxy']) env[k] = proxy;
  }
  return env;
}

export type DesktopReader = (opts: { id: string; home: string; env: NodeJS.ProcessEnv }) => Promise<QuotaGroup[]>;

export interface AgyQuotaDeps {
  vault: AccountVault;
  accounts: AccountBook;
  log: Logger;
  desktop?: () => Promise<DesktopReader | null>;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  run?: AgyRunner;
  find?: () => string | null;
  tmpRoot?: string;
}

export interface AgyStatus {
  bin: string | null;
  version: string | null;
  supported: boolean;
  running: string | null;
}

export class AgyQuota {
  private busy: string | null = null;
  /** When the last round over every saved account ended. */
  lastRunAt: string | null = null;
  private versionCache: { bin: string; mtimeMs: number; size: number; version: [number, number, number] } | null = null;

  constructor(private readonly deps: AgyQuotaDeps) {}

  private find(): string | null {
    return this.deps.find ? this.deps.find() : findAgy(this.deps.env ?? process.env, this.deps.platform ?? process.platform);
  }

  async status(probe = true): Promise<AgyStatus> {
    const bin = this.find();
    const v = bin ? await this.version(bin, probe) : null;
    return { bin, version: v ? v.join('.') : null, supported: !!v && versionOk(v), running: this.busy };
  }

  private async version(bin: string, probe = true): Promise<[number, number, number] | null> {
    // agy can update in place while the panel stays open. Retry failed probes too.
    const file = await stat(bin).catch(() => null);
    const cached = this.versionCache;
    if (file && cached?.bin === bin && cached.mtimeMs === file.mtimeMs && cached.size === file.size) return cached.version;
    if (!probe) return null;
    const dir = await mkdtemp(join(this.deps.tmpRoot ?? tmpdir(), 'zerog-agy-'));
    try {
      const r = await (this.deps.run ?? runAgy)(bin, ['--version'], { cwd: dir, env: agyEnv(this.deps.env ?? process.env, dir), timeoutMs: 6000 });
      const version = r.code === 0 ? parseAgyVersion(r.stdout) : null;
      this.versionCache = file && version ? { bin, mtimeMs: file.mtimeMs, size: file.size, version } : null;
      return version;
    } finally {
      await removeHome(dir, this.deps.log);
    }
  }

  /** Reads one account's quota and records it in the account book (a failure is recorded as its code). */
  async refresh(id: string): Promise<{ ok: true; groups: QuotaGroup[] } | { ok: false; code: AgyCode }> {
    if (this.busy) return { ok: false, code: 'busy' };
    this.busy = id;
    try {
      const { groups, source } = await this.read(id);
      this.deps.accounts.refreshed(id, groups, undefined, Date.now(), source);
      this.deps.log.info('accounts', `quota of ${id} read through ${source} (${groups.length} group(s))`);
      return { ok: true, groups };
    } catch (error) {
      const code: AgyCode = error instanceof AgyError ? error.code : 'failed';
      if (!code.startsWith('cli-')) this.deps.accounts.refreshed(id, null, code);
      this.deps.log.info('accounts', `quota of ${id} not read: ${code}`);
      return { ok: false, code };
    } finally {
      this.busy = null;
    }
  }

  private async read(id: string): Promise<{ groups: QuotaGroup[]; source: 'desktop' | 'agy' }> {
    const desktop = await this.deps.desktop?.().catch(() => null);
    let primary: AgyError | undefined;
    if (desktop) {
      try {
        return { groups: await this.inProfile(id, desktop), source: 'desktop' };
      } catch (e) {
        primary = e instanceof AgyError ? e : new AgyError('failed');
        if (!['timeout', 'bad-response', 'failed'].includes(primary.code)) throw primary;
      }
    }
    const bin = this.find();
    if (!bin) throw primary ?? new AgyError('cli-missing');
    const v = await this.version(bin);
    if (!v) throw primary ?? new AgyError('cli-version');
    if (!versionOk(v)) throw primary ?? new AgyError('cli-outdated');
    return { groups: await this.inProfile(id, bin), source: 'agy' };
  }

  private async inProfile(id: string, reader: DesktopReader | string): Promise<QuotaGroup[]> {
    const home = await mkdtemp(join(this.deps.tmpRoot ?? tmpdir(), 'zerog-agy-'));
    const profile = join(home, '.gemini', 'antigravity-cli');
    const tokenFile = typeof reader === 'string' ? join(profile, 'antigravity-oauth-token') : join(home, '.gemini', 'jetski-standalone-oauth-token');
    try {
      if (this.deps.accounts.activeId === id || !(await this.deps.vault.exportTo(id, tokenFile, true))) throw new AgyError('not-saved');
      const proxy = this.deps.accounts.list().find((a) => a.id === id)?.proxy;
      const env = agyEnv(this.deps.env ?? process.env, home, proxy);
      let groups: QuotaGroup[];
      if (typeof reader === 'function') {
        groups = await reader({ id, home, env });
      } else {
        const r = await (this.deps.run ?? runAgy)(reader, ['usage', '--json'], { cwd: home, env, timeoutMs: 30_000 });
        if (r.timedOut) throw new AgyError('timeout');
        if (r.code !== 0) throw new AgyError(classifyAgy(r.stdout, r.stderr));
        groups = parseAgyUsage(r.stdout);
        const who = agyIdentity(await readFile(join(profile, 'cli.log'), 'utf8').catch(() => ''));
        if (!who || !who.fileStorage || accountHash(who.email) !== id) throw new AgyError('identity-mismatch');
      }
      if (this.deps.accounts.activeId === id) throw new AgyError('identity-mismatch');
      await this.deps.vault.importRenewed(id, tokenFile).catch(() => false);
      return groups;
    } finally {
      // The exported sign-in first, on its own: it goes even while agy (after a timeout) still
      // holds another file in its home.
      await rm(tokenFile, { force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
      await removeHome(home, this.deps.log);
    }
  }

  /** Every saved account but the signed-in one, one after another. */
  async refreshAll(signedIn: string | null): Promise<{ read: number; code?: AgyCode }> {
    const { saved } = await this.deps.vault.list(0);
    let read = 0;
    let code: AgyCode | undefined;
    for (const id of saved) {
      if (id === signedIn || id === this.deps.accounts.activeId) continue;
      const r = await this.refresh(id);
      if (r.ok) read++;
      else {
        code ??= r.code;
        if (r.code === 'busy' || r.code.startsWith('cli-')) break;
      }
    }
    this.lastRunAt = new Date().toISOString();
    return code ? { read, code } : { read };
  }
}
