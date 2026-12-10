import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/server/logger';
import { parseRemoteProbe, REMOTE_INSPECT_SCRIPT, SshRemoteService } from '../src/server/ssh-remote';
import { runProcess, type RunOptions, type RunResult } from '../src/server/ssh-sync';

const line = (kind: string, obj: unknown) => `ZEROG-REMOTE-${kind} ${JSON.stringify(obj)}\n`;
const head = line('HEAD', { v: 2, ok: true, os: 'Linux', source: 'rpc', fetchedAt: '2026-12-06T11:00:00Z' });
const sessionLine = (id: string, modifiedAt = '2026-12-06T10:55:00Z') => line('SESSION', { id, title: `T ${id}`, workspace: 'backend', status: 'IDLE', running: false, stepCount: 4, modifiedAt });
const recordLine = (sessionId: string, ordinal: number, time?: string) =>
  line('RECORD', { sessionId, ordinal, stepIndex: ordinal, ...(time ? { time } : {}), model: 'gemini-3.1-pro', modelLabel: '', input: 2000, cacheRead: 1000, output: 400, thinking: 50, contextUsed: 3000, contextMax: 1000000, checkpointIndex: -1, retries: 0 });

describe('reading what the SSH probe prints', () => {
  it('reads one line per conversation and per call, each call with its own time', () => {
    const out = head + sessionLine('s1') + recordLine('s1', 0, '2026-12-06T10:00:00Z') + recordLine('s1', 1, '2026-12-06T10:30:00Z') + sessionLine('s2') + recordLine('s2', 0) + line('END', { sessions: 2, records: 3 });
    const p = parseRemoteProbe(out)!;
    expect(p).toMatchObject({ ok: true, os: 'Linux', source: 'rpc', truncated: false });
    expect(p.sessions.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(p.records.map((r) => r.time)).toEqual(['2026-12-06T10:00:00Z', '2026-12-06T10:30:00Z', undefined]);
    // An undated call carries no time at all, so the usage page falls back to the conversation's.
    expect('time' in p.records[2]!).toBe(false);
  });

  it('leaves out the conversation the output stopped in', () => {
    const out = head + sessionLine('s1') + recordLine('s1', 0) + sessionLine('s2') + recordLine('s2', 0);
    const p = parseRemoteProbe(out)!;
    expect(p.truncated).toBe(true);
    expect(p.sessions.map((s) => s.id)).toEqual(['s1']);
    expect(p.records.map((r) => r.sessionId)).toEqual(['s1']);
  });

  it('keeps only calls that belong to the conversation before them, with sane numbers', () => {
    const bad = line('RECORD', { sessionId: 'other', ordinal: 0, model: 'x', input: 1 });
    const odd = line('RECORD', { sessionId: 's1', ordinal: 1, model: 'x', input: -5, output: 'lots', time: 'not a time' });
    const p = parseRemoteProbe(head + sessionLine('s1') + bad + odd + 'ZEROG-REMOTE-RECORD {broken\n' + line('END', { sessions: 1, records: 2 }))!;
    expect(p.records).toHaveLength(1);
    expect(p.records[0]).toMatchObject({ sessionId: 's1', input: 0, output: 0 });
    expect(p.records[0]!.time).toBeUndefined();
  });

  it('still reads the one-line answer of earlier probes', () => {
    const legacy = { v: 1, ok: true, os: 'Darwin', source: 'disk', fetchedAt: '2026-12-01T00:00:00Z', sessions: [{ id: 's1', title: 'T', workspace: '', status: 'remote', running: false, stepCount: 0 }], records: [] };
    expect(parseRemoteProbe(`noise\nZEROG-REMOTE ${JSON.stringify(legacy)}\n`)).toMatchObject({ ok: true, os: 'Darwin', sessions: [{ id: 's1' }], truncated: false });
    expect(parseRemoteProbe('ZEROG-REMOTE-HEAD {"v":2,"ok":false,"os":"Linux","error":"python3_missing"}\n')).toMatchObject({ ok: false, error: 'python3_missing' });
    expect(parseRemoteProbe('')).toBeNull();
  });

  it('asks for the newest 80 conversations and dates calls from the transcript', () => {
    expect(REMOTE_INSPECT_SCRIPT).toMatch(/key=lambda kv: changed_at\(kv\[1\]\), reverse=True\)\[:80\]/);
    expect(REMOTE_INSPECT_SCRIPT).toMatch(/sorted\(found, reverse=True\)\[:80\]/);
    expect(REMOTE_INSPECT_SCRIPT).toContain('.system_generated", "logs", "transcript.jsonl"');
    expect(REMOTE_INSPECT_SCRIPT).not.toMatch(/"time": s\.get\("lastModifiedTime"\)/);
  });
});

describe('SSH usage pulls', () => {
  const quiet = createLogger('error');

  it('takes a large history whole: far past the old 1 MB limit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-ssh-usage-'));
    let out = head;
    let n = 0;
    for (let s = 0; s < 80; s++) {
      out += sessionLine(`s${s}`);
      for (let i = 0; i < 100; i++, n++) out += recordLine(`s${s}`, i, '2026-12-06T10:00:00Z');
    }
    out += line('END', { sessions: 80, records: n });
    expect(out.length).toBeGreaterThan(2 * 1024 * 1024);
    let asked: RunOptions | undefined;
    const svc = new SshRemoteService({
      dataDir: dir,
      log: quiet,
      run: async (_f, _a, opts) => {
        asked = opts;
        return { code: 0, stdout: out, stderr: '', timedOut: false };
      },
    });
    const pulled = await svc.pullHost('dev-box');
    expect(pulled).toMatchObject({ sessions: 80, records: 8000 });
    expect(pulled.truncated).toBeUndefined();
    expect(asked!.maxOutput).toBeGreaterThanOrEqual(16 * 1024 * 1024);
  });

  it('says when the answer was cut short', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-ssh-usage-'));
    const log = { ...quiet, warn: vi.fn() };
    const svc = new SshRemoteService({
      dataDir: dir,
      log,
      run: async (): Promise<RunResult> => ({ code: 0, stdout: head + sessionLine('a') + recordLine('a', 0) + sessionLine('b'), stderr: '', timedOut: false, truncated: true }),
    });
    expect(await svc.pullHost('dev-box')).toMatchObject({ sessions: 1, records: 1, truncated: true });
    expect(log.warn).toHaveBeenCalledWith('ssh-remote', expect.stringMatching(/too large/));
  });

  it('reads a pulled snapshot again only when its file changed, and signs it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-ssh-usage-'));
    let sessions = 1;
    const svc = new SshRemoteService({
      dataDir: dir,
      log: quiet,
      run: async () => {
        let out = head;
        for (let i = 0; i < sessions; i++) out += sessionLine(`s${i}`) + recordLine(`s${i}`, 0, '2026-12-06T10:00:00Z');
        return { code: 0, stdout: out + line('END', { sessions, records: sessions }), stderr: '', timedOut: false };
      },
    });
    const empty = await svc.signature(['dev-box']);
    await svc.pullHost('dev-box');
    const sig1 = await svc.signature(['dev-box']);
    expect(sig1).not.toBe(empty);
    const a = await svc.cachedSnapshot('dev-box');
    expect(await svc.cachedSnapshot('dev-box')).toBe(a);
    expect(await svc.signature(['dev-box'])).toBe(sig1);

    sessions = 3;
    await new Promise((r) => setTimeout(r, 20));
    await svc.pullHost('dev-box');
    expect(await svc.signature(['dev-box'])).not.toBe(sig1);
    expect((await svc.cachedSnapshot('dev-box'))!.sessions).toHaveLength(3);
    expect((await svc.remoteUsage(['dev-box'], [])).records).toHaveLength(3);

    await svc.removeCache('dev-box');
    expect(await svc.cachedSnapshot('dev-box')).toBeNull();
    expect(await svc.signature(['dev-box'])).toBe(empty);
  });

  it('still uses a snapshot an earlier version pulled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-ssh-usage-'));
    mkdirSync(join(dir, 'ssh-remote'));
    const key = createHash('sha256').update('dev-box').digest('hex').slice(0, 12);
    writeFileSync(
      join(dir, 'ssh-remote', `${key}.json`),
      JSON.stringify({
        version: 1,
        host: 'dev-box',
        os: 'Linux',
        source: 'rpc',
        fetchedAt: '2026-11-01T00:00:00Z',
        sessions: [{ id: 'old-1', title: 'Old', workspace: '', status: 'IDLE', running: false, stepCount: 2, modifiedAt: '2026-11-01T00:00:00Z' }],
        records: [{ sessionId: 'old-1', ordinal: 0, stepIndex: 0, time: '2026-11-01T00:00:00Z', model: 'm', input: 1, cacheRead: 0, output: 1, thinking: 0, contextUsed: 0, contextMax: 0, checkpointIndex: -1, retries: 0 }],
      }),
    );
    const svc = new SshRemoteService({ dataDir: dir, log: quiet, run: async () => ({ code: 1, stdout: '', stderr: '', timedOut: false }) });
    expect((await svc.remoteUsage(['dev-box'], [])).records).toHaveLength(1);
    expect(await svc.listCached(['dev-box'])).toMatchObject([{ host: 'dev-box', sessions: 1, records: 1 }]);
  });
});

describe('running a program for its output', () => {
  const node = process.execPath;
  const lines = (n: number) => `for (let i = 0; i < ${n}; i++) process.stdout.write('line ' + String(i).padStart(6, '0') + '\\n');`;

  it('keeps whole lines up to the limit asked for, and says it dropped the rest', async () => {
    const res = await runProcess(node, ['-e', lines(20000)], { input: '', timeoutMs: 20_000, maxOutput: 64 * 1024 });
    expect(res.truncated).toBe(true);
    expect(res.stdout.length).toBeLessThanOrEqual(64 * 1024);
    expect(res.stdout.endsWith('\n')).toBe(true);
    for (const l of res.stdout.trimEnd().split('\n')) expect(l).toMatch(/^line \d{6}$/);
  });

  it('keeps everything below the limit', async () => {
    const res = await runProcess(node, ['-e', lines(100)], { input: '', timeoutMs: 20_000 });
    expect(res.truncated).toBeUndefined();
    expect(res.stdout.split('\n').filter(Boolean)).toHaveLength(100);
  });
});
