interface SidecarBridge {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  conversationId?: string | null;
  onWorkspaceChange?: (listener: (uris: string[]) => void) => () => void;
}

declare global {
  interface Window {
    sidecar?: SidecarBridge;
    __ANTIGRAVITY_SIDECAR_CONFIG__?: { token?: string };
    __ZEROG_MCP_APP__?: boolean;
  }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function token(): string | null {
  return window.__ANTIGRAVITY_SIDECAR_CONFIG__?.token ?? new URLSearchParams(window.location.search).get('token');
}

/**
 * Inside Antigravity the host bridge (window.sidecar.fetch) attaches the
 * sidecar token; standalone we add it ourselves when the URL carries one.
 */
async function rawFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (window.sidecar?.fetch) return window.sidecar.fetch(path, init);
  const headers = new Headers(init.headers);
  const t = token();
  if (t) headers.set('X-Sidecar-Token', t);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(path, { ...init, headers });
}

/** The reply and the text it was parsed from: the shared cache (./resource.ts) tells an unchanged reply by its text. */
export async function requestWithText<T>(path: string, init?: RequestInit): Promise<{ body: T; text: string }> {
  let res: Response;
  try {
    res = await rawFetch(path, init);
  } catch (error) {
    throw new ApiError(0, 'network', (error as Error).message);
  }
  const text = await res.text();
  let body: unknown;
  let json = true;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    json = false;
  }
  if (!res.ok) {
    const b = (body ?? {}) as { error?: string; code?: string };
    throw new ApiError(res.status, b.code ?? (res.status === 401 ? 'unauthorized' : 'http'), b.error ?? `HTTP ${res.status}`);
  }
  // A success that is not JSON (a page from something in between, a reply cut short) is a failure,
  // not "no data": a page waiting for the data would otherwise show its placeholder for good.
  if (!json) throw new ApiError(res.status, 'bad_reply', `The reply to ${path.split('?')[0]} is not JSON (HTTP ${res.status})`);
  return { body: body as T, text };
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return (await requestWithText<T>(path, init)).body;
}

export function postJson<T>(path: string, data: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
}

/** Fetches a file endpoint (token-authenticated) and saves it via a blob link. */
export async function download(path: string, fallbackName: string): Promise<string> {
  const res = await rawFetch(path);
  if (!res.ok) throw new ApiError(res.status, 'download', `HTTP ${res.status}`);
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}

/** A text reply (an export to copy), with the same token handling as every other request. */
export async function fetchText(path: string): Promise<string> {
  const res = await rawFetch(path);
  if (!res.ok) throw new ApiError(res.status, 'fetch', `HTTP ${res.status}`);
  return res.text();
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Clipboard API can be blocked inside a host iframe: fall back to a selection copy.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) throw new Error('copy failed');
  }
}
