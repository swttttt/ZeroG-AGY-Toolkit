import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountSwitcher } from '../src/server/account-switch';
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
    // A file where the data folder should be: every write fails.
    const notDir = join(mkdtempSync(join(tmpdir(), 'zerog-bg-')), 'file');
    writeFileSync(notDir, 'x');
    const warn = vi.fn();
    const h = new QuotaHistory(notDir, { warn });
    await h.load();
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
