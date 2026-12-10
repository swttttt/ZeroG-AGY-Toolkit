import { ArrowDown, ArrowUp, Copy, FolderGit2, GitBranch, GitCommitHorizontal, History, MessagesSquare } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ProjectDay, ProjectDetail, ProjectsResponse } from '../../../src/shared/api';
import { EmptyState, ErrorState, HostDownState, SkeletonRows } from '../components/states';
import { Badge, Button, Card, Dot, Segmented, Stat, TierTag } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';
import { isHostDown, useResource } from '../lib/resource';
import { href, navigate, type Route } from '../lib/router';
import { useToast } from '../lib/toast';
import { PageHeader } from '../shell/PageHeader';
import { fresh } from './shared';

const RANGES = ['7', '30', '90'] as const;
type Range = (typeof RANGES)[number];
const DAY_ITEMS = 5;
const DAYS_SHOWN = 10;

function GitLine({ d }: { d: ProjectDetail }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const g = d.git;
  if (d.project.nameOnly) return <p className="proj-note">{t('projects.nameOnly')}</p>;
  if (!d.project.exists) return <p className="proj-note">{t('projects.missing')}</p>;
  if (d.repos?.length) {
    return (
      <div className="proj-git">
        <span className="subtle">{t('projects.repos', { n: d.repos.length })}</span>
        {d.repos.map((r) => (
          <span key={r.name} className="git-pill" title={r.error ? t('projects.repoError') : r.changes ? t('projects.repoChanges', { n: r.changes }) : undefined}>
            <GitBranch />
            <span className="truncate">
              {r.name}
              <span className="subtle"> · {r.error ? '—' : r.detached ? t('dashboard.gitDetached') : r.branch}</span>
            </span>
            {r.changes > 0 && <span className="proj-git__dirty num">{r.changes}</span>}
          </span>
        ))}
      </div>
    );
  }
  if (!g) {
    const key = d.gitError === 'not-installed' ? 'dashboard.gitMissing' : d.gitError === 'timeout' ? 'dashboard.gitTimeout' : d.gitError === 'failed' ? 'projects.gitFailed' : 'dashboard.gitNotRepo';
    return <p className="proj-note">{t(key)}</p>;
  }
  return (
    <div className="proj-git">
      <span className="git-pill" title={g.upstream}>
        <GitBranch />
        <span className="truncate">{g.detached ? t('dashboard.gitDetached') : g.branch}</span>
      </span>
      {g.ahead ? (
        <span className="git-ab num" title={t('dashboard.gitAhead', { n: g.ahead })}>
          <ArrowUp />
          {g.ahead}
        </span>
      ) : null}
      {g.behind ? (
        <span className="git-ab num" title={t('dashboard.gitBehind', { n: g.behind })}>
          <ArrowDown />
          {g.behind}
        </span>
      ) : null}
      {g.conflicts > 0 && <Badge tone="bad">{t('dashboard.gitConflicts', { n: g.conflicts })}</Badge>}
      {g.staged + g.unstaged + g.untracked > 0 ? (
        <span className="subtle">
          {[g.staged && t('dashboard.gitStaged', { n: g.staged }), g.unstaged && t('dashboard.gitUnstaged', { n: g.unstaged }), g.untracked && t('dashboard.gitUntracked', { n: g.untracked })].filter(Boolean).join(' · ')}
          {(g.added > 0 || g.removed > 0) && (
            <span className="num">
              {' · '}
              <span className="diff-add">+{fmt.num(g.added)}</span> <span className="diff-del">−{fmt.num(g.removed)}</span>
            </span>
          )}
        </span>
      ) : (
        <span className="subtle">{t('projects.clean')}</span>
      )}
    </div>
  );
}

function Overview({ d }: { d: ProjectDetail }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const s = d.stats;
  const tokens = fresh(s);
  const copy = () => {
    navigator.clipboard?.writeText(d.project.path).then(
      () => toast(t('projects.copied')),
      () => toast(t('projects.copyFailed'), 'bad'),
    );
  };
  return (
    <section className="card span-12 proj-head">
      <div className="proj-head__id">
        <div className="proj-head__name">
          <span className="truncate">{d.project.name}</span>
          {d.project.running > 0 && <Badge tone="ok">{t('dashboard.wsRunning', { n: d.project.running })}</Badge>}
        </div>
        <div className="proj-head__path">
          <span className="mono truncate" title={d.project.path}>
            {d.project.path}
          </span>
          {!d.project.nameOnly && <Button size="sm" variant="ghost" iconOnly icon={Copy} aria-label={t('projects.copyPath')} title={t('projects.copyPath')} onClick={copy} />}
        </div>
        <GitLine d={d} />
      </div>
      <div className="proj-stats">
        <Stat label={t('projects.stSessions')} value={<span className="num">{fmt.num(s.sessions)}</span>} sub={t('projects.stCalls', { n: fmt.num(s.calls) })} />
        <Stat label={t('projects.stTokens')} tier="parsed" value={<span className="num">{fmt.compact(tokens)}</span>} sub={t('projects.stTokensSub', { input: fmt.compact(s.input), cache: fmt.compact(s.cache), output: fmt.compact(s.output) })} />
        <Stat
          label={t('projects.stCost')}
          tier="estimated"
          value={<span className="num">{s.cost !== undefined ? `≈ ${fmt.usd(s.cost)}` : '—'}</span>}
          sub={s.cost === undefined ? (s.calls ? t('projects.stCostNone') : undefined) : s.unpriced ? t('projects.stCostPartial') : undefined}
        />
        <Stat
          label={t('projects.stCommits')}
          value={<span className="num">{s.commits !== undefined ? fmt.num(s.commits) : '—'}</span>}
          sub={
            s.commits !== undefined ? (
              <>
                <span className="diff-add num">+{fmt.compact(s.added)}</span> <span className="diff-del num">−{fmt.compact(s.removed)}</span>
                {' · '}
                {d.commitsBy === 'you' ? t('projects.byYou') : d.commitsBy === 'mixed' ? t('projects.byMixed') : t('projects.byAll')}
              </>
            ) : undefined
          }
        />
        <Stat label={t('projects.stActive')} value={<span className="num">{fmt.num(s.activeDays)}</span>} sub={t('projects.stActiveSub', { n: s.days })} />
      </div>
    </section>
  );
}

function DayBlock({ day }: { day: ProjectDay }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const [open, setOpen] = useState(false);
  const items = [
    ...day.sessions.map((s) => ({ kind: 'session' as const, key: `s-${s.id}`, s })),
    ...day.commits.map((c) => ({ kind: 'commit' as const, key: `c-${c.repo ?? ''}-${c.hash}`, c })),
  ];
  const shown = open ? items : items.slice(0, DAY_ITEMS);
  return (
    <li className="proj-day">
      <div className="proj-day__head">
        <span className="proj-day__date">{fmt.day(day.day)}</span>
        <span className="subtle">
          {[day.sessions.length ? t('projects.daySessions', { n: day.sessions.length }) : '', day.commits.length ? t('projects.dayCommits', { n: day.commits.length }) : '', day.tokens ? t('projects.dayTokens', { n: fmt.compact(day.tokens) }) : ''].filter(Boolean).join(' · ')}
        </span>
      </div>
      <ul className="proj-day__items">
        {shown.map((it) =>
          it.kind === 'session' ? (
            <li key={it.key}>
              <MessagesSquare aria-hidden />
              <a className="truncate" href={href('sessions', { id: it.s.id })}>
                {it.s.title || t('projects.untitled')}
              </a>
              <span className="subtle num">{fmt.compact(it.s.tokens)}</span>
            </li>
          ) : (
            <li key={it.key} title={`${it.c.hash} · ${fmt.dateTime(it.c.time)}`}>
              <GitCommitHorizontal aria-hidden />
              <span className="truncate">
                {it.c.repo && <span className="proj-day__repo">{it.c.repo}</span>}
                {it.c.subject}
              </span>
              <span className="num proj-day__diff">
                <span className="diff-add">+{fmt.compact(it.c.added)}</span> <span className="diff-del">−{fmt.compact(it.c.removed)}</span>
              </span>
            </li>
          ),
        )}
      </ul>
      {items.length > DAY_ITEMS && (
        <button type="button" className="link-btn proj-day__more" onClick={() => setOpen((o) => !o)}>
          {open ? t('projects.less') : t('projects.more', { n: items.length - DAY_ITEMS })}
        </button>
      )}
    </li>
  );
}

function Timeline({ d }: { d: ProjectDetail }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const days = all ? d.timeline : d.timeline.slice(0, DAYS_SHOWN);
  return (
    <Card title={t('projects.timeline')} icon={History} className="span-8">
      {!d.timeline.length ? (
        <EmptyState icon={History} title={t('projects.timelineEmpty')} />
      ) : (
        <>
          <ol className="proj-days">
            {days.map((day) => (
              <DayBlock key={day.day} day={day} />
            ))}
          </ol>
          {d.timeline.length > DAYS_SHOWN && (
            <Button size="sm" variant="ghost" onClick={() => setAll((a) => !a)}>
              {all ? t('projects.less') : t('projects.earlier', { n: d.timeline.length - DAYS_SHOWN })}
            </Button>
          )}
        </>
      )}
    </Card>
  );
}

function Conversations({ d }: { d: ProjectDetail }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(60_000);
  return (
    <Card title={t('projects.conversations')} icon={MessagesSquare} className="span-4 proj-side" bodyClass="card__body--flush">
      {!d.sessions.length ? (
        <EmptyState icon={MessagesSquare} title={t('projects.conversationsEmpty')} />
      ) : (
        <ul className="proj-convs">
          {d.sessions.map((s) => (
            <li key={s.id}>
              <a href={href('sessions', { id: s.id })}>
                <span className="proj-convs__title">
                  {s.running && <Dot tone="ok" live />}
                  <span className="truncate">{s.title || t('projects.untitled')}</span>
                </span>
                <span className="subtle proj-convs__meta">
                  {[s.steps ? t('projects.steps', { n: fmt.num(s.steps) }) : '', s.tokens ? t('projects.dayTokens', { n: fmt.compact(s.tokens) }) : '', s.lastActiveAt ? fmt.relative(s.lastActiveAt, now) : ''].filter(Boolean).join(' · ')}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ProjectsPage({ route }: { route: Route }) {
  const { t } = useI18n();
  const list = useResource<ProjectsResponse>('/api/projects', { pollMs: 60_000 });
  const projects = list.data?.projects ?? [];
  const range = (RANGES as readonly string[]).includes(route.params.get('days') ?? '') ? (route.params.get('days') as Range) : '30';
  const asked = route.params.get('path') ?? undefined;
  const path = asked && projects.some((p) => p.path === asked) ? asked : projects[0]?.path;
  const key = path ? `/api/projects/detail?${new URLSearchParams({ path, days: range })}` : null;
  const detail = useResource<ProjectDetail>(key, { pollMs: 60_000, maxAgeMs: 30_000 });
  const d = detail.data && detail.data.project.path === path ? detail.data : undefined;
  const go = (next: { path?: string; days?: string }) => navigate('workspace', { path: next.path ?? path, days: (next.days ?? range) === '30' ? undefined : (next.days ?? range) }, true);
  const rangeOptions = useMemo(() => RANGES.map((r) => ({ value: r, label: t('projects.rangeDays', { n: Number(r) }) })), [t]);
  const error = list.error ?? detail.error;

  return (
    <div className="page">
      <PageHeader title={t('projects.title')} subtitle={t('projects.subtitle')} updatedAt={detail.updatedAt || list.updatedAt} stale={detail.stale || list.stale} refreshing={detail.refreshing || list.refreshing} onRefresh={() => (list.reload(), detail.reload())}>
        {projects.length > 1 && (
          <select className="select select--sm proj-pick" aria-label={t('projects.pick')} value={path} onChange={(e) => go({ path: e.target.value })}>
            {projects.map((p) => (
              <option key={p.path} value={p.path}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        {projects.length > 0 && <Segmented<Range> value={range} options={rangeOptions} onChange={(v) => go({ days: v })} label={t('projects.range')} />}
      </PageHeader>
      {isHostDown(error) && !projects.length ? (
        <HostDownState onRetry={list.reload} />
      ) : list.loading && !list.data ? (
        <SkeletonRows rows={6} />
      ) : list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !projects.length ? (
        <EmptyState icon={FolderGit2} title={t('projects.empty')} desc={t('projects.emptyDesc')} />
      ) : !d ? (
        detail.error ? <ErrorState error={detail.error} onRetry={detail.reload} /> : <SkeletonRows rows={6} />
      ) : (
        <div className="grid-12">
          <Overview d={d} />
          <Timeline d={d} />
          <Conversations d={d} />
          <p className="subtle span-12 proj-foot">
            <TierTag tier="parsed" /> {t('projects.note')}
          </p>
        </div>
      )}
    </div>
  );
}
