import type { AttentionResponse, ContextReport, HostSnapshot, SessionsResponse, UsageReport, WorkspaceResponse } from '../../../src/shared/api';
import { useResource } from '../lib/resource';

// One hook per source, called by the cards that show it: a hidden card polls nothing, and a reply
// re-renders only the cards that use it (the shared cache still makes one request for all of them).
export const useHost = () => useResource<HostSnapshot>('/api/host', { pollMs: 30_000 });
export const useSessions = () => useResource<SessionsResponse>('/api/sessions', { pollMs: 20_000 });
export const useContextReport = () => useResource<ContextReport>('/api/context', { pollMs: 20_000 });
// The usage page's keys for these ranges (days=30 and days=90 give the same reports), so both pages share one cache entry.
export const useUsage30 = () => useResource<UsageReport>('/api/usage?range=30d', { pollMs: 60_000 });
export const useUsage90 = () => useResource<UsageReport>('/api/usage?range=90d', { pollMs: 120_000 });
export const useAttention = () => useResource<AttentionResponse>('/api/attention', { pollMs: 20_000 });
export const useWorkspace = () => useResource<WorkspaceResponse>('/api/workspace', { pollMs: 30_000 });
