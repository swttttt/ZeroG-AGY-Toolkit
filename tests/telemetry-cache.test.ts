import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { TelemetryService } from '../src/core/telemetry-service';
import type { HostAdapter } from '../src/host/adapter';
import { transcriptPath } from '../src/host/paths';
import type { GeneratorMetadata } from '../src/host/schemas';
import { createLogger } from '../src/server/logger';
import type { SessionSummary } from '../src/shared/api';
import { parseTranscript, TranscriptReader } from '../src/telemetry/transcript';

const A = 'aaaaaaaa-1111-4111-8111-111111111111';
const B = 'bbbbbbbb-2222-4222-8222-222222222222';
const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const fresh = () => mkdtempSync(join(tmpdir(), 'zerog-telemetry-'));
const step = (i: number, at: string, pad = '') => `${JSON.stringify({ step_index: i, created_at: at, type: i === 0 ? 'USER_INPUT' : 'PLANNER_RESPONSE', pad })}\n`;

function transcript(app: string, id: string, text: string): string {
  const file = transcriptPath(app, id);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
  return file;
}

describe('transcript reader', () => {
  it('reads only what was added since the last read', async () => {
    const app = fresh();
    // A first line longer than the part kept to recognise the file.
    const first = step(0, '2026-12-01T10:00:00.000Z', 'x'.repeat(400));
    const file = transcript(app, A, first + step(1, '2026-12-01T10:00:01.000Z'));
    const reader = new TranscriptReader(app);
    const one = await reader.read(A);
    expect(one.steps).toBe(2);
    // Step 1 is changed in place (same length) and step 2 added: only step 2 is read.
    writeFileSync(file, first + step(1, '2026-12-01T10:00:09.000Z') + step(2, '2026-12-01T10:00:02.000Z'));
    const two = await reader.read(A);
    expect(two.steps).toBe(3);
    expect(two.stepTimes.get(1)).toBe('2026-12-01T10:00:01.000Z');
    expect(two.stepTimes.get(2)).toBe('2026-12-01T10:00:02.000Z');
    // What it returned before is not changed afterwards.
    expect(one.steps).toBe(2);
    expect(one.stepTimes.has(2)).toBe(false);
    // Unchanged: the same answer, nothing read.
    expect(await reader.read(A)).toBe(two);
  });

  it('counts a last line still being written once, when it is finished', async () => {
    const app = fresh();
    const file = transcript(app, A, step(0, '2026-12-01T10:00:00.000Z') + step(1, '2026-12-01T10:00:01.000Z').trimEnd());
    const reader = new TranscriptReader(app);
    expect((await reader.read(A)).steps).toBe(2);
    writeFileSync(file, step(0, '2026-12-01T10:00:00.000Z') + step(1, '2026-12-01T10:00:01.000Z') + step(2, '2026-12-01T10:00:02.000Z'));
    const stats = await reader.read(A);
    expect(stats.steps).toBe(3);
    expect(stats).toEqual(parseTranscript(readFileSync(file, 'utf8')));
  });

  it('reads the whole file again when it got shorter or was replaced', async () => {
    const app = fresh();
    const file = transcript(app, A, step(0, '2026-12-01T10:00:00.000Z') + step(1, '2026-12-01T10:00:01.000Z') + step(2, '2026-12-01T10:00:02.000Z'));
    const reader = new TranscriptReader(app);
    expect((await reader.read(A)).steps).toBe(3);
    writeFileSync(file, step(0, '2026-12-02T08:00:00.000Z'));
    expect(await reader.read(A)).toEqual(parseTranscript(readFileSync(file, 'utf8')));
    // Another conversation's start, longer than before.
    writeFileSync(file, step(5, '2026-12-03T08:00:00.000Z') + step(6, '2026-12-03T08:00:01.000Z'));
    const replaced = await reader.read(A);
    expect([...replaced.stepTimes.keys()]).toEqual([5, 6]);
    rmSync(file);
    expect((await reader.read(A)).steps).toBe(0);
  });
});

function fakeAdapter(calls: string[], perSession: Map<string, number>, delayMs = 0) {
  return {
    generatorMetadata: async (id: string): Promise<GeneratorMetadata> => {
      calls.push(id);
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      const n = perSession.get(id) ?? 1;
      return { generatorMetadata: Array.from({ length: n }, (_, i) => ({ stepIndices: [i], chatModel: { responseModel: 'gemini-x', usage: { inputTokens: 100 + i, outputTokens: 10 } } })) } as unknown as GeneratorMetadata;
    },
  } as unknown as HostAdapter;
}

const summary = (id: string, running: boolean, modifiedAt = '2026-12-01T10:00:00.000Z'): SessionSummary =>
  ({ id, title: id.slice(0, 4), status: running ? 'running' : 'idle', running, stepCount: 3, workspaces: [], modifiedAt, createdAt: '2026-12-01T09:00:00.000Z' }) as unknown as SessionSummary;

describe('usage records cache', () => {
  it('shares one language-server request among callers asking at once', async () => {
    const calls: string[] = [];
    const t = new TelemetryService(fakeAdapter(calls, new Map(), 20), fresh(), fresh(), quiet);
    await Promise.all([t.metadata(A), t.metadata(A), t.metadata(A)]);
    expect(calls).toEqual([A]);
  });

  it('keeps metadata for 16 conversations', async () => {
    const calls: string[] = [];
    const t = new TelemetryService(fakeAdapter(calls, new Map()), fresh(), fresh(), quiet);
    const ids = Array.from({ length: 17 }, (_, i) => `0000000${i.toString(16)}-1111-4111-8111-111111111111`.slice(-36));
    for (const id of ids) await t.metadata(id);
    await t.metadata(ids[16]!);
    await t.metadata(ids[1]!);
    expect(calls).toHaveLength(17);
    await t.metadata(ids[0]!);
    expect(calls).toHaveLength(18);
  });

  it('writes the cache only when records changed, a while after the change', async () => {
    const app = fresh();
    const data = fresh();
    const file = join(data, 'cache', 'usage-records.json');
    let now = 10_000_000_000;
    const counts = new Map([[A, 2]]);
    const t = new TelemetryService(fakeAdapter([], counts), app, data, quiet, { now: () => now, writeDelayMs: 40 });
    const r1 = await t.records([summary(A, true)]);
    expect(r1.records).toHaveLength(2);
    expect(t.revision).toBe(1);
    // Not at once: a running conversation changes every few seconds.
    expect(existsSync(file)).toBe(false);
    // Written a little later; a slow runner may take longer than the delay itself.
    await vi.waitFor(() => expect(existsSync(file)).toBe(true), { timeout: 5000, interval: 20 });

    // Polled again with nothing new: no write, the revision stays.
    rmSync(file);
    now += 10_000;
    await t.records([summary(A, true)]);
    await t.flush();
    expect(existsSync(file)).toBe(false);
    expect(t.revision).toBe(1);

    // A new call: written again.
    counts.set(A, 3);
    now += 10_000;
    expect((await t.records([summary(A, true)])).records).toHaveLength(3);
    expect(t.revision).toBe(2);
    await t.flush();
    expect(JSON.parse(readFileSync(file, 'utf8')).sessions[A].records).toHaveLength(3);
  });

  it('drops conversations Antigravity no longer keeps, but not ones only missing from one list', async () => {
    const app = fresh();
    const data = fresh();
    const file = join(data, 'cache', 'usage-records.json');
    const stored = join(app, 'conversations');
    mkdirSync(stored);
    writeFileSync(join(stored, `${A}.db`), '');
    writeFileSync(join(stored, `${B}.db`), '');
    let now = 10_000_000_000;
    const t = new TelemetryService(fakeAdapter([], new Map()), app, data, quiet, { now: () => now, writeDelayMs: 5 });
    await t.records([summary(A, false), summary(B, false)]);
    await t.flush();

    // B is not in this list but Antigravity still has it: kept.
    now += 2 * 60 * 60_000;
    await t.records([summary(A, false)]);
    await t.flush();
    expect(Object.keys(JSON.parse(readFileSync(file, 'utf8')).sessions).sort()).toEqual([A, B]);

    // Deleted in Antigravity: dropped.
    rmSync(join(stored, `${B}.db`));
    now += 2 * 60 * 60_000;
    await t.records([summary(A, false)]);
    await t.flush();
    expect(Object.keys(JSON.parse(readFileSync(file, 'utf8')).sessions)).toEqual([A]);

    // Antigravity's folder unreadable or empty says nothing: nothing is dropped.
    rmSync(stored, { recursive: true });
    const t2 = new TelemetryService(fakeAdapter([], new Map()), app, data, quiet, { now: () => now, writeDelayMs: 5 });
    await t2.records([]);
    await t2.flush();
    expect(Object.keys(JSON.parse(readFileSync(file, 'utf8')).sessions)).toEqual([A]);
  });

  it('dates each call by its own step in the transcript', async () => {
    const app = fresh();
    transcript(app, A, step(0, '2026-12-01T10:00:00.000Z') + step(1, '2026-12-01T10:05:00.000Z'));
    const t = new TelemetryService(fakeAdapter([], new Map([[A, 2]])), app, fresh(), quiet);
    const { records } = await t.records([summary(A, false)]);
    expect(records.map((r) => r.time)).toEqual(['2026-12-01T10:00:00.000Z', '2026-12-01T10:05:00.000Z']);
  });
});
