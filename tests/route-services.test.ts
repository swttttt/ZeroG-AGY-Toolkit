import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GitStatus, QuotaSnapshot } from '../src/shared/api';
import { mapLimit, mapSettled } from '../src/core/concurrency';
import { ContextCache } from '../src/server/services/context';
import { GitCache } from '../src/server/services/git';
import { QuotaForecasts } from '../src/server/services/quota';
import { metadata, SESSION_ID, session } from './helpers';

afterEach(() => {
  vi.useRealTimers();
});

describe('running a few at a time', () => {
  it('never runs more than the limit at once and keeps the order of the items', async () => {
    let running = 0;
    let most = 0;
    const out = await mapLimit([30, 10, 20, 5, 1], 2, async (ms, i) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      return `${i}:${ms}`;
    });
    expect(out).toEqual(['0:30', '1:10', '2:20', '3:5', '4:1']);
    expect(most).toBe(2);
    expect(await mapLimit([], 4, async () => 1)).toEqual([]);
  });

  it('keeps going past a failure when asked to, with the error in its place', async () => {
    const out = await mapSettled([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('two');
      if (n === 3) throw 'three';
      return n;
    });
    expect(out[0]).toBe(1);
    expect((out[1] as Error).message).toBe('two');
    expect((out[2] as Error).message).toBe('three');
    await expect(mapLimit([1, 2], 2, async (n) => (n === 2 ? Promise.reject(new Error('stop')) : n))).rejects.toThrow('stop');
  });
});

describe('one git reading per folder', () => {
  const clean: GitStatus = { branch: 'main', detached: false, ahead: 0, behind: 0, staged: 0, unstaged: 0, untracked: 0, conflicts: 0, added: 0, removed: 0 };

  it('shares a running read, keeps it as long as the caller accepts, and reads again after', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const status = vi.fn(async () => clean);
    const git = new GitCache({ status });
    const [a, b] = await Promise.all([git.status('/w/app'), git.status('/w/app')]);
    expect(a).toBe(b);
    expect(status).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(4_000);
    await git.status('/w/app');
    expect(status).toHaveBeenCalledTimes(1);
    // The window accepts an older reading than a page does.
    vi.advanceTimersByTime(2_000);
    await git.status('/w/app', 15_000);
    expect(status).toHaveBeenCalledTimes(1);
    await git.status('/w/app', 5_000);
    expect(status).toHaveBeenCalledTimes(2);
  });

  it('remembers "not a repository" too, and forgets a folder ZeroG just changed', async () => {
    const status = vi.fn(async (dir: string) => {
      if (dir === '/plain') throw new Error('not a git repository');
      return clean;
    });
    const commits = vi.fn(async () => ({ commits: [], by: 'all' as const }));
    const git = new GitCache({ status, commits });
    await expect(git.status('/plain')).rejects.toThrow('not a git repository');
    await expect(git.status('/plain')).rejects.toThrow('not a git repository');
    expect(status).toHaveBeenCalledTimes(1);
    await git.status('/w/app');
    await git.commits('/w/app', 30);
    await git.commits('/w/app', 30);
    expect(commits).toHaveBeenCalledTimes(1);
    git.invalidate('/w/app');
    await git.status('/w/app');
    await git.commits('/w/app', 30);
    expect(status).toHaveBeenCalledTimes(3);
    expect(commits).toHaveBeenCalledTimes(2);
  });

  it('keeps a bounded number of folders, letting the least recently read go', async () => {
    const status = vi.fn(async () => clean);
    const git = new GitCache({ status });
    for (let i = 0; i < 40; i++) await git.status(`/w/${i}`);
    expect(status).toHaveBeenCalledTimes(40);
    await git.status('/w/39');
    expect(status).toHaveBeenCalledTimes(40);
    await git.status('/w/0');
    expect(status).toHaveBeenCalledTimes(41);
  });
});

describe('one context reading per conversation', () => {
  const read = () => ({ metadata: metadata([{ step: 1, input: 10, used: 800_000, max: 1_000_000 }]), stepTimes: new Map<number, string>() });

  it('is shared by everyone asking for the same conversation while it is unchanged', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const telemetry = { metadata: vi.fn(async () => read()) };
    const contexts = new ContextCache(telemetry);
    const s = session({ running: true, stepCount: 5 });
    const [a, b] = await Promise.all([contexts.read(s, 2000), contexts.report(s, 2000)]);
    expect(a.report).toBe(b);
    expect(b?.utilization).toBeCloseTo(0.8);
    expect(telemetry.metadata).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1_500);
    await contexts.read(s, 2000);
    expect(telemetry.metadata).toHaveBeenCalledTimes(1);
    // A new step is a new reading at once.
    await contexts.read({ ...s, stepCount: 6 }, 2000);
    expect(telemetry.metadata).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(2_500);
    await contexts.read({ ...s, stepCount: 6 }, 2000);
    expect(telemetry.metadata).toHaveBeenCalledTimes(3);
  });

  it('does not keep a failed read', async () => {
    const telemetry = { metadata: vi.fn().mockRejectedValueOnce(new Error('host busy')).mockResolvedValue(read()) };
    const contexts = new ContextCache(telemetry);
    const s = session({ id: SESSION_ID });
    await expect(contexts.read(s, 15_000)).rejects.toThrow('host busy');
    await expect(contexts.read(s, 15_000)).resolves.toHaveProperty('report');
    expect(telemetry.metadata).toHaveBeenCalledTimes(2);
  });
});

describe('quota forecasts worked out once per change', () => {
  const resetTime = new Date(Date.now() + 3_600_000).toISOString();
  const quota = (remaining: number) => [{ name: 'Gemini', description: '', buckets: [{ id: 'a', label: '5h', window: '5h', remainingFraction: remaining, resetTime }] }];
  const history: QuotaSnapshot[] = Array.from({ length: 12 }, (_, i) => ({
    at: new Date(Date.now() - (12 - i) * 600_000).toISOString(),
    samples: [{ key: 'Gemini|a', group: 'Gemini', label: '5h', window: '5h', remaining: 1 - i * 0.03 }],
  })) as QuotaSnapshot[];

  it('gives the same reports until a reading, a live value or the threshold changes', () => {
    let lowAt = 0.2;
    const list = [...history];
    const forecasts = new QuotaForecasts({ history: () => list, lowAt: () => lowAt });
    const q = quota(0.6);
    const first = forecasts.reports({ quota: q, account: null });
    expect(first).not.toBeNull();
    expect(first![0]!.key).toBe('Gemini|a');
    expect(forecasts.reports({ quota: quota(0.6), account: null })).toBe(first);
    const moved = forecasts.reports({ quota: quota(0.55), account: null });
    expect(moved).not.toBe(first);
    lowAt = 0.1;
    expect(forecasts.reports({ quota: quota(0.55), account: null })).not.toBe(moved);
    const before = forecasts.reports({ quota: quota(0.55), account: null });
    list.push({ at: new Date().toISOString(), samples: [] } as QuotaSnapshot);
    expect(forecasts.reports({ quota: quota(0.55), account: null })).not.toBe(before);
    expect(forecasts.reports({ quota: null, account: null })).toBeNull();
    expect(new QuotaForecasts({ lowAt: () => 0.2 }).history()).toEqual([]);
  });

  it('works them out again after a minute even when nothing changed', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const forecasts = new QuotaForecasts({ history: () => history, lowAt: () => 0.2 });
    const first = forecasts.reports({ quota: quota(0.6), account: null });
    vi.advanceTimersByTime(30_000);
    expect(forecasts.reports({ quota: quota(0.6), account: null })).toBe(first);
    vi.advanceTimersByTime(31_000);
    expect(forecasts.reports({ quota: quota(0.6), account: null })).not.toBe(first);
  });
});
