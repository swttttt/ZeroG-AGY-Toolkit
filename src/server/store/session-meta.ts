import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { SessionGroup } from '../../shared/api.js';
import { readJson, writeFileAtomic } from './atomic.js';

/**
 * ZeroG's own notes on conversations: tags, groups and when each was last
 * opened in ZeroG. Kept in ZeroG's data folder; Antigravity's conversations
 * are not touched. (Antigravity's native tags can only be added to, never
 * removed, so ZeroG keeps its tags here instead of leaving ones the user
 * could not delete.)
 */
export const MAX_TAG = 32;
export const MAX_TAGS_PER_SESSION = 12;
export const MAX_GROUPS = 40;
const MAX_VISITS = 100;

const Group = z.object({ id: z.string().min(1).max(40), name: z.string().min(1).max(40), color: z.number().int().min(1).max(8) });
const FileShape = z.object({
  version: z.literal(1),
  tags: z.record(z.string(), z.array(z.string().max(MAX_TAG))).default({}),
  groups: z.array(Group).default([]),
  members: z.record(z.string(), z.string()).default({}),
  visits: z.record(z.string(), z.string()).default({}),
  /** Branches made in ZeroG: Antigravity does not record where a branch came from. */
  forks: z.record(z.string(), z.object({ parent: z.string(), step: z.number(), at: z.string() })).default({}),
});
type Data = z.infer<typeof FileShape>;

/** Tags are trimmed, single-spaced and compared case-insensitively. */
export function cleanTag(raw: string): string | null {
  const t = raw.replace(/\s+/g, ' ').trim();
  if (!t || t.length > MAX_TAG || /[\u0000-\u001f<>]/.test(t)) return null;
  return t;
}

export class SessionMeta {
  private data: Data = { version: 1, tags: {}, groups: [], members: {}, visits: {}, forks: {} };
  private readonly file: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.file = join(dataDir, 'session-meta.json');
  }

  async load(): Promise<void> {
    const raw = FileShape.safeParse(await readJson(this.file));
    if (raw.success) this.data = raw.data;
  }

  tags(id: string): string[] {
    return this.data.tags[id] ?? [];
  }

  groupOf(id: string): string | undefined {
    const g = this.data.members[id];
    return g && this.data.groups.some((x) => x.id === g) ? g : undefined;
  }

  visitedAt(id: string): string | undefined {
    return this.data.visits[id];
  }

  groups(): SessionGroup[] {
    return this.data.groups;
  }

  /** Every tag in use, most used first. */
  allTags(): string[] {
    const count = new Map<string, number>();
    for (const list of Object.values(this.data.tags)) for (const t of list) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  }

  editTags(ids: readonly string[], add: readonly string[], remove: readonly string[]): void {
    const adding = add.map(cleanTag).filter((t): t is string => Boolean(t));
    const removing = new Set(remove.map((t) => t.toLowerCase()));
    for (const id of ids) {
      const list = (this.data.tags[id] ?? []).filter((t) => !removing.has(t.toLowerCase()));
      for (const t of adding) if (!list.some((x) => x.toLowerCase() === t.toLowerCase())) list.push(t);
      if (list.length > MAX_TAGS_PER_SESSION) throw new RangeError(`at most ${MAX_TAGS_PER_SESSION} tags per conversation`);
      if (list.length) this.data.tags[id] = list;
      else delete this.data.tags[id];
    }
  }

  setGroup(ids: readonly string[], groupId: string | null): void {
    if (groupId !== null && !this.data.groups.some((g) => g.id === groupId)) throw new RangeError('no such group');
    for (const id of ids) {
      if (groupId) this.data.members[id] = groupId;
      else delete this.data.members[id];
    }
  }

  createGroup(name: string, color: number): SessionGroup {
    if (this.data.groups.length >= MAX_GROUPS) throw new RangeError(`at most ${MAX_GROUPS} groups`);
    const group = Group.parse({ id: randomUUID().slice(0, 8), name: name.trim(), color });
    this.data.groups.push(group);
    return group;
  }

  updateGroup(id: string, patch: { name?: string; color?: number }): SessionGroup {
    const g = this.data.groups.find((x) => x.id === id);
    if (!g) throw new RangeError('no such group');
    Object.assign(g, Group.parse({ ...g, ...(patch.name !== undefined ? { name: patch.name.trim() } : {}), ...(patch.color !== undefined ? { color: patch.color } : {}) }));
    return g;
  }

  /** Deleting a group only ungroups its conversations. */
  deleteGroup(id: string): void {
    this.data.groups = this.data.groups.filter((g) => g.id !== id);
    for (const [sid, gid] of Object.entries(this.data.members)) if (gid === id) delete this.data.members[sid];
  }

  forkOf(id: string): { parent: string; step: number; at: string } | undefined {
    return this.data.forks[id];
  }

  recordFork(id: string, parent: string, step: number, at = new Date()): void {
    this.data.forks[id] = { parent, step, at: at.toISOString() };
  }

  visit(id: string, at = new Date()): void {
    this.data.visits[id] = at.toISOString();
    const entries = Object.entries(this.data.visits).sort((a, b) => b[1].localeCompare(a[1]));
    if (entries.length > MAX_VISITS) this.data.visits = Object.fromEntries(entries.slice(0, MAX_VISITS));
  }

  save(): Promise<void> {
    const data = JSON.stringify(this.data, null, 2);
    const write = this.queue.then(() => writeFileAtomic(this.file, data));
    this.queue = write.catch(() => {});
    return write;
  }
}
