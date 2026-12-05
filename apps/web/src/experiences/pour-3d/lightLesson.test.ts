// The traffic-light lesson: which step is current after which actions, what each reagent does, and the
// observation table, driven through the pour physics the scene uses.
import { describe, expect, it } from 'vitest';
import { SeenLog, StepTracker } from '../_shared/lesson';
import { DOSE_ML, DYE_DROPS, LIGHT_STEPS, NEEDS, lightApplyOf, lightStepDone, observations, type LightReagent, type LightStep } from './lightLesson';
import { FLASK, MAX_TILT, PourWorld, type Shade } from './pourPhysics';

const DT = 1 / 60;

/** The lesson on a bare PourWorld, driven the way the Experience drives it. */
function lab() {
  const w = new PourWorld();
  w.startMl = 0;
  w.vol = 0;
  const steps = new StepTracker(LIGHT_STEPS);
  const seen = new SeenLog<LightStep, Shade>();
  let loaded: LightReagent | null = null;
  let t = 0;
  const frame = () => {
    t += DT;
    w.step(DT);
    if (w.dyeMl > 0) seen.note(steps.current, w.shade);
    steps.update((id) => lightStepDone(id, { loaded, poured: w.state === 'done', dyeMl: w.dyeMl, shade: w.shade }), t);
  };
  const wait = (s: number) => {
    for (let k = 0; k < s / DT; k++) frame();
  };
  /** Chooses a reagent and uses it: a solution is measured into the vial and poured all out; dye is dropped in. */
  const use = (r: LightReagent) => {
    const a = lightApplyOf(steps.current, r);
    if (a === 'pour') {
      loaded = r;
      w.fillVial(DOSE_ML);
      for (let k = 0; k < 30 / DT && w.state !== 'done'; k++) {
        w.hand = Math.min(MAX_TILT, w.hand + DT);
        frame();
      }
      w.hand = 0;
      wait(0.5);
    } else if (a === 'drip') {
      w.drip(FLASK.x, FLASK.top + 1);
      wait(0.6);
    } else frame();
    return a;
  };
  const shake = (s: number) => {
    w.shake = 1;
    wait(s);
    w.shake = 0;
  };
  /** Waits until `ok`, up to `s` seconds. */
  const until = (ok: () => boolean, s: number) => {
    for (let k = 0; k < s / DT && !ok(); k++) frame();
  };
  return { w, steps, seen, use, wait, shake, until };
}

describe('the traffic-light lesson, step by step', () => {
  it('starts on the glucose and refuses the other reagents there', () => {
    const { steps, use, w } = lab();
    expect(steps.current).toBe('glucose');
    expect(use('naoh')).toBe('wrong');
    expect(use('dye')).toBe('wrong');
    expect(w.flaskMl).toBe(0);
    expect(steps.current).toBe('glucose');
  });

  it('moves through every step as it happens in the flask, and fills the observation table', () => {
    const { steps, seen, use, shake, until, w } = lab();
    expect(use('glucose')).toBe('pour');
    expect(steps.current).toBe('naoh');
    expect(w.flaskMl).toBeCloseTo(DOSE_ML, 1);
    use('naoh');
    expect(steps.current).toBe('dye');
    expect(w.flaskMl).toBeCloseTo(2 * DOSE_ML, 1);
    for (let k = 1; k < DYE_DROPS; k++) expect(use('dye')).toBe('drip');
    expect(steps.current).toBe('dye');
    use('dye');
    expect(steps.current).toBe('settle');
    expect(w.shade).not.toBe('yellow'); // the dye goes in green, rich in oxygen
    until(() => steps.current !== 'settle', 120);
    expect(steps.current).toBe('gentle');
    expect(use('glucose')).toBe('none'); // the flask itself now
    shake(1);
    until(() => steps.current !== 'gentle', 2);
    expect(steps.current).toBe('hard');
    until(() => w.shade === 'yellow', 60);
    shake(3);
    until(() => steps.current !== 'hard', 2);
    expect(steps.current).toBe('back');
    until(() => steps.finished, 120);
    expect(steps.finished).toBe(true);

    const rows = observations(steps, seen);
    expect(rows.map((r) => r.what)).toEqual(['stand', 'gentle', 'hard', 'back']);
    expect(rows[0]!.colours[0]).toBe('green');
    expect(rows[0]!.colours.at(-1)).toBe('yellow');
    expect(rows[1]!.colours.at(-1)).toBe('red');
    expect(rows[2]!.colours.at(-1)).toBe('green');
    expect(rows[3]!.colours).toEqual(['green', 'red', 'yellow']);
    for (const r of rows) expect(r.seconds).toBeGreaterThan(0);
  });

  it('leaves the times empty for steps not yet done', () => {
    const { steps, seen } = lab();
    expect(observations(steps, seen).every((r) => r.seconds === null && r.colours.length === 0)).toBe(true);
  });

  it('asks for the reagent each step needs, and none for the steps done with the flask', () => {
    for (const step of LIGHT_STEPS) {
      for (const r of ['glucose', 'naoh', 'dye'] as const) {
        const a = lightApplyOf(step, r);
        if (!NEEDS[step]) expect(a).toBe('none');
        else expect(a === 'wrong').toBe(r !== NEEDS[step]);
      }
    }
    expect(lightApplyOf(null, 'dye')).toBe('none');
  });
});

describe('shaking the yellow flask', () => {
  /** A flask made up, dyed and settled to yellow. */
  function settled() {
    const L = lab();
    L.use('glucose');
    L.use('naoh');
    for (let k = 0; k < DYE_DROPS; k++) L.use('dye');
    L.until(() => L.w.shade === 'yellow', 120);
    return L;
  }
  const peak = (s: number) => {
    const { w, shake, until } = settled();
    const order: Shade[] = ['yellow', 'red', 'green'];
    let most: Shade = 'yellow';
    w.shake = 1;
    for (let k = 0; k < s / DT; k++) {
      w.step(DT);
      if (order.indexOf(w.shade) > order.indexOf(most)) most = w.shade;
    }
    shake(0);
    until(() => {
      if (order.indexOf(w.shade) > order.indexOf(most)) most = w.shade;
      return w.shade === 'yellow';
    }, 60);
    return most;
  };

  it('turns red with a short shake and green with a long hard one, and goes back to yellow standing', () => {
    expect(peak(1)).toBe('red');
    expect(peak(3)).toBe('green');
  });

  it('does not change without dye, however hard the flask is shaken', () => {
    const { w, use, shake } = lab();
    use('glucose');
    use('naoh');
    shake(3);
    expect(w.dyeMl).toBe(0);
    expect(w.shade).toBe('yellow');
  });
});
