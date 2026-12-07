import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { conversationsDir, isSessionId } from '../host/paths.js';
import type { SessionSummary } from '../shared/api.js';
import type { Logger } from '../server/logger.js';
import { readJson, writeFileAtomic } from '../server/store/atomic.js';

/** A conversation file of the host's and when it last changed. */
export interface StoredConversation {
  id: string;
  modifiedAt: string;
}

/** Every conversation the host stores, subagents included; empty when the folder cannot be read. */
export async function storedConversations(appDataDir: string): Promise<StoredConversation[]> {
  const dir = conversationsDir(appDataDir);
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const found = await Promise.all(
    names.map(async (name) => {
      const id = name.endsWith('.db') ? name.slice(0, -3) : '';
      if (!isSessionId(id)) return null;
      try {
        return { id, modifiedAt: (await stat(join(dir, name))).mtime.toISOString() };
      } catch {
        return null; // removed meanwhile
      }
    }),
  );
  return found.filter((c): c is StoredConversation => c !== null);
}

const FILE_VERSION = 1;
const Info = z.object({ root: z.string().optional(), title: z.string().optional() });
type Info = z.infer<typeof Info>;
const FileShape = z.object({ version: z.literal(FILE_VERSION), agents: z.record(z.string(), Info) });

/**
 * Subagents Antigravity has unloaded. Its conversation index never lists a subagent and
 * GetAllCascadeTrajectories lists one only while it is loaded, yet every call a subagent
 * makes uses the same quota: without them, usage lost whatever subagents did as soon as
 * Antigravity unloaded them. They are found by their conversation files. Which conversation
 * started each one, and its role, are remembered from the times the host listed it, so its
 * calls keep a title and a project. The file holds conversation ids and those roles only.
 */
export class StoredSubagents {
  private known = new Map<string, Info>();
  private loaded = false;
  /** Conversations the host was already asked about in this run. */
  private asked = new Set<string>();
  private readonly file: string;

  constructor(
    private readonly appDataDir: string,
    dataDir: string,
    private readonly log: Logger,
  ) {
    this.file = join(dataDir, 'cache', 'subagents.json');
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const parsed = FileShape.safeParse(await readJson(this.file).catch(() => undefined));
    if (parsed.success) for (const [id, info] of Object.entries(parsed.data.agents)) this.known.set(id, info);
  }

  private async persist(): Promise<void> {
    const agents = Object.fromEntries(this.known);
    await writeFileAtomic(this.file, JSON.stringify({ version: FILE_VERSION, agents })).catch((error) => {
      this.log.warn('telemetry', `subagent list not saved: ${(error as Error).message}`);
    });
  }

  /**
   * `listed` (the host's list) plus the stored conversations it lacks, and which of those
   * ZeroG knows nothing about yet. A subagent without a project of its own takes the
   * project of the conversation that started it.
   */
  async complete(listed: readonly SessionSummary[]): Promise<{ sessions: SessionSummary[]; unnamed: Set<string> }> {
    await this.ensureLoaded();
    const stored = await storedConversations(this.appDataDir);
    const byId = new Map(listed.map((s) => [s.id, s]));
    let changed = false;
    for (const s of listed) {
      if (!s.rootId) continue;
      const prev = this.known.get(s.id);
      if (prev?.root === s.rootId && prev.title === (s.title || undefined)) continue;
      this.known.set(s.id, { root: s.rootId, ...(s.title ? { title: s.title } : {}) });
      changed = true;
    }
    if (stored.length) {
      // Forget the ones Antigravity no longer keeps.
      const kept = new Set(stored.map((c) => c.id));
      for (const id of this.known.keys()) {
        if (kept.has(id) || byId.has(id)) continue;
        this.known.delete(id);
        changed = true;
      }
    }
    if (changed) await this.persist();

    const withProject = (s: SessionSummary): SessionSummary => {
      const root = s.rootId && !s.workspaces.length ? byId.get(s.rootId) : undefined;
      return root?.workspaces.length ? { ...s, workspaces: root.workspaces } : s;
    };
    const unnamed = new Set<string>();
    const hidden = stored
      .filter((c) => !byId.has(c.id))
      .map((c): SessionSummary => {
        const info = this.known.get(c.id);
        if (!info) unnamed.add(c.id);
        const root = info?.root ? byId.get(info.root) : undefined;
        return {
          id: c.id,
          title: info?.title || root?.title || '',
          status: 'IDLE',
          running: false,
          stepCount: 0,
          modifiedAt: c.modifiedAt,
          workspaces: root?.workspaces ?? [],
          ...(root?.projectId ? { projectId: root.projectId } : {}),
          ...(info?.root ? { rootId: info.root } : {}),
        };
      });
    return { sessions: [...listed.map(withProject), ...hidden], unnamed };
  }

  /**
   * Whether to ask the host again after reading these conversations' calls: reading an
   * unloaded subagent loads it, and the host then lists it with the conversation that
   * started it. Each conversation is asked about once per run.
   */
  ask(ids: Iterable<string>): boolean {
    let any = false;
    for (const id of ids) {
      if (this.asked.has(id)) continue;
      this.asked.add(id);
      any = true;
    }
    return any;
  }
}
