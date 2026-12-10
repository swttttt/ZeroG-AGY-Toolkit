import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { HostCheckItem, HostCheckResult, HostGate } from '../shared/api.js';
import { isVerifiedHost } from '../shared/host-anchors.js';
import { HOST_RPC } from '../host/contract.js';
import { hostEnums } from '../host/enums.js';
import type { RpcMethodHealth } from '../host/ls-client.js';
import { isSessionId, transcriptPath, type HostPaths } from '../host/paths.js';
import { parseTranscript } from '../telemetry/transcript.js';
import type { AccountVault } from './account-vault.js';
import type { Logger } from './logger.js';
import type { CompatLog } from './store/compat.js';

/** Enough of a transcript to see that it still parses. */
const TRANSCRIPT_HEAD = 256 * 1024;
/** Conversations looked at for a transcript, newest first. */
const TRANSCRIPT_TRIES = 10;
const RECHECK_FAILED_MS = 60 * 60_000;

export interface HostCheckDeps {
  /** The adapter's read-only probes; the check reads their outcome from `health`. */
  adapter: { probes(): Record<string, () => Promise<unknown>>; authStatus(): Promise<unknown> };
  health: { list(): RpcMethodHealth[] };
  paths: Pick<HostPaths, 'appDataDir' | 'configDir'>;
  /** The saved sign-ins: the check sees whether Antigravity's own one is still readable. */
  vault?: Pick<AccountVault, 'supported' | 'activeId'> | null;
  platform?: NodeJS.Platform;
  now?: () => Date;
}

const exists = (p: string) =>
  stat(p).then(
    (s) => s,
    () => null,
  );

async function readHead(file: string): Promise<string> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(TRANSCRIPT_HEAD);
    const { bytesRead } = await fh.read(buf, 0, TRANSCRIPT_HEAD, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await fh.close();
  }
}

/** The newest conversations' transcripts: found, and parsed into steps. */
async function transcriptItem(appDataDir: string): Promise<HostCheckItem> {
  let dirs: { id: string; at: number }[];
  try {
    const names = (await readdir(join(appDataDir, 'brain'))).filter(isSessionId);
    dirs = (await Promise.all(names.map(async (id) => ({ id, at: (await exists(join(appDataDir, 'brain', id)))?.mtimeMs ?? 0 })))).sort((a, b) => b.at - a.at);
  } catch {
    return { id: 'transcript', kind: 'file', state: 'skipped', detail: 'no conversation folder' };
  }
  if (!dirs.length) return { id: 'transcript', kind: 'file', state: 'skipped', detail: 'no conversations yet' };
  for (const { id } of dirs.slice(0, TRANSCRIPT_TRIES)) {
    const file = transcriptPath(appDataDir, id);
    if (!(await exists(file))) continue;
    const stats = parseTranscript(await readHead(file));
    return stats.steps > 0 ? { id: 'transcript', kind: 'file', state: 'ok' } : { id: 'transcript', kind: 'file', state: 'failed', detail: 'no step could be read' };
  }
  return { id: 'transcript', kind: 'file', state: 'failed', detail: `none in the ${Math.min(dirs.length, TRANSCRIPT_TRIES)} newest conversations` };
}

/**
 * Looks at everything ZeroG reads from Antigravity outside its window, after
 * an update: the read-only language-server calls (as their health says once
 * the probes ran), the conversation folders and transcripts, the plugin
 * folder, and the stored sign-in. It changes nothing.
 */
export async function runHostCheck(version: string, deps: HostCheckDeps): Promise<HostCheckResult> {
  const now = deps.now ?? (() => new Date());
  const started = now().toISOString();
  const items: HostCheckItem[] = [];

  // 1. The language server: run the probes, then read what each method did.
  const probes = Object.values(deps.adapter.probes());
  await Promise.all([...probes.map((p) => p().catch(() => {})), deps.adapter.authStatus().catch(() => {})]);
  const health = new Map(deps.health.list().map((m) => [m.method, m]));
  for (const { method } of HOST_RPC.filter((m) => 'probe' in m && m.probe)) {
    const h = health.get(method);
    if (!h || h.lastAt < started) items.push({ id: method, kind: 'rpc', state: 'skipped', detail: 'not called' });
    else if (h.lastCode === null) items.push({ id: method, kind: 'rpc', state: 'ok' });
    else items.push({ id: method, kind: 'rpc', state: 'failed', detail: `${h.lastCode}: ${h.lastError ?? ''}`.slice(0, 240) });
  }

  // 2. Folders and files.
  const brain = await exists(join(deps.paths.appDataDir, 'brain'));
  items.push(brain?.isDirectory() ? { id: 'brain', kind: 'file', state: 'ok' } : { id: 'brain', kind: 'file', state: 'failed', detail: 'not found' });
  items.push(await transcriptItem(deps.paths.appDataDir).catch((e): HostCheckItem => ({ id: 'transcript', kind: 'file', state: 'failed', detail: (e as Error).message.slice(0, 240) })));
  const plugins = await exists(join(deps.paths.configDir, 'plugins'));
  items.push(plugins?.isDirectory() ? { id: 'plugins', kind: 'file', state: 'ok' } : { id: 'plugins', kind: 'file', state: 'failed', detail: 'not found' });

  // 3. The sign-in: readable means ZeroG can tell whose it is (a changed format is "not recognised").
  const vault = deps.vault;
  if (vault?.supported) {
    try {
      const id = await vault.activeId();
      items.push(
        id === undefined
          ? { id: 'credential', kind: 'credential', state: 'skipped', detail: 'Antigravity is signed out' }
          : id === null
            ? { id: 'credential', kind: 'credential', state: 'failed', detail: 'not recognised' }
            : { id: 'credential', kind: 'credential', state: 'ok' },
      );
    } catch (error) {
      items.push({ id: 'credential', kind: 'credential', state: 'failed', detail: (error as Error).message.slice(0, 240) });
    }
    // Windows keeps a scope id next to the sign-in; a switch carries it along.
    const scopeFile = (vault as { targets?: { scopeFile?: unknown } }).targets?.scopeFile;
    if ((deps.platform ?? process.platform) === 'win32' && typeof scopeFile === 'string') {
      items.push((await exists(scopeFile)) ? { id: 'scope', kind: 'file', state: 'ok' } : { id: 'scope', kind: 'file', state: 'failed', detail: 'not found' });
    }
  }

  return { version, at: started, ok: items.every((i) => i.state !== 'failed'), items };
}

export interface HostWatchDeps extends HostCheckDeps {
  compat: CompatLog;
  /** The running Antigravity version (adapter.hostVersion). */
  version: () => Promise<string | null>;
  log: Logger;
  /** Enum values met since the last look (host/enums.ts). */
  enums?: { take(): Partial<Record<string, string[]>> };
}

/**
 * Notices when Antigravity runs a version it has not run before, records it,
 * and checks it once. Nothing is switched off from here: in-window parts turn
 * themselves off when what they attach to is gone, and the check's result only
 * decides whether account switching asks first on an unverified version.
 */
export class HostWatch {
  private timer: NodeJS.Timeout | null = null;
  private first: NodeJS.Timeout | null = null;
  private running: Promise<HostCheckResult> | null = null;
  private last: string | null = null;

  constructor(private readonly deps: HostWatchDeps) {}

  start(firstDelayMs = 20_000, everyMs = 10 * 60_000): void {
    // A look that fails is tried again at the next one; unhandled, the rejection would end the service.
    const look = () => void this.tick().catch((error) => this.deps.log.warn('compat', `version check failed: ${(error as Error).message}`));
    this.first = setTimeout(look, firstDelayMs);
    this.first.unref?.();
    this.timer = setInterval(look, everyMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.first) clearTimeout(this.first);
    if (this.timer) clearInterval(this.timer);
    this.first = this.timer = null;
  }

  /** The running version, or the last one seen when Antigravity is not answering right now. */
  async version(): Promise<string | null> {
    const v = await this.deps.version().catch(() => null);
    if (v) this.last = v;
    return v ?? this.last;
  }

  async tick(): Promise<void> {
    const version = await this.version();
    if (!version) return;
    const { compat } = this.deps;
    compat.observe(version);
    compat.enums(version, (this.deps.enums ?? hostEnums).take());
    const prev = compat.checkOf(version);
    const now = (this.deps.now ?? (() => new Date()))().getTime();
    if (!prev || (!prev.ok && now - Date.parse(prev.at) > RECHECK_FAILED_MS)) await this.check(version).catch(() => {});
  }

  /** Runs the check now (one at a time) and records it. */
  async check(version?: string | null): Promise<HostCheckResult | null> {
    const v = version ?? (await this.version());
    if (!v) return null;
    if (this.running) return this.running;
    this.running = (async () => {
      try {
        const result = await runHostCheck(v, this.deps);
        this.deps.compat.setCheck(result);
        const failed = result.items.filter((i) => i.state === 'failed');
        if (failed.length) this.deps.log.warn('compat', `Antigravity ${v}: ${failed.map((i) => `${i.id} (${i.detail ?? 'failed'})`).join(', ')}`);
        else this.deps.log.info('compat', `Antigravity ${v}: everything ZeroG reads was found${isVerifiedHost(v) ? '' : ' (version not yet verified by hand)'}`);
        return result;
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /** Whether account switching may run without asking; checks a version first when it never was. */
  async gate(): Promise<HostGate> {
    const v = await this.version();
    if (v && !isVerifiedHost(v) && !this.deps.compat.checkOf(v)) await this.check(v).catch(() => null);
    return this.deps.compat.gate(v);
  }

  /** The user allowed account switching on the running version. */
  async allowSwitch(): Promise<string | null> {
    const v = await this.version();
    if (v) {
      this.deps.compat.allowSwitch(v);
      this.deps.log.info('compat', `account switching allowed by the user on Antigravity ${v}`);
    }
    return v;
  }
}
