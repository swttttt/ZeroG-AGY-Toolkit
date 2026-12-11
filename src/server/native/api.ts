import type { AccountsResponse, AccountSwitchCheck, ForkResult, MetaPatchResult, PromptHistoryResponse, PromptsResponse, UsageReport } from '../../shared/api.js';
import type { Handler, Reply } from '../http.js';

/** The routes some of the window's requests go through; see apiRoutes. */
type RouteKey =
  | 'GET /api/explorer/export'
  | 'POST /api/explorer/marks'
  | 'POST /api/explorer/fork'
  | 'GET /api/usage'
  | 'GET /api/accounts'
  | 'GET /api/accounts/switch-check'
  | 'POST /api/accounts/switch'
  | 'GET /api/prompts'
  | 'GET /api/prompts/history'
  | 'POST /api/prompts/used';

export type FileReply = Extract<Reply, { kind: 'file' }>;

/**
 * The API routes some of the window's requests go through, called in place with typed arguments
 * and replies. These are the ones whose checks and work live in the route handler itself:
 * exporting, starring and branching a conversation (checked and recorded as the Explorer does),
 * starting an account switch and its pre-check, the usage report, and prompt templates. A request
 * from the window so gets the same checks and answers as one from the ZeroG UI. A route that is
 * not registered (its area is off) is "not available"; a route's refusal is thrown as its HttpError.
 */
export function apiRoutes(routes: Map<string, Handler>) {
  const call = async (key: RouteKey, query: Record<string, string> = {}, body?: unknown): Promise<Reply> => {
    const handler = routes.get(key);
    if (!handler) throw new Error('not available');
    const [method, path] = key.split(' ') as [string, string];
    const url = new URL(`http://127.0.0.1${path}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    return handler({ url, method, body: async () => body });
  };
  /** A JSON reply's data; null for any other reply. */
  const data = async <T>(key: RouteKey, query?: Record<string, string>, body?: unknown): Promise<T | null> => {
    const reply = await call(key, query, body);
    return reply.kind === 'json' ? (reply.data as T) : null;
  };

  return {
    /** One conversation through the export route, with ZeroG's options (thinking, tool calls). */
    async exportConversation(id: string, format: 'md' | 'json', opts: { thinking: boolean; tools: boolean }): Promise<FileReply> {
      const reply = await call('GET /api/explorer/export', { format, ids: id, thinking: opts.thinking ? '1' : '0', tools: opts.tools ? '1' : '0' });
      if (reply.kind !== 'file') throw new Error('export failed');
      return reply;
    },
    star: (id: string, starred: boolean) => data<MetaPatchResult>('POST /api/explorer/marks', {}, { ids: [id], starred }),
    /** The window asked the user in its own dialog before sending this. */
    fork: (id: string, step: number) => data<ForkResult>('POST /api/explorer/fork', {}, { id, step, confirm: true }),
    usage: (range: 'today' | '7d') => data<UsageReport>('GET /api/usage', { range }),
    accounts: () => data<AccountsResponse>('GET /api/accounts'),
    switchCheck: () => data<AccountSwitchCheck>('GET /api/accounts/switch-check'),
    /** The window asked the user in its own dialog before sending this, running tasks included. */
    async switchAccount(mode: 'add' | 'switch', to: string | undefined, force: boolean): Promise<void> {
      await call('POST /api/accounts/switch', {}, { mode, ...(mode === 'switch' ? { to } : {}), confirm: true, force });
    },
    prompts: () => data<PromptsResponse>('GET /api/prompts'),
    promptHistory: (q: string, limit: number) => data<PromptHistoryResponse>('GET /api/prompts/history', { q, limit: String(limit) }),
    async promptUsed(id: string): Promise<void> {
      await call('POST /api/prompts/used', {}, { id });
    },
  };
}

export type ApiRoutes = ReturnType<typeof apiRoutes>;
