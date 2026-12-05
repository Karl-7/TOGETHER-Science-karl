// Thirsty plant: water soaking through soil, and how the plant answers. Pure functions, no drawing.
import { clamp } from '../_air/util';

export const LAYERS = 12;
/** Moisture (0..1) bounds of the happy zone. */
export const HAPPY_LO = 0.4;
export const HAPPY_HI = 0.72;
/** Below this the plant droops and yellows. */
export const DRY = 0.26;
/** Above this the soil is soggy. */
export const SOGGY = 0.84;
/** Seconds in the happy zone needed to flower. */
export const HAPPY_SECONDS = 5;

export type Zone = 'dry' | 'thirsty' | 'happy' | 'wet' | 'soggy';

export function zoneOf(m: number): Zone {
  if (m < DRY) return 'dry';
  if (m < HAPPY_LO) return 'thirsty';
  if (m <= HAPPY_HI) return 'happy';
  if (m <= SOGGY) return 'wet';
  return 'soggy';
}

export const newSoil = (m = 0.06): number[] => Array.from({ length: LAYERS }, () => clamp(m));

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

const CAPACITY = 0.55;

/** Water goes in at the top, soaks down, spreads sideways into drier soil, and slowly dries out. */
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
    const move = Math.max(-b, Math.min(a, grav + cap));
    w[i] = a - move;
    w[i + 1] = clamp(b + move);
  }
  // The pot drains a little through the bottom.
  const last = w[n - 1] ?? 0;
  w[n - 1] = last - Math.max(0, last - CAPACITY) * 0.05 * dt;

  // Drying: more at the surface, a little from root uptake everywhere.
  for (let i = 0; i < n; i++) {
    const depth = i / Math.max(1, n - 1);
    const v = w[i] ?? 0;
    w[i] = clamp(v - (0.002 + 0.004 * (1 - depth)) * dt - v * 0.012 * dt);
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

/** How hard the sensor reading is climbing, as pouring intensity (0..1). */
export function pourFromRise(prev: number, next: number, dt: number): number {
  if (dt <= 0) return 0;
  return clamp(((next - prev) / dt) * 1.3);
}

/** 0..1 droop: strong when dry, a worried partial droop when soggy. */
export function droopOf(m: number): number {
  const dry = m < DRY + 0.06 ? clamp((DRY + 0.06 - m) / (DRY + 0.06)) : 0;
  const soggy = m > SOGGY - 0.04 ? clamp((m - (SOGGY - 0.04)) / 0.2) * 0.7 : 0;
  return Math.max(dry, soggy);
}

/** 0..1 how yellow the leaves are: only thirst yellows them. */
export function yellowOf(m: number): number {
  return clamp((DRY + 0.14 - m) / (DRY + 0.14));
}

/** Seconds in the happy zone so far; leaving it loses progress at half speed. */
export function stepGrowth(growth: number, m: number, dt: number): number {
  if (m >= HAPPY_LO && m <= HAPPY_HI) return Math.min(HAPPY_SECONDS, growth + dt);
  return Math.max(0, growth - dt * 0.5);
}

export interface Stage {
  /** 0..1 how far the third leaf has opened. */
  leaf: number;
  /** 0..1 bud size. */
  bud: number;
  /** 0..1 petals open. */
  bloom: number;
}

/** What has grown by now: a new leaf first, then a bud, then the flower. */
export function stageOf(growth: number, bloomed: boolean): Stage {
  if (bloomed) return { leaf: 1, bud: 1, bloom: 1 };
  const g = clamp(growth / HAPPY_SECONDS);
  return {
    leaf: clamp((g - 0.12) / 0.33),
    bud: clamp((g - 0.5) / 0.3),
    bloom: clamp((g - 0.8) / 0.2),
  };
}

export const isBloomed = (growth: number) => growth >= HAPPY_SECONDS - 1e-6;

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
  // Soggy soil starves roots of air, so drinking tapers off.
  return clamp(v * 2.2) * (1 - clamp((v - 0.8) / 0.2) * 0.8);
}
