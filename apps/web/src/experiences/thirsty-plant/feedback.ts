// Thirsty plant on the board: the kit has no soil sensor, so the board is the watering can (tip it to pour, button 2
// fills it again), the knob is the sun and a hand near the distance sensor shades the leaves. The board answers with
// the plant: its lights stand up green when the leaves are full of water and droop as they wilt, every drop on the
// soil drips, a beep marks the soil turning dry, good or waterlogged and the can running dry, and the screen shows
// the soil's moisture, or, while pouring, the can itself, tipped by the board's own motion sensor. Pure mappings.
import type { BoardFeedback, RGB } from '../_handson/board/useBoard';
import { clamp, lerp } from '../_air/util';
import { CAN_ASPECT, CAN_FULL, bandOf, spillDeg, type Band } from './model';

const OFF: RGB = [0, 0, 0];
/** The plant on the 3x3 grid, row by row from the top left: leaves held up in a Y over the stem when full of water... */
const UPRIGHT = [1, 0, 1, 0, 1, 0, 0, 1, 0];
/** ...and hanging from the top of the stem when wilted. */
const DROOPED = [0, 1, 0, 1, 1, 1, 1, 0, 1];
const LEAF: RGB = [40, 200, 60];
const PARCHED: RGB = [150, 90, 20];
const YELLOW: RGB = [220, 200, 30];
const WATER: RGB = [70, 150, 230];
const SOIL_DRY: RGB = [190, 140, 90];
const SOIL_WET: RGB = [90, 55, 30];
const SUN: RGB = [255, 190, 40];
const BEEP_MS = 110;
/** The beep for each band: up the scale towards good soil from dry, down again into waterlogged. */
export const BAND_HZ: Record<Band['id'], number> = { dry: 330, good: 523, waterlogged: 262 };
/** A long low note when the can runs dry, a bright one when it is filled again. */
export const EMPTY_BEEP = { f: 196, ms: 220 };
export const FILL_BEEP = { f: 784, ms: 90 };

const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(lerp(a[i]!, b[i]!, clamp(t)))) as RGB;
const scale = (c: RGB, k: number): RGB => [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)];

export const rgbOfHex = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** The leaves' colour: green, browning as they parch, yellowing in waterlogged soil. */
export function leafColour(parched: number, yellow: number): RGB {
  return mix(mix(LEAF, PARCHED, parched), YELLOW, yellow);
}

/** The nine lights: the plant's shape between drooped (turgor 0) and upright (turgor 1), in its leaves' colour. */
export function plantLights(turgor: number, parched: number, yellow: number): RGB[] {
  const c = leafColour(parched, yellow);
  const t = clamp(turgor);
  return UPRIGHT.map((u, i) => scale(c, lerp(DROOPED[i]!, u, t)));
}

/** The soil's colour on the board: pale when dry, dark when wet. */
export const soilColour = (m: number): RGB => mix(SOIL_DRY, SOIL_WET, m);

/** The knob's ring: the sun, as bright as the light it gives. */
export const sunRing = (sun: number): RGB => scale(SUN, clamp(sun));

/** Show the can on the screen once the board is tipped half way to the angle where the water would spill. */
export const showCan = (tiltDeg: number, canLevel: number) => tiltDeg >= spillDeg(canLevel, CAN_ASPECT) / 2;

/** The small screen: the soil's moisture big, its band, and the sun or a call to fill the can. */
export function plantScreen(m: number, sun: number, canLevel: number) {
  const band = bandOf(m);
  const pct = Math.round(clamp(m) * 100);
  return {
    title: 'Soil moisture',
    big: `${pct}%`,
    note: canLevel <= 0 ? 'Can empty: button 2' : `${band.label} sun ${Math.round(clamp(sun) * 100)}%`,
    color: rgbOfHex(band.color),
    level: clamp(m),
  };
}

/**
 * The board's own picture while pouring: the can in the hand filled to the water left (the board tips it by its own
 * motion sensor and draws the stream past the lip while it can pour) over the pot, its soil as wet as it is.
 */
export function canPicture(m: number, canLevel: number): NonNullable<BoardFeedback['picture']> {
  return {
    kind: 'V',
    fields: { m: 'r', ha: CAN_ASPECT, hl: clamp(canLevel), hc: WATER, hm: 'liquid', sg: canLevel > 0, bc: soilColour(m), bl: clamp(m) },
    lines: [
      { kind: 'u', text: 'water' },
      { kind: 's', text: `soil ${Math.round(clamp(m) * 100)}%` },
    ],
  };
}

export interface PlantBoardIn {
  m: number;
  turgor: number;
  parched: number;
  yellow: number;
  sun: number;
  tiltDeg: number;
  canLevel: number;
  /** Drops that hit the soil this frame. */
  landed: number;
  /** The soil's band and the can's water on the previous frame (undefined on the first: no beep). */
  lastBand: Band['id'] | undefined;
  lastCan: number | undefined;
  /** A beep for an event the page saw (the can filled again). */
  event?: { f: number; ms: number };
}

/** Everything the board shows this frame. */
export function plantFeedback(o: PlantBoardIn): BoardFeedback {
  const band = bandOf(o.m).id;
  const ranDry = o.lastCan !== undefined && o.lastCan > 0 && o.canLevel <= 0;
  const changed = o.lastBand !== undefined && o.lastBand !== band;
  const empty = o.canLevel <= 0;
  return {
    lights: plantLights(o.turgor, o.parched, o.yellow),
    sounds: Array.from({ length: o.landed }, () => ({ effect: 'drip' as const })),
    beep: ranDry ? EMPTY_BEEP : changed ? { f: BAND_HZ[band], ms: BEEP_MS } : o.event,
    ring: sunRing(o.sun),
    // Button 2 fills the can: blue as full as the can, bright white-blue when it is empty and waiting.
    buttons: [OFF, empty ? [120, 200, 255] : scale(WATER, 0.2 + 0.8 * clamp(o.canLevel / CAN_FULL))],
    screen: plantScreen(o.m, o.sun, o.canLevel),
    picture: showCan(o.tiltDeg, o.canLevel) ? canPicture(o.m, o.canLevel) : null,
  };
}
