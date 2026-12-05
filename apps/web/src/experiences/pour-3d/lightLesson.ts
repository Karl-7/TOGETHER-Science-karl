// The chemical traffic light as a lab lesson: pour the glucose solution and the sodium hydroxide solution into the
// flask, add a few drops of indigo carmine, let it stand until it is yellow, shake it a little (red), shake it hard
// (green), and let it stand again (back to yellow). Which step is current, what a reagent does at each step, and the
// observation table from what was seen. Pure: no DOM.
import type { SeenLog, StepTracker } from '../_shared/lesson';
import { DROP_ML, DYE_FULL_ML, FLASK, type Shade } from './pourPhysics';

export const LIGHT_STEPS = ['glucose', 'naoh', 'dye', 'settle', 'gentle', 'hard', 'back'] as const;
export type LightStep = (typeof LIGHT_STEPS)[number];

/** The reagents, in the order they stand in the row along the bottom (and are used). */
export const LIGHT_REAGENTS = ['glucose', 'naoh', 'dye'] as const;
export type LightReagent = (typeof LIGHT_REAGENTS)[number];

/** The reagent each step is done with; the others are done with the flask itself. */
export const NEEDS: Partial<Record<LightStep, LightReagent>> = { glucose: 'glucose', naoh: 'naoh', dye: 'dye' };

/** Each solution is measured out as half of what the flask is made up with. */
export const DOSE_ML = FLASK.start / 2;

/** "Add a few drops of indigo carmine": as many as give the flask its full colour. */
export const DYE_DROPS = Math.round(DYE_FULL_ML / DROP_ML);

/** What the lesson reads from the flask and the vial each frame. */
export interface LightState {
  /** The solution in the vial, null for none. */
  loaded: LightReagent | null;
  /** The vial has been poured out and all of it has landed. */
  poured: boolean;
  /** ml of dye in the flask. */
  dyeMl: number;
  shade: Shade;
}

/** Whether what step `step` asks for has happened. */
export function lightStepDone(step: LightStep, s: LightState): boolean {
  switch (step) {
    case 'glucose':
    case 'naoh':
      return s.loaded === step && s.poured;
    case 'dye':
      return s.dyeMl >= DYE_DROPS * DROP_ML * (1 - 1e-9);
    case 'settle':
    case 'back':
      return s.shade === 'yellow';
    case 'gentle':
      return s.shade === 'red';
    case 'hard':
      return s.shade === 'green';
  }
}

export type LightApply = 'pour' | 'drip' | 'wrong' | 'none';

/**
 * What using reagent `r` does while `step` is current (null: all done). The step's own solution is poured from the
 * vial, the dye goes in from the dropper; another reagent does nothing but say which one is needed. The steps that
 * are done with the flask itself take no reagent.
 */
export function lightApplyOf(step: LightStep | null, r: LightReagent): LightApply {
  const need = step ? NEEDS[step] : undefined;
  if (!need) return 'none';
  if (r !== need) return 'wrong';
  return r === 'dye' ? 'drip' : 'pour';
}

/** One row of the observation table: what was done, the colours seen in order, and how long it took (s). */
export interface ObservationRow {
  what: 'stand' | 'gentle' | 'hard' | 'back';
  colours: Shade[];
  seconds: number | null;
}

/**
 * The observation table, from the colours seen during each step and when each step ended: the dye left to stand
 * (from the first drop until it was yellow), a little shaking, hard shaking, and standing again. A row has no time
 * until its step is done.
 */
export function observations(steps: StepTracker<LightStep>, seen: SeenLog<LightStep, Shade>): ObservationRow[] {
  const k = (id: LightStep) => LIGHT_STEPS.indexOf(id);
  const took = (id: LightStep) => {
    const end = steps.doneAt[k(id)];
    const start = steps.startOf(k(id));
    return end != null && start != null ? end - start : null;
  };
  // the dye's own colours (its green, as it goes in) belong with the standing that follows
  const stand = [...seen.of('dye'), ...seen.of('settle')].filter((c, i, a) => i === 0 || a[i - 1] !== c);
  return [
    { what: 'stand', colours: stand, seconds: took('settle') },
    { what: 'gentle', colours: [...seen.of('gentle')], seconds: took('gentle') },
    { what: 'hard', colours: [...seen.of('hard')], seconds: took('hard') },
    { what: 'back', colours: [...seen.of('back')], seconds: took('back') },
  ];
}
