import type { AccountEvent, PriceRule, SessionSummary, UsageFacet, UsageFacets, UsageFilters, UsageRequest, UsageRequestFlag, UsageRequestSort } from '../shared/api.js';
import type { GenerationRecord } from '../telemetry/generations.js';
import { estimateCost, outputTps, recordTime } from './usage.js';

/**
 * Cache drop: the previous call of the same conversation was served mostly from the cache and
 * this one mostly was not, on a prompt big enough for that to cost something. A compaction
 * rewrites the prompt and empties the cache by design, so it is flagged as a compaction instead.
 */
export const CACHE_DROP = { prevAtLeast: 0.5, nowBelow: 0.2, minPrompt: 8000 } as const;

const hitOf = (r: Pick<GenerationRecord, 'input' | 'cacheRead'>) => {
  const prompt = r.input + r.cacheRead;
  return prompt > 0 ? r.cacheRead / prompt : undefined;
};

/** Account timeline from ZeroG's own sign-in log: who was signed in from when (null = nobody). */
export interface AccountTimeline {
  at(time: number): string | null | undefined;
  /** First moment the log covers; calls before it have no known account. */
  since?: number;
}

export function accountTimeline(events: readonly AccountEvent[]): AccountTimeline {
  const points: { t: number; account: string | null }[] = [];
  for (const e of [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const t = Date.parse(e.at);
    if (!Number.isFinite(t)) continue;
    if ((e.kind === 'first-seen' || e.kind === 'signed-in' || e.kind === 'switched') && e.account) points.push({ t, account: e.account });
    else if (e.kind === 'signed-out') points.push({ t, account: null });
  }
  return {
    since: points[0]?.t,
    at(time: number) {
      // Last change at or before the call; before the first entry nothing is known.
      let lo = 0;
      let hi = points.length - 1;
      let found: { account: string | null } | undefined;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid]!.t <= time) {
          found = points[mid];
          lo = mid + 1;
        } else hi = mid - 1;
      }
      return found ? found.account : undefined;
    },
  };
}

/** Every call as a row, with the flags that need the previous call of its conversation. */
export function buildRequests(
  records: readonly GenerationRecord[],
  sessions: ReadonlyMap<string, SessionSummary>,
  opts: { pricing: readonly PriceRule[]; accounts?: AccountTimeline; localDevice?: string; deviceName?: (id: string) => string },
): UsageRequest[] {
  const bySession = new Map<string, GenerationRecord[]>();
  for (const r of records) {
    const list = bySession.get(r.sessionId);
    if (list) list.push(r);
    else bySession.set(r.sessionId, [r]);
  }
  const out: UsageRequest[] = [];
  for (const [sessionId, list] of bySession) {
    list.sort((a, b) => a.ordinal - b.ordinal);
    const s = sessions.get(sessionId);
    list.forEach((r, i) => {
      const prev = i > 0 ? list[i - 1] : undefined;
      const at = recordTime(r, sessions);
      const hit = hitOf(r);
      const prevHit = prev ? hitOf(prev) : undefined;
      const compaction = !!prev && prev.checkpointIndex >= 0 && r.checkpointIndex > prev.checkpointIndex;
      const cacheDrop = !compaction && prevHit !== undefined && hit !== undefined && prevHit >= CACHE_DROP.prevAtLeast && hit < CACHE_DROP.nowBelow && r.input + r.cacheRead >= CACHE_DROP.minPrompt;
      // Signed out or before the log: no account (the filter calls that "unknown").
      // Another computer's call carries the account that computer attributed it to.
      const account = r.device ? r.account : at && opts.accounts ? opts.accounts.at(at.getTime()) : undefined;
      const device = r.device ?? opts.localDevice;
      out.push({
        sessionId,
        title: s?.title || sessionId.slice(0, 8),
        workspace: s?.workspaces[0] ?? '',
        ordinal: r.ordinal,
        stepIndex: r.stepIndex,
        time: at?.toISOString(),
        timeFromSession: !r.time,
        model: r.model,
        modelLabel: r.modelLabel,
        input: r.input,
        cacheRead: r.cacheRead,
        output: r.output,
        thinking: r.thinking,
        cacheHit: hit,
        prevCacheHit: prevHit,
        ttftMs: r.ttftMs,
        streamMs: r.streamMs,
        outputTps: outputTps(r),
        contextUsed: r.contextUsed,
        contextMax: r.contextMax,
        retries: r.retries,
        checkpoint: r.checkpointIndex,
        compaction,
        cacheDrop,
        ...(typeof account === 'string' ? { account } : {}),
        ...(device ? { device } : {}),
        ...(r.device ? { remote: true, ...(opts.deviceName ? { deviceName: opts.deviceName(r.device) } : {}) } : {}),
        costUsd: estimateCost(r, opts.pricing),
      });
    });
  }
  return out;
}

/** Filters that apply to every number on the usage page; a missing key means "all". */
export function matchesFilters(r: Pick<UsageRequest, 'model' | 'workspace' | 'sessionId' | 'account' | 'device'>, f: UsageFilters): boolean {
  if (f.model !== undefined && r.model !== f.model) return false;
  if (f.workspace !== undefined && r.workspace !== f.workspace) return false;
  if (f.session !== undefined && r.sessionId !== f.session) return false;
  if (f.account !== undefined && (r.account ?? '') !== f.account) return false;
  if (f.device !== undefined && (r.device ?? '') !== f.device) return false;
  return true;
}

export function hasFlag(r: UsageRequest, flag: UsageRequestFlag): boolean {
  return flag === 'retried' ? r.retries > 0 : flag === 'cacheDrop' ? r.cacheDrop : r.compaction;
}

const SORT_VALUE: Record<UsageRequestSort, (r: UsageRequest) => number> = {
  time: (r) => (r.time ? Date.parse(r.time) : 0),
  tokens: (r) => r.input + r.cacheRead + r.output,
  output: (r) => r.output,
  ttft: (r) => r.ttftMs ?? -1,
  cost: (r) => r.costUsd ?? -1,
};

/** Newest (or largest) first; ties keep conversation order. */
export function sortRequests(rows: UsageRequest[], sort: UsageRequestSort): UsageRequest[] {
  const v = SORT_VALUE[sort];
  return rows.sort((a, b) => v(b) - v(a) || (b.time ?? '').localeCompare(a.time ?? '') || b.ordinal - a.ordinal);
}

/**
 * What can be picked in each filter, counted over the range without that filter, so choosing a
 * model never hides the other models from the model list.
 */
export function usageFacets(rows: readonly UsageRequest[], f: UsageFilters, accountLabel: (id: string) => string | undefined, devices?: { local: string; name: (id: string) => string }): UsageFacets {
  const count = (key: (r: UsageRequest) => string, label: (r: UsageRequest, k: string) => string, without: keyof UsageFilters): UsageFacet[] => {
    const map = new Map<string, UsageFacet>();
    for (const r of rows) {
      if (!matchesFilters(r, { ...f, [without]: undefined })) continue;
      const k = key(r);
      const item = map.get(k);
      if (item) {
        item.calls++;
        item.tokens += r.input + r.cacheRead + r.output;
      } else map.set(k, { key: k, label: label(r, k), calls: 1, tokens: r.input + r.cacheRead + r.output });
    }
    return [...map.values()].sort((a, b) => b.tokens - a.tokens);
  };
  return {
    models: count((r) => r.model, (r) => r.modelLabel ?? r.model, 'model'),
    workspaces: count((r) => r.workspace, (_, k) => k, 'workspace'),
    // An account only another computer saw shows by its short hash.
    accounts: count((r) => r.account ?? '', (_, k) => (k ? (accountLabel(k) ?? `#${k.slice(0, 6)}`) : ''), 'account'),
    devices: devices ? count((r) => r.device ?? devices.local, (_, k) => devices.name(k), 'device').sort((a, b) => Number(b.key === devices.local) - Number(a.key === devices.local)) : [],
  };
}
