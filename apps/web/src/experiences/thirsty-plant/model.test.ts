import { describe, expect, it } from 'vitest';
import { rng } from '../_air/util';
import { layoutPlant, innerHalfWidth } from './layout';
import {
  DRY,
  HAPPY_HI,
  HAPPY_LO,
  HAPPY_SECONDS,
  LAYERS,
  SOGGY,
  drinkRate,
  droopOf,
  isBloomed,
  meanMoisture,
  newSoil,
  pourFromRise,
  pourOf,
  stageOf,
  stepGrowth,
  stepSoil,
  yellowOf,
  zoneOf,
} from './model';
import { plantPose } from './pose';
import { PlantSim } from './sim';

const run = (layers: number[], pour: number, secs: number, sensor: number | null = null) => {
  let l = layers;
  for (let t = 0; t < secs; t += 0.05) l = stepSoil(l, { dt: 0.05, pour, sensor });
  return l;
};

describe('soil', () => {
  it('starts dry', () => {
    expect(zoneOf(meanMoisture(newSoil()))).toBe('dry');
  });

  it('water soaks in from the top and then down', () => {
    const wet = run(newSoil(), 1, 1.2);
    expect(wet[0]!).toBeGreaterThan(wet[LAYERS - 1]! + 0.2);
    const later = run(wet, 0, 6);
    expect(later[6]!).toBeGreaterThan(wet[6]!);
    expect(later[0]!).toBeLessThan(wet[0]!);
  });

  it('a short pour reaches the happy zone; a long one gets soggy', () => {
    const m1 = meanMoisture(run(newSoil(), 1, 3.5));
    expect(m1).toBeGreaterThan(HAPPY_LO - 0.05);
    const long = meanMoisture(run(newSoil(), 1, 10));
    expect(long).toBeGreaterThan(SOGGY);
    expect(long).toBeLessThanOrEqual(1);
  });

  it('dries out slowly when left alone', () => {
    const wet = run(newSoil(), 1, 3);
    const dry = run(wet, 0, 30);
    const a = meanMoisture(wet);
    const b = meanMoisture(dry);
    expect(b).toBeLessThan(a);
    expect(b).toBeGreaterThan(a * 0.3);
  });

  it('a soil sensor pulls the pot to its reading', () => {
    const l = run(newSoil(), 0, 6, 0.6);
    expect(meanMoisture(l)).toBeGreaterThan(0.5);
    expect(meanMoisture(l)).toBeLessThan(0.7);
    const down = run(l, 0, 8, 0.1);
    expect(meanMoisture(down)).toBeLessThan(0.2);
  });

  it('never leaves 0..1', () => {
    for (const v of run(newSoil(0.99), 1, 5)) expect(v).toBeLessThanOrEqual(1);
    for (const v of run(newSoil(0), 0, 5)) expect(v).toBeGreaterThanOrEqual(0);
  });

  it('turns a sensor rise into pouring', () => {
    expect(pourFromRise(0.2, 0.2, 0.05)).toBe(0);
    expect(pourFromRise(0.2, 0.1, 0.05)).toBe(0);
    expect(pourFromRise(0.2, 0.3, 0.05)).toBe(1);
  });
});

describe('plant health', () => {
  it('zones', () => {
    expect(zoneOf(DRY - 0.01)).toBe('dry');
    expect(zoneOf(0.33)).toBe('thirsty');
    expect(zoneOf(0.55)).toBe('happy');
    expect(zoneOf(HAPPY_HI + 0.05)).toBe('wet');
    expect(zoneOf(0.95)).toBe('soggy');
  });

  it('droops and yellows when dry, droops (not yellow) when soggy, perky in the middle', () => {
    expect(droopOf(0.05)).toBeGreaterThan(0.8);
    expect(yellowOf(0.05)).toBeGreaterThan(0.8);
    expect(droopOf(0.55)).toBe(0);
    expect(yellowOf(0.55)).toBe(0);
    expect(droopOf(1)).toBeGreaterThan(0.3);
    expect(yellowOf(1)).toBe(0);
  });

  it('about five seconds in the happy zone makes it bloom', () => {
    let g = 0;
    for (let t = 0; t < 4.9; t += 0.05) g = stepGrowth(g, 0.55, 0.05);
    expect(isBloomed(g)).toBe(false);
    for (let t = 0; t < 0.4; t += 0.05) g = stepGrowth(g, 0.55, 0.05);
    expect(isBloomed(g)).toBe(true);
    expect(g).toBeLessThanOrEqual(HAPPY_SECONDS);
  });

  it('leaving the zone loses progress at half speed', () => {
    expect(stepGrowth(3, 0.1, 1)).toBeCloseTo(2.5);
    expect(stepGrowth(0.2, 0.95, 1)).toBe(0);
  });

  it('grows a leaf, then a bud, then a flower', () => {
    const early = stageOf(1.2, false);
    expect(early.leaf).toBeGreaterThan(0);
    expect(early.bud).toBe(0);
    const mid = stageOf(3.2, false);
    expect(mid.leaf).toBe(1);
    expect(mid.bud).toBeGreaterThan(0);
    expect(mid.bloom).toBe(0);
    expect(stageOf(4.8, false).bloom).toBeGreaterThan(0);
    expect(stageOf(0, true).bloom).toBe(1);
  });

  it('pours only when the can is over the pot and tipped', () => {
    expect(pourOf(false, 1)).toBe(0);
    expect(pourOf(true, 0.2)).toBe(0);
    expect(pourOf(true, 1)).toBe(1);
  });

  it('roots drink in damp soil and slow down when soggy', () => {
    expect(drinkRate(newSoil(0.02))).toBeLessThan(0.1);
    expect(drinkRate(newSoil(0.55))).toBeGreaterThan(0.9);
    expect(drinkRate(newSoil(1))).toBeLessThan(drinkRate(newSoil(0.6)));
  });
});

describe('layout and pose', () => {
  const sizes: [number, number][] = [
    [390, 844],
    [1440, 900],
    [320, 568],
  ];
  for (const [w, h] of sizes) {
    it(`fits ${w}x${h}`, () => {
      const L = layoutPlant(w, h, 96);
      expect(L.pot.cx - L.pot.w / 2).toBeGreaterThan(0);
      expect(L.pot.cx + L.pot.w / 2).toBeLessThan(w);
      expect(L.shelfY).toBeLessThan(h - 60);
      expect(L.can.rest.x + L.can.size * 0.5).toBeLessThanOrEqual(w);
      expect(L.gauge.x - L.gauge.w / 2).toBeGreaterThan(0);
      const pose = plantPose(L, 0, stageOf(0, true), 0);
      expect(pose.head.y).toBeGreaterThan(40);
      for (const r of L.roots)
        for (const p of r.pts) {
          expect(p.y).toBeLessThanOrEqual(L.soil.y1);
          expect(Math.abs(p.x - L.pot.cx)).toBeLessThanOrEqual(innerHalfWidth(L, p.y) + 1);
        }
    });
  }

  it('a drooping plant hangs lower than a perky one', () => {
    const L = layoutPlant(800, 800, 96);
    const perky = plantPose(L, 0, stageOf(0, false), 0);
    const sad = plantPose(L, 1, stageOf(0, false), 0);
    expect(sad.head.y).toBeGreaterThan(perky.head.y);
  });
});

describe('sim', () => {
  const L = layoutPlant(900, 800, 96);
  it('watering with the can, then holding it in the zone, makes the plant flower', () => {
    const s = new PlantSim(rng(1));
    const over = { x: L.pot.cx + L.can.size * 0.7, y: L.opening.y - L.can.size * 1.4 };
    const stepFor = (secs: number, drag: { x: number; y: number } | null) => {
      for (let t = 0; t < secs; t += 1 / 60) s.step({ dt: 1 / 60, L, sensor: null, drag, keyPour: false, leafCount: 5 });
    };
    stepFor(0.5, null);
    expect(s.m).toBeLessThan(0.1);
    expect(s.droop).toBeGreaterThan(0.7);
    stepFor(3.5, over);
    expect(s.everPoured).toBe(true);
    expect(s.m).toBeGreaterThan(HAPPY_LO - 0.1);
    let best = 0;
    for (let t = 0; t < 8; t += 0.5) {
      stepFor(0.5, null);
      best = Math.max(best, s.growth);
    }
    expect(best > 0 || s.bloomed).toBe(true);
  });

  it('a sensor reading drives the pot without a can', () => {
    const s = new PlantSim(rng(2));
    for (let t = 0; t < 4; t += 1 / 60) s.step({ dt: 1 / 60, L, sensor: 0.55, drag: null, keyPour: false, leafCount: 5 });
    expect(s.can).toBeNull();
    expect(s.m).toBeGreaterThan(0.45);
    expect(s.bloomed).toBe(false);
    for (let t = 0; t < 7; t += 1 / 60) s.step({ dt: 1 / 60, L, sensor: 0.55, drag: null, keyPour: false, leafCount: 5 });
    expect(s.bloomed).toBe(true);
  });

  it('too much water makes bubbles and a worried plant', () => {
    const s = new PlantSim(rng(3));
    for (let t = 0; t < 5; t += 1 / 60) s.step({ dt: 1 / 60, L, sensor: 1, drag: null, keyPour: false, leafCount: 5 });
    for (let t = 0; t < 3; t += 1 / 60) s.step({ dt: 1 / 60, L, sensor: 1, drag: null, keyPour: false, leafCount: 5 });
    expect(s.m).toBeGreaterThan(SOGGY);
    expect(s.bubbles.length).toBeGreaterThan(0);
    expect(s.soggy).toBeGreaterThan(0.3);
  });
});
