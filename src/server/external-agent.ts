import { randomBytes } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import type { AiProviderConfig, ExternalCliInfo, ExternalSubagentRun, ExternalSubagentTarget } from '../shared/api.js';
import { cleanEnv } from '../native/launch.js';
import { callProvider } from './ai-client.js';
import type { Logger } from './logger.js';

/**
 * External subagent runner supporting:
 * - Local OpenAI Codex CLI (`codex exec ...`)
 * - Local Anthropic Claude Code CLI (`claude -p ... --output-format text`)
 * - Any configured custom LLM provider (`provider`)
 *
 * Every CLI runs directly with an argument array (no shell), clean environment,
 * bounded stdout/stderr cap, and cancelable child process handle.
 */

const OUTPUT_CAP = 512 * 1024;
const MAX_HISTORY = 50;
const DEFAULT_CLI_TIMEOUT_MS = 10 * 60_000;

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

    const args = input.target === 'codex' ? ['exec', '--skip-git-repo-check', prompt] : ['-p', prompt, '--output-format', 'text'];
    const cwd = input.cwd && existsSync(input.cwd) ? input.cwd : homedir();
    const env = cleanEnv(this.deps.env ?? process.env);
    const timeoutMs = input.timeoutMs ?? DEFAULT_CLI_TIMEOUT_MS;

    await new Promise<void>((resolve) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      let child: ChildProcess;
      try {
        child = (this.deps.spawnFn ?? spawn)(cli.path!, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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
