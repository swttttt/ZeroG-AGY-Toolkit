import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readdir, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep, win32 } from 'node:path';
import { isNetworkOrDevicePath } from '../platform/local-path.js';
import type { InstanceEnv, InstanceEnvKey, InstanceInfo } from '../shared/api.js';
import { readJson, renameWhenFree, writeFileAtomic } from './store/atomic.js';

/**
 * Extra Antigravity instances: several Antigravity windows side by side, each started with its own
 * Chromium/Electron `--user-data-dir`, so each keeps its own settings, extensions state (installed
 * extensions stay in Antigravity's shared extensions folder unless `--extensions-dir=` is added),
 * open projects and window layout.
 *
 * LIMIT: since Antigravity 2.6 the Google sign-in lives in the system credential store (Windows
 * Credential Manager, the macOS keychain, the Linux secret service), which every --user-data-dir
 * shares. All instances therefore use the same Google account: instances separate projects and
 * settings, not accounts.
 *
 * The default instance (started without --user-data-dir) is Antigravity itself: it is never listed,
 * started or stopped here. Instances are stored in ~/.zerog/instances.json; their data folders
 * default to ~/.zerog/instances/<id>. ZeroG creates a data folder at launch and, only when the user
 * removes the instance and asks for it, moves it to a `.trash-<time>-<id>` folder in
 * ~/.zerog/instances; nothing is deleted outright and folders elsewhere are never moved.
 */

export const MAX_INSTANCES = 20;
export const MAX_INSTANCE_ARGS = 8;
export const MAX_INSTANCE_NAME = 40;
export const INSTANCE_ENV_KEYS: readonly InstanceEnvKey[] = ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'ALL_PROXY'];

const ID = /^[0-9a-f]{8}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/** Control, zero-width and bidirectional-override characters: nothing a name needs, and they can disguise one. */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const MAX_PATH = 1024;
const PROCESS_TTL_MS = 2000;
const POWERSHELL = win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
/** Case-insensitive file systems (Windows, macOS by default): path comparisons ignore case. */
const FOLD_CASE = process.platform === 'win32' || process.platform === 'darwin';

/** A folder on this computer's own disks, written the Windows or the POSIX way; never a network share or a device path. */
const localFolder = (v: string) => /^([A-Za-z]:[\\/]|\/)/.test(v) && !isNetworkOrDevicePath(v);
const oneOf =
  (...values: string[]) =>
  (v: string) =>
    values.includes(v.toLowerCase());

/**
 * The only extra arguments an instance takes: Antigravity's own options and the Chromium switches
 * people add for display, GPU, language, extensions and proxy trouble, each with the values it may
 * have (null: a switch with no value). Everything else is refused. A list of what to refuse can never
 * be complete: Chromium has switches that run another program for every process it starts
 * (--renderer-cmd-prefix, --gpu-launcher, --utility-cmd-prefix), turn off its sandbox, its
 * certificate checks or the same-origin policy, load unpacked extensions, rewrite DNS answers, or
 * open a debugger to other programs and web pages. --user-data-dir is ZeroG's to set.
 */
const ALLOWED_FLAGS: ReadonlyMap<string, ((value: string) => boolean) | null> = new Map<string, ((value: string) => boolean) | null>([
  // Display and GPU
  ['disable-gpu', null],
  ['disable-gpu-compositing', null],
  ['disable-software-rasterizer', null],
  ['disable-lcd-text', null],
  ['disable-smooth-scrolling', null],
  ['force-device-scale-factor', (v) => /^\d{1,2}(\.\d{1,3})?$/.test(v) && Number(v) > 0],
  ['force-color-profile', (v) => /^[a-z0-9-]{1,40}$/i.test(v)],
  ['use-gl', oneOf('desktop', 'egl', 'angle', 'swiftshader')],
  ['use-angle', oneOf('default', 'd3d9', 'd3d11', 'd3d11on12', 'warp', 'gl', 'gles', 'metal', 'vulkan', 'swiftshader')],
  ['ozone-platform', oneOf('x11', 'wayland')],
  ['ozone-platform-hint', oneOf('auto', 'x11', 'wayland')],
  ['enable-wayland-ime', null],
  ['force-renderer-accessibility', null],
  ['disable-renderer-accessibility', null],
  // Language
  ['lang', (v) => /^[a-z]{2,3}([-_][a-z0-9]{2,8}){0,3}$/i.test(v)],
  ['locale', (v) => /^[a-z]{2,3}([-_][a-z0-9]{2,8}){0,3}$/i.test(v)],
  // Antigravity's own (those of VS Code)
  ['extensions-dir', localFolder],
  ['disable-extensions', null],
  ['disable-extension', (v) => /^[a-z0-9][\w-]*\.[a-z0-9][\w.-]*$/i.test(v) && v.length <= 200],
  ['profile', (v) => /^[\p{L}\p{N}._-]{1,64}$/u.test(v)],
  ['new-window', null],
  ['skip-welcome', null],
  ['skip-release-notes', null],
  ['disable-telemetry', null],
  ['disable-crash-reporter', null],
  ['disable-updates', null],
  ['sync', oneOf('on', 'off')],
  ['max-memory', (v) => /^\d{1,6}$/.test(v)],
  ['log', (v) => /^([a-z0-9][\w-]*\.[a-z0-9][\w.-]*:)?(trace|debug|info|warn|warning|error|critical|off)$/i.test(v)],
  ['verbose', null],
  // Network: a proxy without credentials (Chromium takes none on its command line), what bypasses it, no HTTP/2
  ['proxy-server', (v) => /^[A-Za-z0-9.:;=/_[\]-]{1,1024}$/.test(v)],
  ['proxy-bypass-list', (v) => /^[A-Za-z0-9.*:;,_<>[\]/-]{1,2048}$/.test(v)],
  ['no-proxy-server', null],
  ['disable-http2', null],
]);
const PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks:', 'socks4:', 'socks4a:', 'socks5:', 'socks5h:']);

export class InstanceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const bad = (message: string) => new InstanceError(400, 'bad_param', message);

/** What is kept in instances.json. */
interface InstanceRecord {
  id: string;
  name: string;
  dataDir: string;
  args?: string[];
  workspace?: string;
  env?: InstanceEnv;
  createdAt: string;
  lastLaunchedAt?: string;
}

export interface ProcessEntry {
  pid: number;
  command: string;
}

/** Runs a program (never through a shell) and returns what it printed; `env` adds variables. */
export type ProcessRunner = (file: string, args: string[], env?: Record<string, string>) => Promise<string>;

export interface SpawnedChild {
  once(event: 'spawn', listener: () => void): unknown;
  once(event: 'error', listener: (error: Error) => void): unknown;
  once(event: 'exit', listener: (code: number | null) => void): unknown;
  unref(): void;
}

export interface InstanceSpawnOptions {
  detached: true;
  stdio: 'ignore';
  env: NodeJS.ProcessEnv;
  cwd: string;
  windowsHide: false;
}

export type InstanceSpawn = (file: string, args: string[], options: InstanceSpawnOptions) => SpawnedChild;

export interface InstanceManagerOptions {
  home: string;
  platform: NodeJS.Platform;
  /** Antigravity.exe on Windows, the .app bundle on macOS, the binary on Linux (findAntigravityExe). */
  exe: () => Promise<string | null>;
  spawn?: InstanceSpawn;
  /** Runs PowerShell (Windows) or ps (macOS, Linux) to list processes, and PowerShell to close windows. */
  run?: ProcessRunner;
  /** macOS / Linux stop. */
  kill?: (pid: number, signal: NodeJS.Signals) => void;
  now?: () => Date;
  /** The environment instances start from (cleaned first). */
  env?: NodeJS.ProcessEnv;
  /** How long a process listing is reused by list(); launch, stop and remove always read afresh. */
  processTtlMs?: number;
}

// ── Validation ────────────────────────────────────────────────────────

/** A display name: invisible characters, path separators and characters Windows refuses in file names are replaced. */
export function cleanInstanceName(value: unknown): string {
  if (typeof value !== 'string') throw bad('name must be text');
  const name = value
    .normalize('NFC')
    .replace(INVISIBLE, ' ')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+/, '')
    .trim();
  if (!name) throw bad('name is empty');
  if ([...name].length > MAX_INSTANCE_NAME) throw bad(`name is longer than ${MAX_INSTANCE_NAME} characters`);
  return name;
}

/** The extra arguments an instance takes, as the panel lists them: `--flag`, or `--flag=…` for one with a value. */
export const ALLOWED_INSTANCE_ARGS: readonly string[] = [...ALLOWED_FLAGS].map(([name, value]) => (value ? `--${name}=…` : `--${name}`));

/** Every argument a list holds, trimmed, each `--flag` or `--flag=value` on one line; what they are is checked apart. */
function argList(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw bad('args must be a list');
  if (value.length > MAX_INSTANCE_ARGS) throw bad(`at most ${MAX_INSTANCE_ARGS} extra arguments`);
  return value.map((raw) => {
    if (typeof raw !== 'string') throw bad('each argument must be text');
    const arg = raw.trim();
    const shown = JSON.stringify(arg.slice(0, 60));
    if (!arg || arg.length > MAX_PATH || CONTROL.test(arg) || arg.includes('"')) throw bad(`argument ${shown} is empty, too long, or has a line break or a double quote`);
    if (!/^--[A-Za-z0-9][A-Za-z0-9-]*(=.*)?$/.test(arg)) throw bad(`argument ${shown} is not --flag or --flag=value`);
    return arg;
  });
}

/** Why an argument of the right shape is not taken (see ALLOWED_FLAGS), or null when it is. */
function argRefusal(arg: string): string | null {
  const eq = arg.indexOf('=');
  // Chromium reads switch names without regard to case on Windows: so does this check.
  const name = (eq < 0 ? arg.slice(2) : arg.slice(2, eq)).toLowerCase();
  const value = eq < 0 ? null : arg.slice(eq + 1);
  if (!ALLOWED_FLAGS.has(name)) return `--${name} is not one of the arguments an instance takes (${ALLOWED_INSTANCE_ARGS.join(' ')})`;
  const check = ALLOWED_FLAGS.get(name);
  if (!check) return value === null ? null : `--${name} takes no value`;
  if (value === null || !check(value)) return name === 'extensions-dir' ? '--extensions-dir needs an absolute folder on this computer (not a network share)' : `--${name} has a value it cannot take: ${JSON.stringify((value ?? '').slice(0, 60))}`;
  return null;
}

/**
 * Extra Antigravity arguments: at most 8, each `--flag` or `--flag=value` on one line, and only
 * those ALLOWED_FLAGS lists, with a value it takes (400 `arg_not_allowed` otherwise).
 */
export function cleanInstanceArgs(value: unknown): string[] {
  return argList(value).map((arg) => {
    const refusal = argRefusal(arg);
    if (refusal) throw new InstanceError(400, 'arg_not_allowed', refusal);
    return arg;
  });
}

/**
 * Stored arguments split into those passed at launch and those this version no longer takes
 * (saved by an earlier ZeroG, before only listed arguments were taken). Refused ones stay in
 * instances.json and are reported, but never passed; saving the instance's arguments replaces them.
 */
export function splitInstanceArgs(args: readonly string[] | undefined): { passed: string[]; refused: string[] } {
  const passed: string[] = [];
  const refused: string[] = [];
  for (const arg of args ?? []) (argRefusal(arg) ? refused : passed).push(arg);
  return { passed, refused };
}

function cleanProxyUrl(key: InstanceEnvKey, value: string): string {
  const usage = `${key} must be a proxy URL such as http://127.0.0.1:8080 or socks5://127.0.0.1:1080`;
  if (value.length > 2048 || /[\s"]/.test(value) || CONTROL.test(value)) throw bad(usage);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw bad(usage);
  }
  if (!PROXY_PROTOCOLS.has(url.protocol) || !url.hostname) throw bad(usage);
  // ZeroG keeps no secrets in its files; a password here would sit in instances.json as plain text.
  if (url.username || url.password) throw bad(`${key}: a user name or password in the proxy URL is not accepted (it would be stored as plain text)`);
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) throw bad(`${key}: a proxy URL has no path, query or fragment`);
  return value;
}

function cleanNoProxy(value: string): string {
  const entries = value
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  if (!entries.length || entries.length > 64 || value.length > 2048 || entries.some((e) => !/^[A-Za-z0-9.*_:[\]/-]{1,253}$/.test(e))) {
    throw bad('NO_PROXY must be a comma-separated list of host names, domains (.example.com), addresses or *');
  }
  return entries.join(',');
}

/** Proxy variables only; empty values are dropped. */
export function cleanInstanceEnv(value: unknown): InstanceEnv {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw bad('env must be an object');
  const out: InstanceEnv = {};
  for (const [rawKey, raw] of Object.entries(value as Record<string, unknown>)) {
    const key = rawKey.toUpperCase() as InstanceEnvKey;
    if (!INSTANCE_ENV_KEYS.includes(key)) throw bad(`only ${INSTANCE_ENV_KEYS.join(', ')} can be set`);
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'string') throw bad(`${key} must be text`);
    const v = raw.trim();
    if (!v) continue;
    out[key] = key === 'NO_PROXY' ? cleanNoProxy(v) : cleanProxyUrl(key, v);
  }
  return out;
}

/** An absolute path on this computer, normalised; never one that could pass as a flag. */
function cleanAbsolutePath(value: unknown, what: string): string {
  if (typeof value !== 'string') throw bad(`${what} must be text`);
  if (!value || value.length > MAX_PATH || CONTROL.test(value) || value.includes('"')) throw bad(`${what} is not a usable path`);
  const absolute = process.platform === 'win32' ? /^([a-zA-Z]:[\\/]|\\\\[^\\/]+[\\/])/.test(value) : isAbsolute(value);
  if (!absolute) throw bad(`${what} must be an absolute path`);
  return resolve(value);
}

async function isDirectory(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() ?? false;
}

async function cleanWorkspace(value: unknown): Promise<string | undefined> {
  if (value === undefined || value === null || value === '') return undefined;
  const path = cleanAbsolutePath(value, 'workspace');
  if (!(await isDirectory(path))) throw new InstanceError(400, 'workspace_missing', 'workspace must be an existing folder');
  return path;
}

function fold(path: string): string {
  return FOLD_CASE ? path.toLowerCase() : path;
}

function samePath(a: string, b: string): boolean {
  return fold(resolve(a)) === fold(resolve(b));
}

/** `child` is strictly inside `parent`. */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(fold(resolve(parent)), fold(resolve(child)));
  return !!rel && rel.split(sep)[0] !== '..' && !isAbsolute(rel);
}

/** Antigravity's own profile (the default instance's user data). */
export function antigravityProfileDir(platform: NodeJS.Platform, home: string, env: NodeJS.ProcessEnv): string {
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Antigravity');
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Antigravity');
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Antigravity');
}

/** A stored entry, checked again on load: a hand-edited file gets no further than the API would. */
function parseRecord(item: unknown): InstanceRecord | null {
  try {
    if (!item || typeof item !== 'object') return null;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || !ID.test(r.id) || typeof r.createdAt !== 'string') return null;
    // Arguments of the right shape are kept even when no longer taken: splitInstanceArgs leaves those out at launch.
    const args = argList(r.args);
    const env = cleanInstanceEnv(r.env);
    const workspace = r.workspace === undefined || r.workspace === null ? undefined : cleanAbsolutePath(r.workspace, 'workspace');
    return {
      id: r.id,
      name: cleanInstanceName(r.name),
      dataDir: cleanAbsolutePath(r.dataDir, 'dataDir'),
      ...(args.length ? { args } : {}),
      ...(workspace ? { workspace } : {}),
      ...(Object.keys(env).length ? { env } : {}),
      createdAt: r.createdAt,
      ...(typeof r.lastLaunchedAt === 'string' ? { lastLaunchedAt: r.lastLaunchedAt } : {}),
    };
  } catch {
    return null;
  }
}

// ── Processes ─────────────────────────────────────────────────────────

/** Wraps a PowerShell script for -EncodedCommand (UTF-8 output, stop on errors). */
export function powerShellArgs(script: string): string[] {
  const prelude = "$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n";
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(prelude + script, 'utf16le').toString('base64')];
}

const WIN_LIST_SCRIPT = `$list = @(Get-CimInstance Win32_Process -Filter "Name='Antigravity.exe'" | Where-Object { $_.CommandLine } | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; cmd = [string]$_.CommandLine } })
ConvertTo-Json -InputObject $list -Compress`;

/** Asks each process's main window to close, as clicking its close button would; pids come in ZEROG_PS_INPUT. */
const WIN_STOP_SCRIPT = `$in = $env:ZEROG_PS_INPUT | ConvertFrom-Json
$asked = 0
foreach ($id in @($in.pids)) {
  $p = Get-Process -Id ([int]$id) -ErrorAction SilentlyContinue
  if ($p -and $p.ProcessName -ieq 'Antigravity' -and $p.MainWindowHandle -ne 0) { if ($p.CloseMainWindow()) { $asked++ } }
}
ConvertTo-Json -InputObject @{ asked = $asked } -Compress`;

function lastJsonLine(text: string): unknown {
  const line = text.split(/\r?\n/).filter((l) => l.trim()).pop() ?? 'null';
  return JSON.parse(line) as unknown;
}

/** Antigravity's processes with their command lines: Win32_Process on Windows, ps elsewhere. */
export async function listProcesses(platform: NodeJS.Platform, run: ProcessRunner): Promise<ProcessEntry[]> {
  if (platform === 'win32') {
    const value = lastJsonLine(await run(POWERSHELL, powerShellArgs(WIN_LIST_SCRIPT)));
    const items = Array.isArray(value) ? value : value ? [value] : [];
    return items.flatMap((p: { pid?: unknown; cmd?: unknown }) => (Number.isInteger(p?.pid) && typeof p.cmd === 'string' ? [{ pid: p.pid as number, command: p.cmd }] : []));
  }
  // -ww: never cut long command lines. Linux ps reads -e as "every process"; macOS ps reads it as "show the environment".
  const out = platform === 'darwin' ? await run('/bin/ps', ['-ww', '-axo', 'pid=,command=']) : await run('ps', ['-ww', '-eo', 'pid=,args=']);
  return out.split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(.*?)\s*$/.exec(line);
    return m ? [{ pid: Number(m[1]), command: m[2]! }] : [];
  });
}

/** The program a ps command line runs (what comes before the first option). */
function programOf(command: string): string {
  const i = command.search(/\s-/);
  return i < 0 ? command : command.slice(0, i);
}

/**
 * Main processes of the instance that uses `dataDir`: the command line holds exactly
 * `--user-data-dir=<dataDir>` (not a longer path that starts the same) and no `--type=`
 * (renderers, GPU and utility processes carry one). On Windows the comparison ignores case and
 * slash direction; on macOS and Linux the program must be Antigravity's own binary (not `open`).
 */
export function matchInstance(processes: readonly ProcessEntry[], dataDir: string, platform: NodeJS.Platform): number[] {
  const windows = platform === 'win32';
  const norm = (s: string) => (windows ? s.replace(/\//g, '\\').toLowerCase() : s);
  const needle = norm(`--user-data-dir=${dataDir}`);
  const edge = windows ? /[\s"]/ : /\s/;
  const pids: number[] = [];
  for (const p of processes) {
    const command = norm(p.command);
    if (/(^|[\s"])--type=/.test(command)) continue;
    let found = false;
    for (let at = command.indexOf(needle); at >= 0 && !found; at = command.indexOf(needle, at + 1)) {
      const before = at === 0 ? ' ' : command[at - 1]!;
      const after = command[at + needle.length];
      found = edge.test(before) && (after === undefined || edge.test(after));
    }
    if (!found) continue;
    if (!windows) {
      const program = programOf(p.command);
      const ours = platform === 'darwin' ? /antigravity[^/]*\.app\/Contents\/MacOS\/[^/]+$/i.test(program) : /antigravity/i.test(posix.basename(program));
      if (!ours) continue;
    }
    pids.push(p.pid);
  }
  return pids;
}

// ── Launch ────────────────────────────────────────────────────────────

/**
 * The environment an instance starts with: nothing of Antigravity's, ZeroG's or the editor's
 * own (Antigravity starts ZeroG with ELECTRON_RUN_AS_NODE=1, which would make the instance a
 * bare Node process), plus the instance's proxy variables. On macOS and Linux each proxy variable
 * is set in both spellings (HTTPS_PROXY and https_proxy), as tools read one or the other.
 */
export function instanceEnv(base: NodeJS.ProcessEnv, extra: InstanceEnv | undefined, platform: NodeJS.Platform): NodeJS.ProcessEnv {
  const set = Object.entries(extra ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string');
  const replaced = new Set(set.map(([k]) => k.toLowerCase()));
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined || /^(ELECTRON_|ANTIGRAVITY_|ZEROG_|VSCODE_)/i.test(k) || replaced.has(k.toLowerCase())) continue;
    out[k] = v;
  }
  for (const [k, v] of set) {
    out[k] = v;
    if (platform !== 'win32') out[k.toLowerCase()] = v;
  }
  return out;
}

/**
 * How an instance is started, per system. Windows and Linux run the program directly; macOS goes
 * through `open -n` (a new copy of the app even though Antigravity is already running). `open`
 * hands the app LaunchServices' environment rather than its own, so the proxy variables travel as
 * `--env`. Only the extra arguments an instance takes are passed (splitInstanceArgs). The workspace
 * comes last; it is an absolute path, so it can never read as an option.
 */
export function launchCommand(
  platform: NodeJS.Platform,
  exe: string,
  instance: { dataDir: string; args?: string[]; workspace?: string; env?: InstanceEnv },
  baseEnv: NodeJS.ProcessEnv,
  home: string,
): { file: string; args: string[]; options: InstanceSpawnOptions } {
  const appArgs = [`--user-data-dir=${instance.dataDir}`, ...splitInstanceArgs(instance.args).passed, ...(instance.workspace ? [instance.workspace] : [])];
  const env = instanceEnv(baseEnv, instance.env, platform);
  if (platform === 'darwin') {
    const envFlags = Object.entries(instance.env ?? {}).flatMap(([k, v]) => (typeof v === 'string' ? ['--env', `${k}=${v}`] : []));
    return { file: '/usr/bin/open', args: ['-n', '-a', exe, ...envFlags, '--args', ...appArgs], options: { detached: true, stdio: 'ignore', env, cwd: home, windowsHide: false } };
  }
  return { file: exe, args: appArgs, options: { detached: true, stdio: 'ignore', env, cwd: platform === 'win32' ? dirname(exe) : home, windowsHide: false } };
}

/** Resolves once the program is running (or, for `open`, once it reports success). */
function started(child: SpawnedChild, waitForExit: boolean, timeoutMs = 15_000): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => (waitForExit ? reject(new Error('open did not finish')) : resolvePromise()), timeoutMs);
    child.once('error', (error: Error) => {
      clearTimeout(timer);
      reject(error);
    });
    if (waitForExit) {
      child.once('exit', (code: number | null) => {
        clearTimeout(timer);
        if (code === 0) resolvePromise();
        else reject(new Error(`open could not start Antigravity (exit ${String(code)})`));
      });
    } else {
      child.once('spawn', () => {
        clearTimeout(timer);
        resolvePromise();
      });
    }
  });
}

const runFile: ProcessRunner = (file, args, env) =>
  new Promise((resolvePromise, reject) => {
    execFile(file, args, { timeout: 20_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true, ...(env ? { env: { ...process.env, ...env } } : {}) }, (error, stdout, stderr) => {
      if (error) reject(new Error((String(stderr).trim() || error.message).split('\n')[0]!.slice(0, 300)));
      else resolvePromise(String(stdout));
    });
  });

const spawnDetached: InstanceSpawn = (file, args, options) => spawn(file, args, options);

// ── Manager ───────────────────────────────────────────────────────────

export class InstanceManager {
  /** ~/.zerog/instances */
  readonly root: string;
  private readonly file: string;
  private readonly home: string;
  private readonly platform: NodeJS.Platform;
  private readonly exe: () => Promise<string | null>;
  private readonly spawnFn: InstanceSpawn;
  private readonly run: ProcessRunner;
  private readonly kill: (pid: number, signal: NodeJS.Signals) => void;
  private readonly now: () => Date;
  private readonly env: NodeJS.ProcessEnv;
  private readonly processTtlMs: number;
  private records: InstanceRecord[] = [];
  /** The file was written by a newer ZeroG: read nothing, change nothing. */
  private foreign = false;
  private loading: Promise<void> | undefined;
  private chain: Promise<void> = Promise.resolve();
  private procCache: { at: number; list: ProcessEntry[] } | undefined;

  constructor(opts: InstanceManagerOptions) {
    this.home = opts.home;
    this.platform = opts.platform;
    this.root = join(opts.home, '.zerog', 'instances');
    this.file = join(opts.home, '.zerog', 'instances.json');
    this.exe = opts.exe;
    this.spawnFn = opts.spawn ?? spawnDetached;
    this.run = opts.run ?? runFile;
    this.kill = opts.kill ?? ((pid, signal) => process.kill(pid, signal));
    this.now = opts.now ?? (() => new Date());
    this.env = opts.env ?? process.env;
    this.processTtlMs = opts.processTtlMs ?? PROCESS_TTL_MS;
  }

  get supported(): boolean {
    return this.platform === 'win32' || this.platform === 'darwin' || this.platform === 'linux';
  }

  /** Antigravity's program, or null when it was not found. */
  antigravity(): Promise<string | null> {
    return this.exe();
  }

  async list(): Promise<{ processes: 'ok' | 'unavailable'; instances: InstanceInfo[] }> {
    await this.load();
    if (!this.records.length) return { processes: 'ok', instances: [] };
    const procs = await this.processes(false).catch(() => null);
    return {
      processes: procs ? 'ok' : 'unavailable',
      instances: this.records.map((r) => this.view(r, procs ? matchInstance(procs, r.dataDir, this.platform) : [])),
    };
  }

  create(input: unknown): Promise<InstanceInfo> {
    return this.exclusive(async () => {
      if (!input || typeof input !== 'object') throw bad('expected an object');
      const i = input as Record<string, unknown>;
      if (this.records.length >= MAX_INSTANCES) throw new InstanceError(409, 'too_many', `at most ${MAX_INSTANCES} instances`);
      const name = this.freeName(cleanInstanceName(i.name));
      const args = cleanInstanceArgs(i.args);
      const env = cleanInstanceEnv(i.env);
      const workspace = await cleanWorkspace(i.workspace);
      const id = await this.newId();
      const dataDir = i.dataDir === undefined || i.dataDir === null || i.dataDir === '' ? join(this.root, id) : await this.cleanDataDir(i.dataDir);
      const record: InstanceRecord = {
        id,
        name,
        dataDir,
        ...(args.length ? { args } : {}),
        ...(workspace ? { workspace } : {}),
        ...(Object.keys(env).length ? { env } : {}),
        createdAt: this.now().toISOString(),
      };
      await this.commit([...this.records, record]);
      return this.view(record, []);
    });
  }

  /** Name, arguments, workspace and proxies; the data folder is fixed. Takes effect at the next launch. */
  update(id: string, patch: unknown): Promise<InstanceInfo> {
    return this.exclusive(async () => {
      const current = this.find(id);
      if (!patch || typeof patch !== 'object') throw bad('expected an object');
      const p = patch as Record<string, unknown>;
      if (p.dataDir !== undefined && p.dataDir !== current.dataDir) throw bad('the data folder of an instance cannot be changed; create a new instance instead');
      const next: InstanceRecord = { ...current };
      if (p.name !== undefined) next.name = this.freeName(cleanInstanceName(p.name), id);
      if (p.args !== undefined) {
        const args = cleanInstanceArgs(p.args);
        if (args.length) next.args = args;
        else delete next.args;
      }
      if (p.env !== undefined) {
        const env = cleanInstanceEnv(p.env);
        if (Object.keys(env).length) next.env = env;
        else delete next.env;
      }
      if (p.workspace !== undefined) {
        const workspace = await cleanWorkspace(p.workspace);
        if (workspace) next.workspace = workspace;
        else delete next.workspace;
      }
      await this.commit(this.records.map((r) => (r.id === id ? next : r)));
      const procs = await this.processes(false).catch(() => null);
      return this.view(next, procs ? matchInstance(procs, next.dataDir, this.platform) : []);
    });
  }

  /**
   * Forgets an instance; refused while it runs. With deleteData its folder is moved to
   * ~/.zerog/instances/.trash-<time>-<id>, and only when it is inside ~/.zerog/instances.
   */
  remove(id: string, opts: { deleteData: boolean }): Promise<{ data: 'kept' | 'trashed' | 'missing' | 'outside'; trash?: string }> {
    return this.exclusive(async () => {
      const record = this.find(id);
      let procs: ProcessEntry[] | null = null;
      try {
        procs = await this.processes(true);
      } catch (error) {
        // Without a process list nothing proves the folder is free: keep it.
        if (opts.deleteData) throw new InstanceError(503, 'process_list_failed', `could not check whether the instance is running: ${(error as Error).message}`);
      }
      if (procs && matchInstance(procs, record.dataDir, this.platform).length) throw new InstanceError(409, 'running', 'close this instance before removing it');
      let data: 'kept' | 'trashed' | 'missing' | 'outside' = 'kept';
      let trash: string | undefined;
      if (opts.deleteData) {
        if (!isInside(this.root, record.dataDir) || basename(record.dataDir).startsWith('.trash-')) data = 'outside';
        else if (!(await lstat(record.dataDir).catch(() => null))) data = 'missing';
        else {
          trash = join(this.root, `.trash-${this.now().toISOString().replace(/[:.]/g, '-')}-${record.id}`);
          try {
            await renameWhenFree(record.dataDir, trash);
          } catch (error) {
            throw new InstanceError(409, 'data_busy', `the data folder could not be moved (a program may still be using it): ${(error as Error).message}`);
          }
          data = 'trashed';
        }
      }
      await this.commit(this.records.filter((r) => r.id !== id));
      return { data, ...(trash ? { trash } : {}) };
    });
  }

  /**
   * Starts the instance, detached; if it already runs, Antigravity hands the request to that window.
   * Stored arguments this version no longer takes are left out and named in `skippedArgs`.
   */
  launch(id: string): Promise<{ alreadyRunning: boolean; skippedArgs?: string[] }> {
    return this.exclusive(async () => {
      const record = this.find(id);
      if (!this.supported) throw new InstanceError(501, 'unsupported', 'instances need Windows, macOS or Linux');
      const exe = await this.exe();
      if (!exe) throw new InstanceError(503, 'no_antigravity', 'Antigravity was not found on this computer');
      if (CONTROL.test(exe)) throw new InstanceError(500, 'no_antigravity', "Antigravity's path contains a control character");
      if (record.workspace && !(await isDirectory(record.workspace))) throw new InstanceError(409, 'workspace_missing', `the workspace folder no longer exists: ${record.workspace}`);
      const procs = await this.processes(true).catch(() => null);
      const alreadyRunning = !!procs && matchInstance(procs, record.dataDir, this.platform).length > 0;
      await mkdir(record.dataDir, { recursive: true });
      const { file, args, options } = launchCommand(this.platform, exe, record, this.env, this.home);
      try {
        const child = this.spawnFn(file, args, options);
        await started(child, this.platform === 'darwin');
        child.unref();
      } catch (error) {
        throw new InstanceError(500, 'launch_failed', `Antigravity could not be started: ${(error as Error).message}`);
      } finally {
        this.procCache = undefined;
      }
      const at = this.now().toISOString();
      await this.commit(this.records.map((r) => (r.id === id ? { ...r, lastLaunchedAt: at } : r)));
      const { refused } = splitInstanceArgs(record.args);
      return { alreadyRunning, ...(refused.length ? { skippedArgs: refused } : {}) };
    });
  }

  /**
   * Closes the instance the way the user would, so unsaved-changes prompts still appear.
   * Windows: asks the main window of each main process to close (an instance with several
   * windows has its other windows closed by the user). macOS, Linux: SIGTERM to the main process,
   * which Electron treats as a request to quit.
   */
  async stop(id: string): Promise<{ asked: number; pids: number[] }> {
    await this.load();
    const record = this.find(id);
    let procs: ProcessEntry[];
    try {
      procs = await this.processes(true);
    } catch (error) {
      throw new InstanceError(503, 'process_list_failed', `could not read the process list: ${(error as Error).message}`);
    }
    const pids = matchInstance(procs, record.dataDir, this.platform);
    if (!pids.length) throw new InstanceError(409, 'not_running', 'this instance is not running');
    let asked = 0;
    try {
      if (this.platform === 'win32') {
        const value = lastJsonLine(await this.run(POWERSHELL, powerShellArgs(WIN_STOP_SCRIPT), { ZEROG_PS_INPUT: JSON.stringify({ pids }) })) as { asked?: unknown } | null;
        asked = typeof value?.asked === 'number' ? value.asked : 0;
      } else {
        for (const pid of pids) {
          try {
            this.kill(pid, 'SIGTERM');
            asked++;
          } catch {
            // Gone in the meantime.
          }
        }
      }
    } finally {
      this.procCache = undefined;
    }
    return { asked, pids };
  }

  // ── internals ──

  private load(): Promise<void> {
    this.loading ??= (async () => {
      const raw = await readJson(this.file);
      if (!raw || typeof raw !== 'object') return;
      const file = raw as { version?: unknown; instances?: unknown };
      if (typeof file.version === 'number' && file.version > 1) {
        this.foreign = true;
        return;
      }
      if (!Array.isArray(file.instances)) return;
      const list: InstanceRecord[] = [];
      for (const item of file.instances) {
        const record = parseRecord(item);
        if (record && !list.some((r) => r.id === record.id)) list.push(record);
      }
      this.records = list;
    })().catch((error: unknown) => {
      this.loading = undefined;
      throw error;
    });
    return this.loading;
  }

  /** Changes to the file one at a time: read, check, write. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.chain.then(async () => {
      await this.load();
      return fn();
    });
    this.chain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async commit(next: InstanceRecord[]): Promise<void> {
    if (this.foreign) throw new InstanceError(409, 'newer_file', 'instances.json was written by a newer ZeroG; it is left unchanged');
    await writeFileAtomic(this.file, `${JSON.stringify({ version: 1, instances: next }, null, 2)}\n`);
    this.records = next;
  }

  private find(id: string): InstanceRecord {
    if (typeof id !== 'string' || !ID.test(id)) throw bad('id must be an instance id');
    const record = this.records.find((r) => r.id === id);
    if (!record) throw new InstanceError(404, 'not_found', 'no such instance');
    return record;
  }

  private freeName(name: string, self?: string): string {
    if (this.records.some((r) => r.id !== self && r.name.toLowerCase() === name.toLowerCase())) throw new InstanceError(409, 'name_taken', 'another instance has this name');
    return name;
  }

  private async newId(): Promise<string> {
    for (let i = 0; i < 16; i++) {
      const id = randomBytes(4).toString('hex');
      if (!this.records.some((r) => r.id === id) && !(await lstat(join(this.root, id)).catch(() => null))) return id;
    }
    throw new InstanceError(500, 'internal', 'could not pick a free instance id');
  }

  /**
   * A data folder the user chose: not a root, not the home folder or a folder above it, not
   * Antigravity's own profile, not overlapping ZeroG's instances folder from above or another
   * instance; and new, empty, or already a Chromium profile (it has `Local State`), so Antigravity
   * never fills a folder that holds other files.
   */
  private async cleanDataDir(value: unknown): Promise<string> {
    const dir = cleanAbsolutePath(value, 'dataDir');
    if (dirname(dir) === dir) throw bad('a drive or file-system root cannot be a data folder');
    if (samePath(dir, this.home) || isInside(dir, this.home)) throw bad('the home folder (or a folder above it) cannot be a data folder');
    const profile = antigravityProfileDir(this.platform, this.home, this.env);
    if (samePath(dir, profile) || isInside(dir, profile) || isInside(profile, dir)) throw bad("that is (or overlaps) Antigravity's own profile, which belongs to the default instance");
    if (samePath(dir, this.root) || isInside(dir, this.root)) throw bad("ZeroG's instances folder (or a folder above it) cannot be a data folder");
    if (isInside(this.root, dir) && relative(this.root, dir).split(sep).some((part) => part.startsWith('.trash-'))) throw bad('a trash folder cannot be a data folder');
    if (this.records.some((r) => samePath(dir, r.dataDir) || isInside(dir, r.dataDir) || isInside(r.dataDir, dir))) throw new InstanceError(409, 'data_dir_taken', 'another instance uses (or overlaps) this data folder');
    const info = await lstat(dir).catch(() => null);
    if (info) {
      if (!info.isDirectory()) throw bad('the data folder path is a file');
      const entries = await readdir(dir);
      if (entries.length && !entries.includes('Local State')) throw bad('the data folder must be new, empty, or an existing Antigravity profile');
    }
    return dir;
  }

  private async processes(fresh: boolean): Promise<ProcessEntry[]> {
    const at = Date.now();
    if (!fresh && this.procCache && at - this.procCache.at < this.processTtlMs) return this.procCache.list;
    const list = await listProcesses(this.platform, this.run);
    this.procCache = { at, list };
    return list;
  }

  private view(r: InstanceRecord, pids: number[]): InstanceInfo {
    const { passed, refused } = splitInstanceArgs(r.args);
    return {
      id: r.id,
      name: r.name,
      dataDir: r.dataDir,
      ownData: isInside(this.root, r.dataDir),
      args: passed,
      ...(refused.length ? { refusedArgs: refused } : {}),
      ...(r.workspace ? { workspace: r.workspace } : {}),
      env: r.env ?? {},
      createdAt: r.createdAt,
      ...(r.lastLaunchedAt ? { lastLaunchedAt: r.lastLaunchedAt } : {}),
      running: pids.length > 0,
      pids,
    };
  }
}
