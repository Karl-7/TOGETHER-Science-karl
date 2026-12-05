// Thirsty plant: water soaking through potting soil, drying out again, and how the plant answers.
// Pure functions, no drawing. Moisture is 0..1 of what the soil can hold (shown as a percentage).
import { clamp } from '../_air/util';

export const LAYERS = 12;
/** Below this the soil is dry: the plant loses water pressure and wilts. */
export const DRY = 0.3;
/** Above this the soil is waterlogged: the pores fill with water and the roots run short of air. */
export const WATERLOGGED = 0.75;

export interface Band {
  id: 'dry' | 'good' | 'waterlogged';
  label: string;
  color: string;
  /** Upper bound of the band (exclusive), 0..1. */
  below: number;
}

export const BANDS: Band[] = [
  { id: 'dry', label: 'Dry', color: '#c07a2b', below: DRY },
  { id: 'good', label: 'Good', color: '#3f8a4c', below: WATERLOGGED },
  { id: 'waterlogged', label: 'Waterlogged', color: '#3a6ea8', below: Infinity },
];

export const bandOf = (m: number): Band => BANDS.find((b) => m < b.below) ?? BANDS[BANDS.length - 1]!;

export const newSoil = (m = 0.16): number[] => Array.from({ length: LAYERS }, () => clamp(m));

export function meanMoisture(layers: readonly number[]): number {
  let s = 0;
  for (const v of layers) s += v;
  return layers.length ? s / layers.length : 0;
}

export interface SoilStep {
  dt: number;
  /** 0..1 how hard water is going onto the soil. */
  pour: number;
  /** When a real soil sensor drives the pot: the moisture it reads (0..1). */
  sensor?: number | null;
  /** Light on the plant, 0 (dark) .. 1 (full sun); 0.5 (the default) is the ordinary day the rates are set for. */
  light?: number;
}

/**
 * Sunlight warms the surface and opens the leaves' pores: evaporation from the soil and the water the roots draw
 * both scale with it, from half the ordinary rate in the dark to one and a half times in full sun (a model value).
 */
export const sunFactor = (light = 0.5) => 0.5 + clamp(light);

/** The light reaching the leaves: the sun (the knob) less the share a hand shades (the nearer, the more). */
export const lightOf = (sun: number, shade: number) => clamp(sun) * (1 - clamp(shade));

/** Field capacity: wetter than this, gravity pulls water down faster than the soil can hold it. */
const CAPACITY = 0.55;

/** How fast the surface layer loses water to the air, per second, at full wetness. */
export function evaporationRate(top: number): number {
  return 0.004 + 0.016 * clamp(top);
}

/** Water goes in at the top, soaks down, evens out between layers, drains, evaporates and is drunk by roots. */
export function stepSoil(layers: readonly number[], s: SoilStep): number[] {
  const n = layers.length;
  const w = layers.slice();
  const dt = Math.min(0.1, s.dt);
  if (dt <= 0) return w;

  // Water arriving at the surface.
  const inflow = s.pour * 6 * dt;
  w[0] = clamp((w[0] ?? 0) + inflow * (1 - (w[0] ?? 0) * 0.35));

  // Gravity: wetter-than-it-can-hold water moves down; capillarity evens neighbours out.
  for (let i = 0; i < n - 1; i++) {
    const a = w[i] ?? 0;
    const b = w[i + 1] ?? 0;
    const grav = Math.max(0, a - CAPACITY) * 6 * dt * (1 - b * 0.5);
    const cap = (a - b) * 0.9 * dt;
    // Never push more into a layer than it has room for, so no water is lost or made here.
    const move = Math.max(-b, -(1 - a), Math.min(a, 1 - b, grav + cap));
    w[i] = a - move;
    w[i + 1] = clamp(b + move);
  }
  // The pot drains a little through the hole in the bottom.
  const last = w[n - 1] ?? 0;
  w[n - 1] = last - drainRate(last) * dt;

  // Evaporation from the surface, and root uptake everywhere, both faster in stronger light.
  const sun = sunFactor(s.light);
  w[0] = clamp((w[0] ?? 0) - evaporationRate(w[0] ?? 0) * sun * dt);
  for (let i = 0; i < n; i++) {
    const depth = i / Math.max(1, n - 1);
    const v = w[i] ?? 0;
    w[i] = clamp(v - ((0.0015 + 0.003 * (1 - depth)) * dt + v * 0.01 * dt) * sun);
  }

  // A real sensor tells us the pot's true average: ease toward it, adding or removing from the top first.
  if (s.sensor !== null && s.sensor !== undefined) {
    const delta = (clamp(s.sensor) - meanMoisture(w)) * Math.min(1, 1.6 * dt);
    let left = delta * n;
    for (let k = 0; k < n && Math.abs(left) > 1e-6; k++) {
      const i = delta > 0 ? k : n - 1 - k;
      const v = w[i] ?? 0;
      const room = delta > 0 ? 1 - v : v;
      const take = Math.min(room, Math.abs(left));
      w[i] = v + Math.sign(left) * take;
      left -= Math.sign(left) * take;
    }
  }
  return w;
}

/** Water leaving through the drainage hole per second, from the wetness of the bottom layer. */
export const drainRate = (bottom: number) => Math.max(0, bottom - CAPACITY) * 0.25;

/** How hard the sensor reading is climbing, as pouring intensity (0..1). */
export function pourFromRise(prev: number, next: number, dt: number): number {
  if (dt <= 0) return 0;
  return clamp(((next - prev) / dt) * 1.3);
}

/**
 * Turgor (0..1): the water pressure that holds leaves out. Full in good soil, falling away as the soil dries,
 * and sagging a little in waterlogged soil, where roots short of air take up less water.
 */
export function turgorOf(m: number): number {
  const dry = clamp((m - 0.06) / (DRY + 0.06 - 0.06));
  const dryT = dry * dry * (3 - 2 * dry);
  const logged = clamp((m - WATERLOGGED) / (1 - WATERLOGGED));
  return dryT * (1 - 0.3 * logged);
}

/** 0..1 how yellow the leaves turn: waterlogged roots cannot feed them (chlorosis). */
export function yellowOf(m: number): number {
  return clamp((m - (WATERLOGGED - 0.03)) / 0.22);
}

/** 0..1 how parched the leaves look (dull green, browning tips) in dry soil. */
export function parchedOf(m: number): number {
  return clamp((DRY - m) / (DRY - 0.04));
}

/** Pour intensity from where the can is: over the pot and tipped, it pours. */
export function pourOf(overPot: boolean, tilt: number): number {
  return overPot ? clamp((tilt - 0.35) / 0.5) : 0;
}

/** How much the roots are drinking (0..1), from the wetness of the soil the roots sit in. */
export function drinkRate(layers: readonly number[]): number {
  const n = layers.length;
  let s = 0;
  let c = 0;
  for (let i = Math.floor(n * 0.25); i < n; i++) {
    s += layers[i] ?? 0;
    c++;
  }
  const v = c ? s / c : 0;
  // Waterlogged soil starves roots of air, so drinking tapers off.
  return clamp(v * 2.2) * (1 - clamp((v - 0.8) / 0.2) * 0.8);
}

/* ---------------- the board as the watering can ---------------- */

/** Width over height of the can the board draws in the hand (the Hands-on Lab's hand beaker, 50 by 70). */
export const CAN_ASPECT = 50 / 70;
/**
 * How high a filled can stands, as a share of its height: the hand beaker's 100 ml in a can 50 mm across and 70 mm
 * tall (as the Hands-on Lab fills it), so the water has room before the lip and a level can does not spill.
 */
export const CAN_FULL = 100_000 / (Math.PI * 25 * 25 * 70);
/** A full can with all of its water over the lip would empty in this many seconds (a model value). */
export const CAN_SECS = 6;

/**
 * The most a straight-walled can keeps when tipped by `deg`, as a share of its height (seen from the side, as the
 * board draws it, the water's area is conserved). While the surface meets both walls it reaches the lip when
 * tan(deg) = 2 (1 - level) / aspect; once it meets the base the water is a triangle. Past level, nothing stays.
 */
export function keptFill(deg: number, aspect = CAN_ASPECT): number {
  if (deg >= 90) return 0;
  const t = Math.tan((Math.max(0, deg) * Math.PI) / 180);
  if (!(t > 0)) return 1;
  return t * aspect <= 1 ? 1 - (t * aspect) / 2 : 1 / (2 * aspect * t);
}

/** The tilt (degrees) at which a can filled to `level` starts to spill over its lip; 90 for an empty can. */
export function spillDeg(level: number, aspect = CAN_ASPECT): number {
  const l = clamp(level);
  if (l <= 0) return 90;
  const t = l >= 0.5 ? (2 * (1 - l)) / aspect : 1 / (2 * aspect * l);
  return (Math.atan(t) * 180) / Math.PI;
}

/**
 * How hard the can pours (0..1 of its full rate) at `deg` with water up to `level`: flow over a weir goes as the
 * head over the lip to the power 1.5 (Q = C b h^(3/2)); past level it all falls out at the full rate.
 */
export function canPour(level: number, deg: number, aspect = CAN_ASPECT): number {
  const above = clamp(level) - keptFill(deg, aspect);
  if (!(above > 0)) return 0;
  return deg >= 90 ? 1 : above ** 1.5;
}
