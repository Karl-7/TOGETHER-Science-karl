import { describe, expect, it } from 'vitest';
import { RunningStats, mulberry32 } from '../engineering.repeatability-vs-distance/model';
import { AXIS_MM, HALF_VIEW_DEG, cosModel, nearestVisible, readTilted, tiltSpread } from './model';

describe('tilted card model', () => {
  it('square-on, the nearest point is straight ahead', () => {
    expect(nearestVisible(AXIS_MM, 0)).toBeCloseTo(AXIS_MM, 3);
    expect(cosModel(AXIS_MM, 0)).toBe(AXIS_MM);
  });

  it('follows D·cos(tilt) for small tilts', () => {
    for (const a of [5, 10, 15, 19]) {
      expect(nearestVisible(AXIS_MM, a)).toBeCloseTo(cosModel(AXIS_MM, a), 0);
    }
  });

  it('rises above D·cos(tilt) once the nearest point leaves the view or the card', () => {
    expect(nearestVisible(AXIS_MM, 30)).toBeGreaterThan(cosModel(AXIS_MM, 30) + 2);
    for (const a of [45, 60]) {
      expect(nearestVisible(AXIS_MM, a)).toBeGreaterThan(cosModel(AXIS_MM, a) + 10);
      expect(nearestVisible(AXIS_MM, a)).toBeLessThanOrEqual(AXIS_MM);
    }
    // Large card, wide angle: limited by the view edge: D·cos a / cos(a - half view).
    const a = 40;
    const expected = cosModel(AXIS_MM, a) / Math.cos(((a - HALF_VIEW_DEG) * Math.PI) / 180);
    expect(nearestVisible(AXIS_MM, a, 1000)).toBeCloseTo(expected, 0);
  });

  it('spread grows with tilt and readings centre on the nearest point plus bias', () => {
    expect(tiltSpread(AXIS_MM, 45)).toBeGreaterThan(tiltSpread(AXIS_MM, 0));
    const rng = mulberry32(5);
    const s = new RunningStats();
    for (let i = 0; i < 3000; i++) s.add(readTilted(AXIS_MM, 10, rng));
    const near = nearestVisible(AXIS_MM, 10);
    expect(s.mean).toBeGreaterThan(near);
    expect(s.mean).toBeLessThan(near + 10);
  });
});
