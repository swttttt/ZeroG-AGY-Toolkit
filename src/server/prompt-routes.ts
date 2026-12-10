import { z, ZodError } from 'zod';
import { promptHistory } from '../core/prompts.js';
import { listProjects } from '../core/projects.js';
import type { PromptHistoryResponse, PromptInsertResult, PromptsResponse, PromptTemplate, SessionSummary, Settings } from '../shared/api.js';
import { HttpError, type Handler, type Reply } from './http.js';
import { issueText, parseBody } from './route-util.js';
import type { PromptStore } from './store/prompts.js';
import type { SessionIndex } from './store/session-index.js';

export interface PromptRouteDeps {
  store: PromptStore;
  sessions: () => Promise<SessionSummary[]>;
  settings: () => Settings;
  index?: SessionIndex;
  /** Puts text into Antigravity's input box; absent when ZeroG cannot reach its window. */
  insert?: (text: string) => Promise<PromptInsertResult>;
  /** Git branch of a project folder, if it is a repository. */
  branchOf?: (path: string) => Promise<string | undefined>;
}

const json = (data: unknown, status = 200): Reply => ({ kind: 'json', data, status });

// Request bodies. A template's own fields are checked by the store (invalid_prompt); ids by idOf.
/** A template as the editor sends it, or one put back after a delete (with all its fields). */
const SaveBody = z.looseObject({ project: z.string().nullish() });
const IdBody = z.object({ id: z.string() });
const FavoriteBody = IdBody.extend({ favorite: z.boolean() });
const InsertBody = z.object({ text: z.string(), id: z.string().nullish() });
/** A body that does not fit gets the answer these routes give for any bad value. */
const body = <T>(schema: z.ZodType<T>, raw: unknown, code = 'bad_param') => parseBody(schema, raw, code);

function badInput(error: unknown): never {
  if (error instanceof ZodError) throw new HttpError(400, issueText(error), 'invalid_prompt');
  if (error instanceof RangeError) throw new HttpError(error.message.startsWith('no such') ? 404 : 400, error.message, error.message.startsWith('no such') ? 'not_found' : 'invalid_prompt');
  throw error;
}

const idOf = ({ id }: { id: string }) => {
  if (!/^[a-z0-9-]{6,40}$/.test(id)) throw new HttpError(400, 'id is missing or malformed', 'bad_param');
  return id;
};

export function registerPromptRoutes(routes: Map<string, Handler>, deps: PromptRouteDeps): void {
  const lang = () => deps.settings().language;
  const view = (id: string): PromptTemplate | undefined => deps.store.list(lang()).find((t) => t.id === id);

  routes.set('GET /api/prompts', async () => {
    const list = await deps.sessions();
    const projects = listProjects(list).map((p) => ({ path: p.path, name: p.name }));
    // The automatic variables come from the project being worked on: a running conversation's, else the latest.
    const current = projects[0];
    const branch = current && deps.branchOf ? await deps.branchOf(current.path).catch(() => undefined) : undefined;
    const data: PromptsResponse = {
      templates: deps.store.list(lang()),
      projects,
      context: { ...(current ? { project: current.name, projectPath: current.path } : {}), ...(branch ? { branch } : {}) },
    };
    return json(data);
  });

  routes.set('POST /api/prompts/save', async (ctx) => {
    const input = body(SaveBody, await ctx.body(), 'invalid_prompt');
    // A project template belongs to a folder Antigravity reported, never an arbitrary path.
    if (typeof input.project === 'string' && input.project) {
      const known = listProjects(await deps.sessions()).some((p) => p.path === input.project);
      if (!known) throw new HttpError(400, 'unknown project', 'unknown_project');
    }
    let id: string;
    try {
      id = deps.store.save(input as never);
    } catch (error) {
      badInput(error);
    }
    await deps.store.persist();
    return json(view(id));
  });

  routes.set('POST /api/prompts/delete', async (ctx) => {
    const id = idOf(body(IdBody, await ctx.body()));
    let removed;
    try {
      removed = deps.store.delete(id);
    } catch (error) {
      badInput(error);
    }
    await deps.store.persist();
    // What was removed, so the page can offer to put it back.
    return json({ deleted: id, removed });
  });

  routes.set('POST /api/prompts/favorite', async (ctx) => {
    const input = body(FavoriteBody, await ctx.body());
    const id = idOf(input);
    if (!deps.store.has(id, lang())) throw new HttpError(404, 'no such template', 'not_found');
    deps.store.setFavorite(id, input.favorite);
    await deps.store.persist();
    return json(view(id));
  });

  routes.set('POST /api/prompts/used', async (ctx) => {
    const id = idOf(body(IdBody, await ctx.body()));
    if (!deps.store.has(id, lang())) throw new HttpError(404, 'no such template', 'not_found');
    deps.store.used(id);
    await deps.store.persist();
    return json({ ok: true });
  });

  routes.set('GET /api/prompts/history', async ({ url }) => {
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50));
    const list = await deps.sessions();
    if (!deps.settings().sessionIndex || !deps.index) {
      const off: PromptHistoryResponse = { items: [], total: 0, indexOff: true, indexed: 0, sessions: list.length };
      return json(off);
    }
    const index = deps.index;
    const r = promptHistory(list, (id) => index.get(id)?.turns, { q, limit });
    const data: PromptHistoryResponse = { ...r, indexOff: false, sessions: list.length };
    return json(data);
  });

  routes.set('POST /api/prompts/insert', async (ctx) => {
    const input = body(InsertBody, await ctx.body());
    const { text } = input;
    if (!text.trim() || text.length > 20_000) throw new HttpError(400, 'text must be 1–20000 characters', 'bad_param');
    const result: PromptInsertResult = deps.insert ? await deps.insert(text) : { inserted: false, reason: 'no-window' };
    // A template that was inserted counts as used.
    if (result.inserted && typeof input.id === 'string' && deps.store.has(input.id, lang())) {
      deps.store.used(input.id);
      await deps.store.persist();
    }
    return json(result);
  });
}
