import { describe, expect, it } from 'vitest';
import { C_OUT, VOLUME_M3, airflow, rate, steadyState, step } from './model';

describe('classroom CO2 model', () => {
  it('an empty room settles at outdoor air', () => {
    expect(steadyState({ students: 0, windowsOpen: false })).toBe(C_OUT);
    expect(step(1500, 1e7, { students: 0, windowsOpen: true })).toBeCloseTo(C_OUT, 6);
  });

  it('exact step agrees with small Euler steps of dC/dt = NG/V - Q/V (C - Cout)', () => {
    const room = { students: 30, windowsOpen: false };
    let euler = C_OUT;
    for (let i = 0; i < 6000; i++) euler += rate(euler, room) * 0.5;
    expect(step(C_OUT, 3000, room)).toBeCloseTo(euler, 0);
  });

  it('a closed room of 30 rises past 1000 ppm within a lesson; open windows keep it lower', () => {
    const closed = step(C_OUT, 40 * 60, { students: 30, windowsOpen: false });
    expect(closed).toBeGreaterThan(1000);
    expect(steadyState({ students: 30, windowsOpen: true })).toBeLessThan(1000);
    expect(airflow(true)).toBeGreaterThan(airflow(false));
  });

  it('opening windows brings a stuffy room down', () => {
    const c = step(2000, 10 * 60, { students: 30, windowsOpen: true });
    expect(c).toBeLessThan(1150);
    expect(rate(2000, { students: 30, windowsOpen: true }, VOLUME_M3)).toBeLessThan(0);
  });
});
