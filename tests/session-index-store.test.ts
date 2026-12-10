import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RawStep } from '../src/host/schemas';
import { SessionIndex } from '../src/server/store/session-index';
import type { SessionSummary } from '../src/shared/api';

const A = 'aaaaaaaa-1111-4111-8111-111111111111';
const B = 'bbbbbbbb-2222-4222-8222-222222222222';
const C = 'cccccccc-3333-4333-8333-333333333333';
const fresh = () => mkdtempSync(join(tmpdir(), 'zerog-index-'));
const entry = (word: string) => ({
  title: word,
  modifiedAt: '2026-12-01T10:00:00.000Z',
  stepCount: 2,
  settled: 2,
  indexedAt: '2026-12-01T10:00:01.000Z',
  items: [{ k: 'message', s: 0, t: `please look at the ${word} module` }],
  turns: [],
});
const session = (id: string, modifiedAt: string, stepCount = 1): SessionSummary =>
  ({ id, title: id.slice(0, 4), status: 'idle', running: false, stepCount, workspaces: [], modifiedAt }) as unknown as SessionSummary;
const userStep = (text: string) => ({ type: 'CORTEX_STEP_TYPE_USER_INPUT', status: 'CORTEX_STEP_STATUS_DONE', userInput: { userResponse: text } }) as unknown as RawStep;
const dirOf = (data: string) => join(data, 'cache', 'session-index');

describe('session index on disk', () => {
  it('moves an index of an earlier version to one file per conversation', async () => {
    const data = fresh();
    writeFileSync(join(data, 'session-index.json'), JSON.stringify({ version: 1, updatedAt: '2026-12-01T10:00:02.000Z', entries: { [A]: entry('parser'), [B]: entry('renderer'), [C]: { broken: true } } }));
    const index = new SessionIndex(data, async () => []);
    await index.load();
    // Usable at once; the files are written in the background.
    expect(index.get(A)?.title).toBe('parser');
    expect(index.find('renderer', new Map()).total).toBe(1);
    await index.flush();
    expect(readdirSync(dirOf(data)).sort()).toEqual([`${A}.json`, `${B}.json`]);
    expect(JSON.parse(readFileSync(join(data, 'session-index.json'), 'utf8'))).toEqual({ version: 2, updatedAt: '2026-12-01T10:00:02.000Z' });

    const again = new SessionIndex(data, async () => []);
    await again.load();
    expect(again.get(B)?.title).toBe('renderer');
    expect(again.status([session(A, 'x'), session(B, 'y')], true)).toMatchObject({ indexed: 2 });
  });

  it('rewrites only the conversation that changed, not the whole index', async () => {
    const data = fresh();
    writeFileSync(join(data, 'session-index.json'), JSON.stringify({ version: 1, entries: { [A]: entry('parser'), [B]: entry('renderer') } }));
    const index = new SessionIndex(data, async (id) => [userStep(id === B ? 'the renderer again' : 'hi')]);
    await index.load();
    await index.flush();
    const before = statSync(join(dirOf(data), `${A}.json`)).mtimeMs;
    const aText = readFileSync(join(dirOf(data), `${A}.json`), 'utf8');
    await new Promise((r) => setTimeout(r, 30));
    await index.ensure(session(B, '2026-12-02T09:00:00.000Z'));
    await index.flush();
    expect(statSync(join(dirOf(data), `${A}.json`)).mtimeMs).toBe(before);
    expect(readFileSync(join(dirOf(data), `${A}.json`), 'utf8')).toBe(aText);
    expect(JSON.parse(readFileSync(join(dirOf(data), `${B}.json`), 'utf8')).modifiedAt).toBe('2026-12-02T09:00:00.000Z');
  });

  it('removes the file of a conversation Antigravity deleted, and everything on clear', async () => {
    const data = fresh();
    const index = new SessionIndex(data, async () => [userStep('hello there')]);
    await index.load();
    await index.refresh([session(A, '1'), session(B, '1')]);
    await index.flush();
    expect(readdirSync(dirOf(data)).sort()).toEqual([`${A}.json`, `${B}.json`]);
    expect(index.status([session(A, '1')], true).bytes).toBeGreaterThan(0);
    await index.refresh([session(A, '1')]);
    await index.flush();
    expect(readdirSync(dirOf(data))).toEqual([`${A}.json`]);
    await index.clear();
    expect(existsSync(dirOf(data))).toBe(false);
    expect(existsSync(join(data, 'session-index.json'))).toBe(false);
  });

  it('never uses an id that is not a plain name as a file name', async () => {
    const data = fresh();
    const index = new SessionIndex(data, async () => [userStep('x')]);
    await index.load();
    await index.ensure(session('../../evil', '1'));
    await index.flush();
    expect(existsSync(dirOf(data)) ? readdirSync(dirOf(data)) : []).toEqual([]);
  });
});
