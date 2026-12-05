import { describe, expect, it } from 'vitest';
import { RunningStats, bias, clampCard, gaussian, missChance, mulberry32, readSensor, spread } from './model';

describe('distance sensor bench model', () => {
  it('has a small bias and a spread that grows with distance', () => {
    expect(bias(100)).toBeCloseTo(3.6, 5);
    expect(spread(100)).toBeCloseTo(2, 5);
    expect(spread(600)).toBeCloseTo(4.5, 5);
    expect(spread(600)).toBeGreaterThan(spread(100));
  });

  it('gaussian samples have mean 0 and sd 1', () => {
    const rng = mulberry32(7);
    const s = new RunningStats();
    for (let i = 0; i < 20000; i++) s.add(gaussian(rng));
    expect(Math.abs(s.mean)).toBeLessThan(0.03);
    expect(s.sd).toBeGreaterThan(0.97);
    expect(s.sd).toBeLessThan(1.03);
  });

  it('readings scatter around true distance plus bias with the modelled spread', () => {
    const rng = mulberry32(42);
    const s = new RunningStats();
    for (let i = 0; i < 5000; i++) s.add(readSensor(400, 'light', rng));
    expect(s.missed).toBe(0);
    expect(s.mean).toBeGreaterThan(400 + bias(400) - 0.5);
    expect(s.mean).toBeLessThan(400 + bias(400) + 0.5);
    expect(s.sd).toBeGreaterThan(spread(400) * 0.93);
    expect(s.sd).toBeLessThan(spread(400) * 1.07);
    const r = readSensor(400, 'light', rng);
    expect(Number.isInteger(r)).toBe(true);
  });

  it('a dark card misses more readings and spreads more, especially far away', () => {
    expect(missChance(600, 'light')).toBe(0);
    expect(missChance(600, 'dark')).toBeGreaterThan(missChance(150, 'dark'));
    expect(spread(300, 'dark')).toBeGreaterThan(2 * spread(300, 'light'));
    const rng = mulberry32(3);
    const s = new RunningStats();
    for (let i = 0; i < 4000; i++) s.add(readSensor(600, 'dark', rng));
    const share = s.missed / s.total;
    expect(share).toBeGreaterThan(missChance(600, 'dark') - 0.03);
    expect(share).toBeLessThan(missChance(600, 'dark') + 0.03);
  });

  it('running stats match a direct calculation', () => {
    const s = new RunningStats();
    [2, 4, 4, 4, 5, 5, 7, 9].forEach((x) => s.add(x));
    s.add(null);
    expect(s.mean).toBe(5);
    expect(s.sd).toBeCloseTo(Math.sqrt(32 / 7), 10);
    expect(s.missed).toBe(1);
    expect(s.total).toBe(9);
    s.reset();
    expect(Number.isNaN(s.mean)).toBe(true);
  });

  it('keeps the card on the bench', () => {
    expect(clampCard(10)).toBe(80);
    expect(clampCard(9999)).toBe(700);
    expect(clampCard(250.4)).toBe(250);
  });
});
