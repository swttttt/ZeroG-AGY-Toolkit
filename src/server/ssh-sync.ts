import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join, parse, resolve } from 'node:path';
import { z } from 'zod';
import { killProcessTree } from '../platform/process-tree.js';
import { readJson, writeFileAtomic } from './store/atomic.js';

/**
 * Puts an Antigravity sign-in on a machine Antigravity develops on over SSH.
 *
 * There the Antigravity server has no system keyring and keeps its Google sign-in in
 * ~/.gemini/jetski-standalone-oauth-token (the official CLI `agy`, once set up, reads
 * ~/.gemini/antigravity-cli/antigravity-oauth-token, same JSON). A running server reads the
 * file when it starts, so a new sign-in takes effect after that server restarts.
 *
 * How it runs: `ssh -o BatchMode=yes -o ConnectTimeout=10 … -- <host> sh -s`, started with an
 * argument array (never through a shell), the host validated first. A fixed POSIX sh script
 * goes in on stdin, followed by the sign-in, base64-encoded: no secret is ever on a command
 * line, here or on the remote, and nothing runs until the last line has arrived. The script
 * prints one result line, `ZEROG-SSH {json}`, which is all ZeroG reads back. Errors returned
 * from here are cleaned of anything token-shaped.
 */

// ── hosts ─────────────────────────────────────────────────────────────

export interface SshHost {
  alias: string;
  /** From the alias's own Host block, for display; ssh itself applies the whole config. */
  hostName?: string;
  user?: string;
  port?: number;
}

/** A Host alias we accept: no pattern characters, no leading '-' or '.', nothing a shell would read. */
const ALIAS = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,252}$/;
/** What a user may type: [user@]host[:port], host a name, IPv4 or [IPv6]. */
const TARGET = /^(?:([A-Za-z0-9_][A-Za-z0-9._-]{0,63})@)?([A-Za-z0-9_][A-Za-z0-9._-]{0,252}|\[[0-9A-Fa-f:.]{2,45}\])(?::([0-9]{1,5}))?$/;
const MAX_INCLUDE_DEPTH = 16;
const MAX_CONFIG_FILES = 128;

export interface SshTarget {
  /** As the user gave it; also the key for the log. */
  label: string;
  /** The ssh destination argument: [user@]host. */
  destination: string;
  port?: number;
}

/** The validated target, or null. Strict on purpose: the value ends up on ssh's command line. */
export function parseTarget(input: unknown): SshTarget | null {
  if (typeof input !== 'string' || input.length > 320) return null;
  const m = TARGET.exec(input);
  if (!m) return null;
  const [, user, host, portText] = m;
  const port = portText === undefined ? undefined : Number(portText);
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) return null;
  const bare = host!.startsWith('[') ? host!.slice(1, -1) : host!;
  return { label: input, destination: user ? `${user}@${bare}` : bare, ...(port !== undefined ? { port } : {}) };
}

/** Arguments of one config line: whitespace-separated, double quotes group, an unquoted '#' ends the line. */
function splitArgs(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/"([^"]*)"|(\S+)/g)) {
    if (m[2]?.startsWith('#')) break;
    out.push(m[1] ?? m[2]!);
  }
  return out;
}

function globRegex(segment: string): RegExp {
  const body = segment.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${body}$`);
}

/** Expands '*' and '?' (and [...] classes) the way glob(3) does for Include: sorted, no dot files unless asked. */
async function expandGlob(pattern: string): Promise<string[]> {
  if (!/[*?[]/.test(pattern)) return [pattern];
  const abs = resolve(pattern);
  const { root } = parse(abs);
  let found = [root];
  for (const part of abs.slice(root.length).split(/[\\/]+/).filter(Boolean)) {
    if (!/[*?[]/.test(part)) {
      found = found.map((dir) => join(dir, part));
      continue;
    }
    const re = globRegex(part);
    const next: string[] = [];
    for (const dir of found) {
      const names = await readdir(dir).catch(() => [] as string[]);
      for (const name of names.sort()) if (re.test(name) && (part.startsWith('.') || !name.startsWith('.'))) next.push(join(dir, name));
    }
    found = next.slice(0, MAX_CONFIG_FILES);
  }
  return found;
}

/**
 * Host aliases from ~/.ssh/config and the files it Includes (relative paths are relative to
 * ~/.ssh, '~' is the home folder, globs are expanded). Patterns (*, ?, !) are skipped, as is
 * any alias that is not a plain name; each alias appears once, in the order ssh reads them.
 */
export async function listHosts(home: string): Promise<SshHost[]> {
  const sshDir = join(home, '.ssh');
  const hosts = new Map<string, SshHost>();
  const seen = new Set<string>();

  const readConfig = async (file: string, depth: number, inherited: SshHost[]): Promise<void> => {
    if (depth > MAX_INCLUDE_DEPTH || seen.size >= MAX_CONFIG_FILES || seen.has(file)) return;
    seen.add(file);
    const text = await readFile(file, 'utf8').catch(() => null);
    if (text === null) return;
    let current = inherited;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const m = /^([A-Za-z]+)(?:\s*=\s*|\s+)(.*)$/.exec(line);
      if (!m) continue;
      const key = m[1]!.toLowerCase();
      const args = splitArgs(m[2]!);
      if (key === 'host') {
        current = [];
        for (const pattern of args) {
          if (/[*?!]/.test(pattern) || !ALIAS.test(pattern)) continue;
          let host = hosts.get(pattern);
          if (!host) hosts.set(pattern, (host = { alias: pattern }));
          current.push(host);
        }
      } else if (key === 'match') {
        current = [];
      } else if (key === 'include') {
        for (const arg of args) {
          const path = arg.startsWith('~/') || arg.startsWith('~\\') ? join(home, arg.slice(2)) : isAbsolute(arg) ? arg : join(sshDir, arg);
          for (const f of await expandGlob(path)) await readConfig(f, depth + 1, current);
        }
      } else {
        // The first value obtained wins, as in ssh; values with %-tokens are left out.
        const value = args[0];
        if (value === undefined || value.includes('%')) continue;
        for (const h of current) {
          if (key === 'hostname' && h.hostName === undefined) h.hostName = value;
          else if (key === 'user' && h.user === undefined) h.user = value;
          else if (key === 'port' && h.port === undefined && /^\d{1,5}$/.test(value)) h.port = Number(value);
        }
      }
    }
  };

  await readConfig(join(sshDir, 'config'), 0, []);
  return [...hosts.values()];
}

// ── running ssh ───────────────────────────────────────────────────────

export interface RunOptions {
  /** Written to the program's stdin, which is then closed. */
  input: string;
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
  /** Characters of output kept from each stream (1 MiB when not given); anything past it is dropped. */
  maxOutput?: number;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Set when the program could not be started (e.g. ENOENT). */
  error?: string;
  /** Standard output went past `maxOutput` and its end was dropped. */
  truncated?: boolean;
}

/** Starts a program with an argument array (never through a shell) and feeds it stdin. */
export type ProcessRunner = (file: string, args: string[], opts: RunOptions) => Promise<RunResult>;

const OUTPUT_CAP = 1024 * 1024;

export const runProcess: ProcessRunner = (file, args, opts) =>
  new Promise((resolveRun) => {
    const cap = opts.maxOutput ?? OUTPUT_CAP;
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let truncated = false;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...(opts.env ? { env: opts.env } : {}) });
    } catch (error) {
      resolveRun({ code: null, stdout, stderr, timedOut, error: (error as NodeJS.ErrnoException).code ?? 'spawn' });
      return;
    }
    const finish = (result: RunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveRun(result);
    };
    const result = (code: number | null): RunResult => ({ code, stdout, stderr, timedOut, ...(truncated ? { truncated } : {}) });
    timer = setTimeout(() => {
      timedOut = true;
      // Settled now: ssh's children (a ProxyCommand, a ControlMaster) can keep its output open
      // long after it has gone. They end with it: taskkill /T on Windows; elsewhere SIGTERM, then
      // SIGKILL two seconds later.
      killProcessTree(child, { graceMs: 2000 });
      finish(result(null));
    }, opts.timeoutMs);
    child.stdout!.setEncoding('utf8').on('data', (d: string) => {
      if (stdout.length + d.length <= cap) stdout += d;
      else {
        // Whole lines only: a line cut in half would read as a different value.
        if (!truncated) stdout += d.slice(0, Math.max(0, cap - stdout.length)).replace(/[^\n]*$/, '');
        truncated = true;
      }
    });
    child.stderr!.setEncoding('utf8').on('data', (d: string) => {
      if (stderr.length < cap) stderr += d;
    });
    child.on('error', (error: NodeJS.ErrnoException) => finish({ ...result(null), error: error.code ?? 'spawn' }));
    child.on('close', (code) => finish(result(code)));
    // ssh may exit (refused, no route) before it reads its input.
    child.stdin!.on('error', () => {});
    child.stdin!.end(opts.input);
  });

/** Windows' own OpenSSH client when it is there, else `ssh` from PATH. */
export function defaultSsh(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): string {
  if (platform === 'win32') {
    const builtIn = join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe');
    if (exists(builtIn)) return builtIn;
  }
  return 'ssh';
}

/** Whether the ssh program can be found (an absolute path exists, or a name is on PATH). */
export function sshAvailable(ssh: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): boolean {
  if (isAbsolute(ssh)) return exists(ssh);
  const names = platform === 'win32' && !/\.exe$/i.test(ssh) ? [`${ssh}.exe`, ssh] : [ssh];
  const dirs = (env.PATH ?? env.Path ?? '').split(platform === 'win32' ? ';' : delimiter).filter(Boolean);
  return dirs.some((dir) => names.some((n) => exists(join(dir, n))));
}

/** ssh's environment: ours without Antigravity's and ZeroG's own variables (the sidecar token), which a SendEnv could forward. */
export function sshEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!/^(ANTIGRAVITY_|ZEROG_|ELECTRON_)/i.test(k)) out[k] = v;
  return out;
}

/** ssh's arguments: no prompts, no forwarding, no local command; '--' ends the options before the host. */
export function sshArgs(target: SshTarget): string[] {
  return [
    '-T',
    '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=10',
    '-o', 'ForwardAgent=no',
    '-o', 'ForwardX11=no',
    '-o', 'ClearAllForwardings=yes',
    '-o', 'PermitLocalCommand=no',
    ...(target.port !== undefined ? ['-p', String(target.port)] : []),
    '--',
    target.destination,
    'sh',
    '-s',
  ];
}

// ── the remote script ─────────────────────────────────────────────────

export type RemoteOp = 'sync' | 'restore' | 'stop';

/** Command lines (`pgrep -f`, extended regex) of the Antigravity server and its language server on the remote. */
export const SERVER_PATTERN = 'antigravity-server|antigravity.*/language_server_';

/**
 * Runs on the remote through `sh -s`. Only functions: the call is the last line ZeroG sends, after
 * the variables (ZEROG_OP, ZEROG_CLI, ZEROG_PAYLOAD), so a connection cut short runs nothing.
 * POSIX sh only. It uses no braced parameter expansions: the one ${…} in this template is
 * SERVER_PATTERN, filled in here.
 */
export const REMOTE_SCRIPT = String.raw`# ZeroG-AGY-Toolkit: Antigravity sign-in over ssh (read by sh -s from stdin).
export LC_ALL=C

zerog_report() {
  zg_json="{\"v\":1,\"op\":\"$ZEROG_OP\",\"ok\":$1"
  if [ -n "$2" ]; then zg_json="$zg_json,\"error\":\"$2\""; fi
  printf 'ZEROG-SSH %s,"os":"%s"%s}\n' "$zg_json" "$zg_os" "$3"
}

zerog_decode() {
  case $zg_dec in
    base64) base64 -d ;;
    base64-D) base64 -D ;;
    openssl) openssl base64 -d ;;
    busybox) busybox base64 -d ;;
    *) return 1 ;;
  esac
}

zerog_pick_decoder() {
  for zg_dec in base64 base64-D openssl busybox; do
    if [ "$(printf 'WkVST0c=\n' | zerog_decode 2>/dev/null)" = ZEROG ]; then return 0; fi
  done
  zg_dec=
  return 1
}

# zerog_tmp DIR: a new empty private file in DIR (same folder as the target, so mv is a rename)
zerog_tmp() {
  zg_new=$(mktemp "$1/.zerog-XXXXXXXX" 2>/dev/null) && [ -f "$zg_new" ] && { printf '%s\n' "$zg_new"; return 0; }
  zg_i=0
  while [ "$zg_i" -lt 20 ]; do
    zg_new="$1/.zerog-$$-$zg_i"
    if ( set -C; : > "$zg_new" ) 2>/dev/null; then printf '%s\n' "$zg_new"; return 0; fi
    zg_i=$((zg_i + 1))
  done
  return 1
}

zerog_same() {
  command -v cmp >/dev/null 2>&1 && cmp -s "$1" "$2"
}

# zerog_copy_in SRC DIR NAME: SRC to DIR/NAME through a temp file, 0600
zerog_copy_in() {
  zg_cp=$(zerog_tmp "$2") || return 1
  if cp "$1" "$zg_cp" && chmod 600 "$zg_cp" && mv -f "$zg_cp" "$2/$3"; then return 0; fi
  rm -f "$zg_cp"
  return 1
}

# zerog_put DIR NAME: the sign-in to DIR/NAME through a temp file, 0600; the old file, when it
# differs, kept as NAME.zerog-bak first (once per sync). Sets zg_backed.
zerog_put() {
  zg_backed=0
  zg_tmp=$(zerog_tmp "$1") || return 1
  if ! printf '%s\n' "$ZEROG_PAYLOAD" | zerog_decode >"$zg_tmp" 2>/dev/null || [ ! -s "$zg_tmp" ]; then rm -f "$zg_tmp"; return 1; fi
  if ! chmod 600 "$zg_tmp"; then rm -f "$zg_tmp"; return 1; fi
  if [ -f "$1/$2" ] && ! zerog_same "$1/$2" "$zg_tmp"; then
    if [ -d "$1/$2.zerog-bak" ] || ! zerog_copy_in "$1/$2" "$1" "$2.zerog-bak"; then rm -f "$zg_tmp"; return 1; fi
    zg_backed=1
  fi
  if mv -f "$zg_tmp" "$1/$2"; then return 0; fi
  rm -f "$zg_tmp"
  return 1
}

zerog_server() {
  zg_server=unknown
  command -v pgrep >/dev/null 2>&1 || return 0
  pgrep -u "$(id -u)" -f "$zg_pattern" >/dev/null 2>&1
  case $? in
    0) zg_server=running ;;
    1) zg_server=not-running ;;
  esac
}

zerog_sync_report() {
  zerog_report "$1" "$2" ",\"written\":[$zg_written],\"backups\":[$zg_backups],\"cli\":\"$zg_cli\",\"server\":\"$zg_server\""
}

# zerog_sync_one DIR NAME LABEL
zerog_sync_one() {
  zerog_put "$1" "$2" || return 1
  if [ -n "$zg_written" ]; then zg_written="$zg_written,"; fi
  zg_written="$zg_written\"$3\""
  if [ "$zg_backed" = 1 ]; then
    if [ -n "$zg_backups" ]; then zg_backups="$zg_backups,"; fi
    zg_backups="$zg_backups\"$3.zerog-bak\""
  fi
  return 0
}

zerog_sync() {
  zg_written=
  zg_backups=
  zg_cli=skipped
  zg_server=unknown
  if ! zerog_pick_decoder; then zerog_sync_report false no-decoder; return 3; fi
  if [ ! -d "$zg_dir" ]; then
    if ! mkdir -p "$zg_dir" 2>/dev/null || ! chmod 700 "$zg_dir" 2>/dev/null; then zerog_sync_report false mkdir-failed; return 3; fi
  fi
  if ! zerog_sync_one "$zg_dir" jetski-standalone-oauth-token '~/.gemini/jetski-standalone-oauth-token'; then
    zerog_server
    zerog_sync_report false write-failed
    return 3
  fi
  if [ "$ZEROG_CLI" = 1 ]; then
    if [ -d "$zg_dir/antigravity-cli" ]; then
      if ! zerog_sync_one "$zg_dir/antigravity-cli" antigravity-oauth-token '~/.gemini/antigravity-cli/antigravity-oauth-token'; then
        zerog_server
        zerog_sync_report false cli-write-failed
        return 3
      fi
      zg_cli=written
    else
      zg_cli=absent
    fi
  fi
  zerog_server
  zerog_sync_report true ''
}

# zerog_restore_one DIR NAME LABEL
zerog_restore_one() {
  [ -f "$1/$2.zerog-bak" ] || return 0
  zerog_copy_in "$1/$2.zerog-bak" "$1" "$2" || return 1
  if [ -n "$zg_restored" ]; then zg_restored="$zg_restored,"; fi
  zg_restored="$zg_restored\"$3\""
  return 0
}

zerog_restore() {
  zg_restored=
  zg_error=
  if ! zerog_restore_one "$zg_dir" jetski-standalone-oauth-token '~/.gemini/jetski-standalone-oauth-token'; then zg_error=write-failed; fi
  if [ -z "$zg_error" ] && ! zerog_restore_one "$zg_dir/antigravity-cli" antigravity-oauth-token '~/.gemini/antigravity-cli/antigravity-oauth-token'; then zg_error=write-failed; fi
  if [ -z "$zg_error" ] && [ -z "$zg_restored" ]; then zg_error=no-backup; fi
  zerog_server
  if [ -n "$zg_error" ]; then
    zerog_report false "$zg_error" ",\"restored\":[$zg_restored],\"server\":\"$zg_server\""
    return 3
  fi
  zerog_report true '' ",\"restored\":[$zg_restored],\"server\":\"$zg_server\""
}

zerog_stop() {
  if ! command -v pgrep >/dev/null 2>&1; then zerog_report false no-pgrep ''; return 3; fi
  zg_found=0
  zg_stopped=0
  for zg_p in $(pgrep -u "$(id -u)" -f "$zg_pattern" 2>/dev/null); do
    case $zg_p in
      ''|*[!0-9]*) continue ;;
    esac
    if [ "$zg_p" = "$$" ]; then continue; fi
    zg_found=$((zg_found + 1))
    if kill -TERM "$zg_p" 2>/dev/null; then zg_stopped=$((zg_stopped + 1)); fi
  done
  zerog_report true '' ",\"found\":$zg_found,\"stopped\":$zg_stopped"
}

zerog_main() {
  zg_os=$(uname -s 2>/dev/null | tr -cd 'A-Za-z0-9._-')
  zg_pattern='${SERVER_PATTERN}'
  if [ -z "$HOME" ] || [ ! -d "$HOME" ]; then zerog_report false no-home ''; return 3; fi
  case $HOME in
    /*) ;;
    *) zerog_report false no-home ''; return 3 ;;
  esac
  umask 077
  zg_dir="$HOME/.gemini"
  case $ZEROG_OP in
    sync) zerog_sync ;;
    restore) zerog_restore ;;
    stop) zerog_stop ;;
    *) zerog_report false bad-op ''; return 3 ;;
  esac
}
`;

/** Everything ssh gets on stdin: the script, the variables (the sign-in base64, 64 per line), then the call. */
export function remoteInput(op: RemoteOp, opts: { payload?: string; alsoCli?: boolean } = {}): string {
  const lines = [REMOTE_SCRIPT.trimEnd(), `ZEROG_OP=${op}`, `ZEROG_CLI=${opts.alsoCli ? 1 : 0}`];
  if (opts.payload !== undefined) {
    const b64 = Buffer.from(opts.payload, 'utf8').toString('base64');
    lines.push(`ZEROG_PAYLOAD='${(b64.match(/.{1,64}/g) ?? []).join('\n')}'`);
  } else {
    lines.push('ZEROG_PAYLOAD=');
  }
  lines.push('zerog_main </dev/null', 'exit $?', '');
  return lines.join('\n');
}

// ── results and errors ────────────────────────────────────────────────

export type SshErrorCode = 'bad_host' | 'bad_payload' | 'busy' | 'no_ssh' | 'auth' | 'hostkey' | 'unreachable' | 'timeout' | 'remote' | 'no_backup';

export class SshSyncError extends Error {
  constructor(
    readonly code: SshErrorCode,
    message: string,
    /** For `remote`: what the remote script (or the remote shell) reported. */
    readonly reason?: string,
  ) {
    super(redactSecrets(message));
  }
}

const TOKEN_SHAPES: [RegExp, string][] = [
  [/\bya29\.[\w.-]+/g, 'ya29.<redacted>'],
  [/(?<![A-Za-z0-9])1\/\/[\w.-]{6,}/g, '1//<redacted>'],
  [/\beyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]*/g, '<jwt>'],
  [/("?(?:access_token|refresh_token|id_token)"?\s*[:=]\s*"?)[^"\s,}]+/gi, '$1<redacted>'],
  // The sign-in as ZeroG sends it (base64, 64 per line) or any other long base64 run.
  [/[A-Za-z0-9+/]{64,}={0,2}/g, '<redacted>'],
];

/** Removes anything token-shaped: Google access tokens (ya29.), refresh tokens (1//), JWTs, long base64. */
export function redactSecrets(text: string): string {
  return TOKEN_SHAPES.reduce((acc, [re, rep]) => acc.replace(re, rep), text);
}

export type SshServerState = 'running' | 'not-running' | 'unknown';

export interface SshSyncResult {
  host: string;
  /** Files written on the remote, as ~/… paths. */
  written: string[];
  /** Backups made this time (the file as it was, when it differed). */
  backups: string[];
  /** The CLI's file: written, its folder absent on the remote, or not asked for. */
  cli: 'written' | 'absent' | 'skipped';
  /** Whether an Antigravity server runs there: it picks up the new sign-in when it restarts. */
  server: SshServerState;
  /** `uname -s` of the remote. */
  os: string;
}

export interface SshRestoreResult {
  host: string;
  restored: string[];
  server: SshServerState;
  os: string;
}

export interface SshStopResult {
  host: string;
  /** Antigravity server processes of this user found, and how many took the SIGTERM. */
  found: number;
  stopped: number;
  os: string;
}

const Report = z.object({
  v: z.literal(1),
  op: z.enum(['sync', 'restore', 'stop']),
  ok: z.boolean(),
  error: z.string().max(40).optional(),
  os: z.string().max(200).optional(),
  written: z.array(z.string().max(200)).max(4).optional(),
  backups: z.array(z.string().max(200)).max(4).optional(),
  restored: z.array(z.string().max(200)).max(4).optional(),
  cli: z.enum(['written', 'absent', 'skipped']).optional(),
  server: z.enum(['running', 'not-running', 'unknown']).optional(),
  found: z.number().int().min(0).optional(),
  stopped: z.number().int().min(0).optional(),
});
type Report = z.infer<typeof Report>;

/** The last `ZEROG-SSH {json}` line of the remote's output, checked; null when there is none. */
export function parseReport(stdout: string, op: RemoteOp): Report | null {
  const lines = stdout.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^ZEROG-SSH (\{.*\})\s*$/.exec(lines[i]!);
    if (!m) continue;
    try {
      const parsed = Report.safeParse(JSON.parse(m[1]!));
      return parsed.success && parsed.data.op === op ? parsed.data : null;
    } catch {
      return null;
    }
  }
  return null;
}

const REMOTE_REASONS: Record<string, string> = {
  'no-home': 'the remote account has no home folder (HOME)',
  'no-decoder': 'the host has none of base64, openssl or busybox to decode the sign-in',
  'mkdir-failed': 'the ~/.gemini folder could not be created on the host',
  'write-failed': 'the sign-in file could not be written on the host',
  'cli-write-failed': "Antigravity's sign-in was written, but the CLI's file could not be",
  'no-pgrep': 'the host has no pgrep to find the Antigravity server',
  'no-sh': 'the host has no POSIX sh (is it a Windows host?)',
  'no-result': 'the host gave no result',
  'bad-op': 'the host did not understand the request',
};

/** Last few lines of ssh's error output, for the message (cleaned, short). */
function detailOf(stderr: string): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return redactSecrets(lines.slice(-3).join(' | ')).slice(0, 300);
}

/** Turns what ssh did into the remote's report, or throws an SshSyncError with a clear code. */
export function interpret(op: RemoteOp, target: SshTarget, r: RunResult, timeoutMs: number): Report {
  const host = target.label;
  if (r.error) {
    if (r.error === 'ENOENT') throw new SshSyncError('no_ssh', 'the ssh program was not found: install the OpenSSH client');
    throw new SshSyncError('no_ssh', `ssh could not be started (${r.error})`);
  }
  const report = parseReport(r.stdout, op);
  if (report) {
    if (report.ok) return report;
    const reason = report.error ?? 'unknown';
    if (reason === 'no-backup') throw new SshSyncError('no_backup', `there is no ZeroG backup of the sign-in on ${host}`, reason);
    throw new SshSyncError('remote', `${host}: ${REMOTE_REASONS[reason] ?? `the remote step failed (${reason})`}`, reason);
  }
  if (r.timedOut) throw new SshSyncError('timeout', `${host} did not finish within ${Math.round(timeoutMs / 1000)} s`);
  const detail = detailOf(r.stderr);
  const suffix = detail ? `: ${detail}` : '';
  if (r.code === 255) {
    if (/host key verification failed|remote host identification has changed|host key for .* has changed|no \S+ host key is known|host key mismatch/i.test(r.stderr)) {
      throw new SshSyncError('hostkey', `${host}'s host key is unknown or has changed: connect once with ssh in a terminal to check and accept it${suffix}`);
    }
    if (/permission denied|too many authentication failures|no supported authentication methods|authentication failed/i.test(r.stderr)) {
      throw new SshSyncError('auth', `ssh could not sign in to ${host} without asking (it runs in batch mode: it needs a key or an agent)${suffix}`);
    }
    throw new SshSyncError('unreachable', `${host} could not be reached${suffix}`);
  }
  if (r.code === 127 || /\bsh: (?:command )?not found|'sh' is not recognized|sh: No such file/i.test(r.stderr)) {
    throw new SshSyncError('remote', `${host}: ${REMOTE_REASONS['no-sh']}${suffix}`, 'no-sh');
  }
  throw new SshSyncError('remote', `${host}: ${REMOTE_REASONS['no-result']} (exit ${r.code ?? 'none'})${suffix}`, 'no-result');
}

// ── the actions ───────────────────────────────────────────────────────

export interface RemoteCallOptions {
  /** An alias from the ssh config or [user@]host[:port]. */
  host: string;
  /** Path to ssh; default: defaultSsh(). */
  ssh?: string;
  run?: ProcessRunner;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

export const DEFAULT_TIMEOUT_MS = 60_000;

function targetOf(host: unknown): SshTarget {
  const target = parseTarget(host);
  if (!target) throw new SshSyncError('bad_host', 'host must be an ssh config alias or [user@]host[:port] (letters, digits, . _ -)');
  return target;
}

async function callRemote(op: RemoteOp, opts: RemoteCallOptions, input: { payload?: string; alsoCli?: boolean } = {}): Promise<{ target: SshTarget; report: Report }> {
  const target = targetOf(opts.host);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const run = opts.run ?? runProcess;
  const result = await run(opts.ssh ?? defaultSsh(), sshArgs(target), { input: remoteInput(op, input), timeoutMs, env: opts.env ?? sshEnv() });
  return { target, report: interpret(op, target, result, timeoutMs) };
}

const cleanOs = (os: string | undefined) => (os ?? '').replace(/[^\w.-]/g, '').slice(0, 40);

/** The sign-in must be the JSON Antigravity keeps: { token: { access_token | refresh_token, … }, … }. */
export function checkPayload(payload: unknown): string {
  if (typeof payload !== 'string' || !payload || payload.length > 64 * 1024) throw new SshSyncError('bad_payload', 'the saved sign-in is empty or too large');
  let data: unknown;
  try {
    data = JSON.parse(payload);
  } catch {
    throw new SshSyncError('bad_payload', 'the saved sign-in is not JSON');
  }
  const token = (data as { token?: unknown } | null)?.token as { access_token?: unknown; refresh_token?: unknown } | undefined;
  if (!token || typeof token !== 'object' || (typeof token.refresh_token !== 'string' && typeof token.access_token !== 'string')) {
    throw new SshSyncError('bad_payload', 'the saved sign-in has no token');
  }
  return payload;
}

/** Writes the sign-in on the host (and the CLI's copy when asked and set up there). */
export async function syncSignIn(opts: RemoteCallOptions & { payload: string; alsoCli: boolean }): Promise<SshSyncResult> {
  targetOf(opts.host);
  const payload = checkPayload(opts.payload);
  const { target, report } = await callRemote('sync', opts, { payload, alsoCli: opts.alsoCli });
  return { host: target.label, written: report.written ?? [], backups: report.backups ?? [], cli: report.cli ?? 'skipped', server: report.server ?? 'unknown', os: cleanOs(report.os) };
}

/** Puts the files as they were before the last sync back (from the .zerog-bak copies). */
export async function restoreSignIn(opts: RemoteCallOptions): Promise<SshRestoreResult> {
  const { target, report } = await callRemote('restore', opts);
  return { host: target.label, restored: report.restored ?? [], server: report.server ?? 'unknown', os: cleanOs(report.os) };
}

/** SIGTERM to this user's Antigravity server processes on the host, so the next connection starts one with the new sign-in. */
export async function stopRemoteServer(opts: RemoteCallOptions): Promise<SshStopResult> {
  const { target, report } = await callRemote('stop', opts);
  return { host: target.label, found: report.found ?? 0, stopped: report.stopped ?? 0, os: cleanOs(report.os) };
}

// ── the service with its local log ────────────────────────────────────

export interface SshSyncLogEntry {
  at: string;
  op: RemoteOp;
  host: string;
  /** ZeroG account id (sync only). Never the sign-in. */
  account?: string;
  ok: boolean;
  code?: SshErrorCode;
  /** Files written or restored. */
  files?: number;
  server?: SshServerState;
  stopped?: number;
}

export interface SshSyncService {
  /** Whether the ssh program is there. */
  available(): boolean;
  hosts(): Promise<SshHost[]>;
  history(limit?: number): Promise<SshSyncLogEntry[]>;
  sync(input: { host: string; accountId: string; payload: string; alsoCli: boolean }): Promise<SshSyncResult>;
  restore(input: { host: string }): Promise<SshRestoreResult>;
  stopServer(input: { host: string }): Promise<SshStopResult>;
}

export interface SshSyncOptions {
  home?: string;
  ssh?: string;
  run?: ProcessRunner;
  timeoutMs?: number;
  /** Default ~/.zerog/ssh-sync.json. */
  logFile?: string;
  now?: () => Date;
}

const LOG_LIMIT = 200;
const ACCOUNT_ID = /^[0-9a-f]{12}$/;

export class SshSync implements SshSyncService {
  private readonly home: string;
  private readonly ssh: string;
  private readonly logFile: string;
  private readonly busy = new Set<string>();
  private logChain: Promise<void> = Promise.resolve();

  constructor(private readonly opts: SshSyncOptions = {}) {
    this.home = opts.home ?? homedir();
    this.ssh = opts.ssh ?? defaultSsh();
    this.logFile = opts.logFile ?? join(this.home, '.zerog', 'ssh-sync.json');
  }

  available(): boolean {
    return sshAvailable(this.ssh);
  }

  hosts(): Promise<SshHost[]> {
    return listHosts(this.home);
  }

  async history(limit = 100): Promise<SshSyncLogEntry[]> {
    return (await this.readLog()).slice(-limit).reverse();
  }

  async sync(input: { host: string; accountId: string; payload: string; alsoCli: boolean }): Promise<SshSyncResult> {
    const account = ACCOUNT_ID.test(input.accountId) ? input.accountId : undefined;
    return this.logged('sync', input.host, account, () => syncSignIn({ ...this.callOpts(input.host), payload: input.payload, alsoCli: input.alsoCli }), (r) => ({ files: r.written.length, server: r.server }));
  }

  async restore(input: { host: string }): Promise<SshRestoreResult> {
    return this.logged('restore', input.host, undefined, () => restoreSignIn(this.callOpts(input.host)), (r) => ({ files: r.restored.length, server: r.server }));
  }

  async stopServer(input: { host: string }): Promise<SshStopResult> {
    return this.logged('stop', input.host, undefined, () => stopRemoteServer(this.callOpts(input.host)), (r) => ({ stopped: r.stopped }));
  }

  private callOpts(host: string): RemoteCallOptions {
    return { host, ssh: this.ssh, ...(this.opts.run ? { run: this.opts.run } : {}), ...(this.opts.timeoutMs ? { timeoutMs: this.opts.timeoutMs } : {}) };
  }

  /** One action per host at a time; every action that reached a valid host goes to the log. */
  private async logged<T>(op: RemoteOp, host: string, account: string | undefined, act: () => Promise<T>, summary: (r: T) => Partial<SshSyncLogEntry>): Promise<T> {
    const target = targetOf(host);
    if (this.busy.has(target.label)) throw new SshSyncError('busy', `another ssh action for ${target.label} is still running`);
    this.busy.add(target.label);
    const at = (this.opts.now?.() ?? new Date()).toISOString();
    const base: SshSyncLogEntry = { at, op, host: target.label, ...(account ? { account } : {}), ok: false };
    try {
      const result = await act();
      await this.append({ ...base, ok: true, ...summary(result) });
      return result;
    } catch (error) {
      const code: SshErrorCode = error instanceof SshSyncError ? error.code : 'remote';
      await this.append({ ...base, code });
      throw error;
    } finally {
      this.busy.delete(target.label);
    }
  }

  private async readLog(): Promise<SshSyncLogEntry[]> {
    const data = (await readJson(this.logFile).catch(() => undefined)) as { entries?: unknown } | undefined;
    const entries = Array.isArray(data?.entries) ? data.entries : [];
    return entries.filter(
      (e): e is SshSyncLogEntry =>
        !!e && typeof e === 'object' && typeof (e as SshSyncLogEntry).at === 'string' && typeof (e as SshSyncLogEntry).host === 'string' && typeof (e as SshSyncLogEntry).ok === 'boolean' && ['sync', 'restore', 'stop'].includes((e as SshSyncLogEntry).op),
    );
  }

  /** Appends one entry (writes queued, so concurrent actions do not lose each other's entries). */
  private append(entry: SshSyncLogEntry): Promise<void> {
    const next = this.logChain.then(async () => {
      const entries = [...(await this.readLog()), entry].slice(-LOG_LIMIT);
      await writeFileAtomic(this.logFile, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`);
    });
    this.logChain = next.catch(() => {});
    return next.catch(() => {});
  }
}
