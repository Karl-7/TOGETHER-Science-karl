// The magnets lab on the board: the stronger the force between the magnets, the brighter the lights and the louder and
// higher the speaker's hum; green-blue while they pull, pink while they push; a clink when they snap together.
// Pure mapping, no DOM.
import type { BoardFeedback, RGB } from '../_handson/board/useBoard';
import { clamp01, scaleRgb } from '../_forces/boardfx';
import { ATTRACT_HEX, REPEL_HEX } from './colours';
import { MAX_GAP, clackStrength, heldForce } from './physics';

const rgbOf = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
export const PULL_RGB = rgbOf(ATTRACT_HEX);
export const PUSH_RGB = rgbOf(REPEL_HEX);

// The force falls off steeply with the gap, so it is shown on a log scale between the two ends of the range the
// hands can give: the faces touching and the farthest gap, both from the lab's own physics.
const F_NEAR = Math.abs(heldForce(0));
const F_FAR = Math.abs(heldForce(MAX_GAP));

/** 0..1 strength of a force (N) on a log scale between the weakest and the strongest the lab can show. */
export function strengthOf(force: number): number {
  const f = Math.abs(force);
  return f <= F_FAR ? 0 : clamp01(Math.log(f / F_FAR) / Math.log(F_NEAR / F_FAR));
}

export interface Magnets3dState {
  /** Face-to-face gap, metres. */
  gap: number;
  /** Force on magnet B along the bars, N; negative pulls. */
  force: number;
  /** The faces touch. */
  touching: boolean;
  /** Closing speed of a collision this frame (m/s), 0 when there is none. */
  clack: number;
}

export function magnets3dFeedback(s: Magnets3dState): BoardFeedback {
  const t = strengthOf(s.force);
  const pull = s.force < 0;
  const col = pull ? PULL_RGB : PUSH_RGB;
  const glow = scaleRgb(col, t);
  const clack = s.clack > 0;
  return {
    lights: glow,
    // Held apart, the pull is felt in the hand; touching, nothing moves.
    buzz: s.touching ? 0 : t * t,
    // The hum climbs two octaves from the weakest to the strongest force; it gives way to the clink.
    tone: t > 0 && !clack ? { f: 220 * Math.pow(4, t), vol: t } : null,
    sounds: clack ? [{ effect: 'clink', level: clackStrength(s.clack) }] : [],
    ring: glow,
    screen: {
      title: pull ? 'MAGNETS  PULL' : 'MAGNETS  PUSH',
      big: `${(s.gap * 1000).toFixed(0)} mm`,
      note: `force ${Math.abs(s.force).toFixed(2)} N`,
      color: col,
      level: t,
    },
  };
}
