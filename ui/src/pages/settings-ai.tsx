import { Bot, CheckCircle2, Copy, Play, Plus, Sparkles, Star, Trash2, Wifi } from 'lucide-react';
import { useState } from 'react';
import type { AiProtocol, AiProviderSummary, AiStatusResponse, AiTestResult, ExternalSubagentTarget } from '../../../src/shared/api';
import { ConfirmDialog } from '../components/dialog';
import { Field } from '../components/field';
import { Badge, Button, Card, Segmented } from '../components/ui';
import { useI18n } from '../i18n';
import { ApiError, copyText, postJson } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

const PROTOCOLS: readonly { value: AiProtocol; label: string; placeholderUrl: string; placeholderModel: string }[] = [
  { value: 'openai', label: 'OpenAI Chat', placeholderUrl: 'https://api.openai.com/v1', placeholderModel: 'gpt-4o-mini' },
  { value: 'openai-responses', label: 'OpenAI Responses', placeholderUrl: 'https://api.openai.com/v1', placeholderModel: 'gpt-4.1-mini' },
  { value: 'anthropic', label: 'Anthropic', placeholderUrl: 'https://api.anthropic.com', placeholderModel: 'claude-3-5-haiku-latest' },
  { value: 'gemini', label: 'Gemini', placeholderUrl: 'https://generativelanguage.googleapis.com', placeholderModel: 'gemini-2.5-flash' },
];

const RUNNERS: Record<ExternalSubagentTarget, string> = { provider: 'Custom Model', codex: 'Codex CLI', claude: 'Claude Code' };

/** Where a provider's requests go (the server's rule: same protocol and same base URL keep the saved key). */
const endpointOf = (protocol: AiProtocol, baseUrl: string) => `${protocol} ${baseUrl.trim().replace(/\/+$/, '') || (PROTOCOLS.find((p) => p.value === protocol) ?? PROTOCOLS[0]!).placeholderUrl}`;

export function AiSettingsCard() {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const { reload: reloadPrefs } = usePrefs();
  const status = useResource<AiStatusResponse>('/api/ai/status', { pollMs: 30_000 });
  const data = status.data;

  // Provider form
  const [editId, setEditId] = useState('');
  const [editing, setEditing] = useState<AiProviderSummary | null>(null);
  const [name, setName] = useState('');
  const [protocol, setProtocol] = useState<AiProtocol>('openai');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, AiTestResult>>({});

  // External subagent form
  const [target, setTarget] = useState<ExternalSubagentTarget>('provider');
  const [subCwd, setSubCwd] = useState('');
  const [subPrompt, setSubPrompt] = useState('');
  const [runningSub, setRunningSub] = useState(false);
  const [confirmRun, setConfirmRun] = useState(false);

  const protoMeta = PROTOCOLS.find((p) => p.value === protocol) ?? PROTOCOLS[0]!;
  // A saved key is only reused for the address it was saved for: a new protocol or base URL needs the key again.
  const keyAgain = !!editing?.hasKey && !apiKey.trim() && endpointOf(protocol, baseUrl) !== endpointOf(editing.protocol, editing.baseUrl);

  const resetForm = () => {
    setEditId('');
    setEditing(null);
    setName('');
    setProtocol('openai');
    setBaseUrl('');
    setModel('');
    setApiKey('');
  };

  const startEdit = (p: AiProviderSummary) => {
    setEditId(p.id);
    setEditing(p);
    setName(p.name);
    setProtocol(p.protocol);
    setBaseUrl(p.baseUrl);
    setModel(p.model);
    setApiKey('');
  };

  const saveProvider = async () => {
    if (!name.trim() || !model.trim() || keyAgain) return;
    setSaving(true);
    try {
      await postJson('/api/ai/providers/save', {
        ...(editId ? { id: editId } : {}),
        name: name.trim(),
        protocol,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        enabled: true,
      });
      resetForm();
      await Promise.all([status.reload(), reloadPrefs().catch(() => {})]);
      toast(t('settings.aiSaved'), 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setSaving(false);
    }
  };

  const deleteProvider = async (id: string) => {
    try {
      await postJson('/api/ai/providers/delete', { id });
      await Promise.all([status.reload(), reloadPrefs().catch(() => {})]);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    }
  };

  const setDefault = async (id: string) => {
    try {
      await postJson('/api/ai/features', { defaultProviderId: id });
      await Promise.all([status.reload(), reloadPrefs().catch(() => {})]);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    }
  };

  const testOne = async (id: string) => {
    setTestingId(id);
    try {
      const res = await postJson<AiTestResult>('/api/ai/test', { providerId: id });
      setTestResults((m) => ({ ...m, [id]: res }));
      if (res.ok) toast(t('settings.aiTestOk', { ms: res.latencyMs ?? 0 }), 'ok');
      else toast(t('settings.aiTestFail', { error: res.error ?? '' }), 'bad');
    } catch (error) {
      toast(t('settings.aiTestFail', { error: error instanceof ApiError ? error.message : String(error) }), 'bad');
    } finally {
      setTestingId(null);
    }
  };

  const toggleFeature = async (key: 'translateThinking' | 'translateTitles' | 'tabComplete' | 'promptEnhance', val: boolean) => {
    try {
      await postJson('/api/ai/features', { [key]: val });
      await Promise.all([status.reload(), reloadPrefs().catch(() => {})]);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    }
  };

  const runSubagent = async () => {
    if (!subPrompt.trim()) return;
    setConfirmRun(false);
    setRunningSub(true);
    try {
      await postJson('/api/ai/subagents/run', {
        target,
        prompt: subPrompt.trim(),
        ...(target !== 'provider' && subCwd.trim() ? { cwd: subCwd.trim() } : {}),
        // Only after the user confirmed the dialog below; the server refuses a local CLI run without it.
        ...(target !== 'provider' ? { confirm: true } : {}),
      });
      setSubPrompt('');
      await status.reload();
      toast(t('common.done'), 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : String(error), 'bad');
    } finally {
      setRunningSub(false);
    }
  };

  return (
    <>
      <Card title={t('settings.aiProvidersTitle')} icon={Sparkles}>
        <p className="prose">{t('settings.aiProvidersIntro')}</p>

        {data && data.providers.length > 0 && (
          <ul className="side-list" style={{ marginBottom: '12px' }}>
            {data.providers.map((p) => {
              const tr = testResults[p.id];
              const isDef = data.defaultProviderId === p.id;
              return (
                <li key={p.id} className="side-row">
                  <div className="side-row__main">
                    <span>
                      <strong>{p.name}</strong> <Badge>{p.protocol}</Badge> {isDef && <Badge tone="ok">{t('settings.aiDefault')}</Badge>}
                    </span>
                    <span className="subtle mono">
                      {p.model} · {p.maskedKey || 'no-key'}
                      {tr && (tr.ok ? ` · ${tr.latencyMs} ms` : ` · ${tr.error}`)}
                    </span>
                  </div>
                  <div className="native-buttons">
                    <Button size="sm" variant="ghost" icon={Wifi} loading={testingId === p.id} onClick={() => void testOne(p.id)}>
                      {t('settings.aiTest')}
                    </Button>
                    {!isDef && (
                      <Button size="sm" variant="ghost" icon={Star} onClick={() => void setDefault(p.id)}>
                        {t('settings.aiSetDefault')}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => startEdit(p)}>
                      {t('common.save').replace(/.*/, editId === p.id ? '…' : '✎')}
                    </Button>
                    <Button size="sm" variant="ghost" iconOnly icon={Trash2} aria-label={t('common.remove')} onClick={() => void deleteProvider(p.id)} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <Field id="ai.providerName" label={t('settings.aiProviderName')}>
          <input className="input" value={name} placeholder="My OpenAI / DeepSeek / Claude / Gemini" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="ai.protocol" label={t('settings.aiProtocol')}>
          <select className="select select--sm" value={protocol} onChange={(e) => setProtocol(e.target.value as AiProtocol)}>
            {PROTOCOLS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="ai.baseUrl" label={t('settings.aiBaseUrl')} hint={t('settings.aiBaseUrlHint')}>
          <input className="input mono" value={baseUrl} placeholder={protoMeta.placeholderUrl} spellCheck={false} onChange={(e) => setBaseUrl(e.target.value)} />
        </Field>
        <Field id="ai.model" label={t('settings.aiModel')}>
          <input className="input mono" value={model} placeholder={protoMeta.placeholderModel} spellCheck={false} onChange={(e) => setModel(e.target.value)} />
        </Field>
        <Field id="ai.apiKey" label={t('settings.aiApiKey')} hint={keyAgain ? t('settings.aiApiKeyAgain') : t('settings.aiApiKeyHint')}>
          <input
            className="input mono"
            type="password"
            value={apiKey}
            placeholder={editing?.hasKey && !keyAgain ? t('settings.aiApiKeyKeep') : 'sk-... / AIza...'}
            aria-invalid={keyAgain || undefined}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </Field>
        <div className="native-buttons" style={{ marginTop: '8px' }}>
          <Button size="sm" variant="primary" icon={Plus} loading={saving} disabled={!name.trim() || !model.trim() || keyAgain} onClick={() => void saveProvider()}>
            {t('settings.aiAddProvider')}
          </Button>
          {editId && (
            <Button size="sm" variant="ghost" onClick={resetForm}>
              {t('common.cancel')}
            </Button>
          )}
        </div>
      </Card>

      <Card title={t('settings.aiFeaturesTitle')} icon={Sparkles} className="mt">
        <Field id="ai.translateThinking" label={t('settings.aiTranslateThinking')} hint={t('settings.aiTranslateThinkingHint')}>
          <Segmented<'on' | 'off'>
            value={data?.translateThinking ? 'on' : 'off'}
            onChange={(v) => void toggleFeature('translateThinking', v === 'on')}
            label={t('settings.aiTranslateThinking')}
            options={[
              { value: 'on', label: t('native.on') },
              { value: 'off', label: t('native.off') },
            ]}
          />
        </Field>
        <Field id="ai.translateTitles" label={t('settings.aiTranslateTitles')} hint={t('settings.aiTranslateTitlesHint')}>
          <Segmented<'on' | 'off'>
            value={data?.translateTitles ? 'on' : 'off'}
            onChange={(v) => void toggleFeature('translateTitles', v === 'on')}
            label={t('settings.aiTranslateTitles')}
            options={[
              { value: 'on', label: t('native.on') },
              { value: 'off', label: t('native.off') },
            ]}
          />
        </Field>
        <Field id="ai.tabComplete" label={t('settings.aiTabComplete')} hint={t('settings.aiTabCompleteHint')}>
          <Segmented<'on' | 'off'>
            value={data?.tabComplete ? 'on' : 'off'}
            onChange={(v) => void toggleFeature('tabComplete', v === 'on')}
            label={t('settings.aiTabComplete')}
            options={[
              { value: 'on', label: t('native.on') },
              { value: 'off', label: t('native.off') },
            ]}
          />
        </Field>
        <Field id="ai.promptEnhance" label={t('settings.aiPromptEnhance')} hint={t('settings.aiPromptEnhanceHint')}>
          <Segmented<'on' | 'off'>
            value={data?.promptEnhance ? 'on' : 'off'}
            onChange={(v) => void toggleFeature('promptEnhance', v === 'on')}
            label={t('settings.aiPromptEnhance')}
            options={[
              { value: 'on', label: t('native.on') },
              { value: 'off', label: t('native.off') },
            ]}
          />
        </Field>
      </Card>

      <Card title={t('settings.aiSubagentsTitle')} icon={Bot} className="mt">
        <p className="prose">{t('settings.aiSubagentsIntro')}</p>
        <div className="native-buttons" style={{ marginBottom: '10px', flexWrap: 'wrap' }}>
          <Badge tone={data?.clis.codex.available ? 'ok' : undefined}>{`Codex CLI: ${data?.clis.codex.available ? 'OK' : '—'}`}</Badge>
          <Badge tone={data?.clis.claude.available ? 'ok' : undefined}>{`Claude Code CLI: ${data?.clis.claude.available ? 'OK' : '—'}`}</Badge>
        </div>
        <Field id="ai.subagentTarget" label={t('settings.aiSubagentTarget')}>
          <Segmented<ExternalSubagentTarget>
            value={target}
            onChange={setTarget}
            label={t('settings.aiSubagentTarget')}
            options={[
              { value: 'provider', label: RUNNERS.provider },
              { value: 'codex', label: RUNNERS.codex },
              { value: 'claude', label: RUNNERS.claude },
            ]}
          />
        </Field>
        {target !== 'provider' && (
          <Field id="ai.subagentCwd" label={t('settings.aiSubagentCwd')}>
            <input className="input mono" value={subCwd} placeholder="/path/to/workspace" spellCheck={false} onChange={(e) => setSubCwd(e.target.value)} />
          </Field>
        )}
        <Field id="ai.subagentPrompt" label={t('settings.aiSubagentPrompt')} stack>
          <div className="custom-css-box">
            <textarea className="input custom-css-box__area" rows={3} value={subPrompt} onChange={(e) => setSubPrompt(e.target.value)} />
            <div className="native-buttons">
              <Button size="sm" variant="primary" icon={Play} loading={runningSub} disabled={!subPrompt.trim()} onClick={() => (target === 'provider' ? void runSubagent() : setConfirmRun(true))}>
                {t(runningSub ? 'settings.aiSubagentRunning' : 'settings.aiSubagentRun')}
              </Button>
            </div>
          </div>
        </Field>

        {data && data.recentRuns.length > 0 ? (
          <ul className="side-list" style={{ marginTop: '12px' }}>
            {data.recentRuns.slice(0, 8).map((r) => (
              <li key={r.id} className="side-row">
                <div className="side-row__main">
                  <span>
                    <Badge tone={r.status === 'done' ? 'ok' : r.status === 'error' ? 'bad' : 'info'}>{r.target}</Badge>{' '}
                    <span className="truncate">{r.prompt}</span>
                  </span>
                  <span className="subtle">
                    {fmt.relative(r.startedAt)} {r.error ? `· ${r.error}` : r.output ? `· ${r.output.slice(0, 120)}` : ''}
                  </span>
                </div>
                {r.output && (
                  <Button size="sm" variant="ghost" iconOnly icon={Copy} aria-label={t('common.copy')} onClick={() => void copyText(r.output).then(() => toast(t('common.copied')))} />
                )}
                {r.status === 'done' && <CheckCircle2 className="step-icon step-icon--done" />}
              </li>
            ))}
          </ul>
        ) : (
          <p className="subtle" style={{ marginTop: '8px' }}>
            {t('settings.aiSubagentNone')}
          </p>
        )}
      </Card>

      <ConfirmDialog
        open={confirmRun && target !== 'provider'}
        title={t('settings.aiSubagentConfirmTitle', { runner: RUNNERS[target] })}
        confirmLabel={t('settings.aiSubagentRun')}
        cancelLabel={t('common.cancel')}
        confirmDisabled={!subPrompt.trim()}
        onConfirm={() => void runSubagent()}
        onClose={() => setConfirmRun(false)}
      >
        <p>{t('settings.aiSubagentConfirmBody', { folder: subCwd.trim() || '~' })}</p>
        {target !== 'provider' && data?.clis[target].path && <p className="mono subtle">{data.clis[target].path}</p>}
        <pre className="mono" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '180px', overflow: 'auto', margin: 0 }}>
          {subPrompt.trim()}
        </pre>
      </ConfirmDialog>
    </>
  );
}
