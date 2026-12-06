import { describe, expect, it } from 'vitest';
import { barLabeled, niceMax } from '../ui/src/charts/charts';

describe('barLabeled', () => {
  it('always labels the newest bar, so today never goes unnamed', () => {
    // 30 days, every third labelled: the last one (today) is, the first is not.
    const labelled = Array.from({ length: 30 }, (_, i) => i).filter((i) => barLabeled(i, 30, 3));
    expect(labelled.at(-1)).toBe(29);
    expect(labelled).toHaveLength(10);
    expect(barLabeled(0, 30, 3)).toBe(false);
    expect(Array.from({ length: 5 }, (_, i) => barLabeled(i, 5, 1))).toEqual([true, true, true, true, true]);
  });
});

describe('niceMax', () => {
  it('rounds up to a step whose quarters are round', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(7)).toBe(8);
    expect(niceMax(1_900_000)).toBe(2_000_000);
    expect(niceMax(1_050_000)).toBe(1_200_000);
  });
  it('keeps a 512K context window in the top fifth of the line chart', () => {
    expect(niceMax(512_000, [1, 1.2, 1.5, 2, 3, 4, 5, 6, 8, 10])).toBe(600_000);
  });
});
