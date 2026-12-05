// The pour lab on the board: the lights are the flask, filled as high as the liquid stands and in the colour it
// shows (colourless until the dye is in); the speaker pours, drips and bubbles the way the stream does (bubbles only
// when the stream drags air in: that air is what turns the dye). Pure mapping, no DOM.
import type { BoardFeedback, RGB } from '../_handson/board/useBoard';
import { clamp01, scaleRgb } from '../_forces/boardfx';
import { flaskColour, type Linear } from './dye';
import type { LightReagent } from './lightLesson';
import { CHEM, MAX_TILT, PourWorld, Q_DRIP } from './pourPhysics';
import type { PourTelemetry } from './pourScene';

/** A linear-light colour as the 0..255 sRGB the board's lights take (the sRGB transfer function). */
export const toSrgb = (c: Linear): RGB =>
  c.map((v) => Math.round(255 * clamp01(v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))) as RGB;

/** The 3x3 grid as the flask: rows light from the bottom up as high as the liquid stands, the top one in part. */
export function flaskLights(col: RGB, fill: number): RGB[] {
  const out: RGB[] = [];
  for (let b = 2; b >= 0; b--) {
    const lit = clamp01(fill * 3 - b);
    for (let k = 0; k < 3; k++) out.push(scaleRgb(col, lit));
  }
  return out;
}

/**
 * The experiment's reagents, for the row along the bottom, in the lesson's order (lightLesson.ts LIGHT_REAGENTS), by
 * their message keys: two colourless solutions (clear glass) and the indigo carmine, a deep blue.
 */
const CLEAR_GLASS = 'rgba(225, 236, 248, 0.9)';
export const REAGENTS = [
  { id: 'glucose', key: 'light.reagent.glucose', color: CLEAR_GLASS },
  { id: 'naoh', key: 'light.reagent.naoh', color: CLEAR_GLASS },
  { id: 'dye', key: 'light.reagent.dye', color: '#1f3fa8' },
] as const satisfies readonly { id: LightReagent; key: string; color: string }[];

let peak = 0;
/** The fastest pour the hand can give (ml/s): the full vial tipped at once to the steepest tilt, run through the lab's
 * own physics, the peak of the evened-out flow the scene reports. Worked out once, on first use. */
export function fastestPour(): number {
  if (!peak) {
    const w = new PourWorld();
    w.hand = MAX_TILT;
    for (let i = 0; w.state !== 'done' && i < 60 * 60; i++) {
      w.step(1 / 60);
      peak = Math.max(peak, w.qs);
    }
  }
  return peak;
}

/** 0..1 on a log scale (loudness is heard that way) from where something starts to the fastest pour. */
const loudness = (q: number, from: number) => (q <= from ? 0 : clamp01(Math.log(q / from) / Math.log(fastestPour() / from)));

export function pourFeedback(t: PourTelemetry): BoardFeedback {
  const col = toSrgb(flaskColour(...t.dye, t.tint));
  const sounds: NonNullable<BoardFeedback['sounds']> = [];
  // A stream pours from where the liquid stops leaving in drops; it bubbles once it is fast enough to drag air in.
  if (t.q > Q_DRIP) sounds.push({ effect: 'pour', level: loudness(t.q, Q_DRIP) });
  else if (t.landed > 0) sounds.push({ effect: 'drip' });
  if (t.q > CHEM.q0) sounds.push({ effect: 'bubble', level: loudness(t.q, CHEM.q0) });
  return {
    lights: flaskLights(col, t.fill),
    sounds,
    screen: {
      title: `FLASK  ${t.tint > 0 ? t.shade.toUpperCase() : 'CLEAR'}`,
      big: `${t.q.toFixed(1)} ml/s`,
      note: `poured ${t.poured.toFixed(0)} ml`,
      color: col,
      level: t.fill,
    },
  };
}
