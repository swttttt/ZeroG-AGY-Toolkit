import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import type { QuotaGroup, QuotaSample, QuotaSnapshot } from '../../shared/api.js';
import type { Logger } from '../logger.js';
import { readJson, writeFileAtomic } from './atomic.js';

/**
 * Local record of the host's quota readings. Antigravity only reports the
 * current fraction left, so ZeroG keeps its own history to show pace and
 * forecasts. Stored: bucket readings and a short account hash — never the
 * account's name or address.
 */
export const KEEP_DAYS = 35;
/** Full resolution this far back; older readings are thinned to one per hour per account. */
const DETAIL_DAYS = 7;
/** A reading identical to the last one is stored at most this often. */
export const HEARTBEAT_MS = 30 * 60_000;
/** Snapshots closer than this are merged unless a value changed. */
const MIN_GAP_MS = 60_000;

const Sample = z.object({ key: z.string(), group: z.string(), label: z.string(), window: z.string(), remaining: z.number().min(0).max(1), resetTime: z.string().optional() });
const Snapshot = z.object({ at: z.string(), account: z.string().optional(), samples: z.array(Sample) });
const FileShape = z.object({ version: z.literal(1), snapshots: z.array(z.unknown()) });

export const accountHash = (email: string | undefined): string | undefined => (email ? createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 12) : undefined);

export function samplesFrom(groups: readonly QuotaGroup[]): QuotaSample[] {
  return groups.flatMap((g) => g.buckets.map((b) => ({ key: `${g.name}|${b.id}`, group: g.name, label: b.label, window: b.window, remaining: Math.max(0, Math.min(1, b.remainingFraction)), resetTime: b.resetTime })));
}

const sameReading = (a: QuotaSnapshot, b: QuotaSnapshot) =>
  a.account === b.account &&
  a.samples.length === b.samples.length &&
  a.samples.every((s, i) => {
    const o = b.samples[i]!;
    // Reset times drift by milliseconds between calls; a minute is the same reset.
    // An untouched bucket reports a rolling reset (now + window): only the fraction matters then.
    const resetSame = s.remaining >= 1 || (s.resetTime ?? '') === (o.resetTime ?? '') || Math.abs(Date.parse(s.resetTime ?? '') - Date.parse(o.resetTime ?? '')) < 60_000;
    return s.key === o.key && Math.abs(s.remaining - o.remaining) < 1e-6 && resetSame;
  });

/** Thins readings older than DETAIL_DAYS to the last one per hour per account and drops anything past KEEP_DAYS. */
export function prune(snapshots: QuotaSnapshot[], now: number): QuotaSnapshot[] {
  const keepFrom = now - KEEP_DAYS * 86_400_000;
  const detailFrom = now - DETAIL_DAYS * 86_400_000;
  const out: QuotaSnapshot[] = [];
  const lastHour = new Map<string, number>();
  for (const s of snapshots) {
    const t = Date.parse(s.at);
    if (!Number.isFinite(t) || t < keepFrom) continue;
    if (t < detailFrom) {
      const slot = `${s.account ?? ''}|${Math.floor(t / 3_600_000)}`;
      const at = lastHour.get(slot);
      if (at !== undefined) out[at] = s;
      else {
        lastHour.set(slot, out.length);
        out.push(s);
      }
      continue;
    }
    out.push(s);
  }
  return out;
}

export class QuotaHistory {
  private snapshots: QuotaSnapshot[] = [];
  private readonly file: string;
  private loaded = false;
  private writeTimer: NodeJS.Timeout | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    dataDir: string,
    private readonly log?: Pick<Logger, 'warn'>,
  ) {
    this.file = join(dataDir, 'quota-history.json');
  }

  async load(): Promise<void> {
    const raw = FileShape.safeParse(await readJson(this.file));
    this.snapshots = raw.success ? raw.data.snapshots.flatMap((s) => (Snapshot.safeParse(s).success ? [s as QuotaSnapshot] : [])) : [];
    this.snapshots.sort((a, b) => a.at.localeCompare(b.at));
    this.loaded = true;
  }

  list(): readonly QuotaSnapshot[] {
    return this.snapshots;
  }

  /** Adds a reading unless it repeats the last one within the heartbeat. Returns whether it was stored. */
  record(groups: readonly QuotaGroup[], email: string | undefined, now = Date.now()): boolean {
    if (!this.loaded) return false;
    const samples = samplesFrom(groups);
    if (!samples.length) return false;
    const snap: QuotaSnapshot = { at: new Date(now).toISOString(), account: accountHash(email), samples };
    const last = [...this.snapshots].reverse().find((s) => s.account === snap.account);
    if (last) {
      const gap = now - Date.parse(last.at);
      if (gap < 0) return false;
      const same = sameReading(last, snap);
      if (same && gap < HEARTBEAT_MS) return false;
      if (!same && gap < MIN_GAP_MS && this.snapshots.at(-1) === last) {
        // A burst of changes: keep only the newest reading of the minute.
        this.snapshots[this.snapshots.length - 1] = snap;
        this.scheduleWrite();
        return true;
      }
    }
    this.snapshots.push(snap);
    this.snapshots = prune(this.snapshots, now);
    this.scheduleWrite();
    return true;
  }

  private scheduleWrite(): void {
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = undefined;
      // A failed write (disk full, file locked) is retried with the next reading; unhandled, it would end the service.
      void this.flush().catch((error) => this.log?.warn('quota', `history not saved: ${(error as Error).message}`));
    }, 2000);
    this.writeTimer.unref?.();
  }

  async flush(): Promise<void> {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = undefined;
    }
    const data = JSON.stringify({ version: 1, snapshots: this.snapshots });
    const write = this.queue.then(() => writeFileAtomic(this.file, data));
    this.queue = write.catch(() => {});
    await write;
  }
}
