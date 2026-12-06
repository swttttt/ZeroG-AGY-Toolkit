import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pluginRulesFrom } from '../src/host/adapter';
import { AGENT_RULE_FILES, AgentRules, agentRuleText, agentRuleTokens, isOwnRule, registerAgentRuleRoutes, resolvePluginDir, wantedRules } from '../src/server/agent-rules';
import type { Handler } from '../src/server/http';
import { DEFAULT_SETTINGS, SettingsSchema } from '../src/server/store/settings';
import type { AgentRulesInfo, HostRuleView } from '../src/shared/api';

const quiet = { info() {}, warn() {}, error() {}, debug() {}, recent: () => [] } as never;
const both = { progressUpdates: true, efficientIO: true };
const none = { progressUpdates: false, efficientIO: false };
let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'zerog-rules-'));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('agent rules: the files', () => {
  it('are always-on Antigravity rules that carry ZeroG’s mark and stay small', () => {
    for (const id of ['progressUpdates', 'efficientIO'] as const) {
      const text = agentRuleText(id);
      expect(text).toMatch(/^---\ntrigger: always_on\ndescription: ZeroG · .+\nzerog: [a-z-]+\n---\n\n# /);
      expect(isOwnRule(text, id)).toBe(true);
      expect(Buffer.byteLength(text)).toBeLessThan(2000); // Antigravity caps a rule at 24 KB; these cost every turn
      expect(agentRuleTokens(id)).toBeGreaterThan(50);
      expect(agentRuleTokens(id)).toBeLessThan(300);
    }
    expect(isOwnRule(agentRuleText('progressUpdates'), 'efficientIO')).toBe(false);
    expect(isOwnRule('# my own rule\n', 'efficientIO')).toBe(false);
    expect(isOwnRule('\uFEFF---\r\ntrigger: always_on\r\nzerog: efficient-io\r\n---\r\nx', 'efficientIO')).toBe(true);
  });

  it('never ask to skip Antigravity’s approvals', () => {
    expect(agentRuleText('progressUpdates')).toMatch(/never replace, skip or pre-empt any approval/);
    for (const id of ['progressUpdates', 'efficientIO'] as const) expect(agentRuleText(id)).not.toMatch(/auto-?approve|without (asking|approval)/i);
  });
});

describe('agent rules: where they go', () => {
  it('only the installed sidecar under ~/.gemini/config/plugins with ZeroG’s plugin.json qualifies', async () => {
    const config = join(root, 'config');
    const plugin = join(config, 'plugins', 'orbitx');
    await mkdir(join(plugin, 'sidecars', 'hub'), { recursive: true });
    await writeFile(join(plugin, 'plugin.json'), JSON.stringify({ name: 'orbitx' }));
    const mainUrl = pathToFileURL(join(plugin, 'sidecars', 'hub', 'main.mjs')).href;
    expect(resolvePluginDir({ mainUrl, configDir: config, sidecar: true })).toBe(plugin);
    expect(resolvePluginDir({ mainUrl, configDir: config, sidecar: false })).toBeNull();
    // A build somewhere else (the dev server, a release folder) never qualifies.
    const elsewhere = pathToFileURL(join(root, 'repo', 'dist', 'orbitx', 'sidecars', 'hub', 'main.mjs')).href;
    expect(resolvePluginDir({ mainUrl: elsewhere, configDir: config, sidecar: true })).toBeNull();
    await writeFile(join(plugin, 'plugin.json'), JSON.stringify({ name: 'someone-else' }));
    expect(resolvePluginDir({ mainUrl, configDir: config, sidecar: true })).toBeNull();
    expect(resolvePluginDir({ mainUrl, configDir: config, sidecar: false, env: { ORBITX_PLUGIN_DIR: plugin } })).toBe(plugin);
  });
});

describe('agent rules: sync', () => {
  it('writes the rules that are on, removes its own when off, and drops an empty rules folder', async () => {
    const plugin = join(root, 'p1');
    const rules = new AgentRules(plugin, quiet);
    await rules.sync(both);
    expect((await readdir(join(plugin, 'rules'))).sort()).toEqual([AGENT_RULE_FILES.efficientIO, AGENT_RULE_FILES.progressUpdates].sort());
    expect(await readFile(join(plugin, 'rules', AGENT_RULE_FILES.progressUpdates), 'utf8')).toBe(agentRuleText('progressUpdates'));
    await rules.sync({ progressUpdates: true, efficientIO: false });
    expect(await readdir(join(plugin, 'rules'))).toEqual([AGENT_RULE_FILES.progressUpdates]);
    await rules.sync(none);
    await expect(readdir(join(plugin, 'rules'))).rejects.toThrow();
  });

  it('leaves a file it did not write alone, and reports it', async () => {
    const plugin = join(root, 'p2');
    await mkdir(join(plugin, 'rules'), { recursive: true });
    const theirs = '---\ntrigger: always_on\n---\n\n# Someone else’s rule\n';
    await writeFile(join(plugin, 'rules', AGENT_RULE_FILES.efficientIO), theirs);
    await writeFile(join(plugin, 'rules', 'notes.md'), 'not ours');
    const rules = new AgentRules(plugin, quiet);
    await rules.sync(both);
    expect(await readFile(join(plugin, 'rules', AGENT_RULE_FILES.efficientIO), 'utf8')).toBe(theirs);
    await rules.sync(none);
    expect(await readFile(join(plugin, 'rules', AGENT_RULE_FILES.efficientIO), 'utf8')).toBe(theirs);
    expect((await readdir(join(plugin, 'rules'))).sort()).toEqual([AGENT_RULE_FILES.efficientIO, 'notes.md'].sort());
    const info = await rules.info(both);
    const io = info.rules.find((r) => r.id === 'efficientIO')!;
    expect(io).toMatchObject({ conflict: true, written: false, enabled: true });
  });

  it('restores its own file when it was edited, and says so until then', async () => {
    const plugin = join(root, 'p3');
    const rules = new AgentRules(plugin, quiet);
    await rules.sync(both);
    const path = join(plugin, 'rules', AGENT_RULE_FILES.progressUpdates);
    await writeFile(path, agentRuleText('progressUpdates') + '\nExtra line.\n');
    expect((await rules.info(both)).rules.find((r) => r.id === 'progressUpdates')).toMatchObject({ written: true, edited: true });
    await rules.sync(both);
    expect(await readFile(path, 'utf8')).toBe(agentRuleText('progressUpdates'));
    expect((await rules.info(both)).rules.find((r) => r.id === 'progressUpdates')).toMatchObject({ edited: false });
  });

  it('reports what Antigravity lists for the plugin, or null when it cannot be asked', async () => {
    const plugin = join(root, 'p4');
    let listed: HostRuleView[] | null = [];
    const rules = new AgentRules(plugin, quiet, async () => listed);
    await rules.sync({ progressUpdates: true, efficientIO: false });
    let info = await rules.info({ progressUpdates: true, efficientIO: false });
    expect(info).toMatchObject({ supported: true, hostChecked: true, dir: join(plugin, 'rules') });
    expect(info.rules.find((r) => r.id === 'progressUpdates')).toMatchObject({ written: true, loaded: false });
    listed = [{ path: join(plugin, 'rules', AGENT_RULE_FILES.progressUpdates), trigger: 'always_on' }];
    info = await rules.info({ progressUpdates: true, efficientIO: false });
    expect(info.rules.find((r) => r.id === 'progressUpdates')).toMatchObject({ loaded: true, trigger: 'always_on' });
    expect(info.rules.find((r) => r.id === 'efficientIO')).toMatchObject({ loaded: false, written: false, enabled: false });
    listed = null;
    info = await rules.info({ progressUpdates: true, efficientIO: false });
    expect(info.hostChecked).toBe(false);
    expect(info.rules.every((r) => r.loaded === null)).toBe(true);
    const failing = new AgentRules(plugin, quiet, async () => {
      throw new Error('language server down');
    });
    expect((await failing.info(both)).rules.every((r) => r.loaded === null)).toBe(true);
  });

  it('does nothing without an installed plugin folder', async () => {
    const rules = new AgentRules(null, quiet);
    await rules.sync(both);
    const info = await rules.info(both);
    expect(info).toMatchObject({ supported: false, reason: 'not_installed' });
    expect(info.rules.map((r) => [r.id, r.enabled, r.written])).toEqual([
      ['progressUpdates', true, false],
      ['efficientIO', true, false],
    ]);
  });

  it('runs overlapping syncs one after another, ending in the last state asked for', async () => {
    const plugin = join(root, 'p5');
    const rules = new AgentRules(plugin, quiet);
    await Promise.all([rules.sync(both), rules.sync(none), rules.sync({ progressUpdates: false, efficientIO: true })]);
    expect(await readdir(join(plugin, 'rules'))).toEqual([AGENT_RULE_FILES.efficientIO]);
  });
});

describe('agent rules: settings, routes and the host reply', () => {
  it('are off by default and map to the two settings', () => {
    expect(DEFAULT_SETTINGS.agentRuleProgress).toBe(false);
    expect(DEFAULT_SETTINGS.agentRuleEfficientIO).toBe(false);
    expect(SettingsSchema.parse({ agentRuleProgress: true }).agentRuleProgress).toBe(true);
    expect(wantedRules({ agentRuleProgress: true, agentRuleEfficientIO: false })).toEqual({ progressUpdates: true, efficientIO: false });
  });

  it('GET lists the rules; reveal shows the folder, and refuses without an installed copy', async () => {
    const plugin = join(root, 'p6');
    const shown: string[] = [];
    const routes = new Map<string, Handler>();
    const rules = new AgentRules(plugin, quiet);
    registerAgentRuleRoutes(routes, { rules, settings: () => ({ agentRuleProgress: true, agentRuleEfficientIO: false }), reveal: async (p) => (shown.push(p), p.endsWith('rules') ? 'missing' : 'ok') });
    const call = (key: string) => routes.get(key)!({ url: new URL(`http://x${key.split(' ')[1]}`), method: key.split(' ')[0], body: async () => ({}) } as never) as Promise<{ data: unknown }>;
    const list = (await call('GET /api/agent-rules')).data as AgentRulesInfo;
    expect(list.rules.map((r) => [r.id, r.enabled])).toEqual([
      ['progressUpdates', true],
      ['efficientIO', false],
    ]);
    expect((await call('POST /api/agent-rules/reveal')).data).toEqual({ result: 'ok' });
    expect(shown).toEqual([join(plugin, 'rules'), plugin]);

    const none2 = new Map<string, Handler>();
    registerAgentRuleRoutes(none2, { rules: new AgentRules(null), settings: () => DEFAULT_SETTINGS });
    await expect(none2.get('POST /api/agent-rules/reveal')!({ url: new URL('http://x/api/agent-rules/reveal'), method: 'POST', body: async () => ({}) } as never)).rejects.toMatchObject({ status: 409 });
  });

  it('reads one plugin’s rules from GetAllPlugins', () => {
    const res = {
      plugins: [
        { name: 'swarm', path: 'file:///c:/x/swarm' },
        {
          name: 'orbitx',
          path: 'file:///C:/Users/u/.gemini/config/plugins/orbitx',
          rules: [
            { memoryId: 'C:/Users/u/.gemini/config/plugins/orbitx/rules/zerog-progress-updates.md', scope: { projectScope: { absoluteFilePath: 'file:///C:/Users/u/.gemini/config/plugins/orbitx/rules/zerog-progress-updates.md', trigger: 'CORTEX_MEMORY_TRIGGER_ALWAYS_ON' } } },
            { memoryId: 'C:/Users/u/.gemini/config/plugins/orbitx/rules/other.md' },
            {},
          ],
        },
      ],
    };
    expect(pluginRulesFrom(res, 'orbitx')).toEqual([
      { path: 'C:/Users/u/.gemini/config/plugins/orbitx/rules/zerog-progress-updates.md', trigger: 'always_on' },
      { path: 'C:/Users/u/.gemini/config/plugins/orbitx/rules/other.md' },
    ]);
    expect(pluginRulesFrom(res, 'swarm')).toEqual([]);
    expect(pluginRulesFrom(res, 'missing')).toBeNull();
    expect(pluginRulesFrom({}, 'orbitx')).toBeNull();
  });
});
