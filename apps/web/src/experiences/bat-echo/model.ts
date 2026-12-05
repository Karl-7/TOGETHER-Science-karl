// Bat echo: sonar geometry and timing. Pure, no DOM.
// World units are metres. The bat's mouth sits at x = 0 and calls along +x; y runs across the cave (+y toward the
// floor). The hand sensor sets how far away the moth flies.

export const DIST_MIN = 30;
export const DIST_MAX = 400;
/** Speed of sound in air at about 20 °C. */
export const SPEED_OF_SOUND = 343;
/** On screen, sound is slowed down this many times so the pulses can be followed by eye. */
export const SLOWDOWN = 80;
/** Visible speed of the sound fronts, metres of scene per second of screen time. */
export const VIEW_SPEED = SPEED_OF_SOUND / SLOWDOWN;
/** The bat calls this often (screen seconds); long enough for the far wall's echo to come home first. */
export const PING_EVERY = 2.6;
/** Closest and farthest moth distance the hand range maps to. */
export const MOTH_NEAR = 0.6;
export const MOTH_FAR = 4.4;
/** The cave's back wall. */
export const WALL_X = 5;
/** Half the cave height. */
export const CAVE_HALF = 1.6;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 0..1 across the sensor range. */
export function fraction(mm: number): number {
  return clamp((mm - DIST_MIN) / (DIST_MAX - DIST_MIN), 0, 1);
}

export function mmFromFraction(f: number): number {
  return DIST_MIN + clamp(f, 0, 1) * (DIST_MAX - DIST_MIN);
}

/** Sensor reading (mm) to the moth's distance from the bat (m). */
export function mothDistance(mm: number): number {
  return MOTH_NEAR + (MOTH_FAR - MOTH_NEAR) * fraction(mm);
}

/** Inverse of `mothDistance`, as a 0..1 fraction of the sensor range. */
export function fractionFromDistance(m: number): number {
  return clamp((m - MOTH_NEAR) / (MOTH_FAR - MOTH_NEAR), 0, 1);
}

/** Real time (ms) between a call and its echo from something `m` metres away: out and back at the speed of sound. */
export function echoDelayMs(m: number): number {
  return ((2 * Math.max(0, m)) / SPEED_OF_SOUND) * 1000;
}

/** Screen seconds for the same round trip, at the slowed viewing speed. */
export function viewRoundTrip(m: number): number {
  return (2 * Math.max(0, m)) / VIEW_SPEED;
}

/** Radius (m) of a sound front `age` screen seconds after it left. */
export const frontRadius = (age: number) => Math.max(0, age) * VIEW_SPEED;

export type ReflectorKind = 'moth' | 'rock' | 'wall';

export interface Reflector {
  id: string;
  kind: ReflectorKind;
  label: string;
  /** Centre of the reflecting surface (for the wall, the point straight ahead). */
  x: number;
  y: number;
  /** Size of the reflecting surface (m); bigger things send back more sound. */
  size: number;
}

/** Fixed features of the cave: a stalagmite rising from the floor, a stalactite from the ceiling, the back wall. */
export const CAVE: readonly Reflector[] = [
  { id: 'mite', kind: 'rock', label: 'Stalagmite', x: 1.7, y: 0.95, size: 0.3 },
  { id: 'tite', kind: 'rock', label: 'Stalactite', x: 3.2, y: -0.72, size: 0.3 },
  { id: 'wall', kind: 'wall', label: 'Wall', x: WALL_X, y: 0, size: 1.4 },
];

/** Path length (m) from the mouth to a reflector's near surface. */
export function pathTo(r: Reflector): number {
  if (r.kind === 'wall') return r.x;
  return Math.max(0.05, Math.hypot(r.x, r.y) - r.size * 0.35);
}

/**
 * Relative echo strength, 0..1: grows with the reflector's size and falls with distance (sound spreads on the way
 * out and again on the way back). Scaled so a 0.3 m rock at 1 m is about 0.8.
 */
export function echoStrength(r: Reflector): number {
  const d = Math.max(0.3, pathTo(r));
  return clamp((2.7 * r.size) / Math.pow(d, 1.6), 0, 1);
}

/** The moth's position for a given distance: it drifts a little across the beam as it flutters. */
export function mothAt(distance: number, time: number, still = false): Reflector {
  const sway = still ? 0 : Math.sin(time * 0.9) * 0.12 + Math.sin(time * 2.3) * 0.04;
  return { id: 'moth', kind: 'moth', label: 'Moth', x: distance, y: -0.15 + sway, size: 0.16 };
}

export interface Echo {
  id: string;
  /** Real delay (ms). */
  delayMs: number;
  strength: number;
}

/** Every echo one call produces, nearest first. */
export function echoesFor(reflectors: readonly Reflector[]): Echo[] {
  return reflectors
    .map((r) => ({ id: r.id, delayMs: echoDelayMs(pathTo(r)), strength: echoStrength(r) }))
    .sort((a, b) => a.delayMs - b.delayMs);
}

/** Longest delay shown on the echo trace (ms): just past the back wall. */
export const TRACE_MS = Math.ceil(echoDelayMs(WALL_X) / 5) * 5;

/** Screen seconds of a call's life mapped to the trace's real-time axis (ms). */
export const traceMsAt = (age: number) => (age / SLOWDOWN) * 1000;

// ---- the board answers: what the child hears and sees in the hand ---------------------------------------------

export type Rgb = [number, number, number];

/** The bat's own call, a short high chirp (Hz). */
export const CALL_BEEP = { f: 3200, ms: 40 } as const;

/** Pitch of the echo beep per kind of reflector: the small bright moth rings high, the big wall low. */
export const ECHO_PITCH: Record<ReflectorKind, number> = { moth: 2400, rock: 1500, wall: 900 };

/** The beep for an echo of this kind and strength: weaker echoes are shorter. */
export function echoBeep(kind: ReflectorKind, strength: number): { f: number; ms: number } {
  return { f: ECHO_PITCH[kind], ms: Math.round(30 + 90 * clamp(strength, 0, 1)) };
}

const scale = (c: Rgb, k: number): Rgb => [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)];
const AMBER: Rgb = [255, 170, 40];
const COOL: Rgb = [90, 150, 255];

/**
 * Light grid: a ruler of the moth's distance (more cells lit the farther it is, a dim amber glow), a cool flash in
 * the middle when the bat calls, and the whole grid flashing amber when the moth's echo comes home.
 */
export function batLights(distFraction: number, callFlash: number, echoFlash: number): Rgb[] {
  const lit = Math.max(1, Math.ceil(clamp(distFraction, 0, 1) * 9));
  return Array.from({ length: 9 }, (_, i) => {
    // fill from the bottom row up so the ruler grows like a bar
    const rank = 8 - i;
    let c: Rgb = rank < lit ? scale(AMBER, 0.12) : [0, 0, 0];
    if (echoFlash > 0) c = c.map((v, k) => Math.max(v, Math.round(AMBER[k]! * clamp(echoFlash, 0, 1)))) as Rgb;
    if (i === 4 && callFlash > 0) c = c.map((v, k) => Math.max(v, Math.round(COOL[k]! * clamp(callFlash, 0, 1)))) as Rgb;
    return c;
  });
}

/** Small screen: the moth's distance and the real (not slowed) time its echo takes. */
export function batScreen(distanceM: number, delayMs: number, distFraction: number) {
  return {
    title: 'Bat echo',
    big: `${distanceM.toFixed(2)} m`,
    note: `echo ${delayMs.toFixed(1)} ms`,
    color: AMBER,
    level: clamp(distFraction, 0, 1),
  };
}
