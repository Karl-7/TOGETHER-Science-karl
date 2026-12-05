// Bat echo: timing and goal rules. Pure, no DOM.
// Positions along the sonar axis are fractions of the axis length (0 = the bat's mouth, 1 = the far wall).

export const DIST_MIN = 30;
export const DIST_MAX = 400;
/** Sound travels this many axis lengths per second on screen (slowed right down so children can see it). */
export const SOUND_SPEED = 0.6;
/** How far from the bat the near and far ends of the sensor range sit. */
export const NEAR = 0.1;
export const FAR = 0.9;
/** The moth is found when the hand is this close (mm) to it, held for `HOLD_SECONDS`. */
export const FIND_TOLERANCE = 16;
export const HOLD_SECONDS = 2;
export const PING_EVERY = 2.8;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 0..1 across the sensor range. */
export function fraction(mm: number): number {
  return clamp((mm - DIST_MIN) / (DIST_MAX - DIST_MIN), 0, 1);
}

export function mmFromFraction(f: number): number {
  return DIST_MIN + clamp(f, 0, 1) * (DIST_MAX - DIST_MIN);
}

/** Where an object at `mm` sits on the axis. */
export function axisPosition(mm: number): number {
  return NEAR + (FAR - NEAR) * fraction(mm);
}

/** Inverse of `axisPosition`. */
export function mmFromAxis(pos: number): number {
  return mmFromFraction((pos - NEAR) / (FAR - NEAR));
}

/** Seconds from a ping leaving the bat to its echo arriving back, for an object at `mm`. Closer is quicker. */
export function roundTrip(mm: number): number {
  return (2 * axisPosition(mm)) / SOUND_SPEED;
}

/** Radius (axis lengths) of a sound front that left `age` seconds ago. */
export const frontRadius = (age: number) => Math.max(0, age) * SOUND_SPEED;

/** Pick where the moth hides: away from both ends so it is always reachable. */
export function pickMoth(rand: () => number = Math.random): number {
  return Math.round(120 + rand() * 200);
}

/** 0..1, how close the hand is to the moth (1 = on it). Used for the warm shimmer. */
export function nearness(handMm: number, mothMm: number): number {
  const d = Math.abs(handMm - mothMm) / 70;
  return Math.exp(-d * d);
}

export interface Dwell {
  /** Seconds held on the moth so far. */
  held: number;
  found: boolean;
}

/** Hold the hand on the moth for two seconds. Slipping off lets the count drain rather than snap to zero. */
export function stepDwell(s: Dwell, dt: number, handMm: number, mothMm: number): Dwell {
  if (s.found) return s;
  const on = Math.abs(handMm - mothMm) <= FIND_TOLERANCE;
  const held = clamp(s.held + (on ? dt : -dt * 1.5), 0, HOLD_SECONDS);
  return { held, found: held >= HOLD_SECONDS };
}
