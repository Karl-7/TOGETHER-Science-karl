// Earthquake tower: one building on shaking ground, modelled as two damped oscillators in series.
// The base isolator (when fitted) sits between the ground and the building; the building's first sway mode
// sits on top of it. Units are SI: metres, seconds, m/s². Pure logic; the stage only draws it.

export const G = 9.81;
export const STOREY_M = 3.2;
export const WIDTH_M = 24;
export const FLOORS_MIN = 2;
export const FLOORS_MAX = 30;
export const FREQ_MIN = 0.2;
export const FREQ_MAX = 6;
/** Peak ground acceleration at full shake, in g. */
export const PGA_MAX = 0.6;
/** Damping ratio of a typical concrete frame. */
export const BUILDING_ZETA = 0.05;
/** A laminated rubber isolator: very soft sideways (about 0.35 Hz) with high damping. */
export const ISOLATOR_HZ = 0.35;
export const ISOLATOR_ZETA = 0.25;
/** Bearings can only travel so far before the building meets the moat wall. */
export const ISOLATOR_TRAVEL_M = 0.8;
/** Drift ratio (roof sway / height) where plaster and concrete start to crack. */
export const CRACK_DRIFT = 0.005;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clampFloors = (n: number) => clamp(Math.round(n), FLOORS_MIN, FLOORS_MAX);
export const heightOf = (floors: number) => clampFloors(floors) * STOREY_M;

/** Rule of thumb for buildings: natural frequency is about 10 / number of storeys (Hz). */
export const naturalFreq = (floors: number) => 10 / clampFloors(floors);

/** Isolators are chosen to give a period at least three times the building's own (and at least about 3 s). */
export const isolatorFreq = (floors: number) => Math.min(ISOLATOR_HZ, naturalFreq(floors) / 3);

/** Shake strength 0..1 to peak ground acceleration in g. */
export const pgaOf = (n: number) => PGA_MAX * Math.pow(clamp(n, 0, 1), 1.2);

export interface Tower {
  floors: number;
  isolated: boolean;
  /** Ground shaking phase (radians), accumulated so frequency changes stay smooth. */
  phase: number;
  /** Ground displacement (m) and acceleration (m/s²) at this instant. */
  xg: number;
  ag: number;
  /** Isolator displacement relative to the ground, and its velocity. */
  xb: number;
  vb: number;
  /** Roof displacement relative to the base, and its velocity. */
  xs: number;
  vs: number;
  /** Peak roof sway over roughly the last second (m). */
  swayPeak: number;
  /** Accumulated cracking 0..1. The tower cracks; it never falls. */
  damage: number;
}

export const makeTower = (floors = 10, isolated = false): Tower => ({
  floors: clampFloors(floors),
  isolated,
  phase: 0,
  xg: 0,
  ag: 0,
  xb: 0,
  vb: 0,
  xs: 0,
  vs: 0,
  swayPeak: 0,
  damage: 0,
});

/** A new building of a different height: motion and cracks reset, the ground keeps its rhythm. */
export function setFloors(t: Tower, floors: number): void {
  const f = clampFloors(floors);
  if (f === t.floors) return;
  t.floors = f;
  t.xs = t.vs = t.swayPeak = t.damage = 0;
}

/**
 * Advance the tower by `dt` seconds under sinusoidal ground shaking of `pgaG` (g) at `freq` (Hz).
 * Sub-stepped (2 ms) semi-implicit Euler, stable for every frequency in range.
 */
export function stepTower(t: Tower, dt: number, pgaG: number, freq: number): void {
  if (dt <= 0) return;
  const f = clamp(freq, FREQ_MIN, FREQ_MAX);
  const w = 2 * Math.PI * f;
  const A = pgaG * G;
  const ws = 2 * Math.PI * naturalFreq(t.floors);
  // Without isolation the "isolator" is a very stiff, heavily damped link: the base simply follows the ground.
  const wb = 2 * Math.PI * (t.isolated ? isolatorFreq(t.floors) : 14);
  const zb = t.isolated ? ISOLATOR_ZETA : 0.9;
  const n = Math.max(1, Math.ceil(dt / 0.002));
  const h = dt / n;
  const H = heightOf(t.floors);
  for (let i = 0; i < n; i++) {
    t.phase += w * h;
    const ag = A * Math.sin(t.phase);
    // Isolator, relative to the ground.
    const ab = -ag - wb * wb * t.xb - 2 * zb * wb * t.vb;
    t.vb += ab * h;
    t.xb += t.vb * h;
    if (Math.abs(t.xb) > ISOLATOR_TRAVEL_M) {
      t.xb = Math.sign(t.xb) * ISOLATOR_TRAVEL_M;
      t.vb *= -0.2;
    }
    // Building sway, relative to its base, driven by the base's absolute acceleration.
    const as = -(ag + ab) - ws * ws * t.xs - 2 * BUILDING_ZETA * ws * t.vs;
    t.vs += as * h;
    t.xs += t.vs * h;
    t.ag = ag;
  }
  t.xg = A > 0 ? (-A / (w * w)) * Math.sin(t.phase) : t.xg * Math.exp(-dt * 3);
  t.swayPeak = Math.max(Math.abs(t.xs), t.swayPeak * Math.exp(-dt / 1.2));
  // Cracks grow only while the drift is past the cracking limit, faster the further past it.
  const over = Math.abs(t.xs) / H / CRACK_DRIFT;
  if (over > 1) t.damage = clamp(t.damage + dt * 0.12 * (over - 1), 0, 1);
}

/** Steady-state peak roof sway (m) for a given shake, found by running the model. Used by tests and the card. */
export function steadySway(floors: number, isolated: boolean, pgaG: number, freq: number, secs = 40): number {
  const t = makeTower(floors, isolated);
  const dt = 1 / 120;
  let peak = 0;
  for (let i = 0; i < secs / dt; i++) {
    stepTower(t, dt, pgaG, freq);
    if (i * dt > secs * 0.6) peak = Math.max(peak, Math.abs(t.xs));
  }
  return peak;
}

/** First mode shape: how much of the roof sway a level at height fraction z (0..1) carries. */
export const modeShape = (z: number) => Math.sin((Math.PI / 2) * clamp(z, 0, 1));

export interface Crack {
  /** Storey index from the ground (0 = ground floor). */
  storey: number;
  /** Points in storey coordinates: u across the width 0..1, v up the storey 0..1. */
  pts: number[];
  /** Damage level at which it appears. */
  at: number;
}

/** Small seeded generator so a building always cracks the same way. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Shear cracks in the concrete, mostly in the lower storeys where the storey shear is highest: diagonal cracks
 * across the spandrel band below the windows, and near-vertical cracks up the piers beside the columns.
 */
export function makeCracks(floors: number, count = 26): Crack[] {
  const r = rng(floors * 7919 + 13);
  const out: Crack[] = [];
  for (let i = 0; i < count; i++) {
    const storey = Math.min(floors - 1, Math.floor(floors * Math.pow(r(), 3)));
    const col = Math.floor(r() * 5) / 4;
    const dir = col === 0 ? 1 : col === 1 ? -1 : r() < 0.5 ? -1 : 1;
    const pts: number[] = [];
    if (r() < 0.6 && storey > 0) {
      let u = clamp(col + dir * 0.012, 0.01, 0.99);
      let v = 0.03 + r() * 0.06;
      pts.push(u, v);
      for (let k = 0; k < 5; k++) {
        u = clamp(u + dir * (0.018 + r() * 0.02), 0.01, 0.99);
        v = clamp(v + 0.025 + r() * 0.025, 0, 0.29);
        pts.push(u, v);
      }
    } else {
      const u0 = clamp(col + dir * 0.01, 0.01, 0.99);
      let v = 0.3 + r() * 0.15;
      pts.push(u0, v);
      for (let k = 0; k < 4; k++) {
        v = clamp(v + 0.08 + r() * 0.06, 0, 0.98);
        pts.push(clamp(u0 + dir * (r() * 0.012), 0.005, 0.995), v);
      }
    }
    out.push({ storey, pts, at: (i + 0.5) / count });
  }
  return out;
}
