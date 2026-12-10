import { accountTimeline, buildRequests, type AccountTimeline } from '../../core/usage-requests.js';
import type { TelemetryService } from '../../core/telemetry-service.js';
import type { HostAdapter } from '../../host/adapter.js';
import type { SessionSummary, Settings, UsageRequest } from '../../shared/api.js';
import { activePricing } from '../../shared/pricing.js';
import type { CliUsageCollector } from '../../telemetry/cli-usage.js';
import { dedupeCalls, unifyModelIds, type GenerationRecord } from '../../telemetry/generations.js';
import type { StoredSubagents } from '../../telemetry/subagents.js';
import type { Logger } from '../logger.js';
import type { SshRemoteService } from '../ssh-remote.js';
import type { AccountBook } from '../store/accounts.js';
import type { UsageShare } from '../usage-share.js';

export const DAY_MS = 86_400_000;
/** How long one reading of every source stands: new calls show up within this. */
export const USAGE_TTL_MS = 20_000;
/**
 * The shortest look back a reading covers, in local days before today. Every preset up to a month,
 * the four-week analysis, the quota page (8 days) and the attention list (28 days) fit in it, so
 * they all share one reading.
 */
export const RECENT_DAYS = 35;
const MAX_LOCAL = 3;
const MAX_FULL = 2;

export interface UsageServiceDeps {
  adapter: Pick<HostAdapter, 'sessions'>;
  telemetry: Pick<TelemetryService, 'records'>;
  /** Subagents the host no longer lists, whose calls usage still counts. */
  subagents: Pick<StoredSubagents, 'complete' | 'ask'>;
  settings: { get(): Settings };
  log: Logger;
  /** The host's conversation list, as the routes read it (briefly cached). */
  sessions: () => Promise<SessionSummary[]>;
  cliUsage?: Pick<CliUsageCollector, 'collect'>;
  share?: Pick<UsageShare, 'enabled' | 'remote' | 'deviceId' | 'deviceName'>;
  sshRemote?: Pick<SshRemoteService, 'remoteUsage'>;
  accounts?: Pick<AccountBook, 'history'>;
  ttlMs?: number;
}

/** This computer's conversations and their calls since a moment, as the quota, projects and attention views use them. */
export interface LocalUsage {
  /** Every conversation the host lists, with the subagents it unloaded. */
  list: SessionSummary[];
  /** Calls of the conversations changed since the moment. */
  records: GenerationRecord[];
  scanned: number;
  failed: number;
}

/** Calls from every source since a moment: this computer, its `agy` CLI, other computers. */
export interface UsageView {
  sessions: Map<string, SessionSummary>;
  /** Every call once: model ids unified, copies (forks, the same file read twice) removed. */
  records: GenerationRecord[];
  /** The same calls as rows of the request list (one per record). */
  rows: UsageRequest[];
  /** The row of a record. */
  rowOf: (r: GenerationRecord) => UsageRequest | undefined;
  scanned: number;
  failed: number;
  accounts: AccountTimeline;
  devices?: { local: string; name: (id: string) => string };
}

interface LocalBase {
  floor: number;
  list: SessionSummary[];
  /** The conversations whose calls were read: those changed since the floor. */
  read: SessionSummary[];
  records: GenerationRecord[];
  failed: number;
}

interface FullBase {
  key: string;
  local: LocalBase;
  sessions: Map<string, SessionSummary>;
  records: GenerationRecord[];
  /** Host conversations among the records; the other sources are not limited by time. */
  hostIds: Set<string>;
  accounts: AccountTimeline;
  devices?: UsageView['devices'];
  pricing: Settings['pricing'];
  rows?: UsageRequest[];
  rowIndex?: Map<string, UsageRequest>;
}

interface Slot<T> {
  floor: number;
  key: string;
  at: number;
  value?: T;
  pending?: Promise<T>;
}

/** Midnight (local time) `days` days before today's. */
function dayStart(at: number, daysBack = 0): number {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysBack);
  return d.getTime();
}

const changedSince = (since: number) => (s: SessionSummary) => !s.modifiedAt || Date.parse(s.modifiedAt) >= since;
const rowKey = (sessionId: string, ordinal: number) => `${sessionId}#${ordinal}`;

/**
 * The usage pipeline behind every usage view, read once and shared: the host's conversations and
 * their calls, the local `agy` CLI's, other computers' (shared folder, SSH hosts), with copies
 * removed once. A reading covers a look back (its floor) and stands for USAGE_TTL_MS; every range
 * inside it is cut from the same reading, and askers arriving while it is read wait for that read.
 * A settings change that alters the result (pricing, sources, folders, hosts) starts a new one.
 */
export class UsageService {
  private readonly locals: Slot<LocalBase>[] = [];
  private readonly fulls: Slot<FullBase>[] = [];
  private readonly ttl: number;

  constructor(private readonly deps: UsageServiceDeps) {
    this.ttl = deps.ttlMs ?? USAGE_TTL_MS;
  }

  /** Forgets every reading (another computer's file or an SSH host's copy was just read again). */
  invalidate(): void {
    this.locals.length = 0;
    this.fulls.length = 0;
  }

  /** This computer's conversations and calls since `since` (ms; -Infinity for all). */
  async local(since: number): Promise<LocalUsage> {
    const base = await this.localBase(since);
    const read = base.read.length && base.floor < since ? base.read.filter(changedSince(since)) : base.read;
    const ids = read.length === base.read.length ? null : new Set(read.map((s) => s.id));
    return { list: base.list, records: ids ? base.records.filter((r) => ids.has(r.sessionId)) : base.records, scanned: read.length, failed: Math.min(base.failed, read.length) };
  }

  /** Calls from every source since `since`, as the usage page, its request list and the export show them. */
  async view(since: number): Promise<UsageView> {
    const base = await this.fullBase(since);
    const { local } = base;
    const read = local.floor < since ? local.read.filter(changedSince(since)) : local.read;
    const rows = this.rows(base);
    const rowOf = (r: GenerationRecord) => this.rowIndex(base).get(rowKey(r.sessionId, r.ordinal));
    const common = { sessions: base.sessions, rowOf, scanned: read.length, failed: Math.min(local.failed, read.length), accounts: base.accounts, ...(base.devices ? { devices: base.devices } : {}) };
    if (read.length === local.read.length) return { ...common, records: base.records, rows };
    // Conversations changed before `since` were read for a longer range: they are not part of this one.
    const keep = new Set(read.map((s) => s.id));
    const inView = (sessionId: string) => !base.hostIds.has(sessionId) || keep.has(sessionId);
    return { ...common, records: base.records.filter((r) => inView(r.sessionId)), rows: rows.filter((r) => inView(r.sessionId)) };
  }

  /** The floor a reading for `since` covers: the recent look back, or the day `since` falls on. */
  private floorFor(since: number): number {
    const recent = dayStart(Date.now(), RECENT_DAYS);
    if (since >= recent) return recent;
    return Number.isFinite(since) ? dayStart(since) : -Infinity;
  }

  private localBase(since: number): Promise<LocalBase> {
    return this.slot(this.locals, MAX_LOCAL, since, '', (floor) => this.readLocal(floor));
  }

  private fullBase(since: number): Promise<FullBase> {
    const s = this.deps.settings.get();
    const pricing = activePricing(s);
    const latest = this.deps.accounts?.history(1)[0];
    const share = this.deps.share?.enabled ? this.deps.share : undefined;
    // What the reading depends on besides the calls themselves.
    const key = JSON.stringify([
      Boolean(this.deps.cliUsage && s.includeCliUsage),
      share ? s.shareDir : '',
      share ? s.shareDeviceName : '',
      this.deps.sshRemote ? (s.sshUsageHosts ?? []) : [],
      pricing,
      latest ? [latest.at, latest.kind, latest.account] : null,
    ]);
    return this.slot(this.fulls, MAX_FULL, since, key, (floor) => this.readFull(floor, key, pricing));
  }

  /** A current reading whose floor reaches `since`, the one being read, or a new one. */
  private slot<T>(slots: Slot<T>[], max: number, since: number, key: string, read: (floor: number) => Promise<T>): Promise<T> {
    const now = Date.now();
    for (let i = slots.length - 1; i >= 0; i--) {
      const s = slots[i]!;
      if (s.key !== key || (!s.pending && now - s.at >= this.ttl)) slots.splice(i, 1);
    }
    // The nearest floor that still reaches back far enough: the least to filter out.
    const fit = slots.filter((s) => s.floor <= since).sort((a, b) => b.floor - a.floor)[0];
    if (fit) return fit.pending ?? Promise.resolve(fit.value!);
    const floor = this.floorFor(since);
    const slot: Slot<T> = { floor, key, at: now };
    slot.pending = read(floor).then(
      (value) => {
        Object.assign(slot, { value, at: Date.now(), pending: undefined });
        // A year of calls is a lot to hold: the reading is let go once it is no longer current.
        const drop = setTimeout(() => {
          const i = slots.indexOf(slot);
          if (i >= 0 && !slot.pending && Date.now() - slot.at >= this.ttl) slots.splice(i, 1);
        }, this.ttl);
        drop.unref?.();
        return value;
      },
      (error: unknown) => {
        const i = slots.indexOf(slot);
        if (i >= 0) slots.splice(i, 1);
        throw error;
      },
    );
    slots.push(slot);
    while (slots.length > max) slots.shift();
    return slot.pending;
  }

  private async readLocal(floor: number): Promise<LocalBase> {
    const { subagents, telemetry } = this.deps;
    const known = await subagents.complete(await this.deps.sessions());
    let list = known.sessions;
    // Conversations untouched since the floor cannot contribute calls after it.
    const read = list.filter(changedSince(floor));
    const { records, failed } = await telemetry.records(read);
    // Reading an unloaded subagent's calls loads it; now the host says which conversation started it.
    if (subagents.ask(read.filter((s) => known.unnamed.has(s.id)).map((s) => s.id))) {
      const relisted = await this.deps.adapter.sessions().catch(() => null);
      if (relisted) list = (await subagents.complete(relisted)).sessions;
    }
    return { floor, list, read, records, failed };
  }

  private async readFull(floor: number, key: string, pricing: Settings['pricing']): Promise<FullBase> {
    const { log } = this.deps;
    const s = this.deps.settings.get();
    const local = await this.localBase(floor);
    // Local `agy` CLI and safety precheck calls (on by default).
    const cliData =
      this.deps.cliUsage && s.includeCliUsage
        ? await this.deps.cliUsage.collect().catch((error) => {
            log.warn('cli-usage', `local CLI usage not read: ${(error as Error).message}`);
            return null;
          })
        : null;
    const localWithCli = cliData?.records.length ? local.records.concat(cliData.records) : local.records;
    const baseSessions = cliData?.sessions.length ? [...local.list, ...cliData.sessions] : local.list;

    // Other computers' calls, from the shared folder and/or configured SSH remote hosts.
    const share = this.deps.share?.enabled ? this.deps.share : undefined;
    const remote = share
      ? await share.remote(baseSessions).catch((error) => {
          log.warn('share', `shared usage not read: ${(error as Error).message}`);
          return null;
        })
      : null;
    const sshHosts = s.sshUsageHosts ?? [];
    const sshRemoteData =
      this.deps.sshRemote && sshHosts.length
        ? await this.deps.sshRemote.remoteUsage(sshHosts, [...baseSessions, ...(remote?.sessions ?? [])]).catch((error) => {
            log.warn('ssh-remote', `SSH remote usage not read: ${(error as Error).message}`);
            return null;
          })
        : null;

    const remoteRecords = [...(remote?.records ?? []), ...(sshRemoteData?.records ?? [])];
    const remoteSessions = [...(remote?.sessions ?? []), ...(sshRemoteData?.sessions ?? [])];
    const remoteNames = new Map<string, string>([...(remote?.names ?? []), ...(sshRemoteData?.names ?? [])]);
    const localDevice = share ? await share.deviceId() : sshRemoteData?.records.length ? 'local' : undefined;
    const localDeviceName = share ? share.deviceName() : 'This device';
    const devices = localDevice ? { local: localDevice, name: (id: string) => (id === localDevice ? localDeviceName : (remoteNames.get(id) ?? id)) } : undefined;
    const sessions = new Map([...baseSessions, ...remoteSessions].map((x) => [x.id, x]));
    // A call read from more than one place (another computer's copy of this one's file, a forked conversation) counts once.
    const records = dedupeCalls(unifyModelIds(remoteRecords.length ? localWithCli.concat(remoteRecords) : localWithCli), (id) => sessions.get(id)?.createdAt);
    const accounts = accountTimeline(this.deps.accounts ? [...this.deps.accounts.history(1000)].reverse() : []);
    return { key, local, sessions, records, hostIds: new Set(local.read.map((x) => x.id)), accounts, ...(devices ? { devices } : {}), pricing };
  }

  /** Rows are built once per reading, the first time a view needs them. */
  private rows(base: FullBase): UsageRequest[] {
    base.rows ??= buildRequests(base.records, base.sessions, { pricing: base.pricing, accounts: base.accounts, ...(base.devices ? { localDevice: base.devices.local, deviceName: base.devices.name } : {}) });
    return base.rows;
  }

  private rowIndex(base: FullBase): Map<string, UsageRequest> {
    base.rowIndex ??= new Map(this.rows(base).map((r) => [rowKey(r.sessionId, r.ordinal), r]));
    return base.rowIndex;
  }
}

