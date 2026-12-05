// The titration as a PEP lab lesson (酸碱中和滴定, simplified): pipette the acid into the flask, add the indicator,
// fill the burette and note the start reading, titrate while swirling, stop at the first pale pink that stays after
// a swirl and note the final reading, then work out c(HCl). The book repeats the run two or three times and takes
// the mean; here another run adds a row to the table. Which step is current, what applying a reagent does at that
// step, and the table. Pure: no DOM.
import { mean } from '../_shared/lesson';
import { readBurette, type Titration } from './titrationModel';

export const TITR_STEPS = ['acid', 'indicator', 'fill', 'titrate', 'end'] as const;
export type TitrStep = (typeof TITR_STEPS)[number];

/** The reagents, in the order they stand in the row along the bottom (and are used). */
export const TITR_REAGENTS = ['hcl', 'indicator', 'naoh'] as const;
export type TitrReagent = (typeof TITR_REAGENTS)[number];

/** The reagent each step is done with. */
export const NEEDS: Record<TitrStep, TitrReagent> = { acid: 'hcl', indicator: 'indicator', fill: 'naoh', titrate: 'naoh', end: 'naoh' };

/** "Add 2-3 drops of phenolphthalein": the step is done with the second. */
export const INDICATOR_DROPS = 2;

/** The book waits about half a minute for the pink to stay before it calls the end point; the app waits this long (s). */
export const LASTS_S = 3;

/** Whether what step `step` asks for has happened in run `m`; `recorded`: the end point has been noted. */
export function stepDone(step: TitrStep, m: Titration, recorded: boolean): boolean {
  switch (step) {
    case 'acid':
      return m.acidIn;
    case 'indicator':
      return m.indicator >= INDICATOR_DROPS;
    case 'fill':
      return m.filled;
    case 'titrate':
      return m.landed > 0;
    case 'end':
      return recorded;
  }
}

/** The end point notes itself once the pink has stayed long enough with nothing more added. */
export const pinkStays = (m: Titration) => m.pinkFor >= LASTS_S;

/** The end point can be noted by hand (Enter, the button) once titrating has begun. */
export const canRecord = (step: TitrStep | null) => step === 'end';

export type Apply = 'pipette' | 'indicator' | 'fill' | 'tap' | 'another' | 'wrong' | 'none';

/**
 * What applying reagent `r` (tilting the board, holding the button or Space) does while `step` is current (null:
 * all done). The step's own reagent does the step; another reagent does nothing but say which one is needed. When
 * all is done, the acid starts another run.
 */
export function applyOf(step: TitrStep | null, r: TitrReagent): Apply {
  if (step === null) return r === 'hcl' ? 'another' : 'none';
  if (r !== NEEDS[step]) return 'wrong';
  switch (step) {
    case 'acid':
      return 'pipette';
    case 'indicator':
      return 'indicator';
    case 'fill':
      return 'fill';
    default:
      return 'tap';
  }
}

/** One run as noted in the table: the acid's volume, the burette's start and final readings (mL). */
export interface Run {
  vAcid: number;
  start: number;
  final: number;
  /** Drops added past the first lasting pink (negative: noted before it). */
  over: number;
}

/** The run from a titration at the moment its end point is noted. */
export const runOf = (m: Titration): Run => ({ vAcid: m.recipe.vAcid, start: m.start, final: m.reading, over: m.released - m.endDrops });

/** V(NaOH) used: final minus start, a burette reading. */
export const usedMl = (r: Run) => readBurette(r.final - r.start);

/** c(HCl) = c(NaOH) x V(NaOH) / V(HCl), mol/L. */
export const acidOf = (cBase: number, r: Run) => (cBase * usedMl(r)) / r.vAcid;

export interface TableRow extends Run {
  used: number;
  c: number;
}

/** The data table: each run with its volume used and its c(HCl), and the means (null with no runs). */
export function table(runs: readonly Run[], cBase: number): { rows: TableRow[]; meanUsed: number | null; meanC: number | null } {
  const rows = runs.map((r) => ({ ...r, used: usedMl(r), c: acidOf(cBase, r) }));
  return { rows, meanUsed: mean(rows.map((r) => r.used)), meanC: mean(rows.map((r) => r.c)) };
}

/** How far a result is from the acid really in the flask, as a share of it. */
export const errorShare = (c: number, cTrue: number) => (c - cTrue) / cTrue;
