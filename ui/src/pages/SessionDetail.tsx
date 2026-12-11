import { AppWindow, Archive, ArchiveRestore, Copy, Download, FileDown, GitBranch, Layers, Pin, Plus, Star, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExplorerResponse, ExplorerSession, ForkResult, MetaPatchResult, NativeBrief, SessionMetaPatch, SessionTurn, TurnsResponse, UsageReport } from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { ExportDialog } from '../components/ExportDialog';
import { ErrorState, SkeletonRows } from '../components/states';
import { Badge, Button, TierTag } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { ApiError, copyText, download, postJson } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { invalidate, useResource } from '../lib/resource';
import { href, navigate } from '../lib/router';
import { useToast } from '../lib/toast';
import { fresh } from './shared';

const TOOL_KEYS: Record<string, MessageKey> = { read: 'tasks.kindRead', edit: 'tasks.kindEdit', command: 'tasks.kindCommand', search: 'tasks.kindSearch', browser: 'tasks.kindBrowser', mcp: 'tasks.kindMcp', plan: 'tasks.kindPlan', other: 'tasks.kindOther' };

export function workspaceName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function GroupDot({ color }: { color: number }) {
  return <span className="xp-dot" style={{ background: `var(--series-${color})` }} aria-hidden />;
}

/** Sends a change and refreshes the explorer list; returns false (after a toast) when nothing changed. */
export function usePatch() {
  const { t } = useI18n();
  const toast = useToast();
  return async (ids: string[], body: Omit<SessionMetaPatch, 'ids'>, done?: string): Promise<boolean> => {
    try {
      const r = await postJson<MetaPatchResult>('/api/explorer/marks', { ids, ...body });
      invalidate('/api/explorer');
      if (r.failed.length) {
        const code = r.failed[0]!.error;
        toast(t(code === 'host_unsupported' ? 'sessions.hostUnsupported' : code === 'not_confirmed' ? 'sessions.notConfirmed' : 'sessions.patchFailed', { n: r.failed.length }), 'bad');
        return r.updated.length > 0;
      }
      if (done) toast(done);
      return true;
    } catch (e) {
      toast((e as Error).message, 'bad');
      return false;
    }
  };
}

function TurnRow({ turn, focused, canFork, onFork }: { turn: SessionTurn; focused: boolean; canFork: boolean; onFork: () => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focused]);
  const tools = Object.entries(turn.tools)
    .filter(([, n]) => n)
    .sort((a, b) => b[1]! - a[1]!)
    .slice(0, 3);
  return (
    <li ref={ref} className={`xp-turn ${focused ? 'is-focus' : ''}`}>
      <div className="xp-turn__head">
        <span className="xp-turn__no num">#{turn.index + 1}</span>
        <span className="xp-turn__time">{fmt.dateTime(turn.at)}</span>
        {canFork && <Button size="sm" variant="ghost" icon={GitBranch} className="xp-turn__fork" onClick={onFork} title={t('sessions.forkHint')}>{t('sessions.fork')}</Button>}
      </div>
      <p className="xp-turn__prompt">{turn.prompt || <span className="subtle">{t('sessions.noPrompt')}</span>}</p>
      {turn.reply && <p className="xp-turn__reply">{turn.reply}</p>}
      <div className="xp-turn__meta">
        <span>{t('common.steps', { n: turn.steps })}</span>
        {tools.map(([k, n]) => (
          <span key={k}>
            {t(TOOL_KEYS[k] ?? 'tasks.kindOther')} {n}
          </span>
        ))}
        {turn.durationMs !== undefined && turn.durationMs > 0 && <span>{fmt.duration(turn.durationMs)}</span>}
      </div>
    </li>
  );
}

function TagEditor({ session, allTags }: { session: ExplorerSession; allTags: string[] }) {
  const { t } = useI18n();
  const patch = usePatch();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const listId = `xp-tags-${session.id}`;
  const add = async () => {
    const tag = draft.replace(/\s+/g, ' ').trim();
    if (!tag) return;
    setBusy(true);
    if (await patch([session.id], { addTags: [tag] })) setDraft('');
    setBusy(false);
  };
  return (
    <div className="xp-tags">
      {session.tags.map((tag) => (
        <span key={tag} className="chip xp-tag">
          {tag}
          <button type="button" className="xp-tag__x" aria-label={t('sessions.removeTag', { tag })} onClick={() => void patch([session.id], { removeTags: [tag] })}>
            <X size={11} />
          </button>
        </span>
      ))}
      {session.marks.nativeTags.map((tag) => (
        <span key={`n:${tag}`} className="chip" title={t('sessions.nativeTag')}>
          {tag}
        </span>
      ))}
      <form
        className="xp-tags__add"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input className="input input--sm" value={draft} maxLength={32} list={listId} onChange={(e) => setDraft(e.target.value)} placeholder={t('sessions.addTag')} aria-label={t('sessions.addTag')} disabled={busy} />
        <datalist id={listId}>
          {allTags.filter((x) => !session.tags.includes(x)).map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <Button size="sm" iconOnly icon={Plus} type="submit" loading={busy} disabled={!draft.trim()} aria-label={t('sessions.addTag')} />
      </form>
    </div>
  );
}

export function SessionDetail({ session, data, focusStep, onClose }: { session: ExplorerSession; data: ExplorerResponse; focusStep?: number; onClose: () => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const patch = usePatch();
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [forkTurn, setForkTurn] = useState<SessionTurn | null>(null);
  const [forking, setForking] = useState(false);
  // This conversation's calls only (the server filters): the whole year's report was fetched to show one row.
  const usage = useResource<UsageReport>(`/api/usage?days=365&session=${encodeURIComponent(session.id)}`);
  const row = usage.data?.bySession.find((r) => r.key === session.id);
  // The key changes when the conversation does, so turns are fetched again.
  const turns = useResource<TurnsResponse>(`/api/explorer/turns?id=${session.id}&v=${encodeURIComponent(session.modifiedAt ?? '')}-${session.stepCount}`, { maxAgeMs: 60_000 });
  const byId = useMemo(() => new Map(data.sessions.map((s) => [s.id, s])), [data.sessions]);
  const parent = session.forkParentId ? byId.get(session.forkParentId) : undefined;
  const group = data.groups.find((g) => g.id === session.groupId);
  const marks = session.marks;
  const caps = data.capabilities;

  useEffect(() => {
    postJson('/api/explorer/visit', { id: session.id }).catch(() => {});
  }, [session.id]);

  const toggle = async (key: 'starred' | 'pinned', label: string) => {
    setBusy(key);
    await patch([session.id], { [key]: !marks[key] }, label);
    setBusy(null);
  };


  // Only offered while ZeroG is attached to an Antigravity window (enhanced mode); the brief status
  // has the windows without the launch scan.
  const native = useResource<NativeBrief>('/api/native/brief', { pollMs: 30_000 });
  const canOpen = (native.data?.windows.length ?? 0) > 0;
  const [opening, setOpening] = useState(false);
  const openInHost = async () => {
    setOpening(true);
    try {
      await postJson('/api/native/open', { id: session.id });
      toast(t('sessions.openedInAntigravity'));
    } catch (e) {
      toast(e instanceof ApiError && e.code === 'no_window' ? t('sessions.openNoWindow') : (e as Error).message, 'bad');
    } finally {
      setOpening(false);
    }
  };

  const fork = async () => {
    if (!forkTurn) return;
    setForking(true);
    try {
      const r = await postJson<ForkResult>('/api/explorer/fork', { id: session.id, step: forkTurn.endStep, confirm: true });
      invalidate('/api/explorer');
      setForkTurn(null);
      toast(t('sessions.forked'), 'ok', { label: t('sessions.forkOpen'), onClick: () => navigate('sessions', { id: r.newId }) });
    } catch (e) {
      toast(e instanceof ApiError && e.code === 'host_unsupported' ? t('sessions.hostUnsupported', { n: 1 }) : (e as Error).message, 'bad');
    } finally {
      setForking(false);
    }
  };

  const list = turns.data?.turns ?? [];
  const focusTurn = focusStep === undefined ? -1 : list.findIndex((tr) => focusStep >= tr.step && focusStep <= Math.max(tr.endStep, tr.step));
  const lastTurn = list[list.length - 1];

  const rows: [string, React.ReactNode][] = [
    [t('sessions.status'), <Badge tone={session.running ? 'ok' : undefined}>{session.running ? t('sessions.running') : t('sessions.idle')}</Badge>],
    [t('sessions.stepCount'), session.stepCount ? fmt.num(session.stepCount) : '—'],
    [t('sessions.created'), fmt.dateTime(session.createdAt)],
    [t('sessions.modified'), fmt.dateTime(session.modifiedAt)],
    [t('sessions.viewedNative'), fmt.dateTime(marks.viewedAt)],
    [t('sessions.workspaces'), session.workspaces.length ? session.workspaces.map((w) => <div key={w} className="mono truncate" title={w}>{w}</div>) : '—'],
    [t('sessions.models'), session.models.length ? session.models.join(' · ') : '—'],
    [t('sessions.id'), <span className="mono">{session.id}</span>],
  ];

  return (
    <aside className="card detail xp-detail" aria-label={session.title}>
      <header className="detail__head">
        <h2 className="detail__title">{session.title || session.id.slice(0, 8)}</h2>
        <Button variant="ghost" iconOnly icon={X} size="sm" onClick={onClose} aria-label={t('common.close')} />
      </header>

      {caps.nativeMarks && (
        <div className="detail__section">
          <div className="detail__label">
            {t('sessions.nativeMarks')} <TierTag tier="official" />
          </div>
          <div className="xp-marks">
            <Button size="sm" icon={Star} className={`xp-mark ${marks.starred ? 'is-on is-star' : ''}`} aria-pressed={marks.starred} loading={busy === 'starred'} onClick={() => void toggle('starred', marks.starred ? t('sessions.unstarred') : t('sessions.starred'))}>
              {marks.starred ? t('sessions.starOn') : t('sessions.star')}
            </Button>
            <Button size="sm" icon={Pin} className={`xp-mark ${marks.pinned ? 'is-on' : ''}`} aria-pressed={marks.pinned} loading={busy === 'pinned'} onClick={() => void toggle('pinned', marks.pinned ? t('sessions.unpinned') : t('sessions.pinned'))}>
              {marks.pinned ? t('sessions.pinOn') : t('sessions.pin')}
            </Button>
            {marks.archived ? (
              <Button
                size="sm"
                icon={ArchiveRestore}
                loading={busy === 'archived'}
                onClick={async () => {
                  setBusy('archived');
                  await patch([session.id], { archived: false }, t('sessions.unarchived'));
                  setBusy(null);
                }}
              >
                {t('sessions.unarchive')}
              </Button>
            ) : (
              <Button size="sm" icon={Archive} onClick={() => setArchiveOpen(true)}>
                {t('sessions.archive')}
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="detail__section">
        <div className="detail__label">{t('sessions.organize')}</div>
        <TagEditor session={session} allTags={data.tags} />
        <label className="xp-group-pick">
          {group ? <GroupDot color={group.color} /> : <span className="xp-dot xp-dot--none" aria-hidden />}
          <select className="select select--sm" value={session.groupId ?? ''} onChange={(e) => void patch([session.id], { groupId: e.target.value || null })} aria-label={t('sessions.group')}>
            <option value="">{t('sessions.noGroup')}</option>
            {data.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        {session.forkParentId && (
          <div className="xp-forkfrom">
            <GitBranch size={13} />
            {parent ? (
              <a href={href('sessions', { id: parent.id, step: session.forkStep !== undefined ? String(session.forkStep) : undefined })}>{t('sessions.forkFrom', { title: parent.title || parent.id.slice(0, 8) })}</a>
            ) : (
              <span>{t('sessions.forkFrom', { title: session.forkParentId.slice(0, 8) })}</span>
            )}
          </div>
        )}
      </div>

      <dl className="kv">
        {rows.map(([k, v]) => (
          <div className="kv__row" key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>

      <div className="detail__section">
        <div className="detail__label">
          {t('sessions.turns')} <TierTag tier="official" />
          {list.length > 0 && <span className="xp-count num">{list.length}</span>}
        </div>
        {turns.loading ? (
          <SkeletonRows rows={3} />
        ) : turns.error && !turns.data ? (
          <ErrorState error={turns.error} onRetry={turns.reload} />
        ) : list.length ? (
          <ol className="xp-turns">
            {list.map((turn) => (
              <TurnRow
                key={turn.step}
                turn={turn}
                focused={list[focusTurn] === turn}
                canFork={caps.fork && !(session.running && turn === lastTurn)}
                onFork={() => setForkTurn(turn)}
              />
            ))}
          </ol>
        ) : (
          <span className="subtle">{t('sessions.noTurns')}</span>
        )}
      </div>

      <div className="detail__section">
        <div className="detail__label">
          {t('sessions.usage')} <TierTag tier="official" />
        </div>
        {usage.loading ? (
          <SkeletonRows rows={2} />
        ) : row ? (
          <div className="mini-stats mini-stats--3">
            <div>
              <span>{t('usage.calls')}</span>
              <b className="num">{fmt.num(row.calls)}</b>
            </div>
            <div>
              <span>{t('dashboard.metricTokens')}</span>
              <b className="num">{fmt.compact(fresh(row))}</b>
            </div>
            <div>
              <span>{t('usage.cacheRead')}</span>
              <b className="num">{fmt.compact(row.cacheRead)}</b>
            </div>
          </div>
        ) : (
          <span className="subtle">—</span>
        )}
      </div>

      <div className="detail__actions">
        {canOpen && (
          <Button variant="primary" icon={AppWindow} loading={opening} onClick={() => void openInHost()}>
            {t('sessions.openInAntigravity')}
          </Button>
        )}
        <Button variant={canOpen ? undefined : 'primary'} icon={Layers} onClick={() => navigate('context', { session: session.id })}>
          {t('sessions.openContext')}
        </Button>
        <Button icon={FileDown} onClick={() => setExportOpen(true)}>
          {t('sessions.export')}
        </Button>
        <Button
          icon={Download}
          loading={exporting === 'csv'}
          disabled={!row}
          onClick={async () => {
            setExporting('csv');
            try {
              const name = await download(`/api/usage/export?days=365&format=csv&session=${session.id}`, 'zerog-session.csv');
              toast(t('usage.exported', { file: name }));
            } catch (e) {
              toast((e as Error).message, 'bad');
            } finally {
              setExporting(null);
            }
          }}
        >
          {t('sessions.exportUsage')}
        </Button>
        <Button
          icon={Copy}
          variant="ghost"
          onClick={() =>
            copyText(session.id)
              .then(() => toast(t('common.copied')))
              .catch((e: Error) => toast(e.message, 'bad'))
          }
        >
          {t('sessions.copyId')}
        </Button>
      </div>

      <ConfirmDialog
        open={archiveOpen}
        title={t('sessions.archiveTitle', { n: 1 })}
        confirmLabel={t('sessions.archive')}
        cancelLabel={t('common.cancel')}
        busy={busy === 'archived'}
        onClose={() => setArchiveOpen(false)}
        onConfirm={async () => {
          setBusy('archived');
          if (await patch([session.id], { archived: true, confirm: true }, t('sessions.archivedDone'))) setArchiveOpen(false);
          setBusy(null);
        }}
      >
        <p className="dialog__lead">{session.title || session.id}</p>
        <p>{t('sessions.archiveBody')}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={forkTurn !== null}
        title={t('sessions.forkTitle')}
        confirmLabel={t('sessions.forkConfirm')}
        cancelLabel={t('common.cancel')}
        busy={forking}
        onClose={() => setForkTurn(null)}
        onConfirm={() => void fork()}
      >
        {forkTurn && (
          <>
            <p className="dialog__lead">{t('sessions.forkLead', { n: forkTurn.index + 1, steps: forkTurn.endStep + 1 })}</p>
            <p>{t('sessions.forkBody')}</p>
          </>
        )}
      </ConfirmDialog>
      <ExportDialog open={exportOpen} ids={[session.id]} title={session.title || session.id} onClose={() => setExportOpen(false)} />
    </aside>
  );
}
