import { describe, expect, it } from 'vitest';
import { REFLECTANCE, RunningStats, missedShare, mulberry32, readSensor } from './model';

describe('dark target model', () => {
  it('dark card returns gaps and wider spread than a light card at the same distance', () => {
    const rngA = mulberry32(11);
    const rngB = mulberry32(11);
    const light = new RunningStats();
    const dark = new RunningStats();
    for (let i = 0; i < 3000; i++) {
      light.add(readSensor(500, 'light', rngA));
      dark.add(readSensor(500, 'dark', rngB));
    }
    expect(light.missed).toBe(0);
    expect(dark.missed).toBeGreaterThan(200);
    expect(dark.sd).toBeGreaterThan(2 * light.sd);
  });

  it('reports the share of empty readings', () => {
    expect(missedShare(0, 0)).toBe(0);
    expect(missedShare(3, 12)).toBe(0.25);
    expect(REFLECTANCE.dark).toBeLessThan(REFLECTANCE.light);
  });
});
