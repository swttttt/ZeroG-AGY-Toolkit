/**
 * The code ZeroG runs inside Antigravity's window.
 *
 * It is injected into an isolated JavaScript world named "zerog": it shares
 * the DOM with Antigravity but none of its globals, so the host's scripts can
 * neither see nor break it, and it cannot touch theirs. Everything it changes
 * is recorded and put back by `dispose()`.
 *
 * `nativeRuntime` must stay fully self-contained: the bridge serialises it
 * with Function.prototype.toString() and runs it in the page.
 */

export type Scope = 'menu' | 'control';
/** en → zh, or en → [zh, scope] for labels that are only safe in menus/controls. */
export type Dictionary = Record<string, string | [string, Scope]>;
/** [pattern source, flags, replacement]. Placeholders: {1} raw group, {1|dur} duration, {1|date} "Jan 1[, 2027]", {1|t} dictionary lookup (the template only applies when it hits). */
export type Template = [string, string, string];

export interface TranslateConfig {
  lang: string;
  dict: Dictionary;
  templates: Template[];
  /** Localised duration units (keys s/m/h/d/w/mo/y) and date patterns (md, ymd with {y}/{m}/{d}). */
  units: Record<string, string>;
}

export interface RuntimeConfig {
  version: string;
  translate: TranslateConfig | null;
  /** Development aid: remember short untranslated UI strings (kept only in the page). */
  collectMisses?: boolean;
}

export interface RuntimeStats {
  version: string;
  lang: string | null;
  active: boolean;
  /** Text nodes and attributes translated since the runtime started. */
  applied: number;
  restored: number;
  batches: number;
  busyMs: number;
  maxBatchMs: number;
  errors: number;
  tripped: string | null;
  startedAt: number;
  misses: number;
}

export interface NativeRuntimeApi {
  version: string;
  configure(cfg: RuntimeConfig): void;
  dispose(): void;
  stats(): RuntimeStats;
  misses(): string[];
  /**
   * The text under `node` as Antigravity wrote it: ZeroG's translations taken back out. Lets the
   * window components (same isolated world) recognise a label such as "Thought for 4s" in every
   * language the interface is translated into.
   */
  source(node: Node): string;
  /** An attribute's value as Antigravity wrote it, or null when the element has none. */
  sourceAttr(el: Element, name: string): string | null;
}

export function nativeRuntime(initial: RuntimeConfig): RuntimeStats {
  const g = globalThis as unknown as { __zerogNative?: NativeRuntimeApi };
  const existing = g.__zerogNative;
  if (existing && existing.version === initial.version) {
    existing.configure(initial);
    return existing.stats();
  }
  existing?.dispose();

  // ── Where translation must never happen ──────────────────────────────
  // Conversation content (model output, user messages, transcripts), code,
  // terminals, diffs, file viewers, editable fields and anything opted out.
  // Form fields: their text is the user's input, but their placeholder/title are UI.
  const FORM_FIELDS = ['[contenteditable]:not([contenteditable="false"])', 'textarea', 'input', 'select'];
  const CONTENT = [
    '[translate="no"]',
    '[data-zerog-keep]',
    '[data-zg]',
    '[data-zg-ext-root]',
    '[data-agy-powertools-root]',
    '[data-agy-beta-root]',
    '[data-agy-management-page]',
    'pre',
    'code',
    'kbd',
    'samp',
    'script',
    'style',
    'svg',
    'head',
    '[data-markdown-root]',
    '[data-testid="planner-response-text"]',
    '[data-testid="user-message-bubble"]',
    '[data-testid="user-message-content"]',
    '[data-testid="user-message-document-chip"]',
    '[data-testid="agent-message-bubble"]',
    '[data-testid="teammate-message-bubble"]',
    '[data-testid="side-question-question"] > :not(:first-child)',
    '[data-testid="side-question-followup-user"]',
    '[data-queued-msg-id] > :first-child',
    '[data-testid="queued-message-drag-overlay"]',
    '[data-testid^="project-invite-row-"] span.truncate:first-child',
    '[data-testid="transcript-line-text"]',
    '[data-testid^="voice-transcript"]',
    '[data-testid="live-transcript"]',
    '[data-testid="vcs-commit-message"]',
    '[data-testid*="terminal-surface"],[data-testid="terminal-tab-surface"]',
    '[data-testid="standalone-terminal-view"]',
    '[data-testid*="diff"]',
    '[data-testid*="file-viewer"]',
    '[data-testid="file-title-name"]',
    '[data-testid^="file-tree-node"]',
    '[data-project-label]',
    '.monaco-editor',
    '.cm-editor',
    '.xterm',
    '.shiki',
    '.hljs',
    '.font-mono',
  ];
  const EXCLUDE = [...FORM_FIELDS, ...CONTENT].join(',');
  const ATTR_EXCLUDE = CONTENT.join(',');
  // Titles the user (or the agent) wrote: never translated even when they happen to equal a UI label.
  const USER_TITLES = [
    '[data-testid="breadcrumb-segment"]',
    '[data-testid="session-ref-title"]',
    '[data-testid="sidebar-agent-hover-card-title"]',
    '[data-testid="subagent-tab-header-title"]',
    '[data-testid="side-question-tab-header-title"]',
    '[data-testid="doc-row-title"]',
    '[data-testid="coordinator-card-title"]',
    '[data-testid="coordinator-hover-card-title"]',
  ].join(',');
  const MENU_CTX = '[role="menu"],[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="listbox"],[role="option"],[role="tooltip"],label';
  const CONTROL_CTX = `${MENU_CTX},[role="combobox"],[role="tab"],[role="radio"],[role="switch"],[role="checkbox"],[role="button"],button,a`;
  const ATTRS = ['title', 'placeholder'];
  const MAX_LEN = 200;
  const TRIP_AFTER = 25;
  /** Per-target write limit: stops ping-pong with another script over one text node or attribute. */
  const TARGET_BURST = 8;
  const TARGET_BURST_MS = 1000;
  const MAX_YIELDED_TARGETS = 16;
  /** Global mutation-driven write storm limit: stops microtask loops even across recreated nodes. */
  const BATCH_BURST = 30;
  const BATCH_BURST_MS = 150;

  let cfg: RuntimeConfig = initial;
  let dict = new Map<string, [string, Scope | null]>();
  let templates: Array<[RegExp, string]> = [];
  /**
   * Templates by the first character a match must start with: a string is tried only against the
   * few hundred that could match it, in their original order. Ones that can start anywhere are in
   * every list (and in `anyStart`, for strings no bucket starts with).
   */
  let byFirst = new Map<string, Array<[RegExp, string]>>();
  let anyStart: Array<[RegExp, string]> = [];
  /** blocked() per element, text and attribute answers apart; forgotten when the config changes. */
  let blockedMemo = new WeakMap<Element, number>();
  let units: Record<string, string> = {};
  const texts = new WeakMap<Text, { orig: string; out: string }>();
  const attrs = new WeakMap<Element, Map<string, { orig: string; out: string }>>();
  const textWrites = new WeakMap<Text, number[]>();
  const attrWrites = new WeakMap<Element, Map<string, number[]>>();
  const yieldedTexts = new WeakSet<Text>();
  const yieldedAttrs = new WeakMap<Element, Set<string>>();
  let yieldedCount = 0;
  let writeBatches: number[] = [];
  const missSet = new Set<string>();
  let observer: MutationObserver | null = null;
  let active = false;
  const stats: RuntimeStats = {
    version: initial.version,
    lang: null,
    active: false,
    applied: 0,
    restored: 0,
    batches: 0,
    busyMs: 0,
    maxBatchMs: 0,
    errors: 0,
    tripped: null,
    startedAt: Date.now(),
    misses: 0,
  };

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

  function load(next: RuntimeConfig): void {
    cfg = next;
    dict = new Map();
    templates = [];
    byFirst = new Map();
    anyStart = [];
    blockedMemo = new WeakMap();
    units = {};
    const t = next.translate;
    if (!t) return;
    for (const [en, value] of Object.entries(t.dict)) {
      dict.set(norm(en), typeof value === 'string' ? [value, null] : [value[0], value[1]]);
    }
    for (const [source, flags, replacement] of t.templates) {
      try {
        templates.push([new RegExp(source, flags), replacement]);
      } catch {
        stats.errors++;
      }
    }
    units = t.units;
    bucketTemplates();
  }

  /**
   * The lower-cased character every match of `re` starts with, or '' when it can start with more
   * than one: an anchored pattern whose first item is a plain letter or digit that must appear,
   * with no top-level alternative.
   */
  function firstChar(re: RegExp): string {
    const src = re.source;
    if (re.flags.includes('m') || src[0] !== '^' || !/^[A-Za-z0-9]$/.test(src[1] ?? '') || /^[?*{]/.test(src[2] ?? '')) return '';
    let depth = 0;
    let inClass = false;
    for (let i = 1; i < src.length; i++) {
      const c = src[i];
      if (c === '\\') i++;
      else if (inClass) inClass = c !== ']';
      else if (c === '[') inClass = true;
      else if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === '|' && depth === 0) return '';
    }
    return src[1]!.toLowerCase();
  }
  function bucketTemplates(): void {
    const firsts = templates.map(([re]) => firstChar(re));
    anyStart = templates.filter((_, i) => !firsts[i]);
    for (const c of new Set(firsts)) if (c) byFirst.set(c, templates.filter((_, i) => !firsts[i] || firsts[i] === c));
  }

  function duration(text: string): string {
    const unitKey = (u: string): string => {
      const l = u.toLowerCase();
      if (l === 'mo' || l.startsWith('month')) return 'mo';
      if (l.startsWith('w')) return 'w';
      if (l.startsWith('d')) return 'd';
      if (l.startsWith('h')) return 'h';
      if (l.startsWith('m')) return 'm';
      if (l.startsWith('y')) return 'y';
      return 's';
    };
    return text
      .replace(/(\d+(?:\.\d+)?)\s*(years?|yrs?|y|months?|mo|weeks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi, (_m, n: string, u: string) => ` ${n} ${units[unitKey(u)] ?? u} `)
      .replace(/,|\band\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  /** "Jan 1" / "January 1, 2027" in local form, using the md / ymd patterns from units. */
  function date(text: string): string {
    const m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(text.trim());
    const month = m ? MONTHS.indexOf(m[1]!.toLowerCase()) + 1 : 0;
    if (!m || !month) return text;
    const pattern = m[3] ? units.ymd : units.md;
    if (!pattern) return text;
    return pattern.replace('{y}', m[3] ?? '').replace('{m}', String(month)).replace('{d}', m[2]!);
  }

  function lookupExact(key: string): string | null {
    return dict.get(key)?.[0] ?? null;
  }

  /** Translation for a UI string, or null. `el` decides scoped entries; `depth` bounds nested {n|t} lookups. */
  function translate(text: string, el: Element, depth = 0): string | null {
    if (text.length > MAX_LEN || !/[A-Za-z]/.test(text)) return null;
    const key = norm(text);
    if (!key) return null;
    const hit = dict.get(key);
    if (hit) {
      const [zh, scope] = hit;
      if (scope === 'menu' && !el.closest(MENU_CTX)) return null;
      if (scope === 'control' && !el.closest(CONTROL_CTX)) return null;
      return zh;
    }
    for (const [re, replacement] of byFirst.get(key[0]!.toLowerCase()) ?? anyStart) {
      const m = re.exec(key);
      if (!m) continue;
      // {n|t} needs a dictionary hit; half-translated text is worse than none.
      let missing = false;
      const out = replacement.replace(/\{(\d)(?:\|(dur|date|t))?\}/g, (_x, i: string, fn?: string) => {
        const v = m[Number(i)] ?? '';
        if (fn === 'dur') return duration(v);
        if (fn === 'date') return date(v);
        if (fn === 't') {
          // A dictionary entry, or one more level of templates ("Gemini 5-hour and weekly limits").
          const hit = lookupExact(norm(v)) ?? (depth === 0 ? translate(v, el, 1) : null);
          if (hit === null) missing = true;
          return hit ?? v;
        }
        return v;
      });
      if (!missing) return out;
    }
    return null;
  }

  /** Whether `el` is the user's content or otherwise kept out; asked once per element and kind. */
  function blocked(el: Element, attribute = false): boolean {
    const known = blockedMemo.get(el) ?? 0;
    const asked = attribute ? 4 : 1;
    if (known & asked) return (known & (asked << 1)) !== 0;
    const answer = blockedNow(el, attribute);
    blockedMemo.set(el, known | asked | (answer ? asked << 1 : 0));
    return answer;
  }
  function blockedNow(el: Element, attribute: boolean): boolean {
    if (el.closest(attribute ? ATTR_EXCLUDE : EXCLUDE) || el.closest(USER_TITLES)) return true;
    // An attribute on an element inside a form field (not the field itself) is still the user's content.
    if (attribute && el.parentElement?.closest(FORM_FIELDS.join(','))) return true;
    // Conversation titles in the sidebar and history: links to /c/<id> outside their own controls.
    const link = el.closest('a[href^="/c/"]');
    if (link && !el.closest('button,[role="button"],[role="menu"],[role="menuitem"],[role="tooltip"]')) return true;
    // Conversation picker entries are keyed by conversation id; command entries are not.
    const pick = el.closest('[data-testid^="fastpick-item-"]');
    if (pick && /^fastpick-item-[0-9a-f]{8}-/i.test(pick.getAttribute('data-testid') ?? '')) return true;
    const row = el.closest('[data-testid^="conversation-row"]');
    if (row && !el.closest('button,[role="button"],[role="menu"],[role="menuitem"],[role="tooltip"],[role="img"]')) return true;
    return false;
  }

  function withSpace(orig: string, zh: string): string {
    const lead = /^\s*/.exec(orig)?.[0] ?? '';
    const trail = /\s*$/.exec(orig)?.[0] ?? '';
    return lead + zh + trail;
  }

  function noteMiss(text: string, el: Element): void {
    if (!cfg.collectMisses || missSet.size >= 500) return;
    const k = norm(text);
    if (k.length > 1 && k.length <= 80 && /[A-Za-z]{2}/.test(k) && !blocked(el)) {
      if (!missSet.has(k)) stats.misses++;
      missSet.add(k);
    }
  }

  /** React renders `No {noun} yet` or `{n} conversations` as sibling text nodes: match them as one string. */
  function textOnlyParent(parent: Element): boolean {
    const kids = parent.childNodes;
    if (kids.length < 2 || kids.length > 8) return false;
    for (const k of kids) if (k.nodeType !== 3) return false;
    return true;
  }

  function handleText(node: Text): void {
    const parent = node.parentElement;
    if (!parent) return;
    const rec = texts.get(node);
    if (rec && node.nodeValue === rec.out) return;
    if (textOnlyParent(parent)) handleSplit(parent);
    else handleSingle(node, parent, true);
  }

  function tripLoop(reason: string): void {
    if (stats.tripped) return;
    stats.errors++;
    stats.tripped = reason;
    stop();
  }

  function allowTextWrite(node: Text): boolean {
    if (yieldedTexts.has(node)) return false;
    const at = Date.now();
    const prev = textWrites.get(node);
    const recent = prev ? prev.filter((t) => at - t < TARGET_BURST_MS) : [];
    if (recent.length >= TARGET_BURST) {
      yieldedTexts.add(node);
      textWrites.delete(node);
      texts.delete(node);
      yieldedCount++;
      if (yieldedCount >= MAX_YIELDED_TARGETS) tripLoop('another script kept changing translated text back; translation paused');
      return false;
    }
    recent.push(at);
    textWrites.set(node, recent);
    return true;
  }

  function allowAttrWrite(el: Element, name: string): boolean {
    const yielded = yieldedAttrs.get(el);
    if (yielded?.has(name)) return false;
    const at = Date.now();
    let map = attrWrites.get(el);
    const prev = map?.get(name);
    const recent = prev ? prev.filter((t) => at - t < TARGET_BURST_MS) : [];
    if (recent.length >= TARGET_BURST) {
      if (yielded) yielded.add(name);
      else yieldedAttrs.set(el, new Set([name]));
      map?.delete(name);
      attrs.get(el)?.delete(name);
      yieldedCount++;
      if (yieldedCount >= MAX_YIELDED_TARGETS) tripLoop('another script kept changing translated attributes back; translation paused');
      return false;
    }
    recent.push(at);
    if (!map) attrWrites.set(el, (map = new Map()));
    map.set(name, recent);
    return true;
  }

  function handleSingle(node: Text, parent: Element, collect: boolean): void {
    if (yieldedTexts.has(node)) return;
    const current = node.nodeValue ?? '';
    const rec = texts.get(node);
    if (rec && current === rec.out) return;
    // Kept-out text is never looked up: the check is cheap, the lookup is not.
    const zh = blocked(parent) ? null : translate(current, parent);
    if (zh === null) {
      if (rec) texts.delete(node);
      if (collect) noteMiss(current, parent);
      return;
    }
    const out = withSpace(current, zh);
    if (out === current) return;
    if (!allowTextWrite(node)) return;
    texts.set(node, { orig: current, out });
    node.nodeValue = out;
    stats.applied++;
  }

  function handleSplit(parent: Element): void {
    const parts = [...parent.childNodes] as Text[];
    if (parts.some((p) => yieldedTexts.has(p))) return;
    // The host's own text for each part: what it last wrote, not what ZeroG put there.
    const sources = parts.map((p) => {
      const r = texts.get(p);
      return r && p.nodeValue === r.out ? r.orig : (p.nodeValue ?? '');
    });
    const joined = sources.join('');
    const zh = blocked(parent) ? null : translate(joined, parent);
    if (zh !== null) {
      const out = withSpace(joined, zh);
      const changed = parts.some((p, i) => p.nodeValue !== (i === 0 ? out : ''));
      if (changed && !allowTextWrite(parts[0]!)) {
        for (const p of parts) {
          yieldedTexts.add(p);
          texts.delete(p);
        }
        return;
      }
      parts.forEach((p, i) => {
        const value = i === 0 ? out : '';
        texts.set(p, { orig: sources[i]!, out: value });
        if (p.nodeValue !== value) p.nodeValue = value;
      });
      if (changed) stats.applied++;
      return;
    }
    // No whole-string match: undo an earlier merge, then try the parts one by one.
    parts.forEach((p, i) => {
      const r = texts.get(p);
      if (r && p.nodeValue === r.out) p.nodeValue = sources[i]!;
      texts.delete(p);
    });
    if (zh === null) noteMiss(joined, parent);
    for (const p of parts) handleSingle(p, parent, false);
  }

  function handleAttr(el: Element, name: string): void {
    if (yieldedAttrs.get(el)?.has(name) || el.hasAttribute(`data-agy-original-${name}`)) {
      attrs.get(el)?.delete(name);
      return;
    }
    const current = el.getAttribute(name);
    let map = attrs.get(el);
    const rec = map?.get(name);
    if (current === null) {
      map?.delete(name);
      return;
    }
    if (rec && current === rec.out) return;
    const zh = blocked(el, true) ? null : translate(current, el);
    if (zh === null) {
      map?.delete(name);
      return;
    }
    const out = withSpace(current, zh);
    if (out === current) return;
    if (!allowAttrWrite(el, name)) return;
    if (!map) attrs.set(el, (map = new Map()));
    map.set(name, { orig: current, out });
    el.setAttribute(name, out);
    stats.applied++;
  }

  function walk(root: Node): void {
    if (root.nodeType === 3) {
      handleText(root as Text);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1 && (root as Element).closest(EXCLUDE)) {
      // A form field itself can still carry a translatable placeholder or title.
      for (const a of ATTRS) if ((root as Element).hasAttribute(a)) handleAttr(root as Element, a);
      return;
    }
    const doc = root.ownerDocument ?? (root as Document);
    const walker = doc.createTreeWalker(root, 0x1 | 0x4, {
      acceptNode(n: Node) {
        if (n.nodeType !== 1) return 1;
        if (!(n as Element).matches(EXCLUDE)) return 1;
        // Skipping an excluded element skips its whole subtree (long transcripts stay cheap);
        // its own placeholder/title are still offered to handleAttr, which applies ATTR_EXCLUDE.
        for (const a of ATTRS) if ((n as Element).hasAttribute(a)) handleAttr(n as Element, a);
        return 2;
      },
    });
    for (let n: Node | null = walker.currentNode; n; n = walker.nextNode()) {
      if (n.nodeType === 3) handleText(n as Text);
      else if (n.nodeType === 1) for (const a of ATTRS) if ((n as Element).hasAttribute(a)) handleAttr(n as Element, a);
    }
  }

  function fail(error: unknown): void {
    stats.errors++;
    if (stats.errors >= TRIP_AFTER && !stats.tripped) {
      stats.tripped = String((error as Error)?.message ?? error).slice(0, 200);
      stop();
    }
  }

  function onMutations(records: MutationRecord[]): void {
    if (!active) return;
    const t0 = now();
    const before = stats.applied;
    try {
      for (const r of records) {
        if (!active) break;
        if (r.type === 'characterData') handleText(r.target as Text);
        else if (r.type === 'attributes') {
          if (r.attributeName) handleAttr(r.target as Element, r.attributeName);
        } else for (const n of r.addedNodes) if (active && n.isConnected) walk(n);
      }
    } catch (error) {
      fail(error);
    }
    const spent = now() - t0;
    stats.batches++;
    stats.busyMs += spent;
    if (spent > stats.maxBatchMs) stats.maxBatchMs = spent;
    if (active && stats.applied > before) {
      const at = Date.now();
      writeBatches = writeBatches.filter((t) => at - t < BATCH_BURST_MS);
      writeBatches.push(at);
      if (writeBatches.length >= BATCH_BURST) {
        tripLoop('another script kept changing translated text back; translation paused');
      }
    }
  }

  function restoreAll(): void {
    const root = document.documentElement;
    if (!root) return;
    const walker = document.createTreeWalker(root, 0x1 | 0x4);
    for (let n: Node | null = walker.currentNode; n; n = walker.nextNode()) {
      if (n.nodeType === 3) {
        const rec = texts.get(n as Text);
        if (rec) {
          if (n.nodeValue === rec.out) {
            n.nodeValue = rec.orig;
            stats.restored++;
          }
          texts.delete(n as Text);
        }
      } else {
        const map = attrs.get(n as Element);
        if (!map) continue;
        for (const [name, rec] of map) {
          if ((n as Element).getAttribute(name) === rec.out) {
            (n as Element).setAttribute(name, rec.orig);
            stats.restored++;
          }
        }
        attrs.delete(n as Element);
      }
    }
  }

  function start(): void {
    if (active || !cfg.translate || stats.tripped) return;
    active = true;
    writeBatches = [];
    observer = new MutationObserver(onMutations);
    // Observing the document (not documentElement) also works before <html> exists.
    observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    const t0 = now();
    try {
      if (document.documentElement) walk(document.documentElement);
    } catch (error) {
      fail(error);
    }
    stats.busyMs += now() - t0;
  }

  function stop(): void {
    // Changes made by stop()/restore must not be seen as new host text.
    active = false;
    observer?.disconnect();
    observer = null;
    try {
      restoreAll();
    } catch {
      // best effort: a failed restore never throws into the host
    }
  }

  function sourceText(node: Node): string {
    if (node.nodeType === 3) {
      const r = texts.get(node as Text);
      return r && node.nodeValue === r.out ? r.orig : (node.nodeValue ?? '');
    }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return node.textContent ?? '';
    const doc = node.ownerDocument ?? (node as Document);
    const walker = doc.createTreeWalker(node, 0x4);
    let out = '';
    for (let n = walker.nextNode(); n; n = walker.nextNode()) out += sourceText(n);
    return out;
  }

  function sourceAttr(el: Element, name: string): string | null {
    const current = el.getAttribute(name);
    const r = attrs.get(el)?.get(name);
    return r && current === r.out ? r.orig : current;
  }

  function syncStats(): RuntimeStats {
    stats.lang = cfg.translate?.lang ?? null;
    stats.active = active;
    return { ...stats };
  }

  const api: NativeRuntimeApi = {
    version: initial.version,
    configure(next: RuntimeConfig) {
      const changed = JSON.stringify(next.translate) !== JSON.stringify(cfg.translate) || next.collectMisses !== cfg.collectMisses;
      if (!changed && active) return;
      stop();
      load(next);
      missSet.clear();
      stats.misses = 0;
      start();
    },
    dispose() {
      stop();
      if (g.__zerogNative === api) delete g.__zerogNative;
    },
    stats: syncStats,
    misses: () => [...missSet],
    source: sourceText,
    sourceAttr,
  };
  g.__zerogNative = api;
  load(initial);
  start();
  return syncStats();
}
