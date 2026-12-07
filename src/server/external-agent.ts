import { randomBytes } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import type { AiProviderConfig, ExternalCliInfo, ExternalSubagentRun, ExternalSubagentTarget } from '../shared/api.js';
import { cleanEnv } from '../native/launch.js';
import { callProvider } from './ai-client.js';
import type { Logger } from './logger.js';

/**
 * External subagent runner supporting:
 * - Local OpenAI Codex CLI (`codex exec --skip-git-repo-check -`)
 * - Local Anthropic Claude Code CLI (`claude -p --output-format text`)
 * - Any configured custom LLM provider (`provider`)
 *
 * Every CLI runs with a fixed argument array and the task on stdin (argv is
 * visible to other users in the process list), a clean environment, a bounded
 * stdout/stderr cap, and a cancelable child process handle. On Windows an npm
 * `.cmd` shim is started as `node <script>`; only when a shim cannot be read
 * does it go through `cmd.exe`, with a quoted path and those fixed arguments.
 */

const OUTPUT_CAP = 512 * 1024;
const MAX_HISTORY = 50;
const DEFAULT_CLI_TIMEOUT_MS = 10 * 60_000;

/** Fixed arguments per CLI: `-` (Codex) and no prompt argument (Claude Code) read the task from stdin. */
export const CLI_ARGS: Record<'codex' | 'claude', readonly string[]> = {
  codex: ['exec', '--skip-git-repo-check', '-'],
  claude: ['-p', '--output-format', 'text'],
};

export function findBinary(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
  exists: (p: string) => boolean = existsSync,
): string | null {
  const override = env[`ZEROG_${name.toUpperCase()}_BIN`];
  if (override && exists(override)) return override;
  const win = platform === 'win32';
  const pathMod = win ? win32 : posix;
  const candidates = win ? [`${name}.cmd`, `${name}.exe`, name] : [name];
  const extraDirs = win
    ? [env.APPDATA ? pathMod.join(env.APPDATA, 'npm') : '', env.LOCALAPPDATA ? pathMod.join(env.LOCALAPPDATA, 'Programs', name) : '']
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
  cwd?: string;
  provider?: AiProviderConfig;
  timeoutMs?: number;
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
}

export class ExternalSubagentManager {
  private readonly runs: ExternalSubagentRun[] = [];
  private readonly procs = new Map<string, ChildProcess>();

  constructor(private readonly deps: ExternalSubagentDeps) {}

  detect(): { codex: ExternalCliInfo; claude: ExternalCliInfo } {
    const codex = findBinary('codex', this.deps.env, this.deps.platform, this.deps.home, this.deps.exists);
    const claude = findBinary('claude', this.deps.env, this.deps.platform, this.deps.home, this.deps.exists);
    return {
      codex: { available: !!codex, ...(codex ? { path: codex } : {}) },
      claude: { available: !!claude, ...(claude ? { path: claude } : {}) },
    };
  }

  list(): ExternalSubagentRun[] {
    return [...this.runs].reverse();
  }

  get(id: string): ExternalSubagentRun | undefined {
    return this.runs.find((r) => r.id === id);
  }

  cancel(id: string): boolean {
    const proc = this.procs.get(id);
    const run = this.get(id);
    if (!run || run.status !== 'running') return false;
    run.status = 'cancelled';
    run.finishedAt = new Date().toISOString();
    if (proc) {
      proc.kill();
      this.procs.delete(id);
    }
    return true;
  }

  private pushRun(run: ExternalSubagentRun): void {
    this.runs.push(run);
    if (this.runs.length > MAX_HISTORY) this.runs.shift();
  }

  /** Starts an external subagent task and returns its tracked record (awaitable via returned promise). */
  async run(input: ExternalSubagentRunInput): Promise<ExternalSubagentRun> {
    const prompt = input.prompt.trim();
    if (!prompt) throw new Error('Prompt is required');
    const id = randomBytes(6).toString('hex');
    const startedAt = new Date().toISOString();
    const record: ExternalSubagentRun = {
      id,
      target: input.target,
      ...(input.provider ? { providerName: input.provider.name, model: input.provider.model } : {}),
      prompt: prompt.slice(0, 400),
      ...(input.cwd ? { cwd: input.cwd } : {}),
      status: 'running',
      startedAt,
      output: '',
    };
    this.pushRun(record);

    if (input.target === 'provider') {
      if (!input.provider) {
        record.status = 'error';
        record.error = 'No custom provider configured or selected';
        record.finishedAt = new Date().toISOString();
        return record;
      }
      try {
        const res = await callProvider(input.provider, {
          system: 'You are an external specialist coding subagent delegated a task from Antigravity. Provide a direct, thorough, structured solution.',
          prompt,
          maxTokens: 4096,
          temperature: 0.2,
          timeoutMs: input.timeoutMs ?? 60_000,
          fetchFn: this.deps.fetchFn,
        });
        record.output = res.text;
        record.model = res.model;
        record.status = 'done';
      } catch (error) {
        record.status = 'error';
        record.error = (error as Error).message.slice(0, 300);
      } finally {
        record.finishedAt = new Date().toISOString();
      }
      this.deps.log.info('subagent', `provider(${input.provider.name}) task ${id} → ${record.status}`);
      return record;
    }

    const cli = this.detect()[input.target];
    if (!cli.available || !cli.path) {
      record.status = 'error';
      record.error = `${input.target} CLI was not found on PATH`;
      record.finishedAt = new Date().toISOString();
      return record;
    }

    // The folder the user confirmed, or the home folder when none was given; never a silent substitute.
    if (input.cwd && !existsSync(input.cwd)) {
      record.status = 'error';
      record.error = 'The working folder was not found';
      record.finishedAt = new Date().toISOString();
      return record;
    }
    const cwd = input.cwd || homedir();
    const env = cleanEnv(this.deps.env ?? process.env);
    const timeoutMs = input.timeoutMs ?? DEFAULT_CLI_TIMEOUT_MS;

    await new Promise<void>((resolve) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      let child: ChildProcess;
      try {
        const plan = planCliSpawn(cli.path!, CLI_ARGS[input.target as 'codex' | 'claude'], {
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
          ...(plan.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
        });
        // The task goes in on stdin, never on the command line; a CLI that exits early must not crash the sidecar.
        child.stdin?.on('error', () => {});
        child.stdin?.end(prompt);
      } catch (error) {
        record.status = 'error';
        record.error = (error as Error).message;
        record.finishedAt = new Date().toISOString();
        resolve();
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
            record.error = (stderr.trim().split('\n')[0] || `${input.target} exited with code ${code}`).slice(0, 240);
          }
        }
        record.finishedAt = new Date().toISOString();
        resolve();
      };
      const timer = setTimeout(() => {
        child.kill();
        finish(null, `${input.target} timed out after ${Math.round(timeoutMs / 1000)}s`);
      }, timeoutMs);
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

    this.deps.log.info('subagent', `${input.target} task ${id} → ${record.status}`);
    return record;
  }
}

