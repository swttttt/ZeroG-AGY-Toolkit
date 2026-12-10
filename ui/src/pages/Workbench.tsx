import { Settings, Sparkles, Terminal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AiProviderSummary, AiStatusResponse, CustomCliAgentSummary } from '../../../src/shared/api';
import { Badge, Button, Card } from '../components/ui';
import { useI18n } from '../i18n';
import { useResource } from '../lib/resource';
import { navigate } from '../lib/router';
import { PageHeader } from '../shell/PageHeader';
import { WorkbenchChat } from './workbench-chat';
import { WorkbenchCli } from './workbench-cli';
import { WorkbenchRuns } from './workbench-runs';
import { BUILTIN_CLIS, parseSelection } from './workbench-shared';
import { chatStore, leaveWorkbench, useStore } from './workbench-store';

/**
 * The target the bar shows: the one the user picked while it is still offered, else the default
 * provider, the first enabled provider, the first CLI found, the first custom CLI found, or Codex.
 */
function resolveTarget(picked: string, data: AiStatusResponse, providers: readonly AiProviderSummary[], customClis: readonly CustomCliAgentSummary[]): string {
  const sel = parseSelection(picked);
  if (sel?.kind === 'cli') return picked;
  if (sel?.kind === 'provider' && providers.some((p) => p.id === sel.providerId)) return picked;
  if (sel?.kind === 'custom' && customClis.some((c) => c.id === sel.cliId)) return picked;
  if (providers.length > 0) return `provider:${(providers.find((p) => p.id === data.defaultProviderId) ?? providers[0]!).id}`;
  const builtin = BUILTIN_CLIS.find((c) => data.allClis?.[c.id]?.available);
  if (builtin) return `cli:${builtin.id}`;
  const custom = customClis.find((c) => c.available);
  if (custom) return `custom:${custom.id}`;
  return 'cli:codex';
}

export function WorkbenchPage() {
  const { t } = useI18n();
  const status = useResource<AiStatusResponse>('/api/ai/status', { pollMs: 30_000 });
  const data = status.data;
  const providers = useMemo(() => (data?.providers ?? []).filter((p) => p.enabled), [data?.providers]);
  const customClis = useMemo(() => (data?.customClis ?? []).filter((c) => c.enabled), [data?.customClis]);
  const picked = useStore(chatStore, (s) => s.target);
  const [expandedRun, setExpandedRun] = useState<string | null>(null);

  // The chat outlives the page (workbench-store), a reply still on its way does not: leaving aborts it.
  useEffect(() => () => leaveWorkbench(), []);

  // Until AI status loads there is nothing to check the pick against.
  const targetKey = data ? resolveTarget(picked, data, providers, customClis) : picked;
  const selection = parseSelection(targetKey);

  const picker = (
    <div className="wb-bar__picker">
      <label className="wb-bar__label" htmlFor="wb-target-select">
        {selection?.kind === 'provider' ? <Sparkles size={14} /> : <Terminal size={14} />}
        <span>{t('workbench.targetLabel')}</span>
      </label>
      <select id="wb-target-select" className="select wb-select" value={targetKey} onChange={(e) => chatStore.set({ target: e.target.value })}>
        {providers.length > 0 && (
          <optgroup label={t('workbench.groupProviders')}>
            {providers.map((p) => (
              <option key={p.id} value={`provider:${p.id}`}>
                {p.name} · {p.model} ({p.protocol})
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label={t('workbench.groupClis')}>
          {BUILTIN_CLIS.map((c) => (
            <option key={c.id} value={`cli:${c.id}`}>
              {c.label} {data?.allClis?.[c.id]?.available ? '✓' : '—'}
            </option>
          ))}
          {customClis.map((c) => (
            <option key={c.id} value={`custom:${c.id}`}>
              {c.name} ({c.command}) {c.available ? '✓' : '—'}
            </option>
          ))}
        </optgroup>
      </select>
    </div>
  );

  return (
    <div className="page">
      <PageHeader title={t('workbench.title')} subtitle={t('workbench.subtitle')}>
        <div className="native-buttons">
          <Badge tone={data?.allowMcpDelegation ? 'ok' : undefined}>{data?.allowMcpDelegation ? t('workbench.mcpOn') : t('workbench.mcpOff')}</Badge>
          <Button size="sm" variant="ghost" icon={Settings} onClick={() => navigate('settings', { section: 'ai' })}>
            {t('workbench.manageModels')}
          </Button>
        </div>
      </PageHeader>

      <Card className="wb-card">
        {selection?.kind === 'provider' ? (
          <WorkbenchChat picker={picker} provider={providers.find((p) => p.id === selection.providerId) ?? null} />
        ) : (
          <WorkbenchCli picker={picker} selection={selection} status={data} customClis={customClis} onSpawned={setExpandedRun} />
        )}
      </Card>

      <WorkbenchRuns initialRuns={data?.recentRuns} expanded={expandedRun} onToggle={(id) => setExpandedRun((cur) => (cur === id ? null : id))} />
    </div>
  );
}
