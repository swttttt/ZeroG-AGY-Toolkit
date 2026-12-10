import { join } from 'node:path';
import { childRepos, GitError, isAbsolutePath, isDirectory, type GitCommit } from '../../core/git.js';
import { listProjects, projectReport } from '../../core/projects.js';
import type { GitStatus, ProjectDetail, ProjectsResponse } from '../../shared/api.js';
import { activePricing } from '../../shared/pricing.js';
import { HttpError } from '../http.js';
import { intParam, json } from '../route-util.js';
import { DAY_MS } from '../services/usage.js';
import type { RouteContext } from './types.js';

/** Workspace & Git (read-only) and the Projects pages. */
export function registerWorkspaceRoutes({ deps, routes, services }: RouteContext): void {
  const { settings, log } = deps;
  const { git } = services;

  routes.set('GET /api/workspace', async ({ url }) => json(await services.workspace(url.searchParams.get('path')?.slice(0, 1024) || undefined)));

  routes.set('GET /api/projects', async () => {
    const body: ProjectsResponse = { projects: listProjects(await services.loadSessions()).slice(0, 40), fetchedAt: new Date().toISOString() };
    return json(body);
  });

  routes.set('GET /api/projects/detail', async ({ url }) => {
    const requested = url.searchParams.get('path')?.slice(0, 1024) || undefined;
    const days = intParam(url, 'days', 30, 1, 90);
    const { list, records } = await services.usage.local(Date.now() - days * DAY_MS);
    const projects = listProjects(list);
    // Only folders Antigravity itself reported: the endpoint never probes arbitrary paths.
    const pick = requested ? projects.find((w) => w.path === requested) : projects[0];
    if (!pick) throw new HttpError(404, 'not a workspace of any Antigravity conversation', 'no_workspace');
    const nameOnly = !isAbsolutePath(pick.path);
    const exists = !nameOnly && (await isDirectory(pick.path));
    let status: GitStatus | null = null;
    let gitError: ProjectDetail['gitError'];
    let commits: GitCommit[] | null = null;
    let commitsBy: ProjectDetail['commitsBy'];
    let repos: ProjectDetail['repos'];
    if (exists) {
      try {
        status = await git.status(pick.path);
        const c = await git.commits(pick.path, days);
        commits = c.commits;
        commitsBy = c.by;
      } catch (error) {
        gitError = error instanceof GitError ? error.code : 'failed';
        if (gitError !== 'not-repo') log.warn('git', `${gitError}: ${(error as Error).message}`);
      }
      // A container folder: count the repositories directly inside it.
      if (gitError === 'not-repo') {
        const kids = await childRepos(pick.path);
        if (kids.length) {
          const found = await Promise.all(
            kids.map(async (name) => {
              const dir = join(pick.path, name);
              try {
                const [s, c] = await Promise.all([git.status(dir), git.commits(dir, days)]);
                return { repo: { name, branch: s.branch, ...(s.detached ? { detached: true } : {}), changes: s.staged + s.unstaged + s.untracked + s.conflicts }, commits: c.commits.map((x) => ({ ...x, repo: name })), by: c.by };
              } catch (error) {
                return { repo: { name, changes: 0, error: error instanceof GitError ? error.code : ('failed' as const) }, commits: [], by: undefined };
              }
            }),
          );
          repos = found.map((f) => f.repo);
          commits = found.flatMap((f) => f.commits).sort((a, b) => b.time.localeCompare(a.time));
          const by = new Set(found.map((f) => f.by).filter((x) => x !== undefined));
          commitsBy = by.size === 1 ? [...by][0] : by.size > 1 ? 'mixed' : undefined;
        }
      }
    }
    const report = projectReport({ path: pick.path, list, records, commits, pricing: activePricing(settings.get()), days, now: new Date() });
    const body: ProjectDetail = {
      project: { ...pick, exists, ...(nameOnly ? { nameOnly: true } : {}) },
      git: status,
      ...(gitError ? { gitError } : {}),
      ...(commitsBy ? { commitsBy } : {}),
      ...(repos ? { repos } : {}),
      ...report,
      fetchedAt: new Date().toISOString(),
    };
    return json(body);
  });
}
