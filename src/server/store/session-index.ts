import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { FindHit, FindKind, IndexStatus, SessionSummary, SessionTurn } from '../../shared/api.js';
import type { RawStep } from '../../host/schemas.js';
import { excerpt, extractItems, extractTurns, matchTerms, settledSteps, type IndexItem } from '../../core/session-extract.js';
import { readJson, writeFileAtomic } from './atomic.js';

/**
 * Local search index of Antigravity conversations, kept in ZeroG's data folder
 * and never sent anywhere. Built from the host's own step records; updated
 * incrementally — only steps that changed since the last pass are read again.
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
const FileShape = z.object({ version: z.literal(1), updatedAt: z.string().optional(), entries: z.record(z.string(), z.unknown()) });

export interface FindOptions {
  kinds?: readonly FindKind[];
  ids?: ReadonlySet<string>;
  limit?: number;
}

export class SessionIndex {
  private entries = new Map<string, IndexEntry>();
  private readonly file: string;
  private updatedAt: string | undefined;
  private building: Promise<void> | null = null;
  private lastError: string | undefined;
  private writeTimer: NodeJS.Timeout | undefined;
  private queue: Promise<void> = Promise.resolve();
  private bytes = 0;

  constructor(
    dataDir: string,
    private readonly steps: (id: string, offset: number) => Promise<RawStep[]>,
  ) {
    this.file = join(dataDir, 'session-index.json');
  }

  async load(): Promise<void> {
    const raw = FileShape.safeParse(await readJson(this.file));
    this.entries.clear();
    if (raw.success) {
      this.updatedAt = raw.data.updatedAt;
      for (const [id, value] of Object.entries(raw.data.entries)) {
        const e = Entry.safeParse(value);
        if (e.success) this.entries.set(id, e.data as IndexEntry);
      }
    }
    this.bytes = await stat(this.file).then((s) => s.size).catch(() => 0);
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
    for (const id of [...this.entries.keys()]) if (!listed.has(id)) changed = this.entries.delete(id) || changed;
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
        const ranges = matchTerms(item.t, terms);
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
    this.updatedAt = undefined;
    this.bytes = 0;
    if (this.writeTimer) clearTimeout(this.writeTimer);
    this.writeTimer = undefined;
    await this.queue;
    await rm(this.file, { force: true });
  }

  private scheduleWrite(): void {
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = undefined;
      void this.flush().catch(() => {});
    }, 1500);
    this.writeTimer.unref?.();
  }

  /** Writes changes that are still waiting for the debounce. */
  async close(): Promise<void> {
    if (this.writeTimer) await this.flush();
  }

  async flush(): Promise<void> {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = undefined;
    }
    const data = JSON.stringify({ version: 1, updatedAt: this.updatedAt, entries: Object.fromEntries(this.entries) });
    const write = this.queue.then(() => writeFileAtomic(this.file, data));
    this.queue = write.catch(() => {});
    await write;
    this.bytes = Buffer.byteLength(data);
  }
}
