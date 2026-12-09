import {
  Bot,
  CheckCircle2,
  Copy,
  CornerDownLeft,
  FolderOpen,
  Loader2,
  Play,
  RotateCw,
  Send,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type {
  AiChatMessage,
  AiChatResponse,
  AiStatusResponse,
  BuiltinCliTarget,
  CliModelsResult,
  DiscoveredModel,
  ExternalSubagentRun,
  ExternalSubagentTarget,
  ProjectsResponse,
  PromptInsertResult,
  ProviderModelsResult,
} from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { EmptyState } from '../components/states';
import { Badge, Button, Card } from '../components/ui';
import { useI18n, type MessageKey } from '../i18n';
import { ApiError, copyText, postJson, request } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { invalidate, useResource } from '../lib/resource';
import { navigate } from '../lib/router';
import { useToast } from '../lib/toast';
import { PageHeader } from '../shell/PageHeader';

interface ChatTurn extends AiChatMessage {
  id: string;
  model?: string;
  providerName?: string;
  latencyMs?: number;
  usage?: { input?: number; output?: number };
}

interface SubagentListResponse {
  runs: ExternalSubagentRun[];
}

const CUSTOM_SENTINEL = '__custom__';

const BUILTIN_CLIS: readonly { id: BuiltinCliTarget; label: string }[] = [
  { id: 'codex', label: 'Codex CLI' },
  { id: 'claude', label: 'Claude Code CLI' },
  { id: 'gemini', label: 'Gemini CLI' },
  { id: 'agy', label: 'Antigravity CLI (agy)' },
];

type Selection =
  | { kind: 'provider'; providerId: string }
  | { kind: 'cli'; target: BuiltinCliTarget }
  | { kind: 'custom'; cliId: string };

function parseSelection(val: string): Selection | null {
  if (val.startsWith('provider:')) return { kind: 'provider', providerId: val.slice('provider:'.length) };
  if (val.startsWith('cli:')) return { kind: 'cli', target: val.slice('cli:'.length) as BuiltinCliTarget };
  if (val.startsWith('custom:')) return { kind: 'custom', cliId: val.slice('custom:'.length) };
  return null;
}

function runLabel(r: ExternalSubagentRun): string {
  if (r.providerName) return `${r.providerName}${r.model ? ` · ${r.model}` : ''}`;
  if (r.cliName) return r.cliName;
  const builtin = BUILTIN_CLIS.find((c) => c.id === r.target);
  const base = builtin ? builtin.label : r.target;
  return r.model ? `${base} · ${r.model}` : base;
}

function modelOptionText(m: DiscoveredModel): string {
  const base = m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id;
  return m.isDefault ? `${base} ★` : base;
}

export function WorkbenchPage() {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();

  const status = useResource<AiStatusResponse>('/api/ai/status', { pollMs: 30_000 });
  const projects = useResource<ProjectsResponse>('/api/projects', { maxAgeMs: 60_000 });
  const cliModelsRes = useResource<Record<BuiltinCliTarget, CliModelsResult>>('/api/ai/cli-models', { maxAgeMs: 120_000 });
  const initialRuns = status.data?.recentRuns ?? [];
  const [hasRunning, setHasRunning] = useState(false);
  const subagents = useResource<SubagentListResponse>('/api/ai/subagents', { pollMs: hasRunning ? 2000 : 15_000 });

  const runs = subagents.data?.runs ?? initialRuns;
  useEffect(() => {
    setHasRunning(runs.some((r) => r.status === 'running'));
  }, [runs]);

  const data = status.data;
  const enabledProviders = useMemo(() => (data?.providers ?? []).filter((p) => p.enabled), [data?.providers]);
  const enabledCustomClis = useMemo(() => (data?.customClis ?? []).filter((c) => c.enabled), [data?.customClis]);
  const workspaces = useMemo(() => (projects.data?.projects ?? []).map((p) => p.path).filter(Boolean), [projects.data]);

  const [selectedKey, setSelectedKey] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [showSystem, setShowSystem] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([]);
  const [chatBusy, setChatBusy] = useState(false);

  // Per-provider auto-fetched model lists + selected model override
  const [providerModels, setProviderModels] = useState<Record<string, DiscoveredModel[]>>({});
  const [providerModelChoice, setProviderModelChoice] = useState<Record<string, string>>({});
  const [fetchingProvModels, setFetchingProvModels] = useState(false);

  // Per-CLI model choices + refresh state
  const [cliModelsOverride, setCliModelsOverride] = useState<Partial<Record<BuiltinCliTarget, CliModelsResult>>>({});
  const [cliModelChoice, setCliModelChoice] = useState<Partial<Record<BuiltinCliTarget, string>>>({});
  const [cliCustomModel, setCliCustomModel] = useState<Partial<Record<BuiltinCliTarget, string>>>({});
  const [refreshingCliModels, setRefreshingCliModels] = useState(false);

  const [cliCwd, setCliCwd] = useState('');
  const [cliPrompt, setCliPrompt] = useState('');
  const [cliBusy, setCliBusy] = useState(false);
  const [confirmCli, setConfirmCli] = useState(false);
  const [expandedRun, setExpandedRun] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Pick a sensible default target as soon as AI status loads.
  useEffect(() => {
    if (!data) return;
    const valid = (() => {
      const sel = parseSelection(selectedKey);
      if (!sel) return false;
      if (sel.kind === 'provider') return enabledProviders.some((p) => p.id === sel.providerId);
      if (sel.kind === 'custom') return enabledCustomClis.some((c) => c.id === sel.cliId);
      return true;
    })();
    if (valid) return;
    if (enabledProviders.length > 0) {
      const def = enabledProviders.find((p) => p.id === data.defaultProviderId) ?? enabledProviders[0]!;
      setSelectedKey(`provider:${def.id}`);
      return;
    }
    const availBuiltin = BUILTIN_CLIS.find((c) => data.allClis?.[c.id]?.available);
    if (availBuiltin) {
      setSelectedKey(`cli:${availBuiltin.id}`);
      return;
    }
    const availCustom = enabledCustomClis.find((c) => c.available);
    if (availCustom) {
      setSelectedKey(`custom:${availCustom.id}`);
      return;
    }
    setSelectedKey('cli:codex');
  }, [data, enabledProviders, enabledCustomClis, selectedKey]);

  useEffect(() => {
    if (!cliCwd && workspaces.length > 0) setCliCwd(workspaces[0]!);
  }, [workspaces, cliCwd]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls to the end when a turn is added or a reply starts or ends
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatTurns.length, chatBusy]);

  const selection = parseSelection(selectedKey);
  const activeProvider = selection?.kind === 'provider' ? enabledProviders.find((p) => p.id === selection.providerId) ?? null : null;
  const activeBuiltin = selection?.kind === 'cli' ? BUILTIN_CLIS.find((c) => c.id === selection.target) ?? null : null;
  const activeCustomCli = selection?.kind === 'custom' ? enabledCustomClis.find((c) => c.id === selection.cliId) ?? null : null;
  const activeCliInfo =
    selection?.kind === 'cli'
      ? data?.allClis?.[selection.target]
      : selection?.kind === 'custom' && activeCustomCli
        ? { available: activeCustomCli.available, path: activeCustomCli.resolvedPath }
        : null;

  const activeCliModels: CliModelsResult | undefined =
    selection?.kind === 'cli' ? (cliModelsOverride[selection.target] ?? cliModelsRes.data?.[selection.target]) : undefined;

  // Auto-select the discovered default model for each CLI as soon as its catalog loads.
  useEffect(() => {
    if (selection?.kind !== 'cli') return;
    const tId = selection.target;
    if (cliModelChoice[tId] !== undefined) return;
    const def = activeCliModels?.defaultModel;
    if (def) setCliModelChoice((m) => ({ ...m, [tId]: def }));
  }, [selection, activeCliModels, cliModelChoice]);

  // Auto-fetch live model list for the selected custom API provider (once per provider, or on refresh).
  const loadProviderModels = async (providerId: string, notifyOnError = false) => {
    setFetchingProvModels(true);
    try {
      const res = await postJson<ProviderModelsResult>('/api/ai/providers/models', { providerId });
      if (res.models.length > 0) {
        setProviderModels((m) => ({ ...m, [providerId]: res.models }));
      } else if (notifyOnError && res.error) {
        toast(res.error, 'warn');
      }
    } catch (error) {
      if (notifyOnError) toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setFetchingProvModels(false);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: loads a provider's models once, when it is picked
  useEffect(() => {
    if (!activeProvider) return;
    if (providerModels[activeProvider.id]) return;
    void loadProviderModels(activeProvider.id, false);
  }, [activeProvider?.id]);

  const refreshCliModels = async (target: BuiltinCliTarget) => {
    setRefreshingCliModels(true);
    try {
      const res = await request<CliModelsResult>(`/api/ai/cli-models?target=${encodeURIComponent(target)}&refresh=1`);
      setCliModelsOverride((m) => ({ ...m, [target]: res }));
      if (res.defaultModel && (!cliModelChoice[target] || cliModelChoice[target] === '')) {
        setCliModelChoice((m) => ({ ...m, [target]: res.defaultModel }));
      }
      toast(t('workbench.modelsRefreshed', { n: res.models.length }), 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setRefreshingCliModels(false);
    }
  };

  const activeProviderModel = activeProvider ? (providerModelChoice[activeProvider.id] || activeProvider.model) : '';

  const effectiveCliModel = (target: BuiltinCliTarget): string | undefined => {
    const picked = cliModelChoice[target];
    if (picked === CUSTOM_SENTINEL) return cliCustomModel[target]?.trim() || undefined;
    return picked?.trim() || undefined;
  };

  const insertIntoAgy = async (text: string) => {
    let r: PromptInsertResult;
    try {
      r = await postJson<PromptInsertResult>('/api/prompts/insert', { text });
    } catch {
      r = { inserted: false, reason: 'failed' };
    }
    if (r.inserted) {
      toast(t('prompts.inserted'), 'ok');
      return;
    }
    const why: Record<NonNullable<PromptInsertResult['reason']>, MessageKey> = {
      'no-window': 'prompts.insertNoWindow',
      off: 'prompts.insertOff',
      'no-input': 'prompts.insertNoInput',
      failed: 'prompts.insertFailed',
    };
    try {
      await copyText(text);
      toast(`${t(why[r.reason ?? 'failed'])} ${t('prompts.copiedInstead')}`, 'warn');
    } catch {
      toast(t(why[r.reason ?? 'failed']), 'bad');
    }
  };

  const sendChat = async () => {
    const prompt = chatDraft.trim();
    if (!prompt || !activeProvider || chatBusy) return;
    const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', content: prompt };
    const nextTurns = [...chatTurns, userTurn];
    setChatTurns(nextTurns);
    setChatDraft('');
    setChatBusy(true);
    try {
      const res = await postJson<AiChatResponse>('/api/ai/chat', {
        providerId: activeProvider.id,
        ...(activeProviderModel && activeProviderModel !== activeProvider.model ? { model: activeProviderModel } : {}),
        ...(systemPrompt.trim() ? { system: systemPrompt.trim() } : {}),
        messages: nextTurns.map(({ role, content }) => ({ role, content })),
      });
      setChatTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.text,
          model: res.model,
          providerName: res.providerName,
          latencyMs: res.latencyMs,
          usage: res.usage,
        },
      ]);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
      setChatTurns((prev) => prev.filter((m) => m.id !== userTurn.id));
      setChatDraft(prompt);
    } finally {
      setChatBusy(false);
    }
  };

  const onChatKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void sendChat();
    }
  };

  const spawnCliSubagent = async () => {
    const prompt = cliPrompt.trim();
    if (!prompt || !selection || selection.kind === 'provider') return;
    setConfirmCli(false);
    setCliBusy(true);
    try {
      const target: ExternalSubagentTarget = selection.kind === 'custom' ? 'custom' : selection.target;
      const supportsModel = selection.kind === 'cli' && (selection.target === 'codex' || selection.target === 'claude' || selection.target === 'gemini');
      const model = supportsModel ? effectiveCliModel(selection.target) : undefined;
      const run = await postJson<ExternalSubagentRun>('/api/ai/subagents/start', {
        target,
        ...(selection.kind === 'custom' ? { cliId: selection.cliId } : {}),
        ...(model ? { model } : {}),
        prompt,
        ...(cliCwd.trim() ? { cwd: cliCwd.trim() } : {}),
        confirm: true,
        waitMs: 0,
      });
      setCliPrompt('');
      setExpandedRun(run.id);
      setHasRunning(true);
      invalidate('/api/ai/subagents');
      invalidate('/api/ai/status');
      toast(t('workbench.spawned'), 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setCliBusy(false);
    }
  };

  const cancelRun = async (id: string) => {
    try {
      await postJson('/api/ai/subagents/cancel', { id });
      invalidate('/api/ai/subagents');
      invalidate('/api/ai/status');
      toast(t('workbench.cancelled'), 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    }
  };

  const runnerTitle = activeBuiltin?.label ?? activeCustomCli?.name ?? '';
  const visibleCliModels = (activeCliModels?.models ?? []).filter((m) => !m.hidden);
  const hiddenCliModels = (activeCliModels?.models ?? []).filter((m) => m.hidden);
  const activeProvList = activeProvider ? (providerModels[activeProvider.id] ?? []) : [];

  return (
    <div className="page">
      <PageHeader title={t('workbench.title')} subtitle={t('workbench.subtitle')}>
        <div className="native-buttons">
          <Badge tone={data?.allowMcpDelegation ? 'ok' : undefined}>
            {data?.allowMcpDelegation ? t('workbench.mcpOn') : t('workbench.mcpOff')}
          </Badge>
          <Button size="sm" variant="ghost" icon={Settings} onClick={() => navigate('settings', { section: 'ai' })}>
            {t('workbench.manageModels')}
          </Button>
        </div>
      </PageHeader>

      <Card className="wb-card">
        <div className="wb-bar">
          <div className="wb-bar__picker">
            <label className="wb-bar__label" htmlFor="wb-target-select">
              {selection?.kind === 'provider' ? <Sparkles size={14} /> : <Terminal size={14} />}
              <span>{t('workbench.targetLabel')}</span>
            </label>
            <select
              id="wb-target-select"
              className="select wb-select"
              value={selectedKey}
              onChange={(e) => setSelectedKey(e.target.value)}
            >
              {enabledProviders.length > 0 && (
                <optgroup label={t('workbench.groupProviders')}>
                  {enabledProviders.map((p) => (
                    <option key={p.id} value={`provider:${p.id}`}>
                      {p.name} · {p.model} ({p.protocol})
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label={t('workbench.groupClis')}>
                {BUILTIN_CLIS.map((c) => {
                  const ok = data?.allClis?.[c.id]?.available;
                  return (
                    <option key={c.id} value={`cli:${c.id}`}>
                      {c.label} {ok ? '✓' : '—'}
                    </option>
                  );
                })}
                {enabledCustomClis.map((c) => (
                  <option key={c.id} value={`custom:${c.id}`}>
                    {c.name} ({c.command}) {c.available ? '✓' : '—'}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="wb-bar__actions">
            {selection?.kind === 'provider' && activeProvider ? (
              <>
                <select
                  className="select select--sm wb-model-select"
                  aria-label={t('workbench.cliModelLabel')}
                  value={activeProviderModel}
                  onChange={(e) => setProviderModelChoice((m) => ({ ...m, [activeProvider.id]: e.target.value }))}
                >
                  {!activeProvList.some((m) => m.id === activeProvider.model) && (
                    <option value={activeProvider.model}>{activeProvider.model} ★</option>
                  )}
                  {activeProvList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  icon={RotateCw}
                  loading={fetchingProvModels}
                  aria-label={t('workbench.fetchModels')}
                  onClick={() => void loadProviderModels(activeProvider.id, true)}
                />
                <Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={() => setShowSystem((s) => !s)}>
                  {t('workbench.systemPrompt')}
                </Button>
                <Button size="sm" variant="ghost" icon={RotateCw} disabled={!chatTurns.length || chatBusy} onClick={() => setChatTurns([])}>
                  {t('workbench.newChat')}
                </Button>
              </>
            ) : (
              <Badge tone={activeCliInfo?.available ? 'ok' : 'warn'}>
                {activeCliInfo?.available ? t('workbench.cliReady') : t('workbench.cliMissing')}
              </Badge>
            )}
          </div>
        </div>

        {selection?.kind === 'provider' ? (
          activeProvider ? (
            <div className="wb-chat">
              {showSystem && (
                <div className="wb-sys">
                  <textarea
                    className="input wb-sys__area"
                    rows={2}
                    value={systemPrompt}
                    placeholder={t('workbench.systemPromptPlaceholder')}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                  />
                </div>
              )}

              <div className="wb-messages">
                {chatTurns.length === 0 ? (
                  <EmptyState
                    icon={Sparkles}
                    title={t('workbench.chatEmptyTitle', { model: activeProviderModel })}
                    desc={t('workbench.chatEmptyBody')}
                  />
                ) : (
                  chatTurns.map((m) => (
                    <div key={m.id} className={`wb-msg wb-msg--${m.role}`}>
                      <div className="wb-msg__head">
                        <span className="wb-msg__role">
                          {m.role === 'user' ? t('workbench.you') : m.providerName || activeProvider.name}
                        </span>
                        {m.model && <span className="subtle mono">{m.model}</span>}
                        {m.latencyMs !== undefined && <span className="subtle num">{m.latencyMs} ms</span>}
                        {m.usage && (m.usage.input || m.usage.output) && (
                          <span className="subtle num">
                            {m.usage.input ?? 0}↑ / {m.usage.output ?? 0}↓
                          </span>
                        )}
                        <div className="wb-msg__btns">
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            icon={Copy}
                            aria-label={t('common.copy')}
                            onClick={() => void copyText(m.content).then(() => toast(t('common.copied')))}
                          />
                          {m.role === 'assistant' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={CornerDownLeft}
                              onClick={() => void insertIntoAgy(m.content)}
                            >
                              {t('workbench.insertAgy')}
                            </Button>
                          )}
                        </div>
                      </div>
                      <pre className="wb-msg__body">{m.content}</pre>
                    </div>
                  ))
                )}
                {chatBusy && (
                  <div className="wb-msg wb-msg--assistant wb-msg--pending">
                    <Loader2 size={14} className="spin" />
                    <span>{t('workbench.thinking')}</span>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="wb-composer">
                <textarea
                  className="input wb-composer__area"
                  rows={3}
                  value={chatDraft}
                  placeholder={t('workbench.chatPlaceholder')}
                  onKeyDown={onChatKeyDown}
                  onChange={(e) => setChatDraft(e.target.value)}
                />
                <div className="wb-composer__foot">
                  <span className="subtle">{t('workbench.zeroQuotaHint')}</span>
                  <Button size="sm" variant="primary" icon={Send} loading={chatBusy} disabled={!chatDraft.trim()} onClick={() => void sendChat()}>
                    {t('workbench.send')}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <EmptyState
              icon={Sparkles}
              title={t('workbench.noProviderTitle')}
              desc={t('workbench.noProviderBody')}
              actions={
                <Button size="sm" variant="primary" onClick={() => navigate('settings', { section: 'ai' })}>
                  {t('workbench.manageModels')}
                </Button>
              }
            />
          )
        ) : (
          <div className="wb-cli">
            {selection?.kind === 'cli' && (selection.target === 'codex' || selection.target === 'claude' || selection.target === 'gemini') && (
              <div className="wb-cli__cwd">
                <label className="wb-bar__label" htmlFor="wb-cli-model">
                  <SlidersHorizontal size={14} />
                  <span>{t('workbench.cliModelLabel')}</span>
                  {activeCliModels && activeCliModels.source !== 'none' && (
                    <Badge>{activeCliModels.source === 'live' ? t('workbench.sourceLive') : activeCliModels.source === 'cache' ? t('workbench.sourceCache') : t('workbench.sourcePreset')}</Badge>
                  )}
                </label>
                <div className="wb-cli__cwd-row">
                  <select
                    id="wb-cli-model"
                    className="select wb-select"
                    value={cliModelChoice[selection.target] ?? ''}
                    onChange={(e) => setCliModelChoice((m) => ({ ...m, [selection.target]: e.target.value }))}
                  >
                    <option value="">{t('workbench.cliModelDefault')}</option>
                    {visibleCliModels.length > 0 && (
                      <optgroup label={t('workbench.modelsAvailable')}>
                        {visibleCliModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {modelOptionText(m)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {hiddenCliModels.length > 0 && (
                      <optgroup label={t('workbench.modelsExtra')}>
                        {hiddenCliModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {modelOptionText(m)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <option value={CUSTOM_SENTINEL}>{t('workbench.cliModelCustomOption')}</option>
                  </select>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={RotateCw}
                    loading={refreshingCliModels || cliModelsRes.loading}
                    onClick={() => void refreshCliModels(selection.target)}
                  >
                    {t('workbench.fetchModels')}
                  </Button>
                </div>
                {cliModelChoice[selection.target] === CUSTOM_SENTINEL && (
                  <input
                    className="input mono"
                    value={cliCustomModel[selection.target] ?? ''}
                    placeholder={t('workbench.cliModelPlaceholder')}
                    spellCheck={false}
                    onChange={(e) => setCliCustomModel((m) => ({ ...m, [selection.target]: e.target.value }))}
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
                  value={cliCwd}
                  placeholder="/path/to/workspace"
                  spellCheck={false}
                  onChange={(e) => setCliCwd(e.target.value)}
                />
                {workspaces.length > 0 && (
                  <select
                    className="select select--sm"
                    value={workspaces.includes(cliCwd) ? cliCwd : ''}
                    aria-label={t('workbench.pickWorkspace')}
                    onChange={(e) => {
                      if (e.target.value) setCliCwd(e.target.value);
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
              {activeCliInfo?.path && <span className="subtle mono">{activeCliInfo.path}</span>}
            </div>

            <div className="wb-composer">
              <textarea
                className="input wb-composer__area"
                rows={4}
                value={cliPrompt}
                placeholder={t('workbench.cliPlaceholder')}
                onChange={(e) => setCliPrompt(e.target.value)}
              />
              <div className="wb-composer__foot">
                <span className="subtle">{t('workbench.cliParallelHint')}</span>
                <Button
                  size="sm"
                  variant="primary"
                  icon={Play}
                  loading={cliBusy}
                  disabled={!cliPrompt.trim() || !activeCliInfo?.available}
                  onClick={() => setConfirmCli(true)}
                >
                  {t('workbench.spawn')}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card
        title={t('workbench.runsTitle')}
        icon={Bot}
        className="mt"
        actions={
          runs.some((r) => r.status === 'running') ? (
            <Badge tone="info">
              <Loader2 size={11} className="spin" /> {t('settings.aiSubagentRunning')}
            </Badge>
          ) : undefined
        }
      >
        {runs.length === 0 ? (
          <p className="subtle">{t('settings.aiSubagentNone')}</p>
        ) : (
          <ul className="wb-runs">
            {runs.slice(0, 20).map((r) => {
              const isOpen = expandedRun === r.id || r.status === 'running';
              const tone = r.status === 'done' ? 'ok' : r.status === 'error' ? 'bad' : r.status === 'cancelled' ? 'warn' : 'info';
              return (
                <li key={r.id} className="wb-run">
                  <div className="wb-run__head" onClick={() => setExpandedRun(expandedRun === r.id ? null : r.id)}>
                    <div className="wb-run__main">
                      <span className="wb-run__badges">
                        <Badge tone={tone}>{runLabel(r)}</Badge>
                        {r.source === 'mcp' && <Badge>MCP</Badge>}
                        <span className="wb-run__prompt">{r.prompt}</span>
                      </span>
                      <span className="subtle">
                        {fmt.relative(r.startedAt)}
                        {r.cwd ? ` · ${r.cwd.split(/[\\/]/).filter(Boolean).pop()}` : ''}
                        {r.error ? ` · ${r.error}` : ''}
                      </span>
                    </div>
                    <div className="native-buttons" onClick={(e) => e.stopPropagation()}>
                      {r.status === 'running' && (
                        <Button size="sm" variant="ghost" icon={Square} onClick={() => void cancelRun(r.id)}>
                          {t('common.cancel')}
                        </Button>
                      )}
                      {r.output && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            icon={Copy}
                            aria-label={t('common.copy')}
                            onClick={() => void copyText(r.output).then(() => toast(t('common.copied')))}
                          />
                          <Button size="sm" variant="ghost" icon={CornerDownLeft} onClick={() => void insertIntoAgy(r.output)}>
                            {t('workbench.insertAgy')}
                          </Button>
                        </>
                      )}
                      {r.status === 'done' && <CheckCircle2 className="step-icon step-icon--done" />}
                      {r.status === 'error' && <XCircle className="step-icon step-icon--error" />}
                      {r.status === 'running' && <Loader2 className="step-icon step-icon--running spin" />}
                    </div>
                  </div>
                  {isOpen && (r.output || r.error) && (
                    <pre className="wb-run__out mono">{r.output || r.error}</pre>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={confirmCli && selection?.kind !== 'provider'}
        title={t('settings.aiSubagentConfirmTitle', { runner: runnerTitle })}
        confirmLabel={t('workbench.spawn')}
        cancelLabel={t('common.cancel')}
        confirmDisabled={!cliPrompt.trim()}
        onConfirm={() => void spawnCliSubagent()}
        onClose={() => setConfirmCli(false)}
      >
        <p>{t('settings.aiSubagentConfirmBody', { folder: cliCwd.trim() || '~' })}</p>
        {activeCliInfo?.path && <p className="mono subtle">{activeCliInfo.path}</p>}
        <pre className="mono" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '180px', overflow: 'auto', margin: 0 }}>
          {cliPrompt.trim()}
        </pre>
      </ConfirmDialog>
    </div>
  );
}
