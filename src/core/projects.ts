import type { PriceRule, ProjectDay, ProjectSession, ProjectStats, SessionSummary, WorkspaceSummary } from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';
import type { GitCommit } from './git.js';
import { baseName, isAbsolutePath } from './git.js';
import { estimateCost, localDay, recordTime } from './usage.js';

const lastActive = (s: SessionSummary) => (s.lastUserInputAt && (s.modifiedAt ?? '') < s.lastUserInputAt ? s.lastUserInputAt : s.modifiedAt);

/**
 * Maps each conversation to its project folder. The conversation index only
 * names a workspace; loaded conversations give its folder, so a bare name is
 * resolved to a folder seen elsewhere with the same name.
 */
export function projectResolver(list: readonly SessionSummary[]): (s: SessionSummary) => string | undefined {
  const byName = new Map<string, string>();
  for (const s of list) {
    const p = s.workspaces[0];
    if (p && isAbsolutePath(p)) byName.set(baseName(p).toLowerCase(), p);
  }
  return (s) => {
    const raw = s.workspaces[0];
    if (!raw) return undefined;
    return isAbsolutePath(raw) ? raw : (byName.get(raw.toLowerCase()) ?? raw);
  };
}

/** Projects with a running conversation first, then the most recently active. */
export function listProjects(list: readonly SessionSummary[]): WorkspaceSummary[] {
  const resolve = projectResolver(list);
  const map = new Map<string, WorkspaceSummary>();
  for (const s of list) {
    const path = resolve(s);
    if (!path) continue;
    let w = map.get(path);
    if (!w) {
      w = { path, name: baseName(path), sessions: 0, running: 0 };
      map.set(path, w);
    }
    w.sessions++;
    if (s.running) w.running++;
    const at = lastActive(s);
    if (at && (!w.lastActiveAt || at > w.lastActiveAt)) w.lastActiveAt = at;
  }
  return [...map.values()].sort((a, b) => b.running - a.running || (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''));
}

const sameProject = (a: string, b: string) => a === b || a.toLowerCase() === b.toLowerCase();

export interface ProjectReportInput {
  path: string;
  list: readonly SessionSummary[];
  records: readonly GenerationRecord[];
  commits: readonly GitCommit[] | null;
  pricing: readonly PriceRule[];
  days: number;
  now: Date;
}

/**
 * What happened in one project over the last `days` days: its conversations,
 * the model calls they made (tokens, estimated cost) and its commits, also
 * day by day. Calls are counted on the day they were made.
 */
export function projectReport(input: ProjectReportInput): { stats: ProjectStats; sessions: ProjectSession[]; timeline: ProjectDay[] } {
  const resolve = projectResolver(input.list);
  const mine = input.list.filter((s) => {
    const p = resolve(s);
    return p !== undefined && sameProject(p, input.path);
  });
  const byId = new Map(mine.map((s) => [s.id, s]));
  const since = new Date(input.now);
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (input.days - 1));

  const stats: ProjectStats = { days: input.days, sessions: 0, calls: 0, input: 0, cache: 0, output: 0, activeDays: 0, unpriced: false };
  const perSession = new Map<string, { input: number; cache: number; output: number; calls: number }>();
  const days = new Map<string, ProjectDay>();
  const day = (key: string): ProjectDay => {
    let d = days.get(key);
    if (!d) {
      d = { day: key, tokens: 0, sessions: [], commits: [] };
      days.set(key, d);
    }
    return d;
  };
  const dayTokens = new Map<string, Map<string, number>>();
  let cost = 0;
  let priced = false;

  const all = new Map(input.list.map((s) => [s.id, s]));
  for (const r of input.records) {
    if (!byId.has(r.sessionId)) continue;
    const at = recordTime(r, all);
    if (!at || at < since || at > input.now) continue;
    const tokens = r.input + r.cacheRead + r.output;
    stats.calls++;
    stats.input += r.input;
    stats.cache += r.cacheRead;
    stats.output += r.output;
    const c = estimateCost(r, input.pricing);
    if (c === undefined) stats.unpriced = true;
    else {
      cost += c;
      priced = true;
    }
    const s = perSession.get(r.sessionId) ?? { input: 0, cache: 0, output: 0, calls: 0 };
    s.input += r.input;
    s.cache += r.cacheRead;
    s.output += r.output;
    s.calls++;
    perSession.set(r.sessionId, s);
    const key = localDay(at);
    day(key).tokens += tokens;
    const m = dayTokens.get(key) ?? new Map<string, number>();
    m.set(r.sessionId, (m.get(r.sessionId) ?? 0) + tokens);
    dayTokens.set(key, m);
  }
  if (priced) stats.cost = cost;

  // Conversations active in the window: with calls in it, or last touched in it.
  const sessions: ProjectSession[] = [];
  for (const s of mine) {
    const used = perSession.get(s.id);
    const at = lastActive(s);
    const touched = at !== undefined && Date.parse(at) >= since.getTime();
    if (!used && !touched && !s.running) continue;
    sessions.push({ id: s.id, title: s.title, running: s.running, status: s.status, steps: s.stepCount, lastActiveAt: at, tokens: used ? used.input + used.cache + used.output : 0, calls: used?.calls ?? 0 });
  }
  sessions.sort((a, b) => Number(b.running) - Number(a.running) || (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''));
  stats.sessions = sessions.length;

  for (const [key, m] of dayTokens) {
    day(key).sessions = [...m.entries()].sort((a, b) => b[1] - a[1]).map(([id, tokens]) => ({ id, title: byId.get(id)?.title ?? '', tokens }));
  }
  if (input.commits) {
    stats.commits = 0;
    stats.added = 0;
    stats.removed = 0;
    for (const c of input.commits) {
      const at = new Date(c.time);
      if (!(at >= since) || at > input.now) continue;
      stats.commits++;
      stats.added += c.added;
      stats.removed += c.removed;
      day(localDay(at)).commits.push(c);
    }
  }
  const timeline = [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
  stats.activeDays = timeline.length;
  return { stats, sessions, timeline };
}
