import { HOST_ANCHORS, HOST_THEME_VARS } from '../shared/host-anchors.js';
import { HOST_ENUM_VALUES, HOST_ENUMS, HOST_REQUEST_VALUES, HOST_RPC, HOST_SERVICE, HOST_TEXT_GUARDS, AGY_240_GUARDS, THREAD_GUARDS, type HostEnumKind } from './contract.js';

/**
 * Static check of an Antigravity build against the host contract, before
 * anyone has to use it: every part of the window ZeroG attaches to is looked
 * up in the window's own code (served by the language server), every method
 * and enum value in the language server's binary. Compared with the baseline
 * of an earlier version, it also lists enum values and interface text that
 * appeared or went away. `pnpm compat:scan` runs it (src/host/scan-cli.ts).
 */

export const SCAN_KIND = 'zerog-host-scan';

/** What one Antigravity version was found to have; saved per version in tests/fixtures/agy/<version>/scan.json. */
export interface ScanBaseline {
  kind: typeof SCAN_KIND;
  v: 1;
  version: string;
  scannedAt: string;
  /** Contract items and whether they were found (window parts only when the window's code was read). */
  anchors?: Record<string, boolean>;
  guards?: Record<string, boolean>;
  themeVars?: Record<string, boolean>;
  rpc?: Record<string, boolean>;
  requestValues?: Record<string, boolean>;
  /** Every value of each enum family in the binary. */
  enums?: Partial<Record<HostEnumKind, string[]>>;
  /** Translation dictionary entries whose English text is not in this version's window code. */
  dictionaryMissing?: string[];
  /** Hashes of the interface text in the window code (the text itself is not kept). */
  uiStrings?: string[];
}

// ── the window's code ──────────────────────────────────────────────────

/** Since 2.41 the window gives scripts and styles a cache key, e.g. /main.js?v=2247c7df. */
export function windowAssets(html: string): { path: string; script: boolean }[] {
  const assets = new Map<string, boolean>();
  for (const m of html.matchAll(/(?:src|href)="(\/(?!\/)[^"?#]+\.(m?js|css)(?:\?[^"#]*)?)(?:#[^"]*)?"/g)) {
    assets.set(m[1]!, m[2] !== 'css');
  }
  return Array.from(assets, ([path, script]) => ({ path, script }));
}

/** 2.41 moved most English labels out of main.js. The catalog uses the same cache key. */
export function englishCatalogPath(path: string, source: string): string | null {
  const [file, query] = path.split('?');
  if (file !== '/main.js' || !source.includes('/i18n/')) return null;
  const version = new URLSearchParams(query).get('v');
  return '/i18n/en.json' + (version ? `?v=${encodeURIComponent(version)}` : '');
}

/** Only message values are interface text. Ignore ids and placeholder definitions. */
export function catalogMessages(json: string): string[] {
  const entries = JSON.parse(json) as Record<string, { message?: unknown }>;
  const messages = Object.values(entries).flatMap((entry) => (typeof entry?.message === 'string' ? [entry.message] : []));
  if (!messages.length) throw new Error('no messages in the English interface catalog');
  return messages;
}

/** Treat messages with substitutions like JS templates with expressions. */
export function windowStrings(scripts: string[], messages: string[]): string[] {
  const labels = messages.filter((m) => !/\$[A-Z0-9_]+\$/i.test(m));
  return [...new Set([...scripts.flatMap(uiStrings), ...uiStrings(JSON.stringify(labels))])].sort();
}

/** What a selector needs to exist: data-testid values, other attribute names (and values), class names. */
export function selectorTokens(selector: string): string[] {
  const out: string[] = [];
  for (const m of selector.matchAll(/\[([a-z][\w-]*)(?:[\^*]?="([^"]*)")?\]/g)) {
    if (m[1] === 'data-testid') {
      if (m[2]) out.push(m[2]);
    } else {
      out.push(m[1]!);
      if (m[2]) out.push(m[2]);
    }
  }
  // Class names: outside attribute brackets only.
  for (const m of selector.replace(/\[[^\]]*\]/g, ' ').matchAll(/\.([a-zA-Z_][\w-]*)/g)) out.push(m[1]!);
  return [...new Set(out)];
}

export interface UiFindings {
  anchors: { id: string; missing: string[] }[];
  guards: { selector: string; missing: string[] }[];
  themeVars: { name: string; found: boolean }[];
}

/**
 * Whether the code holds `token`, as written or built at run time from a
 * template and a literal: `conversation-row-${b}` with "sidebar" elsewhere.
 */
export function hasToken(code: string, token: string): boolean {
  if (code.includes(token)) return true;
  for (let i = token.indexOf('-'); i > 0 && i < token.length - 1; i = token.indexOf('-', i + 1)) {
    const head = token.slice(0, i + 1);
    const rest = token.slice(i + 1);
    if ((code.includes(`\`${head}\${`) || code.includes(`"${head}"+`)) && (code.includes(`"${rest}"`) || code.includes(`'${rest}'`))) return true;
  }
  return false;
}

/** The selectors of a selector list: `a, b` → [`a`, `b`]. Commas inside brackets, quotes or parentheses do not split. */
export function selectorAlternatives(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i]!;
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (c === ',' && depth === 0) {
      out.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(selector.slice(start).trim());
  return out.filter(Boolean);
}

export function scanUi(code: string, version?: string): UiFindings {
  // A selector list names one part as different Antigravity versions call it: one of them found is enough.
  const missing = (selector: string) => {
    const gaps = selectorAlternatives(selector).map((s) => selectorTokens(s).filter((t) => !hasToken(code, t)));
    return gaps.some((g) => !g.length) ? [] : [...new Set(gaps.flat())];
  };
  const absent = new Set<string>(!version ? [] : compareVersions(version, '2.40.0') >= 0 ? THREAD_GUARDS : AGY_240_GUARDS);
  return {
    anchors: HOST_ANCHORS.filter((a) => !a.since || !version || compareVersions(version, a.since) >= 0).map((a) => ({ id: a.id, missing: missing(a.selector) })),
    guards: HOST_TEXT_GUARDS.filter((s) => !absent.has(s)).map((selector) => ({ selector, missing: missing(selector) })),
    themeVars: HOST_THEME_VARS.map((name) => ({ name, found: new RegExp(`${name}(?![\\w-])`).test(code) })),
  };
}

/** FNV-1a, 32 bits, as 8 hex digits: enough to tell interface strings apart between versions. */
export function textHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const unescapeJs = (s: string) =>
  s.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_, e: string) => {
    if (e[0] === 'u') return String.fromCodePoint(parseInt(e[1] === '{' ? e.slice(2, -1) : e.slice(1), 16));
    if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
    return e === 'n' ? '\n' : e === 't' ? '\t' : e;
  });

/** After these words a slash starts a regular expression, not a division. */
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
const isWordChar = (c: string) => /[\w$]/.test(c);

/**
 * The string literals in JavaScript code, as written (escapes kept), and
 * templates without ${…}. Comments, regular expressions and template
 * expressions are skipped the way a parser would, so a quote inside one of
 * them does not throw the reading out of step for the rest of the file.
 */
export function* stringLiterals(code: string): Generator<string> {
  const n = code.length;
  /** Brace depth at which each open template expression started. */
  const templates: number[] = [];
  let depth = 0;
  /** Whether what came last is a value (then "/" divides) or an operator (then it starts a regular expression). */
  let afterValue = false;
  let i = 0;

  /** Reads template text from `from` to its closing backtick or next ${; returns where reading continues. */
  const templateText = (from: number): { end: number; closed: boolean } => {
    for (let j = from; j < n; j++) {
      const c = code[j];
      if (c === '\\') j++;
      else if (c === '`') return { end: j + 1, closed: true };
      else if (c === '$' && code[j + 1] === '{') return { end: j + 2, closed: false };
    }
    return { end: n, closed: true };
  };

  while (i < n) {
    const c = code[i]!;
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && code[j] !== c && code[j] !== '\n') j += code[j] === '\\' ? 2 : 1;
      yield code.slice(i + 1, j);
      i = j + 1;
      afterValue = true;
    } else if (c === '`') {
      const t = templateText(i + 1);
      if (t.closed) yield code.slice(i + 1, t.end - 1);
      else templates.push(depth);
      i = t.end;
      afterValue = t.closed;
    } else if (c === '}' && templates.length && templates.at(-1) === depth) {
      // The end of a template expression: back into the template's text.
      templates.pop();
      const t = templateText(i + 1);
      if (!t.closed) templates.push(depth);
      i = t.end;
      afterValue = t.closed;
    } else if (c === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i);
      i = end < 0 ? n : end;
    } else if (c === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
    } else if (c === '/' && !afterValue) {
      let j = i + 1;
      let inClass = false;
      for (; j < n && code[j] !== '\n'; j++) {
        const r = code[j];
        if (r === '\\') j++;
        else if (r === '[') inClass = true;
        else if (r === ']') inClass = false;
        else if (r === '/' && !inClass) break;
      }
      i = j + 1;
      while (i < n && /[a-z]/i.test(code[i]!)) i++;
      afterValue = true;
    } else if (isWordChar(c)) {
      let j = i + 1;
      while (j < n && isWordChar(code[j]!)) j++;
      afterValue = !BEFORE_REGEX.has(code.slice(i, j));
      i = j;
    } else {
      if (c === '{') depth++;
      else if (c === '}') depth--;
      if (!/\s/.test(c)) afterValue = c === ')' || c === ']';
      i++;
    }
  }
}

/**
 * String literals in the window's code that look like interface text: words a
 * person reads ("Accept all", "Worked for"), not class lists, paths, ids or code.
 */
export function uiStrings(code: string): string[] {
  const out = new Set<string>();
  for (const raw of stringLiterals(code)) {
    const s = unescapeJs(raw).trim();
    if (s.length < 2 || s.length > 120 || !/\p{L}/u.test(s)) continue;
    // A piece of a sentence glued together at run time ('" not found.'), which no translation entry can match.
    if (!/^[\p{L}\p{N}(]/u.test(s)) continue;
    // Code, markup, URLs, CSS.
    if (/[{}<>=;\\|]|=>|\$\{|\bvar\(|\bfunction\b|^[\w.-]*:\/\/|^\/|^\.|^#|rgba?\(|\d(px|rem|ms)\b/.test(s)) continue;
    // A word a person reads starts upper case, or there are at least two words.
    const words = s.split(/\s+/);
    if (!/^\p{Lu}/u.test(s) && words.length < 2) continue;
    // Class lists, ids and enum names: no upper case at all and a dash or colon, or ALL_CAPS / camelCase identifiers.
    if (!/\p{Lu}/u.test(s) && /[-:_/[\]]/.test(s)) continue;
    if (words.length === 1 && (/^[A-Z0-9_]+$/.test(s) || /^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+$/.test(s) || /[_./]/.test(s))) continue;
    out.add(s);
  }
  return [...out].sort();
}

/** Dictionary entries (English text) not found in the code, raw or escaped. */
export function dictionaryMissing(keys: string[], code: string, messages: string[] = []): string[] {
  const catalog = messages.join('\n');
  return keys.filter((k) => !catalog.includes(k) && !code.includes(k) && !code.includes(JSON.stringify(k).slice(1, -1))).sort();
}

// ── the language server's binary ───────────────────────────────────────

const OVERLAP = 256;

/** Reads the binary in chunks: method paths and request values by name, every value of each enum family. */
export class BinaryScanner {
  private tail = '';
  private readonly needles = new Map<string, boolean>();
  private readonly families = new Map<HostEnumKind, Set<string>>();
  private readonly familyRe: RegExp;

  constructor() {
    for (const m of HOST_RPC) this.needles.set(`${HOST_SERVICE}/${m.method}`, false);
    for (const v of HOST_REQUEST_VALUES) this.needles.set(v, false);
    const prefixes = Object.values(HOST_ENUMS).sort((a, b) => b.length - a.length);
    this.familyRe = new RegExp(`(?<![A-Z0-9_])(${prefixes.join('|')})([A-Z0-9][A-Z0-9_]{0,63})`, 'g');
  }

  feed(chunk: Uint8Array): void {
    const text = this.tail + Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString('latin1');
    for (const [needle, found] of this.needles) if (!found && text.includes(needle)) this.needles.set(needle, true);
    const kinds = Object.entries(HOST_ENUMS) as [HostEnumKind, string][];
    for (const m of text.matchAll(this.familyRe)) {
      // A value cut off at the chunk's end is found again whole in the next one.
      if (m.index! + m[0].length >= text.length) continue;
      // The binary keeps its strings back to back, so the bare prefix followed by
      // another string ("CORTEX_STEP_TYPE_" + "Manage Membership", Antigravity 2.39)
      // reads as the value "M". A real value also appears on its own, in the
      // enum's descriptor, so a match glued to lower-case text is skipped.
      if (/[a-z]/.test(text[m.index! + m[0].length]!)) continue;
      const kind = kinds.find(([, p]) => p === m[1])![0];
      let set = this.families.get(kind);
      if (!set) this.families.set(kind, (set = new Set()));
      set.add(m[2]!);
    }
    this.tail = text.slice(-OVERLAP);
  }

  result(): { rpc: Record<string, boolean>; requestValues: Record<string, boolean>; enums: Partial<Record<HostEnumKind, string[]>> } {
    const rpc = Object.fromEntries(HOST_RPC.map((m) => [m.method, this.needles.get(`${HOST_SERVICE}/${m.method}`)!]));
    const requestValues = Object.fromEntries(HOST_REQUEST_VALUES.map((v) => [v, this.needles.get(v)!]));
    const enums: Partial<Record<HostEnumKind, string[]>> = {};
    for (const [kind, set] of this.families) enums[kind] = [...set].sort();
    return { rpc, requestValues, enums };
  }
}

// ── putting it together ────────────────────────────────────────────────

export interface ScanReport {
  version: string;
  against: string | null;
  /** Contract items not found: each one is something ZeroG uses that this version lacks. */
  problems: string[];
  /** Differences from the baseline worth a look; none of them breaks anything by itself. */
  enumsAdded: Partial<Record<string, string[]>>;
  enumsRemoved: Partial<Record<string, string[]>>;
  /** Translation entries whose text was in the baseline's window and is gone now. */
  dictionaryGone: string[];
  /** Interface text new since the baseline that the translation does not cover. */
  newText: string[];
  /** What could not be read (the window's code, the binary). */
  skipped: string[];
}

export interface ScanParts {
  version: string;
  ui?: { findings: UiFindings; strings: string[]; dictionaryMissing: string[] };
  binary?: ReturnType<BinaryScanner['result']>;
  /** Whether a text is covered by the translation (dictionary or template). */
  translated?: (text: string) => boolean;
  now?: Date;
}

export function toBaseline(p: ScanParts): ScanBaseline {
  return {
    kind: SCAN_KIND,
    v: 1,
    version: p.version,
    scannedAt: (p.now ?? new Date()).toISOString(),
    ...(p.ui
      ? {
          anchors: Object.fromEntries(p.ui.findings.anchors.map((a) => [a.id, !a.missing.length])),
          guards: Object.fromEntries(p.ui.findings.guards.map((g) => [g.selector, !g.missing.length])),
          themeVars: Object.fromEntries(p.ui.findings.themeVars.map((v) => [v.name, v.found])),
          dictionaryMissing: p.ui.dictionaryMissing,
          uiStrings: [...new Set(p.ui.strings.map(textHash))].sort(),
        }
      : {}),
    ...(p.binary ? { rpc: p.binary.rpc, requestValues: p.binary.requestValues, enums: p.binary.enums } : {}),
  };
}

/** A baseline as saved: readable, except the thousands of text hashes, which go on one line. */
export function baselineText(b: ScanBaseline): string {
  const { uiStrings: hashes, ...rest } = b;
  const text = JSON.stringify(rest, null, 2);
  return `${hashes ? `${text.slice(0, -2)},\n  "uiStrings": ${JSON.stringify(hashes)}\n}` : text}\n`;
}

export function compareScan(p: ScanParts, base: ScanBaseline | null): ScanReport {
  const problems: string[] = [];
  const skipped: string[] = [];
  if (p.ui) {
    for (const a of p.ui.findings.anchors) if (a.missing.length) problems.push(`window part ${a.id}: ${a.missing.join(', ')} not found`);
    for (const g of p.ui.findings.guards) if (g.missing.length) problems.push(`translation guard ${g.selector}: ${g.missing.join(', ')} not found`);
    for (const v of p.ui.findings.themeVars) if (!v.found) problems.push(`theme variable ${v.name} not found`);
  } else skipped.push('window code');
  const enumsAdded: Partial<Record<string, string[]>> = {};
  const enumsRemoved: Partial<Record<string, string[]>> = {};
  if (p.binary) {
    for (const [method, found] of Object.entries(p.binary.rpc)) if (!found) problems.push(`method ${method} not found`);
    for (const [value, found] of Object.entries(p.binary.requestValues)) if (!found) problems.push(`request value ${value} not found`);
    for (const [kind, values] of Object.entries(HOST_ENUM_VALUES) as [HostEnumKind, string[]][]) {
      const have = new Set(p.binary.enums[kind] ?? []);
      for (const v of values) if (!have.has(v)) problems.push(`enum value ${HOST_ENUMS[kind]}${v} not found`);
    }
    if (base?.enums) {
      for (const kind of Object.keys(HOST_ENUMS) as HostEnumKind[]) {
        const now = new Set(p.binary.enums[kind] ?? []);
        const before = new Set(base.enums[kind] ?? []);
        const added = [...now].filter((v) => !before.has(v));
        const removed = [...before].filter((v) => !now.has(v));
        if (added.length) enumsAdded[kind] = added;
        if (removed.length) enumsRemoved[kind] = removed;
      }
    }
  } else skipped.push('language server binary');
  let dictionaryGone: string[] = [];
  let newText: string[] = [];
  if (p.ui && base?.dictionaryMissing && base.uiStrings) {
    const missingBefore = new Set(base.dictionaryMissing);
    dictionaryGone = p.ui.dictionaryMissing.filter((k) => !missingBefore.has(k));
    const known = new Set(base.uiStrings);
    newText = p.ui.strings.filter((s) => !known.has(textHash(s)) && !p.translated?.(s));
  }
  return { version: p.version, against: base?.version ?? null, problems, enumsAdded, enumsRemoved, dictionaryGone, newText, skipped };
}

/** 2.38.0 < 2.39.0 < 2.100.0; anything unparsable sorts first. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.+-]/).map((x) => Number.parseInt(x, 10));
  const pb = b.split(/[.+-]/).map((x) => Number.parseInt(x, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (Number.isFinite(pa[i]) ? pa[i]! : -1) - (Number.isFinite(pb[i]) ? pb[i]! : -1);
    if (d) return d;
  }
  return 0;
}

/** The baseline to compare with: the newest earlier version, else the newest other one, else the same version. */
export function pickBaseline(version: string, available: string[]): string | null {
  const sorted = [...available].sort(compareVersions);
  const earlier = sorted.filter((v) => compareVersions(v, version) < 0);
  return earlier.at(-1) ?? sorted.filter((v) => v !== version).at(-1) ?? (sorted.includes(version) ? version : null);
}
