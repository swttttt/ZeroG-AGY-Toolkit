import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { HostSnapshot, MetaResponse } from '../../../src/shared/api';
import { ApiError, requestWithText } from './api';

/** What one cached endpoint shows. Replaced, never changed in place, so React can compare snapshots. */
interface Entry {
  data?: unknown;
  error?: ApiError;
  /** When data last came back (0: never). A failed refresh leaves it, so old data is never called new. */
  at: number;
  /** A refresh someone asked for (a refresh button, a change they made) is under way. */
  refreshing: boolean;
}

interface Slot {
  entry: Entry;
  /** The text of the last reply: an identical reply keeps the same data object (memos hold, numbers don't re-animate). */
  text?: string;
  inflight?: Promise<void>;
  /** A fresh load asked for while a request was in flight: it runs as soon as that one settles. */
  queued?: { promise: Promise<void>; resolve: () => void; visible: boolean };
  /** Every request and every primed value takes the next version... */
  version: number;
  /** ...and a reply older than what is shown never replaces it. */
  shown: number;
  /** When the last request settled, well or not: the poll clock. */
  settledAt: number;
  listeners: Set<() => void>;
  /** The poll interval each subscriber asked for; one timer runs at the shortest. */
  polls: Map<object, number>;
  timer?: ReturnType<typeof setTimeout>;
  /** Since when nothing shows it (undefined while something does): unwatched entries are dropped after a while. */
  idleSince?: number;
}

/** An entry nothing has shown for this long is dropped... */
const IDLE_MS = 5 * 60_000;
/** ...and at most this many unwatched entries are kept (every search query and session is a key of its own). */
const MAX_IDLE = 40;

const slots = new Map<string, Slot>();
/** What a key shows before anything is cached for it. */
const EMPTY: Entry = { at: 0, refreshing: false };
const allListeners = new Set<() => void>();

function slotFor(key: string): Slot {
  let s = slots.get(key);
  if (!s) {
    s = { entry: { at: 0, refreshing: false }, version: 0, shown: 0, settledAt: 0, listeners: new Set(), polls: new Map(), idleSince: Date.now() };
    slots.set(key, s);
  }
  return s;
}

function commit(s: Slot, entry: Entry) {
  if (s.entry === entry) return;
  s.entry = entry;
  s.listeners.forEach((l) => l());
}

function drop(key: string, s: Slot) {
  if (s.timer !== undefined) clearTimeout(s.timer);
  slots.delete(key);
  // A load someone waits for still settles: the request in flight answers nobody now.
  s.queued?.resolve();
}

/** Drops what nothing has shown for IDLE_MS, and the oldest unwatched entries past MAX_IDLE. */
function sweep(now = Date.now()) {
  const idle = [...slots].filter(([, s]) => !s.listeners.size && !s.inflight && s.idleSince !== undefined);
  idle.sort((a, b) => a[1].idleSince! - b[1].idleSince!);
  let over = idle.length - MAX_IDLE;
  for (const [key, s] of idle) {
    if (over > 0 || now - s.idleSince! > IDLE_MS) drop(key, s);
    over--;
  }
}

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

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
  return hostStatus('/api/meta', slots.get('/api/meta')?.entry.data) === false || hostStatus('/api/host', slots.get('/api/host')?.entry.data) === false;
}

/** While the host is known to be down, polling a host-backed endpoint only repeats the same 503. */
function parked(key: string): boolean {
  return isHostDown(slots.get(key)?.entry.error) && hostKnownDown();
}

/** The host came back: refetch everything on screen that failed because it was down. */
function resumeHostResources() {
  for (const [key, s] of slots) if (s.listeners.size && isHostDown(s.entry.error) && !s.inflight) void load(key);
}

/**
 * Loads `key`. A background load (first show, poll) joins a request already in
 * flight. A fresh one (a refresh button, the refetch after a change) must see
 * the server as it is now, so if a request is in flight it fetches again once
 * that one settles: the reply in flight may have left before the change.
 * `visible` loads turn on `refreshing` (the spinning refresh button); background
 * ones change nothing on screen until their reply is in.
 */
function load(key: string, { fresh = false, visible = false } = {}): Promise<void> {
  const s = slotFor(key);
  if (!s.inflight) return start(key, s, visible);
  if (visible && !s.entry.refreshing) commit(s, { ...s.entry, refreshing: true });
  if (!fresh) return s.inflight;
  if (!s.queued) {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    s.queued = { promise, resolve, visible };
  } else if (visible) s.queued.visible = true;
  return s.queued.promise;
}

function start(key: string, s: Slot, visible: boolean): Promise<void> {
  sweep();
  const version = ++s.version;
  if (s.timer !== undefined) clearTimeout(s.timer);
  s.timer = undefined;
  if (visible && !s.entry.refreshing) commit(s, { ...s.entry, refreshing: true });
  const inflight = requestWithText<unknown>(key).then(
    (reply) => settle(key, s, version, reply),
    (error: unknown) => settle(key, s, version, { error: error instanceof ApiError ? error : new ApiError(0, 'network', String(error)) }),
  );
  s.inflight = inflight;
  return inflight;
}

function settle(key: string, s: Slot, version: number, reply: { body: unknown; text: string } | { error: ApiError }) {
  s.inflight = undefined;
  s.settledAt = Date.now();
  // Dropped meanwhile (invalidated while nothing showed it): this reply answers nobody.
  if (slots.get(key) !== s) return;
  const queued = s.queued;
  s.queued = undefined;
  let next = s.entry;
  if (version > s.shown) {
    s.shown = version;
    if ('error' in reply) {
      // Keep the last good data; surface the error beside it.
      next = { ...next, error: reply.error };
    } else {
      const same = s.text === reply.text && next.data !== undefined;
      s.text = reply.text;
      next = { data: same ? next.data : reply.body, at: s.settledAt, refreshing: next.refreshing };
      if (hostStatus(key, reply.body) === true) queueMicrotask(resumeHostResources);
    }
  }
  if (queued) {
    // Still refreshing: the follow-up request is the one that counts.
    commit(s, { ...next, refreshing: next.refreshing || queued.visible });
    void start(key, s, false).then(queued.resolve);
    return;
  }
  commit(s, next.refreshing ? { ...next, refreshing: false } : next);
  schedule(key, s);
}

/** One timer per key, at the shortest interval any subscriber asked for, counted from the last reply (whoever asked for it). */
function schedule(key: string, s: Slot) {
  if (s.timer !== undefined) clearTimeout(s.timer);
  s.timer = undefined;
  if (!s.polls.size || s.inflight || hidden()) return;
  const every = Math.min(...s.polls.values());
  s.timer = setTimeout(() => tick(key, s, every), Math.max(0, s.settledAt + every - Date.now()));
}

function tick(key: string, s: Slot, every: number) {
  s.timer = undefined;
  // Hidden: nothing until the panel shows again (see below).
  if (slots.get(key) !== s || hidden()) return;
  if (parked(key)) s.timer = setTimeout(() => tick(key, s, every), every);
  else void load(key);
}

if (typeof document !== 'undefined') {
  // Back on screen: what is overdue loads now, the rest when it falls due.
  document.addEventListener('visibilitychange', () => {
    if (!hidden()) for (const [key, s] of slots) if (s.polls.size) schedule(key, s);
  });
}

/** Re-fetches every resource currently on screen. */
export function refreshAll(): void {
  for (const [key, s] of slots) if (s.listeners.size) void load(key, { fresh: true, visible: true });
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
  /** A refresh the user asked for is under way (polls in the background don't count). */
  refreshing: boolean;
  /** When the data last came back; 0 before it ever did. */
  updatedAt: number;
  /** The data shown is old: the last refresh failed. */
  stale: boolean;
  reload: () => Promise<void>;
}

type Field = Exclude<keyof Resource<unknown>, 'reload'>;
const FIELDS: Record<Field, (e: Entry | undefined) => unknown> = {
  data: (e) => e?.data,
  error: (e) => e?.error,
  loading: (e) => e?.data === undefined && !e?.error,
  refreshing: (e) => e?.refreshing ?? false,
  updatedAt: (e) => e?.at ?? 0,
  stale: (e) => e?.data !== undefined && Boolean(e?.error),
};

/**
 * Stale-while-revalidate fetch shared across components: two cards asking for
 * the same endpoint issue one request, and polls of one endpoint share one
 * timer. Optional polling pauses while hidden, and pauses for host-backed
 * endpoints while Antigravity is known to be down (manual reloads still go
 * through). `pollMs` may depend on the data (poll faster while something runs).
 *
 * A component re-renders only when a field it has read changes: a poll that
 * brings back the same reply moves `updatedAt` and nothing else.
 */
export function useResource<T>(key: string | null, options: { pollMs?: number | ((data: T | undefined) => number | undefined); maxAgeMs?: number; keepPrevious?: boolean } = {}): Resource<T> {
  const { maxAgeMs = 15_000, keepPrevious = false } = options;
  const read = useRef<Set<Field> | null>(null);
  read.current ??= new Set();
  const last = useRef<{ key: string | null; entry: Entry | undefined } | null>(null);
  /** With keepPrevious: the last data this component showed, while the next key loads (search results as the query changes). */
  const kept = useRef<unknown>(undefined);

  const subscribe = useCallback(
    (cb: () => void) => {
      if (!key) return () => {};
      const s = slotFor(key);
      s.listeners.add(cb);
      s.idleSince = undefined;
      return () => {
        s.listeners.delete(cb);
        if (!s.listeners.size) {
          s.idleSince = Date.now();
          sweep();
        }
      };
    },
    [key],
  );
  const snapshot = useCallback(() => {
    const entry = key ? (slots.get(key)?.entry ?? EMPTY) : undefined;
    const prev = last.current;
    // Nothing this component reads has changed: keep the snapshot it rendered, so it does not render again.
    if (prev && prev.key === key && (prev.entry === entry || (prev.entry && entry && [...read.current!].every((f) => Object.is(FIELDS[f](prev.entry), FIELDS[f](entry)))))) return prev;
    last.current = { key, entry };
    return last.current;
  }, [key]);
  const entry = useSyncExternalStore(subscribe, snapshot, snapshot).entry;
  const pollMs = typeof options.pollMs === 'function' ? options.pollMs(entry?.data as T | undefined) : options.pollMs;

  useEffect(() => {
    if (!key) return;
    const s = slots.get(key);
    if (s && parked(key)) return;
    if (!s || (!s.inflight && (s.entry.error || Date.now() - s.entry.at > maxAgeMs))) void load(key);
  }, [key, maxAgeMs]);

  useEffect(() => {
    if (!key || !pollMs) return;
    const s = slotFor(key);
    const token = {};
    s.polls.set(token, pollMs);
    schedule(key, s);
    return () => {
      s.polls.delete(token);
      if (slots.get(key) === s) schedule(key, s);
    };
  }, [key, pollMs]);

  // No key: nothing to keep showing.
  const own = key ? entry?.data : undefined;
  useEffect(() => {
    if (!keepPrevious) return;
    if (own !== undefined || !key) kept.current = own;
  }, [keepPrevious, key, own]);

  const reload = useCallback(() => (key ? load(key, { fresh: true, visible: true }) : Promise.resolve()), [key]);
  const seen = read.current;
  // The next key is still loading (no data, no error yet): show the previous key's data meanwhile.
  const standIn = keepPrevious && key && entry?.data === undefined && !entry?.error ? kept.current : undefined;
  const field = <F extends Field>(f: F) => {
    seen.add(f);
    if (standIn !== undefined && (f === 'data' || f === 'loading')) return (f === 'data' ? standIn : false) as Resource<T>[F];
    return (key ? FIELDS[f](entry) : f === 'loading' ? false : FIELDS[f](undefined)) as Resource<T>[F];
  };
  return {
    get data() {
      return field('data');
    },
    get error() {
      return field('error');
    },
    get loading() {
      return field('loading');
    },
    get refreshing() {
      return field('refreshing');
    },
    get updatedAt() {
      return field('updatedAt');
    },
    get stale() {
      return field('stale');
    },
    reload,
  };
}

/** Shows `data` for `key` now (a change's own reply); a request already in flight can no longer replace it. */
export function primeResource(key: string, data: unknown): void {
  const s = slotFor(key);
  s.shown = ++s.version;
  s.text = undefined;
  s.settledAt = Date.now();
  if (!s.listeners.size) s.idleSince = s.settledAt;
  commit(s, { data, at: s.settledAt, refreshing: s.entry.refreshing });
  schedule(key, s);
}

/** After a change: refetch `key` now if something shows it (after any request already in flight), else drop the cached copy. */
export function invalidate(key: string): void {
  const s = slots.get(key);
  if (!s) return;
  if (s.listeners.size) void load(key, { fresh: true, visible: true });
  else drop(key, s);
}

/** The keys held in the cache (for the tests and diagnostics). */
export function cachedKeys(): string[] {
  return [...slots.keys()];
}
