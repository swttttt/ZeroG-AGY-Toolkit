import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountSwitcher } from '../src/server/account-switch';
import { shutDown } from '../src/server/shutdown';
import { QuotaHistory } from '../src/server/store/quota-history';
import type { QuotaGroup } from '../src/shared/api';

/** An unhandled rejection in a timer ends the service; vitest fails the run on one too. */
afterEach(() => vi.useRealTimers());

const group = (remaining: number): QuotaGroup => ({
  name: 'Gemini Models',
  description: 'Models within this group: Gemini',
  buckets: [{ id: 'g-5h', label: '5h', window: '5h', remainingFraction: remaining, resetTime: '2026-12-06T15:00:00Z' }],
});

describe('work done in the background that fails', () => {
  it('a quota history that cannot be saved is logged, not thrown', async () => {
    // Loaded from a real folder, then a file takes the folder's place: every write fails. (Reading
    // through a file fails differently per system — ENOENT on Windows, ENOTDIR elsewhere — so the
    // load happens before.)
    const dataDir = join(mkdtempSync(join(tmpdir(), 'zerog-bg-')), 'data');
    mkdirSync(dataDir);
    const warn = vi.fn();
    const h = new QuotaHistory(dataDir, { warn });
    await h.load();
    rmSync(dataDir, { recursive: true });
    writeFileSync(dataDir, 'x');
    vi.useFakeTimers();
    expect(h.record([group(0.5)], 'a@example.com', Date.parse('2026-12-06T10:00:00Z'))).toBe(true);
    await vi.advanceTimersByTimeAsync(2500);
    vi.useRealTimers();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('quota', expect.stringMatching(/history not saved/)));
  });

  it('an account switch check that fails is logged and tried again', async () => {
    const warn = vi.fn();
    vi.useFakeTimers();
    const sw = new AccountSwitcher({ log: { warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() } } as unknown as ConstructorParameters<typeof AccountSwitcher>[0]);
    const tick = vi.spyOn(sw, 'tick').mockRejectedValue(new Error('job file locked'));
    sw.watch();
    await vi.advanceTimersByTimeAsync(6100);
    expect(tick).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith('accounts', expect.stringMatching(/job file locked/));
    sw.stop();
  });
});

describe('shutting down', () => {
  const exits = () => {
    const at: number[] = [];
    const t0 = Date.now();
    return { at, exit: () => at.push(Date.now() - t0) };
  };

  it('writes what is still waiting for its debounce before the process ends', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'zerog-exit-'));
    const h = new QuotaHistory(dataDir);
    await h.load();
    expect(h.record([group(0.4)], 'a@example.com', Date.parse('2026-12-06T10:00:00Z'))).toBe(true);
    // The write waits two seconds for more readings: nothing is on disk yet.
    const file = join(dataDir, 'quota-history.json');
    expect(existsSync(file)).toBe(false);
    const stopped = vi.fn();
    const { at, exit } = exits();
    // No connection is open: the server closes at once, and used to end the process right away.
    await shutDown({ stop: stopped, settle: () => [h.flush()], close: (done) => done(), exit });
    expect(stopped).toHaveBeenCalledOnce();
    expect(at).toHaveLength(1);
    expect(JSON.parse(readFileSync(file, 'utf8')).snapshots).toHaveLength(1);
  });

  it('waits for slow writes, but never longer than the limit, and a failed one does not stop it', async () => {
    const slow = exits();
    await shutDown({ stop: () => {}, settle: () => [new Promise((r) => setTimeout(r, 80)), Promise.reject(new Error('disk full'))], close: (done) => done(), exit: slow.exit, limitMs: 2000 });
    expect(slow.at).toHaveLength(1);
    expect(slow.at[0]).toBeGreaterThanOrEqual(70);

    const hung = exits();
    void shutDown({
      stop: () => {
        throw new Error('a timer that was never set');
      },
      settle: () => [new Promise(() => {})],
      close: (done) => done(),
      exit: hung.exit,
      limitMs: 100,
    });
    await vi.waitFor(() => expect(hung.at).toHaveLength(1), { timeout: 2000 });
    expect(hung.at[0]).toBeGreaterThanOrEqual(90);
  });
});
