import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { agentState, summarize } from '../../agents/tracker.js';
import { groupModels, weeklyPaceRef } from '../../core/quota.js';
import { readAnnotations } from '../../host/annotations.js';
import type { HostSnapshot, NativeFeed, NativeQuotaBucket, NativeQuotaGroup, NativeRowState, SessionSummary } from '../../shared/api.js';
import type { NativeContext } from './types.js';

/** Conversations counted as unread have their annotation file checked at most this often (to catch a view). */
const UNREAD_RECHECK_MS = 5_000;
/** The others, at most this often: marking one unread or unarchiving it does not change the conversation. */
const READ_RECHECK_MS = 20_000;
/** Annotation files checked per feed just because their time came: a long list is spread over several feeds. */
const MAX_ANNOTATION_CHECKS = 40;
/**
 * A file changed this close to (or after) the moment it was last read is read again: a file system
 * keeps the change time only so finely (two seconds on some), so an unchanged time alone proves nothing.
 */
const MTIME_SLACK_MS = 2_000;
/** How long a session list that could not be refreshed still stands in for the window's feed. */
const LIST_STALE_MS = 30_000;

/** A conversation of Antigravity's own list, not one shown inside another (a subagent, a swarm worker). */
const listed = (s: SessionSummary): boolean => !s.rootId && !s.hidden;

/**
 * The conversation of the list that `s` was started from, following root links up (a worker of
 * a swarm that a worker started). Undefined when the chain leaves the list or loops.
 */
function ownerOf(list: readonly SessionSummary[], s: SessionSummary): string | undefined {
  const seen = new Set([s.id]);
  let id = s.rootId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const up = list.find((x) => x.id === id);
    if (!up) return undefined;
    if (listed(up)) return up.id;
    id = up.rootId;
  }
  return undefined;
}

/**
 * The parts of the window's feed that cover the whole list: the conversation list itself (with the
 * last good one standing in while the host is slow), quota groups with their pace and forecast, the
 * running rows, ZeroG's groups and the unread count for the title bar.
 */
export function createFeedParts(ctx: NativeContext) {
  const { deps } = ctx;
  const { tracker, log, paths } = deps;
  const quotaForecasts = ctx.forecasts;

  // Pace and forecasts change only with a new reading or a new live value: the shared forecasts work them out once per change.
  let forecastCache: { reports: unknown; byBucket: Map<string, Pick<NativeQuotaBucket, 'pace' | 'forecast'>> } | null = null;
  const forecasts = (snap: HostSnapshot) => {
    // Without recorded readings there is no pace to show.
    const reports = quotaForecasts.history().length ? quotaForecasts.reports(snap) : null;
    if (forecastCache && forecastCache.reports === reports) return forecastCache.byBucket;
    const byBucket = new Map<string, Pick<NativeQuotaBucket, 'pace' | 'forecast'>>();
    for (const r of reports ?? []) {
      const p = r.pace;
      byBucket.set(r.key, {
        ...(p ? { pace: { perHour: p.perHour, low: p.low, high: p.high, points: p.points, spanHours: p.spanHours } } : {}),
        ...(r.forecast ? { forecast: r.forecast } : {}),
      });
    }
    forecastCache = { reports, byBucket };
    return byBucket;
  };
  const quota = async (): Promise<NativeQuotaGroup[] | null> => {
    const snap = await deps.host().catch(() => null);
    if (!snap?.quota) return null;
    const est = forecasts(snap);
    const now = Date.now();
    return snap.quota.map((g) => ({
      name: g.name,
      models: groupModels(g.description),
      buckets: g.buckets.map((b): NativeQuotaBucket => {
        const weeklyRef = b.window === 'weekly' ? weeklyPaceRef(b.remainingFraction, b.resetTime, now) : undefined;
        return {
          window: b.window,
          remaining: b.remainingFraction,
          ...(b.resetTime ? { resetAt: b.resetTime } : {}),
          ...(weeklyRef ? { weeklyRef } : {}),
          ...est.get(`${g.name}|${b.id}`),
        };
      }),
    }));
  };

  // The last rows sent: a running conversation whose steps could not be read this time keeps what
  // it showed, rather than a guess that would turn a waiting row back to running for one update.
  let lastRows: Record<string, NativeRowState> = {};
  const rowsFor = async (list: readonly SessionSummary[]): Promise<Record<string, NativeRowState>> => {
    const out: Record<string, NativeRowState> = {};
    const now = Date.now();
    // Subagents and swarm workers are conversations of their own that Antigravity shows inside the
    // one that started them, never in its list: they get no row, and count on that one's row.
    const kids = new Map<string, number>();
    for (const x of list) {
      if (!x.running || listed(x)) continue;
      const owner = ownerOf(list, x);
      if (owner) kids.set(owner, (kids.get(owner) ?? 0) + 1);
    }
    // Running conversations of the list only: a few at most, and their steps are cached by the tracker.
    for (const s of list.filter((x) => x.running && listed(x)).slice(0, 8)) {
      try {
        const steps = await tracker.steps(s);
        const sum = summarize(s, steps, { from: 0, to: now, now });
        const since = sum.state === 'waiting' ? sum.current?.since : s.lastUserInputAt;
        out[s.id] = {
          state: sum.state,
          ...(since ? { since } : {}),
          steps: sum.steps,
          ...(sum.plan ? { plan: { done: sum.plan.done, total: sum.plan.total } } : {}),
          ...(sum.current ? { current: { ...(sum.current.kind ? { kind: sum.current.kind } : {}), ...(sum.current.target ? { target: sum.current.target.slice(0, 120) } : {}) } } : {}),
          background: sum.backgroundTasks,
          ...(kids.get(s.id) ? { subagents: kids.get(s.id) } : {}),
        };
      } catch (error) {
        out[s.id] = lastRows[s.id] ?? { state: agentState(s), steps: s.stepCount, background: 0 };
        log.debug('native', `row ${s.id.slice(0, 8)}: ${(error as Error).message}`);
      }
    }
    lastRows = out;
    return out;
  };

  const groupsFor = (list: readonly SessionSummary[]): NativeFeed['groups'] => {
    const out: NativeFeed['groups'] = {};
    if (!deps.meta) return out;
    const byId = new Map(deps.meta.groups().map((g) => [g.id, g]));
    for (const s of list) {
      const gid = deps.meta.groupOf(s.id);
      const g = gid ? byId.get(gid) : undefined;
      if (g) out[s.id] = { name: g.name, color: g.color };
    }
    return out;
  };

  /**
   * Antigravity's own unread rule (its trajectory summaries): marked unread, or changed after the user
   * last opened it. Read from its annotation files. A conversation that changed is read again at once;
   * otherwise its file is checked, the ones that count as unread every few seconds (to catch a view that
   * just happened) and the rest every 20 seconds (to catch "Mark as unread" and unarchiving, which leave
   * the conversation as it was), and read again only when the check finds it changed since it was read.
   */
  const views = new Map<string, { modifiedAt?: string; steps: number; viewedAt?: string; marked: boolean; archived: boolean; checkedAt: number; readAt: number; size: number | null }>();
  const isUnread = (s: SessionSummary, v: { viewedAt?: string; marked: boolean } | undefined): boolean => {
    if (v?.marked) return true;
    const changed = Date.parse(s.modifiedAt ?? '');
    if (!Number.isFinite(changed)) return false;
    const seen = Date.parse(v?.viewedAt ?? '');
    return Math.floor(changed / 1000) > (Number.isFinite(seen) ? seen / 1000 : 0);
  };
  const fileState = (id: string) =>
    stat(join(paths.appDataDir, 'annotations', `${id}.pbtxt`)).then(
      (st) => ({ size: st.size, mtimeMs: st.mtimeMs }),
      () => null,
    );
  const unreadFor = async (list: readonly SessionSummary[], open: string | null): Promise<number | undefined> => {
    const shown = list.filter((s) => listed(s) && !s.running);
    const now = Date.now();
    const changed: SessionSummary[] = [];
    const due: SessionSummary[] = [];
    for (const s of shown) {
      const v = views.get(s.id);
      if (!v || v.modifiedAt !== s.modifiedAt || v.steps !== s.stepCount) changed.push(s);
      else if (now - v.checkedAt >= (!v.archived && isUnread(s, v) ? UNREAD_RECHECK_MS : READ_RECHECK_MS)) due.push(s);
    }
    // Longest unchecked first; a long list is checked over several feeds, never in one burst.
    due.sort((a, b) => views.get(a.id)!.checkedAt - views.get(b.id)!.checkedAt);
    const checks = due.slice(0, MAX_ANNOTATION_CHECKS);
    const states = new Map(await Promise.all([...changed, ...checks].map(async (s) => [s.id, await fileState(s.id)] as const)));
    const stale = changed.concat(
      checks.filter((s) => {
        const v = views.get(s.id)!;
        const st = states.get(s.id) ?? null;
        const same = st === null ? v.size === null : st.size === v.size && st.mtimeMs < v.readAt - MTIME_SLACK_MS;
        if (same) v.checkedAt = now;
        return !same;
      }),
    );
    if (stale.length) {
      // A file changed after this moment (give or take the file system's precision) is read again.
      const readAt = Date.now();
      const read = await readAnnotations(paths.appDataDir, stale.map((s) => s.id)).catch(() => null);
      if (!read) return undefined;
      for (const s of stale) {
        const n = read.get(s.id);
        views.set(s.id, { modifiedAt: s.modifiedAt, steps: s.stepCount, ...(n?.viewedAt ? { viewedAt: n.viewedAt } : {}), marked: !!n?.markedAsUnread, archived: !!n?.archived, checkedAt: now, readAt, size: states.get(s.id)?.size ?? null });
      }
    }
    // Conversations no longer listed are let go.
    if (views.size > shown.length + 100) {
      const listed = new Set(shown.map((s) => s.id));
      for (const id of views.keys()) if (!listed.has(id)) views.delete(id);
    }
    let count = 0;
    for (const s of shown) {
      const v = views.get(s.id);
      if (s.id !== open && !v?.archived && isUnread(s, v)) count++;
    }
    return count;
  };

  // The language server can be slow to answer while an agent works. A listing that failed is not
  // "nothing is running": the last good one stands in for a while, so the window's running light,
  // its sidebar rows and the phase orb do not switch off for one update and straight back on.
  let lastList: { at: number; list: SessionSummary[] } | null = null;
  const listing = async (): Promise<SessionSummary[]> => {
    try {
      const list = await deps.sessions();
      lastList = { at: Date.now(), list };
      return list;
    } catch (error) {
      log.debug('native', `session list: ${(error as Error).message}`);
      return lastList && Date.now() - lastList.at < LIST_STALE_MS ? lastList.list : [];
    }
  };

  return { listing, quota, rows: rowsFor, groups: groupsFor, unread: unreadFor };
}
