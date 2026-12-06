import { join } from 'node:path';
import type { UpdateHistoryEntry } from '../shared/update.js';
import { readJson, writeFileAtomic } from '../server/store/atomic.js';

const KEEP = 50;

/** Every update attempt, newest first: what ran before and after, how it went, and why it failed. */
export class UpdateHistory {
  private entries: UpdateHistoryEntry[] = [];
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = join(dataDir, 'update-history.json');
  }

  async load(): Promise<void> {
    const raw = (await readJson(this.file).catch(() => undefined)) as { entries?: unknown } | undefined;
    this.entries = Array.isArray(raw?.entries) ? (raw.entries as UpdateHistoryEntry[]).filter((e) => e && typeof e.id === 'string').slice(0, KEEP) : [];
  }

  list(limit = KEEP): UpdateHistoryEntry[] {
    return this.entries.slice(0, limit).map((e) => ({ ...e }));
  }

  get(id: string): UpdateHistoryEntry | undefined {
    return this.entries.find((e) => e.id === id);
  }

  async add(entry: UpdateHistoryEntry): Promise<void> {
    this.entries = [entry, ...this.entries.filter((e) => e.id !== entry.id)].slice(0, KEEP);
    await this.save();
  }

  async patch(id: string, patch: Partial<UpdateHistoryEntry>): Promise<UpdateHistoryEntry | undefined> {
    const at = this.entries.findIndex((e) => e.id === id);
    if (at < 0) return undefined;
    this.entries[at] = { ...this.entries[at]!, ...patch };
    await this.save();
    return this.entries[at];
  }

  private save(): Promise<void> {
    return writeFileAtomic(this.file, JSON.stringify({ version: 1, entries: this.entries }, null, 2));
  }
}
