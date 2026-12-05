import type { KindConfig } from './config';

/** dt clamp so a stalled tab does not produce a huge jump. */
const MAX_DT = 0.25;
const MIN_DT = 0.001;

const alphaFor = (cutoffHz: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dt);
};

/**
 * Low-pass in normalized (0..1) space.
 *  - adaptive: cutoff rises with speed, so a still value is calm and a quick move keeps up (one-euro style).
 *  - envelope: fast attack, slow release (sound, shake).
 *  - none: pass through.
 * Time-based, so the feel does not depend on the frame rate.
 */
export class Smoother {
  private y: number | undefined;
  private dx = 0;
  private lastT = 0;
  constructor(private mode: KindConfig['smooth']) {}

  reset() {
    this.y = undefined;
    this.dx = 0;
  }

  step(x: number, tMs: number): number {
    const m = this.mode;
    if (m.mode === 'none' || this.y === undefined) {
      this.y = x;
      this.lastT = tMs;
      this.dx = 0;
      return x;
    }
    const dt = Math.min(MAX_DT, Math.max(MIN_DT, (tMs - this.lastT) / 1000));
    this.lastT = tMs;
    if (m.mode === 'envelope') {
      const tau = (x > this.y ? m.attackMs : m.releaseMs) / 1000;
      this.y += (x - this.y) * (1 - Math.exp(-dt / tau));
      return this.y;
    }
    const rawSpeed = (x - this.y) / dt;
    this.dx += (rawSpeed - this.dx) * alphaFor(1, dt);
    const cutoff = m.minCutoffHz + m.beta * Math.abs(this.dx);
    this.y += (x - this.y) * alphaFor(cutoff, dt);
    return this.y;
  }
}

/**
 * Pouring like tipping a cup: nothing until the tilt passes `threshold`, then rising smoothly to a full
 * pour at `full` degrees. Gentle at first so a slow tip gives a slow pour.
 */
export function pourFromTilt(tiltDeg: number, threshold = 30, full = 100): number {
  if (!(tiltDeg > threshold)) return 0;
  const t = Math.min(1, (tiltDeg - threshold) / Math.max(1, full - threshold));
  return Math.pow(t, 1.4);
}

/** Total tilt from flat face-up (0) to face-down (180), from pitch and roll in degrees. */
export function tiltFromPitchRoll(pitchDeg: number, rollDeg: number): number {
  const r = Math.PI / 180;
  const c = Math.cos(pitchDeg * r) * Math.cos(rollDeg * r);
  return Math.acos(Math.max(-1, Math.min(1, c))) / r;
}

/** How long a shake fades on the `shake` prop, ms (board and phone alike). */
export const SHAKE_DECAY_MS = 500;

/** Perceptual loudness 0..1 from an RMS fraction of full scale (speech is around 0.05..0.2). */
export function loudness(rmsFraction: number): number {
  return Math.min(1, Math.sqrt(Math.max(0, rmsFraction) / 0.25));
}
