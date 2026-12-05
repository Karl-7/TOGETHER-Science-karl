import { describe, expect, it } from 'vitest';
import {
  FIND_TOLERANCE,
  HOLD_SECONDS,
  axisPosition,
  mmFromAxis,
  nearness,
  pickMoth,
  roundTrip,
  stepDwell,
} from './model';

describe('echo timing', () => {
  it('returns sooner when the object is closer', () => {
    expect(roundTrip(60)).toBeLessThan(roundTrip(200));
    expect(roundTrip(200)).toBeLessThan(roundTrip(380));
  });

  it('is proportional to the path out and back', () => {
    expect(roundTrip(300)).toBeCloseTo((2 * axisPosition(300)) / 0.6, 6);
  });

  it('maps sensor range onto the axis and back', () => {
    expect(axisPosition(30)).toBeCloseTo(0.1, 6);
    expect(axisPosition(400)).toBeCloseTo(0.9, 6);
    expect(mmFromAxis(axisPosition(215))).toBeCloseTo(215, 6);
    expect(axisPosition(5)).toBe(axisPosition(30));
  });
});

describe('finding the moth', () => {
  it('needs two seconds on target', () => {
    let s = { held: 0, found: false };
    for (let i = 0; i < 90; i++) s = stepDwell(s, 0.02, 200, 205);
    expect(s.found).toBe(false);
    for (let i = 0; i < 30; i++) s = stepDwell(s, 0.02, 200, 205);
    expect(s.found).toBe(true);
    expect(s.held).toBe(HOLD_SECONDS);
  });

  it('drains when the hand slips away, and stays found once found', () => {
    let s = stepDwell({ held: 1, found: false }, 0.5, 200, 200 + FIND_TOLERANCE + 5);
    expect(s.held).toBeCloseTo(0.25, 6);
    s = stepDwell({ held: HOLD_SECONDS, found: true }, 1, 0, 300);
    expect(s.found).toBe(true);
  });

  it('hides the moth inside the reachable range', () => {
    expect(pickMoth(() => 0)).toBeGreaterThanOrEqual(100);
    expect(pickMoth(() => 0.999)).toBeLessThanOrEqual(340);
    expect(nearness(200, 200)).toBe(1);
    expect(nearness(200, 300)).toBeLessThan(0.2);
  });
});
