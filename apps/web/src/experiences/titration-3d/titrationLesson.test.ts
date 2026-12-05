// The titration lesson: which step is current after which actions, what a reagent does at each step, the data
// table and c(HCl).
import { describe, expect, it } from 'vitest';
import { StepTracker } from '../_shared/lesson';
import { INDICATOR_DROPS, LASTS_S, NEEDS, TITR_STEPS, acidOf, applyOf, canRecord, pinkStays, runOf, stepDone, table, usedMl, type TitrReagent } from './titrationLesson';
import { DROP_ML, HANDS, Titration, equivalence, type Recipe } from './titrationModel';

const r: Recipe = { cBase: 0.1, cAcid: 0.08, vAcid: 25 };

/** A run driven the way the Experience drives it: applying reagents, time passing, the tracker judging each frame. */
function lab(start = 0.35) {
  const m = new Titration(r, 0, start);
  const steps = new StepTracker(TITR_STEPS);
  let t = 0;
  let recorded = false;
  const frame = (dt = 1 / 30, swirl = 0) => {
    t += dt;
    m.step(dt, swirl);
    if (steps.current === 'end' && pinkStays(m)) recorded = true;
    steps.update((id) => stepDone(id, m, recorded), t);
  };
  const wait = (s: number, swirl = 0) => {
    for (let k = 0; k < s * 30; k++) frame(1 / 30, swirl);
  };
  const apply = (reagent: TitrReagent) => {
    const a = applyOf(steps.current, reagent);
    if (a === 'pipette') m.pipetteIn();
    else if (a === 'indicator') m.addIndicator();
    else if (a === 'fill') m.fillBurette();
    else if (a === 'tap') m.addDrop();
    frame();
    return a;
  };
  return { m, steps, apply, wait, frame, record: () => (recorded = true) };
}

describe('the titration lesson, step by step', () => {
  it('starts on pipetting the acid, and refuses the other reagents there', () => {
    const { steps, apply, m } = lab();
    expect(steps.current).toBe('acid');
    expect(apply('naoh')).toBe('wrong');
    expect(apply('indicator')).toBe('wrong');
    expect(m.flaskMl).toBe(0);
    expect(steps.current).toBe('acid');
  });

  it('moves through every step as each is done in the scene, and ends with the end point noted', () => {
    const { steps, apply, wait, m } = lab();
    expect(apply('hcl')).toBe('pipette');
    expect(steps.current).toBe('acid'); // the pipette is still running out
    wait(HANDS.pipetteS);
    expect(steps.current).toBe('indicator');
    for (let k = 1; k < INDICATOR_DROPS; k++) apply('indicator');
    expect(steps.current).toBe('indicator');
    apply('indicator');
    wait(0.1);
    expect(steps.current).toBe('fill');
    expect(apply('naoh')).toBe('fill');
    wait(HANDS.fillS);
    expect(steps.current).toBe('titrate');
    expect(m.reading).toBeCloseTo(0.35, 9); // the start reading
    apply('naoh');
    wait(0.1);
    expect(steps.current).toBe('end');
    expect(canRecord(steps.current)).toBe(true);
    // titrate to the end point, swirling between drops
    while (m.released < m.endDrops) {
      apply('naoh');
      wait(0.2, 1);
    }
    wait(2, 1); // mixed: the pink stays...
    expect(steps.current).toBe('end');
    wait(LASTS_S); // ...long enough
    expect(steps.finished).toBe(true);
    expect(runOf(m).over).toBe(0);
  });

  it('does not take a pink cloud that a swirl clears for the end point', () => {
    const { steps, apply, wait, m } = lab();
    apply('hcl');
    wait(HANDS.pipetteS);
    apply('indicator');
    apply('indicator');
    wait(0.1);
    apply('naoh');
    wait(HANDS.fillS);
    for (let k = 0; k < 50; k++) apply('naoh');
    wait(LASTS_S * 3, 1);
    expect(m.stage).toBe('acid');
    expect(steps.current).toBe('end');
  });

  it('takes the end point by hand too, and lets the acid start another run when all is done', () => {
    const { steps, apply, wait, record } = lab();
    apply('hcl');
    wait(HANDS.pipetteS);
    apply('indicator');
    apply('indicator');
    wait(0.1);
    apply('naoh');
    wait(HANDS.fillS);
    apply('naoh');
    wait(0.1);
    record();
    wait(0.1);
    expect(steps.finished).toBe(true);
    expect(applyOf(steps.current, 'hcl')).toBe('another');
    expect(applyOf(steps.current, 'naoh')).toBe('none');
  });

  it('asks for the reagent each step needs', () => {
    for (const step of TITR_STEPS) {
      for (const reagent of ['hcl', 'indicator', 'naoh'] as const) {
        expect(applyOf(step, reagent) === 'wrong').toBe(reagent !== NEEDS[step]);
      }
    }
  });
});

describe('the data table and c(HCl)', () => {
  it('takes V(NaOH) as final minus start, and c(HCl) = c(NaOH) x V(NaOH) / V(HCl)', () => {
    const run = { vAcid: 25, start: 0.4, final: 20.45, over: 0 };
    expect(usedMl(run)).toBeCloseTo(20.05, 12);
    expect(acidOf(0.1, run)).toBeCloseTo((0.1 * 20.05) / 25, 12);
  });

  it('averages the runs, and has no mean before the first', () => {
    expect(table([], 0.1)).toEqual({ rows: [], meanUsed: null, meanC: null });
    const runs = [
      { vAcid: 25, start: 0.2, final: 20.2, over: 0 },
      { vAcid: 25, start: 0.5, final: 20.7, over: 4 },
    ];
    const t = table(runs, 0.1);
    expect(t.rows.map((x) => x.used)).toEqual([20, 20.2].map((v) => expect.closeTo(v, 9)));
    expect(t.meanUsed).toBeCloseTo(20.1, 9);
    expect(t.meanC).toBeCloseTo((0.1 * 20.1) / 25, 9);
  });

  it('finds the acid it was given from a run stopped at the first lasting pink, to within that drop', () => {
    const { m, steps, apply, wait } = lab(0.6);
    apply('hcl');
    wait(HANDS.pipetteS);
    apply('indicator');
    apply('indicator');
    wait(0.1);
    apply('naoh');
    wait(HANDS.fillS);
    while (!steps.finished) {
      if (m.released < m.endDrops) apply('naoh');
      wait(0.2, 1);
    }
    const run = runOf(m);
    expect(usedMl(run)).toBeCloseTo(m.endDrops * DROP_ML, 9);
    expect(Math.abs(usedMl(run) - equivalence(r))).toBeLessThanOrEqual(DROP_ML * (1 + 1e-9));
    expect(Math.abs(acidOf(r.cBase, run) - r.cAcid)).toBeLessThanOrEqual((r.cBase * DROP_ML) / r.vAcid + 1e-12);
  });
});
