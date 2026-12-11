import { agentState, summarize } from '../../agents/tracker.js';
import { baseName, isAbsolutePath, isDirectory } from '../../core/git.js';
import { contextRunway } from '../../core/runway.js';
import { extractTurns } from '../../core/session-extract.js';
import { estimateCost } from '../../core/usage.js';
import { readAnnotations } from '../../host/annotations.js';
import { convertUsd, type NativeConversationFeed, type NativeTurnSummary, type NativeTurnUsage, type SessionSummary, type SessionTurn } from '../../shared/api.js';
import { activePricing } from '../../shared/pricing.js';
import { normaliseGenerations } from '../../telemetry/generations.js';
import { recentSpeed, taskOf, turnUsages } from './stats.js';
import type { NativeContext } from './types.js';

/** Turn summaries sent to a window: enough for the visible page and the palette. */
const MAX_SUMMARIES = 80;
const KEY_LEN = 40;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * The open conversation in the window's feed: its state and latest run, context and runway, tokens,
 * cost and speed, turn summaries, workspace and git, and its marks. Kept while nothing it depends on
 * changed; what the window changes itself (a star, a branch switch, the context target) is let go
 * with forget or clear.
 */
export function createConversationFeed(ctx: NativeContext) {
  const { deps, contexts, git } = ctx;
  const { adapter, settings, tracker, paths } = deps;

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

  return {
    read: conversationCached,
    /** Lets the conversation's panel go; with `marks`, its star and pin as well. */
    forget(id: string, marks = false): void {
      convCache.delete(id);
      if (marks) marksCache.delete(id);
    },
    /** Lets every panel go: they all depend on the context target. */
    clear(): void {
      convCache.clear();
    },
  };
}
