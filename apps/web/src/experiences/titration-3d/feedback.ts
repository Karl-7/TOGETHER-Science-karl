// The titration on the board: the lights are the flask, in the colour of the mixed solution, with the fresh pink
// cloud in the middle where the drops land; the speaker drips for every drop that lands and sloshes while a swirl
// mixes; the screen is the burette reading. Pure mapping, no DOM.
import type { BoardFeedback, RGB } from '../_handson/board/useBoard';
import { clamp01 } from '../_forces/boardfx';
import { BURETTE_ML, MIX, phenolphthaleinColour, type Linear, type Stage } from './titrationModel';
import type { TitrReagent } from './titrationLesson';

/**
 * The experiment's reagents, for the row along the bottom (_shared/ReagentStrip), in the lesson's order
 * (titrationLesson.ts TITR_REAGENTS), by their message keys. All three are colourless solutions, so each swatch is
 * clear glass; the names tell them apart.
 */
const CLEAR_GLASS = 'rgba(225, 236, 248, 0.9)';
export const REAGENTS = [
  { id: 'hcl', key: 'titr.reagent.hcl', color: CLEAR_GLASS },
  { id: 'indicator', key: 'titr.reagent.indicator', color: CLEAR_GLASS },
  { id: 'naoh', key: 'titr.reagent.naoh', color: CLEAR_GLASS },
] as const satisfies readonly { id: TitrReagent; key: string; color: string }[];

/** One frame of the titration as the board needs it. */
export interface TitrationFrame {
  /** The burette reading, mL. */
  reading: number;
  /** Colour of the mixed flask, linear light. */
  flask: Linear;
  /** How strongly the unmixed cloud shows, 0..1. */
  cloud: number;
  /** pH inside the cloud (the base itself). */
  cloudPh: number;
  /** Drops that landed this frame. */
  landed: number;
  /** How hard the flask is swirled, 0..1. */
  swirl: number;
  stage: Stage;
  /** The burette is empty. */
  empty: boolean;
}

/** A linear-light colour as the 0..255 sRGB the board's lights take (the sRGB transfer function, IEC 61966-2-1). */
export const toSrgb = (c: Linear): RGB =>
  c.map((v) => Math.round(255 * clamp01(v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))) as RGB;

const mixRgb = (a: RGB, b: RGB, k: number): RGB => a.map((v, i) => Math.round(v + (b[i]! - v) * k)) as RGB;

/**
 * A swirl is heard once it mixes faster than the flask does standing: its own share of the mixing rate
 * (swirl / swirlS) passes the still flask's (1 / stillS). A hand's tremble stays quiet.
 */
export const HEARD_SWIRL = MIX.swirlS / MIX.stillS;

export const NOTE: Record<Stage, string> = { acid: 'acid left', mixing: 'swirl to mix', end: 'end point?', over: 'overshoot' };

export function titrationFeedback(f: TitrationFrame): BoardFeedback {
  const flask = toSrgb(f.flask);
  const cloud = mixRgb(flask, toSrgb(phenolphthaleinColour(f.cloudPh)), clamp01(f.cloud));
  const lights = Array.from({ length: 9 }, (_, i) => (i === 4 ? cloud : flask));
  const sounds: NonNullable<BoardFeedback['sounds']> = [];
  if (f.landed > 0) sounds.push({ effect: 'drip' });
  if (f.swirl > HEARD_SWIRL) sounds.push({ effect: 'pour', level: clamp01(f.swirl) });
  const pink = f.stage === 'end' || f.stage === 'over';
  return {
    lights,
    sounds,
    ring: pink ? flask : null,
    buttons: [pink ? flask : null, null],
    screen: {
      title: 'TITRATION',
      big: `${f.reading.toFixed(2)} mL`,
      note: f.empty ? 'burette empty' : NOTE[f.stage],
      color: flask,
      level: clamp01(f.reading / BURETTE_ML),
    },
  };
}
