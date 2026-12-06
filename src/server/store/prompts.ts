import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { builtinTemplates, MAX_PROMPT_BODY, MAX_PROMPT_TITLE, promptVariables } from '../../core/prompts.js';
import { PROMPT_SCENES, type PromptSaveRequest, type PromptTemplate } from '../../shared/api.js';
import { readJson, writeFileAtomic } from './atomic.js';

/**
 * The user's prompt templates, plus favourites and use counts for every
 * template (shipped ones included). Kept in ZeroG's data folder; nothing is
 * written to the project or to Antigravity.
 */
export const MAX_TEMPLATES = 500;
const ID = /^[a-z0-9-]{6,40}$/;

const Template = z.object({
  id: z.string().regex(ID),
  title: z.string().trim().min(1).max(MAX_PROMPT_TITLE),
  body: z.string().min(1).max(MAX_PROMPT_BODY),
  scene: z.enum(PROMPT_SCENES).optional(),
  project: z.string().min(1).max(1024).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const State = z.object({ favorite: z.boolean().optional(), uses: z.number().int().min(0).default(0), lastUsedAt: z.string().optional() });
const FileShape = z.object({
  version: z.literal(1),
  templates: z.array(Template).default([]),
  state: z.record(z.string(), State).default({}),
});
type Data = z.infer<typeof FileShape>;

export const SaveRequest = z.object({
  id: z.string().regex(ID).optional(),
  title: z.string().trim().min(1).max(MAX_PROMPT_TITLE),
  body: z.string().max(MAX_PROMPT_BODY).refine((b) => b.trim().length > 0, 'body is empty'),
  scene: z.enum(PROMPT_SCENES).nullable().optional(),
  project: z.string().min(1).max(1024).nullable().optional(),
});

export class PromptStore {
  private data: Data = { version: 1, templates: [], state: {} };
  private readonly file: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.file = join(dataDir, 'prompts.json');
  }

  async load(): Promise<void> {
    const raw = FileShape.safeParse(await readJson(this.file));
    if (raw.success) this.data = raw.data;
  }

  /** Shipped templates in `lang` first, then the user's, each with its favourite flag and use count. */
  list(lang: string): PromptTemplate[] {
    const view = (t: { id: string; title: string; body: string; scene?: PromptTemplate['scene']; project?: string; updatedAt?: string }, builtin: boolean): PromptTemplate => {
      const st = this.data.state[t.id];
      return {
        id: t.id,
        title: t.title,
        body: t.body,
        ...(t.scene ? { scene: t.scene } : {}),
        ...(t.project ? { project: t.project } : {}),
        builtin,
        favorite: Boolean(st?.favorite),
        uses: st?.uses ?? 0,
        ...(st?.lastUsedAt ? { lastUsedAt: st.lastUsedAt } : {}),
        ...(t.updatedAt ? { updatedAt: t.updatedAt } : {}),
        variables: promptVariables(t.body),
      };
    };
    return [...builtinTemplates(lang).map((t) => view(t, true)), ...this.data.templates.map((t) => view(t, false))];
  }

  has(id: string, lang: string): boolean {
    return this.list(lang).some((t) => t.id === id);
  }

  save(req: PromptSaveRequest, now = new Date()): string {
    const r = SaveRequest.parse(req);
    if (r.id?.startsWith('builtin-')) throw new RangeError('shipped templates cannot be changed; save a copy instead');
    const at = now.toISOString();
    const fields = { title: r.title, body: r.body, ...(r.scene ? { scene: r.scene } : {}), ...(r.project ? { project: r.project } : {}) };
    if (r.id) {
      const i = this.data.templates.findIndex((t) => t.id === r.id);
      if (i < 0) throw new RangeError('no such template');
      this.data.templates[i] = Template.parse({ id: r.id, createdAt: this.data.templates[i]!.createdAt, updatedAt: at, ...fields });
      return r.id;
    }
    if (this.data.templates.length >= MAX_TEMPLATES) throw new RangeError(`at most ${MAX_TEMPLATES} templates`);
    const id = `p-${randomUUID().slice(0, 12)}`;
    this.data.templates.push(Template.parse({ id, createdAt: at, updatedAt: at, ...fields }));
    return id;
  }

  /** Removes one of the user's templates and returns it, so the caller can offer to undo. */
  delete(id: string): PromptSaveRequest {
    const t = this.data.templates.find((x) => x.id === id);
    if (!t) throw new RangeError(id.startsWith('builtin-') ? 'shipped templates cannot be deleted' : 'no such template');
    this.data.templates = this.data.templates.filter((x) => x.id !== id);
    delete this.data.state[id];
    return { title: t.title, body: t.body, ...(t.scene ? { scene: t.scene } : {}), ...(t.project ? { project: t.project } : {}) };
  }

  setFavorite(id: string, favorite: boolean): void {
    const st = this.data.state[id] ?? { uses: 0 };
    if (favorite) st.favorite = true;
    else delete st.favorite;
    this.tidy(id, st);
  }

  used(id: string, now = new Date()): void {
    const st = this.data.state[id] ?? { uses: 0 };
    st.uses = (st.uses ?? 0) + 1;
    st.lastUsedAt = now.toISOString();
    this.tidy(id, st);
  }

  private tidy(id: string, st: z.infer<typeof State>): void {
    if (!st.favorite && !st.uses) delete this.data.state[id];
    else this.data.state[id] = st;
  }

  persist(): Promise<void> {
    const data = JSON.stringify(this.data, null, 2);
    const write = this.queue.then(() => writeFileAtomic(this.file, data));
    this.queue = write.catch(() => {});
    return write;
  }
}
