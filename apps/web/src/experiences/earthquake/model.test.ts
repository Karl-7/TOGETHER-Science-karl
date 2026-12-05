import { describe, expect, it } from 'vitest';
import {
  CITY,
  HOLD_SECONDS,
  forcing,
  makeCity,
  naturalFreq,
  rubFreq,
  spawnBlocks,
  stepBlocks,
  stepDamage,
  stepGoal,
  stepSway,
  sweepFreq,
  standingCount,
  type BuildingState,
} from './model';

/** Run the whole city for `secs` under a quake at fixed or swept frequency. */
function quake(city: BuildingState[], secs: number, n: number, baseMix: number, freq?: number) {
  let phase = 0;
  const dt = 1 / 60;
  const peak = city.map(() => 0);
  for (let i = 0; i < secs * 60; i++) {
    const f = freq ?? sweepFreq(i * dt);
    phase += 2 * Math.PI * f * dt;
    const u = forcing(n) * Math.sin(phase);
    city.forEach((b, k) => {
      stepSway(b, u, dt, baseMix);
      stepDamage(b, dt);
      peak[k] = Math.max(peak[k] ?? 0, Math.abs(b.q));
    });
  }
  return peak;
}

describe('natural rhythm', () => {
  it('tall towers are slower than short houses', () => {
    const f = CITY.map((b) => [b.floors, naturalFreq(b.floors)] as const).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < f.length; i++) expect(f[i]![1]).toBeLessThan(f[i - 1]![1]);
  });

  it('a slow shake rocks the tall tower, a fast one rattles the short house', () => {
    const slow = makeCity();
    const fast = makeCity();
    const sp = quake(slow, 6, 0.4, 0, naturalFreq(7));
    const fp = quake(fast, 6, 0.4, 0, naturalFreq(1));
    const tall = CITY.findIndex((b) => b.floors === 7);
    const short = CITY.findIndex((b) => b.floors === 1);
    expect(sp[tall]!).toBeGreaterThan(sp[short]! * 2);
    expect(fp[short]!).toBeGreaterThan(fp[tall]! * 2);
  });
});

describe('damage', () => {
  it('stays calm under a gentle shake', () => {
    const city = makeCity();
    quake(city, 20, 0.15, 0);
    expect(standingCount(city)).toBe(CITY.length);
  });

  it('a strong shake on bare ground topples the weak buildings', () => {
    const city = makeCity();
    quake(city, 25, 1, 0);
    expect(standingCount(city)).toBeLessThan(CITY.length);
    expect(standingCount(city)).toBeGreaterThanOrEqual(0);
  });

  it('a strong base keeps every tower standing through the strongest shake', () => {
    const city = makeCity();
    quake(city, 40, 1, 1);
    expect(standingCount(city)).toBe(CITY.length);
  });

  it('a strong base cuts the sway sharply at resonance', () => {
    const bare = quake(makeCity(), 8, 0.6, 0, naturalFreq(7));
    const based = quake(makeCity(), 8, 0.6, 1, naturalFreq(7));
    const tall = CITY.findIndex((b) => b.floors === 7);
    expect(based[tall]!).toBeLessThan(bare[tall]! * 0.25);
  });
});

describe('tumbling blocks', () => {
  it('fall, land on the slab and settle without NaN', () => {
    const b = makeCity()[1]!;
    b.q = 0.1;
    b.qv = 0.2;
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const blocks = spawnBlocks(b, rand);
    expect(blocks.length).toBe(b.spec.floors * 2);
    for (let i = 0; i < 60 * 8; i++) stepBlocks(blocks, 1 / 60);
    for (const k of blocks) {
      expect(Number.isFinite(k.x + k.y + k.a)).toBe(true);
      expect(k.y).toBeGreaterThan(-0.05);
      expect(k.y).toBeLessThan(2.5);
    }
    expect(blocks.filter((k) => k.asleep).length).toBeGreaterThan(blocks.length / 2);
  });

  it('report impacts as blocks hit the ground', () => {
    const b = makeCity()[0]!;
    b.q = 0.06;
    const blocks = spawnBlocks(b, () => 0.5);
    let hits = 0;
    for (let i = 0; i < 120; i++) stepBlocks(blocks, 1 / 60, () => hits++);
    expect(hits).toBeGreaterThan(0);
  });
});

describe('goal', () => {
  it('counts up only for a strong shake with the base on and all standing', () => {
    const city = makeCity();
    let held = 0;
    for (let i = 0; i < 60 * HOLD_SECONDS; i++) held = stepGoal(held, 1 / 60, 0.8, 1, city);
    expect(held).toBeGreaterThanOrEqual(HOLD_SECONDS - 0.01);
    expect(stepGoal(1, 0.1, 0.8, 0, city)).toBeLessThan(1);
    expect(stepGoal(1, 0.1, 0.2, 1, city)).toBeLessThan(1);
    city[2]!.fallen = true;
    expect(stepGoal(1, 0.1, 0.9, 1, city)).toBeLessThan(1);
  });
});

describe('rub rhythm', () => {
  it('turns quicker reversals into a higher rhythm', () => {
    expect(rubFreq(2, 0.1)).toBeGreaterThan(rubFreq(2, 0.4));
    expect(rubFreq(2, 0)).toBe(2);
  });
});
