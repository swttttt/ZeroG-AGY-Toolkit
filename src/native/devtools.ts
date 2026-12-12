import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Antigravity is Electron: when it was started with `--remote-debugging-port`
 * Chromium writes the chosen port to `DevToolsActivePort` in its user-data
 * folder. Nothing here opens a port — ZeroG only uses one the user's launch
 * of Antigravity already opened, and only on the loopback interface.
 */
export function portFileCandidates(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string[] {
  if (env.ZEROG_DEVTOOLS_PORT_FILE) return [env.ZEROG_DEVTOOLS_PORT_FILE];
  if (platform === 'win32') {
    return [join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Antigravity', 'DevToolsActivePort')];
  }
  if (platform === 'darwin') {
    return [join(home, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort')];
  }
  return [join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Antigravity', 'DevToolsActivePort')];
}

/** First line of DevToolsActivePort is the port; the file can outlive the process, so callers must probe it. */
export async function readDevtoolsPort(files: string[]): Promise<number | null> {
  for (const file of files) {
    const text = await readFile(file, 'utf8').catch(() => null);
    if (text === null) continue;
    const port = Number(text.split(/\r?\n/)[0]?.trim());
    if (Number.isInteger(port) && port > 0 && port < 65536) return port;
  }
  return null;
}

export interface CdpTarget {
  id: string;
  type: string;
  title: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

export type PortState = 'missing' | 'unreachable' | 'foreign' | 'ok';

export interface EndpointProbe {
  state: PortState;
  port?: number;
  /** "Antigravity/2.38.0 Chrome/152…" style product string, only when state is ok. */
  browser?: string;
  error?: string;
}

async function getJson(url: string, timeoutMs: number): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * Confirms the port really belongs to Antigravity: a stale port file can point
 * at a port some other program now owns, and ZeroG must never talk to that.
 */
export async function probeEndpoint(port: number | null, timeoutMs = 1500): Promise<EndpointProbe> {
  if (!port) return { state: 'missing' };
  let version: { Browser?: unknown; 'User-Agent'?: unknown };
  try {
    version = (await getJson(`http://127.0.0.1:${port}/json/version`, timeoutMs)) as typeof version;
  } catch (error) {
    return { state: 'unreachable', port, error: (error as Error).message };
  }
  const ua = typeof version?.['User-Agent'] === 'string' ? version['User-Agent'] : '';
  const match = /\bAntigravity\/([\w.-]+)/.exec(ua);
  if (!match) return { state: 'foreign', port, error: 'the debugging port does not belong to Antigravity' };
  const chrome = /\bChrome\/([\d.]+)/.exec(ua)?.[1];
  return { state: 'ok', port, browser: `Antigravity/${match[1]}${chrome ? ` Chrome/${chrome}` : ''}` };
}

export async function listTargets(port: number, timeoutMs = 1500): Promise<CdpTarget[]> {
  const raw = await getJson(`http://127.0.0.1:${port}/json/list`, timeoutMs);
  if (!Array.isArray(raw)) return [];
  return raw.filter((t): t is CdpTarget => !!t && typeof t === 'object' && typeof (t as CdpTarget).id === 'string' && typeof (t as CdpTarget).url === 'string');
}

/**
 * Older hubs use a separate HTTPS listener. Since 2.40 the hub can instead
 * share the language server's HTTP port. Accept HTTP only on that exact
 * listener, never an unrelated local app open in the embedded browser.
 */
export function isHubPage(target: CdpTarget, port: number, lsAddress?: string | null): boolean {
  if (target.type !== 'page') return false;
  let url: URL;
  try {
    url = new URL(target.url);
  } catch {
    return false;
  }
  if (url.hostname !== '127.0.0.1' || url.username || url.password) return false;
  if (url.protocol === 'http:') {
    // Discovery returns host:port. The sidecar receives localhost while daemon files use 127.0.0.1.
    const lsPort = /^(?:localhost|127\.0\.0\.1):([1-9]\d{0,4})$/i.exec(lsAddress ?? '')?.[1];
    if (!lsPort || lsPort !== (url.port || '80')) return false;
  } else if (url.protocol !== 'https:') return false;
  const ws = target.webSocketDebuggerUrl;
  if (!ws) return false;
  // The socket must lead back to the same loopback debugging port.
  try {
    const w = new URL(ws);
    return w.protocol === 'ws:' && (w.hostname === '127.0.0.1' || w.hostname === 'localhost') && Number(w.port) === port;
  } catch {
    return false;
  }
}

/** Page path without query or hash: plugin and hub URLs carry access tokens. */
export function safePath(url: string): string {
  try {
    const u = new URL(url);
    // Conversation ids are not secret but are not needed either.
    return u.pathname.replace(/^\/c\/[^/]+/, '/c/…');
  } catch {
    return '';
  }
}
