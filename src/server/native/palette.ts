import { baseName } from '../../core/git.js';
import type { FindKind, SessionSummary } from '../../shared/api.js';
import type { NativeContext } from './types.js';

/** Folder paths as Windows compares them: separators and case do not matter. */
const foldPath = (p: string) => p.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
const samePath = (a: string, b: string) => foldPath(a) === foldPath(b);
/** Prompt picks sent to a window: the palette shows these, the ZeroG page has the full list. */
const MAX_PROMPT_PICKS = 20;
const MAX_HISTORY_PICKS = 10;

/**
 * The window's command palette: conversations by title and, with the local search index on, by
 * what was said in them; prompt templates and past prompts, and a template's use counted.
 */
export function createPalette(ctx: NativeContext) {
  const { deps, api } = ctx;
  const { settings } = deps;

  return {
    async search(q: string, opts: { limit: number; kinds?: FindKind[] }) {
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
      const { hits } = deps.index.find(q, titles, opts);
      return { sessions, hits: hits.map((h) => ({ id: h.sessionId, title: h.title, step: h.step, kind: h.kind, text: h.text.slice(0, 200) })) };
    },
    /** Templates for this project and the shared ones (favourites first), and with `history` past prompts. */
    async prompts(q: string, project: string, history: boolean) {
      const reply = await api.prompts();
      const all = reply ? reply.templates : [];
      const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      const ownProject = (p?: string) => Boolean(p && project && samePath(p, project));
      const templates = all
        // Another project's templates stay out of this window.
        .filter((t) => !t.project || ownProject(t.project))
        .filter((t) => terms.every((term) => `${t.title}\n${t.body}`.toLowerCase().includes(term)))
        .sort((a, b) => Number(b.favorite) - Number(a.favorite) || Number(ownProject(b.project)) - Number(ownProject(a.project)) || b.uses - a.uses)
        .slice(0, MAX_PROMPT_PICKS)
        .map((t) => ({ id: t.id, title: t.title, body: t.body, favorite: t.favorite, ...(t.project ? { project: t.project } : {}), variables: t.variables }));
      if (!history) return { templates, history: [] };
      const data = await api.promptHistory(q, MAX_HISTORY_PICKS);
      return {
        templates,
        history: (data?.items ?? []).map((i) => ({ text: i.text, title: i.title, count: i.count })),
        ...(data?.indexOff ? { indexOff: true } : {}),
      };
    },
    async promptUsed(id: string) {
      await api.promptUsed(id);
      return { ok: true };
    },
  };
}
