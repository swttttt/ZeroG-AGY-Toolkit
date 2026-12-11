import { homedir } from 'node:os';
import { join } from 'node:path';
import { isDirectory } from '../../core/git.js';
import { isSessionId } from '../../host/paths.js';
import type { ForkResult } from '../../shared/api.js';
import { writeFileAtomic } from '../store/atomic.js';
import { cleanName, uniquePath } from './files.js';
import type { NativeContext } from './types.js';

/** The longest export the window copies to the clipboard; a longer one is saved as a file. */
const COPY_MAX_CHARS = 2_000_000;

type ExportOptions = { thinking: boolean; tools: boolean };

/** The new conversation a branch made, as the window takes it: its id, or null. */
const branched = (result: ForkResult | null) => ({ id: result?.newId && isSessionId(result.newId) ? result.newId : null });

/**
 * What the window does to a conversation through the Explorer's routes: export it (to a file, or
 * as text for the clipboard), star it, branch it. The routes check and record these as they do
 * for the ZeroG UI.
 */
export function createConversationActions(ctx: NativeContext) {
  const { deps, api } = ctx;
  const { log, paths } = deps;

  return {
    /** Saves the export in the Downloads folder (ZeroG's own exports folder without one), never over a file. */
    async exportFile(id: string, format: 'md' | 'json', opts: ExportOptions): Promise<{ path: string }> {
      const reply = await api.exportConversation(id, format, opts);
      let dir = deps.downloadsDir ?? join(homedir(), 'Downloads');
      if (!(await isDirectory(dir))) dir = join(paths.dataDir, 'exports');
      const path = uniquePath(dir, cleanName(reply.filename));
      await writeFileAtomic(path, reply.data);
      log.info('native', `exported ${id.slice(0, 8)} as ${format}`);
      return { path };
    },
    async exportText(id: string, format: 'md' | 'json', opts: ExportOptions): Promise<{ text: string } | { tooLarge: true }> {
      const reply = await api.exportConversation(id, format, opts);
      // The clipboard is not the place for a book: past this, the window offers the file instead.
      if (reply.data.length > COPY_MAX_CHARS) return { tooLarge: true };
      return { text: reply.data };
    },
    async star(id: string, starred: boolean) {
      const result = await api.star(id, starred);
      const ok = Boolean(result?.updated.includes(id));
      return ok ? { ok } : { ok, code: result?.failed.find((f) => f.id === id)?.error ?? 'failed' };
    },
    /** Branches the conversation after its last step. */
    async fork(id: string) {
      const s = (await deps.sessions()).find((x) => x.id === id);
      if (!s || s.stepCount < 1) throw new Error('conversation not found');
      return branched(await api.fork(id, s.stepCount - 1));
    },
    /** Branches the conversation after `step`. */
    async forkAt(id: string, step: number) {
      return branched(await api.fork(id, step));
    },
  };
}
