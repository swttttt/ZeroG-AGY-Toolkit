// The time a build records (scripts/lib.mjs, buildTime): "builtAt" in zerog-manifest.json and
// release.json, and every timestamp in the release zip. SOURCE_DATE_EPOCH when set, else the last
// commit's time, else now, so the same commit builds the same bytes.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildTime, root } from '../scripts/lib.mjs';

describe('the build time', () => {
  it('is SOURCE_DATE_EPOCH (seconds) when it is set', () => {
    expect(buildTime({ SOURCE_DATE_EPOCH: '1700000000' }).toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(buildTime({ SOURCE_DATE_EPOCH: '0' }).getTime()).toBe(0);
  });

  it('refuses a SOURCE_DATE_EPOCH that is not a whole number of seconds', () => {
    for (const bad of ['1.5', '-1', '1e9', ' 1700000000', 'yesterday']) expect(() => buildTime({ SOURCE_DATE_EPOCH: bad }), bad).toThrow(/SOURCE_DATE_EPOCH/);
  });

  it.skipIf(!existsSync(join(root, '.git')))('is the time of the last commit otherwise', () => {
    const committed = Number(execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: root, encoding: 'utf8' }).trim());
    expect(buildTime({}).getTime()).toBe(committed * 1000);
    // Empty counts as not set.
    expect(buildTime({ SOURCE_DATE_EPOCH: '' }).getTime()).toBe(committed * 1000);
  });

  it('is now for a source tree without git history', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zerog-build-time-'));
    try {
      const before = Date.now();
      const at = buildTime({}, dir).getTime();
      expect(at).toBeGreaterThanOrEqual(before);
      expect(at).toBeLessThanOrEqual(Date.now());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
