// Pure logic for "Mix the light": additive RGB mixing, target matching and the knob hand-over between lights.

export type Rgb = [number, number, number];
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Matching succeeds when the mixed colour is this close to the target (0..1, Euclidean in RGB / sqrt 3). */
export const MATCH_TOLERANCE = 0.1;
/** Seconds the colour must stay matched before it counts. */
export const MATCH_HOLD = 0.7;

export const CHANNELS = ['Red', 'Green', 'Blue'] as const;

/** Spotlights add: each channel is the light of that one lamp. */
export function mix(levels: Rgb): Rgb {
  return [clamp01(levels[0]), clamp01(levels[1]), clamp01(levels[2])];
}

export function distance(a: Rgb, b: Rgb): number {
  const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  return d / Math.sqrt(3);
}

export function isMatch(mixed: Rgb, target: Rgb, tol = MATCH_TOLERANCE): boolean {
  return distance(mixed, target) <= tol;
}

/** 0..1 closeness for a "getting warmer" glow. */
export function closeness(mixed: Rgb, target: Rgb): number {
  return clamp01(1 - distance(mixed, target) / 0.55);
}

export function toCss(c: Rgb, alpha = 1): string {
  return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${alpha})`;
}

export function toBytes(c: Rgb): Rgb {
  return [Math.round(c[0] * 255), Math.round(c[1] * 255), Math.round(c[2] * 255)];
}

/** Friendly targets in a gentle order, from one-light-plus-one to subtler blends. All reachable. */
export const TARGETS: { name: string; rgb: Rgb }[] = [
  { name: 'Yellow', rgb: [1, 1, 0] },
  { name: 'Cyan', rgb: [0, 1, 1] },
  { name: 'Orange', rgb: [1, 0.5, 0] },
  { name: 'Purple', rgb: [0.55, 0.15, 1] },
  { name: 'Pink', rgb: [1, 0.35, 0.65] },
  { name: 'Lime', rgb: [0.6, 1, 0.1] },
  { name: 'Sky', rgb: [0.3, 0.7, 1] },
  { name: 'Magenta', rgb: [1, 0, 1] },
];

export const targetAt = (i: number) => TARGETS[((i % TARGETS.length) + TARGETS.length) % TARGETS.length];

/**
 * One knob, three lights. Turning the knob drives the selected light, but only once the knob has moved
 * away from where it sat when the light was picked, so switching lights never makes a light jump.
 */
export interface KnobState {
  selected: number;
  /** Knob position when the current light was selected, or null once it has been picked up. */
  anchor: number | null;
}

export function selectChannel(state: KnobState, index: number, knob: number): KnobState {
  return { selected: ((index % 3) + 3) % 3, anchor: knob };
}

export function nextChannel(state: KnobState, knob: number): KnobState {
  return selectChannel(state, state.selected + 1, knob);
}

export function applyKnob(
  state: KnobState,
  levels: Rgb,
  knob: number,
  pickup = 0.03,
): { state: KnobState; levels: Rgb } {
  if (state.anchor !== null && Math.abs(knob - state.anchor) < pickup) return { state, levels };
  const next: Rgb = [...levels] as Rgb;
  next[state.selected] = clamp01(knob);
  return { state: state.anchor === null ? state : { ...state, anchor: null }, levels: next };
}

/** Angle of a dial for a level: -135deg (off) to +135deg (full). */
export const dialAngle = (level: number) => -135 + clamp01(level) * 270;

/** Level from a pointer position around a dial centre, ignoring the dead zone at the bottom. */
export function levelFromPointer(dx: number, dy: number, previous: number): number {
  // angle in degrees, 0 = straight up, clockwise positive
  let a = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (a > 135 || a < -135) return previous > 0.5 ? 1 : 0;
  a = Math.max(-135, Math.min(135, a));
  return (a + 135) / 270;
}

/** Size of one spotlight head in stage pixels: bigger on wide screens so the lamps read at a glance. */
export function lampSize(stageWidth: number): { w: number; h: number; lens: number } {
  const w = stageWidth < 600 ? 40 : 52;
  return { w, h: Math.round(w * 0.6), lens: Math.round(w * 0.36) };
}
