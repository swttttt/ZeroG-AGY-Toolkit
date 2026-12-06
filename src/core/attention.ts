import type { AgentState, AttentionItem, AttentionSeverity, ContextReport, QuotaBucketReport, QuotaGroup, SessionSummary, UsageInsight, WorkspaceResponse } from '../shared/api.js';

/**
 * "Worth your attention now": a short, ranked list built only from real
 * readings — host connection, run states, official quota fractions, context
 * windows, local usage analysis and Git. Nothing here is a guess dressed up as
 * a fact: estimated findings keep their tier.
 */
export interface AttentionInput {
  connected: boolean;
  quota: QuotaGroup[] | null;
  /** The user's low-quota threshold (settings.quotaAlerts.lowAt); defaults to QUOTA_LOW. */
  quotaLowAt?: number;
  /** Pace-based forecasts from the recorded readings (estimated). */
  quotaForecasts?: QuotaBucketReport[];
  agents: { session: SessionSummary; state: AgentState }[];
  contexts: ContextReport[];
  insights: UsageInsight[];
  workspace?: WorkspaceResponse['current'];
}

const RANK: Record<AttentionSeverity, number> = { critical: 0, warn: 1, notice: 2, info: 3 };

/** Quota at or below this fraction is low; at or below the second, nearly gone. */
export const QUOTA_LOW = 0.2;
export const QUOTA_CRITICAL = 0.05;

export function buildAttention(input: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];
  const push = (item: AttentionItem) => items.push(item);

  if (!input.connected) {
    push({ id: 'host-offline', severity: 'critical', key: 'attention.hostOffline', params: {}, href: '#/settings?section=diagnostics', tier: 'official' });
  }

  for (const a of input.agents) {
    if (a.state === 'waiting') {
      push({ id: `waiting:${a.session.id}`, severity: 'warn', key: 'attention.waiting', params: { title: a.session.title || a.session.id.slice(0, 8) }, href: `#/tasks?id=${a.session.id}`, tier: 'official' });
    }
  }

  for (const group of input.quota ?? []) {
    for (const b of group.buckets) {
      if (b.remainingFraction > (input.quotaLowAt ?? QUOTA_LOW)) continue;
      const severity: AttentionSeverity = b.remainingFraction <= QUOTA_CRITICAL ? 'critical' : 'warn';
      push({
        id: `quota:${group.name}:${b.id}`,
        severity,
        key: `attention.${b.remainingFraction <= 0 ? 'quotaEmpty' : 'quotaLow'}${b.resetTime ? '' : 'NoReset'}`,
        params: { group: group.name, window: b.window, remainingPct: b.remainingFraction, ...(b.resetTime ? { resetAt: b.resetTime } : {}) },
        href: '#/quota',
        tier: 'official',
      });
    }
  }

  // Still above the threshold, but the recorded pace empties it before the reset.
  for (const b of input.quotaForecasts ?? []) {
    if (b.remaining <= (input.quotaLowAt ?? QUOTA_LOW) || !b.forecast?.beforeReset || !b.forecast.emptyAt) continue;
    push({
      id: `quota-runout:${b.key}`,
      severity: 'notice',
      key: 'attention.quotaRunOut',
      params: { group: b.group, window: b.window, emptyAt: b.forecast.emptyAt, ...(b.resetTime ? { resetAt: b.resetTime } : {}) },
      href: '#/quota',
      tier: 'estimated',
    });
  }

  for (const c of input.contexts) {
    if (c.health.severity !== 'critical' && c.health.severity !== 'warn') continue;
    push({
      id: `context:${c.session.id}`,
      severity: c.health.severity === 'critical' ? 'critical' : 'warn',
      key: c.callsUntilFull !== undefined ? 'attention.contextRunway' : 'attention.contextHigh',
      params: { title: c.session.title || c.session.id.slice(0, 8), usedPct: c.utilization, ...(c.callsUntilFull !== undefined ? { calls: c.callsUntilFull } : {}) },
      href: `#/context?session=${c.session.id}`,
      tier: 'official',
    });
  }

  for (const i of input.insights) {
    if (i.severity === 'info') continue;
    push({ id: `usage:${i.id}`, severity: i.severity, key: i.key, params: i.params, href: '#/usage', tier: 'estimated' });
  }

  const ws = input.workspace;
  if (ws?.git && ws.git.conflicts > 0) {
    push({ id: 'git-conflicts', severity: 'warn', key: 'attention.gitConflicts', params: { n: ws.git.conflicts, name: ws.name }, href: '#/workspace', tier: 'parsed' });
  }

  const running = input.agents.filter((a) => a.state === 'running').length;
  if (running > 0) push({ id: 'running', severity: 'info', key: 'attention.running', params: { n: running }, href: '#/tasks', tier: 'official' });

  return items.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}
