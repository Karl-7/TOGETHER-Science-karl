import { describe, expect, it } from 'vitest';
import {
  BUDGET,
  CELLS,
  LIQUIDS,
  addVolume,
  cellColor,
  createState,
  flowFor,
  grade,
  liquidAt,
  purity,
  step,
  turbulenceFor,
  type PourState,
} from './model';

function run(rate: number, seconds: number, s: PourState = createState()) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) step(s, rate, dt);
  return s;
}

describe('pour rate', () => {
  it('does not pour until tipped', () => {
    expect(flowFor(0)).toBe(0);
    expect(flowFor(0.05)).toBe(0);
    expect(flowFor(0.1)).toBeGreaterThan(0);
  });
  it('thickens the stream monotonically', () => {
    let prev = 0;
    for (let r = 0.1; r <= 1; r += 0.05) {
      const f = flowFor(r);
      expect(f).toBeGreaterThan(prev);
      prev = f;
    }
  });
  it('is silky when gentle and crashing when fast', () => {
    expect(turbulenceFor(0.3)).toBe(0);
    expect(turbulenceFor(1)).toBe(1);
    expect(turbulenceFor(0.7)).toBeGreaterThan(turbulenceFor(0.5));
  });
});

describe('density layering', () => {
  it('a slow pour stacks syrup, water, oil bottom to top', () => {
    const s = run(0.3, 40);
    expect(s.phase).toBe('done');
    expect(s.volume).toBeCloseTo(BUDGET * 3, 2);
    expect(s.comp[0]).toBeGreaterThan(0.95); // syrup at the bottom
    const top = Math.floor(s.volume * CELLS) - 1;
    expect(s.comp[top * 3 + 2]).toBeGreaterThan(0.95); // oil on top
    expect(purity(s)).toBeGreaterThan(0.95);
    expect(grade(s)).toBe('perfect');
  });
  it('lighter liquid under heavier liquid swaps over', () => {
    const s = createState();
    addVolume(s, LIQUIDS[2]!, 0.1);
    addVolume(s, LIQUIDS[0]!, 0.1);
    for (let i = 0; i < 200; i++) step(s, 0, 1 / 60);
    expect(s.comp[0]).toBeGreaterThan(0.9);
    const top = Math.floor(s.volume * CELLS) - 1;
    expect(s.comp[top * 3 + 2]).toBeGreaterThan(0.9);
  });
});

describe('too fast', () => {
  it('a hurried pour is murky', () => {
    const s = run(0.72, 20);
    expect(s.phase).toBe('done');
    expect(purity(s)).toBeLessThan(0.85);
    expect(grade(s)).toBe('murky');
  });
  it('a moderate pour is less clean than a slow one', () => {
    expect(purity(run(0.6, 20))).toBeLessThan(purity(run(0.3, 40)));
  });
  it('whips up foam', () => {
    const s = run(0.8, 2);
    expect(s.foam).toBeGreaterThan(0.3);
    expect(run(0.3, 2).foam).toBe(0);
  });
  it('foam spills over the rim near the top', () => {
    const s = createState();
    s.volume = 0.75;
    s.foam = 1.1;
    const info = step(s, 0, 1 / 60);
    expect(info.spilled).toBeGreaterThan(0);
    expect(s.spilled).toBeGreaterThan(0);
  });
  it('extreme rate goes boom after a moment, then stops pouring', () => {
    const s = createState();
    let boomed = false;
    for (let i = 0; i < 180; i++) boomed = step(s, 1, 1 / 60).boomed || boomed;
    expect(boomed).toBe(true);
    expect(s.phase).toBe('boom');
    expect(grade(s)).toBe('murky');
    const v = s.volume;
    step(s, 0.5, 1 / 60);
    expect(s.volume).toBe(v);
  });
  it('a brief burst recovers without a boom', () => {
    const s = createState();
    run(1, 0.5, s);
    run(0.3, 3, s);
    expect(s.phase).not.toBe('boom');
    expect(s.boom).toBe(0);
  });
});

describe('colour', () => {
  it('pure cells show the liquid colour, mixed cells go murky', () => {
    const s = createState();
    addVolume(s, LIQUIDS[1]!, 0.05);
    expect(cellColor(s, 0)).toEqual(liquidAt(1).color);
    const t = createState();
    t.fill[0] = t.fill[1] = 1 / CELLS;
    t.comp.set([0.34, 0.33, 0.33]);
    const c = cellColor(t, 0);
    expect(c[2]).toBeLessThan(liquidAt(1).color[2]!);
  });
});
