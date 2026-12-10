import { open, readFile } from 'node:fs/promises';
import { transcriptPath } from '../host/paths.js';

export interface TranscriptStats {
  /** step_index → ISO timestamp */
  stepTimes: Map<number, string>;
  steps: number;
  userInputs: number;
  toolCalls: number;
  errors: number;
  checkpoints: number;
}

const EMPTY = (): TranscriptStats => ({ stepTimes: new Map(), steps: 0, userInputs: 0, toolCalls: 0, errors: 0, checkpoints: 0 });
const copy = (s: TranscriptStats): TranscriptStats => ({ ...s, stepTimes: new Map(s.stepTimes) });

/** Adds the steps in `text` (whole lines) to `stats`; lines that do not parse are skipped. */
function addLines(stats: TranscriptStats, text: string): TranscriptStats {
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let step: Record<string, unknown>;
    try {
      step = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const index = typeof step.step_index === 'number' ? step.step_index : undefined;
    const created = typeof step.created_at === 'string' ? step.created_at : undefined;
    if (index !== undefined && created) stats.stepTimes.set(index, created);
    stats.steps++;
    switch (step.type) {
      case 'USER_INPUT':
        stats.userInputs++;
        break;
      case 'ERROR_MESSAGE':
        stats.errors++;
        break;
      case 'CHECKPOINT':
        stats.checkpoints++;
        break;
    }
    if (Array.isArray(step.tool_calls)) stats.toolCalls += step.tool_calls.length;
  }
  return stats;
}

/**
 * Parses the host's transcript.jsonl (one step per line). Read-only; a
 * missing or partly-written file yields whatever lines parse cleanly.
 */
export function parseTranscript(text: string): TranscriptStats {
  return addLines(EMPTY(), text);
}

export async function readTranscript(appDataDir: string, sessionId: string): Promise<TranscriptStats> {
  try {
    return parseTranscript(await readFile(transcriptPath(appDataDir, sessionId), 'utf8'));
  } catch {
    return EMPTY();
  }
}

/** The start of a file, kept to tell a file that grew from one that was replaced. */
const HEAD_BYTES = 256;
const NEWLINE = 0x0a;

interface Known {
  size: number;
  mtimeMs: number;
  ino: number;
  head: Buffer;
  /** Bytes up to the end of the last whole line: what `base` was parsed from. */
  consumed: number;
  base: TranscriptStats;
  /** `base` plus a last line without its line break yet, when that line already parses. */
  stats: TranscriptStats;
}

/**
 * transcript.jsonl only ever grows while a conversation runs (1.6 MB took 6.6 ms to read and parse
 * whole), and running conversations are read every few seconds. This keeps what was parsed per
 * conversation and reads only the bytes added since; an unchanged file (same size, change time
 * and file id) is not read at all. A file that got shorter, was replaced (another file id) or
 * starts differently is read again from the start. Returned stats are never changed afterwards.
 */
export class TranscriptReader {
  private readonly known = new Map<string, Known>();

  constructor(
    private readonly appDataDir: string,
    private readonly max = 32,
  ) {}

  async read(sessionId: string): Promise<TranscriptStats> {
    let handle: Awaited<ReturnType<typeof open>>;
    try {
      handle = await open(transcriptPath(this.appDataDir, sessionId), 'r');
    } catch {
      this.known.delete(sessionId);
      return EMPTY();
    }
    try {
      const st = await handle.stat();
      const prev = this.known.get(sessionId);
      if (prev && prev.size === st.size && prev.mtimeMs === st.mtimeMs && prev.ino === st.ino) {
        this.remember(sessionId, prev);
        return prev.stats;
      }
      const grew = prev && prev.ino === st.ino && st.size >= prev.size && (await readAt(handle, 0, prev.head.length)).equals(prev.head);
      const from = grew ? prev.consumed : 0;
      const added = await readAt(handle, from, st.size - from);
      const head = from === 0 ? added.subarray(0, HEAD_BYTES) : prev!.head.length < HEAD_BYTES ? await readAt(handle, 0, Math.min(HEAD_BYTES, st.size)) : prev!.head;
      const lastBreak = added.lastIndexOf(NEWLINE);
      const whole = lastBreak < 0 ? 0 : lastBreak + 1;
      const base = whole ? addLines(grew ? copy(prev.base) : EMPTY(), added.subarray(0, whole).toString('utf8')) : grew ? prev.base : EMPTY();
      // A last line still being written counts once it parses, but is read again next time.
      const rest = added.subarray(whole).toString('utf8');
      const stats = rest.trim() ? addLines(copy(base), rest) : base;
      this.remember(sessionId, { size: st.size, mtimeMs: st.mtimeMs, ino: st.ino, head: Buffer.from(head), consumed: from + whole, base, stats });
      return stats;
    } catch {
      this.known.delete(sessionId);
      return EMPTY();
    } finally {
      await handle.close().catch(() => {});
    }
  }

  /** Most recently read last; the oldest goes past `max`. */
  private remember(id: string, entry: Known): void {
    this.known.delete(id);
    this.known.set(id, entry);
    while (this.known.size > this.max) this.known.delete(this.known.keys().next().value!);
  }
}

async function readAt(handle: Awaited<ReturnType<typeof open>>, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(Math.max(0, length));
  let filled = 0;
  while (filled < buf.length) {
    const { bytesRead } = await handle.read(buf, filled, buf.length - filled, position + filled);
    if (!bytesRead) break;
    filled += bytesRead;
  }
  return filled === buf.length ? buf : buf.subarray(0, filled);
}
