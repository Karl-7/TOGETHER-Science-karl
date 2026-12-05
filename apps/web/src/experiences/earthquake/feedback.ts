// Earthquake on the board: a scrolling seismograph on the light grid, rumble with the ground motion, a warning beep
// for every new crack. Pure mapping, no DOM.
import type { BoardFeedback, RGB } from '../_handson/board/useBoard';
import { clamp01, heat, scaleRgb } from '../_forces/boardfx';
import { FREQ_MAX, FREQ_MIN, FLOORS_MAX, FLOORS_MIN, PGA_MAX, STOREY_M, clamp, naturalFreq, type Tower } from './model';

/** Seismograph: three columns are the last three readings (oldest left), each a bar rising from the bottom row.
 * `amp` values are 0..1 shaking strength. Rows run green, yellow, red. */
export function seismoLights(amp: readonly number[]): RGB[] {
  const out: RGB[] = [];
  const rowHeat = [0.95, 0.55, 0.3]; // top row, middle row, bottom row
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const fill = clamp01(clamp01(amp[c] ?? 0) * 3 - (2 - r));
      out.push(scaleRgb(heat(rowHeat[r]!), 0.03 + 0.97 * fill));
    }
  }
  return out;
}

/** Roof drift as a fraction of the building height (the "floor drift" engineers watch). */
export const driftOf = (t: Pick<Tower, 'xs' | 'floors'>) => Math.abs(t.xs) / (t.floors * STOREY_M);

/** How close the shaking rhythm is to the building's own: 1 on resonance, falling to 0 an octave away. */
export function resonanceOf(freq: number, floors: number): number {
  return clamp01(1 - Math.abs(Math.log2(freq / naturalFreq(floors))));
}

/** The knob moves the shaking rhythm on the same log scale as the slider: `step` 0..steps. */
export const freqFromKnob = (n: number, startStep: number, steps: number) =>
  FREQ_MIN * Math.pow(FREQ_MAX / FREQ_MIN, clamp(startStep + (n - 0.5) * steps, 0, steps) / steps);

/**
 * Hand distance to a number of floors: farther up means a taller building. `n` is the normalised distance 0..1.
 * Given the floors shown now, the count changes only once the hand is a whole floor's height away from them, so a
 * hand held still at a boundary (the sensor's jitter) does not rebuild the tower over and over.
 */
export function floorsFromDistance(n: number, current?: number): number {
  const x = FLOORS_MIN + clamp01(n) * (FLOORS_MAX - FLOORS_MIN);
  if (current !== undefined && Math.abs(x - current) < 1) return current;
  return Math.round(x);
}

export interface QuakeState {
  /** Ground shaking now, g. */
  pga: number;
  /** Recent shaking strengths for the seismograph, 0..1, oldest first. */
  history: readonly number[];
  freq: number;
  floors: number;
  isolated: boolean;
  drift: number;
  damage: number;
  /** Cracks that opened this frame. */
  newCracks: number;
}

export function quakeFeedback(s: QuakeState): BoardFeedback {
  const n = clamp01(s.pga / PGA_MAX);
  const res = resonanceOf(s.freq, s.floors);
  const ok: RGB = s.isolated ? [30, 200, 90] : [90, 90, 110];
  return {
    lights: seismoLights(s.history),
    noise: n,
    buzz: n,
    beep: s.newCracks > 0 ? { f: 1400, ms: 110 } : undefined,
    ring: scaleRgb(heat(0.3 + 0.7 * res), 0.1 + 0.9 * res * (n > 0.02 ? 1 : 0.3)),
    buttons: [ok, null],
    screen: {
      title: s.isolated ? 'QUAKE  isolated' : 'QUAKE  fixed base',
      big: `${s.pga.toFixed(2)} g`,
      note: `drift ${(s.drift * 100).toFixed(2)}%  ${s.floors}fl`,
      color: heat(s.damage),
      level: s.damage,
    },
  };
}
