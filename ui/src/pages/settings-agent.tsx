import { Copy, FolderOpen, Info, ScrollText, Terminal, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AgentRuleId, AgentRuleState, AgentRulesInfo, CliInfo } from '../../../src/shared/api';
import { Field } from '../components/field';
import { Button, Card, Segmented } from '../components/ui';
import { useI18n, type I18n } from '../i18n';
import { copyText, postJson } from '../lib/api';
import { usePrefs } from '../lib/prefs';
import { invalidate, useResource } from '../lib/resource';
import { useToast } from '../lib/toast';

const KEY = '/api/agent-rules';
const SETTING = { progressUpdates: 'agentRuleProgress', efficientIO: 'agentRuleEfficientIO' } as const satisfies Record<AgentRuleId, string>;

type Tone = 'ok' | 'wait' | 'warn' | 'off';

/** The end of a long path is the part that tells folders apart: …/plugins/zerog/rules. */
function tail(path: string, keep = 3): string {
  const sep = path.includes('\\') ? '\\' : '/';
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length > keep ? `…${sep}${parts.slice(-keep).join(sep)}` : path;
}

/** What the rule's file and Antigravity say right now, in one line. */
function stateOf(r: AgentRuleState, supported: boolean, t: I18n['t']): { tone: Tone; text: string } {
  if (r.conflict) return { tone: 'warn', text: t('settings.ruleConflict', { file: r.file }) };
  if (!r.enabled || !supported) return { tone: 'off', text: t('settings.ruleOff') };
  if (!r.written) return { tone: 'wait', text: t('settings.ruleMissing') };
  if (r.loaded === null) return { tone: 'wait', text: t('settings.ruleUnchecked') };
  if (!r.loaded) return { tone: 'wait', text: t('settings.ruleWaiting') };
  return { tone: 'ok', text: r.trigger === 'always_on' ? `${t('settings.ruleLoaded')} · ${t('settings.ruleAlways')}` : t('settings.ruleLoaded') };
}

/**
 * Settings → 智能体: working habits for Antigravity's agent, delivered as rule files
 * in ZeroG's own plugin folder (Antigravity's documented plugin rules). Each line
 * reports what Antigravity itself lists for the plugin, not what ZeroG hopes.
 */
export function AgentRulesCard() {
  const { t } = useI18n();
  const toast = useToast();
  const { settings, update } = usePrefs();
  const [settling, setSettling] = useState(false);
  // While a change settles (file written → Antigravity reads it, about a second) poll faster.
  const info = useResource<AgentRulesInfo>(KEY, { pollMs: settling ? 1000 : 10_000, maxAgeMs: 1000 });
  const d = info.data;

  useEffect(() => {
    if (!settling) return;
    const stop = setTimeout(() => setSettling(false), 8000);
    return () => clearTimeout(stop);
  }, [settling]);

  const set = (id: AgentRuleId, on: boolean) =>
    void update({ [SETTING[id]]: on })
      .then(() => {
        setSettling(true);
        invalidate(KEY);
      })
      .catch(() => {});
  const reveal = () => void postJson(`${KEY}/reveal`, {}).catch((error: Error) => toast(error.message, 'bad'));

  const rules = d?.rules ?? [];
  const label = (id: AgentRuleId) => t(`settings.rule_${id}`);
  return (
    <Card title={t('settings.rulesTitle')} icon={ScrollText}>
      <p className="subtle agent-rules__intro">{t('settings.rulesIntro')}</p>
      {d && !d.supported && (
        <div className="callout agent-rules__dev">
          <Info />
          <p>{t('settings.rulesDev')}</p>
        </div>
      )}
      {d?.error && (
        <div className="callout callout--warn" role="status">
          <TriangleAlert />
          <p>{t('settings.rulesError', { message: d.error })}</p>
        </div>
      )}
      {(['progressUpdates', 'efficientIO'] as const).map((id) => {
        const r = rules.find((x) => x.id === id);
        const on = settings[SETTING[id]];
        const state = r ? stateOf({ ...r, enabled: on }, d?.supported ?? false, t) : null;
        return (
          <div key={id} className="agent-rule">
            <Field id={SETTING[id]} label={label(id)} hint={t(`settings.rule_${id}Hint`)}>
              <Segmented<'on' | 'off'>
                value={on ? 'on' : 'off'}
                onChange={(v) => set(id, v === 'on')}
                label={label(id)}
                options={[
                  { value: 'on', label: t('native.on') },
                  { value: 'off', label: t('native.off') },
                ]}
              />
            </Field>
            {r && state && (
              <div className="agent-rule__meta">
                <span className={`agent-rule__state agent-rule__state--${state.tone}`} role="status">
                  <i aria-hidden="true" />
                  {state.text}
                </span>
                <span className="agent-rule__cost num">{t('settings.ruleCost', { n: r.tokens })}</span>
                {r.edited && on && <span className="agent-rule__edited">{t('settings.ruleEdited')}</span>}
                <details className="agent-rule__text">
                  <summary>{t('settings.ruleText')}</summary>
                  <pre className="mono">{r.text}</pre>
                </details>
              </div>
            )}
          </div>
        );
      })}
      {d?.supported && d.dir && (
        <div className="agent-rules__folder">
          <span className="subtle">{t('settings.ruleFolder')}</span>
          <span className="mono agent-rules__path" title={d.dir}>
            {tail(d.dir)}
          </span>
          <Button size="sm" variant="ghost" icon={FolderOpen} onClick={reveal}>
            {t('settings.ruleReveal')}
          </Button>
        </div>
      )}
    </Card>
  );
}

/** The 智能体 section of the settings page. */
export function AgentSettings() {
  return (
    <>
      <AgentRulesCard />
      <CliCard />
    </>
  );
}

/** The `zerog` command line and the read-only MCP server: where they are and what to paste into an MCP client. */
function CliCard() {
  const { t } = useI18n();
  const toast = useToast();
  const cli = useResource<CliInfo>('/api/cli', { maxAgeMs: 60_000 });
  const copy = (text: string) =>
    void copyText(text).then(
      () => toast(t('settings.cliCopied')),
      () => toast(t('settings.cliCopyFailed'), 'warn'),
    );
  const info = cli.data;
  return (
    <Card id="cli" title={t('settings.cliTitle')} icon={Terminal} className="mt" footer={<span>{t('settings.cliFoot')}</span>}>
      <p className="subtle">{t('settings.cliIntro')}</p>
      {info && !info.installed ? (
        <p className="callout">{t('settings.cliNotInstalled')}</p>
      ) : info?.installed ? (
        <>
          <Field id="cliPath" label={t('settings.cliCommand')} hint={t('settings.cliCommandHint')}>
            <div className="cli-row">
              <code className="cli-path" title={info.cli}>
                {info.cli}
              </code>
              <Button size="sm" variant="ghost" iconOnly icon={Copy} aria-label={t('settings.cliCopy')} title={t('settings.cliCopy')} onClick={() => copy(`"${info.cli}" status`)} />
            </div>
          </Field>
          <Field id="mcpConfig" label={t('settings.mcpConfig')} hint={t('settings.mcpConfigHint')} stack>
            <div className="cli-snippet">
              <pre>{info.mcpConfig}</pre>
              <Button size="sm" icon={Copy} onClick={() => copy(info.mcpConfig)}>
                {t('settings.cliCopy')}
              </Button>
            </div>
          </Field>
        </>
      ) : null}
    </Card>
  );
}
