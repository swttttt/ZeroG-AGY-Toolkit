import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { LsClient, RpcError, RpcHealth } from '../host/ls-client.js';
import { SavedQuotaSummaryResponse, UserStatusResponse } from '../host/schemas.js';
import { findAntigravityExe } from '../native/launch.js';
import { killProcessTree, treeSpawnOptions } from '../platform/process-tree.js';
import type { QuotaGroup } from '../shared/api.js';
import { AgyError, classifyAgy, type DesktopReader } from './agy-quota.js';
import { accountHash } from './store/quota-history.js';

/** Only the language server shipped with the desktop app. Never search PATH for it. */
export function runtimePath(exe: string, platform: NodeJS.Platform): string | null {
  if (!isAbsolute(exe)) return null;
  if (platform === 'darwin') return /\.app$/i.test(exe) ? join(exe, 'Contents', 'Resources', 'bin', 'language_server') : null;
  return join(dirname(exe), 'resources', 'bin', platform === 'win32' ? 'language_server.exe' : 'language_server');
}

export async function desktopReader(env: NodeJS.ProcessEnv, hostVersion: () => Promise<string | null>): Promise<DesktopReader | null> {
  const exe = await findAntigravityExe(env);
  if (!exe) return null;
  const bin = runtimePath(await realpath(exe), process.platform);
  if (!bin || !existsSync(bin)) return null;
  const version = await hostVersion().catch(() => null);
  return (opts) => readDesktopQuota(bin, version, opts);
}

/** One fresh, private server. Never reuse the current desktop's endpoint, cached quota or RPC diagnostics. */
export async function readDesktopQuota(bin: string, version: string | null, { id, home, env }: Parameters<DesktopReader>[0], timeoutMs = 25_000): Promise<QuotaGroup[]> {
  const csrfToken = randomBytes(32).toString('hex');
  const args = [
    '--standalone', '--headless', '--disable_telemetry', '--exit_on_stdin_close',
    '--gemini_dir=' + join(home, '.gemini'), '--app_data_dir=antigravity',
    '--http_server_port=0', '--https_server_port=0', '--csrf_token=' + csrfToken,
    '--api_server_url=https://generativelanguage.googleapis.com',
    '--cloud_code_endpoint=https://daily-cloudcode-pa.googleapis.com',
    '--override_ide_name=antigravity', '--subclient_type=hub',
  ];
  if (version && /^\d+\.\d+\.\d+$/.test(version)) args.push('--override_ide_version=' + version);
  const child = spawn(bin, args, { cwd: home, env, windowsHide: true, stdio: 'pipe', ...treeSpawnOptions() });
  // Never print the child's output. It can contain account data or an interactive login URL.
  let log = '';
  let ended = false;
  const closed = new Promise<void>((resolve) => {
    child.once('error', () => { ended = true; });
    child.once('close', () => { ended = true; resolve(); });
  });
  child.stdin.on('error', () => {});
  child.stdout.resume();
  child.stderr.on('data', (b: Buffer) => {
    if (log.length < 256 * 1024) log += b.toString('utf8');
  });
  const deadline = Date.now() + timeoutMs;
  const left = () => Math.max(1, deadline - Date.now());
  try {
    while (Date.now() < deadline) {
      const failure = classifyAgy('', log);
      if (failure !== 'failed') throw new AgyError(failure);
      if (/Headless auth: no valid auth|awaiting_code/.test(log)) throw new AgyError('auth-required');
      if (/composite_token_storage\.go:\d+\] Using keyring token storage/.test(log)) throw new AgyError('identity-mismatch');
      if (ended || /Headless auth: network error/.test(log)) throw new AgyError('failed');
      const port = Number(/server\.go:\d+\] Language server listening on random port at (\d+) for HTTP\b/.exec(log)?.[1]);
      const file = /composite_token_storage\.go:\d+\] Using file-based token storage because the caller requested it/.test(log);
      if (!file || !(port > 0 && port <= 65535)) {
        await delay(80);
        continue;
      }
      const client = new LsClient({ address: '127.0.0.1:' + port, csrfToken, source: 'daemon-file' },
        (url, init) => fetch(url, { ...init, redirect: 'error' }), left(), new RpcHealth());
      const who = async () => {
        const user = await client.call('GetUserStatus', {}, UserStatusResponse, { timeoutMs: left() });
        return accountHash(user.userStatus?.email);
      };
      try {
        const before = await who();
        if (!before) {
          await delay(150);
          continue;
        }
        if (before !== id) throw new AgyError('identity-mismatch');
        const result = await client.call('RetrieveUserQuotaSummary', { forceRefresh: true }, SavedQuotaSummaryResponse, { timeoutMs: left() });
        const groups = (result.response?.groups ?? []).flatMap((group) => {
          const name = group.displayName?.trim();
          const buckets = (group.buckets ?? []).flatMap((b) => {
            if (b.disabled || !b.bucketId?.trim()) return [];
            return [{ id: b.bucketId, label: b.displayName || b.window || b.bucketId, window: b.window ?? '', remainingFraction: b.remainingFraction, ...(b.resetTime ? { resetTime: b.resetTime } : {}) }];
          });
          return name && buckets.length ? [{ name, ...(group.description ? { description: group.description } : {}), buckets }] : [];
        });
        if (!groups.length) throw new AgyError('bad-response');
        if (ended || (await who()) !== id) throw new AgyError('identity-mismatch');
        return groups;
      } catch (e) {
        if (!(e instanceof RpcError)) throw e;
        if (e.code === 'unreachable') {
          await delay(150);
          continue;
        }
        if (e.code === 'timeout') throw new AgyError('timeout');
        if (e.code === 'schema') throw new AgyError('bad-response');
        throw new AgyError(classifyAgy('', log + '\n' + e.message));
      }
    }
    throw new AgyError('timeout');
  } finally {
    child.stdin.end();
    if (!ended) await Promise.race([closed, delay(500, undefined, { ref: false })]);
    if (!ended) {
      killProcessTree(child, { graceMs: 500 });
      await Promise.race([closed, delay(1500, undefined, { ref: false })]);
    }
  }
}
