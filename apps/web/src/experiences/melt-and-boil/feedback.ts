// Melt and boil on the board: the kit has no thermometer, so the knob is the plate's heater, tilting stirs, the
// buttons bring new ice and drop in cubes, and the board carries the water: the lights are its thermometer (or the
// ice left, or the bubbles of the boil), the speaker clicks with the bubbles and beeps at each change of state, the
// knob's ring glows with the heater and the screen shows the temperature. Pure mappings, no drawing.
import type { BoardFeedback, RGB } from '../_handson/board/useBoard';
import { STATE_LABEL, T_BOIL, T_START, clamp, heaterOf, iceOf, lerp, phaseOf, tempOf, type Phase, type Sample, type State } from './model';

const OFF: RGB = [0, 0, 0];
/** Colour stops of the thermometer, °C: the coldest ice blue, melting ice pale, warm water orange, boiling red. */
const THERMO: [number, RGB][] = [
  [T_START, [30, 80, 255]],
  [0, [150, 215, 255]],
  [T_BOIL / 2, [255, 150, 30]],
  [T_BOIL, [255, 30, 0]],
];
const ICE: RGB = [190, 225, 255];
const BUBBLE: RGB = [255, 255, 255];
/** The notes of a C major chord, one per phase from solid to boiling: the beep climbs as the water gains energy. */
export const PHASE_HZ: Record<Phase, number> = { solid: 262, melting: 330, liquid: 392, boiling: 523 };
const BEEP_MS = 120;
/** Rows a bubble climbs per second at the weakest and at a full rolling boil (animation, not physics). */
const BUBBLE_ROWS_PER_S: [number, number] = [1.5, 6];

const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(lerp(a[i]!, b[i]!, clamp(t, 0, 1)))) as RGB;
const scale = (c: RGB, k: number): RGB => [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)];

/** The thermometer's colour at T °C. */
export function thermoColour(T: number): RGB {
  if (T <= THERMO[0]![0]) return THERMO[0]![1];
  for (let i = 1; i < THERMO.length; i++) {
    const [t1, c1] = THERMO[i]!;
    const [t0, c0] = THERMO[i - 1]!;
    if (T <= t1) return mix(c0, c1, (T - t0) / (t1 - t0));
  }
  return THERMO[THERMO.length - 1]![1];
}

/** The thermometer's fill 0..1: the starting ice at the bottom, boiling at the top. */
export const thermoLevel = (T: number) => clamp((T - T_START) / (T_BOIL - T_START), 0, 1);

/** Light k of the 3x3 grid counted from the bottom left, row by row upward, as an index into the grid's top-left order. */
const fromBottom = (k: number) => (2 - Math.floor(k / 3)) * 3 + (k % 3);

/** A bar graph: `level` 0..1 of the nine lights lit from the bottom, the edge light lit in proportion. */
export function fill(level: number, c: RGB, rest: RGB = OFF): RGB[] {
  const lit = clamp(level, 0, 1) * 9;
  const out: RGB[] = Array.from({ length: 9 }, () => rest);
  for (let k = 0; k < 9; k++) out[fromBottom(k)] = mix(rest, c, lit - k);
  return out;
}

/**
 * The nine lights. With ice in the beaker, the ice left fills the grid from the top (white) over the water (its
 * thermometer colour, dim). Liquid water is a thermometer: the fill and colour of its temperature. Bubbles (from
 * the first nucleation on the hot floor to a rolling boil) rise up the three columns as white dots, faster the
 * harder it boils; `time` (s) moves them.
 */
export function meltLights(s: Sample, bubbles: number, time: number): RGB[] {
  const T = tempOf(s.h);
  const ice = iceOf(s.h);
  const c = thermoColour(T);
  if (ice > 0) {
    return fill(1 - ice, scale(c, 0.35), ICE);
  }
  const out = fill(thermoLevel(T), c);
  const b = clamp(bubbles, 0, 1);
  if (b > 0) {
    const speed = lerp(BUBBLE_ROWS_PER_S[0], BUBBLE_ROWS_PER_S[1], b);
    for (let col = 0; col < 3; col++) {
      // Each column's bubble starts at its own phase so the three do not rise in step.
      const pos = (time * speed + col * 1.37) % 3; // 0 at the bottom row .. 3 at the top
      const row = 2 - Math.floor(pos);
      const i = row * 3 + col;
      out[i] = mix(out[i]!, BUBBLE, b);
    }
  }
  return out;
}

/** The knob's ring: red with the heater's power, blue with the chiller's. */
export function heaterRing(setpoint: number): RGB {
  const p = heaterOf(setpoint);
  return p >= 0 ? [Math.round(255 * p), Math.round(40 * p), 0] : [0, Math.round(60 * -p), Math.round(255 * -p)];
}

/** The small screen: the state, the water's temperature big, and what the hand holds (the plate's setting, a stir). */
export function meltScreen(s: Sample, state: State, setpoint: number, stir: number) {
  const T = tempOf(s.h);
  const shown = Math.abs(T) < 0.05 ? 0 : T;
  return {
    title: STATE_LABEL[state],
    big: `${shown.toFixed(1)} C`,
    note: `Plate ${Math.round(setpoint)}C` + (Math.round(stir * 100) > 0 ? ` stir ${Math.round(stir * 100)}%` : ''),
    color: thermoColour(T),
    level: thermoLevel(T),
  };
}

export interface MeltBoardIn {
  s: Sample;
  state: State;
  /** The phase on the previous frame (undefined on the first: no beep). */
  lastPhase: Phase | undefined;
  setpoint: number;
  stir: number;
  /** Bubbles 0..1: the larger of the boil and the nucleation before it. */
  bubbles: number;
  time: number;
  /** A uniform random number 0..1 for this frame (clicks fall at random, like real bubbles). */
  rand: number;
  /** A beep to play this frame for an event the page saw (a cube dropped in, new ice). */
  event?: { f: number; ms: number };
}

/** Everything the board shows this frame. */
export function meltFeedback(o: MeltBoardIn): BoardFeedback {
  const phase = phaseOf(o.state);
  const changed = o.lastPhase !== undefined && o.lastPhase !== phase;
  return {
    lights: meltLights(o.s, o.bubbles, o.time),
    // A bubble bursting is a click: about one click per frame at a rolling boil, a few while the floor first fizzes.
    clicks: o.rand < clamp(o.bubbles, 0, 1) ? 1 : 0,
    beep: changed ? { f: PHASE_HZ[phase], ms: BEEP_MS } : o.event,
    ring: heaterRing(o.setpoint),
    buttons: [[60, 60, 60], scale(ICE, 0.5)],
    screen: meltScreen(o.s, o.state, o.setpoint, o.stir),
  };
}
