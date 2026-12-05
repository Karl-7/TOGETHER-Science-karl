import { describe, expect, it } from 'vitest';
import {
  BOX_H,
  BOX_W,
  H_ICE,
  boilOf,
  createParticles,
  gasSpeed,
  heatFromNormalized,
  heatFromSensor,
  isBoiling,
  isMelted,
  liquidSpeed,
  meltOf,
  rng,
  stepParticles,
  tempOf,
  warm,
} from './model';

function heatFor(heat: number, seconds: number, H = H_ICE) {
  for (let t = 0; t < seconds; t += 0.05) H = warm(H, heat, 0.05);
  return H;
}

describe('heat and phase change', () => {
  it('maps a warm hand onto the whole range', () => {
    expect(heatFromSensor(22)).toBe(0);
    expect(heatFromSensor(27.5)).toBeCloseTo(60, 0);
    expect(heatFromSensor(36)).toBe(120);
    expect(heatFromNormalized(0.5)).toBe(60);
  });
  it('holds at 0 while melting and at 100 while boiling', () => {
    const mid = heatFor(60, 4);
    expect(meltOf(mid)).toBeGreaterThan(0);
    expect(meltOf(mid)).toBeLessThan(1);
    expect(tempOf(mid)).toBe(0);
    let H = heatFor(120, 30);
    for (let i = 0; i < 20; i++) {
      H = warm(H, 120, 0.05);
      if (boilOf(H) > 0.1 && boilOf(H) < 0.9) expect(tempOf(H)).toBe(100);
    }
  });
  it('does not melt without heat', () => {
    expect(meltOf(heatFor(0, 60))).toBe(0);
  });
  it('melts faster with more heat', () => {
    expect(meltOf(heatFor(90, 2))).toBeGreaterThan(meltOf(heatFor(30, 2)));
  });
  it('a hand-warm heat melts the ice in a few seconds, but does not boil it', () => {
    const H = heatFor(70, 8);
    expect(isMelted(H)).toBe(true);
    expect(isBoiling(H)).toBe(false);
  });
  it('full heat boils it', () => {
    expect(isBoiling(heatFor(120, 25))).toBe(true);
  });
});

describe('particles', () => {
  const sim = (H: number, seconds: number, seed = 3) => {
    const ps = createParticles(1);
    const r = rng(seed);
    let counts = { solid: 0, liquid: 0, gas: 0 };
    for (let t = 0; t < seconds; t += 1 / 60) counts = stepParticles(ps, H, 1 / 60, t, r);
    return { ps, counts };
  };
  it('ice is a lattice that stays put', () => {
    const { ps, counts } = sim(H_ICE, 2);
    expect(counts.solid).toBe(ps.length);
    for (const p of ps) expect(Math.hypot(p.x - p.hx, p.y - p.hy)).toBeLessThan(0.15);
  });
  it('warmer ice shakes harder', () => {
    const spread = (H: number) => {
      const { ps } = sim(H, 1);
      return Math.max(...ps.map((p) => Math.hypot(p.x - p.hx, p.y - p.hy)));
    };
    expect(spread(60)).toBeGreaterThan(spread(H_ICE));
  });
  it('melted water has no solids and pools at the bottom', () => {
    const { ps, counts } = sim(130, 5);
    expect(counts.solid).toBe(0);
    expect(counts.gas).toBe(0);
    const meanY = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    expect(meanY).toBeGreaterThan(BOX_H * 0.6);
  });
  it('steam is fast and fills the box', () => {
    const { ps, counts } = sim(270, 3);
    expect(counts.gas).toBe(ps.length);
    const meanY = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    expect(meanY).toBeLessThan(BOX_H * 0.75);
    expect(gasSpeed(100)).toBeGreaterThan(liquidSpeed(100) * 2);
  });
  it('particles stay inside the glass', () => {
    for (const H of [H_ICE, 60, 150, 270]) {
      const { ps } = sim(H, 3);
      for (const p of ps) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(BOX_W);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(BOX_H);
      }
    }
  });
  it('melts progressively, not all at once', () => {
    const { counts } = sim(60, 0.5);
    expect(counts.solid).toBeGreaterThan(0);
    expect(counts.liquid).toBeGreaterThan(0);
  });
});
