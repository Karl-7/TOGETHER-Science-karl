// Pure logic for "Mix the light": additive RGB mixing, colour readouts and the knob hand-over between lights.

export type Rgb = [number, number, number];
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export const CHANNELS = ['Red', 'Green', 'Blue'] as const;

/** Spotlights add: each channel is the light of that one lamp. */
export function mix(levels: Rgb): Rgb {
  return [clamp01(levels[0]), clamp01(levels[1]), clamp01(levels[2])];
}

export function toCss(c: Rgb, alpha = 1): string {
  return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${alpha})`;
}

export function toBytes(c: Rgb): Rgb {
  return [Math.round(clamp01(c[0]) * 255), Math.round(clamp01(c[1]) * 255), Math.round(clamp01(c[2]) * 255)];
}

export function toHex(c: Rgb): string {
  return '#' + toBytes(c).map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

// ---- colour science: dominant wavelength --------------------------------------------------------------------

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

/** CIE 1931 xy chromaticity of an sRGB colour (D65). Null for black. */
export function chromaticity(c: Rgb): [number, number] | null {
  const r = toLinear(clamp01(c[0]));
  const g = toLinear(clamp01(c[1]));
  const b = toLinear(clamp01(c[2]));
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * b;
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const s = X + Y + Z;
  return s < 1e-6 ? null : [X / s, Y / s];
}

export const WHITE: [number, number] = [0.3127, 0.329];

/** CIE 1931 2-degree spectral locus, [nm, x, y]. */
export const LOCUS: Array<[number, number, number]> = [
  [380, 0.1741, 0.005], [420, 0.1714, 0.0051], [440, 0.1644, 0.0109], [450, 0.1566, 0.0177],
  [455, 0.151, 0.0227], [460, 0.144, 0.0297], [465, 0.1355, 0.0399], [470, 0.1241, 0.0578],
  [475, 0.1096, 0.0868], [480, 0.0913, 0.1327], [485, 0.0687, 0.2007], [490, 0.0454, 0.295],
  [495, 0.0235, 0.4127], [500, 0.0082, 0.5384], [505, 0.0039, 0.6548], [510, 0.0139, 0.7502],
  [515, 0.0389, 0.812], [520, 0.0743, 0.8338], [525, 0.1142, 0.8262], [530, 0.1547, 0.8059],
  [535, 0.1929, 0.7816], [540, 0.2296, 0.7543], [545, 0.2658, 0.7243], [550, 0.3016, 0.6923],
  [555, 0.3373, 0.6589], [560, 0.3731, 0.6245], [565, 0.4087, 0.5896], [570, 0.4441, 0.5547],
  [575, 0.4788, 0.5202], [580, 0.5125, 0.4866], [585, 0.5448, 0.4544], [590, 0.5752, 0.4242],
  [595, 0.6029, 0.3965], [600, 0.627, 0.3725], [605, 0.6482, 0.3514], [610, 0.6658, 0.334],
  [615, 0.6801, 0.3197], [620, 0.6915, 0.3083], [625, 0.7006, 0.2993], [630, 0.7079, 0.292],
  [640, 0.719, 0.2809], [650, 0.726, 0.274], [660, 0.73, 0.27], [680, 0.7334, 0.2666], [700, 0.7347, 0.2653],
];

/** Where a ray from white along (dx, dy) crosses the spectral locus, as a wavelength, or null if it misses. */
function hitLocus(dx: number, dy: number): number | null {
  const [wx, wy] = WHITE;
  for (let i = 1; i < LOCUS.length; i++) {
    const [l0, x0, y0] = LOCUS[i - 1]!;
    const [l1, x1, y1] = LOCUS[i]!;
    const ex = x1 - x0;
    const ey = y1 - y0;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((x0 - wx) * ey - (y0 - wy) * ex) / den;
    const u = ((x0 - wx) * dy - (y0 - wy) * dx) / den;
    if (t > 0 && u >= 0 && u <= 1) return l0 + (l1 - l0) * u;
  }
  return null;
}

export type Wavelength =
  | { kind: 'none' }
  | { kind: 'white' }
  | { kind: 'spectral'; nm: number }
  /** Purples and magentas: no single wavelength; `nm` is the complementary wavelength. */
  | { kind: 'purple'; nm: number };

/** Dominant wavelength of the mixed light, the way a colorimeter reports it. */
export function dominantWavelength(c: Rgb): Wavelength {
  const xy = chromaticity(c);
  if (!xy) return { kind: 'none' };
  const dx = xy[0] - WHITE[0];
  const dy = xy[1] - WHITE[1];
  if (Math.hypot(dx, dy) < 0.012) return { kind: 'white' };
  const nm = hitLocus(dx, dy);
  if (nm !== null) return { kind: 'spectral', nm };
  const comp = hitLocus(-dx, -dy);
  return comp !== null ? { kind: 'purple', nm: comp } : { kind: 'white' };
}

/** Plain colour name for a mix, by hue, for the screen-reader label. */
export function colourName(c: Rgb): string {
  const [r, g, b] = mix(c);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 0.04) return 'darkness';
  if (max - min < 0.08) return max > 0.85 ? 'white' : 'grey';
  let h = 0;
  const d = max - min;
  if (max === r) h = ((g - b) / d + 6) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  const names: Array<[number, string]> = [
    [15, 'red'], [45, 'orange'], [70, 'yellow'], [100, 'lime'], [150, 'green'], [190, 'cyan'],
    [225, 'sky blue'], [260, 'blue'], [290, 'violet'], [330, 'magenta'], [360, 'red'],
  ];
  return names.find(([lim]) => h < lim)![1];
}

// ---- one knob, three lights ---------------------------------------------------------------------------------

/**
 * Turning the knob drives the selected light, but only once the knob has moved away from where it sat when the
 * light was picked, so switching lights never makes a light jump.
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

// ---- stage geometry -----------------------------------------------------------------------------------------

export interface StageGeom {
  /** Horizon: where the back wall meets the floor. */
  horizon: number;
  /** Lamp lens positions. */
  lamps: Array<[number, number]>;
  /** Pool centres on the floor and their radius (horizontal); pools are ellipses squashed by `squash`. */
  pools: Array<[number, number]>;
  R: number;
  squash: number;
  /** The white ball standing on the floor in the middle of the pools. */
  ball: { x: number; y: number; r: number };
}

/** Stage layout for the scene area between `top` and `bottom` (CSS pixels) on a stage `w` wide. */
export function stageGeom(w: number, top: number, bottom: number): StageGeom {
  const h = Math.max(160, bottom - top);
  const cx = w / 2;
  const squash = 0.42;
  const horizon = top + h * 0.36;
  const floorH = bottom - horizon;
  const R = Math.min(w * (w < 600 ? 0.31 : 0.26), (floorH * 0.62) / squash / 1.55);
  const d = R * 0.52;
  const fy = horizon + floorH * 0.5;
  const pools: Array<[number, number]> = [
    [cx - d, fy - d * squash * 0.55],
    [cx + d, fy - d * squash * 0.55],
    [cx, fy + d * squash * 0.95],
  ];
  const spread = Math.min(w * 0.3, R * 1.5);
  const lamps: Array<[number, number]> = [
    [cx - spread, top + 26],
    [cx + spread, top + 26],
    [cx, top + 18],
  ];
  const ballR = Math.max(10, R * 0.17);
  return { horizon, lamps, pools, R, squash, ball: { x: cx, y: fy + d * squash * 0.1, r: ballR } };
}

// ---- the board answers: the whole light grid is the mixed lamp ---------------------------------------------

/** Beep pitch of each lamp when it is picked: red low, green middle, blue high. */
export const CHANNEL_BEEP_HZ = [440, 660, 990] as const;

const CHANNEL_RGB: Rgb[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** All nine lights show the mixed colour. */
export function mixLights(levels: Rgb): Rgb[] {
  const c = toBytes(mix(levels));
  return Array.from({ length: 9 }, () => [...c] as Rgb);
}

/** The knob's light ring glows in the picked lamp's colour, as bright as that lamp; button 1 shows the next lamp. */
export function pickerLights(levels: Rgb, selected: number) {
  const ch = ((selected % 3) + 3) % 3;
  const lamp = (i: number, k: number) => toBytes(CHANNEL_RGB[i]!.map((v) => v * k) as Rgb);
  return { ring: lamp(ch, 0.15 + 0.85 * clamp01(levels[ch]!)), next: lamp((ch + 1) % 3, 0.6) };
}

/** Small screen: the picked lamp and its percentage, the colour code large, the colour's name last. */
export function mixScreen(levels: Rgb, selected: number) {
  const ch = ((selected % 3) + 3) % 3;
  const m = mix(levels);
  return {
    title: `${CHANNELS[ch]} ${Math.round(m[ch]! * 100)}%`,
    big: toHex(m),
    note: colourName(m),
    color: toBytes(m),
    level: m[ch]!,
  };
}
