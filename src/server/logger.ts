import type { LogEntry } from '../shared/api.js';

type Level = LogEntry['level'];
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/** Anything that looks like a credential is masked before it is stored or printed. */
const SECRET_PATTERNS: [RegExp, string][] = [
  [/(token=)[^&\s"]+/gi, '$1***'],
  [/(csrf[-_ ]?token["':=\s]+)[^\s",}]+/gi, '$1***'],
  [/(x-codeium-csrf-token["':=\s]+)[^\s",}]+/gi, '$1***'],
  [/\b(sk-[a-z0-9-]{8})[a-z0-9-]+/gi, '$1***'],
  [/\b(AIza[A-Za-z0-9_-]{6})[A-Za-z0-9_-]{14,}/g, '$1***'],
  [/((?:x-api-key|x-goog-api-key|authorization)["':=\s]+(?:Bearer\s+)?)[^\s",}]+/gi, '$1***'],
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
