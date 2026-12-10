import { childRepos, GitError, isAbsolutePath, isDirectory } from '../../core/git.js';
import { listProjects } from '../../core/projects.js';
import type { GitStatus, SessionSummary, WorkspaceResponse } from '../../shared/api.js';
import { HttpError } from '../http.js';
import type { Logger } from '../logger.js';
import type { GitCache } from './git.js';

export interface WorkspaceDeps {
  sessions: () => Promise<SessionSummary[]>;
  git: GitCache;
  log: Logger;
}

/**
 * The Workspace page's data: the folders Antigravity's conversations worked in, and the Git state
 * of one of them (the latest, or the one asked for). Only folders Antigravity itself reported are
 * looked at: nothing here probes an arbitrary path.
 */
export function workspaceReader(deps: WorkspaceDeps): (requested?: string) => Promise<WorkspaceResponse> {
  return async (requested) => {
    const recent = listProjects(await deps.sessions());
    const pick = requested ? recent.find((w) => w.path === requested) : recent[0];
    if (requested && !pick) throw new HttpError(404, 'not a workspace of any Antigravity conversation', 'no_workspace');
    if (!pick) return { recent, fetchedAt: new Date().toISOString() };
    if (!isAbsolutePath(pick.path)) return { current: { ...pick, exists: false, nameOnly: true, git: null }, recent: recent.slice(0, 12), fetchedAt: new Date().toISOString() };
    const exists = await isDirectory(pick.path);
    let git: GitStatus | null = null;
    let gitError: NonNullable<WorkspaceResponse['current']>['gitError'];
    let gitErrorDetail: string | undefined;
    if (exists) {
      try {
        git = await deps.git.status(pick.path);
      } catch (error) {
        gitError = error instanceof GitError ? error.code : 'failed';
        if (gitError === 'failed') gitErrorDetail = (error as Error).message.slice(0, 200);
        if (gitError !== 'not-repo') deps.log.warn('git', `${gitError}: ${(error as Error).message}`);
      }
    }
    const nested = gitError === 'not-repo' ? await childRepos(pick.path) : undefined;
    return { current: { ...pick, exists, git, gitError, gitErrorDetail, childRepos: nested?.length ? nested : undefined }, recent: recent.slice(0, 12), fetchedAt: new Date().toISOString() };
  };
}
