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
export const EXERCISE = { cBase: 0.1, vAcid: 25.0, cAcid: [0.05, 0.15] as const };

/** A new round: an acid of unknown concentration, picked at random in the exercise's range. */
export function randomRecipe(rand: () => number = Math.random): Recipe {
  const [lo, hi] = EXERCISE.cAcid;
  return { cBase: EXERCISE.cBase, vAcid: EXERCISE.vAcid, cAcid: lo + rand() * (hi - lo) };
}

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

/** One round of the titration: drops leave the burette, fall, land as a cloud and mix in. */
export class Titration {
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

  /** `fallS`: how long a drop takes from the tip to the liquid. */
  constructor(
    readonly recipe: Recipe,
    readonly fallS = 0,
  ) {
    this.endDrops = endPointDrops(recipe);
  }

  /** The burette holds no more drops. */
  get empty() {
    return (this.released + 1) * DROP_ML > BURETTE_ML + 1e-9;
  }

  /** Lets one drop go. False when the burette is empty. */
  addDrop(): boolean {
    if (this.empty) return false;
    this.released++;
    this.falling.push(this.fallS);
    return true;
  }

  /** Advances `dt` seconds with the flask swirled at `swirl` (0..1). Returns the drops that landed. */
  step(dt: number, swirl: number): number {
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
    return readBurette(this.delivered);
  }

  /** mL of liquid in the flask. */
  get flaskMl() {
    return this.recipe.vAcid + this.landed * DROP_ML;
  }

  /** pH of the mixed flask, the cloud left out. */
  get mixedPh() {
    const r = this.recipe;
    return phOf(r.cAcid * r.vAcid, r.cBase * (this.landed * DROP_ML - this.unmixed), this.flaskMl);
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
