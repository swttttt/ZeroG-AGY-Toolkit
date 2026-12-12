import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compactStep } from '../src/agents/steps';
import { buildContextReport } from '../src/core/context';
import { extractItems, extractTurns } from '../src/core/session-extract';
import { HostAdapter } from '../src/host/adapter';
import { HOST_ENUM_VALUES, HOST_ENUMS, HOST_REQUEST_VALUES, HOST_RPC, type HostEnumKind } from '../src/host/contract';
import { FIXTURE_SCHEMAS, pick, Redactor } from '../src/host/record';
import { compareVersions, scanUi, SCAN_KIND, type ScanBaseline } from '../src/host/scan';
import { GeneratorMetadataResponse, type RawStep, StepsResponse, UserStatusResponse } from '../src/host/schemas';
import { createLogger } from '../src/server/logger';
import { HOST_ANCHORS, HOST_THEME_VARS, VERIFIED_HOST_VERSIONS } from '../src/shared/host-anchors';
import { normaliseGenerations } from '../src/telemetry/generations';
import { parseTranscript } from '../src/telemetry/transcript';

/*
 * Replays what each recorded Antigravity version answered (tests/fixtures/agy/
 * <version>/, written by `pnpm compat:scan --save`) through the code that reads
 * it. A version whose answers no longer parse, or parse into nothing, fails
 * here instead of in someone's window.
 */

const ROOT = join(__dirname, 'fixtures', 'agy');
const VERSIONS = existsSync(ROOT) ? readdirSync(ROOT).filter((v) => existsSync(join(ROOT, v, 'scan.json'))).sort(compareVersions) : [];
const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {} });
const PATHS = { appDataDir: '/none', configDir: '/none', dataDir: '/none' };

const rpcDir = (v: string) => join(ROOT, v, 'rpc');
const answers = (v: string): Map<string, unknown> => {
  const out = new Map<string, unknown>();
  if (!existsSync(rpcDir(v))) return out;
  for (const f of readdirSync(rpcDir(v)).filter((n) => n.endsWith('.json'))) out.set(f.slice(0, -5), JSON.parse(readFileSync(join(rpcDir(v), f), 'utf8')));
  return out;
};

/** A language server that answers from the recorded files and knows no other method. */
function replay(recorded: Map<string, unknown>): typeof fetch {
  return (async (url: string | URL) => {
    const method = String(url).split('/').at(-1)!;
    return recorded.has(method) ? new Response(JSON.stringify(recorded.get(method))) : new Response('not found', { status: 404 });
  }) as typeof fetch;
}

const adapterFor = (recorded: Map<string, unknown>) =>
  new HostAdapter(PATHS, quiet, { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5', ANTIGRAVITY_CSRF_TOKEN: 'token-123' }, replay(recorded));

describe('recorded Antigravity versions', () => {
  it('has a baseline for every version checked by hand', () => {
    for (const v of VERIFIED_HOST_VERSIONS) expect(VERSIONS, `tests/fixtures/agy/${v}/scan.json`).toContain(v);
  });

  describe.each(VERSIONS)('Antigravity %s', (version) => {
    const recorded = answers(version);
    const baseline = JSON.parse(readFileSync(join(ROOT, version, 'scan.json'), 'utf8')) as ScanBaseline;
    const newest = version === VERSIONS.at(-1);

    it('has a baseline for this version', () => {
      expect(baseline.kind).toBe(SCAN_KIND);
      expect(baseline.version).toBe(version);
    });

    // An older baseline may predate a contract item added since; the newest must have them all.
    it.runIf(newest)('has everything the contract names, in the newest baseline', () => {
      if (baseline.anchors) {
        for (const a of HOST_ANCHORS) expect(baseline.anchors[a.id], `window part ${a.id}`).toBe(true);
        for (const g of scanUi('', version).guards) expect(baseline.guards?.[g.selector], `translation guard ${g.selector}`).toBe(true);
        for (const name of HOST_THEME_VARS) expect(baseline.themeVars?.[name], `theme variable ${name}`).toBe(true);
      }
      if (baseline.rpc) {
        for (const m of HOST_RPC) expect(baseline.rpc[m.method], `method ${m.method}`).toBe(true);
        for (const v of HOST_REQUEST_VALUES) expect(baseline.requestValues?.[v], `request value ${v}`).toBe(true);
        for (const [kind, values] of Object.entries(HOST_ENUM_VALUES) as [HostEnumKind, string[]][]) {
          for (const v of values) expect(baseline.enums?.[kind], `${HOST_ENUMS[kind]}${v}`).toContain(v);
        }
      }
    });

    it.runIf(recorded.size > 0)('records only answers ZeroG asks for, and they parse', () => {
      for (const [method, data] of recorded) {
        expect(Object.keys(FIXTURE_SCHEMAS), `${method}.json`).toContain(method);
        const parsed = FIXTURE_SCHEMAS[method as keyof typeof FIXTURE_SCHEMAS].safeParse(data);
        expect(parsed.success, `${method}: ${parsed.error?.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`).toBe(true);
      }
    });

    it.runIf(recorded.size > 0)('reads the account, its quota and the models', async () => {
      const host = adapterFor(recorded);
      if (recorded.has('GetUserStatus')) expect(await host.account()).toMatchObject({ email: expect.any(String) });
      if (recorded.has('GetAuthStatus')) expect(await host.authStatus()).toMatchObject({ valid: expect.any(Boolean) });
      if (recorded.has('RetrieveUserQuotaSummary')) {
        const groups = await host.quota();
        expect(groups.length).toBeGreaterThan(0);
        expect(groups.flatMap((g) => g.buckets).length).toBeGreaterThan(0);
      }
      if (recorded.has('GetAvailableModels')) {
        const models = await host.models();
        expect(models.length).toBeGreaterThan(0);
        expect(models.some((m) => (m.maxContextTokens ?? 0) > 0)).toBe(true);
      }
    });

    it.runIf(recorded.size > 0)('reads conversations, sidecars, MCP servers, plugins and background tasks', async () => {
      const host = adapterFor(recorded);
      if (recorded.has('SearchConversations')) {
        const sessions = await host.sessions();
        expect(sessions.length).toBeGreaterThan(0);
        expect(sessions.every((s) => s.id && s.status)).toBe(true);
      }
      if (recorded.has('GetAllCascadeTrajectories')) {
        const loaded = Object.keys((recorded.get('GetAllCascadeTrajectories') as { trajectorySummaries?: object }).trajectorySummaries ?? {});
        const sessions = await host.sessions();
        for (const id of loaded) expect(sessions.find((s) => s.id === id)?.status, id).not.toBe('UNKNOWN');
      }
      if (recorded.has('GetSidecars')) for (const s of await host.sidecars()) expect(s.status).not.toBe('UNKNOWN');
      if (recorded.has('GetMcpServerStates')) expect(await host.mcpServers()).toMatchObject({ servers: expect.any(Array) });
      if (recorded.has('GetAllPlugins')) {
        const rules = await host.pluginRules('zerog');
        if (rules) expect(rules.every((r) => r.path)).toBe(true);
      }
      if (recorded.has('ListBackgroundTasks')) expect(Array.isArray(await host.backgroundTasks())).toBe(true);
    });

    it.runIf(recorded.has('GetCascadeTrajectorySteps'))('reads a conversation’s steps', () => {
      const steps = StepsResponse.parse(recorded.get('GetCascadeTrajectorySteps')).steps ?? [];
      expect(steps.length).toBeGreaterThan(0);
      const compact = steps.map((s, i) => compactStep(s, i));
      expect(compact.every((s) => s.type !== 'UNKNOWN')).toBe(true);
      // An unknown status falls through to "pending": only a status that says so may end up there.
      expect(compact.filter((s) => s.state === 'pending').map((s) => steps[s.index]!.status).filter((st) => !/PENDING|QUEUED|UNSPECIFIED/.test(st ?? ''))).toEqual([]);
      expect(compact.some((s) => s.type === 'USER_INPUT')).toBe(true);
      expect(compact.some((s) => s.model)).toBe(true);
      expect(extractTurns(steps as RawStep[]).length).toBeGreaterThan(0);
      expect(extractItems(steps as RawStep[]).some((i) => i.k === 'message')).toBe(true);
    });

    it.runIf(recorded.has('GetCascadeTrajectoryGeneratorMetadata'))('reads token use and the context window', () => {
      const metadata = GeneratorMetadataResponse.parse(recorded.get('GetCascadeTrajectoryGeneratorMetadata'));
      const generations = normaliseGenerations('s1', metadata, new Map());
      expect(generations.length).toBeGreaterThan(0);
      expect(generations.every((g) => g.input + g.cacheRead > 0 && g.contextMax > 0)).toBe(true);
      // What the Token figure rests on (src/telemetry/generations.ts): output already holds the thinking
      // (output = thinking + response), and input leaves cache reads out, so input + cache reads is the
      // prompt, near the context window's estimate (which counts tools and the system prompt its own way).
      // Were cache reads inside input, a call that mostly reads the cache would come out near twice the estimate.
      for (const cm of (metadata.generatorMetadata ?? []).flatMap((g) => (g.chatModel?.usage ? [g.chatModel] : []))) {
        const u = cm.usage!;
        if (u.thinkingOutputTokens || u.responseOutputTokens) expect(u.outputTokens, 'output = thinking + response').toBe(u.thinkingOutputTokens + u.responseOutputTokens);
        const estimate = cm.chatStartMetadata?.contextWindowMetadata?.estimatedTokensUsed ?? 0;
        if (estimate) expect((u.inputTokens + u.cacheReadTokens) / estimate, 'input + cache reads ≈ the context estimate').toSatisfy((r: number) => r > 0.6 && r < 1.2);
      }
      // Timings come as duration strings ("6.8s"); a format change would leave every speed blank.
      const raw = (recorded.get('GetCascadeTrajectoryGeneratorMetadata') as { generatorMetadata?: { chatModel?: { usage?: unknown; timeToFirstToken?: unknown } }[] }).generatorMetadata ?? [];
      const timed = raw.filter((g) => g.chatModel?.usage && g.chatModel.timeToFirstToken !== undefined).length;
      expect(generations.filter((g) => g.ttftMs !== undefined && g.streamMs !== undefined).length).toBe(timed);
      const session = { id: 's1', title: '', status: 'IDLE', running: false, stepCount: 1, workspaces: [] };
      const report = buildContextReport(session, metadata, new Map());
      expect(report).not.toBeNull();
      expect(report!.utilization).toBeGreaterThan(0);
    });

    it.runIf(existsSync(join(ROOT, version, 'transcript.jsonl')))('reads a transcript', () => {
      const stats = parseTranscript(readFileSync(join(ROOT, version, 'transcript.jsonl'), 'utf8'));
      expect(stats.steps).toBeGreaterThan(0);
      expect(stats.userInputs).toBeGreaterThan(0);
      expect(stats.stepTimes.size).toBe(stats.steps);
    });

    // The answers and the binary scan were taken from the same build: a value in one and not the other means the scan misread an enum family.
    it.runIf(recorded.size > 0 && Boolean(baseline.enums))('sent only enum values its binary lists', () => {
      const families = (Object.entries(HOST_ENUMS) as [HostEnumKind, string][]).sort((a, b) => b[1].length - a[1].length);
      const sent = new Set<string>();
      const walk = (v: unknown): void => {
        if (typeof v === 'string') sent.add(v);
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') Object.values(v).forEach(walk);
      };
      recorded.forEach(walk);
      for (const s of sent) {
        const family = families.find(([, prefix]) => s.startsWith(prefix) && /^[A-Z0-9_]+$/.test(s));
        if (family) expect(baseline.enums![family[0]], s).toContain(s.slice(family[1].length));
      }
    });
  });
});

describe('fixture recorder', () => {
  it('keeps what a schema reads and drops the rest', () => {
    const raw = { userStatus: { name: 'A', email: 'a@b.c', experimentFlags: { secret: true }, planStatus: { planInfo: { planName: 'Pro', other: 1 } } } };
    const kept = pick(UserStatusResponse, raw) as { userStatus: Record<string, unknown> };
    expect(kept.userStatus).not.toHaveProperty('experimentFlags');
    expect(kept.userStatus).toMatchObject({ name: 'A', email: 'a@b.c' });
    expect(UserStatusResponse.safeParse(kept).success).toBe(true);
  });

  it('replaces everything personal and keeps the shape', () => {
    const r = new Redactor();
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const out = r.value({
      email: 'someone@example.com',
      title: 'TOKEN_TYPE_LIKE_TITLE but private',
      status: 'CORTEX_STEP_STATUS_DONE',
      createdAt: '2026-12-06T16:27:27Z',
      inputTokens: '10702',
      sessionID: '605139759151099772',
      cascadeId: id,
      again: id.toUpperCase(),
      uri: 'file:///C:/Users/someone/project/a.ts',
      sameUri: 'file:///C:/Users/someone/project/a.ts',
      text: 'what the user wrote',
      groups: [{ name: '12: USER_INPUT' }, { name: 'a private group name' }],
      toolCall: { name: 'run_command', argumentsJson: '{"CommandLine":"rm -rf /home/someone"}' },
      plugin: { name: 'zerog' },
      notATool: { name: 'run_command' },
      models: { 'gemini-secret-codename': { maxTokens: 1000 } },
      data: 'data:image/png;base64,abcdef',
    }) as Record<string, unknown>;
    expect(out).toMatchObject({
      email: 'redacted',
      title: 'redacted',
      status: 'CORTEX_STEP_STATUS_DONE',
      createdAt: '2026-12-06T16:27:27Z',
      inputTokens: '10702',
      sessionID: '0',
      cascadeId: '00000000-0000-4000-8000-000000000001',
      again: '00000000-0000-4000-8000-000000000001',
      uri: 'file:///workspace/p1',
      sameUri: 'file:///workspace/p1',
      text: 'redacted',
      groups: [{ name: '12: USER_INPUT' }, { name: 'redacted' }],
      toolCall: { name: 'run_command', argumentsJson: '{"CommandLine":"redacted"}' },
      plugin: { name: 'zerog' },
      notATool: { name: 'redacted' },
      models: { k1: { maxTokens: 1000 } },
      data: 'data:image/png;base64,AAAA',
    });
    expect(JSON.stringify(out)).not.toMatch(/someone|codename|private|user wrote|605139759151099772/);
  });

  it('does not mistake all-caps names and messages for enums, or model IDs for field names', () => {
    const r = new Redactor();
    expect(r.value({ title: 'MY_PROJECT', name: 'ALICE', text: '12345', content: 'DONE', type: 'USER_INPUT', models: { secret_model: {} }, mendelExperimentIds: [12345] })).toEqual({
      title: 'redacted', name: 'redacted', text: 'redacted', content: 'redacted', type: 'USER_INPUT', models: { k1: {} },
    });
  });

  it('left nothing personal in the recorded fixtures', () => {
    for (const v of VERSIONS) {
      const files = [join(ROOT, v, 'transcript.jsonl'), ...(existsSync(rpcDir(v)) ? readdirSync(rpcDir(v)).map((f) => join(rpcDir(v), f)) : [])].filter(existsSync);
      for (const f of files) {
        const text = readFileSync(f, 'utf8');
        expect(text, f).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
        expect(text, f).not.toMatch(/[A-Za-z]:[\\/]{1,2}(Users|Documents)|\/(home|Users)\/[a-z]/i);
        expect(text, f).not.toMatch(/"(name|title|summary|snippet|content|userResponse|planName)": "(?!redacted"|zerog"|\d+: [A-Z_]+"|[a-z_]+")[^"]+"/);
      }
    }
  });
});
