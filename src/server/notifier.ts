import { CONTEXT_NOTIFY_AT, type HostSnapshot, type SessionSummary, type Settings, type SystemNotice, type SystemNotifyResult } from '../shared/api.js';
import { quotaNotices, quotaSeen, type QuotaSeen } from '../shared/quota-notices.js';
import type { Logger } from './logger.js';

/** A conversation that reached the mark notifies again only after dropping below this (a compaction, a new start). */
const CONTEXT_REARM_AT = 0.7;
const TICK_MS = 10_000;
/** Quota readings move slowly; the host reading is shared with the rest of ZeroG and cached for 5 s. */
const QUOTA_EVERY_MS = 30_000;
/** Running conversations checked per tick; the host rarely runs more. */
const MAX_RUNNING = 8;
/** More than this at once is noise: the rest are dropped, not queued. */
const MAX_PER_TICK = 4;

export interface ContextReading {
  utilization: number;
}

export interface NotifierDeps {
  settings: () => Settings;
  host: () => Promise<HostSnapshot>;
  sessions: () => Promise<SessionSummary[]>;
  /** Context use of a conversation's latest model call, from the host's own metadata. */
  context: (s: SessionSummary) => Promise<ContextReading | null>;
  /** Shows the notices through Antigravity's window; nothing is shown while a window is in front. */
  deliver: (notices: SystemNotice[]) => Promise<SystemNotifyResult>;
  log: Logger;
  now?: () => number;
}

interface ContextMark {
  steps: number;
  high: boolean;
}

/**
 * System notifications for what Antigravity does not notify about itself:
 * quota buckets dropping to the user's threshold or being refilled, and a
 * running conversation's context getting nearly full. Only real changes
 * between two readings count; the first reading after start (or after a kind
 * is turned on) is a baseline. Nothing here acts on Antigravity: it only tells.
 */
export class SystemNotifier {
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private quotaPrev: QuotaSeen | null = null;
  private quotaAt = 0;
  private contextMarks: Map<string, ContextMark> | null = null;

  constructor(private readonly deps: NotifierDeps) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick().catch((error) => this.deps.log.warn('notify', `check failed: ${(error as Error).message}`)), TICK_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One observation; exposed for tests. Returns what was handed to deliver. */
  async tick(): Promise<SystemNotice[]> {
    if (this.busy) return [];
    this.busy = true;
    try {
      const notices = [...(await this.quota()), ...(await this.context())].slice(0, MAX_PER_TICK);
      if (notices.length) {
        const result = await this.deps.deliver(notices).catch((error) => {
          this.deps.log.warn('notify', `delivery failed: ${(error as Error).message}`);
          return 'failed' as const;
        });
        this.deps.log.debug('notify', `${notices.map((n) => n.kind).join(', ')}: ${result}`);
      }
      return notices;
    } finally {
      this.busy = false;
    }
  }

  private async quota(): Promise<SystemNotice[]> {
    const st = this.deps.settings();
    if (!st.systemNotify.quota) {
      this.quotaPrev = null;
      return [];
    }
    const now = (this.deps.now ?? Date.now)();
    if (this.quotaPrev && now - this.quotaAt < QUOTA_EVERY_MS) return [];
    this.quotaAt = now;
    const snap = await this.deps.host().catch(() => null);
    const next = snap ? quotaSeen(snap) : null;
    // A missed reading keeps the last one, so a refill seen after a disconnect still counts.
    if (!next) return [];
    const prev = this.quotaPrev;
    this.quotaPrev = next;
    return quotaNotices(prev, next, st.quotaAlerts).map((n) => ({ kind: n.kind === 'low' ? 'quota-low' : 'quota-recovered', group: n.group, window: n.window, remaining: n.remaining }));
  }

  private async context(): Promise<SystemNotice[]> {
    if (!this.deps.settings().systemNotify.context) {
      this.contextMarks = null;
      return [];
    }
    const list = await this.deps.sessions().catch(() => null);
    if (!list) return [];
    const baseline = this.contextMarks === null;
    const marks = (this.contextMarks ??= new Map());
    const out: SystemNotice[] = [];
    for (const s of list.filter((x) => x.running).slice(0, MAX_RUNNING)) {
      const mark = marks.get(s.id);
      if (mark && mark.steps === s.stepCount) continue;
      const reading = await this.deps.context(s).catch(() => null);
      if (!reading) continue;
      const u = reading.utilization;
      const high = u >= CONTEXT_NOTIFY_AT || (Boolean(mark?.high) && u >= CONTEXT_REARM_AT);
      if (!baseline && high && !mark?.high) out.push({ kind: 'context', sessionId: s.id, title: s.title || s.id.slice(0, 8), utilization: u });
      marks.set(s.id, { steps: s.stepCount, high });
    }
    // Forget conversations the host no longer lists.
    const live = new Set(list.map((s) => s.id));
    for (const id of marks.keys()) if (!live.has(id)) marks.delete(id);
    return out;
  }
}
