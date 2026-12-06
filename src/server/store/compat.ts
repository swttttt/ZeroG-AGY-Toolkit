import { join } from 'node:path';
import { z } from 'zod';
import type { CompatAnchor, CompatReport, CompatRpc } from '../../shared/api.js';
import { HOST_ANCHOR_IDS, HOST_ANCHORS, VERIFIED_HOST_VERSION } from '../../shared/host-anchors.js';
import type { RpcMethodHealth } from '../../host/ls-client.js';
import { readJson, writeFileAtomic } from './atomic.js';

const KEEP_VERSIONS = 6;
const FLUSH_MS = 5_000;

const HostRecord = z.object({
  firstAt: z.string(),
  lastAt: z.string(),
  /** anchor id → last time it was seen under this version */
  anchors: z.record(z.string(), z.string()),
});
const CompatFile = z.object({ v: z.literal(1), hosts: z.record(z.string(), HostRecord) });
type HostRecord = z.infer<typeof HostRecord>;

/** RPC failures that mean the host API itself changed, not that it was busy or offline. */
const CHANGED_CODES = new Set(['schema', 'unimplemented']);

/**
 * Which parts of Antigravity's window ZeroG has found, per Antigravity
 * version. After an update, anything seen under an earlier version but not
 * yet under the new one is reported, so a renamed element shows up as
 * "not seen since the update" instead of a component silently missing.
 * Only element ids and versions are stored: nothing from conversations.
 */
export class CompatLog {
  private hosts: Record<string, HostRecord> = {};
  private timer: NodeJS.Timeout | null = null;
  private readonly file: string | null;

  /** Without a data folder the record lives in memory only. */
  constructor(dataDir: string | null) {
    this.file = dataDir ? join(dataDir, 'compat.json') : null;
  }

  async load(): Promise<void> {
    if (!this.file) return;
    const parsed = CompatFile.safeParse(await readJson(this.file));
    if (parsed.success) this.hosts = parsed.data.hosts;
  }

  /** Antigravity `version` is running with ZeroG attached. */
  observe(version: string, at = new Date()): void {
    const rec = this.record(version, at);
    // Coarse: lastAt only orders versions, so a write every few minutes is plenty.
    if (at.getTime() - Date.parse(rec.lastAt) < 5 * 60_000) return;
    rec.lastAt = at.toISOString();
    this.schedule();
  }

  seen(version: string, ids: unknown[], at = new Date()): void {
    const rec = this.record(version, at);
    let changed = false;
    for (const id of ids) {
      if (typeof id !== 'string' || !HOST_ANCHOR_IDS.has(id)) continue;
      // One write per anchor per hour is enough to keep "last seen" meaningful.
      const last = rec.anchors[id];
      if (last && at.getTime() - Date.parse(last) < 3_600_000) continue;
      rec.anchors[id] = at.toISOString();
      changed = true;
    }
    if (changed) this.schedule();
  }

  report(current: string | null, rpc: RpcMethodHealth[]): CompatReport {
    const others = Object.entries(this.hosts)
      .filter(([v]) => v !== current)
      .sort((a, b) => b[1].lastAt.localeCompare(a[1].lastAt));
    const mine = current ? this.hosts[current] : undefined;
    const anchors: CompatAnchor[] = HOST_ANCHORS.map((a) => {
      if (mine?.anchors[a.id]) return { id: a.id, features: a.features, state: 'ok', seenIn: current, seenAt: mine.anchors[a.id]! };
      const before = others.find(([, r]) => r.anchors[a.id]);
      return before
        ? { id: a.id, features: a.features, state: 'missing', seenIn: before[0], seenAt: before[1].anchors[a.id]! }
        : { id: a.id, features: a.features, state: 'unseen', seenIn: null, seenAt: null };
    });
    const methods: CompatRpc[] = rpc.map((m) => ({ ...m, changed: m.lastCode !== null && CHANGED_CODES.has(m.lastCode) }));
    return {
      host: {
        version: current,
        verified: VERIFIED_HOST_VERSION,
        previous: others[0]?.[0] ?? null,
        since: mine?.firstAt ?? null,
      },
      anchors,
      rpc: methods,
    };
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.file) return;
    await writeFileAtomic(this.file, `${JSON.stringify({ v: 1, hosts: this.hosts }, null, 2)}\n`);
  }

  private record(version: string, at: Date): HostRecord {
    const key = version.slice(0, 40);
    let rec = this.hosts[key];
    if (!rec) {
      rec = { firstAt: at.toISOString(), lastAt: at.toISOString(), anchors: {} };
      this.hosts[key] = rec;
      const stale = Object.entries(this.hosts).sort((a, b) => b[1].lastAt.localeCompare(a[1].lastAt)).slice(KEEP_VERSIONS);
      for (const [v] of stale) delete this.hosts[v];
      this.schedule();
    }
    return rec;
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => void this.flush().catch(() => {}), FLUSH_MS);
    this.timer.unref?.();
  }
}
