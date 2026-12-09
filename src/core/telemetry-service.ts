import { join } from 'node:path';
import { z } from 'zod';
import type { HostAdapter } from '../host/adapter.js';
import type { GeneratorMetadata } from '../host/schemas.js';
import type { SessionSummary } from '../shared/api.js';
import type { Logger } from '../server/logger.js';
import { readJson, writeFileAtomic } from '../server/store/atomic.js';
import { dedupeCalls, normaliseGenerations, unifyModelIds, type GenerationRecord } from '../telemetry/generations.js';
import { readTranscript } from '../telemetry/transcript.js';

const CACHE_VERSION = 1;
const CacheFile = z.object({
  version: z.literal(CACHE_VERSION),
  sessions: z.record(z.string(), z.object({ modifiedAt: z.string(), records: z.array(z.record(z.string(), z.unknown())) })),
});

interface Entry {
  modifiedAt: string;
  records: GenerationRecord[];
}

/**
 * Records read for a conversation at or after its last change are current. A subagent's
 * change time comes from the host while it is loaded and from its stored file (written a
 * moment later) once unloaded, so a loose comparison keeps it from being read again on
 * every load and unload.
 */
export function cacheCurrent(readFor: string, modifiedAt: string): boolean {
  return readFor === modifiedAt || Date.parse(readFor) >= Date.parse(modifiedAt);
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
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
  private recent = new Map<string, { at: number; metadata: GeneratorMetadata; stepTimes: Map<number, string> }>();

  constructor(
    private readonly adapter: HostAdapter,
    private readonly appDataDir: string,
    dataDir: string,
    private readonly log: Logger,
  ) {
    this.file = join(dataDir, 'cache', 'usage-records.json');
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

  /** Metadata for one session, memoised briefly so a page load issues one RPC. */
  async metadata(sessionId: string, maxAgeMs = 5000): Promise<{ metadata: GeneratorMetadata; stepTimes: Map<number, string> }> {
    const hit = this.recent.get(sessionId);
    if (hit && Date.now() - hit.at < maxAgeMs) return hit;
    const [metadata, transcript] = await Promise.all([this.adapter.generatorMetadata(sessionId), readTranscript(this.appDataDir, sessionId)]);
    const value = { at: Date.now(), metadata, stepTimes: transcript.stepTimes };
    this.recent.set(sessionId, value);
    if (this.recent.size > 4) this.recent.delete(this.recent.keys().next().value!);
    return value;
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
        this.cache.set(s.id, { modifiedAt, records });
        this.dirty = true;
        return records;
      } catch (error) {
        failed++;
        this.log.warn('telemetry', `usage for ${s.id.slice(0, 8)} unavailable: ${(error as Error).message}`);
        return cached?.records ?? [];
      }
    });
    await this.persist();
    // Across conversations too: one may only have calls under the host's model id, and a fork repeats its parent's calls.
    const created = new Map(sessions.map((s) => [s.id, s.createdAt]));
    return { records: dedupeCalls(unifyModelIds(lists.flat()), (id) => created.get(id)), scanned: sessions.length, failed };
  }
}
