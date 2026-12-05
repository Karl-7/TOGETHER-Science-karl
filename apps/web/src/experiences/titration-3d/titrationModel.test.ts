import { describe, expect, it } from 'vitest';
import {
  BURETTE_ML,
  DROP_ML,
  EXERCISE,
  PHENOLPHTHALEIN,
  Titration,
  VISIBLE_CLOUD,
  acidFrom,
  endPointDrops,
  equivalence,
  phAfter,
  phenolphthaleinColour,
  randomRecipe,
  readBurette,
  shadeOf,
  type Recipe,
} from './titrationModel';

const tenth: Recipe = { cBase: 0.1, cAcid: 0.1, vAcid: 25 };

/** Adds `n` drops and lets them land without mixing time. */
function pour(t: Titration, n: number) {
  for (let i = 0; i < n; i++) t.addDrop();
  t.step(0, 0);
}
/** Adds `n` drops the way a pupil does, a few at a time with a swirl between. */
function titrate(t: Titration, n: number) {
  for (let left = n; left > 0; left -= 10) {
    pour(t, Math.min(10, left));
    swirl(t, 1);
  }
}
/** Swirls hard for `s` seconds. */
function swirl(t: Titration, s: number) {
  for (let i = 0; i < s * 60; i++) t.step(1 / 60, 1);
}

describe('titration pH', () => {
  it('starts at the acid pH: 0.100 M HCl is pH 1', () => {
    expect(phAfter(tenth, 0)).toBeCloseTo(1, 6);
  });

  it('is exactly 7 at the equivalence point', () => {
    expect(equivalence(tenth)).toBeCloseTo(25, 10);
    expect(phAfter(tenth, 25)).toBeCloseTo(7, 6);
  });

  it('rises slowly while acid is left and jumps around equivalence', () => {
    expect(phAfter(tenth, 20)).toBeLessThan(3);
    expect(phAfter(tenth, 25 - DROP_ML)).toBeLessThan(5);
    expect(phAfter(tenth, 25 + DROP_ML)).toBeGreaterThan(9.9);
  });

  it('follows the excess base far past equivalence: 25 mL extra of 0.1 M in 75 mL', () => {
    expect(phAfter(tenth, 50)).toBeCloseTo(14 + Math.log10((0.1 * 25) / 75), 6);
  });
});

describe('phenolphthalein', () => {
  it('is colourless in acid, pink just past equivalence and magenta far past it', () => {
    expect(shadeOf(phAfter(tenth, 24.95))).toBe('colourless');
    expect(shadeOf(phAfter(tenth, 25 + DROP_ML))).toBe('pink');
    expect(shadeOf(phAfter(tenth, 26))).toBe('magenta');
  });

  it('gets deeper (less green light through) as the pH rises past its range', () => {
    const g = (ph: number) => phenolphthaleinColour(ph)[1];
    expect(g(4)).toBeGreaterThan(0.99);
    expect(g(PHENOLPHTHALEIN.from)).toBeLessThan(g(4));
    expect(g(PHENOLPHTHALEIN.to)).toBeLessThan(g(PHENOLPHTHALEIN.from));
    expect(g(12)).toBeLessThan(g(PHENOLPHTHALEIN.to));
    expect(phenolphthaleinColour(12)[0]).toBeCloseTo(1, 6); // red light passes
  });
});

describe('burette and end point', () => {
  it('reads to the nearest 0.05 mL', () => {
    expect(readBurette(24.349)).toBeCloseTo(24.35, 10);
    expect(readBurette(24.32)).toBeCloseTo(24.3, 10);
    expect(readBurette(0.024)).toBe(0);
    expect(readBurette(500 * DROP_ML)).toBeCloseTo(25, 10);
  });

  it('puts the end point at the first drop whose mixed flask reaches the indicator, past equivalence', () => {
    expect(endPointDrops(tenth)).toBe(501);
    for (const cAcid of [0.0613, 0.0977, 0.1288]) {
      const r = { ...tenth, cAcid };
      const n = endPointDrops(r);
      expect(n * DROP_ML).toBeGreaterThan(equivalence(r));
      expect(phAfter(r, n * DROP_ML)).toBeGreaterThanOrEqual(PHENOLPHTHALEIN.from);
      expect(phAfter(r, (n - 1) * DROP_ML)).toBeLessThan(PHENOLPHTHALEIN.from);
    }
  });

  it('works the acid back out from the reading', () => {
    expect(acidFrom(tenth, 25)).toBeCloseTo(0.1, 10);
    expect(acidFrom({ ...tenth, cAcid: 0.08 }, 20)).toBeCloseTo(0.08, 10);
  });

  it('picks unknown acids whose end point lies inside the burette', () => {
    for (const x of [0, 0.5, 0.999]) {
      const r = randomRecipe(() => x);
      expect(r.cAcid).toBeGreaterThanOrEqual(EXERCISE.cAcid[0]);
      expect(endPointDrops(r) * DROP_ML).toBeLessThan(BURETTE_ML);
    }
  });

  it('stops at an empty burette', () => {
    const t = new Titration(tenth);
    pour(t, BURETTE_ML / DROP_ML + 5);
    expect(t.released).toBe(BURETTE_ML / DROP_ML);
    expect(t.empty).toBe(true);
  });
});

describe('a drop, its cloud and the swirl', () => {
  it('lands after its fall: the reading moves at once, the flask when it lands', () => {
    const t = new Titration(tenth, 0.15);
    t.addDrop();
    expect(t.reading).toBeCloseTo(DROP_ML, 10);
    expect(t.step(0.1, 0)).toBe(0);
    expect(t.landed).toBe(0);
    expect(t.step(0.1, 0)).toBe(1);
    expect(t.cloud).toBe(1);
  });

  it('makes a pink cloud that a swirl makes vanish while acid is left', () => {
    const t = new Titration(tenth);
    pour(t, 100);
    expect(t.stage).toBe('mixing');
    expect(t.cloud).toBe(1);
    swirl(t, 3);
    expect(t.cloud).toBeLessThan(VISIBLE_CLOUD);
    expect(t.stage).toBe('acid');
    expect(shadeOf(t.mixedPh)).toBe('colourless');
  });

  it('fades the cloud only slowly without a swirl', () => {
    const still = new Titration(tenth);
    const swirled = new Titration(tenth);
    pour(still, 1);
    pour(swirled, 1);
    for (let i = 0; i < 60; i++) {
      still.step(1 / 60, 0);
      swirled.step(1 / 60, 1);
    }
    expect(still.cloud).toBeGreaterThan(0.8);
    expect(swirled.cloud).toBeLessThan(0.1);
  });

  it('keeps the pink after a swirl once the end point is reached, and calls more drops an overshoot', () => {
    const t = new Titration(tenth);
    titrate(t, t.endDrops - 1);
    swirl(t, 3);
    expect(t.stage).toBe('acid');
    pour(t, 1);
    swirl(t, 3);
    expect(t.stage).toBe('end');
    expect(shadeOf(t.mixedPh)).toBe('pink');
    pour(t, 20);
    swirl(t, 3);
    expect(t.stage).toBe('over');
    expect(shadeOf(t.mixedPh)).toBe('magenta');
  });
});
