import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { HostSnapshot, MetaResponse } from '../../../src/shared/api';
import { ApiError, request } from './api';

interface Entry {
  data?: unknown;
  error?: ApiError;
  at: number;
  inflight?: Promise<void>;
}

const store = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
const allListeners = new Set<() => void>();

function emit(key: string) {
  listeners.get(key)?.forEach((l) => l());
}

/** The request failed because Antigravity's language server is not reachable. */
export function isHostDown(error: ApiError | undefined): boolean {
  return error?.code === 'host_unreachable' || error?.code === 'host_timeout';
}

// Host status comes from two cheap endpoints that always answer 200: the
// sidebar polls /api/meta, the dashboard and agents page poll /api/host.
function hostStatus(key: string, data: unknown): boolean | undefined {
  if (key === '/api/meta') return (data as MetaResponse | undefined)?.host?.connected;
  if (key === '/api/host') return (data as HostSnapshot | undefined)?.connection?.connected;
  return undefined;
}

function hostKnownDown(): boolean {
  return hostStatus('/api/meta', store.get('/api/meta')?.data) === false || hostStatus('/api/host', store.get('/api/host')?.data) === false;
}

/** While the host is known to be down, polling a host-backed endpoint only repeats the same 503. */
function parked(key: string): boolean {
  return isHostDown(store.get(key)?.error) && hostKnownDown();
}

/** The host came back: refetch everything on screen that failed because it was down. */
function resumeHostResources() {
  for (const [key, set] of listeners) if (set.size && isHostDown(store.get(key)?.error) && !store.get(key)?.inflight) void load(key);
}

function load(key: string): Promise<void> {
  const entry = store.get(key) ?? { at: 0 };
  if (entry.inflight) return entry.inflight;
  const inflight = request<unknown>(key)
    .then((data) => {
      store.set(key, { data, at: Date.now() });
      if (hostStatus(key, data) === true) queueMicrotask(resumeHostResources);
    })
    .catch((error: unknown) => {
      const err = error instanceof ApiError ? error : new ApiError(0, 'network', String(error));
      // Keep the last good data; surface the error beside it.
      store.set(key, { ...store.get(key), error: err, at: Date.now(), inflight: undefined });
    })
    .finally(() => emit(key));
  store.set(key, { ...entry, inflight });
  emit(key);
  return inflight;
}

/** Re-fetches every resource currently on screen. */
export function refreshAll(): void {
  for (const key of listeners.keys()) if (listeners.get(key)?.size) void load(key);
  allListeners.forEach((l) => l());
}

export function onRefreshAll(listener: () => void): () => void {
  allListeners.add(listener);
  return () => allListeners.delete(listener);
}

export interface Resource<T> {
  data: T | undefined;
  error: ApiError | undefined;
  loading: boolean;
  refreshing: boolean;
  updatedAt: number;
  reload: () => Promise<void>;
}

/**
 * Stale-while-revalidate fetch shared across components: two cards asking for
 * the same endpoint issue one request. Optional polling pauses while hidden,
 * and pauses for host-backed endpoints while Antigravity is known to be down
 * (manual reloads still go through).
 */
export function useResource<T>(key: string | null, options: { pollMs?: number; maxAgeMs?: number } = {}): Resource<T> {
  const { pollMs, maxAgeMs = 15_000 } = options;

  const subscribe = useCallback(
    (cb: () => void) => {
      if (!key) return () => {};
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(cb);
      return () => set!.delete(cb);
    },
    [key],
  );
  const entry = useSyncExternalStore(subscribe, () => (key ? store.get(key) : undefined));

  useEffect(() => {
    if (!key) return;
    const e = store.get(key);
    if (e && parked(key)) return;
    if (!e || (!e.inflight && Date.now() - e.at > maxAgeMs) || (e.error && !e.inflight)) void load(key);
  }, [key, maxAgeMs]);

  useEffect(() => {
    if (!key || !pollMs) return;
    const tick = () => {
      if (document.visibilityState === 'visible' && !parked(key)) void load(key);
    };
    const id = window.setInterval(tick, pollMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [key, pollMs]);

  const reload = useCallback(() => (key ? load(key) : Promise.resolve()), [key]);
  return {
    data: entry?.data as T | undefined,
    error: entry?.error,
    loading: Boolean(key) && entry?.data === undefined && !entry?.error,
    refreshing: Boolean(entry?.inflight),
    updatedAt: entry?.at ?? 0,
    reload,
  };
}

export function primeResource(key: string, data: unknown): void {
  store.set(key, { data, at: Date.now() });
  emit(key);
}

/** After a change: refetch `key` now if something shows it, else drop the cached copy. */
export function invalidate(key: string): void {
  if (listeners.get(key)?.size) void load(key);
  else store.delete(key);
}
