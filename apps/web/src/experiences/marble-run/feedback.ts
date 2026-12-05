// Marble run on the board: the marble's place on the 3x3 light grid, its speed as colour and pitch, walls as beeps.
// Pure mapping, no DOM.
import type { BoardFeedback, RGB } from '../_handson/board/useBoard';
import { clamp01, heat, scaleRgb } from '../_forces/boardfx';
import { BOARD_H, BOARD_W, MAX_TILT, slopeAccel } from './model';

/** The fastest the marble gets: a full-tilt roll down the length of the board (v = sqrt(2 a L)). */
export const SPEED_TOP = Math.sqrt(2 * slopeAccel(MAX_TILT) * BOARD_H);

/** Brightness 0..1 of each of the nine cells for a marble at (x, y) metres on the board: a dot that moves smoothly
 * from cell to cell (it lights the cells whose centres are within one cell of it). */
export function dotCells(x: number, y: number): number[] {
  const cx = (x / BOARD_W) * 3 - 0.5;
  const cy = (y / BOARD_H) * 3 - 0.5;
  const out: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push(clamp01(1 - Math.hypot(c - cx, r - cy)));
  return out;
}

export interface MarbleState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Hardest impact speed this frame, m/s. */
  bump: number;
  /** Board tilt, degrees. */
  tiltDeg: number;
}

export function marbleFeedback(m: MarbleState): BoardFeedback {
  const speed = Math.hypot(m.vx, m.vy);
  const t = clamp01(speed / SPEED_TOP);
  const color: RGB = heat(t);
  const lights = dotCells(m.x, m.y).map((k) => scaleRgb(color, 0.03 + 0.97 * k));
  const moving = speed > 0.02;
  return {
    lights,
    // A rolling hum: pitch and loudness follow the speed, silent when still.
    tone: moving ? { f: 110 + 520 * t, vol: 0.15 + 0.5 * t } : null,
    beep: m.bump > 0.35 ? { f: 700 + 600 * clamp01(m.bump / SPEED_TOP), ms: 35 } : undefined,
    buzz: clamp01(0.5 * t + m.bump / SPEED_TOP),
    buttons: [color, null],
    screen: {
      title: `MARBLE  tilt ${m.tiltDeg.toFixed(0)}`,
      big: `${speed.toFixed(2)} m/s`,
      note: speed < 0.02 ? 'resting' : 'rolling',
      color,
      level: t,
    },
  };
}
