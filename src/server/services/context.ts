import { buildContextReport } from '../../core/context.js';
import type { TelemetryService } from '../../core/telemetry-service.js';
import type { GeneratorMetadata } from '../../host/schemas.js';
import type { ContextReport, SessionSummary } from '../../shared/api.js';

/** Conversations whose reading is kept; the window shows one, the attention list at most four running ones. */
const MAX_SESSIONS = 16;

export interface SessionContext {
  metadata: GeneratorMetadata;
  stepTimes: Map<number, string>;
  /** Null while the conversation has no context data yet. */
  report: ContextReport | null;
}

interface Entry {
  key: string;
  at: number;
  value?: SessionContext;
  pending?: Promise<SessionContext>;
}

/**
 * One conversation's model calls and context window, read once for everyone who shows them: the
 * window's conversation feed, the attention list and the system notifier ask for the same running
 * conversations every few seconds. A reading is current while the conversation is unchanged and
 * younger than the age the caller accepts; callers asking at once share one read.
 */
export class ContextCache {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly telemetry: Pick<TelemetryService, 'metadata'>) {}

  read(s: SessionSummary, maxAgeMs: number): Promise<SessionContext> {
    const key = `${s.stepCount}|${s.modifiedAt ?? ''}|${s.status}|${s.title}`;
    const hit = this.entries.get(s.id);
    if (hit?.key === key) {
      if (hit.pending) return hit.pending;
      if (hit.value && Date.now() - hit.at < maxAgeMs) return Promise.resolve(hit.value);
    }
    const entry: Entry = { key, at: 0 };
    entry.pending = this.telemetry.metadata(s.id, maxAgeMs).then(
      ({ metadata, stepTimes }) => {
        const value: SessionContext = { metadata, stepTimes, report: buildContextReport(s, metadata, stepTimes) };
        if (this.entries.get(s.id) === entry) Object.assign(entry, { at: Date.now(), value, pending: undefined });
        return value;
      },
      (error: unknown) => {
        // A failed read is not kept: the next caller tries again.
        if (this.entries.get(s.id) === entry) this.entries.delete(s.id);
        throw error;
      },
    );
    this.entries.delete(s.id);
    this.entries.set(s.id, entry);
    while (this.entries.size > MAX_SESSIONS) this.entries.delete(this.entries.keys().next().value!);
    return entry.pending;
  }

  /** The context report alone (null without context data yet). */
  async report(s: SessionSummary, maxAgeMs: number): Promise<ContextReport | null> {
    return (await this.read(s, maxAgeMs)).report;
  }
}
