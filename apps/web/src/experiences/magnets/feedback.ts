// Magnets on the board: the force between the magnets as light, buzz and a click. Pure mapping, no DOM.
import type { BoardFeedback, RGB } from '../_handson/board/useBoard';
import { clamp01, scaleRgb } from '../_forces/boardfx';
import { GAP_MAX, gapMm, relativeForce } from './model';

export const PULL_COLOR: RGB = [40, 110, 255];
export const PUSH_COLOR: RGB = [255, 50, 40];

/** Cells of the 3x3 grid from the centre outward: the force fills the grid like a spreading glow. */
export const FILL_ORDER = [4, 1, 3, 5, 7, 0, 2, 6, 8];

// Force is a steep inverse power of the gap: it is shown on a log scale between touching and the far end of the range.
const F_MAX = Math.abs(relativeForce(0.02, 0));
const F_MIN = Math.abs(relativeForce(GAP_MAX, 0));

/** 0..1 strength of a relative force on a log scale between the weakest and strongest the stage can show. */
export function strengthOf(force: number): number {
  const f = Math.abs(force);
  if (f <= F_MIN) return 0;
  return clamp01(Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN));
}

export interface MagnetsState {
  /** Facing gap, magnet lengths. */
  gap: number;
  /** Flip animation 0..1 (relativeForce takes it). */
  flip: number;
  /** The pair attracts (unlike poles facing). */
  attract: boolean;
  snapped: boolean;
  /** This frame the magnets just clicked together. */
  clicked: boolean;
  /** This frame the magnet was just flipped. */
  flipped: boolean;
}

export function magnetsFeedback(s: MagnetsState): BoardFeedback {
  const force = relativeForce(s.gap, s.flip);
  const t = strengthOf(force);
  const color = s.attract ? PULL_COLOR : PUSH_COLOR;
  const lit = t * 9;
  const lights = Array.from({ length: 9 }, (_, i) => {
    const rank = FILL_ORDER.indexOf(i);
    return scaleRgb(color, 0.04 + 0.96 * clamp01(lit - rank));
  });
  return {
    lights,
    buzz: s.snapped ? 0 : t * t,
    beep: s.clicked ? { f: 1800, ms: 40 } : s.flipped ? { f: 520, ms: 70 } : undefined,
    ring: scaleRgb(color, 0.15 + 0.85 * t),
    buttons: [color, null],
    screen: {
      title: s.attract ? 'MAGNETS  PULL' : 'MAGNETS  PUSH',
      big: `${gapMm(s.gap).toFixed(0)} mm`,
      note: `force ${Math.abs(force).toFixed(2)}`,
      color,
      level: t,
    },
  };
}
