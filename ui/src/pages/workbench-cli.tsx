import { FolderOpen, Play, RotateCw, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type {
  AiStatusResponse,
  BuiltinCliTarget,
  CliModelsResult,
  CustomCliAgentSummary,
  DiscoveredModel,
  ExternalSubagentRun,
  ExternalSubagentTarget,
  ProjectsResponse,
} from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { Badge, Button } from '../components/ui';
import { useI18n } from '../i18n';
import { postJson } from '../lib/api';
import { invalidate, useResource } from '../lib/resource';
import { useToast } from '../lib/toast';
import { BUILTIN_CLIS, errorText, type Selection } from './workbench-shared';
import { cliStore, useStore } from './workbench-store';

const CUSTOM_SENTINEL = '__custom__';

/** The CLIs that take a model on their command line. */
function takesModel(target: BuiltinCliTarget): boolean {
  return target === 'codex' || target === 'claude' || target === 'gemini';
}

function modelOptionText(m: DiscoveredModel): string {
  const base = m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id;
  return m.isDefault ? `${base} ★` : base;
}

/**
 * The Workbench with a CLI agent picked (or nothing yet): model and folder, the task, and the
 * confirmation before a subagent starts. The form's text lives in cliStore, like the chat's.
 */
export function WorkbenchCli({
  picker,
  selection,
  status,
  customClis,
  onSpawned,
}: {
  picker: ReactNode;
  selection: Exclude<Selection, { kind: 'provider' }> | null;
  status: AiStatusResponse | undefined;
  /** The enabled custom CLI agents. */
  customClis: readonly CustomCliAgentSummary[];
  /** A subagent started: its run opens in the list below. */
  onSpawned: (runId: string) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const projects = useResource<ProjectsResponse>('/api/projects', { maxAgeMs: 60_000 });
  // What the service already knows (a GET starts no CLI); the refresh button looks the models up.
  const catalogRes = useResource<Record<BuiltinCliTarget, CliModelsResult>>('/api/ai/cli-models', { maxAgeMs: 120_000 });
  const workspaces = useMemo(() => (projects.data?.projects ?? []).map((p) => p.path).filter(Boolean), [projects.data]);
  const form = useStore(cliStore, (s) => s);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const target = selection?.kind === 'cli' ? selection.target : null;
  const builtin = target ? (BUILTIN_CLIS.find((c) => c.id === target) ?? null) : null;
  const customCli = selection?.kind === 'custom' ? (customClis.find((c) => c.id === selection.cliId) ?? null) : null;
  const info = target ? status?.allClis?.[target] : customCli ? { available: customCli.available, path: customCli.resolvedPath } : null;
  const runnerTitle = builtin?.label ?? customCli?.name ?? '';

  const cwd = form.cwd ?? workspaces[0] ?? '';
  const catalog = target ? (form.catalogs[target] ?? catalogRes.data?.[target]) : undefined;
  // Until the user picks one, a CLI's model is the default its catalog names ('' lets the CLI choose).
  const pickedModel = target ? (form.modelChoice[target] ?? catalog?.defaultModel ?? '') : '';
  const model = target && pickedModel === CUSTOM_SENTINEL ? form.customModel[target]?.trim() || undefined : pickedModel.trim() || undefined;
  const visibleModels = (catalog?.models ?? []).filter((m) => !m.hidden);
  const hiddenModels = (catalog?.models ?? []).filter((m) => m.hidden);
  const prompt = form.prompt.trim();

  const refreshModels = async (tId: BuiltinCliTarget) => {
    setRefreshing(true);
    try {
      // Looking them up starts the CLI (Codex lists its models through `codex app-server`): a POST.
      const res = await postJson<CliModelsResult>('/api/ai/cli-models', { target: tId, refresh: true });
      cliStore.set((s) => ({
        catalogs: { ...s.catalogs, [tId]: res },
        ...(res.defaultModel && !s.modelChoice[tId] ? { modelChoice: { ...s.modelChoice, [tId]: res.defaultModel } } : {}),
      }));
      toast(t('workbench.modelsRefreshed', { n: res.models.length }), 'ok');
    } catch (error) {
      toast(errorText(error), 'bad');
    } finally {
      setRefreshing(false);
    }
  };

  const spawn = async () => {
    if (!prompt || !selection) return;
    setConfirming(false);
    setBusy(true);
    try {
      const runTarget: ExternalSubagentTarget = selection.kind === 'custom' ? 'custom' : selection.target;
      const runModel = target && takesModel(target) ? model : undefined;
      const run = await postJson<ExternalSubagentRun>('/api/ai/subagents/start', {
        target: runTarget,
        ...(selection.kind === 'custom' ? { cliId: selection.cliId } : {}),
        ...(runModel ? { model: runModel } : {}),
        prompt,
        ...(cwd.trim() ? { cwd: cwd.trim() } : {}),
        confirm: true,
        waitMs: 0,
      });
      cliStore.set({ prompt: '' });
      onSpawned(run.id);
      invalidate('/api/ai/subagents');
      invalidate('/api/ai/status');
      toast(t('workbench.spawned'), 'ok');
    } catch (error) {
      toast(errorText(error), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="wb-bar">
        {picker}
        <div className="wb-bar__actions">
          <Badge tone={info?.available ? 'ok' : 'warn'}>{info?.available ? t('workbench.cliReady') : t('workbench.cliMissing')}</Badge>
        </div>
      </div>

      <div className="wb-cli">
        {target && takesModel(target) && (
          <div className="wb-cli__cwd">
            <label className="wb-bar__label" htmlFor="wb-cli-model">
              <SlidersHorizontal size={14} />
              <span>{t('workbench.cliModelLabel')}</span>
              {catalog && catalog.source !== 'none' && (
                <Badge>{catalog.source === 'live' ? t('workbench.sourceLive') : catalog.source === 'cache' ? t('workbench.sourceCache') : t('workbench.sourcePreset')}</Badge>
              )}
            </label>
            <div className="wb-cli__cwd-row">
              <select
                id="wb-cli-model"
                className="select wb-select"
                value={pickedModel}
                onChange={(e) => cliStore.set((s) => ({ modelChoice: { ...s.modelChoice, [target]: e.target.value } }))}
              >
                <option value="">{t('workbench.cliModelDefault')}</option>
                {visibleModels.length > 0 && (
                  <optgroup label={t('workbench.modelsAvailable')}>
                    {visibleModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {modelOptionText(m)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {hiddenModels.length > 0 && (
                  <optgroup label={t('workbench.modelsExtra')}>
                    {hiddenModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {modelOptionText(m)}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value={CUSTOM_SENTINEL}>{t('workbench.cliModelCustomOption')}</option>
              </select>
              <Button size="sm" variant="ghost" icon={RotateCw} loading={refreshing || catalogRes.loading} onClick={() => void refreshModels(target)}>
                {t('workbench.fetchModels')}
              </Button>
            </div>
            {pickedModel === CUSTOM_SENTINEL && (
              <input
                className="input mono"
                value={form.customModel[target] ?? ''}
                placeholder={t('workbench.cliModelPlaceholder')}
                spellCheck={false}
                onChange={(e) => cliStore.set((s) => ({ customModel: { ...s.customModel, [target]: e.target.value } }))}
              />
            )}
          </div>
        )}

        <div className="wb-cli__cwd">
          <label className="wb-bar__label" htmlFor="wb-cwd-input">
            <FolderOpen size={14} />
            <span>{t('settings.aiSubagentCwd')}</span>
          </label>
          <div className="wb-cli__cwd-row">
            <input
              id="wb-cwd-input"
              className="input mono"
              value={cwd}
              placeholder="/path/to/workspace"
              spellCheck={false}
              onChange={(e) => cliStore.set({ cwd: e.target.value })}
            />
            {workspaces.length > 0 && (
              <select
                className="select select--sm"
                value={workspaces.includes(cwd) ? cwd : ''}
                aria-label={t('workbench.pickWorkspace')}
                onChange={(e) => {
                  if (e.target.value) cliStore.set({ cwd: e.target.value });
                }}
              >
                <option value="">{t('workbench.pickWorkspace')}</option>
                {workspaces.map((w) => (
                  <option key={w} value={w}>
                    {w.split(/[\\/]/).filter(Boolean).pop() || w}
                  </option>
                ))}
              </select>
            )}
          </div>
          {info?.path && <span className="subtle mono">{info.path}</span>}
        </div>

        <div className="wb-composer">
          <textarea
            className="input wb-composer__area"
            rows={4}
            value={form.prompt}
            placeholder={t('workbench.cliPlaceholder')}
            onChange={(e) => cliStore.set({ prompt: e.target.value })}
          />
          <div className="wb-composer__foot">
            <span className="subtle">{t('workbench.cliParallelHint')}</span>
            <Button size="sm" variant="primary" icon={Play} loading={busy} disabled={!prompt || !info?.available} onClick={() => setConfirming(true)}>
              {t('workbench.spawn')}
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        title={t('settings.aiSubagentConfirmTitle', { runner: runnerTitle })}
        confirmLabel={t('workbench.spawn')}
        cancelLabel={t('common.cancel')}
        confirmDisabled={!prompt}
        onConfirm={() => void spawn()}
        onClose={() => setConfirming(false)}
      >
        <p>{t('settings.aiSubagentConfirmBody', { folder: cwd.trim() || '~' })}</p>
        {info?.path && <p className="mono subtle">{info.path}</p>}
        <pre className="mono" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '180px', overflow: 'auto', margin: 0 }}>
          {prompt}
        </pre>
      </ConfirmDialog>
    </>
  );
}
