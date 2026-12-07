/**
 * Literals for the few values the tray helpers carry in their script text (folders, the
 * fallback labels). Everything else the helpers show is read at run time from JSON, so
 * account names never become script text at all.
 */

/**
 * A PowerShell single-quoted string. PowerShell also ends such a string at the typographic
 * single quotes (U+2018–U+201B), so those are doubled as well.
 */
export function psQuote(value: string): string {
  return `'${value.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`;
}

/** A JavaScript string literal, ASCII only (osascript need not guess the file's encoding). */
export function jsString(value: string): string {
  return JSON.stringify(value).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** A POSIX shell single-quoted word. Line breaks are refused by the callers before this. */
export function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
