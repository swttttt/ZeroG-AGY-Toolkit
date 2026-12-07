import { open, readdir, stat, type FileHandle } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { FontFamilyInfo, FontsResponse } from '../shared/api.js';

/**
 * The fonts installed on this computer, read from the font files' own headers (name, OS/2,
 * post and fvar tables): only a few hundred bytes of each file, never the glyphs. Nothing
 * leaves the machine; the list feeds the font picker in Settings.
 */

const FONT_FILE = /\.(ttf|otf|ttc|otc)$/i;
const MAX_FILES = 6000;
const MAX_DEPTH = 6;
const MAX_FACES_PER_FILE = 64;
const PARALLEL = 12;

/** Where each system keeps its fonts: the shared folders first, then the user's own. */
export async function fontRoots(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir()): Promise<string[]> {
  if (platform === 'win32') {
    const win = env.WINDIR || env.SystemRoot || 'C:\\Windows';
    const roots = [join(win, 'Fonts')];
    if (env.LOCALAPPDATA) roots.push(join(env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
    return roots;
  }
  if (platform === 'darwin') {
    const roots = ['/System/Library/Fonts', '/Library/Fonts', join(home, 'Library', 'Fonts')];
    // Fonts macOS downloads on demand (PingFang and others on recent versions) live among the system assets.
    const assets = '/System/Library/AssetsV2';
    const names = await readdir(assets).catch(() => [] as string[]);
    for (const n of names) if (n.startsWith('com_apple_MobileAsset_Font')) roots.push(join(assets, n));
    return roots;
  }
  return ['/usr/share/fonts', '/usr/local/share/fonts', join(home, '.local', 'share', 'fonts'), join(home, '.fonts')];
}

async function walk(dir: string, depth: number, out: string[]): Promise<void> {
  if (out.length >= MAX_FILES) return;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    const p = join(dir, e.name);
    if (e.isFile() && FONT_FILE.test(e.name)) out.push(p);
    // Links to folders are not followed: a loop would never end.
    else if (e.isDirectory() && depth < MAX_DEPTH) await walk(p, depth + 1, out);
  }
}

async function readAt(fh: FileHandle, position: number, length: number): Promise<Buffer> {
  if (length <= 0) return Buffer.alloc(0);
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, position);
  return bytesRead === length ? buf : buf.subarray(0, bytesRead);
}

/** One face of a font file, as far as the picker needs it. */
export interface FontFace {
  family: string;
  local: Record<string, string>;
  weight: number;
  italic: boolean;
  mono: boolean;
  cjk: boolean;
  symbol: boolean;
  variable?: [number, number];
  /**
   * Names the system lists this face under instead of its family: a variable font with an optical-size
   * axis appears once per size ("Segoe UI Variable Text", "… Display"), and CSS finds only those.
   */
  aliases?: string[];
}

/** Windows language ids of the names worth showing, by the language they are for. */
const LCID: Record<number, string> = {
  0x0804: 'zh-CN',
  0x1004: 'zh-CN',
  0x0404: 'zh-TW',
  0x0c04: 'zh-TW',
  0x1404: 'zh-TW',
  0x0411: 'ja',
  0x0412: 'ko',
  0x0419: 'ru',
  0x0407: 'de',
  0x040c: 'fr',
  0x040a: 'es',
  0x0c0a: 'es',
  0x0416: 'pt-BR',
  0x0410: 'it',
  0x042a: 'vi',
  0x041f: 'tr',
  0x0415: 'pl',
  0x0405: 'cs',
  0x0401: 'ar',
  0x0421: 'id',
  0x041e: 'th',
};

interface Names {
  family?: string;
  local: Record<string, string>;
  subfamily?: string;
  /** Only symbol-encoded names: a dingbat or symbol font. */
  symbol: boolean;
  /** English names with font-specific ids (256 and up), such as the named instances of a variable font. */
  byId: Record<number, string>;
}

/** Family names from the name table: the typographic family (16) over the legacy one (1), English first. */
export function readNames(b: Buffer): Names {
  const out: Names = { local: {}, symbol: false, byId: {} };
  if (b.length < 6) return out;
  const count = b.readUInt16BE(2);
  const strings = b.readUInt16BE(4);
  const english: Record<number, { score: number; text: string }> = {};
  const local: Record<number, Record<string, string>> = { 1: {}, 16: {} };
  let symbolOnly = true;
  let any = false;
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    if (r + 12 > b.length) break;
    const platform = b.readUInt16BE(r);
    const encoding = b.readUInt16BE(r + 2);
    const language = b.readUInt16BE(r + 4);
    const id = b.readUInt16BE(r + 6);
    const length = b.readUInt16BE(r + 8);
    const start = strings + b.readUInt16BE(r + 10);
    if (id !== 1 && id !== 2 && id !== 16 && id !== 17 && id < 256) continue;
    if (start + length > b.length || length === 0) continue;
    let text: string;
    let score: number;
    let lang: string | undefined;
    if (platform === 3 || platform === 0) {
      if (platform === 3) {
        any = true;
        if (encoding !== 0) symbolOnly = false;
      }
      text = utf16be(b.subarray(start, start + length));
      score = platform === 3 && language === 0x0409 ? 3 : platform === 0 ? 1 : 0;
      if (platform === 3 && language !== 0x0409) lang = LCID[language];
    } else if (platform === 1 && encoding === 0 && language === 0) {
      // Mac Roman, English: every family name worth matching is ASCII here.
      text = b.toString('latin1', start, start + length);
      score = 2;
    } else continue;
    text = text.replace(/\0/g, '').trim();
    if (!text) continue;
    if (lang) {
      if (id === 1 || id === 16) local[id]![lang] ??= text;
      continue;
    }
    if (id >= 256) {
      if (score > 0) out.byId[id] ??= text;
      continue;
    }
    if (score === 0) continue;
    if (!english[id] || english[id]!.score < score) english[id] = { score, text };
  }
  out.symbol = any && symbolOnly;
  out.family = english[16]?.text ?? english[1]?.text ?? Object.values(local[16]!)[0] ?? Object.values(local[1]!)[0];
  out.subfamily = english[17]?.text ?? english[2]?.text;
  // Local names of the same kind as the family. A legacy local name ("微软雅黑 Light") stands in for a
  // typographic one only on the face whose legacy and typographic names agree (the regular face).
  const typographic = !!english[16];
  const names = typographic ? { ...(english[1]?.text === english[16]!.text ? local[1] : {}), ...local[16] } : { ...local[16], ...local[1] };
  for (const [lang, text] of Object.entries(names)) if (text !== out.family) out.local[lang] = text;
  return out;
}

function utf16be(b: Buffer): string {
  const s = Buffer.from(b);
  if (s.length % 2) return '';
  s.swap16();
  return s.toString('utf16le');
}

/** Weight and slope words of an instance name; what is left names its optical size ("Display"). */
const STYLE_WORDS = /\b(thin|hairline|(extra|ultra)[ -]?light|(semi|demi)[ -]?light|light|book|regular|normal|medium|(semi|demi)[ -]?bold|(extra|ultra)[ -]?bold|bold|black|heavy|italic|oblique)\b/gi;

const SFNT = new Set([0x00010000, 0x4f54544f /* OTTO */, 0x74727565 /* true */]);

async function readFace(fh: FileHandle, at: number, size: number): Promise<FontFace | null> {
  const head = await readAt(fh, at, 12);
  if (head.length < 12 || !SFNT.has(head.readUInt32BE(0))) return null;
  const n = head.readUInt16BE(4);
  if (n === 0 || n > 256) return null;
  const dir = await readAt(fh, at + 12, n * 16);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i + 16 <= dir.length; i += 16) tables.set(dir.toString('latin1', i, i + 4), { offset: dir.readUInt32BE(i + 8), length: dir.readUInt32BE(i + 12) });
  const table = async (tag: string, max: number) => {
    const t = tables.get(tag);
    if (!t || t.offset >= size) return null;
    return readAt(fh, t.offset, Math.min(t.length, max, size - t.offset));
  };
  const nameTable = await table('name', 1 << 20);
  if (!nameTable) return null;
  const names = readNames(nameTable);
  // A name starting with a dot is hidden from apps (macOS system UI faces).
  if (!names.family || names.family.startsWith('.')) return null;
  const os2 = await table('OS/2', 96);
  const post = await table('post', 16);
  const fvar = tables.has('fvar') ? await table('fvar', 1 << 16) : null;

  let weight = 400;
  let italic = /\b(italic|oblique)\b/i.test(names.subfamily ?? '');
  let cjk = false;
  let symbol = names.symbol;
  let panoseMono = false;
  if (os2 && os2.length >= 64) {
    const w = os2.readUInt16BE(4);
    // Some old fonts store 1–9 instead of 100–900.
    weight = w >= 1 && w <= 9 ? w * 100 : Math.min(1000, Math.max(1, w || 400));
    const sel = os2.readUInt16BE(62);
    if (sel & 0x0001 || sel & 0x0200) italic = true;
    const panose = os2.subarray(32, 42);
    panoseMono = panose[0] === 2 && panose[3] === 9;
    if (panose[0] === 5) symbol = true;
    const range2 = os2.readUInt32BE(46);
    // CJK Unified Ideographs, Hiragana or Hangul syllables among the covered Unicode ranges.
    cjk = !!(range2 & (1 << 27)) || !!(range2 & (1 << 17)) || !!(range2 & (1 << 24));
    if (os2.readUInt16BE(0) >= 1 && os2.length >= 82) {
      const pages = os2.readUInt32BE(78);
      // Japanese, Chinese (simplified, traditional) and Korean code pages.
      if (pages & 0x003e0000) cjk = true;
      // Symbol character set without Latin 1.
      if (pages & 0x80000000 && !(pages & 1)) symbol = true;
    }
  }
  const mono = (post && post.length >= 16 ? post.readUInt32BE(12) !== 0 : false) || panoseMono;

  let variable: [number, number] | undefined;
  const aliases = new Set<string>();
  if (fvar && fvar.length >= 16) {
    const axes = fvar.readUInt16BE(4);
    const count = fvar.readUInt16BE(8);
    const sizeOf = fvar.readUInt16BE(10);
    let splits = false;
    for (let i = 0; i < count; i++) {
      const a = axes + i * sizeOf;
      if (a + 16 > fvar.length) break;
      const tag = fvar.toString('latin1', a, a + 4);
      // Weight, width and slant stay inside one family; any other axis (optical size) splits it.
      if (!['wght', 'wdth', 'slnt', 'ital'].includes(tag)) splits = true;
      if (tag !== 'wght') continue;
      const min = Math.round(fvar.readInt32BE(a + 4) / 65536);
      const max = Math.round(fvar.readInt32BE(a + 12) / 65536);
      if (min >= 1 && max <= 1000 && min < max) variable = [min, max];
    }
    if (splits) {
      const instances = fvar.readUInt16BE(12);
      const instanceSize = fvar.readUInt16BE(14);
      const first = axes + count * sizeOf;
      for (let i = 0; i < instances && i < 512; i++) {
        const at = first + i * instanceSize;
        if (at + 2 > fvar.length) break;
        const rest = (names.byId[fvar.readUInt16BE(at)] ?? '').replace(STYLE_WORDS, ' ').replace(/\s+/g, ' ').trim();
        if (rest) aliases.add(`${names.family} ${rest}`);
      }
    }
  }
  return {
    family: names.family,
    local: names.local,
    weight,
    italic,
    mono,
    cjk,
    symbol,
    ...(variable ? { variable } : {}),
    ...(aliases.size ? { aliases: [...aliases] } : {}),
  };
}

/** Every face in a font file; a collection (.ttc) holds several. A file that is not a font gives none. */
export async function readFontFile(path: string): Promise<FontFace[]> {
  const fh = await open(path, 'r');
  try {
    const size = (await fh.stat()).size;
    const head = await readAt(fh, 0, 12);
    if (head.length < 12) return [];
    let starts = [0];
    if (head.toString('latin1', 0, 4) === 'ttcf') {
      const n = Math.min(head.readUInt32BE(8), MAX_FACES_PER_FILE);
      const list = await readAt(fh, 12, n * 4);
      starts = [];
      for (let i = 0; i + 4 <= list.length; i += 4) starts.push(list.readUInt32BE(i));
    }
    const faces: FontFace[] = [];
    for (const at of starts) {
      if (at >= size) continue;
      const face = await readFace(fh, at, size);
      if (face) faces.push(face);
    }
    return faces;
  } finally {
    await fh.close();
  }
}

const STANDARD_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];

/** Faces grouped into the families CSS names; symbol fonts are left out, since no one sets text in them. */
export function groupFaces(faces: readonly FontFace[]): FontFamilyInfo[] {
  const byKey = new Map<string, FontFace[]>();
  const named = faces.flatMap((f) => [f, ...(f.aliases ?? []).map((family) => ({ ...f, family, local: {}, aliases: undefined }))]);
  for (const f of named) {
    const key = f.family.toLowerCase();
    const list = byKey.get(key);
    if (list) list.push(f);
    else byKey.set(key, [f]);
  }
  const out: FontFamilyInfo[] = [];
  for (const list of byKey.values()) {
    if (list.every((f) => f.symbol)) continue;
    const upright = list.filter((f) => !f.italic);
    const base = upright.length ? upright : list;
    const weights = new Set(base.map((f) => f.weight));
    let variable: [number, number] | undefined;
    for (const f of list) {
      if (!f.variable) continue;
      variable = variable ? [Math.min(variable[0], f.variable[0]), Math.max(variable[1], f.variable[1])] : f.variable;
    }
    if (variable) for (const w of STANDARD_WEIGHTS) if (w >= variable[0] && w <= variable[1]) weights.add(w);
    const first = base.find((f) => f.weight === 400) ?? base[0]!;
    const local: Record<string, string> = {};
    for (const f of [first, ...list]) for (const [lang, name] of Object.entries(f.local)) local[lang] ??= name;
    out.push({
      family: first.family,
      ...(Object.keys(local).length ? { local } : {}),
      mono: base.every((f) => f.mono),
      cjk: list.some((f) => f.cjk),
      weights: [...weights].sort((a, b) => a - b),
      ...(variable ? { variable } : {}),
      italic: list.some((f) => f.italic),
    });
  }
  return out.sort((a, b) => a.family.localeCompare(b.family, 'en', { sensitivity: 'base' }));
}

/** Reads every font under the roots. Unreadable files are counted, not fatal. */
export async function scanFonts(roots: readonly string[]): Promise<{ fonts: FontFamilyInfo[]; files: number; skipped: number }> {
  const files: string[] = [];
  for (const r of roots) await walk(r, 0, files);
  const faces: FontFace[] = [];
  let skipped = 0;
  let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const path = files[next++]!;
      try {
        const got = await readFontFile(path);
        if (got.length) faces.push(...got);
        else skipped++;
      } catch {
        skipped++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, files.length) }, worker));
  return { fonts: groupFaces(faces), files: files.length, skipped };
}

/**
 * The scan, kept until a font folder changes (installing or removing a font changes the
 * folder's time). A rescan takes well under a second on a typical system.
 */
export class FontCatalog {
  private cached: { sig: string; result: FontsResponse } | null = null;
  private running: Promise<FontsResponse> | null = null;

  constructor(
    private readonly roots: () => Promise<string[]> = () => fontRoots(),
    private readonly platform: string = process.platform,
  ) {}

  async list(refresh = false): Promise<{ result: FontsResponse; fresh: boolean }> {
    const roots = await this.roots();
    const sig = await signature(roots);
    if (!refresh && this.cached && this.cached.sig === sig) return { result: this.cached.result, fresh: false };
    this.running ??= (async () => {
      const t0 = performance.now();
      const scan = await scanFonts(roots);
      const result: FontsResponse = { ...scan, ms: Math.round(performance.now() - t0), platform: this.platform, scannedAt: new Date().toISOString() };
      this.cached = { sig, result };
      return result;
    })().finally(() => {
      this.running = null;
    });
    return { result: await this.running, fresh: true };
  }
}

async function signature(roots: readonly string[]): Promise<string> {
  const parts = await Promise.all(roots.map(async (r) => `${r}:${(await stat(r).catch(() => null))?.mtimeMs ?? 0}`));
  return parts.join('|');
}
