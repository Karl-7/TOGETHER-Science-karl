import { describe, expect, it } from 'vitest';
import {
  CRACK_DRIFT,
  FLOORS_MAX,
  FLOORS_MIN,
  FREQ_MAX,
  FREQ_MIN,
  PGA_MAX,
  clampFloors,
  heightOf,
  makeCracks,
  makeTower,
  naturalFreq,
  pgaOf,
  setFloors,
  steadySway,
  stepTower,
} from './model';
import { meta } from './meta';
import { floorsFromDistance, freqFromKnob, quakeFeedback, resonanceOf, seismoLights } from './feedback';

describe('earthquake tower model', () => {
  it('natural frequency is about 10 / storeys', () => {
    expect(naturalFreq(10)).toBeCloseTo(1, 6);
    expect(naturalFreq(2)).toBeCloseTo(5, 6);
    expect(naturalFreq(30)).toBeCloseTo(1 / 3, 6);
  });

  it('keeps floors between 2 and 30', () => {
    expect(clampFloors(0)).toBe(FLOORS_MIN);
    expect(clampFloors(99)).toBe(FLOORS_MAX);
    expect(clampFloors(7.4)).toBe(7);
  });

  it('maps shake strength to a peak ground acceleration in g', () => {
    expect(pgaOf(0)).toBe(0);
    expect(pgaOf(1)).toBeCloseTo(0.6, 6);
    expect(pgaOf(0.5)).toBeGreaterThan(0.2);
  });

  it('resonates when the shaking matches the natural frequency', () => {
    const atResonance = steadySway(10, false, 0.2, 1);
    const off = steadySway(10, false, 0.2, 3);
    expect(atResonance).toBeGreaterThan(off * 8);
    // A damped single mode at resonance: about A / (2 zeta w^2), i.e. roughly half a metre here.
    expect(atResonance).toBeGreaterThan(0.3);
    expect(atResonance).toBeLessThan(0.8);
  });

  it('base isolation strongly reduces the sway that reaches the building', () => {
    for (const floors of [4, 10, 20]) {
      const f = naturalFreq(floors);
      const fixed = steadySway(floors, false, 0.2, f);
      const isolated = steadySway(floors, true, 0.2, f);
      expect(isolated).toBeLessThan(fixed * 0.3);
    }
  });

  it('cracks above the drift limit but never collapses, and a new height starts sound', () => {
    const t = makeTower(10);
    for (let i = 0; i < 60 * 40; i++) stepTower(t, 1 / 60, 0.5, 1);
    expect(t.damage).toBeGreaterThan(0.5);
    expect(t.damage).toBeLessThanOrEqual(1);
    expect(Number.isFinite(t.xs)).toBe(true);
    setFloors(t, 12);
    expect(t.damage).toBe(0);
    expect(t.swayPeak).toBe(0);
  });

  it('gentle shaking off resonance leaves the walls uncracked', () => {
    const t = makeTower(10);
    for (let i = 0; i < 60 * 20; i++) stepTower(t, 1 / 60, 0.05, 4);
    expect(t.damage).toBe(0);
    expect(t.swayPeak / heightOf(10)).toBeLessThan(CRACK_DRIFT);
  });

  it('cracks are deterministic and sit inside the building', () => {
    const a = makeCracks(12);
    expect(makeCracks(12)).toEqual(a);
    for (const c of a) {
      expect(c.storey).toBeGreaterThanOrEqual(0);
      expect(c.storey).toBeLessThan(12);
      for (const p of c.pts) expect(p >= 0 && p <= 1).toBe(true);
    }
  });

  it('is free play: an open prompt and no goal', () => {
    expect(meta.prompt).toBe('Try: shake the board, turn the knob to the building rhythm, press the button');
    expect('goal' in meta).toBe(false);
  });
});

describe('board feedback', () => {
  const state = { pga: 0, history: [0, 0, 0], freq: 1, floors: 10, isolated: false, drift: 0, damage: 0, newCracks: 0 };
  const bright = (c: unknown) => (c as number[]).reduce((a, b) => a + b, 0);
  it('draws a seismograph: taller bars light more rows, bottom row first', () => {
    const calm = seismoLights([0, 0, 0]);
    const strong = seismoLights([0.2, 0.6, 1]);
    expect(strong.map(bright).reduce((a, b) => a + b)).toBeGreaterThan(calm.map(bright).reduce((a, b) => a + b));
    // Right column full: the top row (index 2) is lit; left column weak: its top row (index 0) stays dim.
    expect(bright(strong[2])).toBeGreaterThan(bright(strong[0]) * 3);
    expect(bright(strong[8])).toBeGreaterThan(bright(strong[6]));
  });
  it('rumbles with the ground, beeps on a new crack and reports ground and drift', () => {
    const q = quakeFeedback({ ...state, pga: PGA_MAX });
    expect(q.noise).toBe(1);
    expect(quakeFeedback(state).noise).toBe(0);
    expect(quakeFeedback(state).beep).toBeUndefined();
    expect(quakeFeedback({ ...state, newCracks: 1 }).beep).toBeDefined();
    expect(quakeFeedback({ ...state, pga: 0.3, drift: 0.0123 }).screen!.note).toContain('1.23%');
  });
  it('resonance is 1 at the natural frequency and the knob and hand map onto the ranges', () => {
    expect(resonanceOf(naturalFreq(10), 10)).toBe(1);
    expect(resonanceOf(naturalFreq(10) * 4, 10)).toBe(0);
    expect(freqFromKnob(0.5, 500, 1000)).toBeCloseTo(Math.sqrt(FREQ_MIN * FREQ_MAX), 6);
    expect(freqFromKnob(5, 500, 1000)).toBeCloseTo(FREQ_MAX, 6);
    expect(floorsFromDistance(0)).toBe(FLOORS_MIN);
    expect(floorsFromDistance(1)).toBe(FLOORS_MAX);
    // Held at a boundary, the jitter does not change the count: it takes a whole floor's height.
    const mid = (k: number) => (k + 0.5 - FLOORS_MIN) / (FLOORS_MAX - FLOORS_MIN);
    const k = FLOORS_MIN + 1;
    expect(floorsFromDistance(mid(k) + 0.001, k)).toBe(k);
    expect(floorsFromDistance(mid(k) - 0.001, k + 1)).toBe(k + 1);
    expect(floorsFromDistance(mid(k + 1) + 0.001, k)).toBe(k + 2);
  });
});
