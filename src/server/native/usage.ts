import { buildContextReport } from '../../core/context.js';
import { estimateCost, localDay } from '../../core/usage.js';
import { convertUsd, MAX_SUBAGENT_ASK, tokensUsed, type NativeCallsReply, type NativeSubagentStats, type NativeSubagentsReply, type NativeTodayReply } from '../../shared/api.js';
import { activePricing } from '../../shared/pricing.js';
import { normaliseGenerations, type GenerationRecord } from '../../telemetry/generations.js';
import { callsReply, usageOf } from './stats.js';
import type { NativeContext } from './types.js';

/** Today's usage changes with each call; the title bar asks again after this. */
const TODAY_MS = 60_000;

/** Usage in the window: today's figures for the title bar, one conversation's calls, and its subagents' calls. */
export function createUsage(ctx: NativeContext) {
  const { deps, contexts, api } = ctx;
  const { settings, tracker, log } = deps;

  /** Today's usage for the title bar: the Usage page's own figures for today and the last 7 days. */
  let todayCache: { at: number; value: Promise<NativeTodayReply> } | null = null;
  const today = (): Promise<NativeTodayReply> => {
    if (todayCache && Date.now() - todayCache.at < TODAY_MS) return todayCache.value;
    const value = Promise.all([api.usage('today'), api.usage('7d')]).then(([day, week]): NativeTodayReply => {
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

  return {
    today,
    /** The conversation's latest calls for the in-window charts. */
    async calls(id: string): Promise<NativeCallsReply> {
      const s = (await deps.sessions()).find((x) => x.id === id);
      if (!s) throw new Error('conversation not found');
      const meta = await contexts.read(s, s.running ? 2000 : 15_000);
      return callsReply(normaliseGenerations(s.id, meta.metadata, meta.stepTimes));
    },
    /** Calls, cost and context of the conversation's subagents in `want` (lower-case ids); others are left out. */
    async subagents(id: string, want: readonly string[]): Promise<NativeSubagentsReply> {
      const list = await deps.sessions();
      const s = list.find((x) => x.id === id);
      if (!s) throw new Error('conversation not found');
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
    },
  };
}
