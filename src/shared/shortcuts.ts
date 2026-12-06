/**
 * Keyboard shortcuts for the components ZeroG adds to Antigravity's window.
 * Written as "Mod+Shift+K": modifiers in the order Mod, Ctrl, Alt, Shift,
 * Meta, then one key. Mod is Ctrl on Windows and Linux, ⌘ on macOS.
 */

const MODS = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'] as const;
type Mod = (typeof MODS)[number];

const NAMED = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Space', 'Tab', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Escape'];
const PUNCT = ['`', '-', '=', '[', ']', ';', "'", ',', '.', '/'];
const KEYS = new Set<string>([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`), ...NAMED, ...PUNCT]);

export function validShortcut(value: string): boolean {
  if (value === '') return true;
  const parts = value.split('+');
  const key = parts.pop()!;
  if (!KEYS.has(key)) return false;
  let last = -1;
  for (const p of parts) {
    const i = MODS.indexOf(p as Mod);
    // Each modifier once, in canonical order.
    if (i <= last) return false;
    last = i;
  }
  return true;
}

/** Ctrl on a Mac and Mod on Windows are different keys; on Windows Mod and Ctrl are the same. */
export function canonical(value: string, mac: boolean): string {
  if (!value) return '';
  const parts = value.split('+');
  const key = parts.pop()!;
  const mods = new Set(parts.map((p) => (p === 'Mod' ? (mac ? 'Meta' : 'Ctrl') : p)));
  return [...['Ctrl', 'Alt', 'Shift', 'Meta'].filter((m) => mods.has(m)), key].join('+');
}

/** True for shortcuts that need no modifier and would fire while typing. */
export function needsModifier(value: string): boolean {
  const parts = value.split('+');
  const key = parts[parts.length - 1]!;
  const hasMod = parts.slice(0, -1).some((p) => p !== 'Shift');
  return !hasMod && !/^F\d+$/.test(key) && key !== 'Escape';
}

/** The shortcut for a keydown event, or null for a lone modifier. Uses `code` so layouts don't matter for letters and digits. */
export function fromEvent(e: { key: string; code?: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }, mac: boolean): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta', 'OS', 'AltGraph'].includes(e.key)) return null;
  let key: string | null = null;
  const code = e.code ?? '';
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit\d$/.test(code)) key = code.slice(5);
  else if (/^F\d{1,2}$/.test(e.key)) key = e.key;
  else if (e.key === ' ' || code === 'Space') key = 'Space';
  else if (NAMED.includes(e.key)) key = e.key;
  else if (PUNCT.includes(e.key)) key = e.key;
  if (!key || !KEYS.has(key)) return null;
  const mods: string[] = [];
  if (mac ? e.metaKey : e.ctrlKey) mods.push('Mod');
  if (mac && e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (!mac && e.metaKey) mods.push('Meta');
  return [...mods, key].join('+');
}

const MAC_GLYPH: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };
const ARROW: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

/** One label per key: ["Ctrl", "Shift", "K"] on Windows, ["⌘", "⇧", "K"] on macOS. */
export function shortcutParts(value: string, mac: boolean): string[] {
  if (!value) return [];
  const parts = value.split('+');
  const key = parts.pop()!;
  const k = ARROW[key] ?? key;
  if (mac) return [...parts.map((p) => MAC_GLYPH[p] ?? p), k];
  return [...parts.map((p) => (p === 'Mod' ? 'Ctrl' : p === 'Meta' ? 'Win' : p)), k];
}

/** "Ctrl+Shift+K" on Windows, "⌘⇧K" on macOS — the way Antigravity writes its own keycaps. */
export function formatShortcut(value: string, mac: boolean): string {
  return shortcutParts(value, mac).join(mac ? '' : '+');
}

/**
 * Shortcuts Antigravity or the system already use, found in Antigravity's
 * bundle and its own keycaps (2.38): editing keys, the conversation picker
 * (Ctrl+1…9), new conversation, find, and window/devtools keys.
 */
export const HOST_SHORTCUTS: readonly string[] = [
  'Mod+A',
  'Mod+C',
  'Mod+V',
  'Mod+X',
  'Mod+Z',
  'Mod+Shift+Z',
  'Mod+Y',
  'Mod+F',
  'Mod+L',
  'Mod+N',
  'Mod+W',
  'Mod+Q',
  'Mod+R',
  'Mod+Shift+R',
  'Mod+[',
  'Mod+]',
  'Mod+=',
  'Mod+-',
  'Mod+0',
  ...Array.from({ length: 9 }, (_, i) => `Mod+${i + 1}`),
  'Mod+Enter',
  'Alt+Enter',
  'Mod+Shift+I',
  'F11',
  'F12',
];

export interface ShortcutConflict {
  value: string;
  /** another ZeroG action, or "host" for Antigravity/system. */
  with: string;
}

/** Duplicate shortcuts among ZeroG actions and clashes with Antigravity's own keys. */
export function shortcutConflicts(map: Record<string, string>, mac: boolean, hostKeys: readonly string[] = []): Record<string, ShortcutConflict> {
  const out: Record<string, ShortcutConflict> = {};
  const host = new Set([...HOST_SHORTCUTS, ...hostKeys].map((k) => canonical(k, mac)));
  const seen = new Map<string, string>();
  for (const [action, value] of Object.entries(map)) {
    if (!value) continue;
    const c = canonical(value, mac);
    const other = seen.get(c);
    if (other) {
      out[action] = { value, with: other };
      out[other] ??= { value, with: action };
    } else seen.set(c, action);
    if (!out[action] && host.has(c)) out[action] = { value, with: 'host' };
  }
  return out;
}

/** "Ctrl+N" / "⌘N" style keycap text from Antigravity's window, back to our notation; null when unreadable. */
export function parseKeycap(text: string, mac: boolean): string | null {
  const t = text.trim();
  if (!t || t.length > 24) return null;
  let mods: (string | undefined)[];
  let key: string;
  if (mac && !t.includes('+')) {
    const glyphs: Record<string, string> = { '⌘': 'Mod', '⌃': 'Ctrl', '⌥': 'Alt', '⇧': 'Shift' };
    const chars = [...t];
    let i = 0;
    while (i < chars.length - 1 && glyphs[chars[i]!]) i++;
    mods = chars.slice(0, i).map((c) => glyphs[c]);
    key = chars.slice(i).join('');
  } else {
    const parts = t.split('+').map((p) => p.trim());
    key = parts.pop() ?? '';
    const names: Record<string, string> = { ctrl: mac ? 'Ctrl' : 'Mod', control: mac ? 'Ctrl' : 'Mod', cmd: 'Mod', command: 'Mod', alt: 'Alt', option: 'Alt', shift: 'Shift', win: 'Meta', meta: 'Meta' };
    mods = parts.map((p) => names[p.toLowerCase()]);
  }
  if (mods.some((m) => !m)) return null;
  const k = key.length === 1 ? key.toUpperCase() : (Object.entries(ARROW).find(([, v]) => v === key)?.[0] ?? (key === '↵' || key === '⏎' ? 'Enter' : key));
  const order = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'];
  const value = [...[...new Set(mods as string[])].sort((a, b) => order.indexOf(a) - order.indexOf(b)), k].join('+');
  return validShortcut(value) ? value : null;
}
