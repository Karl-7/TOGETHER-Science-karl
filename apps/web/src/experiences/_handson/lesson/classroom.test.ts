import { describe, expect, it } from 'vitest';
import { groupCount, rotation } from './classroom';

const labels = (p: string, n: number) => Array.from({ length: n }, (_, i) => p + i);

describe('rotation (ported from the lab)', () => {
  it.each([[1, 1], [5, 2], [7, 3], [3, 8], [6, 3]])(
    'with %i groups and %i boards every group measures once and no round exceeds the boards',
    (groups, boards) => {
      const rounds = rotation(labels('g', groups), labels('b', boards));
      expect(rounds).toHaveLength(Math.ceil(groups / boards));
      for (const r of rounds) {
        const used = r.slots.flatMap((s) => (s.board ? [s.board] : []));
        expect(used.length).toBeGreaterThanOrEqual(1);
        expect(used.length).toBeLessThanOrEqual(boards);
        expect(new Set(used).size).toBe(used.length);
      }
      for (let g = 0; g < groups; g++) expect(rounds.filter((r) => r.slots[g]!.board !== null)).toHaveLength(1);
    },
  );

  it('gives nothing without groups or boards', () => {
    expect(rotation([], ['b'])).toEqual([]);
    expect(rotation(['g'], [])).toEqual([]);
  });

  it('numbers rounds from 1 and puts boards on the first groups first', () => {
    expect(rotation(['a', 'b', 'c'], ['x', 'y'])).toEqual([
      { round: 1, slots: [{ group: 'a', board: 'x' }, { group: 'b', board: 'y' }, { group: 'c', board: null }] },
      { round: 2, slots: [{ group: 'a', board: null }, { group: 'b', board: null }, { group: 'c', board: 'x' }] },
    ]);
  });
});

describe('groupCount (ported from the lab)', () => {
  it('rounds up and is zero for unusable numbers', () => {
    expect(groupCount(23, 4)).toBe(6);
    expect(groupCount(0, 4)).toBe(0);
    expect(groupCount(8, 0)).toBe(0);
    expect(groupCount(Number.NaN, 4)).toBe(0);
  });
});
