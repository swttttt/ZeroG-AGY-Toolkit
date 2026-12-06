import { ZodError } from 'zod';
import { promptHistory } from '../core/prompts.js';
import { listProjects } from '../core/projects.js';
import type { PromptHistoryResponse, PromptInsertResult, PromptsResponse, PromptTemplate, SessionSummary, Settings } from '../shared/api.js';
import { HttpError, type Handler, type Reply } from './http.js';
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

function badInput(error: unknown): never {
  if (error instanceof ZodError) throw new HttpError(400, error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), 'invalid_prompt');
  if (error instanceof RangeError) throw new HttpError(error.message.startsWith('no such') ? 404 : 400, error.message, error.message.startsWith('no such') ? 'not_found' : 'invalid_prompt');
  throw error;
}

const idOf = (input: Record<string, unknown>) => {
  const id = input.id;
  if (typeof id !== 'string' || !/^[a-z0-9-]{6,40}$/.test(id)) throw new HttpError(400, 'id is missing or malformed', 'bad_param');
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

  routes.set('POST /api/prompts/save', async ({ body }) => {
    const input = ((await body()) ?? {}) as Record<string, unknown>;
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

  routes.set('POST /api/prompts/delete', async ({ body }) => {
    const id = idOf(((await body()) ?? {}) as Record<string, unknown>);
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

  routes.set('POST /api/prompts/favorite', async ({ body }) => {
    const input = ((await body()) ?? {}) as Record<string, unknown>;
    const id = idOf(input);
    if (typeof input.favorite !== 'boolean') throw new HttpError(400, 'favorite must be true or false', 'bad_param');
    if (!deps.store.has(id, lang())) throw new HttpError(404, 'no such template', 'not_found');
    deps.store.setFavorite(id, input.favorite);
    await deps.store.persist();
    return json(view(id));
  });

  routes.set('POST /api/prompts/used', async ({ body }) => {
    const id = idOf(((await body()) ?? {}) as Record<string, unknown>);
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

  routes.set('POST /api/prompts/insert', async ({ body }) => {
    const input = ((await body()) ?? {}) as Record<string, unknown>;
    const text = input.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 20_000) throw new HttpError(400, 'text must be 1–20000 characters', 'bad_param');
    const result: PromptInsertResult = deps.insert ? await deps.insert(text) : { inserted: false, reason: 'no-window' };
    // A template that was inserted counts as used.
    if (result.inserted && typeof input.id === 'string' && deps.store.has(input.id, lang())) {
      deps.store.used(input.id);
      await deps.store.persist();
    }
    return json(result);
  });
}
