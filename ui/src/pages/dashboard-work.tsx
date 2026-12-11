import { ArrowDown, ArrowUp, ArrowUpRight, FolderGit2, GitBranch, GitCommitHorizontal, Layers, MessagesSquare } from 'lucide-react';
import { memo } from 'react';
import { SegmentBar } from '../charts/charts';
import { EmptyState, ErrorState, SkeletonRows } from '../components/states';
import { AnimatedNumber, Badge, Card, Dot } from '../components/ui';
import { useI18n } from '../i18n';
import { useFmt, useNow } from '../lib/hooks';
import { href } from '../lib/router';
import { useContextReport, useSessions, useWorkspace } from './dashboard-data';
import { adviceText, contextSegments, severityLabel, severityTone } from './shared';

export const ContextCard = memo(function ContextCard({ className, compact }: { className: string; compact: boolean }) {
  const context = useContextReport();
  const { t, tx } = useI18n();
  const fmt = useFmt();
  const c = context.data;
  const tone = c ? severityTone(c.health.severity) : undefined;
  return (
    <Card
      title={t('dashboard.contextNow')}
      icon={Layers}
      className={className}
      actions={
        <a className="btn btn--ghost btn--sm" href={href('context', c ? { session: c.session.id } : undefined)}>
          {t('common.viewAll')}
          <ArrowUpRight />
        </a>
      }
    >
      {context.loading ? (
        <SkeletonRows rows={4} />
      ) : context.error && !c ? (
        context.error.code === 'no_session' ? <EmptyState icon={Layers} title={t('context.emptyTitle')} desc={t('context.emptyDesc')} /> : <ErrorState error={context.error} onRetry={context.reload} compact />
      ) : c ? (
        <div className="ctx-mini">
          <div className="ctx-mini__head">
            <div className="hero-num">
              <AnimatedNumber value={c.utilization * 100} format={(n) => fmt.pct(n / 100)} />
            </div>
            <Badge tone={tone}>{severityLabel(c.health.severity, t)}</Badge>
          </div>
          <div className="ctx-mini__sub">
            <span className="num">{fmt.compact(c.used)}</span> / <span className="num">{fmt.compact(c.max)}</span>
            <span className="subtle truncate"> · {c.session.title}</span>
          </div>
          <SegmentBar segments={contextSegments(c.groups, tx)} total={c.max} format={fmt.compact} ariaLabel={t('context.structure')} height={10} />
          {!compact && <p className="ctx-mini__advice">{adviceText(c.advice[0]!, tx)}</p>}
        </div>
      ) : null}
    </Card>
  );
});

export const RecentCard = memo(function RecentCard({ className, compact }: { className: string; compact: boolean }) {
  const sessions = useSessions();
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const list = sessions.data?.sessions.slice(0, compact ? 4 : 6) ?? [];
  return (
    <Card
      title={t('dashboard.recent')}
      icon={MessagesSquare}
      className={className}
      bodyClass="card__body--flush"
      actions={
        <a className="btn btn--ghost btn--sm" href={href('sessions')}>
          {t('common.viewAll')}
          <ArrowUpRight />
        </a>
      }
    >
      {sessions.loading ? (
        <div style={{ padding: '4px 16px 16px' }}>
          <SkeletonRows rows={5} />
        </div>
      ) : sessions.error && !sessions.data ? (
        <ErrorState error={sessions.error} onRetry={sessions.reload} compact />
      ) : !list.length ? (
        <EmptyState icon={MessagesSquare} title={t('sessions.emptyTitle')} desc={t('sessions.emptyDesc')} />
      ) : (
        <ul className="session-mini">
          {list.map((s) => (
            <li key={s.id}>
              <a href={href('sessions', { id: s.id })}>
                <Dot tone={s.running ? 'ok' : undefined} live={s.running} />
                <span className="session-mini__title truncate">{s.title || s.id.slice(0, 8)}</span>
                <span className="session-mini__time">{fmt.relative(s.modifiedAt, now)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
});

export const WorkspaceCard = memo(function WorkspaceCard({ className, compact }: { className: string; compact: boolean }) {
  const workspace = useWorkspace();
  const { t, locale } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const w = workspace.data?.current;
  const g = w?.git;
  return (
    <Card title={t('dashboard.workspace')} icon={FolderGit2} className={className} actions={<span className="subtle card-hint">{t('dashboard.gitReadOnly')}</span>}>
      {workspace.loading ? (
        <SkeletonRows rows={3} />
      ) : workspace.error && !workspace.data ? (
        <ErrorState error={workspace.error} onRetry={workspace.reload} compact />
      ) : !w ? (
        <EmptyState icon={FolderGit2} title={t('dashboard.noWorkspace')} desc={t('dashboard.noWorkspaceDesc')} />
      ) : (
        <div className="ws-card">
          <div className="ws-card__name">
            <span className="truncate">{w.name}</span>
            {w.running > 0 && <Badge tone="ok">{t('dashboard.wsRunning', { n: w.running })}</Badge>}
          </div>
          <div className="ws-card__path mono truncate" title={w.path}>
            {w.path}
          </div>
          {w.nameOnly ? (
            <p className="ws-card__note">{t('dashboard.wsNameOnly')}</p>
          ) : !w.exists ? (
            <p className="ws-card__note">{t('dashboard.wsMissing')}</p>
          ) : !g ? (
            <p className="ws-card__note">{w.gitError === 'not-repo' ? (w.childRepos?.length ? t('dashboard.gitChildRepos', { n: w.childRepos.length, names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(w.childRepos) }) : t('dashboard.gitNotRepo')) : w.gitError === 'not-installed' ? t('dashboard.gitMissing') : w.gitError === 'timeout' ? t('dashboard.gitTimeout') : t('dashboard.gitFailed', { detail: w.gitErrorDetail ?? '' })}</p>
          ) : (
            <>
              <div className="ws-card__branch">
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
                {!g.upstream && !g.detached && <span className="subtle">{t('dashboard.gitNoUpstream')}</span>}
              </div>
              <div className="ws-card__changes">
                {g.conflicts > 0 && <Badge tone="bad">{t('dashboard.gitConflicts', { n: g.conflicts })}</Badge>}
                <span>{t('dashboard.gitStaged', { n: g.staged })}</span>
                <span>{t('dashboard.gitUnstaged', { n: g.unstaged })}</span>
                <span>{t('dashboard.gitUntracked', { n: g.untracked })}</span>
                {(g.added > 0 || g.removed > 0) && (
                  <span className="num">
                    <span className="diff-add">+{fmt.num(g.added)}</span> <span className="diff-del">−{fmt.num(g.removed)}</span>
                  </span>
                )}
              </div>
              {!compact && g.lastCommit && (
                <div className="ws-card__commit" title={g.lastCommit.subject}>
                  <GitCommitHorizontal />
                  <span className="mono">{g.lastCommit.hash}</span>
                  <span className="truncate">{g.lastCommit.subject}</span>
                  <span className="subtle">{fmt.relative(g.lastCommit.time, now)}</span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Card>
  );
});
