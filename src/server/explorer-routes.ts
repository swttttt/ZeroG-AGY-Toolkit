import type { HostAdapter } from '../host/adapter.js';
import { readAnnotations, type ParsedAnnotations } from '../host/annotations.js';
import { RpcError } from '../host/ls-client.js';
import { isSessionId, type HostPaths } from '../host/paths.js';
import { conversationMarkdown, exportSteps, extractTurns, type ExportOptions } from '../core/session-extract.js';
import type { TelemetryService } from '../core/telemetry-service.js';
import type {
  AgentAction,
  ExplorerResponse,
  ExplorerSession,
  FindKind,
  FindResponse,
  ForkResult,
  MetaPatchResult,
  SessionMarks,
  SessionSummary,
  TurnsResponse,
} from '../shared/api.js';
import { z } from 'zod';
import { HttpError, type Handler } from './http.js';
import type { Logger } from './logger.js';
import { hostError, intParam, json, memo, parseBody } from './route-util.js';
import type { ActionLog } from './store/actions.js';
import type { SessionIndex } from './store/session-index.js';
import { MAX_TAGS_PER_SESSION, type SessionMeta } from './store/session-meta.js';
import type { SettingsStore } from './store/settings.js';

/**
 * Session Explorer: the local search index, star / pin / archive through the
 * host's own annotation call, ZeroG's tags and groups, branching a
 * conversation and exporting it. Nothing here deletes or rewrites what a
 * conversation says.
 */
export interface ExplorerStores {
  index: SessionIndex;
  meta: SessionMeta;
}

interface ExplorerDeps extends ExplorerStores {
  version: string;
  paths: HostPaths;
  adapter: HostAdapter;
  telemetry: TelemetryService;
  settings: SettingsStore;
  actions: ActionLog;
  log: Logger;
  sessions: () => Promise<SessionSummary[]>;
}

const KINDS: readonly FindKind[] = ['message', 'reply', 'command', 'path', 'code'];
const MAX_BATCH = 100;
const MAX_EXPORT = 50;

/**
 * Every conversation the host knows, archived ones included: its default
 * conversation index leaves archived conversations out.
 */
export async function listAll(list: readonly SessionSummary[], adapter: HostAdapter, log?: Logger): Promise<{ all: SessionSummary[]; archived: Set<string> }> {
  const archivedList = await adapter.archivedSessions().catch((error) => {
    log?.warn('explorer', `archived conversations not listed: ${(error as Error).message}`);
    return [] as SessionSummary[];
  });
  const known = new Set(list.map((s) => s.id));
  const all = [...list, ...archivedList.filter((s) => !known.has(s.id))];
  return { all, archived: new Set(archivedList.map((s) => s.id)) };
}

const noMarks = (): SessionMarks => ({ starred: false, pinned: false, archived: false, nativeTags: [] });

function idsParam(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw) || !raw.length) throw new HttpError(400, 'ids must be a non-empty list', 'bad_param');
  if (raw.length > max) throw new HttpError(400, `at most ${max} conversations at once`, 'bad_param');
  const ids = [...new Set(raw)];
  if (!ids.every((id): id is string => typeof id === 'string' && isSessionId(id))) throw new HttpError(400, 'ids must be conversation ids', 'bad_param');
  return ids;
}

function tagList(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_TAGS_PER_SESSION || !raw.every((t) => typeof t === 'string')) throw new HttpError(400, 'tags must be a short list of strings', 'bad_param');
  return raw as string[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Request bodies. Ids, list sizes, step numbers and confirm are checked by the handlers, each with its own answer.
const MarksBody = z.object({
  ids: z.array(z.string()),
  starred: z.boolean().optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  confirm: z.unknown().optional(),
  addTags: z.array(z.string()).optional(),
  removeTags: z.array(z.string()).optional(),
  /** null takes the conversations out of their group. */
  groupId: z.string().nullish(),
});
const VisitBody = z.object({ id: z.string() });
const GroupsBody = z.object({ op: z.string().optional(), id: z.string().optional(), name: z.string().optional(), color: z.number().optional() });
const ForkBody = z.object({ id: z.string(), step: z.number(), confirm: z.unknown().optional() });
const IndexBody = z.object({ op: z.string().optional() });
/** A body that does not fit gets the answer these routes give for any bad value. */
const body = <T>(schema: z.ZodType<T>, raw: unknown) => parseBody(schema, raw, 'bad_param');

export function registerExplorerRoutes(routes: Map<string, Handler>, deps: ExplorerDeps): void {
  const { adapter, telemetry, settings, actions, log, index, meta, paths } = deps;
  /** Host calls that answered "unimplemented": the UI hides what depends on them. */
  const unsupported = new Set<'marks' | 'fork' | 'markdown'>();

  const everything = memo(4000, async () => listAll(await deps.sessions(), adapter, log));

  const findSession = async (id: string) => {
    const { all } = await everything();
    const s = all.find((x) => x.id === id);
    if (!s) throw new HttpError(404, 'conversation not found', 'no_session');
    return s;
  };

  const modelsBySession = memo(60_000, async () => {
    const { all } = await everything();
    const { records } = await telemetry.records(all).catch(() => ({ records: [] }));
    const count = new Map<string, Map<string, number>>();
    for (const r of records) {
      const m = count.get(r.sessionId) ?? new Map<string, number>();
      const label = r.modelLabel ?? r.model;
      m.set(label, (m.get(label) ?? 0) + 1);
      count.set(r.sessionId, m);
    }
    return new Map([...count].map(([id, m]) => [id, [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label]) => label)]));
  });

  const hostCall = (error: unknown, feature: 'marks' | 'fork' | 'markdown'): HttpError => {
    if (error instanceof RpcError && error.code === 'unimplemented') {
      unsupported.add(feature);
      return new HttpError(501, 'this Antigravity version does not support it', 'host_unsupported');
    }
    if (error instanceof RpcError && error.status === 404) return new HttpError(404, 'Antigravity does not know this conversation', 'no_session');
    return hostError(error);
  };

  /** Keeps the index current in the background whenever the explorer is used. */
  const kick = (all: readonly SessionSummary[]) => {
    if (!settings.get().sessionIndex) return;
    const st = index.status(all, true);
    if (st.building || (st.indexed === st.sessions && st.stale === 0)) return;
    void index.refresh(all).catch((error) => log.warn('explorer', `index refresh: ${(error as Error).message}`));
  };

  routes.set('GET /api/explorer', async () => {
    const { all, archived } = await everything();
    const [notes, models] = await Promise.all([readAnnotations(paths.appDataDir, all.map((s) => s.id)), modelsBySession().catch(() => new Map<string, string[]>())]);
    const sessions: ExplorerSession[] = all.map((s) => {
      const n: ParsedAnnotations | undefined = notes.get(s.id);
      const marks: SessionMarks = n ? { starred: n.starred, pinned: n.pinned, archived: n.archived || archived.has(s.id), nativeTags: n.nativeTags, ...(n.viewedAt ? { viewedAt: n.viewedAt } : {}) } : { ...noMarks(), archived: archived.has(s.id) };
      const fork = meta.forkOf(s.id);
      return {
        ...s,
        ...(fork ? { forkParentId: s.forkParentId ?? fork.parent, forkStep: fork.step } : {}),
        marks,
        tags: meta.tags(s.id),
        groupId: meta.groupOf(s.id),
        visitedAt: meta.visitedAt(s.id),
        models: models.get(s.id) ?? [],
        indexed: Boolean(index.get(s.id)),
      };
    });
    kick(all);
    const data: ExplorerResponse = {
      sessions,
      groups: meta.groups(),
      tags: meta.allTags(),
      index: index.status(all, settings.get().sessionIndex),
      capabilities: { nativeMarks: !unsupported.has('marks'), fork: !unsupported.has('fork'), markdown: !unsupported.has('markdown') },
      fetchedAt: new Date().toISOString(),
    };
    return json(data);
  });

  routes.set('GET /api/explorer/find', async ({ url }) => {
    if (!settings.get().sessionIndex) throw new HttpError(409, 'the local search index is turned off', 'index_disabled');
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
    if (!q) throw new HttpError(400, 'q is required', 'bad_param');
    const kinds = (url.searchParams.get('kinds') ?? '').split(',').filter(Boolean);
    if (!kinds.every((k): k is FindKind => (KINDS as readonly string[]).includes(k))) throw new HttpError(400, `kinds must be among ${KINDS.join(', ')}`, 'bad_param');
    const one = url.searchParams.get('session');
    if (one && !isSessionId(one)) throw new HttpError(400, 'session must be a conversation id', 'bad_param');
    const limit = intParam(url, 'limit', 200, 1, 500);
    const { all } = await everything();
    kick(all);
    const titles = new Map(all.map((s) => [s.id, s.title]));
    const { hits, total } = index.find(q, titles, { kinds, ids: one ? new Set([one]) : undefined, limit });
    const data: FindResponse = { query: q, hits, total, truncated: total > hits.length, index: index.status(all, true) };
    return json(data);
  });

  routes.set('GET /api/explorer/turns', async ({ url }) => {
    const id = url.searchParams.get('id') ?? '';
    if (!isSessionId(id)) throw new HttpError(400, 'id must be a conversation id', 'bad_param');
    const s = await findSession(id);
    try {
      // With the index off, turns are worked out on the spot and not kept.
      const turns = settings.get().sessionIndex ? (await index.ensure(s)).turns : extractTurns(await adapter.steps(id, 0));
      const data: TurnsResponse = { sessionId: id, turns, source: 'official' };
      return json(data);
    } catch (error) {
      throw hostCall(error, 'marks');
    }
  });

  routes.set('POST /api/explorer/marks', async (ctx) => {
    const input = body(MarksBody, await ctx.body());
    const ids = idsParam(input.ids, MAX_BATCH);
    const native: { starred?: boolean; pinned?: boolean; archived?: boolean } = {};
    for (const key of ['starred', 'pinned', 'archived'] as const) {
      const value = input[key];
      if (value !== undefined) native[key] = value;
    }
    if (native.archived === true && input.confirm !== true) throw new HttpError(400, 'archiving needs confirm: true', 'confirm_required');
    const addTags = tagList(input.addTags);
    const removeTags = tagList(input.removeTags);
    const groupId = input.groupId;

    const { all } = await everything();
    const byId = new Map(all.map((s) => [s.id, s]));
    const result: MetaPatchResult = { updated: [], failed: [] };
    const known = ids.filter((id) => {
      if (byId.has(id)) return true;
      result.failed.push({ id, error: 'no_session' });
      return false;
    });

    // ZeroG's own tags and groups: checked as a whole before anything changes.
    if (addTags.length || removeTags.length || groupId !== undefined) {
      try {
        if (addTags.length || removeTags.length) meta.editTags(known, addTags, removeTags);
        if (groupId !== undefined) meta.setGroup(known, groupId);
      } catch (error) {
        await meta.load();
        throw new HttpError(400, (error as Error).message, 'bad_param');
      }
      await meta.save();
    }

    let done = known;
    if (Object.keys(native).length) {
      const applied: string[] = [];
      for (const id of known) {
        try {
          await adapter.annotate(id, native);
          applied.push(id);
        } catch (error) {
          const e = hostCall(error, 'marks');
          result.failed.push({ id, error: e.code ?? 'host_error' });
          log.warn('explorer', `annotate ${id.slice(0, 8)}: ${(error as Error).message}`);
          if (e.status === 501) break;
        }
      }
      // Read the host's own record back: a change counts only once it is there.
      let pending = applied;
      for (let attempt = 0; attempt < 4 && pending.length; attempt++) {
        if (attempt) await sleep(150 * attempt);
        const back = await readAnnotations(paths.appDataDir, pending);
        pending = pending.filter((id) => {
          const n = back.get(id);
          return !n || Object.entries(native).some(([k, v]) => n[k as keyof typeof native] !== v);
        });
      }
      for (const id of pending) result.failed.push({ id, error: 'not_confirmed' });
      const confirmed = new Set(applied.filter((id) => !pending.includes(id)));
      done = known.filter((id) => confirmed.has(id));
      const names: Record<string, [AgentAction['action'], AgentAction['action']]> = { starred: ['star', 'unstar'], pinned: ['pin', 'unpin'], archived: ['archive', 'unarchive'] };
      for (const id of applied) {
        for (const [k, v] of Object.entries(native)) {
          const ok = confirmed.has(id);
          await actions.record({ action: names[k]![v ? 0 : 1], sessionId: id, title: byId.get(id)?.title, ok, ...(ok ? {} : { detail: 'not confirmed by the host' }) });
        }
      }
      if (done.length) log.info('explorer', `${Object.entries(native).map(([k, v]) => `${k}=${v}`).join(' ')} on ${done.length} conversation(s)`);
    }
    result.updated = done;
    return json(result);
  });

  routes.set('POST /api/explorer/visit', async (ctx) => {
    const { id } = body(VisitBody, await ctx.body());
    if (!isSessionId(id)) throw new HttpError(400, 'id must be a conversation id', 'bad_param');
    meta.visit(id);
    await meta.save();
    return json({ ok: true });
  });

  routes.set('POST /api/explorer/groups', async (ctx) => {
    const input = body(GroupsBody, await ctx.body());
    const { name, color } = input;
    const id = input.id ?? '';
    try {
      if (input.op === 'create') {
        if (!name?.trim()) throw new RangeError('name is required');
        meta.createGroup(name, color ?? (meta.groups().length % 8) + 1);
      } else if (input.op === 'update') meta.updateGroup(id, { name, color });
      else if (input.op === 'delete') meta.deleteGroup(id);
      else throw new RangeError('op must be create, update or delete');
    } catch (error) {
      await meta.load();
      throw new HttpError(400, (error as Error).message, 'bad_param');
    }
    await meta.save();
    return json({ groups: meta.groups() });
  });

  routes.set('POST /api/explorer/fork', async (ctx) => {
    const input = body(ForkBody, await ctx.body());
    const { id, step } = input;
    if (!isSessionId(id)) throw new HttpError(400, 'id must be a conversation id', 'bad_param');
    if (!Number.isInteger(step) || step < 0) throw new HttpError(400, 'step must be a step number', 'bad_param');
    // The UI sends this only after the user confirmed: a branch is a new conversation in Antigravity.
    if (input.confirm !== true) throw new HttpError(400, 'branching needs confirm: true', 'confirm_required');
    const s = await findSession(id);
    if (s.stepCount > 0 && step >= s.stepCount) throw new HttpError(400, 'step is past the end of the conversation', 'bad_param');
    try {
      const res = await adapter.fork(id, step);
      const data: ForkResult = { newId: res.newCascadeId, step: res.forkedAtStepIndex, workspace: res.newWorkspaceName || res.newWorkspaceUri || undefined, warnings: res.warnings ?? [] };
      meta.recordFork(data.newId, id, data.step);
      await meta.save();
      await actions.record({ action: 'fork', sessionId: id, title: s.title, ok: true, detail: `step ${data.step} → ${data.newId}` });
      log.info('explorer', `branched ${id.slice(0, 8)} at step ${data.step} → ${data.newId.slice(0, 8)}`);
      return json(data);
    } catch (error) {
      await actions.record({ action: 'fork', sessionId: id, title: s.title, ok: false, detail: (error as Error).message.slice(0, 200) });
      throw hostCall(error, 'fork');
    }
  });

  routes.set('GET /api/explorer/export', async ({ url }) => {
    const format = url.searchParams.get('format') ?? 'md';
    if (format !== 'md' && format !== 'json') throw new HttpError(400, 'format must be md or json', 'bad_param');
    // thinking=1 adds the agent's thinking; tools=0 leaves tool calls out. With either, Markdown comes from
    // ZeroG's own renderer (real title, file names, exit codes); without, from Antigravity's export as before.
    const flag = (name: string): boolean | undefined => {
      const v = url.searchParams.get(name);
      if (v === null) return undefined;
      if (v !== '0' && v !== '1') throw new HttpError(400, `${name} must be 0 or 1`, 'bad_param');
      return v === '1';
    };
    const opts: ExportOptions = { thinking: flag('thinking'), tools: flag('tools') };
    const own = opts.thinking !== undefined || opts.tools !== undefined;
    const ids = idsParam((url.searchParams.get('ids') ?? '').split(',').filter(Boolean), MAX_EXPORT);
    const { all } = await everything();
    const list = ids.map((id) => {
      const s = all.find((x) => x.id === id);
      if (!s) throw new HttpError(404, `conversation ${id.slice(0, 8)} not found`, 'no_session');
      return s;
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const base = list.length === 1 ? `zerog-conversation-${list[0]!.id.slice(0, 8)}-${stamp}` : `zerog-conversations-${list.length}-${stamp}`;
    try {
      if (format === 'md') {
        const parts: string[] = [];
        for (const s of list) {
          if (own) {
            parts.push(conversationMarkdown({ title: s.title || s.id, workspace: s.workspaces[0], createdAt: s.createdAt }, await adapter.steps(s.id, 0), opts).trim());
            continue;
          }
          const md = (await adapter.markdown(s.id)).trim();
          parts.push(md.startsWith('#') ? md : `# ${s.title || s.id}\n\n${md}`);
        }
        return { kind: 'file', contentType: 'text/markdown; charset=utf-8', filename: `${base}.md`, data: `${parts.join('\n\n---\n\n')}\n` };
      }
      const groups = new Map(meta.groups().map((g) => [g.id, g.name]));
      const conversations = [];
      for (const s of list) {
        const gid = meta.groupOf(s.id);
        conversations.push({
          id: s.id,
          title: s.title,
          createdAt: s.createdAt,
          modifiedAt: s.modifiedAt,
          workspaces: s.workspaces,
          tags: meta.tags(s.id),
          ...(gid ? { group: groups.get(gid) } : {}),
          steps: exportSteps(await adapter.steps(s.id, 0), opts),
        });
      }
      const note = opts.thinking ? 'File contents and command output are not included. Thinking is included where Antigravity kept it.' : 'File contents and command output are not included.';
      const data = JSON.stringify({ generator: `ZeroG-AGY-Toolkit ${deps.version}`, exportedAt: new Date().toISOString(), note, conversations }, null, 2);
      return { kind: 'file', contentType: 'application/json; charset=utf-8', filename: `${base}.json`, data };
    } catch (error) {
      throw error instanceof HttpError ? error : hostCall(error, 'markdown');
    }
  });

  routes.set('POST /api/explorer/index', async (ctx) => {
    const input = body(IndexBody, await ctx.body());
    const { all } = await everything();
    if (input.op === 'clear') {
      await index.clear();
      log.info('explorer', 'search index cleared');
    } else if (input.op === 'refresh') {
      if (!settings.get().sessionIndex) throw new HttpError(409, 'the local search index is turned off', 'index_disabled');
      void index.refresh(all).catch((error) => log.warn('explorer', `index refresh: ${(error as Error).message}`));
    } else throw new HttpError(400, 'op must be refresh or clear', 'bad_param');
    return json(index.status(all, settings.get().sessionIndex));
  });
}
