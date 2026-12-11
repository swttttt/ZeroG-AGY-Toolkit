import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseAnnotations, readAnnotations, unquote } from '../src/host/annotations';
import type { RawStep } from '../src/host/schemas';
import { CAPS, codeSpan, conversationMarkdown, excerpt, exportSteps, extractItems, extractTurns, fold, matchTerms, plain, settledSteps } from '../src/core/session-extract';
import { SessionIndex } from '../src/server/store/session-index';
import { MAX_TAGS_PER_SESSION, SessionMeta, cleanTag } from '../src/server/store/session-meta';
import { ActionLog } from '../src/server/store/actions';
import { createLogger } from '../src/server/logger';
import type { HttpError } from '../src/server/http';
import { createRoutes, type RouteDeps } from '../src/server/routes';
import type { HostAdapter } from '../src/host/adapter';
import { RpcError } from '../src/host/ls-client';
import { SESSION_ID, session } from './helpers';

const BS = String.fromCharCode(92);
/** A text-proto string literal with every byte of `text` written as an octal escape. */
const octal = (text: string) => [...new TextEncoder().encode(text)].map((b) => `${BS}${b.toString(8).padStart(3, '0')}`).join('');

const t0 = Date.parse('2026-12-05T10:00:00.000Z');
const at = (sec: number) => new Date(t0 + sec * 1000).toISOString();
const meta = (sec: number, extra: Record<string, unknown> = {}) => ({ createdAt: at(sec), completedAt: at(sec + 1), ...extra });

const user = (sec: number, text: string): RawStep => ({ type: 'CORTEX_STEP_TYPE_USER_INPUT', status: 'CORTEX_STEP_STATUS_DONE', metadata: meta(sec), userInput: { userResponse: text } }) as RawStep;
const reply = (sec: number, text: string, status = 'CORTEX_STEP_STATUS_DONE'): RawStep => ({ type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status, metadata: meta(sec), plannerResponse: { response: text } }) as RawStep;
const command = (sec: number, line: string): RawStep =>
  ({ type: 'CORTEX_STEP_TYPE_RUN_COMMAND', status: 'CORTEX_STEP_STATUS_DONE', metadata: meta(sec, { toolCall: { name: 'run_command', argumentsJson: JSON.stringify({ CommandLine: line }) } }), runCommand: { commandLine: line, exitCode: 0 } }) as RawStep;
const view = (sec: number, path: string): RawStep =>
  ({ type: 'CORTEX_STEP_TYPE_VIEW_FILE', status: 'CORTEX_STEP_STATUS_DONE', metadata: meta(sec, { toolCall: { name: 'view_file', argumentsJson: JSON.stringify({ AbsolutePath: path }) } }), viewFile: { absolutePathUri: `file:///${path.replace(/^\//, '')}` } }) as RawStep;
const edit = (sec: number, path: string, code: string): RawStep =>
  ({ type: 'CORTEX_STEP_TYPE_CODE_ACTION', status: 'CORTEX_STEP_STATUS_DONE', metadata: meta(sec, { toolCall: { name: 'write_to_file', argumentsJson: JSON.stringify({ TargetFile: path, CodeContent: code }) } }) }) as RawStep;

describe('annotation files', () => {
  it('decodes octal UTF-8 and C escapes', () => {
    expect(unquote(octal('日志分析'))).toBe('日志分析');
    expect(unquote(`a${BS}"b${BS}n${BS}${BS}c${BS}x41`)).toBe('a"b\n\\cA');
  });

  it('reads the top-level marks and ignores fields inside nested messages', () => {
    const text = [
      `title: "${octal('运行告警')}"`,
      'archived: true',
      'archival_status_timestamp: {',
      '  seconds: 1764900000',
      '  nanos: 5000000',
      '}',
      'starred: true',
      'tags: "alpha"',
      'tags: "beta"',
      'last_user_view_time {',
      '  seconds: 1764910000',
      '  nanos: 250000000',
      '}',
      'pinned: false',
      'cli_settings: { title: "not the title" starred: false }',
    ].join('\n');
    const a = parseAnnotations(text);
    expect(a).toMatchObject({ title: '运行告警', starred: true, pinned: false, archived: true, nativeTags: ['alpha', 'beta'] });
    expect(a.viewedAt).toBe(new Date(1764910000 * 1000 + 250).toISOString());
  });

  it('defaults to no marks and only reads valid conversation ids', async () => {
    expect(parseAnnotations('title: "x"')).toMatchObject({ starred: false, pinned: false, archived: false, nativeTags: [] });
    const dir = mkdtempSync(join(tmpdir(), 'zerog-annot-'));
    mkdirSync(join(dir, 'annotations'));
    writeFileSync(join(dir, 'annotations', `${SESSION_ID}.pbtxt`), 'starred: true\n');
    writeFileSync(join(dir, 'annotations', 'evil.pbtxt'), 'starred: true\n');
    const read = await readAnnotations(dir, [SESSION_ID, '../evil', 'evil', '99999999-2222-4333-8444-555555555555']);
    expect([...read.keys()]).toEqual([SESSION_ID]);
    expect(read.get(SESSION_ID)?.starred).toBe(true);
  });
});

describe('session extraction', () => {
  const steps: RawStep[] = [
    user(0, 'Why does `pnpm build` fail on Windows?'),
    view(2, '/work/app/package.json'),
    command(4, 'pnpm build --filter web'),
    view(6, '/work/app/package.json'),
    reply(8, '## Cause\nThe **path** is too long.\n```ts\nconst x = resolve(dir);\n```\nTry `pnpm -r build`.'),
    user(20, 'Fix it please'),
    edit(22, '/work/app/vite.config.ts', 'export default { build: { outDir: "dist" } };'),
    reply(30, 'Done.'),
  ];

  it('keeps messages, replies, commands, deduped paths and code', () => {
    const items = extractItems(steps);
    const kinds = items.map((i) => `${i.k}@${i.s}${i.x ? `:${i.x}` : ''}`);
    expect(kinds).toEqual(['message@0', 'path@1:read', 'command@2', 'reply@4', 'code@4:ts', 'message@5', 'path@6:edit', 'code@6:ts', 'reply@7']);
    expect(items.find((i) => i.k === 'path')!.t).toMatch(/package\.json$/);
    expect(items.find((i) => i.k === 'command')!.t).toBe('pnpm build --filter web');
    expect(items.every((i) => i.a)).toBe(true);
  });

  it('caps long text', () => {
    const items = extractItems([user(0, 'x'.repeat(CAPS.message + 500))]);
    expect(items[0]!.t.length).toBe(CAPS.message);
    expect(items[0]!.t.endsWith('…')).toBe(true);
  });

  it('groups steps into turns with tools and duration', () => {
    const turns = extractTurns(steps);
    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatchObject({ index: 0, step: 0, endStep: 4, steps: 4, durationMs: 9000 });
    expect(turns[0]!.tools).toMatchObject({ read: 2, command: 1 });
    expect(turns[0]!.reply).toBe('Cause The path is too long. Try pnpm -r build.');
    expect(turns[1]).toMatchObject({ index: 1, step: 5, endStep: 7, prompt: 'Fix it please', reply: 'Done.' });
    // Offsets carry through for an incremental pass.
    expect(extractTurns(steps.slice(5), 5, 1)[0]).toMatchObject({ index: 1, step: 5, endStep: 7 });
  });

  it('knows where unfinished steps begin', () => {
    expect(settledSteps(steps)).toBe(steps.length);
    expect(settledSteps([...steps, reply(40, '…', 'CORTEX_STEP_STATUS_RUNNING'), reply(41, 'x')])).toBe(steps.length);
  });

  it('matches every term and makes excerpts that start near the match', () => {
    expect(matchTerms('Run pnpm build now', ['build', 'pnpm'])).toEqual([
      [4, 8],
      [9, 14],
    ]);
    expect(matchTerms('Run pnpm', ['pnpm', 'yarn'])).toBeNull();
    const long = `${'a'.repeat(300)} needle ${'b'.repeat(300)}`;
    const ex = excerpt(long, [[301, 307]]);
    expect(ex.text.startsWith('…')).toBe(true);
    expect(ex.text.slice(ex.ranges[0]![0], ex.ranges[0]![1])).toBe('needle');
    expect(ex.ranges[0]![0]).toBeLessThan(30);
  });

  it('highlights the original characters when lowercasing changes the length', () => {
    // `İ` lowercases to two code units (i plus a combining dot); the rest keep their length,
    // astral letters (𐐀 → 𐐨) and the final sigma included.
    expect('İ'.toLowerCase()).toHaveLength(2);
    const text = 'İstanbul İzmir 𐐀 ΟΔΟΣ report';
    const shown = (query: string) => matchTerms(text, query.toLowerCase().split(' '))?.map(([a, b]) => text.slice(a, b));
    expect(shown('report')).toEqual(['report']);
    expect(shown('zmir')).toEqual(['zmir']);
    expect(shown('İzmir report')).toEqual(['İzmir', 'report']);
    expect(shown('𐐀 οδος')).toEqual(['𐐀', 'ΟΔΟΣ']);
    // A match that ends inside what one character became covers that whole character.
    expect(shown('i')).toEqual(['İ']);
    expect(shown('̇s')).toEqual(['İs']);
    expect(shown('yarn')).toBeUndefined();

    // Text that keeps its length is searched as before.
    expect(fold('already lower')).toEqual({ lower: 'already lower' });
    expect(fold('Mixed Case')).toEqual({ lower: 'mixed case' });
    expect(fold('İa').from).toEqual(new Uint32Array([0, 0, 1, 2]));

    // Should another character ever grow when lowercased, it is mapped back character by character.
    const own = String.prototype.toLowerCase;
    const lower = vi.spyOn(String.prototype, 'toLowerCase').mockImplementation(function (this: string) {
      return own.call(this).replace(/ß/g, 'ss');
    });
    try {
      const straße = 'İ Straße X';
      const folded = fold(straße);
      expect(folded.lower).toBe('i̇ strasse x');
      expect(matchTerms(straße, ['ss', 'x'], folded)?.map(([a, b]) => straße.slice(a, b))).toEqual(['ß', 'X']);
    } finally {
      lower.mockRestore();
    }
  });

  it('strips Markdown for previews', () => {
    expect(plain('# Title\n- **bold** and `code`\n> quote [link](http://x)')).toBe('Title\nbold and code\nquote link');
  });

  it('exports structure without file contents or command output', () => {
    const out = exportSteps(steps);
    expect(out[0]).toMatchObject({ step: 0, type: 'USER_INPUT', role: 'user', text: 'Why does `pnpm build` fail on Windows?' });
    expect(out[2]).toMatchObject({ tool: 'run_command', command: 'pnpm build --filter web', exitCode: 0 });
    expect(out[6]).toMatchObject({ tool: 'write_to_file', target: '/work/app/vite.config.ts' });
    expect(JSON.stringify(out)).not.toContain('outDir');
  });

  describe('export options', () => {
    const thought = { ...reply(8, 'Done.'), plannerResponse: { thinking: 'Check the **config** first.', thinkingDuration: '12.4s', response: 'Done.' } } as RawStep;
    const heredoc = command(10, `cat > a.txt <<EOF\n${'line\n'.repeat(30)}EOF`);
    const failed = { ...view(14, '/work/app/missing.ts'), status: 'CORTEX_STEP_STATUS_ERROR' } as RawStep;
    const list = [user(0, 'Fix the build'), view(2, '/work/app/package.json'), command(4, 'pnpm build'), thought, heredoc, command(12, 'echo `date`'), failed, edit(16, '/work/app/a.ts', 'SECRET_CONTENT'), user(20, 'Thanks'), reply(22, 'You are welcome.')];
    const head = { title: 'Build   fix', workspace: 'D:\\work\\app', createdAt: at(0) };

    it('keeps tool calls by default and the thinking only when asked for', () => {
      expect(exportSteps(list)[3]).not.toHaveProperty('thinking');
      expect(exportSteps(list, { thinking: true })[3]).toMatchObject({ role: 'agent', text: 'Done.', thinking: 'Check the **config** first.', thinkingMs: 12400 });
      // Without tool calls only the messages are left, with Antigravity's own step numbers.
      const lean = exportSteps(list, { tools: false, thinking: true });
      expect(lean.map((s) => s.step)).toEqual([0, 3, 8, 9]);
      expect(lean.some((s) => s.tool || s.command || s.target)).toBe(false);
    });

    it('writes Markdown in Antigravity\'s layout with the real title, one answer per turn and what each tool acted on', () => {
      const md = conversationMarkdown(head, list, { tools: true });
      const lines = md.split('\n');
      expect(lines[0]).toBe('# Build fix');
      expect(lines[2]).toMatch(/^_Antigravity · app · \d{4}-\d\d-\d\d \d\d:\d\d_$/);
      expect(md.match(/^### User Input$/gm)).toHaveLength(2);
      expect(md.match(/^### Planner Response$/gm)).toHaveLength(2);
      expect(md).toContain('### User Input\n\nFix the build\n\n### Planner Response\n\n- Read `/work/app/package.json`\n- Ran `pnpm build` · exit 0\n\nDone.\n\n- Ran · exit 0\n\n  ```\n  cat > a.txt <<EOF\n');
      // A long command is cut short; the JSON export keeps it whole.
      expect(md).toContain('  line\n  …\n  ```\n- Ran `` echo `date` `` · exit 0\n- Read `/work/app/missing.ts` · failed\n- Edited `/work/app/a.ts`\n');
      expect(md).not.toContain('SECRET_CONTENT');
      expect(md).not.toContain('**config**');
      expect(md.endsWith('You are welcome.\n')).toBe(true);
    });

    it('folds the thinking under its reply and can leave tool calls out', () => {
      const md = conversationMarkdown(head, list, { thinking: true, tools: false });
      expect(md).toContain('### Planner Response\n\n<details>\n<summary>Thinking · 12 s</summary>\n\nCheck the **config** first.\n\n</details>\n\nDone.\n\n### User Input');
      expect(md).not.toMatch(/^- (Ran|Read|Edited)/m);
    });

    it('says in words what Antigravity’s conversation tools did', () => {
      const tool = (name: string, args: object = {}): RawStep => ({ type: 'CORTEX_STEP_TYPE_GENERIC', status: 'CORTEX_STEP_STATUS_DONE', metadata: meta(0, { toolCall: { name, argumentsJson: JSON.stringify(args) } }) }) as RawStep;
      const md = conversationMarkdown(head, [tool('invoke_subagent', { Prompt: 'private brief' }), tool('send_message'), tool('mcp_github_search', { query: 'zerog' })], {});
      expect(md).toContain('- Started a subagent\n- Used `send_message`\n- Called `mcp_github_search` `zerog`');
      expect(md).not.toContain('private brief');
    });

    it('keeps backticks inside code spans and fences', () => {
      expect(codeSpan('a`b')).toBe('``a`b``');
      expect(codeSpan('`x`')).toBe('`` `x` ``');
      expect(codeSpan('one\n two')).toBe('`one two`');
      const md = conversationMarkdown(head, [command(0, 'printf "```"\necho done')], {});
      expect(md).toContain('  ````\n  printf "```"\n  echo done\n  ````');
    });
  });
});

describe('session index', () => {
  function setup() {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-index-'));
    const host = new Map<string, RawStep[]>();
    const calls: [string, number][] = [];
    const index = new SessionIndex(dir, async (id, offset) => {
      calls.push([id, offset]);
      return (host.get(id) ?? []).slice(offset);
    });
    return { dir, host, calls, index };
  }

  it('indexes, then re-reads only from the last turn', async () => {
    const { host, calls, index } = setup();
    host.set(SESSION_ID, [user(0, 'first question'), reply(1, 'answer one'), user(10, 'second question'), reply(11, 'answer two')]);
    await index.refresh([session({ stepCount: 4 })]);
    expect(calls).toEqual([[SESSION_ID, 0]]);
    expect(index.find('second', new Map()).hits.map((h) => h.kind)).toEqual(['message']);

    // Nothing changed: nothing is read.
    await index.refresh([session({ stepCount: 4 })]);
    expect(calls).toHaveLength(1);

    host.get(SESSION_ID)!.push(command(12, 'git status'), user(20, 'third'), reply(21, 'answer three'));
    await index.refresh([session({ stepCount: 7, modifiedAt: at(30) })]);
    expect(calls[1]).toEqual([SESSION_ID, 2]);
    const e = index.get(SESSION_ID)!;
    expect(e.turns.map((t) => [t.index, t.step])).toEqual([
      [0, 0],
      [1, 2],
      [2, 5],
    ]);
    expect(e.items.filter((i) => i.k === 'message').map((i) => i.t)).toEqual(['first question', 'second question', 'third']);
    expect(index.find('git status', new Map(), { kinds: ['command'] }).total).toBe(1);
    expect(index.find('git status', new Map(), { kinds: ['message'] }).total).toBe(0);
  });

  it('lowercases each text once, not on every search, and highlights the original characters', async () => {
    const { host, index } = setup();
    // Sixty characters that grow when lowercased ahead of the match: the excerpt starts after them.
    const text = `${'İ'.repeat(60)} needle in İzmir`;
    host.set(SESSION_ID, [user(0, text), reply(1, 'Plain reply about a needle')]);
    await index.refresh([session({ stepCount: 2 })]);
    const marked = (q: string) => index.find(q, new Map()).hits.map((h) => h.ranges.map(([a, b]) => h.text.slice(a, b)));
    expect(marked('needle İzmir')).toEqual([['needle', 'İzmir']]);
    expect(marked('NEEDLE')).toEqual([['needle'], ['needle']]);

    const lower = vi.spyOn(String.prototype, 'toLowerCase');
    try {
      index.find('needle', new Map());
      // Only the query itself.
      expect(lower).toHaveBeenCalledTimes(1);
    } finally {
      lower.mockRestore();
    }
  });

  it('starts over when a conversation got shorter and drops deleted ones', async () => {
    const { host, calls, index } = setup();
    const other = '99999999-2222-4333-8444-555555555555';
    host.set(SESSION_ID, [user(0, 'a'), reply(1, 'b'), user(2, 'c'), reply(3, 'd')]);
    host.set(other, [user(0, 'other conversation')]);
    await index.refresh([session({ stepCount: 4 }), session({ id: other, stepCount: 1 })]);
    host.set(SESSION_ID, [user(0, 'a'), reply(1, 'b')]);
    await index.refresh([session({ stepCount: 2, modifiedAt: at(50) })]);
    expect(calls.at(-1)).toEqual([SESSION_ID, 0]);
    expect(index.get(SESSION_ID)!.turns).toHaveLength(1);
    expect(index.get(other)).toBeUndefined();
  });

  it('keeps a running turn open and reads it again', async () => {
    const { host, calls, index } = setup();
    host.set(SESSION_ID, [user(0, 'go'), reply(1, 'working', 'CORTEX_STEP_STATUS_RUNNING')]);
    await index.refresh([session({ stepCount: 2, running: true })]);
    expect(index.get(SESSION_ID)!.settled).toBe(1);
    host.set(SESSION_ID, [user(0, 'go'), reply(1, 'finished')]);
    await index.refresh([session({ stepCount: 2, modifiedAt: at(5) })]);
    expect(calls.at(-1)).toEqual([SESSION_ID, 0]);
    expect(index.find('finished', new Map()).total).toBe(1);
    expect(index.find('working', new Map()).total).toBe(0);
  });

  it('survives a reload and clears its file', async () => {
    const { dir, host, index } = setup();
    host.set(SESSION_ID, [user(0, 'persist me')]);
    await index.refresh([session({ stepCount: 1 })]);
    await index.flush();
    const again = new SessionIndex(dir, async () => []);
    await again.load();
    expect(again.find('persist', new Map()).total).toBe(1);
    expect(again.status([session({ stepCount: 1 })], true)).toMatchObject({ indexed: 1, stale: 0, sessions: 1 });
    await again.clear();
    expect(existsSync(join(dir, 'session-index.json'))).toBe(false);
    expect(again.find('persist', new Map()).total).toBe(0);
  });
});

describe('session notes', () => {
  it('cleans tags and compares them case-insensitively', () => {
    expect(cleanTag('  Bug   fix ')).toBe('Bug fix');
    expect(cleanTag('')).toBeNull();
    expect(cleanTag('<b>')).toBeNull();
    expect(cleanTag('x'.repeat(33))).toBeNull();
    const m = new SessionMeta(mkdtempSync(join(tmpdir(), 'zerog-meta-')));
    m.editTags([SESSION_ID], ['Bug', 'bug', ' release '], []);
    expect(m.tags(SESSION_ID)).toEqual(['Bug', 'release']);
    m.editTags([SESSION_ID], [], ['BUG']);
    expect(m.tags(SESSION_ID)).toEqual(['release']);
    expect(() => m.editTags([SESSION_ID], Array.from({ length: MAX_TAGS_PER_SESSION }, (_, i) => `t${i}`), [])).toThrow(RangeError);
  });

  it('deleting a group only ungroups, and everything survives a reload', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-meta-'));
    const m = new SessionMeta(dir);
    const g = m.createGroup('Work', 3);
    m.setGroup([SESSION_ID], g.id);
    expect(() => m.setGroup([SESSION_ID], 'nope')).toThrow(RangeError);
    m.updateGroup(g.id, { name: 'Client work', color: 5 });
    m.recordFork(SESSION_ID, '99999999-2222-4333-8444-555555555555', 7);
    m.visit(SESSION_ID, new Date(t0));
    await m.save();
    const again = new SessionMeta(dir);
    await again.load();
    expect(again.groups()).toEqual([{ id: g.id, name: 'Client work', color: 5 }]);
    expect(again.groupOf(SESSION_ID)).toBe(g.id);
    expect(again.forkOf(SESSION_ID)).toMatchObject({ step: 7 });
    expect(again.visitedAt(SESSION_ID)).toBe(at(0));
    again.deleteGroup(g.id);
    expect(again.groupOf(SESSION_ID)).toBeUndefined();
    expect(again.groups()).toEqual([]);
  });
});

describe('explorer routes', () => {
  const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
  const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: HttpError) => `${e.status} ${e.code}`);

  function setup(opts: { writes?: boolean } = {}) {
    const appData = mkdtempSync(join(tmpdir(), 'zerog-app-'));
    const data = mkdtempSync(join(tmpdir(), 'zerog-data-'));
    mkdirSync(join(appData, 'annotations'));
    const marks = { starred: false, pinned: false, archived: false };
    const file = join(appData, 'annotations', `${SESSION_ID}.pbtxt`);
    const write = () => writeFileSync(file, Object.entries(marks).map(([k, v]) => `${k}: ${v}`).join('\n'));
    write();
    const adapter = {
      sessions: vi.fn(async () => [session({ stepCount: 4 })]),
      archivedSessions: vi.fn(async () => []),
      steps: vi.fn(async (_id: string, offset: number) => [user(0, 'hello'), reply(1, 'hi'), user(2, 'again'), reply(3, 'ok')].slice(offset)),
      annotate: vi.fn(async (_id: string, patch: Partial<typeof marks>) => {
        if (opts.writes !== false) {
          Object.assign(marks, patch);
          write();
        }
      }),
      fork: vi.fn(async () => ({ newCascadeId: '99999999-2222-4333-8444-555555555555', forkedAtStepIndex: 1, warnings: [] })),
      markdown: vi.fn(async () => '# Hello\n\ncontent'),
    } as unknown as HostAdapter & Record<string, ReturnType<typeof vi.fn>>;
    const actions = new ActionLog(data);
    const index = new SessionIndex(data, (id, off) => adapter.steps(id, off));
    const meta = new SessionMeta(data);
    const settings = { get: () => ({ sessionIndex: true }) };
    const telemetry = { records: async () => ({ records: [], scanned: 0, failed: 0 }) };
    const routes = createRoutes({ adapter, actions, log: quiet, telemetry, settings, paths: { appDataDir: appData, dataDir: data }, version: 't', startedAt: at(0), explorer: { index, meta } } as unknown as RouteDeps);
    const post = (path: string, body: unknown) => routes.get(`POST ${path}`)!({ url: new URL(`http://x${path}`), method: 'POST', body: async () => body });
    const get = (path: string) => routes.get(`GET ${path.split('?')[0]}`)!({ url: new URL(`http://x${path}`), method: 'GET', body: async () => undefined });
    return { adapter, actions, marks, post, get, meta, file };
  }

  it('stars through the host, confirms by reading back and logs it', async () => {
    const { adapter, actions, post, get } = setup();
    const r = (await post('/api/explorer/marks', { ids: [SESSION_ID], starred: true })) as { data: { updated: string[] } };
    expect(r.data.updated).toEqual([SESSION_ID]);
    expect(adapter.annotate).toHaveBeenCalledWith(SESSION_ID, { starred: true });
    expect((await actions.list())[0]).toMatchObject({ action: 'star', ok: true });
    const list = (await get('/api/explorer')) as { data: { sessions: { marks: { starred: boolean } }[] } };
    expect(list.data.sessions[0]!.marks.starred).toBe(true);
  });

  it('archives only with confirmation and reports changes the host did not keep', async () => {
    const { adapter, post } = setup({ writes: false });
    expect(await code(post('/api/explorer/marks', { ids: [SESSION_ID], archived: true }))).toBe('400 confirm_required');
    expect(adapter.annotate).not.toHaveBeenCalled();
    const r = (await post('/api/explorer/marks', { ids: [SESSION_ID], pinned: true })) as { data: { updated: string[]; failed: { error: string }[] } };
    expect(r.data.updated).toEqual([]);
    expect(r.data.failed[0]!.error).toBe('not_confirmed');
  });

  it('marks unsupported hosts and unknown conversations', async () => {
    const { adapter, post, get } = setup();
    (adapter.annotate as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new RpcError('unimplemented', 'UpdateConversationAnnotations', 'unimplemented', 501));
    const r = (await post('/api/explorer/marks', { ids: [SESSION_ID, '99999999-2222-4333-8444-555555555555'], starred: true })) as { data: { failed: { error: string }[] } };
    expect(r.data.failed.map((f) => f.error).sort()).toEqual(['host_unsupported', 'no_session']);
    const list = (await get('/api/explorer')) as { data: { capabilities: { nativeMarks: boolean } } };
    expect(list.data.capabilities.nativeMarks).toBe(false);
  });

  it('keeps tags and groups in ZeroG without touching the host', async () => {
    const { adapter, post, meta } = setup();
    const g = (await post('/api/explorer/groups', { op: 'create', name: 'Ops' })) as { data: { groups: { id: string }[] } };
    const gid = g.data.groups[0]!.id;
    await post('/api/explorer/marks', { ids: [SESSION_ID], addTags: ['urgent'], groupId: gid });
    expect(meta.tags(SESSION_ID)).toEqual(['urgent']);
    expect(meta.groupOf(SESSION_ID)).toBe(gid);
    expect(adapter.annotate).not.toHaveBeenCalled();
    expect(await code(post('/api/explorer/marks', { ids: [SESSION_ID], groupId: 'missing' }))).toBe('400 bad_param');
    expect(meta.groupOf(SESSION_ID)).toBe(gid);
  });

  it('branches only with confirmation and remembers where the branch came from', async () => {
    const { adapter, post, meta, actions } = setup();
    expect(await code(post('/api/explorer/fork', { id: SESSION_ID, step: 1 }))).toBe('400 confirm_required');
    expect(await code(post('/api/explorer/fork', { id: SESSION_ID, step: 9, confirm: true }))).toBe('400 bad_param');
    const r = (await post('/api/explorer/fork', { id: SESSION_ID, step: 1, confirm: true })) as { data: { newId: string; step: number } };
    expect(adapter.fork).toHaveBeenCalledWith(SESSION_ID, 1);
    expect(r.data).toMatchObject({ newId: '99999999-2222-4333-8444-555555555555', step: 1 });
    expect(meta.forkOf(r.data.newId)).toMatchObject({ parent: SESSION_ID, step: 1 });
    expect((await actions.list())[0]).toMatchObject({ action: 'fork', ok: true });
  });

  it('only reads on GET: the index catches up when the panel asks for it', async () => {
    const { adapter, get, post } = setup();
    const listed = (await get('/api/explorer')) as { data: { index: { indexed: number; sessions: number } } };
    expect(listed.data.index).toMatchObject({ indexed: 0, sessions: 1 });
    const found = (await get('/api/explorer/find?q=again')) as { data: { total: number } };
    expect(found.data.total).toBe(0);
    // Neither read a conversation to index it.
    expect(adapter.steps).not.toHaveBeenCalled();
    await post('/api/explorer/index', { op: 'refresh' });
    await vi.waitFor(async () => expect(((await get('/api/explorer/find?q=again')) as { data: { total: number } }).data.total).toBe(1));
    expect(adapter.steps).toHaveBeenCalled();
  });

  it('builds turns, finds text and exports', async () => {
    const { get } = setup();
    const turns = (await get(`/api/explorer/turns?id=${SESSION_ID}`)) as { data: { turns: unknown[] } };
    expect(turns.data.turns).toHaveLength(2);
    const found = (await get('/api/explorer/find?q=again')) as { data: { total: number; hits: { kind: string }[] } };
    expect(found.data.hits.map((h) => h.kind)).toEqual(['message']);
    expect(await code(get('/api/explorer/find?q=x&kinds=secrets'))).toBe('400 bad_param');
    const md = (await get(`/api/explorer/export?ids=${SESSION_ID}&format=md`)) as { kind: string; data: string; filename: string };
    expect(md.kind).toBe('file');
    expect(md.data.startsWith('# Hello')).toBe(true);
    const js = (await get(`/api/explorer/export?ids=${SESSION_ID}&format=json`)) as { data: string };
    expect(JSON.parse(js.data).conversations[0].steps).toHaveLength(4);
    // With options, Markdown comes from ZeroG's renderer: the conversation's own title, from its steps.
    const own = (await get(`/api/explorer/export?ids=${SESSION_ID}&format=md&tools=1&thinking=0`)) as { data: string };
    expect(own.data.startsWith('# Refactor auth\n')).toBe(true);
    expect(own.data).toContain('### User Input\n\nhello\n\n### Planner Response\n\nhi');
    const withThinking = (await get(`/api/explorer/export?ids=${SESSION_ID}&format=json&thinking=1`)) as { data: string };
    expect(JSON.parse(withThinking.data).note).toContain('Thinking is included');
    expect(await code(get(`/api/explorer/export?ids=${SESSION_ID}&format=md&tools=yes`))).toBe('400 bad_param');
  });

  it('never writes the annotation file itself', async () => {
    const { post, file } = setup({ writes: false });
    const before = readFileSync(file, 'utf8');
    await post('/api/explorer/marks', { ids: [SESSION_ID], starred: true });
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});
