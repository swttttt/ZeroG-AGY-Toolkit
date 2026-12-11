import { spawn } from 'node:child_process';
import { activePricing } from '../shared/pricing.js';
import { existsSync } from 'node:fs';
import { lstat, mkdir, open, realpath, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { previewLocalFile } from '../core/file-preview.js';
import { cleanEnv, findAntigravityApp, findAntigravityExe } from '../native/launch.js';
import { isToolStep, type CompactStep } from '../agents/steps.js';
import { summarize, agentState, type AgentTracker } from '../agents/tracker.js';
import { buildContextReport } from '../core/context.js';
import { contextRunway } from '../core/runway.js';
import { baseName, isAbsolutePath, isDirectory, listGitBranches, readGitStatus, switchGitBranch } from '../core/git.js';
import { groupModels, weeklyPaceRef } from '../core/quota.js';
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
  tokensUsed,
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
import { copyToClipboard, openOrReveal, revealInFolder } from './reveal.js';
import { ContextCache } from './services/context.js';
import { GitCache } from './services/git.js';
import { QuotaForecasts } from './services/quota.js';
import { writeFileAtomic } from './store/atomic.js';
import type { QuotaHistory } from './store/quota-history.js';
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
  /** Opens a file in the system's default application; tests replace it so nothing opens. */
  /** 'revealed': opening would have run it, so it was shown in its folder instead. */
  openFile?: (path: string) => Promise<'ok' | 'revealed' | 'missing'>;
  /** Writes text to the OS clipboard as a fallback; tests replace it so nothing touches the host clipboard. */
  clipboard?: (text: string) => Promise<boolean>;
  /** Opens a local folder as a project in Antigravity; tests replace it so nothing spawns. */
  openProject?: (dir: string) => Promise<boolean>;
  /** The update manager, once it exists; without it the window shows no updates. */
  updates?: () => NativeUpdater | null;
  /** The API's own caches, so the window and the pages read a repository, a forecast or a conversation once; tests may leave them out. */
  git?: GitCache;
  forecasts?: QuotaForecasts;
  contexts?: ContextCache;
}

/** What Antigravity's window may do with ZeroG's updates: see them, install now, put off, skip. */
export interface NativeUpdater {
  forWindow(): NativeUpdate | null;
  updateNow(): Promise<unknown>;
  later(version: string): unknown;
  skip(version: string): unknown;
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

/** "name.ext", then "name (2).ext", "name (3).ext" … */
function numbered(filename: string, n: number): string {
  if (n < 2) return filename;
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : '';
  return `${stem} (${n})${ext}`;
}

function uniquePath(dir: string, filename: string): string {
  let path = join(dir, filename);
  for (let n = 2; existsSync(path) && n < 1000; n++) path = join(dir, numbered(filename, n));
  return path;
}

/** Whether `path` lies below `root` (both real paths). */
function below(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * Creates the file `path` with `data`, never over anything already there: an existing file or link,
 * even one that points nowhere, fails it with EEXIST instead of being written through. Exclusive
 * creation alone refuses a link on POSIX systems; looking first refuses one on Windows as well,
 * where creating a file is not promised to stop at a link. A write that fails takes the new file
 * away again.
 */
async function createNew(path: string, data: string | Uint8Array): Promise<void> {
  const taken = await lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );
  if (taken) throw Object.assign(new Error('the file exists'), { code: 'EEXIST' });
  const file = await open(path, 'wx');
  let written = false;
  try {
    await file.writeFile(data);
    written = true;
  } finally {
    await file.close().catch(() => {});
    if (!written) await rm(path, { force: true }).catch(() => {});
  }
}

/** A new file in `dir` named `filename`, or "name (2).ext" and on where that is taken; its name. */
async function saveNew(dir: string, filename: string, data: string | Uint8Array): Promise<string> {
  for (let n = 1; n < 1000; n++) {
    const name = numbered(filename, n);
    try {
      await createNew(join(dir, name), data);
      return name;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('no free file name');
}

/**
 * The workspace's .zerog/pasted folder, made where it is missing, as a real path. A cloned
 * repository can bring `.zerog` or `.zerog/pasted` as a link (a symlink, or a junction on Windows)
 * to a folder somewhere else: each folder on the way has to resolve to a folder inside the
 * workspace, or nothing is saved. The .gitignore that keeps the pastes out of git is only ever
 * created, never written over.
 */
async function pasteFolder(root: string): Promise<string> {
  const top = await realpath(root);
  let dir = top;
  for (const name of ['.zerog', 'pasted']) {
    const next = join(dir, name);
    await mkdir(next).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    const real = await realpath(next).catch(() => null);
    if (!real || !below(top, real) || !(await stat(real)).isDirectory()) throw new Error(`${relative(top, next).replace(/\\/g, '/')} in the workspace is not a folder inside it`);
    dir = real;
    if (name === '.zerog')
      await createNew(join(dir, '.gitignore'), PASTE_GITIGNORE).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
  }
  return dir;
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
  const { adapter, settings, tracker, log, routes, paths } = deps;
  const git = deps.git ?? new GitCache();
  const quotaForecasts = deps.forecasts ?? new QuotaForecasts({ history: () => deps.quotaHistory?.list() ?? [], lowAt: () => settings.get().quotaAlerts.lowAt });
  const contexts = deps.contexts ?? new ContextCache(deps.telemetry);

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

  // Turns change only with new steps; git is read again at most every 15 s (the shared cache may have a newer reading).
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
  const gitOf = (path: string) => git.status(path, 15_000);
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
      // The reading the attention list and the notifier share for this conversation.
      contexts.read(s, s.running ? 2000 : 15_000).catch(() => null),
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
      const lastStep = steps.at(-1);
      const lastAt = lastStep?.completedAt ?? lastStep?.startedAt ?? lastStep?.createdAt ?? s.modifiedAt;
      if (lastAt) feed.lastActivityAt = lastAt;
    } else if (s.modifiedAt) {
      feed.lastActivityAt = s.modifiedAt;
    }
    const records = meta ? normaliseGenerations(s.id, meta.metadata, meta.stepTimes) : [];
    if (meta) {
      const report = meta.report;
      if (report) {
        const target = settings.get().nativeUi.contextTarget;
        const effectiveMax = target > 0 ? target : report.max;
        const effectiveUtil = effectiveMax > 0 ? report.used / effectiveMax : report.utilization;
        const effectiveSev = effectiveUtil >= 0.85 ? 'critical' : effectiveUtil >= 0.7 ? 'warn' : effectiveUtil >= 0.5 ? 'notice' : 'ok';
        const effectiveCalls = report.avgGrowthPerCall > 0 && effectiveMax > report.used ? Math.floor((effectiveMax - report.used) / report.avgGrowthPerCall) : undefined;
        const runway = turns ? contextRunway(records, turns, { used: report.used, max: effectiveMax, lastCompactionAt: report.compactions.at(-1)?.before, running: s.running }) : undefined;
        feed.context = {
          used: report.used,
          max: effectiveMax,
          ...(target > 0 ? { target, nativeMax: report.max } : {}),
          utilization: effectiveUtil,
          severity: effectiveSev,
          ...(effectiveCalls !== undefined ? { callsUntilFull: effectiveCalls } : {}),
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
    const target = settings.get().nativeUi.contextTarget;
    const key = `${s.stepCount}|${s.modifiedAt ?? ''}|${s.status}|${s.title}|${target}`;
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

  /** Pastes this server saved, the only files "undo" may delete: the path the window got, and where it was written. */
  const pasted = new Map<string, string>();
  /** Saves a paste under the workspace's .zerog/pasted as a new file; the path in the workspace as the window knows it, and where it went. */
  const savePaste = async (root: string, filename: string, data: string | Uint8Array): Promise<{ path: string; rel: string }> => {
    const dir = await pasteFolder(root);
    const name = await saveNew(dir, filename, data);
    const path = join(root, '.zerog', 'pasted', name);
    pasted.set(path, join(dir, name));
    return { path, rel: relative(root, path).replace(/\\/g, '/') };
  };
  const reveal = deps.reveal ?? ((path: string) => revealInFolder(path));
  const openFile =
    deps.openFile ??
    (async (path: string) => {
      const result = await openOrReveal(path);
      return result === 'opened' ? 'ok' : result;
    });
  const clipboard = deps.clipboard ?? ((text: string) => copyToClipboard(text));
  const openProject =
    deps.openProject ??
    (async (dir: string): Promise<boolean> => {
      if (process.platform === 'darwin') {
        const app = await findAntigravityApp();
        if (!app) return false;
        const child = spawn('/usr/bin/open', ['-a', app, '--', dir], { detached: true, stdio: 'ignore', env: cleanEnv(process.env) });
        child.unref();
        return true;
      }
      const exe = await findAntigravityExe();
      if (!exe) return false;
      const child = spawn(exe, [dir], { detached: true, stdio: 'ignore', env: cleanEnv(process.env) });
      child.unref();
      return true;
    });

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
    const shown = list.filter((s) => !s.rootId && !s.running);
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
        days.push({ date, tokens: x ? tokensUsed(x) : 0, calls: x?.calls ?? 0 });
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
      const dates: Record<string, string> = {};
      const titles: Record<string, string> = {};
      for (const s of list) {
        if (s.createdAt) dates[s.id] = s.createdAt;
        if (s.id in rows && s.title) titles[s.id] = s.title;
      }
      return {
        quota: q,
        rows,
        groups: groupsFor(list),
        dates,
        titles,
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
          const limit = typeof args.limit === 'number' && args.limit >= 1 && args.limit <= 20 ? Math.round(args.limit) : 8;
          const kinds = Array.isArray(args.kinds) ? args.kinds.filter((k): k is 'message' | 'reply' | 'code' | 'command' | 'path' => ['message', 'reply', 'code', 'command', 'path'].includes(String(k))) : undefined;
          const { hits } = deps.index.find(q, titles, { limit, ...(kinds?.length ? { kinds } : {}) });
          return { sessions, hits: hits.map((h) => ({ id: h.sessionId, title: h.title, step: h.step, kind: h.kind, text: h.text.slice(0, 200) })) };
        }
        case 'calls': {
          const id = idArg(args);
          const s = (await deps.sessions()).find((x) => x.id === id);
          if (!s) throw new Error('conversation not found');
          const meta = await contexts.read(s, s.running ? 2000 : 15_000);
          return callsReply(normaliseGenerations(s.id, meta.metadata, meta.stepTimes));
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
              const meta = await deps.telemetry.metadata(cid, child?.running || s.running ? 2000 : 30_000);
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
        case 'forkAtStep': {
          const id = idArg(args);
          const step = typeof args.step === 'number' && Number.isInteger(args.step) && args.step >= 0 ? args.step : -1;
          if (step < 0) throw new Error('bad step');
          const reply = await callRoute(routes, 'POST /api/explorer/fork', {}, { id, step, confirm: true });
          const result = (reply.kind === 'json' ? reply.data : null) as ForkResult | null;
          return { id: result?.newId && isSessionId(result.newId) ? result.newId : null };
        }
        case 'createProject': {
          const path = typeof args.path === 'string' ? args.path.trim() : '';
          if (!path || !isAbsolutePath(path) || !(await isDirectory(path))) {
            return { ok: false, code: 'not_dir' };
          }
          const ok = await openProject(path);
          if (!ok) return { ok: false, code: 'no_app' };
          log.info('native', `opened dropped project folder ${baseName(path)}`);
          return { ok: true, path, name: baseName(path) };
        }
        case 'previewFile': {
          const path = typeof args.path === 'string' ? args.path.trim() : '';
          if (!path || !isAbsolutePath(path)) throw new Error('path must be absolute');
          return await previewLocalFile(path);
        }
        case 'aiTranslate': {
          const reply = await callRoute(routes, 'POST /api/ai/translate', {}, { text: args.text, targetLang: args.targetLang, kind: args.kind });
          return reply.kind === 'json' ? reply.data : null;
        }
        case 'aiComplete': {
          const reply = await callRoute(routes, 'POST /api/ai/complete', {}, { draft: args.draft, title: args.title, lang: args.lang });
          return reply.kind === 'json' ? reply.data : null;
        }
        case 'aiEnhancePrompt': {
          const reply = await callRoute(routes, 'POST /api/ai/enhance-prompt', {}, { draft: args.draft, lang: args.lang });
          return reply.kind === 'json' ? reply.data : null;
        }
        case 'pasteFile': {
          if (!settings.get().nativeUi.pasteToFile) return { ok: false, code: 'off' };
          const id = idArg(args);
          const rawName = typeof args.name === 'string' ? args.name.trim() : 'file.txt';
          const b64 = typeof args.contentBase64 === 'string' ? args.contentBase64 : '';
          if (!b64 || b64.length > 7_000_000) return { ok: false, code: 'size' };
          const list = await deps.sessions();
          const s = list.find((x) => x.id === id);
          const raw = s?.workspaces[0];
          const root = raw ? deps.workspacePath(list, raw) : '';
          if (!root || !isAbsolutePath(root) || !(await isDirectory(root))) return { ok: false, code: 'no_workspace' };
          const safe = cleanName(rawName);
          const data = Buffer.from(b64, 'base64');
          const { path, rel } = await savePaste(root, safe, data);
          log.info('native', `saved pasted file ${safe} (${data.length} B) for ${id.slice(0, 8)}`);
          return { ok: true, path, rel };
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
        case 'openFile': {
          const path = typeof args.path === 'string' ? args.path : '';
          if (!path) throw new Error('path is missing');
          const result = await openFile(path);
          if (result === 'missing') return { ok: false, code: 'missing' };
          return result === 'revealed' ? { ok: true, revealed: true } : { ok: true };
        }
        case 'clipboard': {
          const text = typeof args.text === 'string' ? args.text : '';
          if (!text) throw new Error('text is missing');
          const ok = await clipboard(text);
          return { ok };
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
          const { path } = await savePaste(root, pasteName(text), text);
          log.info('native', `saved a ${text.length}-character paste for ${id.slice(0, 8)}`);
          return { ok: true, path, lines: text.split('\n').length };
        }
        case 'pasteUndo': {
          const path = typeof args.path === 'string' ? args.path : '';
          // Never a file this server did not write itself, moments ago, at the user's paste; removed
          // where it was written, whatever the workspace's folders point at by now.
          const written = pasted.get(path);
          if (!written) return { ok: false, code: 'unknown' };
          pasted.delete(path);
          await rm(written, { force: true });
          return { ok: true };
        }
        case 'density': {
          const value = args.value === 'compact' ? 'compact' : args.value === 'native' ? 'native' : null;
          if (!value) throw new Error('bad density');
          await settings.update({ nativeUi: { ...settings.get().nativeUi, density: value } });
          return { ok: true };
        }
        case 'contextTarget': {
          const value = typeof args.value === 'number' ? args.value : Number(args.value);
          if (![0, 256_000, 500_000, 1_000_000].includes(value)) throw new Error('bad context target');
          await settings.update({ nativeUi: { ...settings.get().nativeUi, contextTarget: value } });
          convCache.clear();
          return { ok: true, value };
        }
        case 'gitBranches': {
          const id = idArg(args);
          const list = await deps.sessions();
          const s = list.find((x) => x.id === id);
          const raw = s?.workspaces[0];
          const path = raw ? deps.workspacePath(list, raw) : '';
          if (!path || !isAbsolutePath(path) || !(await isDirectory(path))) throw new Error('workspace not found');
          const [status, branches] = await Promise.all([readGitStatus(path), listGitBranches(path)]);
          return {
            ...(status.branch ? { current: status.branch } : {}),
            detached: status.detached,
            changed: status.staged + status.unstaged + status.untracked,
            branches,
            workspacePath: path,
          };
        }
        case 'gitSwitch': {
          const id = idArg(args);
          const branch = typeof args.branch === 'string' ? args.branch.trim() : '';
          if (!branch) throw new Error('branch is missing');
          const list = await deps.sessions();
          const s = list.find((x) => x.id === id);
          const raw = s?.workspaces[0];
          const path = raw ? deps.workspacePath(list, raw) : '';
          if (!path || !isAbsolutePath(path) || !(await isDirectory(path))) throw new Error('workspace not found');
          const res = await switchGitBranch(path, branch);
          git.invalidate(path);
          convCache.delete(id);
          log.info('native', `switched git branch in ${baseName(path)} to ${res.branch}`);
          return res;
        }
        case 'updateNow': {
          const updates = deps.updates?.();
          if (!updates) throw new Error('updates are not available here');
          await updates.updateNow();
          return { ok: true };
        }
        case 'updateLater':
        case 'updateSkip': {
          const updates = deps.updates?.();
          const version = typeof args.version === 'string' ? args.version.slice(0, 64) : '';
          if (!updates) throw new Error('updates are not available here');
          if (!isSemver(version)) throw new Error('version must be a version number');
          if (op === 'updateSkip') updates.skip(version);
          else updates.later(version);
          return { ok: true };
        }
        default:
          throw new Error(`unknown request ${op.slice(0, 40)}`);
      }
    },
  };
}
