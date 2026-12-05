// Melt and boil: 200 g of water (starting as a block of ice) in a glass beaker on a temperature-controlled plate.
// - Real material constants: ice 2.09 J/g·K, water 4.18 J/g·K, fusion 334 J/g, vaporisation 2257 J/g.
// - Heat flows from the plate into the water (and between the water and the room air) in proportion to the
//   temperature difference. Energy is tracked as specific enthalpy, so the temperature holds still at 0 °C while
//   ice melts or freezes and at 100 °C while water boils, exactly as a real heating curve does.
// - Boiling turns water into steam that leaves the beaker, so the level drops while it boils.
// - Simulated time runs TIME_SCALE times faster than the clock on the wall.

export const C_ICE = 2.09;
export const C_WATER = 4.18;
export const L_FUSION = 334;
export const L_VAPOUR = 2257;
export const T_MELT = 0;
export const T_BOIL = 100;
export const T_ROOM = 20;
export const T_START = -12;

export const MASS0 = 200;
/** Below this the plate would run dry; the sim stops boiling water away here. */
export const MASS_MIN = 120;

export const PLATE_MIN = -30;
export const PLATE_MAX = 300;
/** Thermal conductance plate→beaker and beaker→air, W/K. */
export const G_PLATE = 4;
export const G_AIR = 0.6;
/**
 * Stirring: a stirred beaker takes heat from the plate faster, because moving water keeps the warm layer at the glass
 * thin. At full stir the plate-to-water conductance is (1 + STIR_GAIN) times the still value (a model value).
 */
export const STIR_GAIN = 1;
/** Plate heater response time (simulated seconds). */
export const PLATE_TAU = 40;
export const TIME_SCALE = 10;

/** Enthalpy (J/g) where the ice is fully melted, and where the water reaches its boiling point. */
export const H_LIQUID = L_FUSION;
export const H_BOIL = L_FUSION + C_WATER * (T_BOIL - T_MELT);

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Temperature (°C) for a specific enthalpy (J/g, zero = ice at 0 °C). */
export function tempOf(h: number): number {
  if (h < 0) return h / C_ICE;
  if (h < H_LIQUID) return T_MELT;
  return Math.min(T_BOIL, (h - H_LIQUID) / C_WATER);
}
export function enthalpyOf(T: number, iceFraction = T <= 0 ? 1 : 0): number {
  if (T < 0) return T * C_ICE;
  if (T === 0) return (1 - iceFraction) * L_FUSION;
  return H_LIQUID + Math.min(T, T_BOIL) * C_WATER;
}
/** Fraction of the sample that is ice, 0..1. */
export const iceOf = (h: number) => clamp(1 - h / L_FUSION, 0, 1);

export interface Sample {
  /** Specific enthalpy, J/g. */
  h: number;
  /** Mass of water and ice left in the beaker, g. */
  mass: number;
  /** Plate surface temperature, °C. */
  plate: number;
  /** Net heat flow into the water, W (negative while cooling). */
  flow: number;
  /** Steam leaving, g/s (simulated). */
  steam: number;
  /** Simulated seconds since the start. */
  clock: number;
}

export const newSample = (): Sample => ({ h: enthalpyOf(T_START), mass: MASS0, plate: T_ROOM, flow: 0, steam: 0, clock: 0 });

/**
 * Advance by `dt` wall-clock seconds with the plate set to `setpoint` °C and the water stirred `stir` (0 still .. 1
 * hard). Steps internally so a long frame stays stable. Mutates and returns `s`.
 */
export function step(s: Sample, setpoint: number, dt: number, stir = 0): Sample {
  let left = dt * TIME_SCALE;
  const target = clamp(setpoint, PLATE_MIN, PLATE_MAX);
  while (left > 1e-9) {
    const d = Math.min(left, 1);
    left -= d;
    s.plate += (target - s.plate) * (1 - Math.exp(-d / PLATE_TAU));
    const T = tempOf(s.h);
    const q = G_PLATE * (1 + STIR_GAIN * clamp(stir, 0, 1)) * (s.plate - T) + G_AIR * (T_ROOM - T);
    s.flow = q;
    let h = s.h + (q * d) / s.mass;
    s.steam = 0;
    if (h > H_BOIL) {
      // Extra energy at 100 °C becomes steam that leaves the beaker.
      const boiled = ((h - H_BOIL) * s.mass) / L_VAPOUR;
      s.steam = boiled / d;
      if (s.mass > MASS_MIN) s.mass = Math.max(MASS_MIN, s.mass - boiled);
      h = H_BOIL;
    }
    s.h = Math.max(h, enthalpyOf(PLATE_MIN));
    s.clock += d;
  }
  return s;
}

export type State = 'ice' | 'melting' | 'freezing' | 'mixed' | 'water' | 'boiling';
export const STATE_LABEL: Record<State, string> = {
  ice: 'Ice',
  melting: 'Melting',
  freezing: 'Freezing',
  mixed: 'Ice + water',
  water: 'Water',
  boiling: 'Boiling',
};

export function stateOf(s: Sample): State {
  const ice = iceOf(s.h);
  if (ice >= 1) return 'ice';
  if (ice > 0) return s.flow > 2 ? 'melting' : s.flow < -2 ? 'freezing' : 'mixed';
  if (s.h >= H_BOIL - 1e-6 && s.flow > 2) return 'boiling';
  return 'water';
}

/** The four phases a child hears change: the state labels without the direction of the heat flow. */
export type Phase = 'solid' | 'melting' | 'liquid' | 'boiling';
export function phaseOf(state: State): Phase {
  if (state === 'ice') return 'solid';
  if (state === 'water') return 'liquid';
  if (state === 'boiling') return 'boiling';
  return 'melting';
}

/** How strongly bubbles nucleate on the hot glass floor, 0..1: starts well below boiling, as on a real hob. */
export function nucleation(s: Sample): number {
  const T = tempOf(s.h);
  if (iceOf(s.h) > 0) return 0;
  const hotFloor = clamp((s.plate - T - 10) / 120, 0, 1);
  return clamp((T - 70) / 30, 0, 1) * hotFloor;
}
/** Rolling boil strength, 0..1, from how much steam is coming off. */
export const boilStrength = (s: Sample) => clamp(s.steam / 0.35, 0, 1);

/**
 * A hand on the kit's temperature sensor: room (23 °C) leaves the plate at room temperature, a warm hand
 * (32 °C) turns it fully up.
 */
export function plateFromSensor(celsius: number): number {
  return lerp(T_ROOM, PLATE_MAX, clamp((celsius - 23) / (32 - 23), 0, 1));
}
/**
 * The kit's knob is the plate's heater and chiller. It starts where it sits, in the middle (0.5): the plate at room
 * temperature, heater off. Turning one way heats up to PLATE_MAX, the other way chills down to PLATE_MIN.
 */
export function plateFromKnob(n: number): number {
  const k = clamp(n, 0, 1);
  return k >= 0.5 ? lerp(T_ROOM, PLATE_MAX, (k - 0.5) * 2) : lerp(T_ROOM, PLATE_MIN, (0.5 - k) * 2);
}
/** Heater power as a share of full, -1 (full chill) .. 1 (full heat), for a plate setpoint. */
export function heaterOf(setpoint: number): number {
  return setpoint >= T_ROOM ? clamp((setpoint - T_ROOM) / (PLATE_MAX - T_ROOM), 0, 1) : -clamp((T_ROOM - setpoint) / (T_ROOM - PLATE_MIN), 0, 1);
}
export const plateFromNormalized = (n: number) => lerp(PLATE_MIN, PLATE_MAX, clamp(n, 0, 1));
export const normalizedFromPlate = (c: number) => clamp((c - PLATE_MIN) / (PLATE_MAX - PLATE_MIN), 0, 1);

/** Small deterministic random generator so tests and screenshots repeat. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Fixed-length ring of (clock, temperature) points for the trace. */
export class Trace {
  readonly t: Float32Array;
  readonly v: Float32Array;
  n = 0;
  head = 0;
  constructor(readonly size = 360) {
    this.t = new Float32Array(size);
    this.v = new Float32Array(size);
  }
  push(t: number, v: number) {
    this.t[this.head] = t;
    this.v[this.head] = v;
    this.head = (this.head + 1) % this.size;
    if (this.n < this.size) this.n++;
  }
  /** i-th oldest point. */
  at(i: number): [number, number] {
    const k = (this.head - this.n + i + this.size) % this.size;
    return [this.t[k]!, this.v[k]!];
  }
  clear() {
    this.n = 0;
    this.head = 0;
  }
}

/* ---------------- beaker contents (cm) ---------------- */

/** A 400 ml beaker: 8 cm across inside, 11 cm tall. */
export const BEAKER_D = 8;
export const BEAKER_H = 11;
const AREA = Math.PI * (BEAKER_D / 2) ** 2;
const ICE_DENSITY = 0.917;
/** Side of the starting block, cm. */
export const ICE_SIDE0 = Math.cbrt(MASS0 / ICE_DENSITY);

export interface Contents {
  /** Side of the ice block, cm (0 = no ice). */
  side: number;
  /** Height of the bottom of the ice above the floor, cm. */
  iceBottom: number;
  /** Water surface height above the floor, cm. */
  level: number;
  floating: boolean;
}

/** One ice cube from a freezer tray, g (a model value), as cold as the starting block. */
export const CUBE_G = 20;

/**
 * Drop `grams` of ice at T_START into the beaker: the energy of the two mixes (enthalpies add by mass), so a cube in
 * boiling water stops the boil. Refused (returns false) when the beaker would overflow. Mutates `s`.
 */
export function addIce(s: Sample, grams = CUBE_G): boolean {
  const mass = s.mass + grams;
  const h = (s.h * s.mass + enthalpyOf(T_START) * grams) / mass;
  if (contents({ ...s, h, mass }).level > BEAKER_H) return false;
  s.h = h;
  s.mass = mass;
  return true;
}

/** Where the water surface and the ice block sit. Ice floats once there is enough water to lift it. */
export function contents(s: Sample): Contents {
  const iceMass = iceOf(s.h) * s.mass;
  const water = s.mass - iceMass;
  const side = iceMass > 0.05 ? Math.cbrt(iceMass / ICE_DENSITY) * 0.98 : 0;
  if (side === 0) return { side: 0, iceBottom: 0, level: water / AREA, floating: false };
  const floatLevel = (water + iceMass) / AREA;
  if (floatLevel >= ICE_DENSITY * side) {
    return { side, iceBottom: floatLevel - ICE_DENSITY * side, level: floatLevel, floating: true };
  }
  return { side, iceBottom: 0, level: water / Math.max(AREA * 0.15, AREA - side * side), floating: false };
}
