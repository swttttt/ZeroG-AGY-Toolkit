import { AppWindow, CopyPlus, FolderOpen, Info, Pencil, Play, Plus, Square, Trash2, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { InstanceCreateRequest, InstanceInfo, InstanceLaunchResponse, InstancesResponse, InstanceStopResponse, InstanceRemoveResponse } from '../../../src/shared/api';
import { ConfirmDialog, Dialog } from '../components/dialog';
import { EmptyState, ErrorState, SkeletonRows } from '../components/states';
import { Badge, Button, Card } from '../components/ui';
import { useI18n, type I18n } from '../i18n';
import { ApiError, postJson } from '../lib/api';
import { useFmt, useNow } from '../lib/hooks';
import { invalidate, useResource } from '../lib/resource';
import { useToast } from '../lib/toast';
import { PageHeader } from '../shell/PageHeader';

const KEY = '/api/instances';
const ERR_CODES = ['bad_param', 'arg_not_allowed', 'name_taken', 'not_found', 'running', 'not_running', 'workspace_missing', 'no_antigravity', 'process_list_failed', 'data_busy', 'data_dir_taken', 'too_many', 'newer_file', 'launch_failed'] as const;

function errorText(e: unknown, t: I18n['t']): string {
  const code = e instanceof ApiError ? e.code : '';
  return (ERR_CODES as readonly string[]).includes(code) ? t(`instances.err_${code}` as Parameters<I18n['t']>[0]) : (e as Error).message;
}

/** Arguments as typed: split on spaces, each one --flag or --flag=value from the accepted list. */
const splitArgs = (text: string) => text.split(/\s+/).filter(Boolean);

interface Draft {
  name: string;
  workspace: string;
  proxy: string;
  args: string;
  dataDir: string;
}

function EditDialog({ open, editing, allowedArgs, onClose }: { open: boolean; editing: InstanceInfo | null; allowedArgs: readonly string[]; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const blank: Draft = { name: '', workspace: '', proxy: '', args: '', dataDir: '' };
  const [draft, setDraft] = useState<Draft>(blank);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  // Fill the form each time the dialog opens for another instance (or for a new one).
  const key = open ? (editing?.id ?? null) : undefined;
  if (key !== seen) {
    setSeen(key);
    if (open) setDraft(editing ? { name: editing.name, workspace: editing.workspace ?? '', proxy: editing.env.HTTPS_PROXY ?? editing.env.ALL_PROXY ?? '', args: editing.args.join(' '), dataDir: editing.dataDir } : blank);
  }
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    try {
      const env = draft.proxy.trim() ? { HTTPS_PROXY: draft.proxy.trim(), HTTP_PROXY: draft.proxy.trim() } : {};
      const common = { name: draft.name.trim(), args: splitArgs(draft.args), workspace: draft.workspace.trim() || null, env };
      if (editing) await postJson(`${KEY}/update`, { id: editing.id, ...common });
      else {
        const body: InstanceCreateRequest = { ...common, ...(draft.dataDir.trim() ? { dataDir: draft.dataDir.trim() } : {}) };
        await postJson(KEY, body);
      }
      invalidate(KEY);
      toast(t('common.saved'));
      onClose();
    } catch (e) {
      toast(errorText(e, t), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      title={editing ? t('instances.edit') : t('instances.create')}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} disabled={!draft.name.trim()} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        className="inst-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.name.trim()) void save();
        }}
      >
        <label>
          <span>{t('instances.name')}</span>
          <input className="input" value={draft.name} maxLength={40} onChange={set('name')} placeholder={t('instances.namePlaceholder')} autoFocus />
        </label>
        <label>
          <span>{t('instances.workspace')}</span>
          <input className="input" value={draft.workspace} onChange={set('workspace')} placeholder={t('instances.workspacePlaceholder')} spellCheck={false} />
        </label>
        <label>
          <span>{t('instances.proxy')}</span>
          <input className="input" value={draft.proxy} onChange={set('proxy')} placeholder="http://127.0.0.1:7890" spellCheck={false} autoCapitalize="off" />
          <small className="subtle">{t('instances.proxyHint')}</small>
        </label>
        <label>
          <span>{t('instances.args')}</span>
          <input className="input" value={draft.args} onChange={set('args')} placeholder="--disable-gpu" spellCheck={false} autoCapitalize="off" />
          <small className="subtle">{t('instances.argsHint')}</small>
          <small className="inst-form__allowed">
            <code>{allowedArgs.join(' ')}</code>
          </small>
        </label>
        <label>
          <span>{t('instances.dataDir')}</span>
          <input className="input" value={draft.dataDir} onChange={set('dataDir')} disabled={!!editing} placeholder={t('instances.dataDirPlaceholder')} spellCheck={false} />
          <small className="subtle">{editing ? t('instances.dataDirFixed') : t('instances.dataDirHint')}</small>
        </label>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function InstanceRow({ inst, onEdit, onRemove, canLaunch }: { inst: InstanceInfo; onEdit: () => void; onRemove: () => void; canLaunch: boolean }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const now = useNow(60_000);
  const toast = useToast();
  const [busy, setBusy] = useState<'launch' | 'stop' | null>(null);
  const [askStop, setAskStop] = useState(false);
  const launch = async () => {
    setBusy('launch');
    try {
      const r = await postJson<InstanceLaunchResponse>(`${KEY}/launch`, { id: inst.id });
      toast(r.alreadyRunning ? t('instances.alreadyRunning', { name: inst.name }) : t('instances.launched', { name: inst.name }));
      // Arguments saved by an earlier version that this one no longer takes were left out: say so.
      if (r.skippedArgs?.length) toast(t('instances.launchedSkipped', { name: inst.name, args: r.skippedArgs.join(' ') }), 'warn');
      setTimeout(() => invalidate(KEY), 2500);
    } catch (e) {
      toast(errorText(e, t), 'bad');
    } finally {
      setBusy(null);
    }
  };
  const stop = async () => {
    setBusy('stop');
    try {
      const r = await postJson<InstanceStopResponse>(`${KEY}/stop`, { id: inst.id, confirm: true });
      toast(r.asked ? t('instances.stopped', { name: inst.name, n: r.asked }) : t('instances.stoppedNone', { name: inst.name }), r.asked ? 'ok' : 'warn');
      setAskStop(false);
      setTimeout(() => invalidate(KEY), 2500);
    } catch (e) {
      toast(errorText(e, t), 'bad');
    } finally {
      setBusy(null);
    }
  };
  const proxy = inst.env.HTTPS_PROXY ?? inst.env.ALL_PROXY ?? inst.env.HTTP_PROXY;
  return (
    <li className={`inst ${inst.running ? 'is-running' : ''}`}>
      <div className="inst__head">
        <AppWindow className="inst__icon" aria-hidden />
        <div className="inst__who">
          <span className="inst__name">{inst.name}</span>
          <span className="subtle inst__dir" title={inst.dataDir}>
            {inst.dataDir}
          </span>
        </div>
        {inst.running ? <Badge tone="ok">{t('instances.running')}</Badge> : <Badge>{t('instances.notRunning')}</Badge>}
      </div>
      <dl className="inst__meta">
        {inst.workspace && (
          <>
            <dt>{t('instances.workspace')}</dt>
            <dd title={inst.workspace}>
              <FolderOpen aria-hidden /> {inst.workspace}
            </dd>
          </>
        )}
        {proxy && (
          <>
            <dt>{t('instances.proxy')}</dt>
            <dd>{proxy}</dd>
          </>
        )}
        {!!inst.args.length && (
          <>
            <dt>{t('instances.args')}</dt>
            <dd>
              <code>{inst.args.join(' ')}</code>
            </dd>
          </>
        )}
        {!!inst.refusedArgs?.length && (
          <>
            <dt>{t('instances.refusedArgs')}</dt>
            <dd className="inst__refused" title={t('instances.refusedArgsHint')}>
              <TriangleAlert aria-hidden /> <code>{inst.refusedArgs.join(' ')}</code>
              <small className="subtle">{t('instances.refusedArgsHint')}</small>
            </dd>
          </>
        )}
        <dt>{t('instances.lastLaunched')}</dt>
        <dd>{inst.lastLaunchedAt ? fmt.relative(inst.lastLaunchedAt, now) : t('instances.never')}</dd>
      </dl>
      <div className="inst__act">
        <Button size="sm" variant={inst.running ? 'default' : 'primary'} icon={Play} loading={busy === 'launch'} disabled={!canLaunch} onClick={() => void launch()}>
          {inst.running ? t('instances.focus') : t('instances.launch')}
        </Button>
        {inst.running && (
          <Button size="sm" variant="ghost" icon={Square} loading={busy === 'stop'} onClick={() => setAskStop(true)}>
            {t('instances.stop')}
          </Button>
        )}
        <Button size="sm" variant="ghost" iconOnly icon={Pencil} aria-label={t('instances.edit')} title={t('instances.edit')} onClick={onEdit} />
        <Button size="sm" variant="ghost" iconOnly icon={Trash2} aria-label={t('instances.remove')} title={t('instances.remove')} onClick={onRemove} />
      </div>
      <ConfirmDialog open={askStop} title={t('instances.stop')} confirmLabel={t('instances.stop')} cancelLabel={t('common.cancel')} danger busy={busy === 'stop'} onConfirm={() => void stop()} onClose={() => setAskStop(false)}>
        <p>{t('instances.stopBody', { name: inst.name })}</p>
      </ConfirmDialog>
    </li>
  );
}

export function InstancesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const res = useResource<InstancesResponse>(KEY, { pollMs: 5_000 });
  const [editing, setEditing] = useState<InstanceInfo | null | undefined>(undefined);
  const [removing, setRemoving] = useState<InstanceInfo | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const [busy, setBusy] = useState(false);
  const data = res.data;
  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      const r = await postJson<InstanceRemoveResponse>(`${KEY}/remove`, { id: removing.id, deleteData, confirm: true });
      invalidate(KEY);
      toast(r.data === 'trashed' ? t('instances.removedTrash', { path: r.trash ?? '' }) : r.data === 'outside' ? t('instances.removedOutside') : t('instances.removed'));
      setRemoving(null);
    } catch (e) {
      toast(errorText(e, t), 'bad');
    } finally {
      setBusy(false);
    }
  };
  const full = !!data && data.instances.length >= data.max;
  return (
    <div className="page">
      <PageHeader title={t('instances.title')} subtitle={t('instances.subtitle')} updatedAt={res.updatedAt} stale={res.stale} refreshing={res.refreshing} onRefresh={res.reload}>
        <Button variant="primary" icon={Plus} disabled={!data?.supported || full} onClick={() => setEditing(null)}>
          {t('instances.create')}
        </Button>
      </PageHeader>
      <div className="callout">
        <Info />
        <p>{t('instances.limitNote')}</p>
      </div>
      {res.loading && !data ? (
        <Card className="mt">
          <SkeletonRows rows={4} />
        </Card>
      ) : res.error && !data ? (
        <ErrorState error={res.error} onRetry={res.reload} />
      ) : data ? (
        <>
          {!data.supported ? (
            <div className="callout callout--warn mt">
              <TriangleAlert />
              <p>{t('instances.unsupported')}</p>
            </div>
          ) : !data.antigravityFound ? (
            <div className="callout callout--warn mt">
              <TriangleAlert />
              <p>{t('instances.noAntigravity')}</p>
            </div>
          ) : data.processes === 'unavailable' ? (
            <div className="callout callout--warn mt">
              <TriangleAlert />
              <p>{t('instances.noProcesses')}</p>
            </div>
          ) : null}
          <Card title={t('instances.list')} icon={CopyPlus} className="mt" footer={<span className="subtle">{t('instances.root', { path: data.root, n: data.instances.length, max: data.max })}</span>}>
            {!data.instances.length ? (
              <EmptyState icon={CopyPlus} title={t('instances.empty')} desc={t('instances.emptyDesc')} />
            ) : (
              <ul className="inst-list">
                {data.instances.map((inst) => (
                  <InstanceRow
                    key={inst.id}
                    inst={inst}
                    canLaunch={data.supported && data.antigravityFound}
                    onEdit={() => setEditing(inst)}
                    onRemove={() => {
                      setDeleteData(false);
                      setRemoving(inst);
                    }}
                  />
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : null}
      <EditDialog open={editing !== undefined} editing={editing ?? null} allowedArgs={data?.allowedArgs ?? []} onClose={() => setEditing(undefined)} />
      <ConfirmDialog open={!!removing} title={t('instances.remove')} confirmLabel={t('instances.remove')} cancelLabel={t('common.cancel')} danger busy={busy} onConfirm={() => void remove()} onClose={() => setRemoving(null)}>
        <p>{t('instances.removeBody', { name: removing?.name ?? '' })}</p>
        {removing?.ownData && (
          <label className="inst-check">
            <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} />
            <span>{t('instances.removeData')}</span>
          </label>
        )}
      </ConfirmDialog>
    </div>
  );
}
