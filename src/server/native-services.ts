import { activePricing } from '../shared/pricing.js';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isToolStep, type CompactStep } from '../agents/steps.js';
import { summarize, agentState, type AgentTracker } from '../agents/tracker.js';
import { buildContextReport } from '../core/context.js';
import { contextRunway } from '../core/runway.js';
import { baseName, isAbsolutePath, isDirectory, readGitStatus } from '../core/git.js';
import { analyzeBuckets, groupModels } from '../core/quota.js';
import { extractTurns } from '../core/session-extract.js';
import type { TelemetryService } from '../core/telemetry-service.js';
import { estimateCost, localDay, outputTps } from '../core/usage.js';
import type { HostAdapter } from '../host/adapter.js';
import { readAnnotations } from '../host/annotations.js';
import { isSessionId, type HostPaths } from '../host/paths.js';
import type { NativeServices } from '../native/bridge.js';
import { normaliseGenerations, type GenerationRecord } from '../telemetry/generations.js';
import {
  convertUsd,
  MAX_NATIVE_CALLS,
  MAX_SUBAGENT_ASK,
  MAX_TASK_TRAIL,
  type AgentSummary,
  type NativeSubagentStats,
  type NativeSubagentsReply,
  type NativeTodayReply,
  type UsageReport,
  type NativeTaskFeed,
  type NativeTrailStep,
  type PlanItem,
  type ToolKind,
  type AccountsResponse,
  type AccountSwitchCheck,
  type ForkResult,
  type HostSnapshot,
  type MetaPatchResult,
  type NativeAccounts,
  type NativeCall,
  type NativeCallsReply,
  type NativeConversationFeed,
  type NativeFeed,
  type NativeQuotaBucket,
  type NativeQuotaGroup,
  type NativeRowState,
  type NativeTurnSummary,
  type NativeTurnUsage,
  type NativeUpdate,
  type PromptHistoryResponse,
  type PromptsResponse,
  type SessionSummary,
  type SessionTurn,
} from '../shared/api.js';
import { HttpError, type Handler, type Reply } from './http.js';
import type { Logger } from './logger.js';
import { memo } from './route-util.js';
import { revealInFolder } from './reveal.js';
import { writeFileAtomic } from './store/atomic.js';
import { accountHash, type QuotaHistory } from './store/quota-history.js';
import type { SessionIndex } from './store/session-index.js';
import type { SessionMeta } from './store/session-meta.js';
import type { SettingsStore } from './store/settings.js';
import { isSemver } from '../update/semver.js';

export interface NativeServiceDeps {
  paths: HostPaths;
  adapter: HostAdapter;
  telemetry: TelemetryService;
  settings: SettingsStore;
  tracker: AgentTracker;
  log: Logger;
  routes: Map<string, Handler>;
  host: () => Promise<HostSnapshot>;
  sessions: () => Promise<SessionSummary[]>;
  /** Folder for a workspace name, as the Workspace page resolves it. */
  workspacePath: (list: readonly SessionSummary[], raw: string) => string;
  meta?: SessionMeta;
  index?: SessionIndex;
  /** Recorded quota readings, for the pace and forecast beside each bucket. */
  quotaHistory?: QuotaHistory;
  /** Where exports go when the user has no Downloads folder; tests point it elsewhere. */
  downloadsDir?: string;
  /** Shows a file in the system's file manager; tests replace it so nothing opens. */
  reveal?: (path: string) => Promise<'ok' | 'missing'>;
  /** The update manager, once it exists; without it the window shows no updates. */
  updates?: () => NativeUpdater | null;
}

/** What Antigravity's window may do with ZeroG's updates: see them, install now, put off. */
export interface NativeUpdater {
  forWindow(): NativeUpdate | null;
  updateNow(): Promise<unknown>;
  later(version: string): unknown;
}

/** Turn summaries sent to a window: enough for the visible page and the palette. */
const MAX_SUMMARIES = 80;
const KEY_LEN = 40;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Folder paths as Windows compares them: separators and case do not matter. */
const foldPath = (p: string) => p.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
const samePath = (a: string, b: string) => foldPath(a) === foldPath(b);
/** Prompt picks sent to a window: the palette shows these, the ZeroG page has the full list. */
const MAX_PROMPT_PICKS = 20;
const MAX_HISTORY_PICKS = 10;
/** Saved sign-ins change only when the user saves, removes or switches: re-read every 15 s. */
const ACCOUNTS_MS = 15_000;
/** Conversations counted as unread have their annotations read again at most this often (to catch a view). */
const UNREAD_RECHECK_MS = 5_000;
/** The others, at most this often: marking one unread or unarchiving it does not change the conversation. */
const READ_RECHECK_MS = 20_000;
/** How long a session list that could not be refreshed still stands in for the window's feed. */
const LIST_STALE_MS = 30_000;
/** The longest export the window copies to the clipboard; a longer one is saved as a file. */
const COPY_MAX_CHARS = 2_000_000;
/** The longest paste saved as a file (a log, a dump); past this the window pastes it as usual. */
const PASTE_MAX_CHARS = 5_000_000;
const PASTE_GITIGNORE = '# Written by ZeroG-AGY-Toolkit: pasted text saved for the agent to read. Not for git.\n*\n';

const pad2 = (n: number) => String(n).padStart(2, '0');
/** paste-20261206-193015 in local time, so the files sort by when they were pasted. */
function pasteName(text: string, at = new Date()): string {
  const stamp = `${at.getFullYear()}${pad2(at.getMonth() + 1)}${pad2(at.getDate())}-${pad2(at.getHours())}${pad2(at.getMinutes())}${pad2(at.getSeconds())}`;
  let json = false;
  if (/^\s*[[{]/.test(text)) {
    try {
      JSON.parse(text);
      json = true;
    } catch {
      // Not JSON after all: plain text.
    }
  }
  return `paste-${stamp}${json ? '.json' : '.txt'}`;
}
/** Today's usage changes with each call; the title bar asks again after this. */
const TODAY_MS = 60_000;
const ACCOUNT_ID = /^[0-9a-f]{12}$/;

/** Calls one of ZeroG's own routes, so in-window actions get the same checks as the ZeroG UI. */
async function callRoute(routes: Map<string, Handler>, key: string, query: Record<string, string> = {}, body?: unknown): Promise<Reply> {
  const handler = routes.get(key);
  if (!handler) throw new Error('not available');
  const [method, path] = key.split(' ') as [string, string];
  const url = new URL(`http://127.0.0.1${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return handler({ url, method, body: async () => body });
}

export function cleanName(name: string): string {
  // Windows forbids these; the rest of the name stays as the export route made it.
  // No separators and no leading dots, so the file always lands inside the chosen folder.
  let n = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^[.\s]+/, '')
    .slice(0, 180);
  // Device names (CON, NUL, COM1 …) are not files on Windows.
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = `_${n}`;
  return n || 'zerog-export';
}

function uniquePath(dir: string, filename: string): string {
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : '';
  let path = join(dir, filename);
  for (let n = 2; existsSync(path) && n < 1000; n++) path = join(dir, `${stem} (${n})${ext}`);
  return path;
}

const SPEED_SAMPLES = 5;
const median = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
};

/**
 * Output speed of the conversation's last few calls, as a median of the host's own timings.
 * One call alone is too noisy to show: a reply that was buffered and then delivered at once
 * reports a stream of a few milliseconds (252 tokens in 68 ms reads as 3,700 tok/s).
 */
export function recentSpeed(records: readonly GenerationRecord[]): NativeConversationFeed['speed'] | undefined {
  const picked: GenerationRecord[] = [];
  for (let i = records.length - 1; i >= 0 && picked.length < SPEED_SAMPLES; i--) {
    const r = records[i]!;
    if (outputTps(r) !== undefined) picked.push(r);
  }
  if (!picked.length) return undefined;
  const ttft = picked.flatMap((r) => (r.ttftMs !== undefined ? [r.ttftMs] : []));
  const latest = picked[0]!;
  return {
    tps: Math.round(median(picked.map((r) => outputTps(r)!)) * 10) / 10,
    samples: picked.length,
    ...(ttft.length ? { ttftMs: Math.round(median(ttft)) } : {}),
    ...(latest.time ? { at: latest.time } : {}),
    model: latest.modelLabel ?? latest.model,
  };
}

/** A turn's calls before the cost is converted to the display currency. */
export type TurnUsageUsd = Omit<NativeTurnUsage, 'cost'> & { usd?: number };

/**
 * Each turn's model calls, matched by step: a call belongs to the turn whose step range holds
 * the step it produced. Calls outside every range (a turn not in the list) are left out.
 */
export function turnUsages(
  records: readonly GenerationRecord[],
  turns: readonly { step: number; endStep: number }[],
  price: (r: GenerationRecord) => number | undefined,
): Array<TurnUsageUsd | undefined> {
  const order = turns.map((t, i) => ({ t, i })).sort((a, b) => a.t.step - b.t.step);
  const groups: GenerationRecord[][] = turns.map(() => []);
  for (const r of records) {
    if (r.stepIndex < 0) continue;
    let lo = 0;
    let hi = order.length - 1;
    let k = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (order[mid]!.t.step <= r.stepIndex) {
        k = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    if (k < 0 || r.stepIndex > order[k]!.t.endStep) continue;
    groups[order[k]!.i]!.push(r);
  }
  return groups.map((recs) => usageOf(recs, price));
}

/** Totals of a group of calls; the cost only when every call has a price, so a partial sum never shows. */
export function usageOf(recs: readonly GenerationRecord[], price: (r: GenerationRecord) => number | undefined): TurnUsageUsd | undefined {
  if (!recs.length) return undefined;
  const u: TurnUsageUsd = { calls: recs.length, input: 0, cacheRead: 0, output: 0, retries: 0, models: [] };
  const models = new Map<string, number>();
  const tps: number[] = [];
  const ttft: number[] = [];
  let usd = 0;
  let priced = true;
  for (const r of recs) {
    u.input += r.input;
    u.cacheRead += r.cacheRead;
    u.output += r.output;
    u.retries += r.retries;
    const label = r.modelLabel ?? r.model;
    models.set(label, (models.get(label) ?? 0) + 1);
    const speed = outputTps(r);
    if (speed !== undefined) tps.push(speed);
    if (r.ttftMs !== undefined) ttft.push(r.ttftMs);
    const c = price(r);
    if (c === undefined) priced = false;
    else usd += c;
  }
  u.models = [...models].map(([label, calls]) => ({ label, calls })).sort((a, b) => b.calls - a.calls);
  if (tps.length) u.tps = Math.round(median(tps) * 10) / 10;
  if (ttft.length) u.ttftMs = Math.round(median(ttft));
  if (priced) u.usd = usd;
  return u;
}

const TRAIL_TARGET_MAX = 120;

/**
 * The conversation's latest run, for the overview panel: the steps after the user's last message.
 * A plan counts only when the agent wrote it during this run; an older one may no longer apply.
 */
export function taskOf(steps: readonly CompactStep[], sum: Pick<AgentSummary, 'state' | 'current' | 'backgroundTasks'>): NativeTaskFeed | undefined {
  let at = -1;
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i]!.type === 'USER_INPUT') {
      at = i;
      break;
    }
  }
  if (at < 0) return undefined;
  const first = steps[at]!;
  const run = steps.slice(at + 1);
  const stopped = sum.state === 'idle';
  const tools: Partial<Record<ToolKind, number>> = {};
  const trail: NativeTrailStep[] = [];
  let errors = 0;
  let plan: PlanItem[] | undefined;
  for (const s of run) {
    if (s.plan) plan = s.plan;
    if (!isToolStep(s)) continue;
    const kind = s.kind ?? 'other';
    tools[kind] = (tools[kind] ?? 0) + 1;
    const failed = s.state === 'error' || (s.exitCode !== undefined && s.exitCode !== 0);
    if (failed) errors++;
    // A run that stopped leaves its unfinished steps behind: they did not complete.
    const open = s.state === 'running' || s.state === 'pending' || s.state === 'waiting';
    const state: NativeTrailStep['state'] = failed ? 'error' : open ? (stopped ? 'cancelled' : s.state === 'waiting' ? 'waiting' : 'running') : s.state === 'cancelled' ? 'cancelled' : 'done';
    const from = Date.parse(s.startedAt ?? s.createdAt ?? '');
    const to = Date.parse(s.completedAt ?? '');
    trail.push({
      step: s.index,
      kind,
      state,
      ...(s.target ? { target: s.target.slice(0, TRAIL_TARGET_MAX) } : {}),
      ...(Number.isFinite(from) && Number.isFinite(to) && to >= from ? { ms: to - from } : {}),
    });
  }
  const last = run.at(-1) ?? first;
  const lastAt = last.completedAt ?? last.startedAt ?? last.createdAt;
  const cur = sum.current;
  const live = sum.state === 'running' || sum.state === 'waiting';
  return {
    step: first.index,
    ...(first.createdAt ? { startedAt: first.createdAt } : {}),
    ...(lastAt ? { lastAt } : {}),
    steps: run.length,
    tools,
    errors,
    ...(plan ? { plan: { items: plan, done: plan.filter((p) => p.status === 'done').length, total: plan.length } } : {}),
    ...(live && cur
      ? {
          current: {
            ...(cur.kind ? { kind: cur.kind } : {}),
            ...(cur.target ? { target: cur.target.slice(0, TRAIL_TARGET_MAX) } : {}),
            ...(cur.since ? { since: cur.since } : {}),
            waiting: sum.state === 'waiting',
          },
        }
      : {}),
    trail: trail.slice(-MAX_TASK_TRAIL),
    earlier: Math.max(0, trail.length - MAX_TASK_TRAIL),
    background: sum.backgroundTasks,
  };
}

/** The conversation's latest calls for the in-window charts: per-call figures, nothing else. */
export function callsReply(records: readonly GenerationRecord[]): NativeCallsReply {
  const from = Math.max(0, records.length - MAX_NATIVE_CALLS);
  const calls = records.slice(from).map((r, i): NativeCall => {
    const speed = outputTps(r);
    return {
      n: from + i + 1,
      step: r.stepIndex,
      ...(r.time ? { at: r.time } : {}),
      model: r.modelLabel ?? r.model,
      input: r.input,
      cacheRead: r.cacheRead,
      output: r.output,
      ...(speed !== undefined ? { tps: Math.round(speed * 10) / 10 } : {}),
      ...(r.ttftMs !== undefined ? { ttftMs: r.ttftMs } : {}),
      retries: r.retries,
    };
  });
  return { calls, total: records.length };
}

export function createNativeServices(deps: NativeServiceDeps): NativeServices {
  const { adapter, telemetry, settings, tracker, log, routes, paths } = deps;

  // Pace and forecasts change only with a new reading or a new live value: worked out once per change.
  let forecastCache: { key: string; byBucket: Map<string, Pick<NativeQuotaBucket, 'pace' | 'forecast'>> } | null = null;
  const forecasts = (snap: HostSnapshot) => {
    const history = deps.quotaHistory?.list() ?? [];
    const key = `${history.length}|${history.at(-1)?.at ?? ''}|${JSON.stringify(snap.quota!.map((g) => g.buckets.map((b) => [b.remainingFraction, b.resetTime])))}`;
    if (forecastCache?.key === key) return forecastCache.byBucket;
    const byBucket = new Map<string, Pick<NativeQuotaBucket, 'pace' | 'forecast'>>();
    if (history.length) {
      const reports = analyzeBuckets({ groups: snap.quota!, snapshots: history, account: accountHash(snap.account?.email), records: [], sessions: new Map(), now: Date.now(), lowAt: settings.get().quotaAlerts.lowAt });
      for (const r of reports) {
        const p = r.pace;
        byBucket.set(r.key, {
          ...(p ? { pace: { perHour: p.perHour, low: p.low, high: p.high, points: p.points, spanHours: p.spanHours } } : {}),
          ...(r.forecast ? { forecast: r.forecast } : {}),
        });
      }
    }
    forecastCache = { key, byBucket };
    return byBucket;
  };
  const quota = async (): Promise<NativeQuotaGroup[] | null> => {
    const snap = await deps.host().catch(() => null);
    if (!snap?.quota) return null;
    const est = forecasts(snap);
    return snap.quota.map((g) => ({
      name: g.name,
      models: groupModels(g.description),
      buckets: g.buckets.map((b): NativeQuotaBucket => ({ window: b.window, remaining: b.remainingFraction, ...(b.resetTime ? { resetAt: b.resetTime } : {}), ...est.get(`${g.name}|${b.id}`) })),
    }));
  };

  // The last rows sent: a running conversation whose steps could not be read this time keeps what
  // it showed, rather than a guess that would turn a waiting row back to running for one update.
  let lastRows: Record<string, NativeRowState> = {};
  const rowsFor = async (list: readonly SessionSummary[]): Promise<Record<string, NativeRowState>> => {
    const out: Record<string, NativeRowState> = {};
    const now = Date.now();
    // Subagents are conversations of their own that Antigravity lists with the conversation as their root.
    const kids = (id: string) => list.filter((x) => x.rootId === id && x.running).length;
    // Running conversations only: a few at most, and their steps are cached by the tracker.
    for (const s of list.filter((x) => x.running).slice(0, 8)) {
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
          ...(kids(s.id) ? { subagents: kids(s.id) } : {}),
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

  // Turns change only with new steps; git is re-read at most every 15 s.
  const turnCache = new Map<string, { key: string; turns: SessionTurn[] }>();
  const turnsOf = async (s: SessionSummary): Promise<SessionTurn[]> => {
    const key = `${s.stepCount}|${s.modifiedAt ?? ''}`;
    const hit = turnCache.get(s.id);
    if (hit?.key === key) return hit.turns;
    const turns = settings.get().sessionIndex && deps.index ? (await deps.index.ensure(s)).turns : extractTurns(await adapter.steps(s.id, 0));
    if (turnCache.size > 8) turnCache.delete(turnCache.keys().next().value!);
    turnCache.set(s.id, { key, turns });
    return turns;
  };
  const gitCache = new Map<string, () => Promise<Awaited<ReturnType<typeof readGitStatus>>>>();
  const gitOf = (path: string) => {
    let load = gitCache.get(path);
    if (!load) {
      if (gitCache.size > 10) gitCache.clear();
      load = memo(15_000, () => readGitStatus(path));
      gitCache.set(path, load);
    }
    return load();
  };
  const marksCache = new Map<string, { at: number; starred: boolean; pinned: boolean }>();
  const marksOf = async (id: string) => {
    const hit = marksCache.get(id);
    if (hit && Date.now() - hit.at < 10_000) return hit;
    const n = (await readAnnotations(paths.appDataDir, [id]).catch(() => new Map())).get(id);
    const value = { at: Date.now(), starred: Boolean(n?.starred), pinned: Boolean(n?.pinned) };
    if (marksCache.size > 200) marksCache.clear();
    marksCache.set(id, value);
    return value;
  };

  const conversation = async (s: SessionSummary, list: readonly SessionSummary[]): Promise<NativeConversationFeed> => {
    const feed: NativeConversationFeed = {
      id: s.id,
      title: s.title,
      state: agentState(s),
      stepCount: s.stepCount,
      turns: 0,
      ...(s.createdAt ? { createdAt: s.createdAt } : {}),
      ...(s.modifiedAt ? { modifiedAt: s.modifiedAt } : {}),
      marks: { starred: false, pinned: false },
      summaries: [],
    };
    const [meta, steps, turns, marks] = await Promise.all([
      telemetry.metadata(s.id, s.running ? 2000 : 15_000).catch(() => null),
      tracker.steps(s).catch(() => null),
      turnsOf(s).catch(() => null),
      marksOf(s.id),
    ]);
    feed.marks = { starred: marks.starred, pinned: marks.pinned };
    if (steps) {
      const now = Date.now();
      const sum = summarize(s, steps, { from: 0, to: now, now });
      if (s.running) feed.state = sum.state;
      const task = taskOf(steps, { ...sum, state: s.running ? sum.state : 'idle' });
      if (task) feed.task = task;
    }
    const records = meta ? normaliseGenerations(s.id, meta.metadata, meta.stepTimes) : [];
    if (meta) {
      const report = buildContextReport(s, meta.metadata, meta.stepTimes);
      if (report) {
        const runway = turns ? contextRunway(records, turns, { used: report.used, max: report.max, lastCompactionAt: report.compactions.at(-1)?.before, running: s.running }) : undefined;
        feed.context = {
          used: report.used,
          max: report.max,
          utilization: report.utilization,
          severity: report.health.severity,
          ...(report.callsUntilFull !== undefined ? { callsUntilFull: report.callsUntilFull } : {}),
          ...(runway ? { runway } : {}),
          compactions: report.compactions.length,
          ...(report.model ? { model: report.model } : {}),
          source: report.source,
          ...(report.groups.length ? { parts: report.groups.map((g) => ({ type: g.type, tokens: g.tokens })) } : {}),
          ...(report.series.at(-1)?.time ? { at: report.series.at(-1)!.time } : {}),
        };
      }
      if (records.length) {
        const tokens = { input: 0, output: 0, cacheRead: 0, calls: records.length };
        let usd = 0;
        let priced = true;
        const pricing = activePricing(settings.get());
        for (const r of records) {
          tokens.input += r.input;
          tokens.output += r.output;
          tokens.cacheRead += r.cacheRead;
          const c = estimateCost(r, pricing);
          if (c === undefined) priced = false;
          else usd += c;
        }
        feed.tokens = tokens;
        // A cost is shown only when every call has a price: a partial sum would mislead.
        if (priced && pricing.length) feed.cost = convertUsd(usd, settings.get());
        const speed = recentSpeed(records);
        if (speed) feed.speed = speed;
      }
    }
    if (turns) {
      feed.turns = turns.length;
      const errorsAt = new Map<number, number>();
      for (const st of steps ?? []) if (st.state === 'error' || (st.exitCode !== undefined && st.exitCode !== 0)) errorsAt.set(st.index, 1);
      const recent = turns.slice(-MAX_SUMMARIES);
      const pricing = activePricing(settings.get());
      const usages = records.length ? turnUsages(records, recent, (r) => (pricing.length ? estimateCost(r, pricing) : undefined)) : [];
      feed.summaries = recent.map((t, k): NativeTurnSummary => {
        let errors = 0;
        for (const [i] of errorsAt) if (i >= t.step && i <= t.endStep) errors++;
        const u = usages[k];
        let usage: NativeTurnUsage | undefined;
        if (u) {
          const { usd, ...rest } = u;
          usage = { ...rest, ...(usd !== undefined ? { cost: convertUsd(usd, settings.get()) } : {}) };
        }
        return {
          index: t.index,
          key: norm(t.prompt).slice(0, KEY_LEN),
          step: t.step,
          endStep: t.endStep,
          steps: t.steps,
          tools: t.tools,
          errors,
          ...(t.durationMs !== undefined ? { durationMs: t.durationMs } : {}),
          ...(usage ? { usage } : {}),
        };
      });
    }
    const raw = s.workspaces[0];
    if (raw) {
      const path = deps.workspacePath(list, raw);
      feed.workspace = { path, name: baseName(path) };
      if (isAbsolutePath(path) && (await isDirectory(path))) {
        try {
          const g = await gitOf(path);
          feed.git = {
            ...(g.branch ? { branch: g.branch } : {}),
            detached: g.detached,
            ...(g.ahead !== undefined ? { ahead: g.ahead } : {}),
            ...(g.behind !== undefined ? { behind: g.behind } : {}),
            changed: g.staged + g.unstaged + g.untracked,
            conflicts: g.conflicts,
          };
        } catch (error) {
          // Not a repository is normal; other failures are shown as such.
          const code = (error as { code?: string }).code;
          if (code !== 'not-repo') feed.git = { error: code ?? 'failed' };
        }
      }
    }
    return feed;
  };

  const convCache = new Map<string, { key: string; at: number; value: NativeConversationFeed }>();
  const conversationCached = async (s: SessionSummary, list: readonly SessionSummary[]) => {
    const key = `${s.stepCount}|${s.modifiedAt ?? ''}|${s.status}|${s.title}`;
    const hit = convCache.get(s.id);
    // Running: refresh every few seconds. Idle: when the conversation changes, and now and then for git.
    const ttl = s.running ? 2500 : 20_000;
    if (hit && hit.key === key && Date.now() - hit.at < ttl) return hit.value;
    const value = await conversation(s, list);
    if (convCache.size > 6) convCache.delete(convCache.keys().next().value!);
    convCache.set(s.id, { key, at: Date.now(), value });
    return value;
  };

  /** One conversation through the export route, with ZeroG's options (thinking, tool calls). */
  async function exportReply(id: string, format: 'md' | 'json', opts: { thinking: boolean; tools: boolean }) {
    const reply = await callRoute(routes, 'GET /api/explorer/export', { format, ids: id, thinking: opts.thinking ? '1' : '0', tools: opts.tools ? '1' : '0' });
    if (reply.kind !== 'file') throw new Error('export failed');
    return reply;
  }

  /** Pastes this server saved, the only files "undo" may delete. */
  const pasted = new Set<string>();
  const reveal = deps.reveal ?? ((path: string) => revealInFolder(path));

  async function exportFile(id: string, format: 'md' | 'json', opts: { thinking: boolean; tools: boolean }): Promise<{ path: string }> {
    const reply = await exportReply(id, format, opts);
    let dir = deps.downloadsDir ?? join(homedir(), 'Downloads');
    if (!(await isDirectory(dir))) dir = join(paths.dataDir, 'exports');
    const path = uniquePath(dir, cleanName(reply.filename));
    await writeFileAtomic(path, reply.data);
    log.info('native', `exported ${id.slice(0, 8)} as ${format}`);
    return { path };
  }

  // Accounts with a saved sign-in, for the palette and the quota card. Only where switching works.
  let accountsCache: { at: number; value: Promise<NativeAccounts | null> } | null = null;
  const accountsFeed = (): Promise<NativeAccounts | null> => {
    if (accountsCache && Date.now() - accountsCache.at < ACCOUNTS_MS) return accountsCache.value;
    const value = callRoute(routes, 'GET /api/accounts')
      .then((reply): NativeAccounts | null => {
        const data = reply.kind === 'json' ? (reply.data as AccountsResponse) : null;
        if (!data?.vault.supported) return null;
        const saved = new Set(data.vault.saved);
        const cur = data.current?.id;
        const label = (a: AccountsResponse['accounts'][number]) => a.note?.trim() || a.masked;
        const curRec = data.accounts.find((a) => a.id === cur);
        const job = data.switchJob;
        return {
          ...(curRec ? { current: label(curRec) } : {}),
          others: data.accounts
            .filter((a) => a.id !== cur && saved.has(a.id))
            .map((a) => ({ id: a.id, label: label(a), ...(a.plan?.name ? { plan: a.plan.name } : {}), ...(a.quota ? { quota: a.quota } : {}) })),
          busy: !!job && ['starting', 'closing', 'swapping', 'verifying'].includes(job.state),
        };
      })
      .catch(() => null);
    accountsCache = { at: Date.now(), value };
    return value;
  };

  /**
   * Antigravity's own unread rule (its trajectory summaries): marked unread, or changed after the user
   * last opened it. Read from its annotation files; a file is read again when the conversation changed
   * since, the ones that count as unread every few seconds (to catch a view that just happened) and the
   * rest every 20 seconds (to catch "Mark as unread" and unarchiving, which leave the conversation as it was).
   */
  const views = new Map<string, { modifiedAt?: string; viewedAt?: string; marked: boolean; archived: boolean; readAt: number }>();
  const isUnread = (s: SessionSummary, v: { viewedAt?: string; marked: boolean } | undefined): boolean => {
    if (v?.marked) return true;
    const changed = Date.parse(s.modifiedAt ?? '');
    if (!Number.isFinite(changed)) return false;
    const seen = Date.parse(v?.viewedAt ?? '');
    return Math.floor(changed / 1000) > (Number.isFinite(seen) ? seen / 1000 : 0);
  };
  const unreadFor = async (list: readonly SessionSummary[], open: string | null): Promise<number | undefined> => {
    const shown = list.filter((s) => !s.rootId && !s.running);
    const now = Date.now();
    const stale = shown.filter((s) => {
      const v = views.get(s.id);
      if (!v || v.modifiedAt !== s.modifiedAt) return true;
      return now - v.readAt >= (!v.archived && isUnread(s, v) ? UNREAD_RECHECK_MS : READ_RECHECK_MS);
    });
    if (stale.length) {
      const read = await readAnnotations(paths.appDataDir, stale.map((s) => s.id)).catch(() => null);
      if (!read) return undefined;
      for (const s of stale) {
        const n = read.get(s.id);
        views.set(s.id, { modifiedAt: s.modifiedAt, ...(n?.viewedAt ? { viewedAt: n.viewedAt } : {}), marked: !!n?.markedAsUnread, archived: !!n?.archived, readAt: now });
      }
    }
    let count = 0;
    for (const s of shown) {
      const v = views.get(s.id);
      if (s.id !== open && !v?.archived && isUnread(s, v)) count++;
    }
    return count;
  };

  /** Today's usage for the title bar: the Usage page's own figures for today and the last 7 days. */
  let todayCache: { at: number; value: Promise<NativeTodayReply> } | null = null;
  const todayFeed = (): Promise<NativeTodayReply> => {
    if (todayCache && Date.now() - todayCache.at < TODAY_MS) return todayCache.value;
    const value = Promise.all([callRoute(routes, 'GET /api/usage', { range: 'today' }), callRoute(routes, 'GET /api/usage', { range: '7d' })]).then(([d, w]): NativeTodayReply => {
      const day = d.kind === 'json' ? (d.data as UsageReport) : null;
      const week = w.kind === 'json' ? (w.data as UsageReport) : null;
      if (!day || !week) throw new Error('usage not available');
      const s = settings.get();
      const t = day.totals;
      const byDate = new Map(week.daily.map((x) => [x.date, x]));
      const days: NativeTodayReply['days'] = [];
      for (let i = 6; i >= 0; i--) {
        // Calendar days, not 24-hour steps, so a daylight-saving change never skips or repeats a date.
        const at = new Date();
        at.setHours(12, 0, 0, 0);
        at.setDate(at.getDate() - i);
        const date = localDay(at);
        const x = byDate.get(date);
        days.push({ date, tokens: x ? x.input + x.cacheRead + x.output : 0, calls: x?.calls ?? 0 });
      }
      return {
        today: { calls: t.calls, input: t.input, cacheRead: t.cacheRead, output: t.output },
        ...(day.estimatedCostUsd !== undefined && activePricing(s).length ? { cost: convertUsd(day.estimatedCostUsd, s) } : {}),
        partial: day.unpricedModels.length > 0,
        days,
        at: new Date().toISOString(),
      };
    });
    value.catch(() => {
      if (todayCache?.value === value) todayCache = null;
    });
    todayCache = { at: Date.now(), value };
    return value;
  };

  const idArg = (args: Record<string, unknown>): string => {
    const id = args.id;
    if (typeof id !== 'string' || !isSessionId(id)) throw new Error('bad conversation id');
    return id;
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

  return {
    async feed(conversationId) {
      const list = await listing();
      const [q, rows, accounts, unread] = await Promise.all([
        quota(),
        rowsFor(list),
        accountsFeed(),
        settings.get().nativeUi.titleUnread ? unreadFor(list, conversationId).catch(() => undefined) : Promise.resolve(undefined),
      ]);
      const current = conversationId ? list.find((s) => s.id === conversationId) : undefined;
      let update: NativeUpdate | null = null;
      try {
        update = deps.updates?.()?.forWindow() ?? null;
      } catch (error) {
        log.debug('native', `update: ${(error as Error).message}`);
      }
      return {
        quota: q,
        rows,
        groups: groupsFor(list),
        ...(accounts ? { accounts } : {}),
        ...(unread !== undefined ? { unread } : {}),
        ...(update ? { update } : {}),
        conversation: current ? await conversationCached(current, list).catch((error) => {
          log.debug('native', `feed ${current.id.slice(0, 8)}: ${(error as Error).message}`);
          return null;
        }) : null,
      };
    },

    async call(op, args) {
      switch (op) {
        case 'palette': {
          const q = typeof args.q === 'string' ? args.q.trim().slice(0, 200) : '';
          const list = await deps.sessions();
          const recency = (s: SessionSummary) => (s.lastUserInputAt && (s.modifiedAt ?? '') < s.lastUserInputAt ? s.lastUserInputAt : (s.modifiedAt ?? ''));
          const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
          const sessions = list
            .filter((s) => terms.every((t) => s.title.toLowerCase().includes(t)))
            .sort((a, b) => Number(b.running) - Number(a.running) || recency(b).localeCompare(recency(a)))
            .slice(0, 8)
            .map((s) => ({ id: s.id, title: s.title || s.id.slice(0, 8), ...(s.workspaces[0] ? { workspace: baseName(s.workspaces[0]) } : {}), running: s.running }));
          if (!q) return { sessions, hits: [] };
          if (!settings.get().sessionIndex || !deps.index) return { sessions, hits: [], indexOff: true };
          const titles = new Map(list.map((s) => [s.id, s.title]));
          const { hits } = deps.index.find(q, titles, { limit: 8 });
          return { sessions, hits: hits.map((h) => ({ id: h.sessionId, title: h.title, step: h.step, kind: h.kind, text: h.text.slice(0, 200) })) };
        }
        case 'calls': {
          const id = idArg(args);
          const s = (await deps.sessions()).find((x) => x.id === id);
          if (!s) throw new Error('conversation not found');
          const meta = await telemetry.metadata(s.id, s.running ? 2000 : 15_000);
          return callsReply(meta ? normaliseGenerations(s.id, meta.metadata, meta.stepTimes) : []);
        }
        case 'today':
          return todayFeed();
        case 'subagents': {
          const id = idArg(args);
          const list = await deps.sessions();
          const s = list.find((x) => x.id === id);
          if (!s) throw new Error('conversation not found');
          const want = (Array.isArray(args.ids) ? args.ids : []).filter((x): x is string => isSessionId(x)).map((x) => x.toLowerCase());
          // Only subagents of this conversation: started or managed in its steps, or loaded with it as their root.
          const own = new Set<string>();
          for (const st of (await tracker.steps(s).catch(() => null)) ?? []) for (const c of st.children ?? []) own.add(c);
          for (const x of list) if (x.rootId === id) own.add(x.id);
          const pricing = activePricing(settings.get());
          const price = (r: GenerationRecord) => (pricing.length ? estimateCost(r, pricing) : undefined);
          const items: NativeSubagentStats[] = [];
          for (const cid of [...new Set(want)].filter((x) => own.has(x)).slice(0, MAX_SUBAGENT_ASK)) {
            const child = list.find((x) => x.id === cid);
            try {
              const meta = await telemetry.metadata(cid, child?.running || s.running ? 2000 : 30_000);
              const records = normaliseGenerations(cid, meta.metadata, meta.stepTimes);
              const u = usageOf(records, price);
              if (!u) continue;
              const { usd, ...rest } = u;
              const report = buildContextReport(child ?? { id: cid, title: '', status: 'IDLE', running: false, stepCount: 0, workspaces: [] }, meta.metadata, meta.stepTimes);
              const at = records.at(-1)?.time;
              items.push({
                id: cid,
                ...rest,
                ...(usd !== undefined && pricing.length ? { cost: convertUsd(usd, settings.get()) } : {}),
                ...(report ? { context: { used: report.used, max: report.max, utilization: report.utilization, severity: report.health.severity } } : {}),
                ...(at ? { at } : {}),
              });
            } catch (error) {
              log.debug('native', `subagent ${cid.slice(0, 8)}: ${(error as Error).message}`);
            }
          }
          return { items } satisfies NativeSubagentsReply;
        }
        case 'export': {
          const format = args.format === 'json' ? 'json' : args.format === 'md' ? 'md' : null;
          if (!format) throw new Error('bad format');
          const opts = { thinking: args.thinking === true, tools: args.tools !== false };
          if (args.copy !== true) return exportFile(idArg(args), format, opts);
          const reply = await exportReply(idArg(args), format, opts);
          // The clipboard is not the place for a book: past this, the window offers the file instead.
          if (reply.data.length > COPY_MAX_CHARS) return { tooLarge: true };
          return { text: reply.data };
        }
        case 'mark': {
          const id = idArg(args);
          if (typeof args.starred !== 'boolean') throw new Error('starred must be true or false');
          const reply = await callRoute(routes, 'POST /api/explorer/marks', {}, { ids: [id], starred: args.starred });
          const result = (reply.kind === 'json' ? reply.data : null) as MetaPatchResult | null;
          marksCache.delete(id);
          convCache.delete(id);
          const ok = Boolean(result?.updated.includes(id));
          return ok ? { ok } : { ok, code: result?.failed.find((f) => f.id === id)?.error ?? 'failed' };
        }
        case 'fork': {
          const id = idArg(args);
          const s = (await deps.sessions()).find((x) => x.id === id);
          if (!s || s.stepCount < 1) throw new Error('conversation not found');
          // The window asked the user in its own dialog before sending this.
          const reply = await callRoute(routes, 'POST /api/explorer/fork', {}, { id, step: s.stepCount - 1, confirm: true });
          const result = (reply.kind === 'json' ? reply.data : null) as ForkResult | null;
          return { id: result?.newId && isSessionId(result.newId) ? result.newId : null };
        }
        case 'prompts': {
          const q = typeof args.q === 'string' ? args.q.trim().slice(0, 200) : '';
          const project = typeof args.project === 'string' ? args.project : '';
          const reply = await callRoute(routes, 'GET /api/prompts');
          const all = reply.kind === 'json' ? (reply.data as PromptsResponse).templates : [];
          const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
          const ownProject = (p?: string) => Boolean(p && project && samePath(p, project));
          const templates = all
            // Another project's templates stay out of this window.
            .filter((t) => !t.project || ownProject(t.project))
            .filter((t) => terms.every((term) => `${t.title}\n${t.body}`.toLowerCase().includes(term)))
            .sort((a, b) => Number(b.favorite) - Number(a.favorite) || Number(ownProject(b.project)) - Number(ownProject(a.project)) || b.uses - a.uses)
            .slice(0, MAX_PROMPT_PICKS)
            .map((t) => ({ id: t.id, title: t.title, body: t.body, favorite: t.favorite, ...(t.project ? { project: t.project } : {}), variables: t.variables }));
          if (args.history !== true) return { templates, history: [] };
          const h = await callRoute(routes, 'GET /api/prompts/history', { q, limit: String(MAX_HISTORY_PICKS) });
          const data = h.kind === 'json' ? (h.data as PromptHistoryResponse) : null;
          return {
            templates,
            history: (data?.items ?? []).map((i) => ({ text: i.text, title: i.title, count: i.count })),
            ...(data?.indexOff ? { indexOff: true } : {}),
          };
        }
        case 'promptUsed': {
          if (typeof args.id !== 'string') throw new Error('id is missing');
          await callRoute(routes, 'POST /api/prompts/used', {}, { id: args.id });
          return { ok: true };
        }
        case 'accountCheck': {
          const reply = await callRoute(routes, 'GET /api/accounts/switch-check');
          const data = (reply.kind === 'json' ? reply.data : null) as AccountSwitchCheck | null;
          return { running: data?.running ?? 0 };
        }
        case 'switchAccount': {
          const mode = args.mode === 'add' ? 'add' : args.mode === 'switch' ? 'switch' : null;
          if (!mode) throw new Error('bad mode');
          if (mode === 'switch' && (typeof args.to !== 'string' || !ACCOUNT_ID.test(args.to))) throw new Error('bad account id');
          try {
            // The window asked the user in its own dialog before sending this, running tasks included.
            await callRoute(routes, 'POST /api/accounts/switch', {}, { mode, ...(mode === 'switch' ? { to: args.to } : {}), confirm: true, force: args.force === true });
          } catch (error) {
            if (error instanceof HttpError && error.code) return { ok: false, code: error.code };
            throw error;
          }
          accountsCache = null;
          log.info('native', `account ${mode} started from the window`);
          return { ok: true };
        }
        case 'reveal': {
          const path = typeof args.path === 'string' ? args.path : '';
          if (!path) throw new Error('path is missing');
          const result = await reveal(path);
          return result === 'ok' ? { ok: true } : { ok: false, code: 'missing' };
        }
        case 'paste': {
          // Only with "long pastes as files" on: the window checks too, this keeps an old window honest.
          if (!settings.get().nativeUi.pasteToFile) return { ok: false, code: 'off' };
          const id = idArg(args);
          const text = typeof args.text === 'string' ? args.text : '';
          if (!text.trim() || text.length > PASTE_MAX_CHARS) return { ok: false, code: 'size' };
          const list = await deps.sessions();
          const s = list.find((x) => x.id === id);
          const raw = s?.workspaces[0];
          const root = raw ? deps.workspacePath(list, raw) : '';
          // Only into the conversation's own local folder, where the agent can read it without asking.
          if (!root || !isAbsolutePath(root) || !(await isDirectory(root))) return { ok: false, code: 'no_workspace' };
          const dir = join(root, '.zerog', 'pasted');
          await mkdir(dir, { recursive: true });
          const ignore = join(root, '.zerog', '.gitignore');
          if (!existsSync(ignore)) await writeFileAtomic(ignore, PASTE_GITIGNORE);
          const path = uniquePath(dir, pasteName(text));
          await writeFileAtomic(path, text);
          pasted.add(path);
          log.info('native', `saved a ${text.length}-character paste for ${id.slice(0, 8)}`);
          return { ok: true, path, lines: text.split('\n').length };
        }
        case 'pasteUndo': {
          const path = typeof args.path === 'string' ? args.path : '';
          // Never a file this server did not write itself, moments ago, at the user's paste.
          if (!pasted.has(path)) return { ok: false, code: 'unknown' };
          pasted.delete(path);
          await rm(path, { force: true });
          return { ok: true };
        }
        case 'density': {
          const value = args.value === 'compact' ? 'compact' : args.value === 'native' ? 'native' : null;
          if (!value) throw new Error('bad density');
          await settings.update({ nativeUi: { ...settings.get().nativeUi, density: value } });
          return { ok: true };
        }
        case 'updateNow': {
          const updates = deps.updates?.();
          if (!updates) throw new Error('updates are not available here');
          await updates.updateNow();
          return { ok: true };
        }
        case 'updateLater': {
          const updates = deps.updates?.();
          const version = typeof args.version === 'string' ? args.version.slice(0, 64) : '';
          if (!updates) throw new Error('updates are not available here');
          if (!isSemver(version)) throw new Error('version must be a version number');
          updates.later(version);
          return { ok: true };
        }
        default:
          throw new Error(`unknown request ${op.slice(0, 40)}`);
      }
    },
  };
}
