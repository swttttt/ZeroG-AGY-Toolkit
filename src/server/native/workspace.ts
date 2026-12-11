import { baseName, isAbsolutePath, isDirectory, listGitBranches, readGitStatus, switchGitBranch } from '../../core/git.js';
import type { NativeContext } from './types.js';

/** The conversation's workspace as the window works with it: its git branches, and a folder dropped on the window opened as a project. */
export function createWorkspace(ctx: NativeContext, openProject: (dir: string) => Promise<boolean>) {
  const { log } = ctx.deps;
  /** The conversation's folder on this computer; without one, "workspace not found". */
  const folder = async (id: string): Promise<string> => {
    const path = await ctx.workspaceOf(id);
    if (!path) throw new Error('workspace not found');
    return path;
  };

  return {
    async branches(id: string) {
      const path = await folder(id);
      const [status, branches] = await Promise.all([readGitStatus(path), listGitBranches(path)]);
      return {
        ...(status.branch ? { current: status.branch } : {}),
        detached: status.detached,
        changed: status.staged + status.unstaged + status.untracked,
        branches,
        workspacePath: path,
      };
    },
    async switchBranch(id: string, branch: string) {
      const path = await folder(id);
      const res = await switchGitBranch(path, branch);
      ctx.git.invalidate(path);
      log.info('native', `switched git branch in ${baseName(path)} to ${res.branch}`);
      return res;
    },
    async openFolder(path: string) {
      if (!path || !isAbsolutePath(path) || !(await isDirectory(path))) {
        return { ok: false, code: 'not_dir' };
      }
      const ok = await openProject(path);
      if (!ok) return { ok: false, code: 'no_app' };
      log.info('native', `opened dropped project folder ${baseName(path)}`);
      return { ok: true, path, name: baseName(path) };
    },
  };
}
