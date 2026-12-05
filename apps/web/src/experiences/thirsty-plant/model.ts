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
}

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

  // Evaporation from the surface, and root uptake everywhere.
  w[0] = clamp((w[0] ?? 0) - evaporationRate(w[0] ?? 0) * dt);
  for (let i = 0; i < n; i++) {
    const depth = i / Math.max(1, n - 1);
    const v = w[i] ?? 0;
    w[i] = clamp(v - (0.0015 + 0.003 * (1 - depth)) * dt - v * 0.01 * dt);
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
