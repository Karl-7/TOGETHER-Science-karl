import { describe, expect, it } from 'vitest';
import { rng } from '../_air/util';
import { innerHalfWidth, layoutPlant } from './layout';
import { meta } from './meta';
import {
  CAN_ASPECT,
  CAN_FULL,
  DRY,
  LAYERS,
  WATERLOGGED,
  bandOf,
  canPour,
  drinkRate,
  evaporationRate,
  keptFill,
  lightOf,
  meanMoisture,
  newSoil,
  parchedOf,
  pourFromRise,
  pourOf,
  spillDeg,
  stepSoil,
  turgorOf,
  yellowOf,
} from './model';
import { plantPose } from './pose';
import { PlantSim } from './sim';

const run = (layers: number[], pour: number, secs: number, sensor: number | null = null) => {
  let l = layers;
  for (let t = 0; t < secs; t += 0.05) l = stepSoil(l, { dt: 0.05, pour, sensor });
  return l;
};

describe('meta', () => {
  it('is free play: an open prompt and no goal', () => {
    expect(meta.goal).toBeUndefined();
    expect(meta.prompt).toBe('Try: tip the board to water it, then turn up the sun');
  });
});

describe('soil', () => {
  it('starts dry', () => {
    expect(bandOf(meanMoisture(newSoil())).id).toBe('dry');
  });

  it('water soaks in from the top and then down', () => {
    const wet = run(newSoil(), 1, 1.2);
    expect(wet[0]!).toBeGreaterThan(wet[LAYERS - 1]! + 0.2);
    const later = run(wet, 0, 6);
    expect(later[6]!).toBeGreaterThan(wet[6]!);
    expect(later[0]!).toBeLessThan(wet[0]!);
  });

  it('a short pour brings it to good; a long one waterlogs it', () => {
    const m1 = meanMoisture(run(newSoil(), 1, 3.5));
    expect(bandOf(m1).id).toBe('good');
    const long = meanMoisture(run(newSoil(), 1, 10));
    expect(bandOf(long).id).toBe('waterlogged');
    expect(long).toBeLessThanOrEqual(1);
  });

  it('dries out over time, from good back to dry within a couple of minutes', () => {
    const wet = run(newSoil(), 1, 3.5);
    const a = meanMoisture(wet);
    const b = meanMoisture(run(wet, 0, 20));
    expect(b).toBeLessThan(a);
    expect(b).toBeGreaterThan(a * 0.4);
    expect(bandOf(meanMoisture(run(wet, 0, 120))).id).toBe('dry');
  });

  it('evaporates faster from a wet surface', () => {
    expect(evaporationRate(1)).toBeGreaterThan(evaporationRate(0.1) * 2);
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

describe('bands and plant response', () => {
  it('bands', () => {
    expect(bandOf(DRY - 0.01).label).toBe('Dry');
    expect(bandOf(0.5).label).toBe('Good');
    expect(bandOf(WATERLOGGED + 0.01).label).toBe('Waterlogged');
    expect(bandOf(1).label).toBe('Waterlogged');
  });

  it('turgor rises continuously with water and sags a little when waterlogged', () => {
    let prev = -1;
    for (let m = 0; m <= 0.5; m += 0.02) {
      const t = turgorOf(m);
      expect(t).toBeGreaterThanOrEqual(prev);
      prev = t;
    }
    expect(turgorOf(0.04)).toBeLessThan(0.05);
    expect(turgorOf(0.5)).toBe(1);
    expect(turgorOf(1)).toBeLessThan(0.8);
    expect(turgorOf(1)).toBeGreaterThan(0.5);
  });

  it('yellows only when waterlogged, looks parched only when dry', () => {
    expect(yellowOf(0.5)).toBe(0);
    expect(yellowOf(0.1)).toBe(0);
    expect(yellowOf(0.98)).toBeGreaterThan(0.9);
    expect(parchedOf(0.05)).toBeGreaterThan(0.9);
    expect(parchedOf(0.5)).toBe(0);
  });

  it('pours only when the can is over the pot and tipped', () => {
    expect(pourOf(false, 1)).toBe(0);
    expect(pourOf(true, 0.2)).toBe(0);
    expect(pourOf(true, 1)).toBe(1);
  });

  it('roots drink in damp soil and slow down when waterlogged', () => {
    expect(drinkRate(newSoil(0.02))).toBeLessThan(0.1);
    expect(drinkRate(newSoil(0.55))).toBeGreaterThan(0.9);
    expect(drinkRate(newSoil(1))).toBeLessThan(drinkRate(newSoil(0.6)));
  });
});

describe('layout and pose', () => {
  const sizes: [number, number][] = [
    [390, 640],
    [390, 844],
    [1440, 900],
    [320, 568],
  ];
  for (const [w, h] of sizes) {
    it(`fits ${w}x${h}`, () => {
      const L = layoutPlant(w, h);
      expect(L.pot.cx - L.pot.w / 2).toBeGreaterThan(0);
      expect(L.pot.cx + L.pot.w / 2).toBeLessThan(w);
      expect(L.shelfY).toBeLessThan(h - 100);
      expect(L.can.rest.x + L.can.size * 0.5).toBeLessThanOrEqual(w);
      const pose = plantPose(L, 1, 0);
      expect(pose.top).toBeGreaterThan(w / h > 1.1 ? 0 : 100);
      for (const r of L.roots)
        for (const p of r.pts) {
          expect(p.y).toBeLessThanOrEqual(L.soil.y1);
          expect(Math.abs(p.x - L.pot.cx)).toBeLessThanOrEqual(innerHalfWidth(L, p.y) + 1);
        }
    });
  }

  it('a wilted plant hangs lower than a turgid one', () => {
    const L = layoutPlant(800, 800);
    const firm = plantPose(L, 1, 0);
    const limp = plantPose(L, 0, 0);
    expect(limp.top).toBeGreaterThan(firm.top + L.u);
    const avg = (p: typeof firm) => p.leaves.reduce((s, l) => s + l.tip.y, 0) / p.leaves.length;
    expect(avg(limp)).toBeGreaterThan(avg(firm));
  });
});

describe('light and the can', () => {
  it('strong sun dries the soil faster than shade; an ordinary day keeps the old rates', () => {
    const wet = newSoil(0.6);
    const dry = (light: number | undefined) => {
      let l = wet;
      for (let t = 0; t < 30; t += 0.05) l = stepSoil(l, { dt: 0.05, pour: 0, light });
      return meanMoisture(l);
    };
    expect(dry(1)).toBeLessThan(dry(0.5));
    expect(dry(0.5)).toBeLessThan(dry(0));
    expect(dry(undefined)).toBe(dry(0.5));
  });
  it('a hand near the sensor shades the leaves', () => {
    expect(lightOf(1, 0)).toBe(1);
    expect(lightOf(1, 1)).toBe(0);
    expect(lightOf(0.8, 0.5)).toBeCloseTo(0.4, 9);
  });
  it('the can keeps all its water upright, spills from the angle the geometry gives, and none past level', () => {
    expect(keptFill(0)).toBe(1);
    expect(keptFill(90)).toBe(0);
    for (const level of [0.2, 0.5, 0.8, 1]) {
      const a = spillDeg(level);
      expect(keptFill(a)).toBeCloseTo(level, 6); // at the spill angle the can holds exactly what it has
      expect(canPour(level, a - 1)).toBe(0);
      expect(canPour(level, a + 5)).toBeGreaterThan(0);
    }
    expect(spillDeg(1)).toBe(0); // brim full spills at once
    expect(spillDeg(0)).toBe(90);
    expect(spillDeg(0.9)).toBeLessThan(spillDeg(0.3)); // a fuller can pours sooner
    expect(canPour(0.5, 90)).toBe(1);
    expect(CAN_ASPECT).toBeGreaterThan(0);
  });
});

describe('sim', () => {
  const L = layoutPlant(900, 800);
  const stepFor = (s: PlantSim, secs: number, o: { drag?: { x: number; y: number } | null; keyPour?: boolean; sensor?: number | null; boardTilt?: number | null }) => {
    for (let t = 0; t < secs; t += 1 / 60) s.step({ dt: 1 / 60, L, sensor: o.sensor ?? null, drag: o.drag ?? null, keyPour: o.keyPour ?? false, boardTilt: o.boardTilt ?? null });
  };

  it('the board is the can: held level it keeps its water, tipped it waters the pot until it runs dry, then refills', () => {
    const s = new PlantSim(rng(5));
    const m0 = s.m;
    stepFor(s, 1, { boardTilt: 5 });
    expect(s.canLevel).toBe(CAN_FULL);
    expect(spillDeg(CAN_FULL)).toBeGreaterThan(5);
    expect(s.can!.x).toBeGreaterThan(L.pot.cx); // over the pot, spout towards it
    stepFor(s, 0.5, { boardTilt: 5 });
    expect(s.m).toBeLessThan(m0 + 0.01);
    let clicks = 0;
    for (let t = 0; t < 30 && s.canLevel > 0; t += 1 / 60) {
      s.step({ dt: 1 / 60, L, sensor: null, drag: null, keyPour: false, boardTilt: 100 });
      clicks += s.landed;
    }
    expect(s.canLevel).toBe(0);
    expect(clicks).toBeGreaterThan(10);
    expect(s.m).toBeGreaterThan(m0 + 0.1);
    s.refill();
    expect(s.canLevel).toBe(CAN_FULL);
  });

  it('starts wilting; watering with the can revives it; left alone it dries and wilts again', () => {
    const s = new PlantSim(rng(1));
    stepFor(s, 0.5, {});
    expect(s.turgor).toBeLessThan(0.6);
    const over = { x: L.pot.cx + L.can.size * 0.7, y: L.opening.y - L.can.size * 1.4 };
    stepFor(s, 3.5, { drag: over });
    expect(s.everPoured).toBe(true);
    expect(s.drops.length).toBeGreaterThan(0);
    stepFor(s, 4, {});
    expect(bandOf(s.m).id).toBe('good');
    expect(s.turgor).toBeGreaterThan(0.9);
    stepFor(s, 150, {});
    expect(bandOf(s.m).id).toBe('dry');
    expect(s.turgor).toBeLessThan(0.9);
  });

  it('hold to water moves the can over the pot and pours', () => {
    const s = new PlantSim(rng(4));
    const m0 = s.m;
    stepFor(s, 2, { keyPour: true });
    expect(s.m).toBeGreaterThan(m0 + 0.1);
  });

  it('a sensor reading drives the pot without a can', () => {
    const s = new PlantSim(rng(2));
    stepFor(s, 4, { sensor: 0.55 });
    expect(s.can).toBeNull();
    expect(s.m).toBeGreaterThan(0.45);
  });

  it('too much water yellows the leaves, fills the saucer and makes the surface steam off faster', () => {
    const s = new PlantSim(rng(3));
    stepFor(s, 20, { sensor: 1 });
    expect(bandOf(s.m).id).toBe('waterlogged');
    expect(s.yellow).toBeGreaterThan(0.6);
    expect(s.saucer).toBeGreaterThan(0);
    expect(s.vapour.length).toBeGreaterThan(5);
  });
});
