import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { WslDistroInfo, WslStatusResponse } from '../shared/api.js';
import { detectPlatform } from './detect.js';
import { killProcessTree } from './process-tree.js';
import { REMOTE_SCRIPT, SERVER_PATTERN, type ProcessRunner } from '../server/ssh-sync.js';

/**
 * WSL2 cross-system discovery, credential isolation, and stopping the distro's Antigravity server.
 *
 * - On Windows (`win32`): enumerates WSL2 distros via `wsl.exe --list --verbose`,
 *   syncs/restores isolated OAuth token files into a target distro's Linux home via
 *   stdin (`wsl.exe -d <distro> -- sh -s`, zero secrets in argv), and cleanly stops
 *   the distro's Antigravity server so the next WSL window picks up new credentials.
 * - Inside WSL2 (`linux` + WSL2): detects the Windows host IP (from /etc/resolv.conf),
 *   WSLg display availability, and interop status for cross-system debugging/proxy use.
 */

const DISTRO_NAME = /^[A-Za-z0-9._-]{1,64}$/;
const TIMEOUT_MS = 20_000;

export function isValidDistroName(name: unknown): name is string {
  return typeof name === 'string' && DISTRO_NAME.test(name);
}

/** Decodes `wsl.exe --list --verbose` output (UTF-16LE with NUL bytes or UTF-8). */
export function parseWslList(raw: Buffer | string): WslDistroInfo[] {
  let text: string;
  if (Buffer.isBuffer(raw)) {
    const looksUtf16 = raw.length >= 2 && (raw[1] === 0 || (raw[0] === 0xff && raw[1] === 0xfe));
    text = raw.toString(looksUtf16 ? 'utf16le' : 'utf8');
  } else {
    text = raw.includes('\0') ? raw.replace(/\0/g, '') : raw;
  }
  text = text.replace(/^\ufeff/, '');
  const out: WslDistroInfo[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^NAME\s+STATE\s+VERSION/i.test(line)) continue;
    const isDefault = rawLine.trimStart().startsWith('*');
    const clean = line.replace(/^\*\s*/, '');
    const m = /^(\S+)\s+(\S+)\s+(\d+)$/.exec(clean);
    if (!m) continue;
    const version = Number(m[3]);
    out.push({
      name: m[1]!,
      state: m[2]!,
      version: version === 1 || version === 2 ? version : 2,
      default: isDefault,
    });
  }
  return out;
}

/** Extracts the Windows host IP seen from inside WSL2 (/etc/resolv.conf nameserver). */
export function parseWslHostIp(resolvConf: string | null): string | undefined {
  if (!resolvConf) return undefined;
  const m = /^\s*nameserver\s+(\d+\.\d+\.\d+\.\d+)/m.exec(resolvConf);
  return m?.[1];
}

const runWslRaw = (args: string[], input = '', timeoutMs = TIMEOUT_MS): Promise<{ code: number | null; stdout: Buffer; stderr: string; timedOut: boolean; error?: string }> =>
  new Promise((resolve) => {
    let timedOut = false;
    let settled = false;
    const chunks: Buffer[] = [];
    let stderr = '';
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn('wsl.exe', args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (error) {
      resolve({ code: null, stdout: Buffer.alloc(0), stderr: '', timedOut: false, error: (error as NodeJS.ErrnoException).code ?? 'spawn' });
      return;
    }
    const done = (r: { code: number | null; stdout: Buffer; stderr: string; timedOut: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      // Settled now, not when wsl.exe has gone; it ends with whatever it started (taskkill /T).
      killProcessTree(child);
      done({ code: null, stdout: Buffer.concat(chunks), stderr, timedOut });
    }, timeoutMs);
    child.stdout!.on('data', (d: Buffer) => chunks.push(d));
    child.stderr!.setEncoding('utf8').on('data', (d: string) => (stderr += d));
    child.on('error', (err: NodeJS.ErrnoException) => done({ code: null, stdout: Buffer.concat(chunks), stderr, timedOut, error: err.code ?? 'spawn' }));
    child.on('close', (code) => done({ code, stdout: Buffer.concat(chunks), stderr, timedOut }));
    child.stdin!.on('error', () => {});
    child.stdin!.end(input);
  });

export interface WslDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  read?: (path: string) => string | null;
  runList?: () => Promise<{ code: number | null; stdout: Buffer | string; error?: string }>;
  runSh?: ProcessRunner;
}

const readFileSafe = (p: string): string | null => {
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};

/** Inspects WSL2 environment from either Windows host or inside a WSL2 distro. */
export async function inspectWsl(deps: WslDeps = {}): Promise<WslStatusResponse> {
  const platform = deps.platform ?? process.platform;
  const env = deps.env ?? process.env;
  const read = deps.read ?? readFileSafe;

  if (platform === 'linux') {
    const info = detectPlatform({ platform, env, read });
    if (info.os === 'wsl2' || info.os === 'wsl1') {
      const hostIp = parseWslHostIp(read('/etc/resolv.conf'));
      return {
        mode: 'inside-wsl',
        supported: info.os === 'wsl2',
        distro: info.wsl?.distro ?? null,
        interop: !!info.wsl?.interop,
        wslg: Boolean(env.DISPLAY || env.WAYLAND_DISPLAY),
        ...(hostIp ? { windowsHostIp: hostIp } : {}),
        distros: [],
      };
    }
    return { mode: 'unsupported', supported: false, distros: [] };
  }

  if (platform === 'win32') {
    const listed = deps.runList ? await deps.runList() : await runWslRaw(['--list', '--verbose']);
    if (listed.error || listed.code !== 0) {
      return { mode: 'windows-host', supported: false, distros: [], error: listed.error ?? 'wsl.exe unavailable' };
    }
    const distros = parseWslList(listed.stdout);
    return { mode: 'windows-host', supported: distros.some((d) => d.version === 2), distros };
  }

  return { mode: 'unsupported', supported: false, distros: [] };
}

async function execInWsl(distro: string, input: string, deps: WslDeps): Promise<{ code: number | null; stdout: string; stderr: string }> {
  if (!isValidDistroName(distro)) throw new Error('Invalid WSL distro name');
  if (deps.runSh) {
    const res = await deps.runSh('wsl.exe', ['-d', distro, '--', 'sh', '-s'], { input, timeoutMs: TIMEOUT_MS });
    return { code: res.code, stdout: res.stdout, stderr: res.stderr };
  }
  const raw = await runWslRaw(['-d', distro, '--', 'sh', '-s'], input, TIMEOUT_MS);
  if (raw.error) throw new Error(`wsl.exe failed: ${raw.error}`);
  if (raw.timedOut) throw new Error(`WSL command timed out in ${distro}`);
  return { code: raw.code, stdout: raw.stdout.toString('utf8'), stderr: raw.stderr };
}

function parseSshMarker(stdout: string): Record<string, unknown> | null {
  for (const line of stdout.split(/\r?\n/).reverse()) {
    if (!line.startsWith('ZEROG-SSH ')) continue;
    try {
      return JSON.parse(line.slice('ZEROG-SSH '.length)) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return null;
}

/** Isolates & writes a saved Antigravity sign-in into a target WSL2 distro without placing tokens in argv. */
export async function syncWslCredentials(opts: { distro: string; payload: string; alsoCli?: boolean }, deps: WslDeps = {}): Promise<{ ok: true; distro: string; written: string[]; server: string }> {
  const b64 = Buffer.from(opts.payload, 'utf8').toString('base64');
  const script = `${REMOTE_SCRIPT}\nZEROG_OP=sync\nZEROG_CLI=${opts.alsoCli ? '1' : '0'}\nZEROG_PAYLOAD='${b64}'\nzerog_main\n`;
  const res = await execInWsl(opts.distro, script, deps);
  const report = parseSshMarker(res.stdout);
  if (!report || report.ok !== true) {
    throw new Error(String(report?.error ?? (res.stderr.trim().split('\n')[0] || 'WSL credential sync failed')));
  }
  return {
    ok: true,
    distro: opts.distro,
    written: Array.isArray(report.written) ? (report.written as string[]) : [],
    server: String(report.server ?? 'stopped'),
  };
}

/** Restores the previous backed-up Antigravity sign-in inside a WSL2 distro. */
export async function restoreWslCredentials(distro: string, deps: WslDeps = {}): Promise<{ ok: true; distro: string; restored: string[]; server: string }> {
  const script = `${REMOTE_SCRIPT}\nZEROG_OP=restore\nZEROG_CLI=0\nZEROG_PAYLOAD=''\nzerog_main\n`;
  const res = await execInWsl(distro, script, deps);
  const report = parseSshMarker(res.stdout);
  if (!report || report.ok !== true) {
    throw new Error(String(report?.error ?? (res.stderr.trim().split('\n')[0] || 'WSL credential restore failed')));
  }
  return {
    ok: true,
    distro,
    restored: Array.isArray(report.restored) ? (report.restored as string[]) : [],
    server: String(report.server ?? 'stopped'),
  };
}

/** Stops the Antigravity server processes inside a WSL2 distro (it does not start them again): the next window that connects starts a fresh server. */
export async function restartWslServer(distro: string, deps: WslDeps = {}): Promise<{ ok: true; distro: string; stopped: number }> {
  const script = `${REMOTE_SCRIPT}\nZEROG_OP=stop\nZEROG_CLI=0\nZEROG_PAYLOAD=''\nzerog_main\n`;
  const res = await execInWsl(distro, script, deps);
  const report = parseSshMarker(res.stdout);
  if (!report || report.ok !== true) {
    throw new Error(String(report?.error ?? (res.stderr.trim().split('\n')[0] || 'stopping the WSL server failed')));
  }
  return { ok: true, distro, stopped: Number(report.stopped ?? 0) };
}

/** Builds a Windows command to open Antigravity connected to a WSL2 distro in enhanced mode (with optional proxy flags). */
export function buildWslLaunchCommand(exe: string, distro: string, extraArgs: readonly string[] = []): string {
  const args = [`--remote=wsl+${distro}`, '--remote-debugging-port=0', ...extraArgs];
  return `"${exe}" ${args.join(' ')}`;
}

export { SERVER_PATTERN };
