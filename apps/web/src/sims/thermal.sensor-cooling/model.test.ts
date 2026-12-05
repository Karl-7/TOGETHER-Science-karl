import { describe, expect, it } from 'vitest';
import { K_LID, K_OPEN, coolingConstant, minutesToReach, rate, step, temperature } from './model';

describe('Newton cooling model', () => {
  it('starts at T0 and approaches room temperature', () => {
    expect(temperature(0, 90, 22, K_OPEN)).toBe(90);
    expect(temperature(1000, 90, 22, K_OPEN)).toBeCloseTo(22, 6);
  });

  it('cooling slows down as the drink nears room temperature', () => {
    expect(Math.abs(rate(80, 22, false))).toBeGreaterThan(Math.abs(rate(40, 22, false)));
    const first = 90 - temperature(10, 90, 22, K_OPEN);
    const later = temperature(30, 90, 22, K_OPEN) - temperature(40, 90, 22, K_OPEN);
    expect(first).toBeGreaterThan(2 * later);
  });

  it('stepping in pieces equals the closed form', () => {
    let t = 90;
    for (let i = 0; i < 30; i++) t = step(t, 1, 22, false);
    expect(t).toBeCloseTo(temperature(30, 90, 22, K_OPEN), 9);
  });

  it('a lid keeps it hot for longer', () => {
    expect(coolingConstant(true)).toBe(K_LID);
    expect(minutesToReach(60, 90, 22, true)).toBeGreaterThan(minutesToReach(60, 90, 22, false));
    expect(minutesToReach(95, 90, 22, false)).toBe(0);
    expect(minutesToReach(10, 90, 22, false)).toBe(Infinity);
  });
});
