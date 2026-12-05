import { describe, expect, it } from 'vitest';
import { CAPACITY, CELLS, LIQUIDS, addVolume, createState, flowFor, mixColor, mixedness, step, totals, turbulenceFor, type PourState } from './model';
import { fillLights, liquidFromKnob, pourFeedback, rowColors, thirdsOf } from './feedback';

const HONEY = 0;
const WATER = 1;
const OIL = 2;

function pour(s: PourState, idx: number, rate: number, seconds: number) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) step(s, idx, rate, dt);
  return s;
}
const rest = (s: PourState, seconds: number) => pour(s, WATER, 0, seconds);
const frac = (s: PourState, cell: number, idx: number) => {
  const f = s.vol[cell * 3]! + s.vol[cell * 3 + 1]! + s.vol[cell * 3 + 2]!;
  return f > 0 ? s.vol[cell * 3 + idx]! / f : 0;
};
const topFilled = (s: PourState) => Math.floor((s.volume / CAPACITY) * CELLS) - 1;

describe('pour rate', () => {
  it('does not pour until tipped', () => {
    expect(flowFor(0)).toBe(0);
    expect(flowFor(0.04)).toBe(0);
    expect(flowFor(0.1)).toBeGreaterThan(0);
  });
  it('flows faster the further it is tipped', () => {
    let prev = 0;
    for (let r = 0.1; r <= 1; r += 0.05) {
      const f = flowFor(r);
      expect(f).toBeGreaterThan(prev);
      prev = f;
    }
  });
  it('honey leaves the jug more slowly than water', () => {
    expect(flowFor(0.6, LIQUIDS[HONEY])).toBeLessThan(flowFor(0.6, LIQUIDS[WATER]));
  });
  it('is silky when gentle and churning when fast', () => {
    expect(turbulenceFor(0.3)).toBe(0);
    expect(turbulenceFor(1)).toBeCloseTo(1, 5);
    expect(turbulenceFor(0.7)).toBeGreaterThan(turbulenceFor(0.5));
  });
});

describe('volume', () => {
  it('conserves every liquid while it settles and mixes', () => {
    const s = createState();
    pour(s, HONEY, 0.5, 3);
    pour(s, OIL, 0.9, 1.5);
    pour(s, WATER, 0.95, 1.5);
    const before = totals(s);
    rest(s, 4);
    const after = totals(s);
    for (let c = 0; c < 3; c++) expect(after[c]).toBeCloseTo(before[c]!, 1);
    expect(after[0] + after[1] + after[2]).toBeCloseTo(s.volume, 1);
  });
  it('stops at the 500 mL mark', () => {
    const s = createState();
    const info = pour(s, WATER, 1, 20) && step(s, WATER, 1, 1 / 60);
    expect(s.volume).toBeCloseTo(CAPACITY, 3);
    expect(info.full).toBe(true);
    expect(info.flow).toBe(0);
  });
});

describe('density layering', () => {
  it('a slow pour in any order settles honey, water, oil from the bottom up', () => {
    const s = createState();
    pour(s, OIL, 0.25, 8);
    pour(s, WATER, 0.25, 8);
    pour(s, HONEY, 0.3, 14);
    rest(s, 6);
    expect(frac(s, 0, HONEY)).toBeGreaterThan(0.95);
    expect(frac(s, topFilled(s), OIL)).toBeGreaterThan(0.95);
    expect(mixedness(s)).toBeLessThan(0.08);
  });
  it('honey poured gently onto water sinks to the bottom', () => {
    const s = createState();
    pour(s, WATER, 0.3, 10);
    pour(s, HONEY, 0.3, 6);
    rest(s, 2);
    expect(frac(s, 0, HONEY)).toBeGreaterThan(0.9);
    expect(frac(s, topFilled(s), WATER)).toBeGreaterThan(0.9);
  });
  it('a lighter layer placed under a heavier one swaps over', () => {
    const s = createState();
    addVolume(s, OIL, 60);
    addVolume(s, HONEY, 60);
    rest(s, 4);
    expect(frac(s, 0, HONEY)).toBeGreaterThan(0.9);
    expect(frac(s, topFilled(s), OIL)).toBeGreaterThan(0.9);
  });
});

describe('pouring fast', () => {
  it('a fast pour mixes more than a slow one', () => {
    const slow = createState();
    pour(slow, HONEY, 0.4, 6);
    pour(slow, WATER, 0.3, 8);
    const fast = createState();
    pour(fast, HONEY, 0.4, 6);
    pour(fast, WATER, 0.95, 2);
    expect(mixedness(fast)).toBeGreaterThan(mixedness(slow) + 0.05);
    expect(Math.max(...fast.disp)).toBeGreaterThan(0.3);
  });
  it('oil stirred into water separates again; honey stirred into water stays blended longer', () => {
    const oil = createState();
    pour(oil, WATER, 0.3, 6);
    pour(oil, OIL, 1, 1.5);
    const oilMixed = mixedness(oil);
    rest(oil, 6);
    expect(mixedness(oil)).toBeLessThan(oilMixed * 0.5);

    const honey = createState();
    pour(honey, HONEY, 0.5, 4);
    pour(honey, WATER, 1, 1.5);
    const honeyMixed = mixedness(honey);
    rest(honey, 6);
    expect(mixedness(honey)).toBeGreaterThan(honeyMixed * 0.5);
  });
  it('the cloudiness clears with time', () => {
    const s = createState();
    pour(s, WATER, 0.3, 4);
    pour(s, OIL, 1, 1);
    const peak = Math.max(...s.disp);
    rest(s, 6);
    expect(Math.max(...s.disp)).toBeLessThan(peak * 0.3);
  });
});

describe('colour', () => {
  it('a pure cell shows its liquid colour', () => {
    const s = createState();
    addVolume(s, WATER, 5);
    const [r, g, b] = mixColor(s, 0);
    expect([Math.round(r), Math.round(g), Math.round(b)]).toEqual(LIQUIDS[WATER]!.color);
  });
  it('a stirred oil and water cell turns pale', () => {
    const s = createState();
    addVolume(s, WATER, 3);
    addVolume(s, OIL, 3);
    s.disp[0] = 1;
    const milky = mixColor(s, 0);
    s.disp[0] = 0;
    const clear = mixColor(s, 0);
    expect(milky[0] + milky[1] + milky[2]).toBeGreaterThan(clear[0] + clear[1] + clear[2]);
  });
});

describe('board feedback', () => {
  const sum = (c: unknown) => (c as number[]).reduce((a, b) => a + b, 0);
  it('fills the grid from the bottom in the colours of the layers', () => {
    const s = createState();
    pour(s, HONEY, 0.4, 30);
    pour(s, WATER, 0.2, 20);
    const rows = rowColors(s);
    expect(rows[0]).not.toBeNull();
    const low = fillLights(s.volume * 0.4, rows);
    const high = fillLights(s.volume, rows);
    // Cells 6..8 are the bottom row, 0..2 the top row.
    expect(sum(low[7])).toBeGreaterThan(sum(low[1]));
    expect(low.map(sum).reduce((a, b) => a + b)).toBeLessThan(high.map(sum).reduce((a, b) => a + b));
    expect(rowColors(createState())).toEqual([null, null, null]);
  });
  it('raises the pouring note as the beaker fills, is silent when not pouring, and beeps at each third', () => {
    const base = { rows: [null, null, null], turbulence: 0.2, liquid: LIQUIDS[WATER]!, crossed: 0, full: false, flowMax: 80 };
    const early = pourFeedback({ ...base, volume: 50, flow: 20 });
    const late = pourFeedback({ ...base, volume: 450, flow: 20 });
    expect(late.tone!.f).toBeGreaterThan(early.tone!.f);
    expect(pourFeedback({ ...base, volume: 50, flow: 0 }).tone).toBeNull();
    expect(pourFeedback({ ...base, volume: 50, flow: 0, crossed: 1 }).beep).toBeDefined();
    expect(thirdsOf(0)).toBe(0);
    expect(thirdsOf(CAPACITY)).toBe(3);
    expect(early.screen!.title).toBe('WATER');
    expect(early.screen!.big).toBe('50 mL');
    expect(early.picture!.kind).toBe('V');
    expect(early.picture!.fields.bl).toBeCloseTo(0.1, 6);
    expect(early.picture!.fields.sg).toBe(true);
    expect(pourFeedback({ ...base, volume: 500, flow: 0, full: true }).picture!.fields.sg).toBe(false);
  });
  it('picks a liquid one detent at a time, starting from water', () => {
    expect(liquidFromKnob(0.5, 6)).toBe(1);
    expect(liquidFromKnob(0.5 - 1 / 6, 6)).toBe(0);
    expect(liquidFromKnob(0.5 + 1 / 6, 6)).toBe(2);
    expect(liquidFromKnob(1, 6)).toBe(2);
    expect(liquidFromKnob(0, 6)).toBe(0);
  });
});
