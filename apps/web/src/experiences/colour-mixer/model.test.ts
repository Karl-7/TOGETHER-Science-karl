import { describe, expect, it } from 'vitest';
import {
  MATCH_TOLERANCE,
  TARGETS,
  applyKnob,
  closeness,
  dialAngle,
  distance,
  isMatch,
  lampSize,
  levelFromPointer,
  mix,
  nextChannel,
  targetAt,
  type KnobState,
  type Rgb,
} from './model';

describe('additive mixing', () => {
  it('red + green is yellow, all three is white', () => {
    expect(mix([1, 1, 0])).toEqual([1, 1, 0]);
    expect(mix([1, 1, 1])).toEqual([1, 1, 1]);
    expect(mix([2, -1, 0.5])).toEqual([1, 0, 0.5]);
  });
});

describe('colour match', () => {
  const target: Rgb = [1, 0.5, 0];
  it('accepts a close colour and rejects a far one', () => {
    expect(isMatch([0.95, 0.55, 0.04], target)).toBe(true);
    expect(isMatch([1, 0.2, 0], target)).toBe(false);
  });
  it('tolerance is inclusive at the edge', () => {
    const edge: Rgb = [1, 0.5 + MATCH_TOLERANCE * Math.sqrt(3), 0];
    expect(distance(edge, target)).toBeCloseTo(MATCH_TOLERANCE, 6);
    expect(isMatch(edge, target)).toBe(true);
  });
  it('closeness grows as colours approach', () => {
    expect(closeness(target, target)).toBe(1);
    expect(closeness([0, 0, 1], target)).toBeLessThan(closeness([0.9, 0.5, 0], target));
  });
  it('every target is reachable and distinct', () => {
    for (const t of TARGETS) expect(t.rgb.every((v) => v >= 0 && v <= 1)).toBe(true);
    for (let i = 0; i < TARGETS.length; i++)
      for (let j = i + 1; j < TARGETS.length; j++) expect(distance(TARGETS[i]!.rgb, TARGETS[j]!.rgb)).toBeGreaterThan(MATCH_TOLERANCE * 2);
    expect(targetAt(TARGETS.length)!.name).toBe(TARGETS[0]!.name);
    expect(targetAt(-1)!.name).toBe(TARGETS[TARGETS.length - 1]!.name);
  });
});

describe('one knob, three lights', () => {
  it('does not jump when the light changes, then follows the knob', () => {
    let st: KnobState = { selected: 0, anchor: null };
    let levels: Rgb = [0.8, 0, 0];
    st = nextChannel(st, 0.8);
    expect(st.selected).toBe(1);
    let r = applyKnob(st, levels, 0.81);
    expect(r.levels).toEqual(levels);
    r = applyKnob(r.state, levels, 0.4);
    expect(r.levels).toEqual([0.8, 0.4, 0]);
    levels = r.levels;
    r = applyKnob(r.state, levels, 0.45);
    expect(r.levels[1]).toBe(0.45);
  });
  it('cycles back to red', () => {
    let st: KnobState = { selected: 2, anchor: null };
    st = nextChannel(st, 0);
    expect(st.selected).toBe(0);
  });
});

describe('dials', () => {
  it('maps level to angle and back', () => {
    expect(dialAngle(0)).toBe(-135);
    expect(dialAngle(1)).toBe(135);
    expect(levelFromPointer(0, -1, 0)).toBeCloseTo(0.5, 6);
    expect(levelFromPointer(1, 0, 0)).toBeCloseTo(0.8333333, 5);
    expect(levelFromPointer(0, 1, 0.9)).toBe(1);
    expect(levelFromPointer(0, 1, 0.1)).toBe(0);
  });
});

describe('lamp size', () => {
  it('grows with the stage but stays inside a phone width', () => {
    expect(lampSize(360).w).toBeLessThan(lampSize(1200).w);
    expect(lampSize(360).w).toBeLessThanOrEqual(44);
    expect(lampSize(1440).w).toBeLessThanOrEqual(56);
  });
  it('keeps the lens inside the head', () => {
    for (const w of [320, 390, 700, 1024, 1440]) {
      const s = lampSize(w);
      expect(s.lens * 2).toBeLessThan(s.w);
      expect(s.h).toBeGreaterThan(s.lens);
    }
  });
});
