// Messages from the in-window components to ZeroG, over the CDP binding (bridge.ts, onBinding).
// The bridge takes one binding call of at most 16 KB, so a longer message (a pasted file as
// base64, a long paste, a thinking block to translate) goes out in numbered parts and is put
// back together on the other side. Shared by both ends; nothing here may need Node.js.

/** The longest binding call the bridge accepts. */
export const MAX_CALL_CHARS = 16 * 1024;
/** Characters of the message in one part; the header takes the rest of a call. */
export const PART_CHARS = 15_000;
/**
 * The longest message that may go out in parts: a pasted 5 MB file is 6.7 million characters of
 * base64 (ZeroG accepts up to 7 million), a pasted text up to 5 million characters before its
 * escapes. Anything longer fails at once instead of filling memory on both ends.
 */
export const MAX_PARTED_CHARS = 16 * 1024 * 1024;
/** Most parts one message can have (a part can be a character short, see splitMessage). */
export const MAX_PARTS = Math.ceil(MAX_PARTED_CHARS / (PART_CHARS - 1));
/** Messages still being put together for one window; one more is turned away. */
export const MAX_OPEN_MESSAGES = 4;
/** Characters held for one window's unfinished messages. */
export const MAX_HELD_CHARS = MAX_PARTED_CHARS + PART_CHARS;
/** An unfinished message is given up after this long (the longest request waits 60 s). */
export const PART_TTL_MS = 60_000;

/**
 * Every request the components make (rpc in enhance-runtime.ts, which takes only these), and the
 * only ones the bridge answers: anything else a window asks for is turned away before it reaches
 * ZeroG. tests/native-bridge.test.ts checks this list against the requests the runtime sends.
 */
export const WINDOW_REQUESTS = [
  'accountCheck',
  'aiComplete',
  'aiEnhancePrompt',
  'aiTranslate',
  'calls',
  'clipboard',
  'contextTarget',
  'createProject',
  'density',
  'export',
  'fork',
  'forkAtStep',
  'gitBranches',
  'gitSwitch',
  'mark',
  'openFile',
  'openZeroG',
  'palette',
  'paste',
  'pasteFile',
  'pasteUndo',
  'previewFile',
  'promptUsed',
  'prompts',
  'reveal',
  'subagents',
  'switchAccount',
  'today',
  'updateLater',
  'updateNow',
  'updateSkip',
] as const;
export type WindowRequest = (typeof WINDOW_REQUESTS)[number];

/** "#zgpart:<message>:<index>:<count>:<request id or 0>\n" then that part's text. */
export const PART_PREFIX = '#zgpart:';
const PART_HEAD = /^#zgpart:(\d{1,9}):(\d{1,6}):(\d{1,6}):(\d{1,12})\n/;

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

/**
 * A message cut into binding calls. A cut never falls between the two halves of a surrogate pair:
 * the binding hands its argument over as UTF-8, where half a pair would come out as U+FFFD.
 */
export function splitMessage(data: string, message: number, request = 0): string[] {
  const cuts: number[] = [0];
  for (let at = 0; at < data.length; ) {
    let end = Math.min(data.length, at + PART_CHARS);
    if (end < data.length && isHighSurrogate(data.charCodeAt(end - 1))) end--;
    cuts.push(end);
    at = end;
  }
  const n = cuts.length - 1;
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(`${PART_PREFIX}${message}:${i}:${n}:${request}\n${data.slice(cuts[i], cuts[i + 1])}`);
  return parts;
}

/** What one binding call gave: a whole message, and requests whose message was turned away. */
export interface InboxResult {
  message?: string;
  failed: Array<{ request: number; reason: string }>;
}

export interface Inbox {
  /** One binding call that starts with PART_PREFIX. */
  take(payload: string, now: number): InboxResult;
  /** Gives up messages that stopped arriving. */
  expire(now: number): InboxResult['failed'];
  /** A new document: whatever was on its way is gone. */
  clear(): void;
  /** Characters held right now. */
  held(): number;
}

/** Puts one window's parts back together, within the limits above. */
export function createInbox(): Inbox {
  const open = new Map<number, { n: number; request: number; parts: (string | undefined)[]; got: number; chars: number; at: number }>();
  let held = 0;
  const drop = (id: number) => {
    const m = open.get(id);
    if (!m) return;
    held -= m.chars;
    open.delete(id);
  };
  function expire(now: number): InboxResult['failed'] {
    const failed: InboxResult['failed'] = [];
    for (const [id, m] of open) {
      if (now - m.at < PART_TTL_MS) continue;
      drop(id);
      if (m.request) failed.push({ request: m.request, reason: 'the message stopped arriving' });
    }
    return failed;
  }
  return {
    take(payload, now) {
      const failed = expire(now);
      const head = PART_HEAD.exec(payload);
      if (!head) return { failed };
      const id = Number(head[1]);
      const i = Number(head[2]);
      const n = Number(head[3]);
      const request = Number(head[4]);
      const text = payload.slice(head[0].length);
      const refuse = (reason: string): InboxResult => {
        drop(id);
        if (request) failed.push({ request, reason });
        return { failed };
      };
      if (n < 2 || n > MAX_PARTS || i >= n || text.length > PART_CHARS) return refuse('the message was cut wrongly');
      let m = open.get(id);
      if (!m) {
        if (open.size >= MAX_OPEN_MESSAGES) return refuse('too many messages on their way at once');
        m = { n, request, parts: new Array(n), got: 0, chars: 0, at: now };
        open.set(id, m);
      } else if (m.n !== n) return refuse('the message was cut wrongly');
      if (m.parts[i] !== undefined) return { failed };
      if (m.chars + text.length > MAX_PARTED_CHARS || held + text.length > MAX_HELD_CHARS) return refuse('the message is too large');
      m.parts[i] = text;
      m.got++;
      m.chars += text.length;
      held += text.length;
      if (m.got < m.n) return { failed };
      const message = m.parts.join('');
      drop(id);
      return { message, failed };
    },
    expire,
    clear() {
      open.clear();
      held = 0;
    },
    held: () => held,
  };
}
