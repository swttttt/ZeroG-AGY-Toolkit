import { Bot, CheckCircle2, Copy, CornerDownLeft, Loader2, Square, XCircle } from 'lucide-react';
import { useId } from 'react';
import type { ExternalSubagentRun } from '../../../src/shared/api';
import { Badge, Button, Card } from '../components/ui';
import { useI18n } from '../i18n';
import { copyText, postJson } from '../lib/api';
import { useFmt } from '../lib/hooks';
import { invalidate, useResource } from '../lib/resource';
import { useToast } from '../lib/toast';
import { BUILTIN_CLIS, errorText, useInsertIntoAgy } from './workbench-shared';

interface SubagentListResponse {
  runs: ExternalSubagentRun[];
}

const isRunning = (r: ExternalSubagentRun) => r.status === 'running';

/** Every 2 s while a run is going, so its output comes in as it is written; every 15 s otherwise (runs started over MCP). */
const runsPollMs = (data: SubagentListResponse | undefined) => (data?.runs.some(isRunning) ? 2000 : 15_000);

function runLabel(r: ExternalSubagentRun): string {
  if (r.providerName) return `${r.providerName}${r.model ? ` · ${r.model}` : ''}`;
  if (r.cliName) return r.cliName;
  const builtin = BUILTIN_CLIS.find((c) => c.id === r.target);
  const base = builtin ? builtin.label : r.target;
  return r.model ? `${base} · ${r.model}` : base;
}

/** The subagent runs, newest first: started here, or by Antigravity over MCP. */
export function WorkbenchRuns({
  initialRuns,
  expanded,
  onToggle,
}: {
  /** The runs /api/ai/status listed, until /api/ai/subagents answers. */
  initialRuns: readonly ExternalSubagentRun[] | undefined;
  /** The run whose output is open (a running one always is). */
  expanded: string | null;
  onToggle: (runId: string) => void;
}) {
  const { t } = useI18n();
  const subagents = useResource<SubagentListResponse>('/api/ai/subagents', { pollMs: runsPollMs });
  const runs = subagents.data?.runs ?? initialRuns ?? [];

  return (
    <Card
      title={t('workbench.runsTitle')}
      icon={Bot}
      className="mt"
      actions={
        runs.some(isRunning) ? (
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
          {runs.slice(0, 20).map((r) => (
            <RunItem key={r.id} run={r} open={expanded === r.id || isRunning(r)} onToggle={() => onToggle(r.id)} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function RunItem({ run: r, open, onToggle }: { run: ExternalSubagentRun; open: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  const fmt = useFmt();
  const toast = useToast();
  const insertIntoAgy = useInsertIntoAgy();
  const outId = useId();
  const details = r.output || r.error;
  const shown = open && Boolean(details);
  const tone = r.status === 'done' ? 'ok' : r.status === 'error' ? 'bad' : r.status === 'cancelled' ? 'warn' : 'info';

  const cancel = async () => {
    try {
      await postJson('/api/ai/subagents/cancel', { id: r.id });
      invalidate('/api/ai/subagents');
      invalidate('/api/ai/status');
      toast(t('workbench.cancelled'), 'ok');
    } catch (error) {
      toast(errorText(error), 'bad');
    }
  };

  return (
    <li className="wb-run">
      <div className="wb-run__head">
        <button type="button" className="wb-run__main" aria-expanded={shown} aria-controls={outId} onClick={onToggle}>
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
        </button>
        <div className="native-buttons">
          {r.status === 'running' && (
            <Button size="sm" variant="ghost" icon={Square} onClick={() => void cancel()}>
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
      {/* Always in the page, so aria-controls names an element; hidden while closed. */}
      <pre id={outId} className="wb-run__out mono" hidden={!shown}>
        {details}
      </pre>
    </li>
  );
}
