import { describe, expect, it } from 'vitest';
import { contextRunway } from '../src/core/runway';
import type { GenerationRecord } from '../src/telemetry/generations';

const rec = (stepIndex: number, contextUsed: number, checkpointIndex = 0): GenerationRecord => ({
  sessionId: 's',
  ordinal: 0,
  stepIndex,
  time: '2026-12-06T10:00:00.000Z',
  model: 'm',
  input: 0,
  cacheRead: 0,
  output: 0,
  thinking: 0,
  contextUsed,
  contextMax: 200_000,
  checkpointIndex,
  retries: 0,
});
/** One turn per ten steps: turn k spans steps 10k..10k+9. */
const turns = (n: number) => Array.from({ length: n }, (_, k) => ({ step: k * 10, endStep: k * 10 + 9 }));
/** Two calls per turn, the turn's last one ending at `sizes[k]`. */
const calls = (sizes: number[], checkpoints: number[] = []) =>
  sizes.flatMap((size, k) => [rec(k * 10, size - 500, checkpoints[k] ?? 0), rec(k * 10 + 5, size, checkpoints[k] ?? 0)]);

describe('context runway', () => {
  it('estimates turns left from the median growth of recent turns, with a quartile range', () => {
    // Growth per turn: 10K, 20K, 10K, 30K, 10K → median 10K, quartiles 10K–20K.
    const sizes = [20_000, 30_000, 50_000, 60_000, 90_000, 100_000];
    const r = contextRunway(calls(sizes), turns(6), { used: 100_000, max: 200_000, running: false })!;
    expect(r).toMatchObject({ samples: 5, perTurn: 10_000, remaining: 100_000, limit: 200_000, limitSource: 'max', turns: 10, low: 5, high: 10 });
    expect(r.needed).toBeUndefined();
  });

  it('leaves out turns that compacted or shrank, and the turn still running', () => {
    // Turn 3 compacts (checkpoint moves) and shrinks; turn 6 is running and would add 80K.
    const sizes = [20_000, 30_000, 40_000, 15_000, 25_000, 35_000, 115_000];
    const cps = [0, 0, 0, 1, 1, 1, 1];
    const r = contextRunway(calls(sizes, cps), turns(7), { used: 115_000, max: 200_000, running: true })!;
    // Usable growths: 10K, 10K (before), 10K, 10K (after); the running turn's 80K is not one of them.
    expect(r.samples).toBe(4);
    expect(r.perTurn).toBe(10_000);
    expect(r.turns).toBe(8);
  });

  it('measures against the size this conversation last compacted at, when that is still ahead', () => {
    const sizes = [100_000, 110_000, 120_000, 130_000];
    const r = contextRunway(calls(sizes), turns(4), { used: 130_000, max: 200_000, lastCompactionAt: 160_000, running: false })!;
    expect(r).toMatchObject({ limit: 160_000, limitSource: 'compaction', remaining: 30_000, turns: 3 });
    // An observed size already passed says nothing about where the next one will be.
    const past = contextRunway(calls(sizes), turns(4), { used: 130_000, max: 200_000, lastCompactionAt: 120_000, running: false })!;
    expect(past).toMatchObject({ limit: 200_000, limitSource: 'max', turns: 7 });
  });

  it('gives no estimate until three usable turns, and says how many more are needed', () => {
    const r = contextRunway(calls([20_000, 30_000]), turns(2), { used: 30_000, max: 200_000, running: false })!;
    expect(r).toMatchObject({ samples: 1, needed: 2, perTurn: 0, remaining: 170_000 });
    expect(r.turns).toBeUndefined();
    expect(contextRunway([], turns(2), { used: 0, max: 200_000, running: false })).toBeUndefined();
    expect(contextRunway(calls([1, 2]), turns(2), { used: 2, max: 0, running: false })).toBeUndefined();
  });

  it('uses only the last eight turns, so an early burst of file reading fades out', () => {
    // Two early 60K jumps, then nine turns of 5K each.
    const sizes = [10_000, 70_000, 130_000];
    for (let k = 0; k < 9; k++) sizes.push(sizes.at(-1)! + 5_000);
    const used = sizes.at(-1)!;
    const r = contextRunway(calls(sizes), turns(sizes.length), { used, max: 1_000_000, running: false })!;
    expect(r.samples).toBe(8);
    expect(r.perTurn).toBe(5_000);
    expect(r.turns).toBe(Math.floor((1_000_000 - used) / 5_000));
  });
});
