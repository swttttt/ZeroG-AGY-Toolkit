import { readFile } from 'node:fs/promises';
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

export async function readAnnotations(appDataDir: string, ids: readonly string[]): Promise<Map<string, ParsedAnnotations>> {
  const out = new Map<string, ParsedAnnotations>();
  await Promise.all(
    ids.filter(isSessionId).map(async (id) => {
      try {
        out.set(id, parseAnnotations(await readFile(join(appDataDir, 'annotations', `${id}.pbtxt`), 'utf8')));
      } catch {
        // No file yet: the conversation has no annotations.
      }
    }),
  );
  return out;
}
