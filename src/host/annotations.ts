import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { SessionMarks } from '../shared/api.js';
import { isSessionId } from './paths.js';

/**
 * Reads Antigravity's per-conversation annotation files
 * (<app data>/annotations/<id>.pbtxt, protobuf text format) for star, pin,
 * archive, tags and the last time the user opened the conversation.
 * Read-only: ZeroG changes annotations only through the host's
 * UpdateConversationAnnotations call, never by writing these files.
 */

/** Unescapes a text-format string literal (C escapes and octal bytes) as UTF-8. */
export function unquote(body: string): string {
  const bytes: number[] = [];
  const enc = new TextEncoder();
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c !== '\\') {
      bytes.push(...enc.encode(c));
      continue;
    }
    const n = body[++i] ?? '';
    if (/[0-7]/.test(n)) {
      let oct = n;
      while (oct.length < 3 && /[0-7]/.test(body[i + 1] ?? '')) oct += body[++i];
      bytes.push(parseInt(oct, 8) & 0xff);
    } else if (n === 'x') {
      let hex = '';
      while (hex.length < 2 && /[0-9a-f]/i.test(body[i + 1] ?? '')) hex += body[++i];
      bytes.push(parseInt(hex || '0', 16));
    } else {
      const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '"': '"', "'": "'", '\\': '\\', a: '\x07', b: '\b', f: '\f', v: '\v' };
      bytes.push(...enc.encode(map[n] ?? n));
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

const timestamp = (block: string | undefined): string | undefined => {
  if (!block) return undefined;
  const sec = Number(/seconds\s*:\s*(\d+)/.exec(block)?.[1]);
  const nanos = Number(/nanos\s*:\s*(\d+)/.exec(block)?.[1] ?? 0);
  return Number.isFinite(sec) && sec > 0 ? new Date(sec * 1000 + Math.floor(nanos / 1e6)).toISOString() : undefined;
};

export interface ParsedAnnotations extends SessionMarks {
  title?: string;
  /** The user marked it unread in Antigravity's menu. */
  markedAsUnread?: boolean;
}

/** Parses the top-level fields ZeroG shows; everything else in the file is ignored. */
export function parseAnnotations(text: string): ParsedAnnotations {
  const out: ParsedAnnotations = { starred: false, pinned: false, archived: false, nativeTags: [] };
  // Nested messages first, so their inner fields are not read as top-level ones.
  const blocks = new Map<string, string>();
  const flat = text.replace(/(\w+)\s*:?\s*\{([^{}]*)\}/g, (_, name: string, body: string) => {
    blocks.set(name, body);
    return ' ';
  });
  for (const m of flat.matchAll(/(\w+)\s*:\s*("(?:[^"\\]|\\.)*"|true|false|-?\d+)/g)) {
    const [, key, raw] = m;
    const value = raw!.startsWith('"') ? unquote(raw!.slice(1, -1)) : raw!;
    if (key === 'title') out.title = value;
    else if (key === 'tags') out.nativeTags.push(value);
    else if (key === 'starred') out.starred = value === 'true';
    else if (key === 'pinned') out.pinned = value === 'true';
    else if (key === 'archived') out.archived = value === 'true';
    else if (key === 'marked_as_unread') out.markedAsUnread = value === 'true';
  }
  out.viewedAt = timestamp(blocks.get('last_user_view_time'));
  return out;
}

/** Files open at once: macOS allows 256 per process, and a long history has thousands of conversations. */
const READ_CONCURRENCY = 16;
const CACHE_MAX = 5000;
/**
 * A file changed this recently may change again within the same change-time tick (whole seconds
 * on some file systems), which a size and time check would not notice; it is read again next time.
 */
const SETTLE_MS = 2000;

const cache = new Map<string, { mtimeMs: number; size: number; value: ParsedAnnotations }>();

const copyOf = (a: ParsedAnnotations): ParsedAnnotations => ({ ...a, nativeTags: [...a.nativeTags] });

async function readOne(file: string): Promise<ParsedAnnotations | undefined> {
  const now = Date.now();
  let st;
  try {
    st = await stat(file);
  } catch {
    // No file yet: the conversation has no annotations.
    cache.delete(file);
    return undefined;
  }
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return copyOf(hit.value);
  try {
    const value = parseAnnotations(await readFile(file, 'utf8'));
    cache.delete(file);
    if (now - st.mtimeMs > SETTLE_MS) {
      cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, value });
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    }
    return copyOf(value);
  } catch {
    cache.delete(file);
    return undefined;
  }
}

/**
 * Annotations for the given conversations, read a few at a time (all at once ran out of file
 * handles on macOS); a file unchanged since the last read (same size and change time) is not
 * read again.
 */
export async function readAnnotations(appDataDir: string, ids: readonly string[]): Promise<Map<string, ParsedAnnotations>> {
  const wanted = ids.filter(isSessionId);
  const found: (ParsedAnnotations | undefined)[] = new Array(wanted.length);
  let next = 0;
  const worker = async () => {
    while (next < wanted.length) {
      const i = next++;
      found[i] = await readOne(join(appDataDir, 'annotations', `${wanted[i]}.pbtxt`));
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, wanted.length) }, worker));
  const out = new Map<string, ParsedAnnotations>();
  wanted.forEach((id, i) => {
    if (found[i]) out.set(id, found[i]);
  });
  return out;
}
