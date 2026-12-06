import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/server/logger';
import { SystemNotifier, type ContextReading } from '../src/server/notifier';
import { DEFAULT_SETTINGS } from '../src/server/store/settings';
import type { HostSnapshot, SessionSummary, Settings, SystemNotice, SystemNotifyResult } from '../src/shared/api';
import { SESSION_ID, session } from './helpers';

const quiet = createLogger('error', 50, { ...console, log: () => {}, error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
const OTHER = '99999999-2222-4333-8444-555555555555';
const running = (id: string, steps: number, title = 'Report') => session({ id, title, running: true, stepCount: steps });

const host = (remaining: number, window = '5h'): HostSnapshot => ({
  connection: { connected: true } as never,
  account: { email: 'a@b.c' } as never,
  quota: [{ name: 'Gemini Models', description: '', buckets: [{ id: `g-${window}`, label: window, window, remainingFraction: remaining }] }],
  models: [],
  sidecars: [],
  fetchedAt: '',
});

function rig(over: { settings?: Partial<Settings>; deliver?: (n: SystemNotice[]) => Promise<SystemNotifyResult> } = {}) {
  const state = {
    remaining: 0.5,
    sessions: [] as SessionSummary[],
    context: new Map<string, number>(),
    contextCalls: 0,
    delivered: [] as SystemNotice[][],
    now: 0,
    settings: { ...DEFAULT_SETTINGS, ...over.settings } as Settings,
  };
  const notifier = new SystemNotifier({
    settings: () => state.settings,
    host: async () => host(state.remaining),
    sessions: async () => state.sessions,
    context: async (s): Promise<ContextReading | null> => {
      state.contextCalls++;
      const u = state.context.get(s.id);
      return u === undefined ? null : { utilization: u };
    },
    deliver:
      over.deliver ??
      (async (n) => {
        state.delivered.push(n);
        return 'shown';
      }),
    log: quiet,
    now: () => state.now,
  });
  /** Advances past the quota interval and runs one tick. */
  const tick = async () => {
    state.now += 31_000;
    return notifier.tick();
  };
  return { state, notifier, tick };
}

describe('system notifier: quota', () => {
  it('starts from a baseline, then tells about a drop to the threshold and a refill', async () => {
    const { state, tick } = rig();
    state.remaining = 0.1;
    expect(await tick()).toEqual([]);
    state.remaining = 0.5;
    expect(await tick()).toEqual([{ kind: 'quota-recovered', group: 'Gemini Models', window: '5h', remaining: 0.5 }]);
    state.remaining = 0.18;
    expect(await tick()).toEqual([{ kind: 'quota-low', group: 'Gemini Models', window: '5h', remaining: 0.18 }]);
    // Still low: no repeat.
    state.remaining = 0.15;
    expect(await tick()).toEqual([]);
    expect(state.delivered).toHaveLength(2);
  });

  it('reads the host at most every 30 s', async () => {
    const { state, notifier, tick } = rig();
    await tick();
    state.remaining = 0.1;
    state.now += 5_000;
    expect(await notifier.tick()).toEqual([]);
    state.now += 26_000;
    expect((await notifier.tick()).map((n) => n.kind)).toEqual(['quota-low']);
  });

  it('turned off forgets the baseline, so turning it on again never reports an old change', async () => {
    const { state, tick } = rig();
    await tick();
    state.settings = { ...state.settings, systemNotify: { quota: false, context: true } };
    state.remaining = 0.1;
    expect(await tick()).toEqual([]);
    state.settings = { ...state.settings, systemNotify: { quota: true, context: true } };
    expect(await tick()).toEqual([]);
    state.remaining = 0.5;
    expect((await tick()).map((n) => n.kind)).toEqual(['quota-recovered']);
  });
});

describe('system notifier: context', () => {
  it('tells once when a running conversation reaches 85%, and again only after it drops below 70%', async () => {
    const { state, tick } = rig({ settings: { systemNotify: { quota: false, context: true } } });
    state.sessions = [running(SESSION_ID, 10)];
    state.context.set(SESSION_ID, 0.6);
    expect(await tick()).toEqual([]);
    state.sessions = [running(SESSION_ID, 12)];
    state.context.set(SESSION_ID, 0.86);
    expect(await tick()).toEqual([{ kind: 'context', sessionId: SESSION_ID, title: 'Report', utilization: 0.86 }]);
    state.sessions = [running(SESSION_ID, 14)];
    state.context.set(SESSION_ID, 0.8);
    expect(await tick()).toEqual([]);
    state.sessions = [running(SESSION_ID, 16)];
    state.context.set(SESSION_ID, 0.9);
    expect(await tick()).toEqual([]);
    // A compaction brings it down; reaching the mark again is news.
    state.sessions = [running(SESSION_ID, 18)];
    state.context.set(SESSION_ID, 0.3);
    expect(await tick()).toEqual([]);
    state.sessions = [running(SESSION_ID, 20)];
    state.context.set(SESSION_ID, 0.88);
    expect((await tick()).map((n) => n.kind)).toEqual(['context']);
  });

  it('never notifies on the first look, but does for a conversation that starts running later', async () => {
    const { state, tick } = rig({ settings: { systemNotify: { quota: false, context: true } } });
    state.sessions = [running(SESSION_ID, 10)];
    state.context.set(SESSION_ID, 0.95);
    expect(await tick()).toEqual([]);
    state.sessions = [running(SESSION_ID, 10), running(OTHER, 3, 'Other')];
    state.context.set(OTHER, 0.9);
    expect(await tick()).toEqual([{ kind: 'context', sessionId: OTHER, title: 'Other', utilization: 0.9 }]);
  });

  it('skips conversations whose steps did not change and ignores idle ones', async () => {
    const { state, tick } = rig({ settings: { systemNotify: { quota: false, context: true } } });
    state.sessions = [running(SESSION_ID, 10), session({ id: OTHER, running: false, stepCount: 50 })];
    state.context.set(SESSION_ID, 0.5);
    state.context.set(OTHER, 0.99);
    await tick();
    await tick();
    expect(state.contextCalls).toBe(1);
    expect(state.delivered).toEqual([]);
  });
});

describe('system notifier: delivery', () => {
  it('keeps going when delivery fails and caps a burst', async () => {
    let calls = 0;
    const { state, tick } = rig({
      settings: { systemNotify: { quota: false, context: true } },
      deliver: async () => {
        calls++;
        throw new Error('window gone');
      },
    });
    const ids = Array.from({ length: 6 }, (_, i) => `${i}1111111-2222-4333-8444-555555555555`);
    state.sessions = ids.map((id) => running(id, 1));
    await tick();
    state.sessions = ids.map((id) => running(id, 2));
    for (const id of ids) state.context.set(id, 0.9);
    expect(await tick()).toHaveLength(4);
    expect(calls).toBe(1);
  });
});
