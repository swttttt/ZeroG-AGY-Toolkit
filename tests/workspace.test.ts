import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAttention } from '../src/core/attention';
import { GitError, parseNumstat, parseStatus, readGitStatus } from '../src/core/git';
import type { ContextReport } from '../src/shared/api';
import { session } from './helpers';

describe('git parsing', () => {
  it('reads branch, upstream, ahead/behind and change counts from porcelain v2', () => {
    const s = parseStatus(
      [
        '# branch.oid abc',
        '# branch.head main',
        '# branch.upstream origin/main',
        '# branch.ab +2 -1',
        '1 M. N... 100644 100644 100644 a b src/a.ts',
        '1 .M N... 100644 100644 100644 a b src/b.ts',
        '1 MM N... 100644 100644 100644 a b src/c.ts',
        '2 R. N... 100644 100644 100644 a b R100 new.ts\told.ts',
        'u UU N... 1 2 3 4 a b c conflict.ts',
        '? notes.md',
        '? scratch/',
      ].join('\n'),
    );
    expect(s).toEqual({ detached: false, branch: 'main', upstream: 'origin/main', ahead: 2, behind: 1, staged: 3, unstaged: 2, untracked: 2, conflicts: 1 });
    expect(parseStatus('# branch.head (detached)\n').detached).toBe(true);
  });

  it('sums numstat and counts binary files without lines', () => {
    expect(parseNumstat('3\t1\ta.ts\n-\t-\timg.png\n10\t0\tb.ts\n')).toEqual({ added: 13, removed: 1, files: 3 });
  });
});

describe('readGitStatus (real git)', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'zerog-git-')));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });

  it('reports a fresh repository and its changes without writing the index', () => {
    run('init', '-q', '-b', 'work');
    run('config', 'user.email', 'test@example.invalid');
    run('config', 'user.name', 'test');
    writeFileSync(join(dir, 'a.txt'), 'one\n');
    run('add', 'a.txt');
    run('commit', '-q', '-m', 'first');
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\nthree\n');
    writeFileSync(join(dir, 'b.txt'), 'new\n');
    return readGitStatus(dir).then((s) => {
      expect(s).toMatchObject({ branch: 'work', staged: 0, unstaged: 1, untracked: 1, conflicts: 0, added: 2, removed: 0 });
      expect(s.lastCommit?.subject).toBe('first');
    });
  });

  it('tells a folder that is not a repository apart from other failures', async () => {
    const plain = realpathSync(mkdtempSync(join(tmpdir(), 'zerog-plain-')));
    try {
      await expect(readGitStatus(plain)).rejects.toSatisfy((e: unknown) => e instanceof GitError && e.code === 'not-repo');
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });
});

describe('buildAttention', () => {
  const ctx = (utilization: number, severity: ContextReport['health']['severity']) => ({ session: session({ running: true }), utilization, health: { score: 10, severity } }) as unknown as ContextReport;

  it('is empty when everything is fine', () => {
    expect(buildAttention({ connected: true, quota: [], agents: [], contexts: [], insights: [] })).toEqual([]);
  });

  it('ranks host offline first, then approvals, low quota, full context and usage findings', () => {
    const items = buildAttention({
      connected: false,
      quota: [{ name: 'Gemini', buckets: [{ id: 'w', label: 'Weekly', window: 'weekly', remainingFraction: 0.12, resetTime: '2026-12-08T00:00:00Z' }, { id: 'h', label: '5h', window: '5h', remainingFraction: 0.6 }] }],
      agents: [{ session: session({ running: true }), state: 'waiting' }, { session: session({ id: 'x', running: true }), state: 'running' }],
      contexts: [ctx(0.95, 'critical'), ctx(0.3, 'ok')],
      insights: [
        { id: 'spike', severity: 'warn', key: 'usage.insight.spikeToday', params: {}, basisKey: '', basisParams: {} },
        { id: 'heavy-session', severity: 'info', key: 'usage.insight.heavySession', params: {}, basisKey: '', basisParams: {} },
      ],
    });
    expect(items.map((i) => i.key)).toEqual(['attention.hostOffline', 'attention.contextHigh', 'attention.waiting', 'attention.quotaLow', 'usage.insight.spikeToday', 'attention.running']);
    expect(items.find((i) => i.key === 'attention.quotaLow')).toMatchObject({ tier: 'official', params: { remainingPct: 0.12, resetAt: '2026-12-08T00:00:00Z' } });
    expect(items.find((i) => i.key.startsWith('usage.'))!.tier).toBe('estimated');
  });

  it('marks an empty quota bucket as critical', () => {
    const [item] = buildAttention({ connected: true, quota: [{ name: 'Claude', buckets: [{ id: 'w', label: 'Weekly', window: 'weekly', remainingFraction: 0 }] }], agents: [], contexts: [], insights: [] });
    expect(item).toMatchObject({ severity: 'critical', key: 'attention.quotaEmptyNoReset' });
  });
});
