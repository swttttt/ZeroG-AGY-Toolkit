import { join } from 'node:path';
import { z } from 'zod';
import type { CompatAnchor, CompatReport, CompatRpc, HostCheckResult, HostGate } from '../../shared/api.js';
import { HOST_ANCHOR_IDS, HOST_ANCHORS, isVerifiedHost, VERIFIED_HOST_VERSION } from '../../shared/host-anchors.js';
import { HOST_ENUMS } from '../../host/contract.js';
import type { RpcMethodHealth } from '../../host/ls-client.js';
import { readJson, writeFileAtomic } from './atomic.js';

const KEEP_VERSIONS = 6;
const FLUSH_MS = 5_000;
const MAX_ENUM_VALUES = 200;

const CheckItem = z.object({
  id: z.string().max(80),
  kind: z.enum(['rpc', 'file', 'credential']),
  state: z.enum(['ok', 'failed', 'skipped']),
  detail: z.string().max(240).optional(),
});
const Check = z.object({ version: z.string(), at: z.string(), ok: z.boolean(), items: z.array(CheckItem).max(60) });

const HostRecord = z.object({
  firstAt: z.string(),
  lastAt: z.string(),
  /** anchor id → last time it was seen under this version */
  anchors: z.record(z.string(), z.string()),
  /** enum family → values met under this version */
  enums: z.record(z.string(), z.array(z.string())).optional(),
  /** The last automatic check of this version. */
  check: Check.optional(),
  /** When the user allowed account switching on this version. */
  allowedSwitchAt: z.string().optional(),
});
const CompatFile = z.object({ v: z.literal(1), hosts: z.record(z.string(), HostRecord) });
type HostRecord = z.infer<typeof HostRecord>;

/** RPC failures that mean the host API itself changed, not that it was busy or offline. */
const CHANGED_CODES = new Set(['schema', 'unimplemented']);

/** What account switching needs from the check: the sign-in readable, its scope file, and the account calls. */
export const SWITCH_NEEDS = ['GetUserStatus', 'GetAuthStatus', 'credential', 'scope'] as const;

/**
 * Whether account switching may run without asking on this Antigravity
 * version: on a version checked by hand, once the automatic check passed for
 * everything switching needs, or once the user allowed it there. Reading never
 * waits for this; only switching (which rewrites Antigravity's sign-in) does.
 */
export function switchGate(version: string | null, check: HostCheckResult | null, allowedAt?: string): HostGate {
  if (!version) return { version: null, allowed: false, reason: 'unknown', problems: [] };
  const needed = check?.items.filter((i) => (SWITCH_NEEDS as readonly string[]).includes(i.id)) ?? [];
  const problems = needed.filter((i) => i.state === 'failed').map((i) => i.id);
  if (isVerifiedHost(version)) return { version, allowed: true, reason: 'verified', problems };
  if (allowedAt) return { version, allowed: true, reason: 'user', problems };
  if (!check) return { version, allowed: false, reason: 'unchecked', problems };
  // A skipped item (signed out, say) vouches for nothing; one that does not apply here is simply absent.
  return needed.every((i) => i.state === 'ok') ? { version, allowed: true, reason: 'checked', problems } : { version, allowed: false, reason: 'failed', problems };
}

/**
 * What ZeroG found of Antigravity, per Antigravity version: the parts of its
 * window, the enum values its language server sent, and the automatic check
 * run after an update. After an update, anything seen under an earlier
 * version but not yet under the new one is reported, so a renamed element
 * shows up as "not seen since the update" instead of a component silently
 * missing. Only ids, enum names, versions and times are stored: nothing from
 * conversations.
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

  /** Enum values met under `version`, by family (see host/enums.ts). */
  enums(version: string, values: Partial<Record<string, string[]>>, at = new Date()): void {
    let changed = false;
    for (const [kind, list] of Object.entries(values)) {
      if (!(kind in HOST_ENUMS) || !list?.length) continue;
      const rec = this.record(version, at);
      const known = new Set((rec.enums ??= {})[kind] ?? []);
      for (const v of list) {
        if (known.size >= MAX_ENUM_VALUES || known.has(v) || !/^[A-Z0-9_]{1,64}$/.test(v)) continue;
        known.add(v);
        changed = true;
      }
      rec.enums[kind] = [...known].sort();
    }
    if (changed) this.schedule();
  }

  setCheck(result: HostCheckResult): void {
    this.record(result.version, new Date(result.at)).check = result;
    this.schedule();
  }

  checkOf(version: string | null): HostCheckResult | null {
    return (version && this.hosts[version.slice(0, 40)]?.check) || null;
  }

  /** The user allowed account switching on `version`. */
  allowSwitch(version: string, at = new Date()): void {
    this.record(version, at).allowedSwitchAt = at.toISOString();
    this.schedule();
  }

  gate(version: string | null): HostGate {
    return switchGate(version, this.checkOf(version), version ? this.hosts[version.slice(0, 40)]?.allowedSwitchAt : undefined);
  }

  report(current: string | null, rpc: RpcMethodHealth[], window = true): CompatReport {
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
    // New values: met under this version, never under an earlier one that sent values of the same family.
    const enums = Object.entries(mine?.enums ?? {}).flatMap(([kind, values]) => {
      const earlier = others.map(([, r]) => r.enums?.[kind]).filter((l): l is string[] => !!l);
      if (!earlier.length) return [];
      const fresh = values.filter((v) => !earlier.some((l) => l.includes(v)));
      return fresh.length ? [{ kind, values: fresh }] : [];
    });
    return {
      host: {
        version: current,
        verified: VERIFIED_HOST_VERSION,
        previous: others[0]?.[0] ?? null,
        since: mine?.firstAt ?? null,
        window,
      },
      anchors,
      rpc: methods,
      check: mine?.check ?? null,
      switching: this.gate(current),
      enums,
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
