import type { LogEntry } from '../shared/api.js';

type Level = LogEntry['level'];
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/** Anything that looks like a credential is masked before it is stored or printed. */
const SECRET_PATTERNS: [RegExp, string][] = [
  // A user name and password in a URL (a proxy's, say), whatever characters the password has:
  // everything between "scheme://user:" and the first "@" that a host (and maybe a port) follows,
  // also in a URL no parser takes (a password with "/", "?" or "#" in it), as an error message may
  // quote one. What follows "user:" must not read as "host:port/" or "C:/", so a path with "@" in
  // it stays as it is.
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s:/?#@[\]]+:(?!\d*(?:[/?#\\]|$))\S*?@(?=(?:[\w-]+(?:\.[\w-]+)*|\[[\da-f:.]+\])(?::\d+)?(?:[/?#\s"'),;]|$))/gi, '$1***@'],
  // Then the rest: a user name alone, or a password without a colon before it (a token as the user).
  // Both before the e-mail rule, which would otherwise take "password@host" for an address and leave the rest.
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#]*@(?=[^\s/?#@]*[\w\]])/gi, '$1***@'],
  [/(token=)[^&\s"]+/gi, '$1***'],
  [/(csrf[-_ ]?token["':=\s]+)[^\s",}]+/gi, '$1***'],
  [/(x-codeium-csrf-token["':=\s]+)[^\s",}]+/gi, '$1***'],
  // OAuth fields as JSON ("access_token": "…", also inside JSON kept as a string) or as a form or header value.
  [/\b(access_token|refresh_token|id_token|client_secret)((?:\\?["'])?\s*[:=]\s*(?:\\?["'])?)[^\s"'\\&,;}]+/gi, '$1$2***'],
  [/\b(sk-[a-z0-9-]{8})[a-z0-9-]+/gi, '$1***'],
  [/\b(AIza[A-Za-z0-9_-]{6})[A-Za-z0-9_-]{14,}/g, '$1***'],
  // Google OAuth: access tokens (ya29.…), refresh tokens (1//…) and client secrets (GOCSPX-…).
  [/\bya29\.[\w.-]+/g, 'ya29.***'],
  [/(^|[^\w/])(1\/\/)[\w-]{20,}/g, '$1$2***'],
  [/\bGOCSPX-[\w-]+/g, 'GOCSPX-***'],
  [/((?:x-api-key|x-goog-api-key|authorization)["':=\s]+(?:Bearer\s+)?)[^\s",}]+/gi, '$1***'],
  // A bearer token on its own, without the header's name before it; one with a digit or a mark in
  // it, so that "Bearer authentication" in an error message stays.
  [/\b(Bearer\s+)(?=[\w.~+/-]*[\d._~+/-])[\w.~+/-]{8,}=*/gi, '$1***'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>'],
];

export function redact(text: string): string {
  return SECRET_PATTERNS.reduce((acc, [re, rep]) => acc.replace(re, rep), text);
}

export interface Logger {
  debug(scope: string, message: string): void;
  info(scope: string, message: string): void;
  warn(scope: string, message: string): void;
  error(scope: string, message: string): void;
  recent(limit?: number): LogEntry[];
}

/**
 * Levelled logger with a bounded in-memory ring for the diagnostics page.
 * Output goes to stdout/stderr, which Antigravity already captures into
 * sidecar_data/<id>/logs — ZeroG writes no log files of its own.
 */
export function createLogger(minLevel: Level = 'info', capacity = 400, sink = console): Logger {
  const ring: LogEntry[] = [];
  const write = (level: Level, scope: string, message: string) => {
    if (ORDER[level] < ORDER[minLevel]) return;
    const entry: LogEntry = { time: new Date().toISOString(), level, scope, message: redact(message) };
    ring.push(entry);
    if (ring.length > capacity) ring.shift();
    const line = `[zerog] ${entry.time} ${level.toUpperCase()} ${scope}: ${entry.message}`;
    if (level === 'error' || level === 'warn') sink.error(line);
    else sink.log(line);
  };
  return {
    debug: (s, m) => write('debug', s, m),
    info: (s, m) => write('info', s, m),
    warn: (s, m) => write('warn', s, m),
    error: (s, m) => write('error', s, m),
    recent: (limit = 100) => ring.slice(-limit),
  };
}
