import { BookOpen, ClipboardCopy, CopyPlus, CornerDownLeft, History, MessagesSquare, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  PROMPT_AUTO_VARIABLES,
  PROMPT_SCENES,
  type PromptHistoryItem,
  type PromptHistoryResponse,
  type PromptInsertResult,
  type PromptSaveRequest,
  type PromptScene,
  type PromptsResponse,
  type PromptTemplate,
} from '../../../src/shared/api';
import { Dialog } from '../components/dialog';
import { EmptyState, ErrorState, HostDownState, SkeletonRows } from '../components/states';
import { Button, Segmented } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { ApiError, copyText, postJson } from '../lib/api';
import { useDebounced, useFmt } from '../lib/hooks';
import { invalidate, isHostDown, useResource } from '../lib/resource';
import { navigate, type Route } from '../lib/router';
import { useToast } from '../lib/toast';
import { PageHeader } from '../shell/PageHeader';

type Tab = 'templates' | 'history';
type Filter = 'all' | 'favorites' | 'project' | 'mine';
const LIST = '/api/prompts';
const VARIABLE = /\{\{\s*([^{}\n]{1,40}?)\s*\}\}/g;
const isAuto = (name: string) => (PROMPT_AUTO_VARIABLES as readonly string[]).includes(name);

/** Same rule as the server: a placeholder with a value is replaced, the others stay visible. */
function fill(body: string, values: Record<string, string | undefined>): string {
  return body.replace(VARIABLE, (whole, raw: string) => {
    const v = values[raw.trim()];
    return v !== undefined && v.trim() !== '' ? v : whole;
  });
}
function variablesOf(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(VARIABLE)) {
    const name = m[1]!.trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}
const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Inserting goes through Antigravity's window; when that cannot happen the text is copied instead. */
function useInsert() {
  const { t } = useI18n();
  const toast = useToast();
  return async (text: string, id?: string) => {
    let r: PromptInsertResult;
    try {
      r = await postJson<PromptInsertResult>('/api/prompts/insert', { text, ...(id ? { id } : {}) });
    } catch {
      r = { inserted: false, reason: 'failed' };
    }
    if (r.inserted) {
      toast(t('prompts.inserted'));
      if (id) invalidate(LIST);
      return;
    }
    const why: Record<NonNullable<PromptInsertResult['reason']>, MessageKey> = { 'no-window': 'prompts.insertNoWindow', off: 'prompts.insertOff', 'no-input': 'prompts.insertNoInput', failed: 'prompts.insertFailed' };
    try {
      await copyText(text);
      toast(`${t(why[r.reason ?? 'failed'])} ${t('prompts.copiedInstead')}`, 'warn');
    } catch {
      toast(t(why[r.reason ?? 'failed']), 'bad');
    }
  };
}

function TemplateEditor({
  open,
  initial,
  projects,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: PromptSaveRequest & { id?: string };
  projects: PromptsResponse['projects'];
  onClose: () => void;
  onSaved: (t: PromptTemplate) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Starts from `initial` each time it opens; a re-render while open keeps what was typed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (open) {
      setDraft(initial);
      setError('');
    }
  }, [open]);
  const vars = variablesOf(draft.body);
  const valid = draft.title.trim().length > 0 && draft.body.trim().length > 0;
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const saved = await postJson<PromptTemplate>('/api/prompts/save', {
        ...(draft.id ? { id: draft.id } : {}),
        title: draft.title,
        body: draft.body,
        scene: draft.scene ?? null,
        project: draft.project ?? null,
      });
      toast(t('common.saved'));
      onSaved(saved);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      wide
      title={t(draft.id ? 'prompts.editorEdit' : 'prompts.editorNew')}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} disabled={!valid} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="pr-editor">
        <label className="pr-editor__row">
          <span>{t('prompts.fTitle')}</span>
          <input className="input" value={draft.title} maxLength={80} onChange={(e) => setDraft({ ...draft, title: e.target.value })} autoFocus />
        </label>
        <div className="pr-editor__pair">
          <label className="pr-editor__row">
            <span>{t('prompts.fScene')}</span>
            <select className="select" value={draft.scene ?? ''} onChange={(e) => setDraft({ ...draft, scene: (e.target.value || null) as PromptScene | null })}>
              <option value="">{t('prompts.fSceneNone')}</option>
              {PROMPT_SCENES.map((s) => (
                <option key={s} value={s}>
                  {t(`prompts.scene_${s}` as MessageKey)}
                </option>
              ))}
            </select>
          </label>
          <label className="pr-editor__row">
            <span>{t('prompts.fProject')}</span>
            <select className="select" value={draft.project ?? ''} onChange={(e) => setDraft({ ...draft, project: e.target.value || null })}>
              <option value="">{t('prompts.fProjectAll')}</option>
              {projects.map((p) => (
                <option key={p.path} value={p.path} title={p.path}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="pr-editor__row">
          <span>{t('prompts.fBody')}</span>
          <textarea className="input pr-editor__body" value={draft.body} maxLength={20000} rows={10} spellCheck={false} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
        </label>
        <p className="pr-editor__hint">{t('prompts.fBodyHint', { example: `{{${t('prompts.varExample')}}}` })}</p>
        {vars.length > 0 && (
          <div className="pr-vars">
            {vars.map((v) => (
              <span key={v} className={`pr-var ${isAuto(v) ? 'is-auto' : ''}`}>
                {isAuto(v) ? t(`prompts.auto_${v}` as MessageKey) : v}
              </span>
            ))}
          </div>
        )}
        {error && <p className="pr-editor__error">{error}</p>}
      </div>
    </Dialog>
  );
}

function TemplateRow({
  tpl,
  open,
  auto,
  projectName,
  onToggle,
  onEdit,
  onCopy,
  onDelete,
  onFavorite,
}: {
  tpl: PromptTemplate;
  open: boolean;
  auto: Record<string, string | undefined>;
  projectName?: string;
  onToggle: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onFavorite: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const insert = useInsert();
  const [values, setValues] = useState<Record<string, string>>({});
  const own = tpl.variables.filter((v) => !isAuto(v) || !auto[v]);
  const text = fill(tpl.body, { ...auto, ...values });
  const left = own.filter((v) => !values[v]?.trim()).length;
  const firstLine = fill(tpl.body, auto).split('\n').find((l) => l.trim()) ?? '';
  return (
    <li className={`pr-item ${open ? 'is-open' : ''}`}>
      <div className="pr-item__head">
        <button type="button" className={`pr-star ${tpl.favorite ? 'is-on' : ''}`} aria-pressed={tpl.favorite} aria-label={t(tpl.favorite ? 'prompts.unfavorite' : 'prompts.favorite')} title={t(tpl.favorite ? 'prompts.unfavorite' : 'prompts.favorite')} onClick={onFavorite}>
          <Star />
        </button>
        <button type="button" className="pr-item__main" aria-expanded={open} onClick={onToggle}>
          <span className="pr-item__title">
            <span className="truncate">{tpl.title}</span>
            {tpl.scene && <span className="pr-tag">{t(`prompts.scene_${tpl.scene}` as MessageKey)}</span>}
            {tpl.project && <span className="pr-tag" title={tpl.project}>{t('prompts.projectTag', { name: projectName ?? tpl.project })}</span>}
            {tpl.builtin && <span className="pr-tag pr-tag--muted">{t('prompts.builtin')}</span>}
          </span>
          {!open && <span className="pr-item__line truncate">{firstLine}</span>}
        </button>
        {tpl.uses > 0 && <span className="pr-item__uses num">{t('prompts.uses', { n: tpl.uses })}</span>}
      </div>
      {open && (
        <div className="pr-item__body">
          {own.length > 0 && (
            <div className="pr-fill">
              {own.map((v, i) => (
                <label key={v} className="pr-fill__row">
                  <span>{isAuto(v) ? t(`prompts.auto_${v}` as MessageKey) : v}</span>
                  <input
                    className="input input--sm"
                    value={values[v] ?? ''}
                    autoFocus={i === 0}
                    placeholder={t('prompts.varPlaceholder', { name: isAuto(v) ? t(`prompts.auto_${v}` as MessageKey) : v })}
                    onChange={(e) => setValues({ ...values, [v]: e.target.value })}
                    onKeyDown={(e) => {
                      // Enter moves on; on the last field it inserts.
                      if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      const next = e.currentTarget.closest('.pr-fill')?.querySelectorAll('input')[i + 1];
                      if (next) next.focus();
                      else void insert(text, tpl.id);
                    }}
                  />
                </label>
              ))}
            </div>
          )}
          <pre className="pr-preview">{text}</pre>
          <div className="pr-item__actions">
            <Button variant="primary" size="sm" icon={CornerDownLeft} onClick={() => void insert(text, tpl.id)}>
              {t('prompts.insert')}
            </Button>
            <Button
              size="sm"
              icon={ClipboardCopy}
              onClick={() =>
                void copyText(text).then(
                  () => toast(t('common.copied')),
                  () => toast(t('prompts.copyFailed'), 'bad'),
                )
              }
            >
              {t('common.copy')}
            </Button>
            {tpl.builtin ? (
              <Button size="sm" variant="ghost" icon={CopyPlus} onClick={onCopy}>
                {t('prompts.duplicate')}
              </Button>
            ) : (
              <>
                <Button size="sm" variant="ghost" icon={Pencil} onClick={onEdit}>
                  {t('prompts.edit')}
                </Button>
                <Button size="sm" variant="ghost" icon={Trash2} onClick={onDelete}>
                  {t('prompts.delete')}
                </Button>
              </>
            )}
            {left > 0 && <span className="pr-item__left">{t('prompts.unfilled', { n: left })}</span>}
          </div>
        </div>
      )}
    </li>
  );
}

function Templates({ data, onNew }: { data: PromptsResponse; onNew: (seed?: PromptSaveRequest) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [scene, setScene] = useState<PromptScene | ''>('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<(PromptSaveRequest & { id?: string }) | null>(null);
  const here = data.context.projectPath;
  const auto = { project: data.context.project, branch: data.context.branch, date: today() };
  const names = useMemo(() => new Map(data.projects.map((p) => [p.path, p.name])), [data.projects]);
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = data.templates
    .filter((tpl) => filter !== 'favorites' || tpl.favorite)
    .filter((tpl) => filter !== 'mine' || !tpl.builtin)
    .filter((tpl) => filter !== 'project' || (here && tpl.project === here))
    .filter((tpl) => !scene || tpl.scene === scene)
    .filter((tpl) => terms.every((term) => `${tpl.title}\n${tpl.body}`.toLowerCase().includes(term)))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.uses - a.uses);

  const favorite = async (tpl: PromptTemplate) => {
    try {
      await postJson('/api/prompts/favorite', { id: tpl.id, favorite: !tpl.favorite });
      invalidate(LIST);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'bad');
    }
  };
  const remove = async (tpl: PromptTemplate) => {
    try {
      const r = await postJson<{ removed: PromptSaveRequest }>('/api/prompts/delete', { id: tpl.id });
      invalidate(LIST);
      toast(t('prompts.deleted', { name: tpl.title }), 'ok', {
        label: t('prompts.undo'),
        onClick: () => void postJson('/api/prompts/save', r.removed).then(() => invalidate(LIST), (e: unknown) => toast(e instanceof Error ? e.message : String(e), 'bad')),
      });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'bad');
    }
  };

  return (
    <>
      <div className="pr-toolbar">
        <div className="search pr-toolbar__search">
          <Search />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('prompts.search')} aria-label={t('prompts.search')} />
        </div>
        <select className="select" value={scene} onChange={(e) => setScene(e.target.value as PromptScene | '')} aria-label={t('prompts.fScene')}>
          <option value="">{t('prompts.sceneAll')}</option>
          {PROMPT_SCENES.map((s) => (
            <option key={s} value={s}>
              {t(`prompts.scene_${s}` as MessageKey)}
            </option>
          ))}
        </select>
        <Segmented
          value={filter}
          onChange={setFilter}
          label={t('prompts.filter')}
          options={[
            { value: 'all', label: t('prompts.filterAll') },
            { value: 'favorites', label: t('prompts.filterFavorites') },
            ...(here ? [{ value: 'project' as const, label: t('prompts.filterProject') }] : []),
            { value: 'mine', label: t('prompts.filterMine') },
          ]}
        />
        <Button variant="primary" icon={Plus} onClick={() => onNew()} className="pr-toolbar__new">
          {t('prompts.newTemplate')}
        </Button>
      </div>
      {list.length === 0 ? (
        <EmptyState icon={BookOpen} title={t('prompts.emptyTitle')} desc={t('prompts.emptyDesc')} />
      ) : (
        <ul className="pr-list">
          {list.map((tpl) => (
            <TemplateRow
              key={tpl.id}
              tpl={tpl}
              open={openId === tpl.id}
              auto={auto}
              {...(tpl.project && names.get(tpl.project) ? { projectName: names.get(tpl.project)! } : {})}
              onToggle={() => setOpenId(openId === tpl.id ? null : tpl.id)}
              onFavorite={() => void favorite(tpl)}
              onEdit={() => setEditing({ id: tpl.id, title: tpl.title, body: tpl.body, scene: tpl.scene ?? null, project: tpl.project ?? null })}
              onCopy={() => onNew({ title: t('prompts.copyOf', { name: tpl.title }).slice(0, 80), body: tpl.body, scene: tpl.scene ?? null })}
              onDelete={() => void remove(tpl)}
            />
          ))}
        </ul>
      )}
      <TemplateEditor
        open={editing !== null}
        initial={editing ?? { title: '', body: '' }}
        projects={data.projects}
        onClose={() => setEditing(null)}
        onSaved={(saved) => {
          setEditing(null);
          setOpenId(saved.id);
          invalidate(LIST);
        }}
      />
    </>
  );
}

function HistoryItem({ item, onSave }: { item: PromptHistoryItem; onSave: () => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const insert = useInsert();
  const [open, setOpen] = useState(false);
  return (
    <li className={`pr-item pr-hist ${open ? 'is-open' : ''}`}>
      <button type="button" className="pr-hist__text" aria-expanded={open} onClick={() => setOpen(!open)}>
        {item.text}
      </button>
      <div className="pr-hist__meta">
        <a className="pr-hist__session truncate" href={`#/sessions?id=${item.sessionId}`} title={t('prompts.openSession')}>
          <MessagesSquare />
          <span className="truncate">{item.title}</span>
        </a>
        {item.at && <span>{fmt.relative(item.at)}</span>}
        {item.count > 1 && <span>{t('prompts.timesWritten', { n: item.count })}</span>}
        <span className="pr-hist__actions">
          <Button size="sm" variant="ghost" icon={CornerDownLeft} onClick={() => void insert(item.text)}>
            {t('prompts.insertShort')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={ClipboardCopy}
            onClick={() =>
              void copyText(item.text).then(
                () => toast(t('common.copied')),
                () => toast(t('prompts.copyFailed'), 'bad'),
              )
            }
          >
            {t('common.copy')}
          </Button>
          <Button size="sm" variant="ghost" icon={CopyPlus} onClick={onSave}>
            {t('prompts.saveAsTemplate')}
          </Button>
        </span>
      </div>
    </li>
  );
}

function HistoryTab({ onNew }: { onNew: (seed?: PromptSaveRequest) => void }) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 200);
  const res = useResource<PromptHistoryResponse>(`/api/prompts/history?limit=100${dq ? `&q=${encodeURIComponent(dq)}` : ''}`);
  const d = res.data;
  return (
    <>
      <div className="pr-toolbar">
        <div className="search pr-toolbar__search">
          <Search />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('prompts.historySearch')} aria-label={t('prompts.historySearch')} />
        </div>
        {d && !d.indexOff && <span className="pr-toolbar__count">{t('prompts.historyCount', { n: d.total, sessions: d.indexed })}</span>}
      </div>
      {res.error && !d ? (
        <ErrorState error={res.error} onRetry={() => void res.reload()} />
      ) : !d ? (
        <SkeletonRows rows={5} />
      ) : d.indexOff ? (
        <EmptyState
          icon={History}
          title={t('prompts.historyOff')}
          desc={t('prompts.historyOffDesc')}
          actions={
            <Button variant="primary" onClick={() => navigate('settings')}>
              {t('prompts.openSettings')}
            </Button>
          }
        />
      ) : d.items.length === 0 ? (
        <EmptyState icon={History} title={t(dq ? 'prompts.historyNoMatch' : 'prompts.historyEmpty')} desc={dq ? undefined : t('prompts.historyEmptyDesc')} />
      ) : (
        <ul className="pr-list">
          {d.items.map((item) => (
            <HistoryItem key={`${item.sessionId}:${item.text.slice(0, 40)}`} item={item} onSave={() => onNew({ title: item.text.split('\n').find((l) => l.trim())!.trim().slice(0, 80), body: item.text })} />
          ))}
        </ul>
      )}
    </>
  );
}

export function PromptsPage({ route }: { route: Route }) {
  const { t } = useI18n();
  const tab: Tab = route.params.get('tab') === 'history' ? 'history' : 'templates';
  const res = useResource<PromptsResponse>(LIST);
  const [seed, setSeed] = useState<PromptSaveRequest | null>(null);
  const onNew = (s?: PromptSaveRequest) => setSeed(s ?? { title: '', body: '' });
  return (
    <div className="page">
      <PageHeader title={t('prompts.title')} subtitle={t('prompts.subtitle')} updatedAt={res.updatedAt} stale={res.stale} refreshing={res.refreshing} onRefresh={() => void res.reload()}>
        <Segmented
          value={tab}
          onChange={(v) => navigate('prompts', v === 'history' ? { tab: 'history' } : {}, true)}
          label={t('prompts.title')}
          options={[
            { value: 'templates', label: t('prompts.tabTemplates') },
            { value: 'history', label: t('prompts.tabHistory') },
          ]}
        />
      </PageHeader>
      <section className="card pr-card">
        {tab === 'history' ? (
          <HistoryTab onNew={onNew} />
        ) : res.error && !res.data ? (
          isHostDown(res.error) ? <HostDownState onRetry={() => void res.reload()} /> : <ErrorState error={res.error} onRetry={() => void res.reload()} />
        ) : !res.data ? (
          <SkeletonRows rows={6} />
        ) : (
          <Templates data={res.data} onNew={onNew} />
        )}
      </section>
      <TemplateEditor
        open={seed !== null}
        initial={seed ?? { title: '', body: '' }}
        projects={res.data?.projects ?? []}
        onClose={() => setSeed(null)}
        onSaved={() => {
          setSeed(null);
          invalidate(LIST);
          if (tab === 'history') navigate('prompts', {}, true);
        }}
      />
    </div>
  );
}
