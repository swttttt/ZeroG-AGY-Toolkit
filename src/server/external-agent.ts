import { randomBytes } from 'node:crypto';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import type {
  AiProviderConfig,
  BuiltinCliTarget,
  CustomCliAgentConfig,
  CustomCliAgentSummary,
  ExternalCliDetectionMap,
  ExternalCliInfo,
  ExternalSubagentRun,
  ExternalSubagentTarget,
} from '../shared/api.js';
import { cleanEnv } from '../native/launch.js';
import { killProcessTree, treeSpawnOptions } from '../platform/process-tree.js';
import { callProvider } from './ai-client.js';
import type { Logger } from './logger.js';

/**
 * External subagent runner supporting:
 * - Local OpenAI Codex CLI (`codex exec --skip-git-repo-check -`)
 * - Local Anthropic Claude Code CLI (`claude -p --output-format text`)
 * - Local Google Gemini CLI (`gemini -p . -o text`)
 * - Local Antigravity CLI (`agy --print`) for opt-in external delegation
 * - User-defined custom local CLI profiles (`custom`)
 * - Any configured custom LLM provider (`provider`)
 *
 * Every CLI runs with a fixed argument array and the task on stdin (argv is
 * visible to other users in the process list), a clean environment, a bounded
 * stdout/stderr cap, an anti-recursion depth counter, and a cancelable handle.
 * On Windows an npm `.cmd` shim is started as `node <script>`; only when a shim
 * cannot be read does it go through `cmd.exe`, with a quoted path and those
 * fixed arguments.
 */

const OUTPUT_CAP = 512 * 1024;
const MAX_HISTORY = 50;
const DEFAULT_CLI_TIMEOUT_MS = 10 * 60_000;
const MAX_WAIT_MS = 25_000;
export const MAX_CONCURRENT_RUNS = 5;
export const DELEGATION_DEPTH_ENV = 'ZEROG_DELEGATION_DEPTH';
export const MAX_DELEGATION_DEPTH = 1;

export function readDelegationDepth(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env[DELEGATION_DEPTH_ENV] ?? '0');
  return Number.isInteger(raw) && raw >= 0 ? raw : 0;
}

/** Fixed arguments per CLI: the task always arrives on stdin, never on the command line. */
export const CLI_ARGS: Record<'codex' | 'claude', readonly string[]> = {
  codex: ['exec', '--skip-git-repo-check', '-'],
  claude: ['-p', '--output-format', 'text'],
};

export const ALL_CLI_ARGS: Record<BuiltinCliTarget, readonly string[]> = {
  ...CLI_ARGS,
  gemini: ['-p', '.', '-o', 'text'],
  agy: ['--print'],
};

/** Safe model name for CLI `-m` / `--model` overrides (never starts with `-`, no spaces or shell chars). */
export const CLI_MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,119}$/;

export function isValidCliModel(model: string): boolean {
  return CLI_MODEL_PATTERN.test(model);
}

/** Builds the fixed argument array for a built-in CLI, optionally inserting a validated model override. */
export function buildBuiltinCliArgs(target: BuiltinCliTarget, model?: string): string[] {
  const clean = model?.trim();
  if (!clean) return [...ALL_CLI_ARGS[target]];
  if (!isValidCliModel(clean)) throw new Error('Invalid CLI model name');
  if (target === 'codex') return ['exec', '--skip-git-repo-check', '-m', clean, '-'];
  if (target === 'claude') return ['-p', '--output-format', 'text', '--model', clean];
  if (target === 'gemini') return ['-p', '.', '-o', 'text', '-m', clean];
  return [...ALL_CLI_ARGS[target]];
}

/** Extracts the most meaningful error line from CLI stderr/stdout instead of an early warning line. */
export function extractCliError(stderr: string, stdout: string, fallback: string): string {
  const combined = `${stderr}\n${stdout}`
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = combined.length - 1; i >= 0; i--) {
    const line = combined[i]!;
    if (/^ERROR:/i.test(line) || /"type"\s*:\s*"error"/i.test(line) || /Not logged in|ModelNotFoundError|Error when talking to|Failed to generate/i.test(line)) {
      return line.slice(0, 240);
    }
  }
  const errLines = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return (errLines.at(-1) || fallback).slice(0, 240);
}

/** Compares two `major.minor.patch[-pre]` version strings (>0 if a > b, <0 if a < b). */
export function compareCliVersions(a: string | null, b: string | null): number {
  const parse = (s: string | null) => {
    const m = /(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(s ?? '');
    if (!m) return null;
    return { maj: Number(m[1]), min: Number(m[2]), pat: Number(m[3]), pre: m[4] ?? '' };
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.maj !== pb.maj) return pa.maj - pb.maj;
  if (pa.min !== pb.min) return pa.min - pb.min;
  if (pa.pat !== pb.pat) return pa.pat - pb.pat;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

const APPM_PACKAGES_KEY = 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages';

function execFileText(file: string, args: string[], timeout = 2500): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      resolve(String(stdout ?? ''));
    });
  });
}

/**
 * Finds the newer `codex` binary bundled with Codex Desktop when installed:
 * - Windows: MSIX package `OpenAI.Codex_*` (`<PackageRootFolder>\app\resources\codex.exe`), read via HKCU AppModel registry.
 * - macOS: `/Applications/Codex.app/Contents/Resources/codex` (or `~/Applications/...`).
 */
export async function findDesktopCodexBinary(
  opts: {
    platform?: NodeJS.Platform;
    home?: string;
    exists?: (p: string) => boolean;
    queryReg?: (args: string[]) => Promise<string | null>;
  } = {},
): Promise<string | null> {
  const platform = opts.platform ?? process.platform;
  const home = opts.home ?? homedir();
  const exists = opts.exists ?? existsSync;

  if (platform === 'darwin') {
    for (const p of ['/Applications/Codex.app/Contents/Resources/codex', posix.join(home, 'Applications', 'Codex.app', 'Contents', 'Resources', 'codex')]) {
      if (exists(p)) return p;
    }
    return null;
  }

  if (platform !== 'win32') return null;

  const queryReg = opts.queryReg ?? ((args: string[]) => execFileText('reg.exe', args));
  const listOut = await queryReg(['query', APPM_PACKAGES_KEY, '/k', '/f', 'OpenAI.Codex']);
  if (!listOut) return null;
  const keys = listOut
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^HKEY_CURRENT_USER\\.*\\OpenAI\.Codex_/i.test(l));
  // Highest package version key first when multiple exist.
  keys.sort((a, b) => b.localeCompare(a));
  for (const key of keys) {
    const valOut = await queryReg(['query', key, '/v', 'PackageRootFolder']);
    if (!valOut) continue;
    const m = /PackageRootFolder\s+REG_SZ\s+(.+)/i.exec(valOut);
    const root = m?.[1]?.trim();
    if (!root) continue;
    const candidate = win32.join(root, 'app', 'resources', 'codex.exe');
    if (exists(candidate)) return candidate;
  }
  return null;
}

/** Reads `--version` of a local CLI binary without a shell. */
export async function readCliVersion(
  binary: string,
  opts: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; exists?: (p: string) => boolean; readText?: (p: string) => string } = {},
): Promise<string | null> {
  try {
    const plan = planCliSpawn(binary, ['--version'], opts);
    const args = plan.args;
    const out = await execFileText(plan.file, args, 2500);
    return out?.trim() || null;
  } catch {
    return null;
  }
}

let cachedPreferredCodex: { at: number; path: string | null; version?: string } | null = null;
const CODEX_PROBE_TTL_MS = 5 * 60_000;

/**
 * Picks the best available `codex` binary:
 * 1. Explicit `ZEROG_CODEX_BIN` override always wins.
 * 2. Compares PATH `codex` against Codex Desktop's bundled `codex` and picks the newer version
 *    (so an older global npm/vite-plus CLI does not shadow Codex Desktop's newer GPT-6.x CLI).
 */
export async function resolvePreferredCodexBinary(
  opts: {
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    home?: string;
    exists?: (p: string) => boolean;
    readText?: (p: string) => string;
    queryReg?: (args: string[]) => Promise<string | null>;
    readVersion?: (bin: string) => Promise<string | null>;
    refresh?: boolean;
  } = {},
): Promise<{ path: string | null; version?: string }> {
  const env = opts.env ?? process.env;
  const exists = opts.exists ?? existsSync;
  const override = env.ZEROG_CODEX_BIN;
  if (override && exists(override)) return { path: override };

  const isRealEnv = !opts.exists && !opts.queryReg && !opts.readVersion && !opts.platform && !opts.home && !opts.env;
  if (isRealEnv && !opts.refresh && cachedPreferredCodex && Date.now() - cachedPreferredCodex.at < CODEX_PROBE_TTL_MS) {
    return { path: cachedPreferredCodex.path, ...(cachedPreferredCodex.version ? { version: cachedPreferredCodex.version } : {}) };
  }

  const pathBin = findBinary('codex', env, opts.platform, opts.home, exists);
  const desktopBin = await findDesktopCodexBinary({ platform: opts.platform, home: opts.home, exists, queryReg: opts.queryReg });
  const getVer = opts.readVersion ?? ((b: string) => readCliVersion(b, { platform: opts.platform, env, exists, readText: opts.readText }));

  let chosen: string | null = pathBin ?? desktopBin;
  let version: string | undefined;

  if (pathBin && desktopBin && pathBin.toLowerCase() !== desktopBin.toLowerCase()) {
    const [vPath, vDesk] = await Promise.all([getVer(pathBin), getVer(desktopBin)]);
    if (compareCliVersions(vDesk, vPath) > 0) {
      chosen = desktopBin;
      version = vDesk ?? undefined;
    } else {
      chosen = pathBin;
      version = vPath ?? undefined;
    }
  } else if (chosen) {
    version = (await getVer(chosen)) ?? undefined;
  }

  const out = { path: chosen, ...(version ? { version } : {}) };
  if (isRealEnv) cachedPreferredCodex = { at: Date.now(), ...out };
  return out;
}

export function findBinary(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
  exists: (p: string) => boolean = existsSync,
): string | null {
  const cleanName = name.trim();
  if (!cleanName) return null;
  const override = env[`ZEROG_${cleanName.toUpperCase()}_BIN`];
  if (override && exists(override)) return override;
  const win = platform === 'win32';
  const pathMod = win ? win32 : posix;
  // Explicit path provided (e.g. a custom CLI profile pointing directly at a binary).
  if (cleanName.includes('/') || (win && cleanName.includes('\\'))) {
    return exists(cleanName) ? cleanName : null;
  }
  const hasExt = win && /\.(cmd|exe|bat)$/i.test(cleanName);
  const candidates = win ? (hasExt ? [cleanName] : [`${cleanName}.cmd`, `${cleanName}.exe`, cleanName]) : [cleanName];
  const extraDirs = win
    ? [
        env.APPDATA ? pathMod.join(env.APPDATA, 'npm') : '',
        env.LOCALAPPDATA ? pathMod.join(env.LOCALAPPDATA, 'Programs', cleanName) : '',
        env.LOCALAPPDATA && cleanName.toLowerCase() === 'agy' ? pathMod.join(env.LOCALAPPDATA, 'agy', 'bin') : '',
        pathMod.join(home, '.local', 'bin'),
        pathMod.join(home, '.vite-plus', 'bin'),
      ]
    : [pathMod.join(home, '.local', 'bin'), pathMod.join(home, '.npm-global', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  const pathDirs = (env.PATH ?? env.Path ?? '').split(pathMod.delimiter).filter(Boolean);
  for (const dir of [...pathDirs, ...extraDirs.filter(Boolean)]) {
    for (const c of candidates) {
      const p = pathMod.join(dir, c);
      if (exists(p)) return p;
    }
  }
  return null;
}

export interface CliSpawnPlan {
  file: string;
  args: string[];
  /** Set only for the cmd.exe fallback, whose command line is built here the way Node builds its own for cmd.exe. */
  windowsVerbatimArguments?: true;
}

export interface CliSpawnOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (p: string) => boolean;
  readText?: (p: string) => string;
}

/** Case-insensitive environment lookup (Windows spells PATH as Path, SystemRoot as SYSTEMROOT, …). */
function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const upper = name.toUpperCase();
  for (const [k, v] of Object.entries(env)) if (k.toUpperCase() === upper && v) return v;
  return undefined;
}

/** `"%dp0%\…"` / `"%~dp0\…"`: the paths an npm, pnpm or Yarn shim runs, relative to the shim's folder. */
const SHIM_REF = /"%~?dp0%?\\?([^"%*?<>|\r\n]+)"/gi;
const SHIM_MAX_BYTES = 64 * 1024;

/** What an npm/pnpm/Yarn `.cmd` shim starts: a script for node, a program, or null when it cannot tell. */
function shimTarget(shim: string, exists: (p: string) => boolean, readText: (p: string) => string, depth = 0): { script: string } | { program: string } | null {
  let text: string;
  try {
    text = readText(shim);
  } catch {
    return null;
  }
  if (!text || text.length > SHIM_MAX_BYTES) return null;
  const refs = [...text.matchAll(SHIM_REF)].map((m) => m[1]!.trim()).filter((r) => r && !/^node(\.exe)?$/i.test(r));
  const rel = refs.at(-1);
  if (!rel) return null;
  const full = win32.resolve(win32.dirname(shim), rel);
  if (!exists(full)) return null;
  if (/\.(cmd|bat)$/i.test(full)) return depth < 2 ? shimTarget(full, exists, readText, depth + 1) : null;
  if (/\.exe$/i.test(full)) return { program: full };
  if (/\.[cm]?js$/i.test(full) || !win32.extname(full)) return { script: full };
  return null;
}

/** The node.exe a shim would use: the one beside it, else the first on PATH. */
function shimNode(shim: string, env: NodeJS.ProcessEnv, exists: (p: string) => boolean): string | null {
  const beside = win32.join(win32.dirname(shim), 'node.exe');
  if (exists(beside)) return beside;
  for (const dir of (envValue(env, 'PATH') ?? '').split(';')) {
    const clean = dir.trim().replace(/^"(.*)"$/, '$1');
    if (!clean) continue;
    const p = win32.join(clean, 'node.exe');
    if (exists(p)) return p;
  }
  return null;
}

/** Fixed flags only: anything cmd.exe could read as an operator, a variable or a quote is refused. */
const CMD_SAFE_ARG = /^[A-Za-z0-9_.:=/-]+$/;

/**
 * How to start a CLI that `findBinary` found, without a shell. Node refuses to
 * spawn `.cmd`/`.bat` files directly (EINVAL since 18.20.2/20.12.2,
 * CVE-2024-27980), so on Windows a shim is resolved to the program or
 * `node <script>` it runs. A shim that cannot be read goes through
 * `cmd.exe /d /s /v:off /c` with its path quoted and only fixed flags after it;
 * a path containing `%` or `"` (which cmd.exe would expand or end on) is refused.
 */
export function planCliSpawn(binary: string, args: readonly string[], opts: CliSpawnOptions = {}): CliSpawnPlan {
  const platform = opts.platform ?? process.platform;
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(binary)) return { file: binary, args: [...args] };
  const exists = opts.exists ?? existsSync;
  const readText = opts.readText ?? ((p: string) => readFileSync(p, 'utf8'));
  const env = opts.env ?? process.env;

  const target = shimTarget(binary, exists, readText);
  if (target && 'program' in target) return { file: target.program, args: [...args] };
  if (target) {
    const node = shimNode(binary, env, exists);
    if (node) return { file: node, args: [target.script, ...args] };
  }

  if (/["%\0\r\n]/.test(binary)) throw new Error(`${win32.basename(binary)} cannot be started through cmd.exe: its path contains % or "`);
  for (const a of args) if (!CMD_SAFE_ARG.test(a)) throw new Error(`refusing to pass the argument ${JSON.stringify(a.slice(0, 40))} through cmd.exe`);
  const systemRoot = envValue(env, 'SystemRoot');
  const cmd = systemRoot ? win32.join(systemRoot, 'System32', 'cmd.exe') : (envValue(env, 'ComSpec') ?? 'cmd.exe');
  return { file: cmd, args: ['/d', '/s', '/v:off', '/c', `""${binary}" ${args.join(' ')}"`], windowsVerbatimArguments: true };
}

export interface ExternalSubagentRunInput {
  target: ExternalSubagentTarget;
  prompt: string;
  system?: string;
  cwd?: string;
  /** Optional model override for built-in CLIs (`codex`, `claude`, `gemini`). */
  model?: string;
  provider?: AiProviderConfig;
  customCli?: CustomCliAgentConfig;
  timeoutMs?: number;
  source?: 'ui' | 'mcp';
  depth?: number;
}

export interface ExternalSubagentDeps {
  log: Logger;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  exists?: (p: string) => boolean;
  readText?: (p: string) => string;
  spawnFn?: typeof spawn;
  fetchFn?: typeof fetch;
  maxConcurrent?: number;
  maxDepth?: number;
}

export class ExternalSubagentManager {
  private readonly runs: ExternalSubagentRun[] = [];
  private readonly procs = new Map<string, ChildProcess>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly donePromises = new Map<string, Promise<ExternalSubagentRun>>();
  private readonly waiters = new Map<string, Set<() => void>>();
  private preferredCodexPath: string | null | undefined;
  private preferredCodexPromise: Promise<string | null> | null = null;

  constructor(private readonly deps: ExternalSubagentDeps) {
    // Only probe Codex Desktop on a real host (tests inject exists/spawnFn/env).
    if (!deps.exists && !deps.spawnFn && !deps.platform && !deps.env?.ZEROG_CODEX_BIN) {
      void this.ensurePreferredCodex().catch(() => {});
    }
  }

  /** Resolves the newest installed Codex binary (preferring Codex Desktop when newer than PATH). */
  async ensurePreferredCodex(refresh = false): Promise<string | null> {
    if (this.deps.exists || this.deps.spawnFn || this.deps.platform || this.deps.env?.ZEROG_CODEX_BIN) {
      return this.findOne('codex').path ?? null;
    }
    if (!refresh && this.preferredCodexPath !== undefined) return this.preferredCodexPath;
    if (!refresh && this.preferredCodexPromise) return this.preferredCodexPromise;
    this.preferredCodexPromise = resolvePreferredCodexBinary({ refresh })
      .then((res) => {
        this.preferredCodexPath = res.path;
        if (res.path) this.deps.log.debug('subagent', `preferred codex binary: ${res.path}${res.version ? ` (${res.version})` : ''}`);
        return res.path;
      })
      .finally(() => {
        this.preferredCodexPromise = null;
      });
    return this.preferredCodexPromise;
  }

  private findOne(name: string): ExternalCliInfo {
    if (name === 'codex' && this.preferredCodexPath) {
      return { available: true, path: this.preferredCodexPath };
    }
    const path = findBinary(name, this.deps.env, this.deps.platform, this.deps.home, this.deps.exists);
    return { available: !!path, ...(path ? { path } : {}) };
  }

  detect(): { codex: ExternalCliInfo; claude: ExternalCliInfo } {
    return {
      codex: this.findOne('codex'),
      claude: this.findOne('claude'),
    };
  }

  detectAll(): ExternalCliDetectionMap {
    return {
      codex: this.findOne('codex'),
      claude: this.findOne('claude'),
      gemini: this.findOne('gemini'),
      agy: this.findOne('agy'),
    };
  }

  resolveCustomCli(cli: CustomCliAgentConfig): CustomCliAgentSummary {
    const resolved = findBinary(cli.command, this.deps.env, this.deps.platform, this.deps.home, this.deps.exists);
    return {
      ...cli,
      available: !!resolved,
      ...(resolved ? { resolvedPath: resolved } : {}),
    };
  }

  list(): ExternalSubagentRun[] {
    return [...this.runs].reverse().map((r) => ({ ...r }));
  }

  active(): ExternalSubagentRun[] {
    return this.runs.filter((r) => r.status === 'running').map((r) => ({ ...r }));
  }

  activeCount(): number {
    let n = 0;
    for (const r of this.runs) if (r.status === 'running') n++;
    return n;
  }

  get(id: string): ExternalSubagentRun | undefined {
    const found = this.runs.find((r) => r.id === id);
    return found ? { ...found } : undefined;
  }

  private notifyWaiters(id: string): void {
    const set = this.waiters.get(id);
    if (!set) return;
    this.waiters.delete(id);
    for (const fn of set) fn();
  }

  /** Waits until a run settles or `waitMs` elapses, returning the latest snapshot. */
  async wait(id: string, waitMs = 15_000): Promise<ExternalSubagentRun | undefined> {
    const current = this.runs.find((r) => r.id === id);
    if (!current) return undefined;
    const ms = Math.max(0, Math.min(MAX_WAIT_MS, Math.round(waitMs)));
    if (current.status !== 'running' || ms === 0) return { ...current };
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.waiters.get(id)?.delete(done);
        resolve();
      };
      const set = this.waiters.get(id) ?? new Set<() => void>();
      set.add(done);
      this.waiters.set(id, set);
      const timer = setTimeout(done, ms);
      timer.unref?.();
    });
    return this.get(id);
  }

  /** The CLI and whatever it started: a wrapper's real program and its tools would otherwise keep running. */
  private endProcess(child: ChildProcess): void {
    killProcessTree(child, { platform: this.deps.platform, env: this.deps.env, spawnFn: this.deps.spawnFn });
  }

  cancel(id: string): boolean {
    const proc = this.procs.get(id);
    const ctrl = this.controllers.get(id);
    const run = this.runs.find((r) => r.id === id);
    if (!run || run.status !== 'running') return false;
    run.status = 'cancelled';
    run.finishedAt = new Date().toISOString();
    if (proc) {
      this.endProcess(proc);
      this.procs.delete(id);
    }
    if (ctrl) {
      ctrl.abort();
      this.controllers.delete(id);
    }
    this.notifyWaiters(id);
    return true;
  }

  private pushRun(run: ExternalSubagentRun): void {
    this.runs.push(run);
    if (this.runs.length > MAX_HISTORY) this.runs.shift();
  }

  /**
   * Starts an external subagent asynchronously and returns its tracked record immediately.
   * Callers can poll or long-poll via `wait(id, waitMs)`, or cancel via `cancel(id)`.
   */
  start(input: ExternalSubagentRunInput): ExternalSubagentRun {
    const prompt = input.prompt.trim();
    if (!prompt) throw new Error('Prompt is required');
    const maxConcurrent = this.deps.maxConcurrent ?? MAX_CONCURRENT_RUNS;
    if (this.activeCount() >= maxConcurrent) {
      throw new Error(`Too many external subagents running at once (max ${maxConcurrent})`);
    }
    const depth = Math.max(0, Math.floor(input.depth ?? 0));
    const maxDepth = this.deps.maxDepth ?? MAX_DELEGATION_DEPTH;

    const id = randomBytes(6).toString('hex');
    const startedAt = new Date().toISOString();
    const cliModel = input.model?.trim() || undefined;
    const record: ExternalSubagentRun = {
      id,
      target: input.target,
      ...(input.provider ? { providerId: input.provider.id, providerName: input.provider.name, model: input.provider.model } : {}),
      ...(!input.provider && cliModel ? { model: cliModel } : {}),
      ...(input.customCli ? { cliId: input.customCli.id, cliName: input.customCli.name } : {}),
      prompt: prompt.slice(0, 400),
      ...(input.cwd ? { cwd: input.cwd } : {}),
      ...(input.source ? { source: input.source } : {}),
      ...(depth > 0 ? { depth } : {}),
      status: 'running',
      startedAt,
      output: '',
    };
    this.pushRun(record);

    const failNow = (error: string): ExternalSubagentRun => {
      record.status = 'error';
      record.error = error;
      record.finishedAt = new Date().toISOString();
      this.notifyWaiters(id);
      return { ...record };
    };

    if (depth >= maxDepth) {
      return failNow(`Delegation recursion limit reached (max depth ${maxDepth})`);
    }

    if (input.target === 'provider') {
      if (!input.provider) return failNow('No custom provider configured or selected');
      const provider = input.provider;
      const ctrl = new AbortController();
      this.controllers.set(id, ctrl);
      const job = (async (): Promise<ExternalSubagentRun> => {
        try {
          const res = await callProvider(provider, {
            system: input.system?.trim() || 'You are an external specialist coding subagent delegated a task from Antigravity. Provide a direct, thorough, structured solution.',
            prompt,
            maxTokens: 4096,
            temperature: 0.2,
            timeoutMs: input.timeoutMs ?? 60_000,
            signal: ctrl.signal,
            fetchFn: this.deps.fetchFn,
          });
          if (record.status === 'running') {
            record.output = res.text;
            record.model = res.model;
            if (res.usage) record.usage = res.usage;
            record.status = 'done';
          }
        } catch (error) {
          if (record.status === 'running') {
            record.status = 'error';
            record.error = (error as Error).message.slice(0, 300);
          }
        } finally {
          this.controllers.delete(id);
          if (!record.finishedAt) record.finishedAt = new Date().toISOString();
          this.notifyWaiters(id);
          this.deps.log.info('subagent', `provider(${provider.name}) task ${id} → ${record.status}`);
        }
        return { ...record };
      })();
      this.donePromises.set(id, job);
      void job.finally(() => this.donePromises.delete(id));
      return { ...record };
    }

    let binaryPath: string | null = null;
    let cliArgs: readonly string[] = [];
    let label: string = input.target;
    if (input.target === 'custom') {
      if (!input.customCli) return failNow('No custom CLI profile selected');
      const resolved = this.resolveCustomCli(input.customCli);
      if (!resolved.available || !resolved.resolvedPath) return failNow(`${input.customCli.name} (${input.customCli.command}) was not found on PATH`);
      binaryPath = resolved.resolvedPath;
      cliArgs = input.customCli.args;
      label = input.customCli.name;
    } else {
      const cli = this.detectAll()[input.target];
      if (!cli.available || !cli.path) return failNow(`${input.target} CLI was not found on PATH`);
      binaryPath = cli.path;
      try {
        cliArgs = buildBuiltinCliArgs(input.target, cliModel);
      } catch (error) {
        return failNow((error as Error).message);
      }
    }

    // The folder the user confirmed, or the home folder when none was given; never a silent substitute.
    if (input.cwd && !existsSync(input.cwd)) {
      return failNow('The working folder was not found');
    }
    const cwd = input.cwd || homedir();
    const env = cleanEnv(this.deps.env ?? process.env);
    env[DELEGATION_DEPTH_ENV] = String(depth + 1);
    const timeoutMs = input.timeoutMs ?? DEFAULT_CLI_TIMEOUT_MS;
    const bin = binaryPath;

    const job = new Promise<ExternalSubagentRun>((resolve) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      let child: ChildProcess;
      try {
        const plan = planCliSpawn(bin, cliArgs, {
          platform: this.deps.platform,
          env: this.deps.env,
          exists: this.deps.exists,
          readText: this.deps.readText,
        });
        child = (this.deps.spawnFn ?? spawn)(plan.file, plan.args, {
          cwd,
          env,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
          ...treeSpawnOptions(this.deps.platform),
          ...(plan.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
        });
        // The task goes in on stdin, never on the command line; a CLI that exits early must not crash the sidecar.
        child.stdin?.on('error', () => {});
        child.stdin?.end(prompt);
      } catch (error) {
        record.status = 'error';
        record.error = (error as Error).message;
        record.finishedAt = new Date().toISOString();
        this.notifyWaiters(id);
        resolve({ ...record });
        return;
      }
      this.procs.set(id, child);
      const finish = (code: number | null, errMsg?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.procs.delete(id);
        record.exitCode = code ?? undefined;
        record.output = (stdout || stderr).trim();
        if (record.status === 'running') {
          if (errMsg) {
            record.status = 'error';
            record.error = errMsg;
          } else if (code === 0) {
            record.status = 'done';
          } else {
            record.status = 'error';
            record.error = extractCliError(stderr, stdout, `${label} exited with code ${code}`);
          }
        }
        if (!record.finishedAt) record.finishedAt = new Date().toISOString();
        this.notifyWaiters(id);
        this.deps.log.info('subagent', `${label} task ${id} → ${record.status}`);
        resolve({ ...record });
      };
      const timer = setTimeout(() => {
        this.endProcess(child);
        finish(null, `${label} timed out after ${Math.round(timeoutMs / 1000)}s`);
      }, timeoutMs);
      timer.unref?.();
      child.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < OUTPUT_CAP) stdout += chunk.toString('utf8');
        record.output = stdout;
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < OUTPUT_CAP) stderr += chunk.toString('utf8');
      });
      child.on('error', (err) => finish(null, err.message));
      child.on('close', (code) => finish(code));
    });
    this.donePromises.set(id, job);
    void job.finally(() => this.donePromises.delete(id));
    return { ...record };
  }

  /** Starts an external subagent task and awaits its completion. */
  async run(input: ExternalSubagentRunInput): Promise<ExternalSubagentRun> {
    const started = this.start(input);
    const pending = this.donePromises.get(started.id);
    if (!pending) return started;
    return pending;
  }
}

