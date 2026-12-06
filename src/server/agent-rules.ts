import { readFile, readdir, rm, rmdir, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_RULES, type AgentRuleId, type AgentRuleState, type AgentRulesInfo, type HostRuleView } from '../shared/api.js';
import { HttpError, type Handler } from './http.js';
import type { Logger } from './logger.js';
import { revealInFolder } from './reveal.js';
import { json } from './route-util.js';
import { writeFileAtomic } from './store/atomic.js';

/**
 * Optional working habits for Antigravity's agent, delivered the way Antigravity
 * documents for plugins: a Markdown rule in the plugin's own `rules/` folder,
 * `trigger: always_on`. Antigravity picks a new or removed rule file up within
 * about a second and applies it from the next turn (verified on 2.38 with
 * GetAllPlugins). ZeroG never touches Antigravity's request, its install folder,
 * the user's own GEMINI.md / AGENTS.md, or a file it did not write: its files
 * carry `zerog: <id>` in the front matter, and only those are rewritten or removed.
 */

/** File name per rule, inside <plugin>/rules/. */
export const AGENT_RULE_FILES: Record<AgentRuleId, string> = {
  progressUpdates: 'zerog-progress-updates.md',
  efficientIO: 'zerog-efficient-io.md',
};

/** The setting that turns each rule on. */
export const AGENT_RULE_SETTING = { progressUpdates: 'agentRuleProgress', efficientIO: 'agentRuleEfficientIO' } as const satisfies Record<AgentRuleId, string>;

const MARK: Record<AgentRuleId, string> = { progressUpdates: 'progress-updates', efficientIO: 'efficient-io' };

const BODY: Record<AgentRuleId, { title: string; text: string }> = {
  progressUpdates: {
    title: 'Progress updates',
    text: `When a task takes more than a few tool calls, keep the user informed in your visible replies:

- Before the first substantial action, say in one sentence what you are about to do and why.
- After a finding that changes the plan, or every few steps, say in one or two sentences what you learned and what comes next.
- Be concrete: name the files, commands and results. Skip updates for quick, single-step answers.
- Write the updates in the language the user writes in.
- These updates never replace, skip or pre-empt any approval Antigravity asks the user for.`,
  },
  efficientIO: {
    title: 'Efficient search and reading',
    text: `Spend fewer round trips on finding and reading code, within the permissions you already have:

- Search before reading. Prefer the dedicated search tools; otherwise use \`rg\`, which respects ignore files, with commands suited to the operating system.
- When several searches or file reads are independent and already known, request them in the same step rather than one per turn.
- Read the part of a large file you need instead of the whole file, and do not re-read a file that has not changed.
- Stop searching once you have enough to act.`,
  },
};

/** The rule file exactly as ZeroG writes it. */
export function agentRuleText(id: AgentRuleId): string {
  const { title, text } = BODY[id];
  return `---\ntrigger: always_on\ndescription: ZeroG · ${title}\nzerog: ${MARK[id]}\n---\n\n# ${title}\n\n${text}\n`;
}

/** Rough size in tokens of what Antigravity inlines: English text, about 4 characters a token. */
export const agentRuleTokens = (id: AgentRuleId): number => Math.ceil(agentRuleText(id).replace(/^---[\s\S]*?---\n+/, '').length / 4);

/** Whether a file's front matter says ZeroG wrote it as this rule. */
export function isOwnRule(content: string, id: AgentRuleId): boolean {
  const head = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  return !!head && new RegExp(`^zerog:\\s*${MARK[id]}\\s*$`, 'm').test(head[1]!);
}

/**
 * The folder of the installed ZeroG plugin, or null. Only the sidecar Antigravity
 * started from ~/.gemini/config/plugins/<dir> qualifies, and only when that folder's
 * plugin.json is ZeroG's: a dev or standalone server never writes into the real
 * plugin folder. ORBITX_PLUGIN_DIR overrides this for tests.
 */
export function resolvePluginDir(opts: { mainUrl: string; configDir: string; sidecar: boolean; env?: NodeJS.ProcessEnv }): string | null {
  const override = opts.env?.ORBITX_PLUGIN_DIR;
  if (override) return resolve(override);
  if (!opts.sidecar) return null;
  const dir = resolve(dirname(fileURLToPath(opts.mainUrl)), '..', '..');
  const same = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (!same(dirname(dir), resolve(opts.configDir, 'plugins'))) return null;
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8')) as { name?: unknown };
    return manifest.name === 'orbitx' ? dir : null;
  } catch {
    return null;
  }
}

type Wanted = Record<AgentRuleId, boolean>;

export class AgentRules {
  private lastError: string | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly pluginDir: string | null,
    private readonly log?: Logger,
    /** What Antigravity reports for this plugin's rules; null when it can't be asked. */
    private readonly host?: () => Promise<HostRuleView[] | null>,
  ) {}

  get supported(): boolean {
    return this.pluginDir !== null;
  }

  get rulesDir(): string | null {
    return this.pluginDir ? join(this.pluginDir, 'rules') : null;
  }

  private path(id: AgentRuleId): string {
    return join(this.rulesDir!, AGENT_RULE_FILES[id]);
  }

  /**
   * Writes the rules that are on and removes ZeroG's own files for those that are off.
   * A file of the same name that ZeroG did not write is left alone and reported.
   * Calls run one after another.
   */
  sync(wanted: Wanted): Promise<void> {
    const next = this.chain.catch(() => {}).then(() => this.syncOnce(wanted));
    this.chain = next;
    return next;
  }

  private async syncOnce(wanted: Wanted): Promise<void> {
    if (!this.rulesDir) return;
    const errors: string[] = [];
    for (const id of AGENT_RULES) {
      const path = this.path(id);
      const current = await readFile(path, 'utf8').catch(() => null);
      try {
        if (wanted[id]) {
          if (current !== null && !isOwnRule(current, id)) continue; // someone else's file: never overwritten
          const text = agentRuleText(id);
          if (current !== text) {
            await writeFileAtomic(path, text);
            this.log?.info('agent-rules', `${AGENT_RULE_FILES[id]} written`);
          }
        } else if (current !== null && isOwnRule(current, id)) {
          await rm(path, { force: true });
          this.log?.info('agent-rules', `${AGENT_RULE_FILES[id]} removed`);
        }
      } catch (error) {
        errors.push(`${AGENT_RULE_FILES[id]}: ${(error as Error).message}`);
      }
    }
    // The rules folder exists only for ZeroG's rules; an empty one goes again.
    const left = await readdir(this.rulesDir).catch(() => null);
    if (left && left.length === 0) await rmdir(this.rulesDir).catch(() => {});
    this.lastError = errors.length ? errors.join('; ') : null;
    if (this.lastError) this.log?.warn('agent-rules', this.lastError);
  }

  async info(wanted: Wanted): Promise<AgentRulesInfo> {
    if (!this.rulesDir) return { supported: false, reason: 'not_installed', rules: AGENT_RULES.map((id) => this.blank(id, wanted[id])) };
    await this.chain.catch(() => {});
    const host = this.host ? await this.host().catch(() => null) : null;
    const rules: AgentRuleState[] = [];
    for (const id of AGENT_RULES) {
      const path = this.path(id);
      const content = await readFile(path, 'utf8').catch(() => null);
      const own = content !== null && isOwnRule(content, id);
      const seen = host?.find((r) => basename(r.path).toLowerCase() === AGENT_RULE_FILES[id]);
      const size = content !== null ? (await stat(path).catch(() => null))?.size : undefined;
      rules.push({
        ...this.blank(id, wanted[id]),
        written: own,
        conflict: content !== null && !own,
        edited: own && content !== agentRuleText(id),
        ...(size !== undefined ? { bytes: size } : {}),
        loaded: host === null ? null : !!seen,
        ...(seen?.trigger ? { trigger: seen.trigger } : {}),
      });
    }
    return { supported: true, dir: this.rulesDir, rules, ...(this.lastError ? { error: this.lastError } : {}), hostChecked: host !== null };
  }

  private blank(id: AgentRuleId, enabled: boolean): AgentRuleState {
    return { id, file: AGENT_RULE_FILES[id], enabled, written: false, conflict: false, edited: false, loaded: null, tokens: agentRuleTokens(id), text: agentRuleText(id) };
  }
}

/** The rules each setting asks for. */
export const wantedRules = (s: { agentRuleProgress: boolean; agentRuleEfficientIO: boolean }): Wanted => ({ progressUpdates: s.agentRuleProgress, efficientIO: s.agentRuleEfficientIO });

export function registerAgentRuleRoutes(
  routes: Map<string, Handler>,
  deps: { rules: AgentRules; settings: () => { agentRuleProgress: boolean; agentRuleEfficientIO: boolean }; reveal?: (path: string) => Promise<'ok' | 'missing'> },
): void {
  routes.set('GET /api/agent-rules', async () => json(await deps.rules.info(wantedRules(deps.settings()))));
  // Shows the rules folder (or the plugin folder while there is no rule yet).
  routes.set('POST /api/agent-rules/reveal', async () => {
    const dir = deps.rules.rulesDir;
    if (!dir) throw new HttpError(409, 'Only the copy installed in Antigravity has a rules folder', 'not_installed');
    const show = deps.reveal ?? revealInFolder;
    const result = (await show(dir)) === 'ok' ? 'ok' : await show(dirname(dir));
    return json({ result });
  });
}
