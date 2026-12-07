// Highlights of a release for Antigravity's title bar: the entries of its notes
// (CHANGELOG.md's section, as scripts/release-notes.mjs publishes it), one short
// line each, with what kind of change it is.

import type { NativeNote, NativeNoteKind } from '../shared/api.js';

/** Longest line shown for one entry; the rest is in the full notes. */
const MAX_TEXT = 110;

const KINDS: Array<[RegExp, NativeNoteKind]> = [
  [/security|安全|安全性/i, 'security'],
  [/fix|修复|修正/i, 'fixed'],
  [/remov|deprecat|移除|删除|弃用/i, 'removed'],
  [/add|new|新增|新功能/i, 'added'],
  [/chang|improv|变更|改进|优化/i, 'changed'],
];
/** Headings after which the notes are about installing, not about what changed. */
const FOOTER = /install|verify|download|checksum|安装|校验|下载/i;

/** Markdown inline marks taken off: links keep their text, code and emphasis lose their markers. */
function plain(s: string): string {
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/(^|[\s(])[*_]([^*_]+)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A line for the card: no trailing stop, at most MAX_TEXT characters. */
function shorten(text: string): string {
  const t = text.replace(/[\s:：.。,，;；]+$/, '');
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT - 1).trimEnd()}…` : t;
}

/** An entry's line: its bold lead when it has one, else its first sentence. */
function lead(item: string): string {
  const bold = /^\*\*(.+?)\*\*/.exec(item);
  // A Latin sentence ends at a stop and a space; a Chinese or Japanese one at its full stop alone.
  return shorten(bold ? plain(bold[1]!) : plain(item).split(/(?<=[.!?])\s|(?<=[。！？])/)[0]!);
}

/**
 * The entries of a release's notes, security fixes first, then in the order written.
 * Entries for maintainers are left out; `total` counts the rest. `leads` are the same
 * entries' leads in the reader's language (release.json "highlights", see
 * docs/release-notes/): used only when there is one for every entry, so a line never
 * stands next to the wrong kind.
 */
export function noteHighlights(markdown: string, max = 3, leads?: readonly string[]): { items: NativeNote[]; total: number } {
  const all: NativeNote[] = [];
  let kind: NativeNoteKind = 'changed';
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (/^-{3,}$/.test(line.trim()) && all.length) break;
    const heading = /^#{2,4}\s+(.+)$/.exec(line);
    if (heading) {
      const title = heading[1]!;
      if (FOOTER.test(title)) {
        if (all.length) break;
        continue;
      }
      kind = KINDS.find(([re]) => re.test(title))?.[1] ?? 'changed';
      continue;
    }
    // Top-level entries only; nested lines and continuations belong to the entry above.
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (!item) continue;
    const text = item[1]!.trim();
    if (/^(?:\*\*)?for maintainers\b|^(?:\*\*)?维护者/i.test(text)) continue;
    const short = lead(text);
    if (short) all.push({ kind, text: short });
  }
  if (leads && leads.length === all.length) {
    all.forEach((note, i) => {
      const text = shorten(plain(leads[i] ?? ''));
      if (text) note.text = text;
    });
  }
  const ordered = [...all.filter((n) => n.kind === 'security'), ...all.filter((n) => n.kind !== 'security')];
  return { items: ordered.slice(0, Math.max(0, max)), total: all.length };
}
