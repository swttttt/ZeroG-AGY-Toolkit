import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { appendFile, chmod, mkdir, readFile, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { killProcessTree, treeSpawnOptions } from '../platform/process-tree.js';
import { writeFileAtomic } from './store/atomic.js';

/**
 * One-click switching on macOS and Linux. Antigravity keeps its Google sign-in through
 * go-keyring, under service "gemini" and user "antigravity":
 *
 *   macOS   the login Keychain (generic password; value "go-keyring-base64:<base64 JSON>")
 *   Linux   the Secret Service (secret-tool; attributes service/username; value the JSON)
 *   both    ~/.gemini/jetski-standalone-oauth-token when no keyring can be reached
 *
 * ZeroG keeps a copy per account next to it (service "zerog-agy", user "acct:<id>",
 * and "backup" for the sign-in from before the last switch), or, where there is no
 * keyring at all, in ~/.zerog/vault with the same file permissions Antigravity gives
 * its own fallback file. The official CLI (agy), once set up, reads
 * ~/.gemini/antigravity-cli/antigravity-oauth-token: a switch writes the new sign-in
 * there too, so the terminal follows the window.
 *
 * Unlike Windows (where PowerShell does all of it) the sign-in passes through this
 * process; it is never logged, never put on a command line and never sent anywhere.
 */

export const AG_SERVICE = 'gemini';
export const AG_USER = 'antigravity';
export const ZG_SERVICE = 'zerog-agy';
const GO_KEYRING_PREFIX = 'go-keyring-base64:';
/** go-keyring's own label, so the entry looks the same whoever wrote it last. */
const AG_LABEL = `Password for '${AG_USER}' on '${AG_SERVICE}'`;
const ID = /^[0-9a-f]{12}$/;

export interface PosixTargets {
  /** Antigravity's own keyring entry. */
  service: string;
  user: string;
  /** ZeroG's copies: user "acct:<id>" and "backup". */
  zgService: string;
  /** Antigravity's fallback file, used when no keyring can be reached. */
  fallbackFile: string;
  /** The official CLI's folder; its sign-in is followed only when it exists. */
  cliDir: string;
  /** Antigravity's per-user scope id, kept with each sign-in where Antigravity has one. */
  scopeFile: string;
  /** ZeroG's index of saved sign-ins, and the copies themselves when there is no keyring. */
  vaultDir: string;
}

export function defaultPosixTargets(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir()): PosixTargets {
  const gemini = join(home, '.gemini');
  const appSupport = platform === 'darwin' ? join(home, 'Library', 'Application Support') : env.XDG_CONFIG_HOME || join(home, '.config');
  return {
    service: AG_SERVICE,
    user: AG_USER,
    zgService: ZG_SERVICE,
    fallbackFile: join(gemini, 'jetski-standalone-oauth-token'),
    cliDir: join(gemini, 'antigravity-cli'),
    scopeFile: join(appSupport, 'Antigravity', 'credential-user-scope'),
    vaultDir: join(home, '.zerog', 'vault'),
  };
}

// ── Processes ─────────────────────────────────────────────────────────────

export interface CmdResult {
  code: number;
  stdout: string;
  stderr: string;
  /** The program is not installed. */
  missing?: boolean;
  /** The program did not finish in time and was ended. */
  timedOut?: boolean;
}
/** Runs a program without a shell; `input` goes to its standard input, never on the command line. */
export type Exec = (file: string, args: string[], input?: string) => Promise<CmdResult>;

/**
 * exec with a time limit. When it runs out the call settles at once (a keyring tool waiting on
 * an unlock prompt that never comes must not hang a switch or a listing) and the program ends
 * with whatever it started: SIGTERM to its process group, SIGKILL two seconds later.
 */
export function execWithin(timeoutMs: number): Exec {
  return (file, args, input) =>
    new Promise((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe'], ...treeSpawnOptions() });
      } catch (error) {
        resolve({ code: -1, stdout: '', stderr: (error as Error).message, missing: (error as NodeJS.ErrnoException).code === 'ENOENT' });
        return;
      }
      let stdout = '';
      let stderr = '';
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      const done = (result: CmdResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      timer = setTimeout(() => {
        killProcessTree(child, { graceMs: 2000 });
        done({ code: -1, stdout, stderr: stderr.trim() || 'timed out', timedOut: true });
      }, timeoutMs);
      child.stdout!.on('data', (d: Buffer) => (stdout += d.toString('utf8')));
      child.stderr!.on('data', (d: Buffer) => (stderr += d.toString('utf8')));
      child.on('error', (error: NodeJS.ErrnoException) => done({ code: -1, stdout, stderr: error.message, missing: error.code === 'ENOENT' }));
      child.on('close', (code) => done({ code: code ?? -1, stdout, stderr }));
      child.stdin!.on('error', () => {});
      child.stdin!.end(input ?? '');
    });
}

export const exec: Exec = execWithin(20_000);

// ── Keyrings ──────────────────────────────────────────────────────────────

export interface SecretStore {
  readonly kind: 'keychain' | 'secret-service';
  get(service: string, user: string): Promise<string | null>;
  /** `label`: what the keyring shows for the entry, where it shows one. */
  set(service: string, user: string, value: string, label?: string): Promise<void>;
  delete(service: string, user: string): Promise<boolean>;
}

/** Keychain and Secret Service attribute values ZeroG ever uses: no spaces or quotes to escape. */
const SAFE_NAME = /^[A-Za-z0-9:._-]{1,64}$/;
/** What ZeroG writes into a keyring: base64, optionally behind go-keyring's prefix. */
const SAFE_VALUE = /^(go-keyring-base64:)?[A-Za-z0-9+/=]+$/;
const checkNames = (...names: string[]) => {
  for (const n of names) if (!SAFE_NAME.test(n)) throw new Error('bad keyring name');
};

const firstLine = (s: string) => s.trim().split('\n')[0]!.slice(0, 200);

/** The macOS login Keychain through /usr/bin/security (the same tool go-keyring uses, so no extra prompt). */
export class Keychain implements SecretStore {
  readonly kind = 'keychain' as const;
  constructor(
    private readonly run: Exec = exec,
    private readonly bin = '/usr/bin/security',
  ) {}

  async get(service: string, user: string): Promise<string | null> {
    checkNames(service, user);
    const r = await this.run(this.bin, ['find-generic-password', '-s', service, '-a', user, '-w']);
    if (r.code === 0) return r.stdout.replace(/\n$/, '');
    if (r.code === 44) return null;
    throw new Error(`keychain read failed: ${firstLine(r.stderr) || `exit ${r.code}`}`);
  }

  async set(service: string, user: string, value: string): Promise<void> {
    checkNames(service, user);
    if (!SAFE_VALUE.test(value)) throw new Error('bad keyring value');
    // Interactive mode reads the command from standard input, so the value never shows in the
    // process list. -U updates an existing item in place and keeps its access list (passing -A
    // or -T would reset it and make macOS ask on every switch).
    await this.run(this.bin, ['-i'], `add-generic-password -U -s ${service} -a ${user} -w ${value}\n`);
    if ((await this.get(service, user)) === value) return;
    // Older macOS versions without interactive mode: the value goes on the command line for a moment.
    const r = await this.run(this.bin, ['add-generic-password', '-U', '-s', service, '-a', user, '-w', value]);
    if (r.code !== 0 || (await this.get(service, user)) !== value) throw new Error(`keychain write failed: ${firstLine(r.stderr) || `exit ${r.code}`}`);
  }

  async delete(service: string, user: string): Promise<boolean> {
    checkNames(service, user);
    const r = await this.run(this.bin, ['delete-generic-password', '-s', service, '-a', user]);
    if (r.code === 0) return true;
    if (r.code === 44) return false;
    throw new Error(`keychain delete failed: ${firstLine(r.stderr) || `exit ${r.code}`}`);
  }
}

/** The freedesktop Secret Service (GNOME Keyring, KWallet) through secret-tool. */
export class SecretService implements SecretStore {
  readonly kind = 'secret-service' as const;
  constructor(
    private readonly run: Exec = exec,
    private readonly bin = 'secret-tool',
  ) {}

  /** Whether secret-tool is installed and a Secret Service answers. */
  async available(): Promise<boolean> {
    const r = await this.run(this.bin, ['lookup', 'service', 'zerog-agy-probe', 'username', 'probe']);
    if (r.missing) return false;
    // Not found: exit 1 with nothing on stderr. No service (no D-Bus, no keyring daemon): an error message.
    return r.code === 0 || (r.code === 1 && !r.stderr.trim());
  }

  async get(service: string, user: string): Promise<string | null> {
    checkNames(service, user);
    const r = await this.run(this.bin, ['lookup', 'service', service, 'username', user]);
    if (r.code === 0) return r.stdout.replace(/\n$/, '');
    if (r.code === 1 && !r.stderr.trim()) return null;
    throw new Error(`secret service read failed: ${firstLine(r.stderr) || `exit ${r.code}`}`);
  }

  async set(service: string, user: string, value: string, label = service === AG_SERVICE && user === AG_USER ? AG_LABEL : `ZeroG-AGY-Toolkit: saved Antigravity sign-in (${user})`): Promise<void> {
    checkNames(service, user);
    const r = await this.run(this.bin, ['store', `--label=${label}`, 'service', service, 'username', user], value);
    if (r.code !== 0) throw new Error(`secret service write failed: ${firstLine(r.stderr) || `exit ${r.code}`}`);
  }

  async delete(service: string, user: string): Promise<boolean> {
    checkNames(service, user);
    const had = (await this.get(service, user)) !== null;
    if (!had) return false;
    const r = await this.run(this.bin, ['clear', 'service', service, 'username', user]);
    if (r.code !== 0) throw new Error(`secret service delete failed: ${firstLine(r.stderr) || `exit ${r.code}`}`);
    return true;
  }
}

/** The keyring Antigravity uses on this system, or null when there is none (it then uses its fallback file). */
export async function detectStore(platform: NodeJS.Platform = process.platform, run: Exec = exec): Promise<SecretStore | null> {
  if (platform === 'darwin') return new Keychain(run);
  if (platform === 'linux') {
    const ss = new SecretService(run);
    return (await ss.available()) ? ss : null;
  }
  return null;
}

// ── Sign-ins ──────────────────────────────────────────────────────────────

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const unb64 = (s: string) => Buffer.from(s, 'base64').toString('utf8');

/** The email a sign-in belongs to: Antigravity writes it next to the tokens; the ID token carries it too. */
export function emailOfCredential(blob: string): string | null {
  let j: { id_token_email?: unknown; id_token?: unknown };
  try {
    j = JSON.parse(blob) as typeof j;
  } catch {
    return null;
  }
  if (typeof j.id_token_email === 'string' && j.id_token_email.includes('@')) return j.id_token_email;
  if (typeof j.id_token === 'string') {
    const part = j.id_token.split('.')[1];
    try {
      const claims = JSON.parse(Buffer.from(part ?? '', 'base64url').toString('utf8')) as { email?: unknown };
      if (typeof claims.email === 'string' && claims.email.includes('@')) return claims.email;
    } catch {
      return null;
    }
  }
  return null;
}

/** The account a sign-in belongs to, as the account book names it (the Windows vault computes the same). */
export function idOfCredential(blob: string): string | null {
  const email = emailOfCredential(blob);
  return email ? createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 12) : null;
}

/** A saved sign-in: the same shape the Windows vault keeps. */
export interface Packed {
  v: 1;
  id: string;
  user: string;
  persist: number;
  scope: string;
  /** base64 of the credential JSON; empty for "nobody was signed in". */
  cred: string;
}

export function pack(blob: string | null, scope: string): Packed {
  if (!blob) return { v: 1, id: '', user: '', persist: 0, scope, cred: '' };
  const id = idOfCredential(blob);
  if (!id) throw new Error('unrecognized');
  return { v: 1, id, user: AG_USER, persist: 0, scope, cred: b64(blob) };
}

export function unpack(text: string): { id: string; scope: string; blob: string | null } {
  const o = JSON.parse(text) as Partial<Packed>;
  if (o.v !== 1 || typeof o.id !== 'string') throw new Error('corrupt');
  const blob = o.cred ? unb64(o.cred) : null;
  if (blob && idOfCredential(blob) !== o.id) throw new Error('corrupt');
  return { id: o.id, scope: typeof o.scope === 'string' ? o.scope : '', blob };
}

export type SaveResult = 'saved' | 'mismatch' | 'no-active' | 'unrecognized' | 'too-large';

export interface VaultListing {
  saved: string[];
  backup: boolean;
}

const exists = (p: string) => existsSync(p);
const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Writes a file only its owner can read (the way Antigravity writes its own fallback file). */
async function writePrivate(path: string, data: string): Promise<void> {
  await writeFileAtomic(path, data);
  await chmod(path, 0o600).catch(() => {});
}

export class PosixVault {
  readonly supported = true;
  private cache: { at: number; value: VaultListing } | null = null;

  constructor(
    readonly targets: PosixTargets,
    /** Antigravity's keyring; null where there is none. */
    private readonly store: SecretStore | null,
  ) {}

  get kind(): 'keychain' | 'secret-service' | 'file' {
    return this.store?.kind ?? 'file';
  }

  // Antigravity's own sign-in ------------------------------------------------

  /** Antigravity's current sign-in: the keyring first, then its fallback file (the order Antigravity reads them in). */
  async readActive(): Promise<string | null> {
    const t = this.targets;
    if (this.store) {
      const raw = await this.store.get(t.service, t.user);
      if (raw) return raw.startsWith(GO_KEYRING_PREFIX) ? unb64(raw.slice(GO_KEYRING_PREFIX.length)) : raw;
    }
    if (exists(t.fallbackFile)) {
      const text = (await readFile(t.fallbackFile, 'utf8')).trim();
      return text || null;
    }
    return null;
  }

  /** Puts a sign-in in Antigravity's place, in every store Antigravity or the CLI reads it from. */
  async writeActive(blob: string): Promise<void> {
    const t = this.targets;
    if (this.store) await this.store.set(t.service, t.user, this.store.kind === 'keychain' ? GO_KEYRING_PREFIX + b64(blob) : blob);
    // The fallback file must never hold another account than the keyring: an old one would come back
    // the first time the keyring does not answer in time. Written when it exists or when it is the only store.
    if (!this.store || exists(t.fallbackFile)) {
      await mkdir(join(t.fallbackFile, '..'), { recursive: true, mode: 0o700 });
      await writePrivate(t.fallbackFile, blob);
    }
    if (isDir(t.cliDir)) await writePrivate(join(t.cliDir, 'antigravity-oauth-token'), blob);
  }

  /** Signs Antigravity out locally (to add an account). The CLI keeps its own sign-in. */
  async clearActive(): Promise<void> {
    const t = this.targets;
    if (this.store) await this.store.delete(t.service, t.user);
    await rm(t.fallbackFile, { force: true });
  }

  async readScope(): Promise<string> {
    const f = this.targets.scopeFile;
    return exists(f) ? readFile(f, 'utf8') : '';
  }

  async writeScope(value: string): Promise<void> {
    const f = this.targets.scopeFile;
    if (!value) {
      await rm(f, { force: true });
      return;
    }
    await writeFileAtomic(f, value);
  }

  // ZeroG's copies -----------------------------------------------------------

  private fileFor(name: string): string {
    return join(this.targets.vaultDir, `${name.replace(':', '-')}.json`);
  }

  async readPacked(name: string): Promise<{ id: string; scope: string; blob: string | null } | null> {
    let text: string | null;
    if (this.store) {
      const raw = await this.store.get(this.targets.zgService, name);
      text = raw ? unb64(raw) : null;
    } else {
      text = exists(this.fileFor(name)) ? await readFile(this.fileFor(name), 'utf8') : null;
    }
    return text ? unpack(text) : null;
  }

  async writePacked(name: string, blob: string | null, scope: string): Promise<string> {
    const p = pack(blob, scope);
    const text = JSON.stringify(p);
    if (this.store) await this.store.set(this.targets.zgService, name, b64(text));
    else {
      await mkdir(this.targets.vaultDir, { recursive: true, mode: 0o700 });
      await writePrivate(this.fileFor(name), text);
    }
    return p.id;
  }

  private async deletePacked(name: string): Promise<boolean> {
    if (this.store) return this.store.delete(this.targets.zgService, name);
    if (!exists(this.fileFor(name))) return false;
    await rm(this.fileFor(name), { force: true });
    return true;
  }

  /** Puts a saved sign-in in Antigravity's place, or signs it out when the copy holds none. */
  async use(p: { blob: string | null; scope: string }): Promise<void> {
    if (p.blob) await this.writeActive(p.blob);
    else await this.clearActive();
    await this.writeScope(p.scope);
  }

  // The index (names only, so listing never reads a secret) -------------------

  private get indexFile(): string {
    return join(this.targets.vaultDir, 'index.json');
  }

  private async readIndex(): Promise<VaultListing> {
    try {
      const o = JSON.parse(await readFile(this.indexFile, 'utf8')) as Partial<VaultListing>;
      return { saved: (o.saved ?? []).filter((id) => ID.test(id)).sort(), backup: o.backup === true };
    } catch {
      return { saved: [], backup: false };
    }
  }

  async updateIndex(fn: (l: VaultListing) => VaultListing): Promise<void> {
    const next = fn(await this.readIndex());
    await mkdir(this.targets.vaultDir, { recursive: true, mode: 0o700 });
    await writePrivate(this.indexFile, JSON.stringify({ v: 1, saved: [...new Set(next.saved)].sort(), backup: next.backup }));
    this.invalidate();
  }

  // The AccountVault surface --------------------------------------------------

  async list(maxAgeMs = 15_000): Promise<VaultListing> {
    if (this.cache && Date.now() - this.cache.at < maxAgeMs) return this.cache.value;
    const value = await this.readIndex();
    this.cache = { at: Date.now(), value };
    return value;
  }

  invalidate(): void {
    this.cache = null;
  }

  async activeId(): Promise<string | null | undefined> {
    const blob = await this.readActive();
    return blob ? idOfCredential(blob) : undefined;
  }

  async save(id: string): Promise<SaveResult> {
    if (!ID.test(id)) throw new Error('bad account id');
    const blob = await this.readActive();
    if (!blob) return 'no-active';
    const cur = idOfCredential(blob);
    if (!cur) return 'unrecognized';
    if (cur !== id) return 'mismatch';
    await this.writePacked(`acct:${id}`, blob, await this.readScope());
    await this.updateIndex((l) => ({ ...l, saved: [...l.saved, id] }));
    return 'saved';
  }

  async forget(id: string): Promise<boolean> {
    if (!ID.test(id)) throw new Error('bad account id');
    const ok = await this.deletePacked(`acct:${id}`);
    await this.updateIndex((l) => ({ ...l, saved: l.saved.filter((x) => x !== id) }));
    return ok;
  }

  async purge(): Promise<number> {
    const { saved } = await this.readIndex();
    let n = 0;
    for (const id of saved) if (await this.deletePacked(`acct:${id}`).catch(() => false)) n++;
    if (await this.deletePacked('backup').catch(() => false)) n++;
    await this.updateIndex(() => ({ saved: [], backup: false }));
    return n;
  }

  /** Writes the sign-in of `id` to `file` (owner-only), for the CLI's quota reading and for SSH. */
  async exportTo(id: string, file: string, savedOnly = false): Promise<boolean> {
    if (!ID.test(id)) throw new Error('bad account id');
    const active = savedOnly ? null : await this.readActive();
    const blob = active && idOfCredential(active) === id ? active : (await this.readPacked(`acct:${id}`))?.blob;
    if (!blob || idOfCredential(blob) !== id) return false;
    await mkdir(join(file, '..'), { recursive: true, mode: 0o700 });
    await writePrivate(file, blob);
    return true;
  }

  /** Antigravity renewed the tokens of `id` in `file`: keep them, if the file still holds that account. */
  async importRenewed(id: string, file: string): Promise<boolean> {
    if (!ID.test(id) || !exists(file)) return false;
    const blob = (await readFile(file, 'utf8')).trim();
    if (!blob || idOfCredential(blob) !== id) return false;
    const old = await this.readPacked(`acct:${id}`);
    if (!old?.blob || old.blob === blob) return false;
    await this.writePacked(`acct:${id}`, blob, old.scope);
    return true;
  }
}

/** The vault for this system: macOS and Linux. */
export async function createPosixVault(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir(), run: Exec = exec): Promise<PosixVault> {
  return new PosixVault(defaultPosixTargets(platform, env, home), await detectStore(platform, run));
}

// ── The switch step ──────────────────────────────────────────────────────

export interface SwapJob {
  id: string;
  mode: 'switch' | 'add' | 'restore';
  to: string | null;
  targets: PosixTargets;
  /** Which keyring the sidecar found; the runner uses the same. */
  store: 'keychain' | 'secret-service' | 'file';
}

/**
 * Antigravity has closed: keep the current sign-in (backup + its own copy), put the chosen one in
 * place (or clear it, or put the backup back) and check it. Any failure after the backup puts the
 * earlier sign-in back. Writes the same journal lines as the Windows script.
 */
export async function swapSignIn(vault: PosixVault, job: SwapJob, log: (msg: string) => Promise<void>): Promise<boolean> {
  let backedUp = false;
  try {
    if (job.mode === 'restore') {
      const b = await vault.readPacked('backup');
      if (!b) throw new Error('no-backup');
      await vault.use(b);
      await log(`restored ${b.id}`);
    } else {
      // The way back first: the current sign-in as it is now (latest tokens), as the backup and under its account.
      const cur = await vault.readActive();
      const scope = await vault.readScope();
      const curId = await vault.writePacked('backup', cur, scope);
      backedUp = true;
      await vault.updateIndex((l) => ({ ...l, backup: true }));
      if (curId) {
        await vault.writePacked(`acct:${curId}`, cur, scope);
        await vault.updateIndex((l) => ({ ...l, saved: [...l.saved, curId] }));
        await log(`saved ${curId}`);
      }
      if (job.mode === 'switch') {
        const p = job.to ? await vault.readPacked(`acct:${job.to}`) : null;
        if (!p || !p.blob) throw new Error('missing');
        if (p.id !== job.to) throw new Error('wrong-account');
        await vault.use(p);
        const now = await vault.readActive();
        if (!now || idOfCredential(now) !== job.to) throw new Error('not-written');
        await log(`swapped ${p.id}`);
      } else {
        await vault.clearActive();
        await vault.writeScope('');
        await log('cleared');
      }
    }
    return true;
  } catch (error) {
    const raw = (error as Error).message;
    const why = /^[a-z0-9-]{2,24}$/.test(raw) ? raw : 'error';
    await log(`failed: ${why}`);
    if (backedUp) {
      try {
        const b = await vault.readPacked('backup');
        if (!b) throw new Error('no-backup');
        await vault.use(b);
        await log('rolled-back');
      } catch {
        await log('rollback-failed');
      }
    }
    return false;
  }
}

/** `<server.mjs> --zerog-account-swap <job file> <log file>`: run by the switch script once Antigravity has closed. */
export async function runSwapCli(args: string[]): Promise<number> {
  const [jobFile, logFile] = args;
  if (!jobFile || !logFile) return 2;
  const job = JSON.parse(await readFile(jobFile, 'utf8')) as { id: string; mode: SwapJob['mode']; to: string | null; posix?: { targets: PosixTargets; store: SwapJob['store'] } };
  if (!job.posix) return 2;
  const log = (msg: string) => appendFile(logFile, `${new Date().toISOString()} ${job.id} ${msg}\n`);
  const platform = process.platform;
  const store = job.posix.store === 'keychain' ? new Keychain() : job.posix.store === 'secret-service' ? new SecretService() : null;
  if (store?.kind === 'keychain' && platform !== 'darwin') return 2;
  const vault = new PosixVault(job.posix.targets, store);
  return (await swapSignIn(vault, { id: job.id, mode: job.mode, to: job.to, targets: job.posix.targets, store: job.posix.store }, log)) ? 0 : 1;
}

/**
 * The switch itself on macOS and Linux, run detached in its own session so it outlives
 * Antigravity and this sidecar: close Antigravity → wait for it and its language server →
 * run the switch step (above) with the same runtime → start Antigravity again.
 *
 *   $1 log  $2 job id  $3 mode  $4 runtime  $5 server.mjs  $6 job file
 *   $7 kind (app: a macOS bundle, bin: a Linux binary)  $8 the bundle or binary  $9 bundle id
 *   $10 bundle executable  $11 1 = enhanced mode  $12 1 = start it again  $13 proxy URL or empty
 */
export const POSIX_SWITCH_SCRIPT = `#!/bin/sh
# Written by ZeroG-AGY-Toolkit: switches the Antigravity account (closes it, swaps the sign-in, starts it again).
LOG="$1"; JOB_ID="$2"; MODE="$3"; RUNTIME="$4"; SERVER="$5"; JOB="$6"; KIND="$7"; TARGET="$8"; APP_ID="$9"
shift 9
APP_EXE="$1"; ENHANCED="$2"; LAUNCH="$3"; PROXY="$4"
DEBUG_FLAG="--remote-debugging-port=0"
log() { printf '%s %s %s\\n' "$(/bin/date -u +%Y-%m-%dT%H:%M:%SZ)" "$JOB_ID" "$1" >> "$LOG"; }
if [ "$KIND" = app ]; then
  running() { /bin/ps -axo comm= | /usr/bin/grep -Fq "$TARGET/Contents/MacOS/"; }
  servers() { /bin/ps -axo comm= | /usr/bin/grep -F "$TARGET/Contents/" | /usr/bin/grep -q language_server; }
else
  DIR=$(dirname "$TARGET")
  running() { ps -eo args= | awk -v t="$TARGET" '$1 == t { f = 1 } END { exit !f }'; }
  servers() { ps -eo args= | grep -F "$DIR/" | grep -q language_server; }
  mains() { ps -eo pid=,args= | awk -v t="$TARGET" '$2 == t && $0 !~ /--type=/ && $3 !~ /\\.(m|c)?js$/ { print $1 }'; }
fi
launch() {
  if [ "$LAUNCH" != 1 ]; then log 'launched (skipped)'; return; fi
  set --
  if [ "$ENHANCED" = 1 ]; then set -- "$DEBUG_FLAG"; fi
  if [ -n "$PROXY" ]; then
    set -- "$@" "--proxy-server=$PROXY"
    export HTTPS_PROXY="$PROXY" HTTP_PROXY="$PROXY" ALL_PROXY="$PROXY" https_proxy="$PROXY" http_proxy="$PROXY" all_proxy="$PROXY"
  fi
  if [ "$KIND" = app ]; then
    if [ -n "$PROXY" ] && [ -n "$APP_EXE" ] && [ -x "$TARGET/Contents/MacOS/$APP_EXE" ]; then
      # open(1) does not hand the environment to the app: started directly so the proxy reaches its language server.
      nohup "$TARGET/Contents/MacOS/$APP_EXE" "$@" >/dev/null 2>&1 &
    elif [ "$#" -gt 0 ]; then
      /usr/bin/open -a "$TARGET" --args "$@"
    else
      /usr/bin/open -a "$TARGET"
    fi
  else
    nohup "$TARGET" "$@" >/dev/null 2>&1 &
  fi
  log launched
}
log "start $MODE"
/bin/sleep 1
if [ "$KIND" = app ]; then
  if [ -n "$APP_ID" ]; then
    ( /usr/bin/osascript -e 'on run argv' -e 'tell application id (item 1 of argv) to quit' -e 'end run' "$APP_ID" >/dev/null 2>&1 & )
  else
    ( /usr/bin/osascript -e 'on run argv' -e 'tell application (item 1 of argv) to quit' -e 'end run' "$(basename "$TARGET" .app)" >/dev/null 2>&1 & )
  fi
else
  for p in $(mains); do kill -TERM "$p" 2>/dev/null; done
fi
i=0
while running && [ "$i" -lt 240 ]; do /bin/sleep 0.5; i=$((i + 1)); done
if running; then log 'aborted: still-running'; exit 2; fi
i=0
while servers && [ "$i" -lt 40 ]; do /bin/sleep 0.5; i=$((i + 1)); done
if servers; then log 'aborted: server-running'; launch; exit 2; fi
log closed
if ! ELECTRON_RUN_AS_NODE=1 "$RUNTIME" "$SERVER" --zerog-account-swap "$JOB" "$LOG"; then
  /usr/bin/grep -q " $JOB_ID failed:" "$LOG" 2>/dev/null || log 'failed: runner'
fi
launch
`;
