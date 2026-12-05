// Careful pour on the board: the beaker fills up the light grid in the colours of the layers, the pouring sound
// rises in pitch as the beaker fills (the air column above the liquid gets shorter), the knob picks the liquid.
// Pure mapping, no DOM.
import type { BoardFeedback, RGB } from '../_handson/board/useBoard';
import { clamp01, scaleRgb } from '../_forces/boardfx';
import { CAPACITY, CELLS, JUG_HEIGHT_PER_WIDTH, JUG_LEVEL, LIQUIDS, mixColor, type Liquid, type PourState } from './model';

/** The liquid for a knob reading: one detent per liquid, starting from the middle one. `n` is the knob's 0..1 over
 * `steps` detents (relative to where it began), `steps` the detent count of that range. */
export function liquidFromKnob(n: number, steps: number): number {
  return Math.max(0, Math.min(LIQUIDS.length - 1, Math.floor(LIQUIDS.length / 2) + Math.round((n - 0.5) * steps)));
}

/** Colour of each grid row of the beaker, bottom to top, read from the real column of liquid (null if that row is
 * still empty). Row r covers the cells [r, r+1) / 3 of the beaker. */
export function rowColors(s: PourState): (RGB | null)[] {
  const out: (RGB | null)[] = [];
  const per = CELLS / 3;
  for (let r = 0; r < 3; r++) {
    const cell = Math.floor((r + 0.5) * per);
    const c = mixColor(s, cell);
    out.push(c[3] > 0 ? ([Math.round(c[0]), Math.round(c[1]), Math.round(c[2])] as RGB) : null);
  }
  return out;
}

/** The light-grid pattern: rows fill from the bottom as the volume rises; the top of the liquid dims in proportion. */
export function fillLights(volume: number, rows: readonly (RGB | null)[]): RGB[] {
  const out: RGB[] = [];
  // Top grid row first; `b` counts the beaker's thirds from the bottom.
  for (let b = 2; b >= 0; b--) {
    const fill = clamp01((volume / CAPACITY) * 3 - b);
    const c = rows[b] ?? [60, 60, 60];
    for (let k = 0; k < 3; k++) out.push(scaleRgb(c, fill > 0 ? 0.25 + 0.75 * fill : 0.02));
  }
  return out;
}

/** Which third of the beaker (0..3) the volume has reached: a beep marks each new one. */
export const thirdsOf = (volume: number) => Math.floor(clamp01(volume / CAPACITY) * 3 + 1e-9);

/** Colour of the liquid at the top of the big beaker (the liquid last poured), the liquid's own when empty. */
function bigColor(p: PourBoardState): RGB {
  const top = [...p.rows].reverse().find((c) => c !== null);
  return top ?? (p.liquid.color as RGB);
}

export interface PourBoardState {
  volume: number;
  rows: readonly (RGB | null)[];
  /** mL/s entering the beaker. */
  flow: number;
  turbulence: number;
  liquid: Liquid;
  /** Thirds of the beaker crossed since the last frame (0 or more), and whether it is now full. */
  crossed: number;
  full: boolean;
  /** Fastest flow the liquid can give, mL/s, to scale loudness. */
  flowMax: number;
}

export function pourFeedback(p: PourBoardState): BoardFeedback {
  const fill = clamp01(p.volume / CAPACITY);
  const pouring = p.flow > 0.05;
  const col = p.liquid.color as RGB;
  return {
    lights: fillLights(p.volume, p.rows),
    // The note of a bottle being filled climbs as it fills.
    tone: pouring ? { f: 220 * Math.pow(4, fill), vol: 0.15 + 0.5 * clamp01(p.flow / p.flowMax) } : null,
    beep: p.crossed > 0 ? { f: p.full ? 1568 : 988, ms: p.full ? 220 : 90 } : undefined,
    buzz: pouring ? clamp01(p.turbulence) * 0.6 : 0,
    ring: col,
    buttons: [col, null],
    // The board draws the beaker in the hand itself, tipped by its own motion sensor, so it follows the hand at once.
    picture: {
      kind: 'V',
      fields: { m: 'r', ha: 1 / JUG_HEIGHT_PER_WIDTH, hl: JUG_LEVEL, hc: col, hm: 'liquid', sg: !p.full, bc: bigColor(p), bl: fill },
      lines: [{ kind: 'u', text: p.liquid.name.toUpperCase().slice(0, 20) }],
    },
    screen: {
      title: p.liquid.name.toUpperCase().slice(0, 20),
      big: `${p.volume.toFixed(0)} mL`,
      note: p.full ? 'beaker full' : pouring ? `pour ${p.flow.toFixed(0)} mL/s` : 'tilt to pour',
      color: col,
      level: fill,
    },
  };
}
