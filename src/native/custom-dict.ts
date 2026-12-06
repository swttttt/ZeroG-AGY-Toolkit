import { watch, type FSWatcher } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { LOCALES, type CustomDictionaryError, type CustomDictionaryInfo, type CustomDictionaryIssue, type Locale } from '../shared/api.js';
import type { Logger } from '../server/logger.js';
import { writeFileAtomic } from '../server/store/atomic.js';
import type { Dictionary, Scope } from './runtime.js';

/**
 * The user's own additions to the Antigravity UI translation: `custom-i18n.json`
 * in ZeroG's data folder, one object per ZeroG language, English text → translation.
 * Its entries win over the built-in tables and also cover languages ZeroG has no
 * table for. The file is re-read whenever it changes; a broken save keeps the last
 * good version in use and says where the mistake is.
 */
export const CUSTOM_DICT_FILE = 'custom-i18n.json';
export const CUSTOM_DICT_LIMITS = { bytes: 4 * 1024 * 1024, entries: 20_000, key: 400, value: 800, issues: 8 } as const;

const SCOPES: readonly Scope[] = ['menu', 'control'];
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const isLocale = (k: string): k is Locale => (LOCALES as readonly string[]).includes(k);
/** Keys that are notes to the reader: "//", "// anything", "$schema", "_comment". */
const isNote = (k: string) => k.startsWith('//') || k.startsWith('$') || k.startsWith('_');

export interface ParsedDictionary {
  dicts: Partial<Record<Locale, Dictionary>>;
  /** Source texts listed with an empty translation: still to fill in. */
  blanks: Partial<Record<Locale, string[]>>;
  issues: CustomDictionaryIssue[];
  /** Entries left out for being malformed. */
  skipped: number;
}

export class DictionaryParseError extends Error {
  constructor(
    readonly detail: CustomDictionaryError,
  ) {
    super(detail.message);
  }
}

/** Line and column (1-based) of a character offset. */
function lineCol(text: string, pos: number): { line: number; column: number } {
  const before = text.slice(0, Math.max(0, Math.min(pos, text.length)));
  const lines = before.split('\n');
  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}

/** JSON.parse with the place of a syntax error, as V8 reports it in either of its two styles. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    const message = (error as Error).message;
    const lc = /\(line (\d+) column (\d+)\)/.exec(message);
    const pos = /at position (\d+)/.exec(message);
    const where = lc ? { line: Number(lc[1]), column: Number(lc[2]) } : pos ? lineCol(text, Number(pos[1])) : text.trim() ? lineCol(text, text.length) : {};
    throw new DictionaryParseError({ code: 'syntax', message: message.replace(/\s*\(line \d+ column \d+\)/, ''), ...where });
  }
}

/** Reads and checks the dictionary text. Throws DictionaryParseError when the file as a whole is unusable. */
export function parseCustomDictionary(raw: string): ParsedDictionary {
  const text = raw.replace(/^﻿/, '');
  const out: ParsedDictionary = { dicts: {}, blanks: {}, issues: [], skipped: 0 };
  if (!text.trim()) return out;
  const root = parseJson(text);
  if (!root || typeof root !== 'object' || Array.isArray(root)) throw new DictionaryParseError({ code: 'not_object', message: 'The file must be one JSON object keyed by language' });
  const issue = (i: CustomDictionaryIssue) => {
    if (out.issues.length < CUSTOM_DICT_LIMITS.issues) out.issues.push(i);
  };
  const short = (s: string) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);

  for (const [lang, table] of Object.entries(root as Record<string, unknown>)) {
    if (isNote(lang)) continue;
    if (!isLocale(lang)) {
      issue({ code: 'unknown_lang', lang: short(lang) });
      continue;
    }
    if (!table || typeof table !== 'object' || Array.isArray(table)) {
      issue({ code: 'not_object', lang });
      continue;
    }
    const dict: Dictionary = {};
    const blanks: string[] = [];
    let count = 0;
    for (const [source, value] of Object.entries(table as Record<string, unknown>)) {
      if (isNote(source)) continue;
      const key = norm(source);
      const bad = (code: CustomDictionaryIssue['code']) => {
        out.skipped++;
        issue({ code, lang, key: short(key || source) });
      };
      if (!key) {
        bad('empty_key');
        continue;
      }
      if (key.length > CUSTOM_DICT_LIMITS.key) {
        bad('too_long');
        continue;
      }
      let text: unknown = value;
      let scope: Scope | null = null;
      if (Array.isArray(value)) {
        [text] = value;
        const s = value[1];
        if (value.length !== 2 || typeof s !== 'string' || !(SCOPES as readonly string[]).includes(s)) {
          bad('bad_scope');
          continue;
        }
        scope = s as Scope;
      }
      if (typeof text !== 'string') {
        bad('bad_value');
        continue;
      }
      if (!text.trim()) {
        blanks.push(key);
        continue;
      }
      if (text.length > CUSTOM_DICT_LIMITS.value) {
        bad('too_long');
        continue;
      }
      if (count >= CUSTOM_DICT_LIMITS.entries) {
        bad('too_many');
        continue;
      }
      dict[key] = scope ? [text, scope] : text;
      count++;
    }
    if (count) out.dicts[lang] = dict;
    if (blanks.length) out.blanks[lang] = blanks;
  }
  return out;
}

const EMPTY: ParsedDictionary = { dicts: {}, blanks: {}, issues: [], skipped: 0 };
const DEBOUNCE_MS = 150;
const POLL_MS = 5000;

export class CustomDictionary {
  readonly path: string;
  /** Goes up each time the entries in use change. */
  revision = 0;
  private parsed: ParsedDictionary = EMPTY;
  private exists = false;
  private seen = '';
  private error: CustomDictionaryError | null = null;
  private loadedAt: string | null = null;
  private watcher: FSWatcher | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private loading: Promise<boolean> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    readonly dir: string,
    private readonly log?: Logger,
  ) {
    this.path = join(dir, CUSTOM_DICT_FILE);
  }

  /** Reads the file now and then whenever it changes. */
  async start(): Promise<void> {
    await this.load();
    try {
      // The folder, not the file: editors save by replacing it, and it may not exist yet.
      this.watcher = watch(this.dir, { persistent: false }, (_event, name) => {
        if (!name || String(name) === CUSTOM_DICT_FILE) this.kick();
      });
      this.watcher.on('error', () => this.closeWatcher());
    } catch {
      this.watcher = null;
    }
    // A watch can miss changes (network folders, some editors): a cheap stat now and then catches them.
    this.poll = setInterval(() => this.kick(), POLL_MS);
    this.poll.unref?.();
  }

  stop(): void {
    this.closeWatcher();
    if (this.poll) clearInterval(this.poll);
    if (this.debounce) clearTimeout(this.debounce);
    this.poll = null;
    this.debounce = null;
  }

  private closeWatcher(): void {
    try {
      this.watcher?.close();
    } catch {
      // already closed
    }
    this.watcher = null;
  }

  private kick(): void {
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => {
      this.debounce = null;
      void this.load().catch(() => {});
    }, DEBOUNCE_MS);
    this.debounce.unref?.();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Re-reads the file when it changed (or always, with force). True when the entries in use changed. */
  load(force = false): Promise<boolean> {
    if (this.loading) return this.loading.then(() => (force ? this.load(true) : false));
    this.loading = this.read(force).finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async read(force: boolean): Promise<boolean> {
    let next: ParsedDictionary = this.parsed;
    let error: CustomDictionaryError | null = null;
    let st: Awaited<ReturnType<typeof stat>> | null = null;
    try {
      st = await stat(this.path);
    } catch {
      st = null;
    }
    const mark = st ? `${st.mtimeMs}:${st.size}` : 'missing';
    if (!force && mark === this.seen) return false;
    this.seen = mark;
    this.exists = !!st;
    if (!st) next = EMPTY;
    else if (!st.isFile()) error = { code: 'not_file', message: 'Not a file' };
    else if (st.size > CUSTOM_DICT_LIMITS.bytes) error = { code: 'too_large', message: `Larger than ${CUSTOM_DICT_LIMITS.bytes} bytes` };
    else {
      try {
        next = parseCustomDictionary(await readFile(this.path, 'utf8'));
      } catch (e) {
        // A half-finished edit: keep translating with the last good version.
        error = e instanceof DictionaryParseError ? e.detail : { code: 'read', message: (e as Error).message };
      }
    }
    this.error = error;
    this.loadedAt = new Date().toISOString();
    const before = JSON.stringify(this.parsed.dicts);
    this.parsed = error ? { ...this.parsed } : next;
    const changed = JSON.stringify(this.parsed.dicts) !== before;
    if (changed) {
      this.revision++;
      const n = Object.values(this.parsed.dicts).reduce((sum, d) => sum + Object.keys(d).length, 0);
      this.log?.info('native', `custom dictionary: ${n} entries in ${Object.keys(this.parsed.dicts).length} languages`);
      for (const fn of this.listeners) {
        try {
          fn();
        } catch {
          // a listener's failure is its own
        }
      }
    }
    if (error) this.log?.warn('native', `custom dictionary not applied: ${error.code}${error.line ? ` at line ${error.line}` : ''}`);
    return changed;
  }

  /** The entries for one language, or undefined when it has none. */
  entries(lang: Locale): Dictionary | undefined {
    return this.parsed.dicts[lang];
  }

  /** Whether the file already lists a source text for this language (translated or still blank). */
  has(lang: Locale, source: string): boolean {
    const key = norm(source);
    return key in (this.parsed.dicts[lang] ?? {}) || (this.parsed.blanks[lang] ?? []).includes(key);
  }

  info(): CustomDictionaryInfo {
    const langs = new Set<Locale>([...(Object.keys(this.parsed.dicts) as Locale[]), ...(Object.keys(this.parsed.blanks) as Locale[])]);
    return {
      path: this.path,
      exists: this.exists,
      loadedAt: this.loadedAt,
      revision: this.revision,
      languages: LOCALES.filter((l) => langs.has(l)).map((lang) => ({ lang, entries: Object.keys(this.parsed.dicts[lang] ?? {}).length, blank: this.parsed.blanks[lang]?.length ?? 0 })),
      error: this.error,
      issues: this.parsed.issues,
      skipped: this.parsed.skipped,
    };
  }

  /** A new, empty dictionary for one language, with a note on the format. Never replaces a file. */
  async create(lang: Locale, note: string): Promise<'created' | 'exists'> {
    if (await stat(this.path).then(() => true, () => false)) return 'exists';
    const body: Record<string, unknown> = { '//': note.slice(0, 600), [lang]: {} };
    await writeFileAtomic(this.path, `${JSON.stringify(body, null, 2)}\n`);
    await this.load(true);
    return 'created';
  }

  /**
   * Adds source texts with empty translations for the user to fill in. The file is
   * backed up first (custom-i18n.json.bak) and written whole, so its layout is redone.
   * Refuses while the file is not valid JSON: nothing of the user's is overwritten.
   */
  async addBlanks(lang: Locale, sources: readonly string[], note: string): Promise<number> {
    let raw: string | null = null;
    try {
      raw = await readFile(this.path, 'utf8');
    } catch {
      raw = null;
    }
    let root: Record<string, unknown> = { '//': note.slice(0, 600) };
    if (raw !== null && raw.replace(/^﻿/, '').trim()) {
      const parsed = parseJson(raw.replace(/^﻿/, ''));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new DictionaryParseError({ code: 'not_object', message: 'The file must be one JSON object keyed by language' });
      root = parsed as Record<string, unknown>;
    }
    const current = root[lang];
    if (current !== undefined && (!current || typeof current !== 'object' || Array.isArray(current))) throw new DictionaryParseError({ code: 'not_object', message: `"${lang}" is not an object` });
    const table: Record<string, unknown> = { ...((current as Record<string, unknown> | undefined) ?? {}) };
    const have = new Set(Object.keys(table).map(norm));
    let added = 0;
    for (const s of sources) {
      const key = norm(s);
      if (!key || key.length > CUSTOM_DICT_LIMITS.key || have.has(key)) continue;
      table[key] = '';
      have.add(key);
      added++;
    }
    if (!added) return 0;
    root[lang] = table;
    if (raw !== null) await writeFileAtomic(`${this.path}.bak`, raw);
    await writeFileAtomic(this.path, `${JSON.stringify(root, null, 2)}\n`);
    await this.load(true);
    return added;
  }
}
