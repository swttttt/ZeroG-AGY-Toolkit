import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { FindHit, FindKind, IndexStatus, SessionSummary, SessionTurn } from '../../shared/api.js';
import type { RawStep } from '../../host/schemas.js';
import { excerpt, extractItems, extractTurns, fold, matchTerms, settledSteps, type Folded, type IndexItem } from '../../core/session-extract.js';
import { readJson, writeFileAtomic } from './atomic.js';

/**
 * Local search index of Antigravity conversations, kept in ZeroG's data folder
 * and never sent anywhere. Built from the host's own step records; updated
 * incrementally — only steps that changed since the last pass are read again.
 *
 * Stored one file per conversation (cache/session-index/<id>.json) under a small
 * session-index.json, so a running agent rewrites its own conversation's file and
 * not the whole index (which holds message text and runs to megabytes). An index
 * from before (everything in session-index.json) is moved over on load.
 */
export interface IndexEntry {
  title: string;
  modifiedAt?: string;
  stepCount: number;
  /** Steps before this index were finished when indexed and are not read again. */
  settled: number;
  indexedAt: string;
  items: IndexItem[];
  turns: SessionTurn[];
}

const Entry = z.object({
  title: z.string(),
  modifiedAt: z.string().optional(),
  stepCount: z.number(),
  settled: z.number(),
  indexedAt: z.string(),
  items: z.array(z.object({ k: z.enum(['message', 'reply', 'command', 'path', 'code']), s: z.number(), t: z.string(), a: z.string().optional(), x: z.string().optional() })),
  turns: z.array(z.unknown()),
});
/** Before 0.6.7: every conversation in session-index.json. */
const LegacyShape = z.object({ version: z.literal(1), updatedAt: z.string().optional(), entries: z.record(z.string(), z.unknown()) });
const ManifestShape = z.object({ version: z.literal(2), updatedAt: z.string().optional() });
/** Conversation ids are UUIDs; anything else is kept in memory only, never used as a file name. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const WRITE_DELAY_MS = 5000;
const LOAD_CONCURRENCY = 16;

export interface FindOptions {
  kinds?: readonly FindKind[];
  ids?: ReadonlySet<string>;
  limit?: number;
}

export class SessionIndex {
  private entries = new Map<string, IndexEntry>();
  private readonly file: string;
  private readonly dir: string;
  private updatedAt: string | undefined;
  private building: Promise<void> | null = null;
  private lastError: string | undefined;
  private writeTimer: NodeJS.Timeout | undefined;
  private queue: Promise<void> = Promise.resolve();
  /** Bytes on disk per conversation. */
  private readonly sizes = new Map<string, number>();
  /** Conversations changed or dropped since the last write. */
  private readonly changed = new Set<string>();
  private readonly dropped = new Set<string>();
  private manifest = '';
  /**
   * Each item's text lowercased, made the first time a search reaches it and kept in memory only
   * (never written): the command palette searches on every keystroke. Items are never changed in
   * place; one read again is a new object, and one dropped takes its entry along.
   */
  private readonly folded = new WeakMap<IndexItem, Folded>();

  constructor(
    dataDir: string,
    private readonly steps: (id: string, offset: number) => Promise<RawStep[]>,
  ) {
    this.file = join(dataDir, 'session-index.json');
    this.dir = join(dataDir, 'cache', 'session-index');
  }

  private fileFor(id: string): string {
    return join(this.dir, `${id}.json`);
  }

  private get bytes(): number {
    let n = Buffer.byteLength(this.manifest);
    for (const size of this.sizes.values()) n += size;
    return n;
  }

  async load(): Promise<void> {
    const raw = await readJson(this.file);
    this.entries.clear();
    this.sizes.clear();
    this.changed.clear();
    this.dropped.clear();
    const legacy = LegacyShape.safeParse(raw);
    if (legacy.success) {
      this.updatedAt = legacy.data.updatedAt;
      for (const [id, value] of Object.entries(legacy.data.entries)) {
        const e = Entry.safeParse(value);
        if (!e.success) continue;
        this.entries.set(id, e.data as IndexEntry);
        this.changed.add(id);
      }
      // Each conversation into its own file first, then the new session-index.json in place of
      // the old one: stopped half way, the old file is still there and is moved over next time.
      // Written in the background (half a second for 200 conversations on Windows, one fsync each)
      // so the service starts at once; not written (a full disk), the next write tries again.
      void this.flush().catch(() => {});
      return;
    }
    const manifest = ManifestShape.safeParse(raw);
    if (manifest.success) {
      this.updatedAt = manifest.data.updatedAt;
      this.manifest = JSON.stringify(manifest.data);
    }
    const names = (await readdir(this.dir).catch(() => [] as string[])).filter((n) => n.endsWith('.json') && SAFE_ID.test(n.slice(0, -5)));
    let next = 0;
    const worker = async () => {
      while (next < names.length) {
        const name = names[next++]!;
        try {
          const text = await readFile(join(this.dir, name), 'utf8');
          const e = Entry.safeParse(JSON.parse(text));
          if (!e.success) continue;
          const id = name.slice(0, -5);
          this.entries.set(id, e.data as IndexEntry);
          this.sizes.set(id, Buffer.byteLength(text));
        } catch {
          // Half written or removed meanwhile: that conversation is indexed again.
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(LOAD_CONCURRENCY, names.length) }, worker));
  }

  private touch(id: string): void {
    this.dropped.delete(id);
    this.changed.add(id);
  }

  private drop(id: string): boolean {
    if (!this.entries.delete(id)) return false;
    this.changed.delete(id);
    this.dropped.add(id);
    return true;
  }

  get(id: string): IndexEntry | undefined {
    return this.entries.get(id);
  }

  isFresh(s: SessionSummary): boolean {
    const e = this.entries.get(s.id);
    return Boolean(e && e.modifiedAt === s.modifiedAt && (!s.stepCount || e.stepCount >= s.stepCount));
  }

  status(sessions: readonly SessionSummary[], enabled: boolean): IndexStatus {
    const indexed = sessions.filter((s) => this.entries.has(s.id)).length;
    const stale = sessions.filter((s) => this.entries.has(s.id) && !this.isFresh(s)).length;
    return { enabled, sessions: sessions.length, indexed, stale, building: this.building !== null, updatedAt: this.updatedAt, bytes: this.bytes, ...(this.lastError ? { error: this.lastError } : {}) };
  }

  /** Brings every listed conversation up to date; one pass at a time. */
  refresh(sessions: readonly SessionSummary[]): Promise<void> {
    this.building ??= this.run(sessions).finally(() => {
      this.building = null;
    });
    return this.building;
  }

  private async run(sessions: readonly SessionSummary[]): Promise<void> {
    const listed = new Set(sessions.map((s) => s.id));
    let changed = false;
    // Conversations deleted in Antigravity leave the index too.
    for (const id of [...this.entries.keys()]) if (!listed.has(id)) changed = this.drop(id) || changed;
    let failures = 0;
    for (const s of sessions) {
      if (this.isFresh(s)) continue;
      try {
        await this.update(s);
        changed = true;
      } catch (error) {
        failures++;
        this.lastError = (error as Error).message.slice(0, 200);
      }
      // Yield between conversations so requests are never starved.
      await new Promise((r) => setImmediate(r));
    }
    if (!failures) this.lastError = undefined;
    if (changed) {
      this.updatedAt = new Date().toISOString();
      this.scheduleWrite();
    }
  }

  /**
   * Re-reads one conversation from the start of the last turn that was not
   * finished when it was indexed; earlier turns and items are kept as they are.
   */
  async update(s: SessionSummary): Promise<IndexEntry> {
    const known = this.entries.get(s.id);
    // A conversation that got shorter was reverted in Antigravity: read it again from the start.
    const prev = known && !(s.stepCount > 0 && s.stepCount < known.stepCount) ? known : undefined;
    const kept = prev ? prev.turns.filter((t) => t.step < prev.settled) : [];
    const reopen = kept.pop();
    const offset = reopen ? reopen.step : 0;
    const tail = await this.steps(s.id, offset);
    const keptItems = prev?.items.filter((i) => i.s < offset) ?? [];
    const keptPaths = new Set(keptItems.filter((i) => i.k === 'path').map((i) => `${i.x}|${i.t}`));
    const items = [...keptItems, ...extractItems(tail, offset).filter((i) => i.k !== 'path' || !keptPaths.has(`${i.x}|${i.t}`))];
    const entry: IndexEntry = {
      title: s.title,
      modifiedAt: s.modifiedAt,
      stepCount: offset + tail.length,
      settled: offset + settledSteps(tail),
      indexedAt: new Date().toISOString(),
      items,
      turns: [...kept, ...extractTurns(tail, offset, kept.length)],
    };
    this.entries.set(s.id, entry);
    this.touch(s.id);
    return entry;
  }

  /** The entry for one conversation, read again first if it changed since it was indexed. */
  async ensure(s: SessionSummary): Promise<IndexEntry> {
    const known = this.entries.get(s.id);
    if (known && this.isFresh(s)) return known;
    const entry = await this.update(s);
    this.updatedAt = new Date().toISOString();
    this.scheduleWrite();
    return entry;
  }

  find(query: string, titles: ReadonlyMap<string, string>, opts: FindOptions = {}): { hits: FindHit[]; total: number } {
    const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
    if (!terms.length) return { hits: [], total: 0 };
    const kinds = opts.kinds?.length ? new Set(opts.kinds) : null;
    const limit = opts.limit ?? 200;
    const hits: FindHit[] = [];
    let total = 0;
    for (const [id, e] of this.entries) {
      if (opts.ids && !opts.ids.has(id)) continue;
      for (const item of e.items) {
        if (kinds && !kinds.has(item.k)) continue;
        let folded = this.folded.get(item);
        if (!folded) {
          folded = fold(item.t);
          this.folded.set(item, folded);
        }
        const ranges = matchTerms(item.t, terms, folded);
        if (!ranges) continue;
        total++;
        if (hits.length >= limit) continue;
        const ex = excerpt(item.t, ranges);
        hits.push({ sessionId: id, title: titles.get(id) ?? e.title, kind: item.k, step: item.s, at: item.a, text: ex.text, ranges: ex.ranges, ...(item.x ? { extra: item.x } : {}) });
      }
    }
    // Newest first; inside a conversation, in step order.
    hits.sort((a, b) => (b.at ?? '').slice(0, 10).localeCompare((a.at ?? '').slice(0, 10)) || (a.sessionId === b.sessionId ? a.step - b.step : 0));
    return { hits, total };
  }

  async clear(): Promise<void> {
    await this.building?.catch(() => {});
    this.entries.clear();
    this.sizes.clear();
    this.changed.clear();
    this.dropped.clear();
    this.updatedAt = undefined;
    this.manifest = '';
    if (this.writeTimer) clearTimeout(this.writeTimer);
    this.writeTimer = undefined;
    await this.queue;
    await rm(this.dir, { recursive: true, force: true });
    await rm(this.file, { force: true });
  }

  private scheduleWrite(): void {
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = undefined;
      void this.flush().catch(() => {});
    }, WRITE_DELAY_MS);
    this.writeTimer.unref?.();
  }

  /** Writes changes that are still waiting for the debounce. */
  async close(): Promise<void> {
    if (this.writeTimer) await this.flush();
  }

  /** Writes the conversations that changed, removes the dropped ones' files, then session-index.json. */
  async flush(): Promise<void> {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = undefined;
    }
    const changed = [...this.changed];
    const dropped = [...this.dropped];
    this.changed.clear();
    this.dropped.clear();
    const write = this.queue.then(async () => {
      for (const id of changed) {
        const e = this.entries.get(id);
        if (!e || !SAFE_ID.test(id)) continue;
        const data = JSON.stringify(e);
        await writeFileAtomic(this.fileFor(id), data);
        this.sizes.set(id, Buffer.byteLength(data));
      }
      for (const id of dropped) {
        if (this.entries.has(id) || !SAFE_ID.test(id)) continue;
        await rm(this.fileFor(id), { force: true });
        this.sizes.delete(id);
      }
      const manifest = JSON.stringify({ version: 2, ...(this.updatedAt ? { updatedAt: this.updatedAt } : {}) });
      if (manifest !== this.manifest) {
        await writeFileAtomic(this.file, manifest);
        this.manifest = manifest;
      }
    });
    this.queue = write.catch(() => {});
    try {
      await write;
    } catch (error) {
      // Written again with the next flush.
      for (const id of changed) if (!this.dropped.has(id)) this.changed.add(id);
      for (const id of dropped) if (!this.changed.has(id)) this.dropped.add(id);
      throw error;
    }
  }
}
