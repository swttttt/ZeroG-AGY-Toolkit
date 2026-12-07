// Standalone proxy management (no TUN required): local proxy port detection,
// connectivity & latency checks, HTTP/1.1 forcing, and auth-relay coordination.
import { execFile } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { connect as netConnect, isIP } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import type { DetectedProxy, ProxySettings, ProxyStatusResponse, ProxyTestResult } from '../shared/api.js';
import type { Logger } from './logger.js';
import { writeFileAtomic } from './store/atomic.js';
import { connectThroughProxy, maskProxyUrl, parseProxyUrl, ProxyRelay, type ParsedProxy } from './proxy-relay.js';

export const DEFAULT_TEST_TARGET = 'https://www.googleapis.com/generate_204';
export const FORCE_HTTP1_FLAG = '--disable-http2';

/** Common local proxy clients probed on 127.0.0.1. */
export const KNOWN_LOCAL_PORTS: readonly { port: number; protocol: 'http' | 'socks5'; label: string }[] = [
  { port: 7890, protocol: 'http', label: 'Clash / Mihomo (HTTP)' },
  { port: 7897, protocol: 'http', label: 'Clash Verge Rev (HTTP)' },
  { port: 7891, protocol: 'socks5', label: 'Clash / Mihomo (SOCKS5)' },
  { port: 10809, protocol: 'http', label: 'v2rayN (HTTP)' },
  { port: 10808, protocol: 'socks5', label: 'v2rayN (SOCKS5)' },
  { port: 1087, protocol: 'http', label: 'V2RayU / ShadowsocksX-NG (HTTP)' },
  { port: 1086, protocol: 'socks5', label: 'ShadowsocksX-NG (SOCKS5)' },
  { port: 1080, protocol: 'socks5', label: 'SOCKS5 (1080)' },
  { port: 6152, protocol: 'http', label: 'Surge (HTTP)' },
  { port: 6153, protocol: 'socks5', label: 'Surge (SOCKS5)' },
  { port: 2081, protocol: 'http', label: 'Sing-box / Nekoray (HTTP)' },
  { port: 2080, protocol: 'socks5', label: 'Sing-box / Nekoray (SOCKS5)' },
  { port: 8888, protocol: 'http', label: 'Charles / HTTP (8888)' },
  { port: 9090, protocol: 'http', label: 'Proxyman / HTTP (9090)' },
];

/** Builds Antigravity launch flags for enhanced mode, standalone proxy, and HTTP/1.1 forcing. */
export function buildLaunchFlags(opts: { debugFlag?: string; proxyUrl?: string | null; forceHttp1?: boolean }): string[] {
  const args: string[] = [];
  if (opts.debugFlag) args.push(opts.debugFlag);
  if (opts.proxyUrl) {
    const parsed = parseProxyUrl(opts.proxyUrl);
    // Never place credentials into command-line flags; authenticated proxies travel through ProxyRelay.
    if (parsed && !parsed.hasAuth) args.push(`--proxy-server=${parsed.cleanUrl}`);
  }
  if (opts.forceHttp1) args.push(FORCE_HTTP1_FLAG);
  return args;
}

/** Probes whether a local TCP port accepts connections on 127.0.0.1. */
export function probeTcpPort(host: string, port: number, timeoutMs = 250): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = netConnect({ host, port });
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sock.destroy();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    sock.once('connect', () => finish(true));
    sock.once('error', () => finish(false));
  });
}

function readMacSystemProxies(): Promise<DetectedProxy[]> {
  return new Promise((resolve) => {
    execFile('/usr/sbin/scutil', ['--proxy'], { timeout: 1500 }, (error, stdout) => {
      if (error) return resolve([]);
      const text = String(stdout);
      const val = (key: string) => new RegExp(`^\\s*${key}\\s*:\\s*(\\S+)`, 'm').exec(text)?.[1];
      const out: DetectedProxy[] = [];
      if (val('HTTPEnable') === '1') {
        const host = val('HTTPProxy');
        const port = Number(val('HTTPPort'));
        if (host && Number.isInteger(port) && port > 0) {
          out.push({ url: `http://${host}:${port}`, protocol: 'http', port, source: 'system', label: 'macOS System HTTP' });
        }
      }
      if (val('SOCKSEnable') === '1') {
        const host = val('SOCKSProxy');
        const port = Number(val('SOCKSPort'));
        if (host && Number.isInteger(port) && port > 0) {
          out.push({ url: `socks5://${host}:${port}`, protocol: 'socks5', port, source: 'system', label: 'macOS System SOCKS5' });
        }
      }
      resolve(out);
    });
  });
}

export interface DetectProxyOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  ports?: readonly { port: number; protocol: 'http' | 'socks5'; label: string }[];
  probe?: (host: string, port: number, timeoutMs?: number) => Promise<boolean>;
  systemProxies?: () => Promise<DetectedProxy[]>;
}

/** Detects configured system/env proxies and active local proxy ports in parallel. */
export async function detectLocalProxies(opts: DetectProxyOptions = {}): Promise<DetectedProxy[]> {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const ports = opts.ports ?? KNOWN_LOCAL_PORTS;
  const probe = opts.probe ?? probeTcpPort;

  const found: DetectedProxy[] = [];
  const seen = new Set<string>();
  const add = (item: DetectedProxy) => {
    if (seen.has(item.url)) return;
    seen.add(item.url);
    found.push(item);
  };

  for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
    const parsed = parseProxyUrl(env[key] ?? '');
    if (!parsed) continue;
    const protocol: 'http' | 'socks5' = parsed.protocol.startsWith('socks5') ? 'socks5' : 'http';
    add({ url: parsed.cleanUrl, protocol, port: parsed.port, source: 'env', label: `Env ${key}` });
  }

  const [sysList, portResults] = await Promise.all([
    opts.systemProxies ? opts.systemProxies() : platform === 'darwin' ? readMacSystemProxies() : Promise.resolve([]),
    Promise.all(ports.map(async (entry) => ((await probe('127.0.0.1', entry.port, 250)) ? entry : null))),
  ]);

  for (const s of sysList) add(s);
  for (const hit of portResults) {
    if (!hit) continue;
    add({ url: `${hit.protocol}://127.0.0.1:${hit.port}`, protocol: hit.protocol, port: hit.port, source: 'port', label: hit.label });
  }
  return found;
}

export interface TestProxyOptions {
  forceHttp1?: boolean;
  targetUrl?: string;
  timeoutMs?: number;
  /** Allows testing against a loopback self-signed TLS server in unit tests only. */
  rejectUnauthorized?: boolean;
}

/** Tests proxy TCP reachability and an end-to-end proxied request to the target endpoint. */
export async function testProxy(rawUrl: string, opts: TestProxyOptions = {}): Promise<ProxyTestResult> {
  const targetUrl = opts.targetUrl ?? DEFAULT_TEST_TARGET;
  const forceHttp1 = !!opts.forceHttp1;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const checkedAt = new Date().toISOString();

  const parsed = parseProxyUrl(rawUrl);
  if (!parsed) {
    return { ok: false, proxyReachable: false, targetUrl, forceHttp1, usedRelay: false, error: 'Invalid proxy URL (use http://, https://, socks5:// or socks5h://)', checkedAt };
  }

  let target: URL;
  try {
    target = new URL(targetUrl);
  } catch {
    return { ok: false, proxyReachable: false, targetUrl, forceHttp1, usedRelay: parsed.hasAuth, error: 'Invalid target URL', checkedAt };
  }
  const targetHost = target.hostname.replace(/^\[|\]$/g, '');
  const targetPort = target.port ? Number(target.port) : target.protocol === 'https:' ? 443 : 80;

  const started = Date.now();
  const reachable = await probeTcpPort(parsed.host, parsed.port, Math.min(timeoutMs, 3000));
  if (!reachable) {
    return {
      ok: false,
      proxyReachable: false,
      targetUrl,
      forceHttp1,
      usedRelay: parsed.hasAuth,
      error: `Cannot reach proxy at ${parsed.host}:${parsed.port}`,
      checkedAt,
    };
  }

  try {
    const { socket } = await connectThroughProxy(parsed, targetHost, targetPort, timeoutMs);
    const stream =
      target.protocol === 'https:'
        ? await new Promise<import('node:tls').TLSSocket>((resolve, reject) => {
            const tlsSock = tlsConnect({
              socket,
              servername: isIP(targetHost) ? undefined : targetHost,
              ALPNProtocols: forceHttp1 ? ['http/1.1'] : ['http/1.1'],
              rejectUnauthorized: opts.rejectUnauthorized ?? true,
            });
            const t = setTimeout(() => {
              tlsSock.destroy();
              reject(new Error('TLS handshake timed out'));
            }, timeoutMs);
            tlsSock.once('secureConnect', () => {
              clearTimeout(t);
              resolve(tlsSock);
            });
            tlsSock.once('error', (err) => {
              clearTimeout(t);
              reject(err);
            });
          })
        : socket;

    const status = await new Promise<number>((resolve, reject) => {
      let buf = '';
      const t = setTimeout(() => {
        stream.destroy();
        reject(new Error(`target request timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      const finish = (fn: () => void) => {
        clearTimeout(t);
        stream.destroy();
        fn();
      };
      stream.on('data', (chunk: Buffer) => {
        buf += chunk.toString('latin1');
        const nl = buf.indexOf('\r\n');
        if (nl >= 0) {
          const m = /^HTTP\/\d\.\d\s+(\d{3})/.exec(buf.slice(0, nl));
          if (m) finish(() => resolve(Number(m[1])));
          else finish(() => reject(new Error(`unexpected target response: ${buf.slice(0, 60)}`)));
        } else if (buf.length > 4096) {
          finish(() => reject(new Error('invalid HTTP response from target')));
        }
      });
      stream.once('error', (err) => finish(() => reject(err)));
      stream.once('end', () => finish(() => reject(new Error('target closed connection before responding'))));
      const path = `${target.pathname || '/'}${target.search}`;
      stream.write(`GET ${path} HTTP/1.1\r\nHost: ${target.host}\r\nUser-Agent: ZeroG-ProxyCheck\r\nConnection: close\r\n\r\n`);
    });

    const latencyMs = Math.max(1, Date.now() - started);
    const ok = status >= 200 && status < 500;
    return {
      ok,
      proxyReachable: true,
      latencyMs,
      targetStatus: status,
      targetUrl,
      forceHttp1,
      usedRelay: parsed.hasAuth,
      ...(ok ? {} : { error: `Target returned HTTP ${status}` }),
      checkedAt,
    };
  } catch (error) {
    return {
      ok: false,
      proxyReachable: true,
      latencyMs: Math.max(1, Date.now() - started),
      targetUrl,
      forceHttp1,
      usedRelay: parsed.hasAuth,
      error: (error as Error).message.slice(0, 240),
      checkedAt,
    };
  }
}

/**
 * The relay's port is picked once from this range and kept: below the ranges Windows and macOS
 * (49152–65535) and Linux (32768–60999) hand out for outgoing connections, so no connection of
 * another program takes it while Antigravity is closed.
 */
export const RELAY_PORT_MIN = 20_000;
export const RELAY_PORT_MAX = 32_767;
/** Ports tried before falling back to any free one. */
const RELAY_PORT_TRIES = 12;
/** Listen errors that mean "this port cannot be ours", not "the relay cannot start". */
const PORT_TAKEN = new Set(['EADDRINUSE', 'EACCES']);

export interface RelayMove {
  from: number;
  to: number;
}

export interface ProxyManagerDeps {
  settings: () => ProxySettings;
  log: Logger;
  debugFlag: string;
  detect?: () => Promise<DetectedProxy[]>;
  /**
   * Where the relay's port is kept between starts (the sidecar's data folder), so the
   * `--proxy-server` written into shortcuts and launchers stays valid. Without it the relay takes
   * any free port on each start (dev and standalone servers, which never write launch flags).
   */
  stateFile?: string;
  /** A candidate port within RELAY_PORT_MIN..RELAY_PORT_MAX (tests replace it). */
  pickPort?: () => number;
  /**
   * The kept port was taken by another program, so the relay moved: launch flags written before
   * point at the old port. Called without waiting for it.
   */
  onRelayMoved?: (move: RelayMove) => void | Promise<void>;
}

const randomRelayPort = () => RELAY_PORT_MIN + randomInt(RELAY_PORT_MAX - RELAY_PORT_MIN + 1);
const validPort = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1024 && v <= 65_535;

/** Coordinates ProxyRelay lifecycle with ZeroG settings and exposes effective launch flags. */
export class ProxyManager {
  private readonly relay = new ProxyRelay();
  private relayError: string | undefined;
  private lastDetected: DetectedProxy[] = [];
  /** The kept port: undefined until read from the state file, null when there is none yet. */
  private keptPort: number | null | undefined;
  private moved: (RelayMove & { at: string }) | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: ProxyManagerDeps) {}

  private parsed(): ParsedProxy | null {
    const s = this.deps.settings();
    if (!s.enabled || !s.url.trim()) return null;
    return parseProxyUrl(s.url);
  }

  /** Starts or stops the loopback credential relay to match current proxy settings (one at a time). */
  sync(): Promise<void> {
    const run = this.queue.then(() => this.syncNow());
    this.queue = run.catch(() => {});
    return run;
  }

  private async syncNow(): Promise<void> {
    const p = this.parsed();
    if (!p || !p.hasAuth) {
      this.relayError = undefined;
      await this.relay.stop();
      return;
    }
    const wasRunning = this.relay.running;
    try {
      const localUrl = wasRunning || !this.deps.stateFile ? await this.relay.start(p) : await this.startOnKeptPort(p);
      this.relayError = undefined;
      if (!wasRunning) this.deps.log.info('proxy', `authenticated proxy relay listening on ${localUrl} → ${maskProxyUrl(p.rawUrl)}`);
    } catch (error) {
      this.relayError = (error as Error).message;
      this.deps.log.warn('proxy', `failed to start proxy relay: ${this.relayError}`);
    }
  }

  private async readKeptPort(file: string): Promise<number | null> {
    if (this.keptPort !== undefined) return this.keptPort;
    try {
      const port = (JSON.parse(await readFile(file, 'utf8')) as { port?: unknown }).port;
      this.keptPort = validPort(port) ? port : null;
    } catch {
      this.keptPort = null;
    }
    return this.keptPort;
  }

  /** Listens on the kept port; when another program has it, on a new one that is kept from then on. */
  private async startOnKeptPort(p: ParsedProxy): Promise<string> {
    const file = this.deps.stateFile!;
    const kept = await this.readKeptPort(file);
    const pick = this.deps.pickPort ?? randomRelayPort;
    const tried = new Set<number>();
    for (let i = 0; i < RELAY_PORT_TRIES; i++) {
      const port = i === 0 && kept ? kept : pick();
      if (tried.has(port)) continue;
      tried.add(port);
      try {
        const url = await this.relay.start(p, port);
        if (port !== kept) await this.keep(file, port, kept);
        return url;
      } catch (error) {
        if (!PORT_TAKEN.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
      }
    }
    // Every candidate was taken: any free port, kept from now on.
    const url = await this.relay.start(p, 0);
    await this.keep(file, this.relay.port!, kept);
    return url;
  }

  private async keep(file: string, port: number, previous: number | null): Promise<void> {
    this.keptPort = port;
    await writeFileAtomic(file, `${JSON.stringify({ port }, null, 2)}\n`).catch((error: Error) => this.deps.log.warn('proxy', `relay port not saved: ${error.message}`));
    if (!previous) return;
    this.moved = { from: previous, to: port, at: new Date().toISOString() };
    this.deps.log.warn('proxy', `relay port ${previous} is used by another program; the relay moved to ${port}`);
    if (this.deps.onRelayMoved) {
      void Promise.resolve()
        .then(() => this.deps.onRelayMoved!({ from: previous, to: port }))
        .catch((error: Error) => this.deps.log.warn('proxy', `launch flags not updated after the relay moved: ${error.message}`));
    }
  }

  /** Proxy URL safe to hand to Antigravity (local relay when authenticated, else direct URL). */
  effectiveProxyUrl(): string | null {
    const p = this.parsed();
    if (!p) return null;
    if (p.hasAuth) return this.relay.url;
    return p.cleanUrl;
  }

  /** Extra environment variables for Antigravity launches (e.g. GODEBUG=http2client=0). */
  launchEnv(): Record<string, string> {
    const s = this.deps.settings();
    const out: Record<string, string> = {};
    if (s.enabled && s.forceHttp1) out.GODEBUG = 'http2client=0';
    return out;
  }

  /** Effective Antigravity CLI flags including debug port, standalone proxy, and force HTTP/1.1. */
  launchArgs(includeDebug = true): string[] {
    const s = this.deps.settings();
    return buildLaunchFlags({
      ...(includeDebug ? { debugFlag: this.deps.debugFlag } : {}),
      proxyUrl: this.effectiveProxyUrl(),
      forceHttp1: s.enabled && s.forceHttp1,
    });
  }

  async detect(): Promise<DetectedProxy[]> {
    this.lastDetected = await (this.deps.detect ? this.deps.detect() : detectLocalProxies());
    return this.lastDetected;
  }

  async status(): Promise<ProxyStatusResponse> {
    await this.sync();
    const s = this.deps.settings();
    const p = s.url.trim() ? parseProxyUrl(s.url) : null;
    return {
      enabled: s.enabled,
      url: maskProxyUrl(s.url),
      hasAuth: !!p?.hasAuth,
      forceHttp1: s.forceHttp1,
      relay: {
        running: this.relay.running,
        url: this.relay.url,
        port: this.relay.port,
        ...(this.moved ? { moved: this.moved } : {}),
        ...(this.relayError ? { error: this.relayError } : {}),
      },
      effectiveProxyUrl: this.effectiveProxyUrl(),
      launchArgs: this.launchArgs(true),
      detected: this.lastDetected,
    };
  }

  async test(rawUrl?: string, forceHttp1?: boolean, opts?: Omit<TestProxyOptions, 'forceHttp1'>): Promise<ProxyTestResult> {
    const s = this.deps.settings();
    const candidate = typeof rawUrl === 'string' && rawUrl.trim() && !rawUrl.includes('•••') ? rawUrl.trim() : s.url;
    return testProxy(candidate, { ...opts, forceHttp1: forceHttp1 ?? s.forceHttp1 });
  }

  async stop(): Promise<void> {
    await this.relay.stop();
  }
}
