import { join } from 'node:path';
import { z } from 'zod';
import type { HostAdapter } from '../host/adapter.js';
import type { GeneratorMetadata } from '../host/schemas.js';
import type { SessionSummary } from '../shared/api.js';
import type { Logger } from '../server/logger.js';
import { readJson, writeFileAtomic } from '../server/store/atomic.js';
import { dedupeCalls, normaliseGenerations, unifyModelIds, type GenerationRecord } from '../telemetry/generations.js';
import { storedConversations } from '../telemetry/subagents.js';
import { TranscriptReader } from '../telemetry/transcript.js';
import { mapLimit } from './concurrency.js';

const CACHE_VERSION = 1;
const CacheFile = z.object({
  version: z.literal(CACHE_VERSION),
  sessions: z.record(z.string(), z.object({ modifiedAt: z.string(), records: z.array(z.record(z.string(), z.unknown())) })),
});

interface Entry {
  modifiedAt: string;
  records: GenerationRecord[];
}

interface Metadata {
  at: number;
  metadata: GeneratorMetadata;
  stepTimes: Map<number, string>;
}

/** Conversations whose metadata is kept for a moment: every running one, and the few being looked at. */
const RECENT_MAX = 16;
/** Changed records are written this long after the last change, so a running agent costs a write now and then, not one per poll. */
const WRITE_DELAY_MS = 15_000;
/** How often conversations Antigravity deleted are looked for in the cache. */
const PRUNE_EVERY_MS = 60 * 60_000;

/**
 * Records read for a conversation at or after its last change are current. A subagent's
 * change time comes from the host while it is loaded and from its stored file (written a
 * moment later) once unloaded, so a loose comparison keeps it from being read again on
 * every load and unload.
 */
export function cacheCurrent(readFor: string, modifiedAt: string): boolean {
  return readFor === modifiedAt || Date.parse(readFor) >= Date.parse(modifiedAt);
}

/** Field by field; a field missing on one side equals one that is undefined (the cache file drops those). */
function sameRecord(a: GenerationRecord, b: GenerationRecord): boolean {
  const x = a as unknown as Record<string, unknown>;
  const y = b as unknown as Record<string, unknown>;
  for (const k of Object.keys(x)) if (x[k] !== y[k]) return false;
  for (const k of Object.keys(y)) if (!(k in x) && y[k] !== undefined) return false;
  return true;
}

export const sameRecords = (a: readonly GenerationRecord[], b: readonly GenerationRecord[]): boolean => a.length === b.length && a.every((r, i) => sameRecord(r, b[i]!));

export interface TelemetryOptions {
  /** Tests: the clock and the write delay. */
  now?: () => number;
  writeDelayMs?: number;
}

/**
 * Per-session usage records, cached by the session's lastModifiedTime so an
 * idle history is read from the host once. The on-disk cache holds numbers and
 * model ids only — never prompts, replies or file contents.
 */
export class TelemetryService {
  private cache = new Map<string, Entry>();
  private loaded = false;
  private dirty = false;
  private readonly file: string;
  private readonly recent = new Map<string, Metadata>();
  /** One request per conversation at a time: the window feed, the attention list, the notifier and the pages ask together. */
  private readonly inflight = new Map<string, Promise<Metadata>>();
  private readonly transcripts: TranscriptReader;
  private writeTimer: NodeJS.Timeout | undefined;
  private prunedAt = 0;
  private changes = 0;
  private readonly now: () => number;
  private readonly writeDelayMs: number;

  constructor(
    private readonly adapter: HostAdapter,
    private readonly appDataDir: string,
    dataDir: string,
    private readonly log: Logger,
    opts: TelemetryOptions = {},
  ) {
    this.file = join(dataDir, 'cache', 'usage-records.json');
    this.transcripts = new TranscriptReader(appDataDir);
    this.now = opts.now ?? Date.now;
    this.writeDelayMs = opts.writeDelayMs ?? WRITE_DELAY_MS;
  }

  /**
   * Goes up whenever a conversation's records change (or one is dropped), so a caller that keeps
   * something built from records() can tell, without comparing them, that it is out of date.
   */
  get revision(): number {
    return this.changes;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const parsed = CacheFile.safeParse(await readJson(this.file).catch(() => undefined));
    if (!parsed.success) return;
    for (const [id, entry] of Object.entries(parsed.data.sessions)) {
      this.cache.set(id, { modifiedAt: entry.modifiedAt, records: entry.records as unknown as GenerationRecord[] });
    }
  }

  private async persist(): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    const sessions = Object.fromEntries([...this.cache].map(([id, e]) => [id, e]));
    await writeFileAtomic(this.file, JSON.stringify({ version: CACHE_VERSION, sessions })).catch((error) => {
      // Try again with the next change instead of dropping what was not saved.
      this.dirty = true;
      this.log.warn('telemetry', `cache write failed: ${(error as Error).message}`);
    });
  }

  private schedulePersist(): void {
    if (!this.dirty || this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = undefined;
      void this.persist();
    }, this.writeDelayMs);
    this.writeTimer.unref?.();
  }

  /** Writes what is waiting for the delay (at shutdown). */
  async flush(): Promise<void> {
    if (this.writeTimer) clearTimeout(this.writeTimer);
    this.writeTimer = undefined;
    await this.persist();
  }

  /** Metadata for one session, memoised briefly so a page load issues one RPC. */
  async metadata(sessionId: string, maxAgeMs = 5000): Promise<{ metadata: GeneratorMetadata; stepTimes: Map<number, string> }> {
    const hit = this.recent.get(sessionId);
    if (hit && this.now() - hit.at < maxAgeMs) {
      this.keep(sessionId, hit);
      return hit;
    }
    const pending = this.inflight.get(sessionId);
    if (pending) return pending;
    const run = (async (): Promise<Metadata> => {
      const [metadata, transcript] = await Promise.all([this.adapter.generatorMetadata(sessionId), this.transcripts.read(sessionId)]);
      const value: Metadata = { at: this.now(), metadata, stepTimes: transcript.stepTimes };
      this.keep(sessionId, value);
      return value;
    })().finally(() => {
      if (this.inflight.get(sessionId) === run) this.inflight.delete(sessionId);
    });
    this.inflight.set(sessionId, run);
    return run;
  }

  /** Most recently used last; the oldest goes past RECENT_MAX. */
  private keep(id: string, value: Metadata): void {
    this.recent.delete(id);
    this.recent.set(id, value);
    while (this.recent.size > RECENT_MAX) this.recent.delete(this.recent.keys().next().value!);
  }

  async records(sessions: readonly SessionSummary[]): Promise<{ records: GenerationRecord[]; scanned: number; failed: number }> {
    await this.ensureLoaded();
    let failed = 0;
    const lists = await mapLimit(sessions, 3, async (s) => {
      const modifiedAt = s.modifiedAt ?? '';
      const cached = this.cache.get(s.id);
      if (cached && cacheCurrent(cached.modifiedAt, modifiedAt) && !s.running) return cached.records;
      try {
        const { metadata, stepTimes } = await this.metadata(s.id, s.running ? 3000 : 60_000);
        const records = normaliseGenerations(s.id, metadata, stepTimes);
        const changed = !cached || !sameRecords(cached.records, records);
        // A running conversation is read again anyway; a finished one keeps its change time, so it is not read again after a restart.
        if (changed || (!s.running && cached.modifiedAt !== modifiedAt)) {
          this.cache.set(s.id, { modifiedAt, records });
          this.dirty = true;
          if (changed) this.changes++;
        }
        return records;
      } catch (error) {
        failed++;
        this.log.warn('telemetry', `usage for ${s.id.slice(0, 8)} unavailable: ${(error as Error).message}`);
        return cached?.records ?? [];
      }
    });
    await this.prune(sessions);
    this.schedulePersist();
    // Across conversations too: one may only have calls under the host's model id, and a fork repeats its parent's calls.
    const created = new Map(sessions.map((s) => [s.id, s.createdAt]));
    return { records: dedupeCalls(unifyModelIds(lists.flat()), (id) => created.get(id)), scanned: sessions.length, failed };
  }

  /**
   * Drops conversations Antigravity no longer keeps, so the cache does not grow forever. What
   * Antigravity keeps is read from its conversation files, which are there whether or not it
   * runs; a folder that cannot be read or is empty says nothing, and nothing is dropped then.
   */
  private async prune(listed: readonly SessionSummary[]): Promise<void> {
    if (this.now() - this.prunedAt < PRUNE_EVERY_MS) return;
    this.prunedAt = this.now();
    const stored = await storedConversations(this.appDataDir);
    if (!stored.length) return;
    const keep = new Set([...stored.map((c) => c.id), ...listed.map((s) => s.id)]);
    for (const id of [...this.cache.keys()]) {
      if (keep.has(id)) continue;
      this.cache.delete(id);
      this.dirty = true;
      this.changes++;
    }
  }
}
