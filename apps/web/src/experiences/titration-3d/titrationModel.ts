// The chemistry of the 3D titration: sodium hydroxide from a burette, drop by drop, into hydrochloric acid with
// phenolphthalein. Strong acid and strong base, so the pH follows from the moles alone (H+ + OH- -> H2O) and the
// water's own ions. Pure: no DOM, no three.js.

export type Linear = [number, number, number];

/** Ionic product of water at 25 C: Kw = 1.0e-14, pKw = 14.00 (CRC Handbook of Chemistry and Physics). */
export const KW = 1e-14;

/**
 * Phenolphthalein's visual transition range, pH 8.2 (colourless) to 10.0 (fully coloured): the standard indicator
 * tables (e.g. CRC Handbook, "Acid-base indicators"). Above it the solution is the deep magenta of the indicator's
 * pink form.
 */
export const PHENOLPHTHALEIN = { from: 8.2, to: 10.0 } as const;

/**
 * The indicator constant, as the textbook rule "an indicator changes over pKIn +/- 1" gives it from the range above:
 * its middle. The share of the pink form at a pH is then 1 / (1 + 10^(pKIn - pH)).
 */
export const PKIN = (PHENOLPHTHALEIN.from + PHENOLPHTHALEIN.to) / 2;

/** A 50 mL burette, read to the nearest 0.05 mL (half of its 0.1 mL graduation), and one drop from its tip. */
export const BURETTE_ML = 50;
export const READ_ML = 0.05;
export const DROP_ML = 0.05;

/**
 * How fast a fresh drop's cloud spreads into the flask (time constants, s). Standing, the drop's own momentum and
 * slow convection spread it over several seconds (molecular diffusion alone would take hours); a full swirl stirs
 * the whole flask in a fraction of a second. These shape how the flask looks, not the end point: the chemistry
 * (pH, colour after mixing, end-point volume) does not depend on them.
 */
export const MIX = { stillS: 8, swirlS: 0.3 } as const;

/** What is titrated: concentrations in mol/L, the acid's volume in mL. */
export interface Recipe {
  cBase: number;
  cAcid: number;
  vAcid: number;
}

/**
 * The exercise as set up: 0.100 M NaOH in the burette, 25.0 mL of acid pipetted into the flask. The acid's
 * concentration is unknown to the pupil: a dilute school acid somewhere in this range, so the end point lies well
 * inside the 50 mL burette (12.5 to 37.5 mL here) and moves from round to round.
 */
export const EXERCISE = { cBase: 0.1, vAcid: 25.0, cAcid: [0.05, 0.15] as const, start: [0, 1] as const };

/** A new round: an acid of unknown concentration, picked at random in the exercise's range. */
export function randomRecipe(rand: () => number = Math.random): Recipe {
  const [lo, hi] = EXERCISE.cAcid;
  return { cBase: EXERCISE.cBase, vAcid: EXERCISE.vAcid, cAcid: lo + rand() * (hi - lo) };
}

/**
 * Where the burette is filled to: as the book says, to the zero mark or a little below it, so the start reading is
 * somewhere in the first millilitre (EXERCISE.start), read like any reading.
 */
export function randomStart(rand: () => number = Math.random): number {
  const [lo, hi] = EXERCISE.start;
  return Math.min(hi - READ_ML, readBurette(lo + rand() * (hi - lo)));
}

/**
 * How long the app's hands take (s): the pipette to run out, the burette to fill. A real pipette drains in about
 * fifteen seconds; the app keeps it short. Timing of the picture, not chemistry.
 */
export const HANDS = { pipetteS: 3, fillS: 1.5 } as const;

/**
 * pH of a solution holding `nAcid` mmol of strong acid and `nBase` mmol of strong base in `vTotal` mL. From the
 * charge balance [H+] = [OH-] + (nAcid - nBase)/V with [H+][OH-] = Kw, so exactly 7 at equivalence and right in the
 * excess-acid and excess-base regimes alike.
 */
export function phOf(nAcid: number, nBase: number, vTotal: number): number {
  const d = (nAcid - nBase) / vTotal; // mol/L of acid left (negative: base in excess)
  const root = Math.sqrt(d * d + 4 * KW);
  // the two forms of the same root, each without cancellation on its own side
  const h = d >= 0 ? (d + root) / 2 : (2 * KW) / (root - d);
  return -Math.log10(h);
}

/** pH of the flask once `vBase` mL of the burette's base has mixed into the acid. */
export const phAfter = (r: Recipe, vBase: number) => phOf(r.cAcid * r.vAcid, r.cBase * vBase, r.vAcid + vBase);

/** The volume of base that holds exactly the acid's moles (mL). */
export const equivalence = (r: Recipe) => (r.cAcid * r.vAcid) / r.cBase;

/** The share of phenolphthalein in its pink form at a pH, 0..1. */
export const pinkShare = (ph: number) => 1 / (1 + Math.pow(10, PKIN - ph));

/**
 * The indicator's pink form seen fully, as linear light through the flask: the magenta the app's other
 * phenolphthalein scenes use (#ff2d95). It absorbs green most, blue a little, red not at all.
 */
const FULL_PINK: Linear = [1, 0.0262, 0.3005];
/** A colourless solution: white light through it unchanged. */
export const CLEAR: Linear = [1, 1, 1];
const ABSORB = FULL_PINK.map((t) => -Math.log(t)) as Linear;

/**
 * The colour of the flask at a pH, as linear light: white light through the solution, each channel dimmed by the
 * pink form after Beer-Lambert (absorbance in proportion to how much of the indicator is pink).
 */
export function phenolphthaleinColour(ph: number): Linear {
  const a = pinkShare(ph);
  return ABSORB.map((k) => Math.exp(-k * a)) as Linear;
}

export type Shade = 'colourless' | 'pink' | 'magenta';
/** The name of the colour, by the indicator's published range. */
export const shadeOf = (ph: number): Shade => (ph < PHENOLPHTHALEIN.from ? 'colourless' : ph <= PHENOLPHTHALEIN.to ? 'pink' : 'magenta');

/** A burette reading: the volume to the nearest 0.05 mL. */
export const readBurette = (v: number) => Math.round(v / READ_ML) * READ_ML;

/**
 * The end point a careful pupil finds: the number of drops after which the mixed flask first stays pink, i.e. its
 * pH reaches phenolphthalein's lower bound. Found from the model's own pH, drop by drop from the equivalence point.
 */
export function endPointDrops(r: Recipe): number {
  let n = Math.max(0, Math.floor(equivalence(r) / DROP_ML));
  while (phAfter(r, n * DROP_ML) < PHENOLPHTHALEIN.from) n++;
  return n;
}

/** The acid's concentration a pupil works out from a reading: c(HCl) = c(NaOH) x V(NaOH) / V(HCl). */
export const acidFrom = (r: Recipe, reading: number) => (r.cBase * reading) / r.vAcid;

/** The cloud is seen while it changes a colour by at least one step of an 8-bit display. */
export const VISIBLE_CLOUD = 1 / 255;

/** 'acid': colourless after mixing; 'mixing': a pink cloud still shows; 'end': the first lasting pink; 'over': more. */
export type Stage = 'acid' | 'mixing' | 'end' | 'over';

/** pH of the flask after `drops` drops of the burette's base have mixed in: what a pH meter reads once it settles. */
export const phAfterDrops = (r: Recipe, drops: number) => phAfter(r, drops * DROP_ML);

/**
 * The pH curve so far: one point (mL of base, pH once mixed) for the acid alone and for each drop that has landed.
 */
export function curvePoints(r: Recipe, landed: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k <= landed; k++) out.push([k * DROP_ML, phAfterDrops(r, k)]);
  return out;
}

/**
 * One run of the titration, from the empty flask on: the acid pipetted in, the indicator dropped in, the burette
 * filled to its start reading, then drops of base leave the burette, fall, land as a cloud and mix in.
 */
export class Titration {
  /** mL of acid in the flask so far (the pipette runs out to recipe.vAcid). */
  acidMl = 0;
  private pipetting = false;
  /** Drops of indicator that have reached the flask. */
  indicator = 0;
  /** Seconds each falling indicator drop still has to fall. */
  private dropper: number[] = [];
  /** How full the burette is, 0 (empty) to 1 (filled to the start reading). */
  fill = 0;
  private filling = false;
  /** Seconds the mixed flask has stayed pink with nothing falling into it. */
  pinkFor = 0;
  /** Drops that have left the burette. */
  released = 0;
  /** Drops that have reached the flask. */
  landed = 0;
  /** mL of base that has landed but not yet mixed into the flask: the pink cloud. */
  unmixed = 0;
  /** The end point of this round (drops). */
  readonly endDrops: number;
  /** Seconds each falling drop still has to fall. */
  private falling: number[] = [];

  /** `fallS`: how long a drop takes from the tip to the liquid; `start`: the burette's start reading, mL. */
  constructor(
    readonly recipe: Recipe,
    readonly fallS = 0,
    readonly start = 0,
  ) {
    this.endDrops = endPointDrops(recipe);
  }

  /** All the acid is in the flask. */
  get acidIn() {
    return this.acidMl >= this.recipe.vAcid;
  }

  /** The pipette is running out into the flask: share of its acid still in it, null when it is not in use. */
  get pipette(): number | null {
    return this.pipetting ? 1 - this.acidMl / this.recipe.vAcid : null;
  }

  /** Lets the pipette run out into the flask. */
  pipetteIn(): boolean {
    if (this.acidIn || this.pipetting) return false;
    this.pipetting = true;
    return true;
  }

  /** Lets one drop of indicator go from the dropper. */
  addIndicator(): void {
    this.dropper.push(this.fallS);
  }

  /** Progress 0..1 of each indicator drop still in the air. */
  get indicatorInAir(): number[] {
    return this.fallS > 0 ? this.dropper.map((t) => 1 - t / this.fallS) : [];
  }

  /** Fills the burette to its start reading. */
  fillBurette(): boolean {
    if (this.fill > 0) return false;
    this.filling = true;
    return true;
  }

  get filled() {
    return this.fill >= 1;
  }

  /** The burette holds no more drops (or has not been filled). */
  get empty() {
    return !this.filled || this.start + (this.released + 1) * DROP_ML > BURETTE_ML + 1e-9;
  }

  /** Lets one drop go. False when the burette is empty. */
  addDrop(): boolean {
    if (this.empty) return false;
    this.released++;
    this.falling.push(this.fallS);
    return true;
  }

  /** Advances `dt` seconds with the flask swirled at `swirl` (0..1). Returns the drops of base that landed. */
  step(dt: number, swirl: number): number {
    const r = this.recipe;
    if (this.pipetting) {
      this.acidMl = Math.min(r.vAcid, this.acidMl + (r.vAcid / HANDS.pipetteS) * dt);
      if (this.acidIn) this.pipetting = false;
    }
    if (this.filling) {
      this.fill = Math.min(1, this.fill + dt / HANDS.fillS);
      if (this.filled) this.filling = false;
    }
    this.dropper = this.dropper.map((t) => t - dt).filter((t) => {
      if (t > 0) return true;
      if (this.acidMl > 0) this.indicator++;
      return false;
    });
    let landed = 0;
    this.falling = this.falling.map((t) => t - dt).filter((t) => {
      if (t > 0) return true;
      landed++;
      return false;
    });
    // the cloud mixes in: slowly standing, fast with a swirl
    this.unmixed *= Math.exp(-dt * (1 / MIX.stillS + Math.max(0, swirl) / MIX.swirlS));
    this.unmixed += landed * DROP_ML;
    this.landed += landed;
    const pink = this.indicator > 0 && (this.stage === 'end' || this.stage === 'over') && this.falling.length === 0;
    this.pinkFor = pink ? this.pinkFor + dt : 0;
    return landed;
  }

  /** Progress 0..1 of each drop still in the air, for the picture. */
  get inAir(): number[] {
    return this.fallS > 0 ? this.falling.map((t) => 1 - t / this.fallS) : [];
  }

  /** mL out of the burette. */
  get delivered() {
    return this.released * DROP_ML;
  }

  /** What the burette reads now (mL, to 0.05). */
  get reading() {
    return readBurette(this.start + this.delivered);
  }

  /** Where the liquid stands in the burette, on its scale (mL), null while it is empty; it rises while it fills. */
  get meniscus(): number | null {
    if (this.fill <= 0) return null;
    return BURETTE_ML - this.fill * (BURETTE_ML - this.start) + this.delivered;
  }

  /** mL of liquid in the flask. */
  get flaskMl() {
    return this.acidMl + this.landed * DROP_ML;
  }

  /** pH of the mixed flask, the cloud left out; NaN while the flask is empty. */
  get mixedPh() {
    const r = this.recipe;
    if (this.acidMl <= 0) return Number.NaN;
    return phOf(r.cAcid * this.acidMl, r.cBase * (this.landed * DROP_ML - this.unmixed), this.flaskMl);
  }

  /** The colour of the mixed flask, linear light: colourless until the indicator is in. */
  get flaskColour(): Linear {
    return this.indicator > 0 && this.acidMl > 0 ? phenolphthaleinColour(this.mixedPh) : CLEAR;
  }

  /** The colour of a fresh drop's cloud, linear light. */
  get cloudColour(): Linear {
    return this.indicator > 0 ? phenolphthaleinColour(this.cloudPh) : CLEAR;
  }

  /** How strongly the cloud shows, 0..1: one drop's worth unmixed is a full cloud. */
  get cloud() {
    return Math.min(1, this.unmixed / DROP_ML);
  }

  /** The pH inside the cloud: the base as it leaves the burette. */
  get cloudPh() {
    return phOf(0, this.recipe.cBase, 1);
  }

  get stage(): Stage {
    if (this.cloud >= VISIBLE_CLOUD) return 'mixing';
    return this.landed < this.endDrops ? 'acid' : this.landed === this.endDrops ? 'end' : 'over';
  }
}
