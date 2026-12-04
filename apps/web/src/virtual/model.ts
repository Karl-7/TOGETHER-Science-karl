// Forward model of the Rehearsal bench: a virtual VL53L5CX looking at simple objects or a pendulum.
// Pure TypeScript (no three.js), deterministic for a given scene, time and seed. Every number it makes is
// rehearsal data: it is never a measurement and is always labelled synthetic-fixture downstream.
import { nominalZoneDirection, VL53L5CX_FOV, type Vec3 } from '@together/scene';

export type ObjectKind = 'box' | 'card' | 'ball';

export interface BenchObject {
  id: string;
  kind: ObjectKind;
  /** Centre of the object in the apparatus frame (metres): +z away from the sensor, +x to its left, +y up. */
  position: Vec3;
}

export interface PendulumSetup {
  /** Pivot to centre of bob. */
  lengthM: number;
  /** Release angle from the vertical. */
  amplitudeDeg: number;
  /** Sensor window to the centre of the hanging bob. */
  bobDistanceM: number;
  /** Bob centre to the backstop behind it. */
  backstopGapM: number;
}

export interface BenchScene {
  mode: 'objects' | 'pendulum';
  /** Height of the sensor window above the table. */
  sensorHeightM: number;
  /** Distance from the sensor to a wall across the view (objects mode). */
  wallM: number;
  objects: BenchObject[];
  pendulum: PendulumSetup;
  noise: boolean;
}

/** Documented limits and assumed constants. Each one is listed in the page's "What's simulated" disclosure. */
export const MODEL = {
  maxRangeMm: VL53L5CX_FOV.maxRangeM * 1000,
  rateHz: 15,
  rows: VL53L5CX_FOV.rows,
  cols: VL53L5CX_FOV.cols,
  /** Assumed noise: σ = base + fraction × range. */
  noiseBaseMm: 4,
  noiseFraction: 0.01,
  g: 9.82,
  bobRadiusM: 0.015,
  outOfRange: 32767,
  size: {
    box: [0.12, 0.12, 0.12] as Vec3,
    card: [0.09, 0.13, 0.004] as Vec3,
    ball: 0.035,
  },
} as const;

export const DEFAULT_SCENE: BenchScene = {
  mode: 'objects',
  sensorHeightM: 0.25,
  wallM: 1.5,
  objects: [
    { id: 'box-1', kind: 'box', position: [0.08, 0.25, 0.45] },
    { id: 'ball-1', kind: 'ball', position: [-0.12, 0.28, 0.8] },
  ],
  pendulum: { lengthM: 0.4, amplitudeDeg: 11, bobDistanceM: 0.08, backstopGapM: 0.32 },
  noise: true,
};

/** Nominal zone directions in the sensor frame, row-major (row 0 at the top, column 0 on the sensor's left). */
export const ZONE_DIRECTIONS: Vec3[] = Array.from({ length: MODEL.rows * MODEL.cols }, (_, i) =>
  nominalZoneDirection(Math.floor(i / MODEL.cols), i % MODEL.cols, MODEL.rows, MODEL.cols, VL53L5CX_FOV),
);

// ---------------------------------------------------------------------------------------------
// Pendulum
// ---------------------------------------------------------------------------------------------

/** Small-angle period 2π√(L/g). */
export function smallAnglePeriod(lengthM: number, g: number = MODEL.g): number {
  return 2 * Math.PI * Math.sqrt(lengthM / g);
}

/** Period with the first finite-amplitude correction: T = 2π√(L/g)·(1 + θ₀²/16), θ₀ in radians. */
export function pendulumPeriod(lengthM: number, amplitudeDeg: number, g: number = MODEL.g): number {
  const th = (amplitudeDeg * Math.PI) / 180;
  return smallAnglePeriod(lengthM, g) * (1 + (th * th) / 16);
}

/** Swing angle at time t after release from rest at +θ₀: θ(t) = θ₀ cos(2πt/T). */
export function pendulumAngle(p: PendulumSetup, t: number): number {
  const th0 = (p.amplitudeDeg * Math.PI) / 180;
  return th0 * Math.cos((2 * Math.PI * t) / pendulumPeriod(p.lengthM, p.amplitudeDeg));
}

/**
 * Bob centre in the apparatus frame. The bob swings across the beam (along x), its lowest point level
 * with the sensor window at bobDistanceM along the boresight.
 */
export function bobPosition(scene: BenchScene, t: number): Vec3 {
  const { lengthM: L, bobDistanceM } = scene.pendulum;
  const th = pendulumAngle(scene.pendulum, t);
  return [L * Math.sin(th), scene.sensorHeightM + L * (1 - Math.cos(th)), bobDistanceM];
}

export function pivotPosition(scene: BenchScene): Vec3 {
  return [0, scene.sensorHeightM + scene.pendulum.lengthM, scene.pendulum.bobDistanceM];
}

// ---------------------------------------------------------------------------------------------
// Ray casting
// ---------------------------------------------------------------------------------------------

function raySphere(o: Vec3, d: Vec3, c: Vec3, r: number): number {
  const ox = o[0] - c[0], oy = o[1] - c[1], oz = o[2] - c[2];
  const b = ox * d[0] + oy * d[1] + oz * d[2];
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  const t0 = -b - s;
  if (t0 > 0) return t0;
  const t1 = -b + s;
  return t1 > 0 ? t1 : Infinity;
}

function rayBox(o: Vec3, d: Vec3, c: Vec3, size: Vec3): number {
  let tmin = -Infinity, tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    const lo = c[i]! - size[i]! / 2, hi = c[i]! + size[i]! / 2;
    if (Math.abs(d[i]!) < 1e-12) {
      if (o[i]! < lo || o[i]! > hi) return Infinity;
      continue;
    }
    let t1 = (lo - o[i]!) / d[i]!, t2 = (hi - o[i]!) / d[i]!;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  if (tmin > 0) return tmin;
  return tmax > 0 ? tmax : Infinity;
}

type Shape = { type: 'sphere'; c: Vec3; r: number } | { type: 'box'; c: Vec3; size: Vec3 };

/** Everything the beam can hit at time t, besides the table and the wall. */
export function sceneShapes(scene: BenchScene, t: number): Shape[] {
  if (scene.mode === 'pendulum') return [{ type: 'sphere', c: bobPosition(scene, t), r: MODEL.bobRadiusM }];
  return scene.objects.map((o): Shape => (o.kind === 'ball'
    ? { type: 'sphere', c: o.position, r: MODEL.size.ball }
    : { type: 'box', c: o.position, size: MODEL.size[o.kind] }));
}

export function wallDistance(scene: BenchScene): number {
  return scene.mode === 'pendulum' ? scene.pendulum.bobDistanceM + scene.pendulum.backstopGapM : scene.wallM;
}

/** Distance along a ray (metres) to the nearest surface, or Infinity. */
export function castRay(origin: Vec3, dir: Vec3, shapes: Shape[], wallZ: number): number {
  let best = Infinity;
  if (dir[1] < 0) best = Math.min(best, origin[1] / -dir[1]); // table top, y = 0
  if (dir[2] > 0) best = Math.min(best, (wallZ - origin[2]) / dir[2]);
  for (const s of shapes) best = Math.min(best, s.type === 'sphere' ? raySphere(origin, dir, s.c, s.r) : rayBox(origin, dir, s.c, s.size));
  return best;
}

// ---------------------------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------------------------

/** Deterministic PRNG so a rehearsal is reproducible from its seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-12))) * Math.cos(2 * Math.PI * rand());
}

export function noiseSigmaMm(rangeMm: number): number {
  return MODEL.noiseBaseMm + MODEL.noiseFraction * rangeMm;
}

export interface BenchFrame {
  /** 8 × 8 radial ranges in mm, row-major; null where no target lies within 4 m. */
  zones: (number | null)[];
  /** Smallest valid zone, or null when every zone is invalid. */
  minMm: number | null;
  /** Noise-free hit points in the apparatus frame (for drawing), null for invalid zones. */
  hits: (Vec3 | null)[];
}

/** One sensor frame at time t. `seed` selects the noise draw; the same scene, t and seed give the same frame. */
export function simulateFrame(scene: BenchScene, t: number, seed = 1): BenchFrame {
  const origin: Vec3 = [0, scene.sensorHeightM, 0];
  const shapes = sceneShapes(scene, t);
  const wallZ = wallDistance(scene);
  const rand = mulberry32(seed);
  const zones: (number | null)[] = [];
  const hits: (Vec3 | null)[] = [];
  let minMm: number | null = null;
  for (const d of ZONE_DIRECTIONS) {
    const r = castRay(origin, d, shapes, wallZ);
    const trueMm = r * 1000;
    if (!Number.isFinite(trueMm) || trueMm > MODEL.maxRangeMm) {
      zones.push(null);
      hits.push(null);
      continue;
    }
    const noisy = scene.noise ? trueMm + noiseSigmaMm(trueMm) * gauss(rand) : trueMm;
    const v = Math.max(0, Math.round(noisy));
    zones.push(v);
    hits.push([origin[0] + d[0] * r, origin[1] + d[1] * r, origin[2] + d[2] * r]);
    if (minMm === null || v < minMm) minMm = v;
  }
  return { zones, minMm, hits };
}

/**
 * Period from the dips in a min-distance series. A dip starts where the range falls through `thresholdMm`;
 * the bob passes the beam twice per period, so the period is twice the mean spacing of consecutive dips.
 */
export function periodFromDips(t: number[], v: (number | null)[], thresholdMm: number): { periodS: number; dips: number } | null {
  const starts: number[] = [];
  let above = false;
  for (let i = 0; i < t.length; i++) {
    const x = v[i];
    if (x === null || x === undefined) continue;
    if (x >= thresholdMm) above = true;
    else if (above) {
      starts.push(t[i]!);
      above = false;
    }
  }
  if (starts.length < 3) return null;
  const span = starts[starts.length - 1]! - starts[0]!;
  return { periodS: (2 * span) / (starts.length - 1), dips: starts.length };
}

/** Threshold halfway between the bob's near surface and the backstop. */
export function dipThresholdMm(p: PendulumSetup): number {
  return Math.round(((p.bobDistanceM - MODEL.bobRadiusM + p.bobDistanceM + p.backstopGapM) / 2) * 1000);
}
