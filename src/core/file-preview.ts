import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';
import { isLocalAbsolutePath, isNetworkOrDevicePath } from '../platform/local-path.js';

/**
 * 100% offline, zero-dependency previewer for Office documents (.xlsx, .csv, .tsv, .docx)
 * and local HTML (.html, .htm).
 *
 * Uses only Node's built-in `zlib.inflateRaw` with a strict ZIP Central Directory reader that
 * inflates only the entries a preview reads, off the service's main thread (capped per entry and
 * in total by the bytes it actually inflates, so a zip bomb that declares small sizes is stopped
 * too). Never executes embedded macros or JS.
 */

const inflateRawAsync = promisify(inflateRaw);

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
  if (!text.includes('&')) return text;
  const named: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
  return text.replace(/&(lt|gt|quot|apos|amp|#x[\da-fA-F]+|#\d+);/g, (_, entity: string) => {
    if (entity[0] !== '#') return named[entity]!;
    const cp = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) || !cp ? '\uFFFD' : String.fromCodePoint(cp);
  });
}

/** Inflates one entry in zlib's thread pool, never past `limit` bytes whatever the entry declares. */
async function inflateEntry(data: Buffer, limit: number, overLimit: string): Promise<Buffer> {
  try {
    return await inflateRawAsync(data, { maxOutputLength: limit });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new Error(overLimit);
    throw error;
  }
}

interface ZipEntry {
  method: number;
  dataStart: number;
  compSize: number;
}

/** A ZIP archive whose entries are inflated one by one, only when a preview reads them. */
export interface ZipArchive {
  /** The entries that can be read, in central directory order (folders and oversized entries left out). */
  readonly names: readonly string[];
  /**
   * One entry's bytes, or undefined when the archive has no readable entry of that name. Every read
   * counts against the archive's budget, a second read of the same entry too.
   */
  read(name: string): Promise<Buffer | undefined>;
}

/** Minimal, safe ZIP reader reading entries via the End of Central Directory record. */
export function openZip(buf: Buffer): ZipArchive {
  const entries = new Map<string, ZipEntry>();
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
    if (method !== 0 && method !== 8) continue;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    // A name listed twice: the last entry is the one read.
    entries.set(name, { method, dataStart: localOffset + 30 + localNameLen + localExtraLen, compSize });
  }

  // Bytes inflated so far, plus the most a read still running may add: reads made at the same
  // time cannot pass the budget together either.
  let used = 0;
  return {
    names: [...entries.keys()],
    async read(name) {
      const entry = entries.get(name);
      if (!entry) return undefined;
      const slice = buf.subarray(entry.dataStart, entry.dataStart + entry.compSize);
      const limit = Math.min(MAX_ZIP_ENTRY_BYTES, MAX_ZIP_TOTAL_BYTES - used);
      const overLimit = limit < MAX_ZIP_ENTRY_BYTES ? 'Archive exceeds preview safety limit' : 'Archive entry exceeds preview safety limit';
      if (entry.method === 0) {
        if (slice.length > limit) throw new Error(overLimit);
        used += slice.length;
        return Buffer.from(slice);
      }
      if (limit < 1) throw new Error(overLimit);
      used += limit;
      let data: Buffer;
      try {
        data = await inflateEntry(slice, limit, overLimit);
      } finally {
        used -= limit;
      }
      used += data.length;
      return data;
    },
  };
}

/** One entry as text, or undefined when the archive does not have it. */
async function readText(zip: ZipArchive, name: string): Promise<string | undefined> {
  return (await zip.read(name))?.toString('utf8');
}

/** RFC-4180 compliant CSV / TSV parser. */
export function parseDelimited(text: string, delimiter: ',' | '\t'): PreviewSheet {
  const clean = text.replace(/^\ufeff/, '');
  // The header and the rows shown are kept; the rest are only counted.
  const kept: string[][] = [];
  let count = 0;
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let clipped = false;
  let nonempty = false;
  const endCell = () => {
    if (cell) nonempty = true;
    if (row.length < MAX_COLS) row.push(cell);
    else clipped = true;
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (nonempty) {
      count++;
      if (kept.length <= MAX_ROWS) kept.push(row);
    }
    nonempty = false;
    row = [];
  };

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
      endCell();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      endRow();
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) endRow();

  const totalRows = Math.max(0, count - 1);
  return {
    name: delimiter === '\t' ? 'TSV' : 'CSV',
    headers: kept[0] ?? [],
    rows: kept.slice(1),
    totalRows,
    truncated: clipped || totalRows > MAX_ROWS,
  };
}

/** Excel column letters ("A" → 0, "Z" → 25, "AA" → 26). */
function colLettersToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Excel rich text may include pronunciation guides that are not part of the displayed value. */
function excelText(xml: string): string {
  const text = xml.replace(/<rPh\b[^>]*?(?:\/>|>[\s\S]*?<\/rPh>)/g, '');
  return Array.from(text.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g), (m) => decodeXmlEntities(m[1] ?? '')).join('');
}

/** One worksheet's rows: the header and the rows shown are kept, the rest only counted. */
function parseSheet(xml: string, sharedStrings: readonly string[]): Omit<PreviewSheet, 'name'> {
  const kept: string[][] = [];
  let count = 0;
  let width = 0;
  let clipped = false;

  for (const rowMatch of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowXml = rowMatch[1];
    if (!rowXml) continue;
    const cells: string[] = [];
    let fallbackCol = 0;
    let nonempty = false;
    // A styled but empty <c .../> still occupies a column. It must not take the next cell's body.
    for (const cellMatch of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1]!;
      const body = cellMatch[2] ?? '';
      const ref = /\br="([A-Za-z]+)\d+"/.exec(attrs)?.[1];
      const col = ref ? colLettersToIndex(ref) : fallbackCol;
      fallbackCol = col + 1;
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? '';
      const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '';
      let val = '';
      if (type === 's') {
        const idx = raw.trim() ? Number(raw) : -1;
        val = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx]! : '';
      } else if (type === 'inlineStr') {
        val = excelText(body);
      } else if (type === 'b') {
        val = raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : '';
      } else {
        val = decodeXmlEntities(raw);
      }
      if (val) nonempty = true;
      if (col < 0 || col >= MAX_COLS) {
        if (val) clipped = true;
        continue;
      }
      while (cells.length <= col) cells.push('');
      cells[col] = val;
    }
    if (!nonempty) continue;
    count++;
    // Every row counts for the width, so the columns shown do not depend on where the cut falls.
    width = Math.max(width, cells.length);
    if (kept.length <= MAX_ROWS) kept.push(cells);
  }

  const padRow = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? '');
  const totalRows = Math.max(0, count - 1);
  return {
    headers: kept[0] ? padRow(kept[0]) : [],
    rows: kept.slice(1).map(padRow),
    totalRows,
    truncated: clipped || totalRows > MAX_ROWS,
  };
}

/** Parses an .xlsx workbook buffer into structured sheets without external dependencies. */
export async function parseXlsx(buf: Buffer): Promise<PreviewSheet[]> {
  const zip = openZip(buf);

  // 1. Shared strings table (optional)
  const sharedStrings: string[] = [];
  const sstXml = await readText(zip, 'xl/sharedStrings.xml');
  if (sstXml !== undefined) {
    for (const si of sstXml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) sharedStrings.push(excelText(si[1] ?? ''));
  }

  // 2. Map rId -> target path from xl/_rels/workbook.xml.rels
  const rels = new Map<string, string>();
  const relsXml = await readText(zip, 'xl/_rels/workbook.xml.rels');
  if (relsXml !== undefined) {
    for (const m of relsXml.matchAll(/<Relationship\b([^>]+)\/?>/g)) {
      const attrs = m[1]!;
      const id = /\bId="([^"]+)"/.exec(attrs)?.[1];
      const target = /\bTarget="([^"]+)"/.exec(attrs)?.[1];
      if (id && target) rels.set(id, target.replace(/^\/+/, '').startsWith('xl/') ? target.replace(/^\/+/, '') : `xl/${target.replace(/^\.?\//, '')}`);
    }
  }

  // 3. Discover sheet names & targets from xl/workbook.xml
  const sheetDefs: Array<{ name: string; path: string }> = [];
  const wbXml = await readText(zip, 'xl/workbook.xml');
  if (wbXml !== undefined) {
    for (const m of wbXml.matchAll(/<sheet\b([^>]+)\/?>/g)) {
      const attrs = m[1]!;
      const name = decodeXmlEntities(/\bname="([^"]+)"/.exec(attrs)?.[1] ?? `Sheet ${sheetDefs.length + 1}`);
      const rId = /\br:id="([^"]+)"/.exec(attrs)?.[1];
      const path = (rId && rels.get(rId)) || `xl/worksheets/sheet${sheetDefs.length + 1}.xml`;
      sheetDefs.push({ name, path });
    }
  }
  if (!sheetDefs.length) {
    for (const k of zip.names.filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort()) {
      sheetDefs.push({ name: basename(k, '.xml'), path: k });
    }
  }

  // Read one at a time, each released once parsed; a worksheet several sheets point at is read once.
  const parsed = new Map<string, Omit<PreviewSheet, 'name'> | null>();
  const sheets: PreviewSheet[] = [];
  for (const def of sheetDefs.slice(0, MAX_SHEETS)) {
    let sheet = parsed.get(def.path);
    if (sheet === undefined) {
      const xml = await readText(zip, def.path);
      sheet = xml === undefined ? null : parseSheet(xml, sharedStrings);
      parsed.set(def.path, sheet);
    }
    if (sheet) sheets.push({ name: def.name, ...sheet });
  }
  return sheets;
}

/** Extracts text from a `<w:p>` paragraph node, preserving `<w:tab/>` and `<w:br/>`. */
function extractWordParagraph(pXml: string): string {
  let text = '';
  for (const m of pXml.matchAll(/<w:t\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:t>)|<w:(tab|br|cr)\b[^>]*\/>/g)) {
    if (m[2]) text += m[2] === 'tab' ? '\t' : '\n';
    else text += decodeXmlEntities(m[1] ?? '');
  }
  return text.trim();
}

/** Parses a .docx buffer into headings, paragraphs, and tables without external dependencies. */
export async function parseDocx(buf: Buffer): Promise<{ blocks: DocxBlock[]; truncated: boolean }> {
  // Only the document's text: images and everything else in the archive are never inflated.
  const xml = await readText(openZip(buf), 'word/document.xml');
  if (xml === undefined) throw new Error('DOCX is missing word/document.xml');
  const bodyMatch = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/.exec(xml);
  const body = bodyMatch ? bodyMatch[1]! : xml;

  const blocks: DocxBlock[] = [];
  let truncated = false;
  const MAX_BLOCKS = 400;

  // Tokenize top-level tables and paragraphs in document order
  const tokenRe = /<w:tbl\b[^>]*?(?:\/>|>[\s\S]*?<\/w:tbl>)|<w:p\b[^>]*?(?:\/>|>[\s\S]*?<\/w:p>)/g;
  for (const m of body.matchAll(tokenRe)) {
    if (blocks.length >= MAX_BLOCKS) {
      truncated = true;
      break;
    }
    const chunk = m[0];
    if (chunk.startsWith('<w:tbl')) {
      const rows: string[][] = [];
      for (const tr of chunk.matchAll(/<w:tr\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:tr>)/g)) {
        if (!tr[1]) continue;
        if (rows.length >= MAX_ROWS) {
          truncated = true;
          break;
        }
        const cells: string[] = [];
        for (const tc of tr[1].matchAll(/<w:tc\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:tc>)/g)) {
          if (cells.length >= MAX_COLS) {
            truncated = true;
            break;
          }
          const ps = Array.from((tc[1] ?? '').matchAll(/<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g), (p) => extractWordParagraph(p[1] ?? '')).filter(Boolean);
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
    return { kind: 'table', format: 'xlsx', name, path, size: st.size, sheets: await parseXlsx(buf) };
  }
  if (ext === '.docx') {
    const buf = await readFile(path);
    const { blocks, truncated } = await parseDocx(buf);
    return { kind: 'docx', format: 'docx', name, path, size: st.size, blocks, truncated };
  }
  // .html / .htm
  const raw = await readFile(path);
  const truncated = raw.length > MAX_HTML_BYTES;
  // Leave an incomplete UTF-8 sequence at the cut in the decoder, out of the preview.
  const html = new TextDecoder().decode(raw.subarray(0, MAX_HTML_BYTES), { stream: truncated });
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim();
  return { kind: 'html', format: 'html', name, path, size: st.size, ...(title ? { title: decodeXmlEntities(title) } : {}), html, truncated };
}
