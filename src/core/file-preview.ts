import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { isLocalAbsolutePath, isNetworkOrDevicePath } from '../platform/local-path.js';

/**
 * 100% offline, zero-dependency previewer for Office documents (.xlsx, .csv, .tsv, .docx)
 * and local HTML (.html, .htm).
 *
 * Uses only Node's built-in `zlib.inflateRawSync` with a strict ZIP Central Directory reader
 * (capped per entry and in total by the bytes it actually inflates, so a zip bomb that declares
 * small sizes is stopped too). Never executes embedded macros or JS.
 */

export const PREVIEWABLE_EXTS = new Set(['.csv', '.tsv', '.xlsx', '.docx', '.html', '.htm']);
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_ZIP_ENTRY_BYTES = 16 * 1024 * 1024;
/** All entries of one archive together, counted in bytes actually inflated: the sizes an entry declares can lie. */
const MAX_ZIP_TOTAL_BYTES = 4 * MAX_ZIP_ENTRY_BYTES;
const MAX_ROWS = 500;
const MAX_COLS = 60;
const MAX_SHEETS = 10;

export interface PreviewSheet {
  name: string;
  headers: string[];
  rows: string[][];
  totalRows: number;
  truncated: boolean;
}

export type DocxBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; rows: string[][] };

export type FilePreviewResult =
  | { kind: 'table'; format: 'csv' | 'tsv' | 'xlsx'; name: string; path: string; size: number; sheets: PreviewSheet[] }
  | { kind: 'docx'; format: 'docx'; name: string; path: string; size: number; blocks: DocxBlock[]; truncated: boolean }
  | { kind: 'html'; format: 'html'; name: string; path: string; size: number; title?: string; html: string; truncated: boolean };

export function isPreviewableFile(path: string): boolean {
  return PREVIEWABLE_EXTS.has(extname(path).toLowerCase());
}

/** Decodes common XML entities including numeric character references. */
export function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Inflates one entry, never past `limit` bytes whatever the entry declares. */
function inflateEntry(data: Buffer, limit: number, overLimit: string): Buffer {
  try {
    return inflateRawSync(data, { maxOutputLength: limit });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new Error(overLimit);
    throw error;
  }
}

/** Minimal, safe ZIP reader reading entries via the End of Central Directory record. */
export function readZipEntries(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  // Locate EOCD signature 0x06054b50 scanning backwards from end (within last 64 KiB + 22 bytes)
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 65_557);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a valid ZIP archive');

  const cdCount = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  let pos = cdOffset;
  let total = 0;

  for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    // A declared size that is too big is believed (the entry is skipped); one that is small is not trusted.
    if (name.endsWith('/') || uncompSize > MAX_ZIP_ENTRY_BYTES) continue;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const slice = buf.subarray(dataStart, dataStart + compSize);

    const room = MAX_ZIP_TOTAL_BYTES - total;
    const limit = Math.min(MAX_ZIP_ENTRY_BYTES, room);
    const overLimit = limit < MAX_ZIP_ENTRY_BYTES ? 'Archive exceeds preview safety limit' : 'Archive entry exceeds preview safety limit';
    let data: Buffer;
    if (method === 0) {
      if (slice.length > limit) throw new Error(overLimit);
      data = Buffer.from(slice);
    } else if (method === 8) {
      if (limit < 1) throw new Error(overLimit);
      data = inflateEntry(slice, limit, overLimit);
    } else {
      continue;
    }
    total += data.length;
    entries.set(name, data);
  }
  return entries;
}

/** RFC-4180 compliant CSV / TSV parser. */
export function parseDelimited(text: string, delimiter: ',' | '\t'): PreviewSheet {
  const clean = text.replace(/^\ufeff/, '');
  const allRows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      if (row.length < MAX_COLS) row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      if (row.length < MAX_COLS) row.push(cell);
      cell = '';
      if (row.some((c) => c.length > 0)) allRows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    if (row.length < MAX_COLS) row.push(cell);
    if (row.some((c) => c.length > 0)) allRows.push(row);
  }

  const headers = allRows[0] ?? [];
  const dataRows = allRows.slice(1);
  return {
    name: delimiter === '\t' ? 'TSV' : 'CSV',
    headers,
    rows: dataRows.slice(0, MAX_ROWS),
    totalRows: dataRows.length,
    truncated: dataRows.length > MAX_ROWS,
  };
}

/** Excel column letters ("A" → 0, "Z" → 25, "AA" → 26). */
function colLettersToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Parses an .xlsx workbook buffer into structured sheets without external dependencies. */
export function parseXlsx(buf: Buffer): PreviewSheet[] {
  const zip = readZipEntries(buf);

  // 1. Shared strings table (optional)
  const sharedStrings: string[] = [];
  const sstBuf = zip.get('xl/sharedStrings.xml');
  if (sstBuf) {
    const sstXml = sstBuf.toString('utf8');
    for (const si of sstXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const parts = [...si[1]!.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodeXmlEntities(m[1]!));
      sharedStrings.push(parts.join(''));
    }
  }

  // 2. Map rId -> target path from xl/_rels/workbook.xml.rels
  const rels = new Map<string, string>();
  const relsBuf = zip.get('xl/_rels/workbook.xml.rels');
  if (relsBuf) {
    for (const m of relsBuf.toString('utf8').matchAll(/<Relationship\b([^>]+)\/?>/g)) {
      const attrs = m[1]!;
      const id = /\bId="([^"]+)"/.exec(attrs)?.[1];
      const target = /\bTarget="([^"]+)"/.exec(attrs)?.[1];
      if (id && target) rels.set(id, target.replace(/^\/+/, '').startsWith('xl/') ? target.replace(/^\/+/, '') : `xl/${target.replace(/^\.?\//, '')}`);
    }
  }

  // 3. Discover sheet names & targets from xl/workbook.xml
  const sheetDefs: Array<{ name: string; path: string }> = [];
  const wbBuf = zip.get('xl/workbook.xml');
  if (wbBuf) {
    for (const m of wbBuf.toString('utf8').matchAll(/<sheet\b([^>]+)\/?>/g)) {
      const attrs = m[1]!;
      const name = decodeXmlEntities(/\bname="([^"]+)"/.exec(attrs)?.[1] ?? `Sheet ${sheetDefs.length + 1}`);
      const rId = /\br:id="([^"]+)"/.exec(attrs)?.[1];
      const path = (rId && rels.get(rId)) || `xl/worksheets/sheet${sheetDefs.length + 1}.xml`;
      sheetDefs.push({ name, path });
    }
  }
  if (!sheetDefs.length) {
    for (const k of [...zip.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort()) {
      sheetDefs.push({ name: basename(k, '.xml'), path: k });
    }
  }

  const sheets: PreviewSheet[] = [];
  for (const def of sheetDefs.slice(0, MAX_SHEETS)) {
    const sBuf = zip.get(def.path);
    if (!sBuf) continue;
    const xml = sBuf.toString('utf8');
    const rawRows: string[][] = [];

    for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const rowXml = rowMatch[1]!;
      const cells: string[] = [];
      let fallbackCol = 0;
      for (const cellMatch of rowXml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cellMatch[1]!;
        const body = cellMatch[2]!;
        const ref = /\br="([A-Za-z]+)\d+"/.exec(attrs)?.[1];
        const col = ref ? colLettersToIndex(ref) : fallbackCol;
        fallbackCol = col + 1;
        if (col < 0 || col >= MAX_COLS) continue;

        const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? '';
        let val = '';
        if (type === 's') {
          const idx = Number(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? -1);
          val = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx]! : '';
        } else if (type === 'inlineStr') {
          val = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodeXmlEntities(m[1]!)).join('');
        } else if (type === 'b') {
          val = /<v>1<\/v>/.test(body) ? 'TRUE' : 'FALSE';
        } else {
          val = decodeXmlEntities(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '');
        }
        while (cells.length <= col) cells.push('');
        cells[col] = val;
      }
      if (cells.some((c) => c.length > 0)) rawRows.push(cells);
    }

    const width = rawRows.reduce((m, r) => Math.max(m, r.length), 0);
    const padRow = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? '');
    const headers = rawRows[0] ? padRow(rawRows[0]) : [];
    const dataRows = rawRows.slice(1).map(padRow);
    sheets.push({
      name: def.name,
      headers,
      rows: dataRows.slice(0, MAX_ROWS),
      totalRows: dataRows.length,
      truncated: dataRows.length > MAX_ROWS,
    });
  }
  return sheets;
}

/** Extracts text from a `<w:p>` paragraph node, preserving `<w:tab/>` and `<w:br/>`. */
function extractWordParagraph(pXml: string): string {
  return decodeXmlEntities(
    pXml
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<\/w:r>/g, '')
      .match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)
      ?.map((m) => m.replace(/^<w:t(?:\s[^>]*)?>|<\/w:t>$/g, ''))
      .join('') ?? '',
  ).trim();
}

/** Parses a .docx buffer into headings, paragraphs, and tables without external dependencies. */
export function parseDocx(buf: Buffer): { blocks: DocxBlock[]; truncated: boolean } {
  const zip = readZipEntries(buf);
  const docBuf = zip.get('word/document.xml');
  if (!docBuf) throw new Error('DOCX is missing word/document.xml');
  const xml = docBuf.toString('utf8');
  const bodyMatch = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/.exec(xml);
  const body = bodyMatch ? bodyMatch[1]! : xml;

  const blocks: DocxBlock[] = [];
  let truncated = false;
  const MAX_BLOCKS = 400;

  // Tokenize top-level tables and paragraphs in document order
  const tokenRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  for (const m of body.matchAll(tokenRe)) {
    if (blocks.length >= MAX_BLOCKS) {
      truncated = true;
      break;
    }
    const chunk = m[0];
    if (chunk.startsWith('<w:tbl')) {
      const rows: string[][] = [];
      for (const tr of chunk.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)) {
        const cells: string[] = [];
        for (const tc of tr[1]!.matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)) {
          const ps = [...tc[1]!.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((p) => extractWordParagraph(p[1]!)).filter(Boolean);
          cells.push(ps.join('\n'));
        }
        if (cells.length) rows.push(cells);
      }
      if (rows.length) blocks.push({ kind: 'table', rows });
    } else {
      const text = extractWordParagraph(chunk);
      if (!text) continue;
      const style = /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(chunk)?.[1] ?? '';
      const hMatch = /^(?:Heading|标题|Titre|Überschrift)\s*(\d)$/i.exec(style);
      if (hMatch) blocks.push({ kind: 'heading', level: Math.min(6, Math.max(1, Number(hMatch[1]))), text });
      else if (/^Title$/i.test(style)) blocks.push({ kind: 'heading', level: 1, text });
      else blocks.push({ kind: 'paragraph', text });
    }
  }
  return { blocks, truncated };
}

/** Reads and parses a local previewable document (.xlsx/.csv/.tsv/.docx/.html/.htm). */
export async function previewLocalFile(path: string): Promise<FilePreviewResult> {
  // The path comes from a page or a conversation: a network share or a device is never opened
  // (on Windows that alone sends the user's sign-in to the host), and neither is a relative one.
  if (isNetworkOrDevicePath(path)) throw new Error('Files on network shares and devices are not previewed');
  if (!isLocalAbsolutePath(path)) throw new Error('path must be absolute');
  const ext = extname(path).toLowerCase();
  if (!PREVIEWABLE_EXTS.has(ext)) throw new Error(`Unsupported preview format: ${ext || '(none)'}`);
  const st = await stat(path);
  if (!st.isFile()) throw new Error('Target is not a file');
  if (st.size > MAX_FILE_BYTES) throw new Error(`File exceeds ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB preview limit`);

  const name = basename(path);
  if (ext === '.csv' || ext === '.tsv') {
    const text = await readFile(path, 'utf8');
    return { kind: 'table', format: ext === '.tsv' ? 'tsv' : 'csv', name, path, size: st.size, sheets: [parseDelimited(text, ext === '.tsv' ? '\t' : ',')] };
  }
  if (ext === '.xlsx') {
    const buf = await readFile(path);
    return { kind: 'table', format: 'xlsx', name, path, size: st.size, sheets: parseXlsx(buf) };
  }
  if (ext === '.docx') {
    const buf = await readFile(path);
    const { blocks, truncated } = parseDocx(buf);
    return { kind: 'docx', format: 'docx', name, path, size: st.size, blocks, truncated };
  }
  // .html / .htm
  const raw = await readFile(path, 'utf8');
  const truncated = raw.length > MAX_HTML_BYTES;
  const html = truncated ? raw.slice(0, MAX_HTML_BYTES) : raw;
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim();
  return { kind: 'html', format: 'html', name, path, size: st.size, ...(title ? { title: decodeXmlEntities(title) } : {}), html, truncated };
}
