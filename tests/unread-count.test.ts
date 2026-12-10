import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/server/logger';
import { createNativeServices } from '../src/server/native-services';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { SessionSummary, Settings } from '../src/shared/api';
import { session } from './helpers';

// Counts what the unread count reads; the reading itself is Antigravity's own parser, unchanged.
const reads = vi.hoisted(() => [] as string[][]);
vi.mock('../src/host/annotations.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/host/annotations.js')>();
  return {
    ...real,
    readAnnotations: async (dir: string, ids: string[]) => {
      reads.push([...ids]);
      return real.readAnnotations(dir, ids);
    },
  };
});

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const id = (n: number) => `c${n.toString().padStart(7, '0')}-1111-4222-8333-444444444444`;
const view = (iso: string) => `last_user_view_time {\n  seconds: ${Date.parse(iso) / 1000}\n}\n`;
const CHANGED = '2026-12-05T10:00:00.000Z';

afterEach(() => {
  vi.useRealTimers();
  reads.length = 0;
});

function setup(count: number) {
  const data = mkdtempSync(join(tmpdir(), 'zerog-unread-'));
  const dir = join(data, 'annotations');
  mkdirSync(dir);
  const list: SessionSummary[] = Array.from({ length: count }, (_, i) => session({ id: id(i), title: `C${i}`, modifiedAt: CHANGED, stepCount: 10 }));
  /** Writes a conversation's annotation file; an old file looks as if it was written long before. */
  const ann = (n: number, text: string, old = true) => {
    const file = join(dir, `${id(n)}.pbtxt`);
    writeFileSync(file, text);
    if (old) utimesSync(file, new Date(Date.now() - 3_600_000), new Date(Date.now() - 3_600_000));
  };
  const settings: Settings = { ...DEFAULT_SETTINGS };
  const services = createNativeServices({
    paths: { appDataDir: data, dataDir: data } as never,
    adapter: { steps: async () => [] } as never,
    telemetry: { metadata: async () => ({ metadata: { generatorMetadata: [] }, stepTimes: new Map() }) } as never,
    settings: { get: () => settings, update: async () => settings } as never,
    tracker: { steps: async () => [] } as never,
    log: quiet,
    routes: new Map(),
    host: async () => ({ quota: null }) as never,
    sessions: async () => list,
    workspacePath: (_l, raw) => raw,
    downloadsDir: data,
  });
  return { services, list, ann };
}

describe('the unread count in the title bar', () => {
  it('reads annotation files only for conversations or files that changed', async () => {
    const { services, list, ann } = setup(30);
    // Half were opened after their last change, half not.
    for (let i = 0; i < 30; i++) ann(i, view(i % 2 ? '2026-12-05T11:00:00.000Z' : '2026-12-05T09:00:00.000Z'));
    vi.useFakeTimers({ toFake: ['Date'] });
    expect((await services.feed(null)).unread).toBe(15);
    expect(reads).toEqual([list.map((s) => s.id)]);

    // The window asks every two seconds: nothing changed, nothing is read.
    for (let t = 0; t < 2; t++) {
      vi.advanceTimersByTime(2_000);
      expect((await services.feed(null)).unread).toBe(15);
    }
    expect(reads).toHaveLength(1);

    // A conversation that changed is read at once, alone.
    list[1] = { ...list[1]!, modifiedAt: '2026-12-05T12:00:00.000Z', stepCount: 11 };
    expect((await services.feed(null)).unread).toBe(16);
    expect(reads.at(-1)).toEqual([id(1)]);

    // Opened in Antigravity: its file is newer than its reading, so it is read again within seconds.
    ann(0, view('2026-12-05T12:30:00.000Z'), false);
    vi.advanceTimersByTime(5_000);
    expect((await services.feed(null)).unread).toBe(15);
    expect(reads.at(-1)).toEqual([id(0)]);
    expect(reads).toHaveLength(3);

    // Twenty seconds on, every file has been looked at again; the unchanged ones are not read.
    vi.advanceTimersByTime(21_000);
    expect((await services.feed(null)).unread).toBe(15);
    expect(reads).toHaveLength(3);

    // Marked unread from Antigravity's menu, which leaves the conversation as it was.
    ann(3, `marked_as_unread: true\n${view('2026-12-05T11:00:00.000Z')}`, false);
    vi.advanceTimersByTime(21_000);
    expect((await services.feed(null)).unread).toBe(16);
    expect(reads.at(-1)).toEqual([id(3)]);
  });

  it('notices a file removed or added, and keeps the conversation open in the window out of the count', async () => {
    const { services, ann } = setup(3);
    ann(0, view('2026-12-05T11:00:00.000Z'));
    vi.useFakeTimers({ toFake: ['Date'] });
    // 1 and 2 were never opened.
    expect((await services.feed(null)).unread).toBe(2);
    expect((await services.feed(id(1))).unread).toBe(1);
    ann(2, view('2026-12-05T11:00:00.000Z'), false);
    vi.advanceTimersByTime(5_000);
    expect((await services.feed(null)).unread).toBe(1);
    expect(reads.at(-1)).toEqual([id(2)]);
  });
});
