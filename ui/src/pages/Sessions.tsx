import { Archive, ArchiveRestore, Database, FileDown, FolderOpen, GitBranch, MessagesSquare, Pin, PinOff, RotateCw, Search, SearchX, Settings2, Star, StarOff, Tag, Trash2, X } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { ExplorerResponse, ExplorerSession, FindHit, FindKind, FindResponse, IndexStatus, SearchResponse, SessionGroup } from '../../../src/shared/api';
import { ConfirmDialog, Dialog } from '../components/dialog';
import { ExportDialog } from '../components/ExportDialog';
import { EmptyState, ErrorState, HostDownState, SkeletonRows } from '../components/states';
import { Button, Card, Dot, Segmented, TierTag } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { postJson } from '../lib/api';
import { minQuery } from '../lib/format';
import { useDebounced, useFmt, useNow } from '../lib/hooks';
import { invalidate, isHostDown, useResource } from '../lib/resource';
import { href, navigate, type Route } from '../lib/router';
import { catchUpIndex } from '../lib/search-index';
import { useToast } from '../lib/toast';
import { PageHeader } from '../shell/PageHeader';
import { GroupDot, SessionDetail, usePatch, workspaceName } from './SessionDetail';

type View = 'all' | 'starred' | 'pinned' | 'recent' | 'archived';
type Mode = 'official' | 'local';
type Status = 'all' | 'running' | 'idle';
type Range = 'any' | '1' | '7' | '30';
type Sort = 'recent' | 'created' | 'steps';

const KINDS: FindKind[] = ['message', 'reply', 'command', 'path', 'code'];
const KIND_KEY: Record<FindKind, MessageKey> = { message: 'sessions.kindMessage', reply: 'sessions.kindReply', command: 'sessions.kindCommand', path: 'sessions.kindPath', code: 'sessions.kindCode' };
const PATH_KEY: Record<string, MessageKey> = { read: 'sessions.pathRead', edit: 'sessions.pathEdit', search: 'sessions.pathSearch' };
const RECENT_LIMIT = 30;
const HITS_PER_ROW = 3;
/** Rows drawn at first and per "show more": thousands of conversations at once made every update slow. */
export const LIST_PAGE = 200;

interface Row {
  s: ExplorerSession;
  snippet?: string;
  source?: string;
  hits?: FindHit[];
  more?: number;
}

/** Excerpt with the matched parts marked. */
export function Marked({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  ranges.forEach(([a, b], i) => {
    if (a < at) return;
    if (a > at) parts.push(text.slice(at, a));
    parts.push(<mark key={i}>{text.slice(a, b)}</mark>);
    at = b;
  });
  parts.push(text.slice(at));
  return <>{parts}</>;
}

const viewedAt = (s: ExplorerSession) => [s.visitedAt, s.marks.viewedAt].filter(Boolean).sort().pop();

interface RowProps extends Row {
  group: SessionGroup | undefined;
  picked: boolean;
  selected: boolean;
  /** The recent view sorts and dates by the last visit. */
  recent: boolean;
  /** The search the row's links carry (the one its results are for). */
  q: string;
  local: boolean;
  now: number;
  onPick: (id: string, on: boolean) => void;
}

/** One conversation in the list. Memoised: typing in the search box or picking another row leaves the others alone. */
const SessionRow = memo(function SessionRow({ s, snippet, source, hits, more, group: g, picked, selected, recent, q, local, now, onPick }: RowProps) {
  const { t } = useI18n();
  const fmt = useFmt();
  return (
    <li className={`xp-row ${picked ? 'is-picked' : ''}`}>
      <label className="xp-check">
        <input type="checkbox" checked={picked} onChange={(e) => onPick(s.id, e.target.checked)} aria-label={t('sessions.pick', { title: s.title || s.id.slice(0, 8) })} />
      </label>
      <a className={`session-row ${selected ? 'is-selected' : ''}`} href={href('sessions', { id: s.id, q: q || undefined, mode: local ? 'local' : undefined })} aria-current={selected ? 'true' : undefined}>
        <Dot tone={s.running ? 'ok' : undefined} live={s.running} />
        <div className="session-row__main">
          <div className="session-row__title xp-title">
            {s.marks.pinned && <Pin className="xp-ico xp-ico--pin" aria-label={t('sessions.pinOn')} />}
            {s.marks.starred && <Star className="xp-ico xp-ico--star" aria-label={t('sessions.starOn')} />}
            <span className="truncate">{s.title || s.id.slice(0, 8)}</span>
          </div>
          {hits ? null : snippet ? (
            <div className="session-row__snippet truncate">
              <span className="session-row__src">{source === 'agent' ? t('sessions.matchAgent') : source === 'user' ? t('sessions.matchUser') : t('sessions.matchOther')}</span>
              {snippet}
            </div>
          ) : (
            <div className="session-row__meta">
              {s.workspaces[0] && (
                <span className="chip" title={s.workspaces[0]}>
                  <FolderOpen size={11} />
                  {workspaceName(s.workspaces[0])}
                </span>
              )}
              {g && (
                <span className="chip">
                  <GroupDot color={g.color} />
                  {g.name}
                </span>
              )}
              {s.tags.slice(0, 2).map((x) => (
                <span key={x} className="chip xp-tagchip">
                  #{x}
                </span>
              ))}
              {s.tags.length > 2 && <span className="subtle">+{s.tags.length - 2}</span>}
              {s.forkParentId && <GitBranch size={12} aria-label={t('sessions.isFork')} />}
              {s.stepCount > 0 && <span>{t('common.steps', { n: s.stepCount })}</span>}
            </div>
          )}
        </div>
        <span className="session-row__time">{fmt.relative(recent ? viewedAt(s) : s.modifiedAt, now)}</span>
      </a>
      {hits && (
        <div className="xp-hits">
          {hits.map((h) => (
            <a key={`${h.kind}:${h.step}:${h.text.length}`} className="xp-hit" href={href('sessions', { id: s.id, step: String(h.step), q: q || undefined, mode: 'local' })} onClick={(e) => e.stopPropagation()}>
              <span className="xp-hit__kind">
                {h.kind === 'path' && h.extra ? t(PATH_KEY[h.extra] ?? KIND_KEY.path) : t(KIND_KEY[h.kind])}
                {h.kind === 'code' && h.extra ? ` · ${h.extra}` : ''}
              </span>
              <span className={`xp-hit__text truncate ${h.kind === 'command' || h.kind === 'path' || h.kind === 'code' ? 'mono' : ''}`}>
                <Marked text={h.text} ranges={h.ranges} />
              </span>
            </a>
          ))}
          {more !== undefined && more > 0 && <span className="xp-hit__more subtle">{t('sessions.moreHits', { n: more })}</span>}
        </div>
      )}
    </li>
  );
});

function IndexFoot({ index, onChanged }: { index: IndexStatus; onChanged: () => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(30_000);
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const run = async (op: 'refresh' | 'clear') => {
    setBusy(op);
    try {
      await postJson<IndexStatus>('/api/explorer/index', { op });
      onChanged();
      if (op === 'clear') {
        setClearOpen(false);
        toast(t('sessions.indexCleared'));
      }
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(null);
    }
  };
  if (!index.enabled) {
    return (
      <div className="xp-index">
        <Database size={13} />
        <span>{t('sessions.indexOff')}</span>
        <a href={href('settings')}>{t('sessions.indexTurnOn')}</a>
        {index.bytes > 0 && (
          <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setClearOpen(true)}>
            {t('sessions.indexClear')}
          </Button>
        )}
        <ClearDialog open={clearOpen} busy={busy === 'clear'} onClose={() => setClearOpen(false)} onConfirm={() => void run('clear')} />
      </div>
    );
  }
  const building = index.building || index.indexed < index.sessions;
  return (
    <div className="xp-index">
      <Database size={13} />
      <span>
        {building ? t('sessions.indexBuilding', { done: index.indexed, total: index.sessions }) : t('sessions.indexReady', { n: index.indexed })}
        {index.bytes > 0 && <span className="subtle"> · {fmt.bytes(index.bytes)}</span>}
        {index.updatedAt && <span className="subtle"> · {t('sessions.indexUpdated', { when: fmt.relative(index.updatedAt, now) })}</span>}
      </span>
      {index.error && <span className="xp-index__err" title={index.error}>{t('sessions.indexError')}</span>}
      <span className="foot-sep" />
      <Button size="sm" variant="ghost" icon={RotateCw} loading={busy === 'refresh' || index.building} onClick={() => void run('refresh')}>
        {t('sessions.indexRefresh')}
      </Button>
      <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setClearOpen(true)} disabled={!index.bytes}>
        {t('sessions.indexClear')}
      </Button>
      <ClearDialog open={clearOpen} busy={busy === 'clear'} onClose={() => setClearOpen(false)} onConfirm={() => void run('clear')} />
    </div>
  );
}

function ClearDialog({ open, busy, onClose, onConfirm }: { open: boolean; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const { t } = useI18n();
  return (
    <ConfirmDialog open={open} title={t('sessions.indexClearTitle')} confirmLabel={t('sessions.indexClear')} cancelLabel={t('common.cancel')} busy={busy} onClose={onClose} onConfirm={onConfirm}>
      <p>{t('sessions.indexClearBody')}</p>
    </ConfirmDialog>
  );
}

function GroupsDialog({ open, groups, onClose }: { open: boolean; groups: SessionGroup[]; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await postJson('/api/explorer/groups', body);
      invalidate('/api/explorer');
      return true;
    } catch (e) {
      toast((e as Error).message, 'bad');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      title={t('sessions.groupsTitle')}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('common.done')}
        </Button>
      }
    >
      <p>{t('sessions.groupsHint')}</p>
      {groups.length > 0 && (
        <ul className="xp-groups">
          {groups.map((g) => (
            <li key={g.id}>
              <div className="xp-swatches" role="radiogroup" aria-label={t('sessions.groupColor')}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={g.color === c} className="xp-swatch" style={{ background: `var(--series-${c})` }} onClick={() => void send({ op: 'update', id: g.id, color: c })} aria-label={`${c}`} />
                ))}
              </div>
              <input
                className="input input--sm"
                defaultValue={g.name}
                maxLength={40}
                aria-label={t('sessions.groupName')}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== g.name) void send({ op: 'update', id: g.id, name: v });
                  else e.target.value = g.name;
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <Button size="sm" variant="ghost" iconOnly icon={Trash2} aria-label={t('sessions.groupDelete', { name: g.name })} title={t('sessions.groupDeleteHint')} onClick={() => void send({ op: 'delete', id: g.id })} />
            </li>
          ))}
        </ul>
      )}
      <form
        className="xp-groups__new"
        onSubmit={async (e) => {
          e.preventDefault();
          if (name.trim() && (await send({ op: 'create', name: name.trim() }))) setName('');
        }}
      >
        <input className="input input--sm" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={t('sessions.groupNew')} aria-label={t('sessions.groupNew')} />
        <Button size="sm" type="submit" loading={busy} disabled={!name.trim()}>
          {t('sessions.groupCreate')}
        </Button>
      </form>
    </Dialog>
  );
}

function TagsDialog({ open, ids, sessions, allTags, onClose }: { open: boolean; ids: string[]; sessions: ExplorerSession[]; allTags: string[]; onClose: () => void }) {
  const { t } = useI18n();
  const patch = usePatch();
  const [draft, setDraft] = useState('');
  const present = useMemo(() => {
    const set = new Set(ids);
    const count = new Map<string, number>();
    for (const s of sessions) if (set.has(s.id)) for (const tag of s.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]);
  }, [ids, sessions]);
  return (
    <Dialog
      open={open}
      title={t('sessions.tagsTitle', { n: ids.length })}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('common.done')}
        </Button>
      }
    >
      <form
        className="xp-groups__new"
        onSubmit={async (e) => {
          e.preventDefault();
          const tag = draft.trim();
          if (tag && (await patch(ids, { addTags: [tag] }, t('sessions.tagAdded', { tag, n: ids.length })))) setDraft('');
        }}
      >
        <input className="input input--sm" value={draft} maxLength={32} list="xp-all-tags" onChange={(e) => setDraft(e.target.value)} placeholder={t('sessions.addTag')} aria-label={t('sessions.addTag')} />
        <datalist id="xp-all-tags">
          {allTags.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <Button size="sm" type="submit" disabled={!draft.trim()}>
          {t('sessions.tagAdd')}
        </Button>
      </form>
      {present.length > 0 && (
        <>
          <p>{t('sessions.tagsPresent')}</p>
          <div className="xp-tags">
            {present.map(([tag, n]) => (
              <span key={tag} className="chip xp-tag">
                {tag}
                <span className="subtle num">{n}</span>
                <button type="button" className="xp-tag__x" aria-label={t('sessions.removeTag', { tag })} onClick={() => void patch(ids, { removeTags: [tag] })}>
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        </>
      )}
    </Dialog>
  );
}

export function SessionsPage({ route }: { route: Route }) {
  const { t } = useI18n();
  const now = useNow(30_000);
  const patch = usePatch();
  const [query, setQuery] = useState(route.params.get('q') ?? '');
  const [mode, setMode] = useState<Mode>(route.params.get('mode') === 'local' ? 'local' : 'official');
  const [kinds, setKinds] = useState<FindKind[]>([]);
  const [view, setView] = useState<View>('all');
  const [workspace, setWorkspace] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const [range, setRange] = useState<Range>('any');
  const [model, setModel] = useState('');
  const [tag, setTag] = useState('');
  const [group, setGroup] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<'archive' | 'tags' | 'groups' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const selectedId = route.params.get('id');
  const stepParam = route.params.get('step');
  const focusStep = stepParam !== null && /^\d+$/.test(stepParam) ? Number(stepParam) : undefined;

  const explorer = useResource<ExplorerResponse>('/api/explorer', { pollMs: 20_000 });
  const data = explorer.data;
  const q = useDebounced(query.trim(), 260);
  const searching = q.length >= minQuery(q);
  const indexOn = data?.index.enabled ?? true;
  // Each pause in typing is a new query: the last results stay up until the new ones are in, instead of skeletons.
  const official = useResource<SearchResponse>(searching && mode === 'official' ? `/api/search?q=${encodeURIComponent(q)}` : null, { maxAgeMs: 30_000, keepPrevious: true });
  const local = useResource<FindResponse>(searching && mode === 'local' && indexOn ? `/api/explorer/find?q=${encodeURIComponent(q)}&kinds=${kinds.join(',')}` : null, { maxAgeMs: 10_000, keepPrevious: true });
  // The explorer's GETs leave the index alone: when they show it behind, ask for it to catch up.
  useEffect(() => void catchUpIndex(data?.index), [data?.index]);
  useEffect(() => void catchUpIndex(local.data?.index), [local.data?.index]);

  // A route with a query (from the palette) switches the box to it.
  useEffect(() => {
    const rq = route.params.get('q');
    if (rq !== null) setQuery(rq);
    if (route.params.get('mode') === 'local') setMode('local');
  }, [route.params]);

  const all = useMemo(() => data?.sessions ?? [], [data?.sessions]);
  const byId = useMemo(() => new Map(all.map((s) => [s.id, s])), [all]);
  const groupsById = useMemo(() => new Map((data?.groups ?? []).map((g) => [g.id, g])), [data?.groups]);
  const workspaces = useMemo(() => [...new Set(all.flatMap((s) => s.workspaces))].sort(), [all]);
  const models = useMemo(() => [...new Set(all.flatMap((s) => s.models))].sort(), [all]);
  const counts = useMemo(
    () => ({
      all: all.filter((s) => !s.marks.archived).length,
      starred: all.filter((s) => s.marks.starred).length,
      pinned: all.filter((s) => s.marks.pinned).length,
      archived: all.filter((s) => s.marks.archived).length,
    }),
    [all],
  );

  const rows = useMemo(() => {
    let items: Row[];
    if (searching && mode === 'official') {
      items = (official.data?.hits ?? []).flatMap((h) => {
        const s = byId.get(h.id);
        return s ? [{ s, snippet: h.snippet, source: h.matchSource }] : [];
      });
    } else if (searching && mode === 'local') {
      const grouped = new Map<string, FindHit[]>();
      for (const h of local.data?.hits ?? []) grouped.set(h.sessionId, [...(grouped.get(h.sessionId) ?? []), h]);
      items = [...grouped].flatMap(([id, hits]) => {
        const s = byId.get(id);
        return s ? [{ s, hits: hits.slice(0, HITS_PER_ROW), more: hits.length - HITS_PER_ROW }] : [];
      });
    } else items = all.map((s) => ({ s }));

    const since = range === 'any' ? 0 : now - Number(range) * 86_400_000;
    items = items.filter(({ s }) => {
      if (view === 'archived' ? !s.marks.archived : s.marks.archived) return false;
      if (view === 'starred' && !s.marks.starred) return false;
      if (view === 'pinned' && !s.marks.pinned) return false;
      if (view === 'recent' && !viewedAt(s)) return false;
      if (workspace && !s.workspaces.includes(workspace)) return false;
      if (status !== 'all' && (status === 'running') !== s.running) return false;
      if (since && !(Date.parse(s.modifiedAt ?? '') >= since)) return false;
      if (model && !s.models.includes(model)) return false;
      if (tag && !s.tags.includes(tag)) return false;
      if (group && (group === '-' ? s.groupId : s.groupId !== group)) return false;
      return true;
    });
    if (view === 'recent') return [...items].sort((a, b) => (viewedAt(b.s) ?? '').localeCompare(viewedAt(a.s) ?? '')).slice(0, RECENT_LIMIT);
    if (searching) return items;
    const key = (s: ExplorerSession) => (sort === 'steps' ? String(s.stepCount).padStart(9, '0') : sort === 'created' ? (s.createdAt ?? '') : (s.modifiedAt ?? ''));
    // Pinned conversations stay on top, as in Antigravity.
    return [...items].sort((a, b) => Number(b.s.marks.pinned) - Number(a.s.marks.pinned) || key(b.s).localeCompare(key(a.s)));
  }, [all, byId, searching, mode, official.data, local.data, view, workspace, status, range, model, tag, group, sort, now]);

  // How many rows are drawn: back to one page whenever the list itself changes (another search, filter or order).
  const listKey = [q, mode, kinds.join(','), view, workspace, status, range, model, tag, group, sort].join('\n');
  const [more, setMore] = useState({ key: listKey, limit: LIST_PAGE });
  const limit = more.key === listKey ? more.limit : LIST_PAGE;
  const shownRows = rows.length > limit ? rows.slice(0, limit) : rows;

  const visibleIds = rows.map((r) => r.s.id);
  const pickedIds = [...picked].filter((id) => byId.has(id));
  const allPicked = visibleIds.length > 0 && visibleIds.every((id) => picked.has(id));
  const pick = useCallback(
    (id: string, on: boolean) =>
      setPicked((prev) => {
        const next = new Set(prev);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      }),
    [],
  );

  const batch = async (key: string, body: Parameters<typeof patch>[1], done: string) => {
    setBusy(key);
    const ok = await patch(pickedIds, body, done);
    setBusy(null);
    return ok;
  };
  const [exportOpen, setExportOpen] = useState(false);

  const selected = selectedId ? (byId.get(selectedId) ?? null) : null;
  const hostDown = isHostDown(explorer.error);
  const results = mode === 'official' ? official : local;
  const loadingResults = searching && results.loading && (mode === 'official' || indexOn);
  const filtered = Boolean(workspace || status !== 'all' || range !== 'any' || model || tag || group);
  const pickedSessions = pickedIds.map((id) => byId.get(id)!);
  const anyStarred = pickedSessions.some((s) => !s.marks.starred);
  const anyPinned = pickedSessions.some((s) => !s.marks.pinned);
  const caps = data?.capabilities;

  const viewOptions: { value: View; label: string }[] = [
    { value: 'all', label: `${t('sessions.viewAll')} ${counts.all}` },
    { value: 'starred', label: `${t('sessions.viewStarred')} ${counts.starred}` },
    { value: 'pinned', label: `${t('sessions.viewPinned')} ${counts.pinned}` },
    { value: 'recent', label: t('sessions.viewRecent') },
    { value: 'archived', label: `${t('sessions.viewArchived')} ${counts.archived}` },
  ];

  return (
    <div className="page">
      <PageHeader title={t('sessions.title')} subtitle={t('sessions.subtitle')} updatedAt={explorer.updatedAt} stale={explorer.stale} refreshing={explorer.refreshing} onRefresh={explorer.reload} />

      <div className="toolbar xp-search">
        <label className="search toolbar__search">
          <Search />
          <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={mode === 'local' ? t('sessions.searchLocal') : t('sessions.searchPlaceholder')} aria-label={mode === 'local' ? t('sessions.searchLocal') : t('sessions.searchPlaceholder')} />
        </label>
        <Segmented<Mode>
          value={mode}
          onChange={setMode}
          label={t('sessions.searchMode')}
          options={[
            { value: 'official', label: t('sessions.modeOfficial') },
            { value: 'local', label: t('sessions.modeLocal') },
          ]}
        />
        <TierTag tier="official" />
      </div>
      {mode === 'local' && (
        <div className="chips xp-kinds" role="group" aria-label={t('sessions.kinds')}>
          <button type="button" className={`chip chip--btn ${kinds.length === 0 ? 'is-on' : ''}`} aria-pressed={kinds.length === 0} onClick={() => setKinds([])}>
            {t('sessions.kindAll')}
          </button>
          {KINDS.map((k) => (
            <button key={k} type="button" className={`chip chip--btn ${kinds.includes(k) ? 'is-on' : ''}`} aria-pressed={kinds.includes(k)} onClick={() => setKinds((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]))}>
              {t(KIND_KEY[k])}
            </button>
          ))}
          {local.data && searching && <span className="subtle">{local.data.truncated ? t('sessions.hitsTruncated', { shown: local.data.hits.length, n: local.data.total }) : t('sessions.hits', { n: local.data.total })}</span>}
        </div>
      )}

      <div className="toolbar xp-filters">
        <Segmented<View> value={view} onChange={setView} label={t('sessions.view')} options={viewOptions} />
        <select className="select select--sm" value={workspace} onChange={(e) => setWorkspace(e.target.value)} aria-label={t('sessions.workspaces')}>
          <option value="">{t('sessions.allWorkspaces')}</option>
          {workspaces.map((w) => (
            <option key={w} value={w}>
              {workspaceName(w)}
            </option>
          ))}
        </select>
        <select className="select select--sm" value={range} onChange={(e) => setRange(e.target.value as Range)} aria-label={t('sessions.range')}>
          <option value="any">{t('sessions.rangeAny')}</option>
          <option value="1">{t('sessions.range1')}</option>
          <option value="7">{t('sessions.range7')}</option>
          <option value="30">{t('sessions.range30')}</option>
        </select>
        <select className="select select--sm" value={status} onChange={(e) => setStatus(e.target.value as Status)} aria-label={t('sessions.status')}>
          <option value="all">{t('sessions.allStatus')}</option>
          <option value="running">{t('sessions.running')}</option>
          <option value="idle">{t('sessions.idle')}</option>
        </select>
        {models.length > 0 && (
          <select className="select select--sm" value={model} onChange={(e) => setModel(e.target.value)} aria-label={t('sessions.models')}>
            <option value="">{t('sessions.allModels')}</option>
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        )}
        {(data?.tags.length ?? 0) > 0 && (
          <select className="select select--sm" value={tag} onChange={(e) => setTag(e.target.value)} aria-label={t('sessions.tag')}>
            <option value="">{t('sessions.allTags')}</option>
            {data!.tags.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        )}
        <select className="select select--sm" value={group} onChange={(e) => setGroup(e.target.value)} aria-label={t('sessions.group')}>
          <option value="">{t('sessions.allGroups')}</option>
          <option value="-">{t('sessions.noGroup')}</option>
          {(data?.groups ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <Button size="sm" variant="ghost" icon={Settings2} onClick={() => setDialog('groups')}>
          {t('sessions.groupsManage')}
        </Button>
        {!searching && view !== 'recent' && (
          <select className="select select--sm" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('sessions.sort')}>
            <option value="recent">{t('sessions.sortRecent')}</option>
            <option value="created">{t('sessions.sortCreated')}</option>
            <option value="steps">{t('sessions.sortSteps')}</option>
          </select>
        )}
        {filtered && (
          <Button
            size="sm"
            variant="ghost"
            icon={X}
            onClick={() => {
              setWorkspace('');
              setStatus('all');
              setRange('any');
              setModel('');
              setTag('');
              setGroup('');
            }}
          >
            {t('sessions.clearFilters')}
          </Button>
        )}
      </div>

      {pickedIds.length > 0 && (
        <div className="xp-batch" role="toolbar" aria-label={t('sessions.batch')}>
          <span className="xp-batch__count">{t('sessions.picked', { n: pickedIds.length })}</span>
          {caps?.nativeMarks && (
            <>
              <Button size="sm" icon={anyStarred ? Star : StarOff} loading={busy === 'star'} onClick={() => void batch('star', { starred: anyStarred }, anyStarred ? t('sessions.starredN', { n: pickedIds.length }) : t('sessions.unstarredN', { n: pickedIds.length }))}>
                {anyStarred ? t('sessions.star') : t('sessions.unstar')}
              </Button>
              <Button size="sm" icon={anyPinned ? Pin : PinOff} loading={busy === 'pin'} onClick={() => void batch('pin', { pinned: anyPinned }, anyPinned ? t('sessions.pinnedN', { n: pickedIds.length }) : t('sessions.unpinnedN', { n: pickedIds.length }))}>
                {anyPinned ? t('sessions.pin') : t('sessions.unpin')}
              </Button>
              {view === 'archived' ? (
                <Button size="sm" icon={ArchiveRestore} loading={busy === 'unarchive'} onClick={async () => (await batch('unarchive', { archived: false }, t('sessions.unarchivedN', { n: pickedIds.length }))) && setPicked(new Set())}>
                  {t('sessions.unarchive')}
                </Button>
              ) : (
                <Button size="sm" icon={Archive} onClick={() => setDialog('archive')}>
                  {t('sessions.archive')}
                </Button>
              )}
            </>
          )}
          <Button size="sm" icon={Tag} onClick={() => setDialog('tags')}>
            {t('sessions.tags')}
          </Button>
          <select
            className="select select--sm"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v) void batch('group', { groupId: v === '-' ? null : v }, v === '-' ? t('sessions.ungroupedN', { n: pickedIds.length }) : t('sessions.groupedN', { n: pickedIds.length, name: data?.groups.find((g) => g.id === v)?.name ?? '' }));
            }}
            aria-label={t('sessions.moveToGroup')}
          >
            <option value="">{t('sessions.moveToGroup')}</option>
            {(data?.groups ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
            <option value="-">{t('sessions.ungroup')}</option>
          </select>
          <Button size="sm" icon={FileDown} onClick={() => setExportOpen(true)}>
            {t('sessions.export')}
          </Button>
          <span className="foot-sep" />
          <Button size="sm" variant="ghost" icon={X} onClick={() => setPicked(new Set())}>
            {t('sessions.unpick')}
          </Button>
        </div>
      )}

      <div className={`split ${selected ? 'has-detail' : ''}`}>
        <Card bodyClass="card__body--flush" className="split__list" footer={data && <IndexFoot index={data.index} onChanged={() => void explorer.reload()} />}>
          {hostDown && !data ? (
            <HostDownState onRetry={explorer.reload} />
          ) : explorer.error && !data ? (
            <ErrorState error={explorer.error} onRetry={explorer.reload} />
          ) : explorer.loading || loadingResults ? (
            <div style={{ padding: 16 }}>
              <SkeletonRows rows={8} />
            </div>
          ) : searching && mode === 'local' && !indexOn ? (
            <EmptyState icon={Database} title={t('sessions.indexOff')} desc={t('sessions.indexOffDesc')} />
          ) : searching && results.error ? (
            <ErrorState error={results.error} onRetry={results.reload} />
          ) : !rows.length ? (
            searching ? (
              <EmptyState icon={SearchX} title={t('sessions.noResults', { q })} desc={mode === 'local' && data && data.index.indexed < data.index.sessions ? t('sessions.indexBuilding', { done: data.index.indexed, total: data.index.sessions }) : undefined} />
            ) : all.length && (filtered || view !== 'all') ? (
              <EmptyState icon={MessagesSquare} title={t('sessions.noneHere')} />
            ) : (
              <EmptyState icon={MessagesSquare} title={t('sessions.emptyTitle')} desc={t('sessions.emptyDesc')} />
            )
          ) : (
            <>
              <div className="xp-listhead">
                <label className="xp-check">
                  <input type="checkbox" checked={allPicked} onChange={(e) => setPicked(e.target.checked ? new Set([...picked, ...visibleIds]) : new Set([...picked].filter((id) => !visibleIds.includes(id))))} aria-label={t('sessions.pickAll')} />
                </label>
                <span className="subtle">{t('common.sessionsCount', { n: rows.length })}</span>
              </div>
              <ul className="session-list xp-list" aria-label={t('sessions.title')}>
                {shownRows.map((r) => (
                  <SessionRow
                    key={r.s.id}
                    {...r}
                    group={r.s.groupId ? groupsById.get(r.s.groupId) : undefined}
                    picked={picked.has(r.s.id)}
                    selected={r.s.id === selectedId}
                    recent={view === 'recent'}
                    q={searching ? q : ''}
                    local={mode === 'local'}
                    now={now}
                    onPick={pick}
                  />
                ))}
              </ul>
              {rows.length > limit && (
                <div className="pad center">
                  <Button size="sm" variant="ghost" onClick={() => setMore({ key: listKey, limit: limit + LIST_PAGE })}>
                    {t('common.showMore', { n: rows.length - limit })}
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
        {selected && data ? (
          <SessionDetail key={selected.id} session={selected} data={data} focusStep={focusStep} onClose={() => navigate('sessions', { q: query || undefined, mode: mode === 'local' ? 'local' : undefined })} />
        ) : (
          <div className="split__hint card">
            <EmptyState icon={MessagesSquare} title={t('sessions.selectHint')} />
          </div>
        )}
      </div>

      <ConfirmDialog
        open={dialog === 'archive'}
        title={t('sessions.archiveTitle', { n: pickedIds.length })}
        confirmLabel={t('sessions.archive')}
        cancelLabel={t('common.cancel')}
        busy={busy === 'archive'}
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          if (await batch('archive', { archived: true, confirm: true }, t('sessions.archivedN', { n: pickedIds.length }))) {
            setDialog(null);
            setPicked(new Set());
          }
        }}
      >
        <p>{t('sessions.archiveBody')}</p>
      </ConfirmDialog>
      <TagsDialog open={dialog === 'tags'} ids={pickedIds} sessions={all} allTags={data?.tags ?? []} onClose={() => setDialog(null)} />
      <GroupsDialog open={dialog === 'groups'} groups={data?.groups ?? []} onClose={() => setDialog(null)} />
      <ExportDialog open={exportOpen} ids={pickedIds} onClose={() => setExportOpen(false)} />
    </div>
  );
}
