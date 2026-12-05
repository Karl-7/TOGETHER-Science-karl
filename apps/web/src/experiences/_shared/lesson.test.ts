// The lab lesson's steps, what was seen during them, and how the 3D picture is fitted beside the lesson's panels.
import { describe, expect, it } from 'vitest';
import { SeenLog, StepTracker, framing, mean } from './lesson';

describe('StepTracker: a step is done when it is done in the scene', () => {
  it('starts on the first step and moves on only when the current step holds', () => {
    const s = new StepTracker(['a', 'b', 'c'] as const);
    expect(s.current).toBe('a');
    expect(s.update(() => false, 0)).toBeNull();
    // what a later step asks for does not count while an earlier one is current
    expect(s.update((id) => id === 'b', 1)).toBeNull();
    expect(s.current).toBe('a');
    expect(s.update((id) => id === 'a', 2)).toBe('a');
    expect(s.current).toBe('b');
    expect([0, 1, 2].map((k) => s.state(k))).toEqual(['done', 'current', 'todo']);
  });

  it('moves at most one step a frame, and stops at the end', () => {
    const s = new StepTracker(['a', 'b'] as const);
    expect(s.update(() => true, 1)).toBe('a');
    expect(s.current).toBe('b');
    expect(s.update(() => true, 2)).toBe('b');
    expect(s.finished).toBe(true);
    expect(s.current).toBeNull();
    expect(s.update(() => true, 3)).toBeNull();
    expect(s.index).toBe(2);
  });

  it('remembers when each step began and ended, and forgets on a reset', () => {
    const s = new StepTracker(['a', 'b'] as const);
    s.update(() => false, 5);
    s.update(() => true, 7);
    expect(s.startOf(0)).toBe(5);
    expect(s.startOf(1)).toBe(7);
    expect(s.doneAt).toEqual([7, null]);
    s.reset();
    expect(s.current).toBe('a');
    expect(s.doneAt).toEqual([null, null]);
    expect(s.startOf(0)).toBeNull();
  });
});

describe('SeenLog: what showed during each step', () => {
  it('keeps the distinct values in the order they showed, per step', () => {
    const log = new SeenLog<'a' | 'b', string>();
    for (const v of ['green', 'green', 'red', 'red', 'yellow']) log.note('a', v);
    log.note('b', 'red');
    log.note(null, 'blue');
    expect(log.of('a')).toEqual(['green', 'red', 'yellow']);
    expect(log.of('b')).toEqual(['red']);
    log.clear();
    expect(log.of('a')).toEqual([]);
  });
});

describe('mean', () => {
  it('averages, and is null for nothing', () => {
    expect(mean([1, 2, 6])).toBe(3);
    expect(mean([])).toBeNull();
  });
});

describe('framing: the picture in the room the panels leave', () => {
  const half = (fov: number) => Math.tan((fov * Math.PI) / 360);
  it('frames the whole picture when nothing is laid over it', () => {
    const f = framing(800, 600, { left: 0, right: 0, top: 0, bottom: 0 }, 30, 10, 20);
    expect(f.dx).toBe(0);
    expect(f.dy).toBe(0);
    expect(f.dist).toBeCloseTo(20 / (2 * half(30)), 9); // the height decides on a wide picture
  });

  it('centres the subject in the free room and stands back so it fits there', () => {
    const W = 1200;
    const H = 800;
    const inset = { left: 360, right: 300, top: 0, bottom: 100 };
    const f = framing(W, H, inset, 30, 10, 20);
    expect(f.dx).toBeCloseTo(360 + (W - 660) / 2 - W / 2, 9);
    expect(f.dy).toBeCloseTo((H - 100) / 2 - H / 2, 9);
    // the subject's height takes the free height, no more
    const shown = 2 * half(30) * f.dist * ((H - 100) / H);
    expect(shown).toBeGreaterThanOrEqual(20 - 1e-9);
    const free = framing(W, H, { left: 0, right: 0, top: 0, bottom: 0 }, 30, 10, 20);
    expect(f.dist).toBeGreaterThan(free.dist);
  });

  it('falls back to the whole picture when the panels leave no room', () => {
    const f = framing(400, 300, { left: 250, right: 250, top: 0, bottom: 0 }, 30, 10, 20);
    expect(f.dx).toBe(0);
    expect(Number.isFinite(f.dist)).toBe(true);
  });
});
