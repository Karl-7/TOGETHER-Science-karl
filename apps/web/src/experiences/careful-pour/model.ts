// Careful pour: liquids of different density poured into a 500 mL beaker.
// The beaker is a column of thin cells, bottom to top. Each cell holds a volume of each liquid (mL).
// - Denser liquid sinks through lighter liquid between neighbouring cells.
// - A fast pour stirs the column from the surface down: cells blend and turn cloudy.
// - Immiscible liquids (oil with honey or water) separate again quickly; honey and water are miscible, so once
//   stirred together they stay blended for a long time.

export type LiquidId = 'honey' | 'water' | 'oil';

export interface Liquid {
  id: LiquidId;
  name: string;
  /** Density in g/mL. */
  density: number;
  /** How freely it leaves the jug, relative to water. */
  flow: number;
  /** How much a fast stream of it churns the column, relative to water. */
  churn: number;
  color: [number, number, number];
  /** Opacity of a deep column, 0..1. */
  opacity: number;
}

export const LIQUIDS: readonly Liquid[] = [
  { id: 'honey', name: 'Honey', density: 1.42, flow: 0.38, churn: 0.55, color: [190, 112, 18], opacity: 0.93 },
  { id: 'water', name: 'Water', density: 1.0, flow: 1, churn: 1, color: [120, 176, 222], opacity: 0.36 },
  { id: 'oil', name: 'Oil', density: 0.92, flow: 0.8, churn: 0.85, color: [222, 190, 64], opacity: 0.72 },
];

export const liquidAt = (i: number): Liquid => LIQUIDS[Math.max(0, Math.min(LIQUIDS.length - 1, i))] as Liquid;

/** The pouring jug is this much taller than it is wide (the scene draws it so; the board draws the same shape). */
export const JUG_HEIGHT_PER_WIDTH = 1.12;
/** The jug is an endless supply, drawn this full. */
export const JUG_LEVEL = 0.7;

export const CAPACITY = 500;
export const CELLS = 80;
export const CELL = CAPACITY / CELLS;

export interface PourState {
  /** CELLS x 3 volumes in mL. */
  vol: Float32Array;
  /** 0..1 per cell: how cloudy (finely dispersed) the cell is. */
  disp: Float32Array;
  volume: number;
  time: number;
}

export interface StepInfo {
  /** mL per second actually entering the beaker. */
  flow: number;
  /** 0 (silky) to 1 (crashing). */
  turbulence: number;
  /** True when the beaker is full and the pour goes nowhere. */
  full: boolean;
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function createState(): PourState {
  return { vol: new Float32Array(CELLS * 3), disp: new Float32Array(CELLS), volume: 0, time: 0 };
}

/** mL per second leaving the jug for a pour rate 0..1 (nothing until it is tipped past the lip). */
export function flowFor(rate: number, liquid: Liquid = LIQUIDS[1]!): number {
  if (rate < 0.05) return 0;
  const r = clamp01((rate - 0.05) / 0.95);
  return (3 + 77 * Math.pow(r, 1.6)) * liquid.flow;
}

/** How violently the stream hits the surface. */
export function turbulenceFor(rate: number, liquid: Liquid = LIQUIDS[1]!): number {
  return smoothstep(0.34, 0.9, rate) * liquid.churn;
}

export const fillOf = (s: PourState, i: number) => s.vol[i * 3]! + s.vol[i * 3 + 1]! + s.vol[i * 3 + 2]!;

export function densityOf(s: PourState, i: number): number {
  const f = fillOf(s, i);
  if (f <= 1e-9) return 0;
  return (s.vol[i * 3]! * LIQUIDS[0]!.density + s.vol[i * 3 + 1]! * LIQUIDS[1]!.density + s.vol[i * 3 + 2]! * LIQUIDS[2]!.density) / f;
}

/** Index of the highest cell holding liquid, or -1. */
export function topCell(s: PourState): number {
  for (let i = CELLS - 1; i >= 0; i--) if (fillOf(s, i) > 1e-6) return i;
  return -1;
}

/** Pour `dv` mL of liquid `idx` onto the top. Returns the volume that did not fit. */
export function addVolume(s: PourState, idx: number, dv: number): number {
  let rem = dv;
  let k = Math.max(0, topCell(s));
  while (rem > 1e-9 && k < CELLS) {
    const room = CELL - fillOf(s, k);
    if (room <= 1e-5) {
      k++;
      continue;
    }
    const amt = Math.min(rem, room);
    s.vol[k * 3 + idx]! += amt;
    s.volume += amt;
    rem -= amt;
  }
  return rem;
}

/** Move `x` mL of cell a's mixture into b and the same volume of b's mixture into a. */
function exchange(s: PourState, a: number, b: number, x: number) {
  const fa = fillOf(s, a);
  const fb = fillOf(s, b);
  if (fa <= 1e-9 || fb <= 1e-9 || x <= 0) return;
  const ka = x / fa;
  const kb = x / fb;
  for (let c = 0; c < 3; c++) {
    const va = s.vol[a * 3 + c]!;
    const vb = s.vol[b * 3 + c]!;
    s.vol[a * 3 + c] = va - va * ka + vb * kb;
    s.vol[b * 3 + c] = vb - vb * kb + va * ka;
  }
}

/** Pairs (heavy, light): how fast an undisturbed parcel sorts, and how fast it sorts once stirred, per second.
 *  Honey sinks through still water as a rope, but stirred honey dissolves and barely unmixes. */
const PAIRS: readonly [number, number, number, number][] = [
  [0, 1, 16, 0.06],
  [0, 2, 12, 3],
  [1, 2, 12, 3],
];

/** Stir from the surface down to `depth` cells. */
function stir(s: PourState, top: number, turb: number, depth: number, dt: number) {
  const alpha = Math.min(0.45, turb * turb * 14 * dt);
  const lo = Math.max(0, top - depth);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = top; i > lo; i--) {
      const x = alpha * Math.min(fillOf(s, i), fillOf(s, i - 1));
      exchange(s, i, i - 1, x);
      const fade = 1 - (top - i) / Math.max(1, depth);
      s.disp[i] = Math.max(s.disp[i]!, turb * (0.6 + 0.4 * fade));
      s.disp[i - 1] = Math.max(s.disp[i - 1]!, turb * 0.9 * fade);
    }
  }
}

/** Heavier liquid sinks through lighter liquid, component by component, between neighbouring cells. */
function settle(s: PourState, top: number, dt: number) {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < top; i++) {
      const d = Math.max(s.disp[i]!, s.disp[i + 1]!);
      const still = (1 - d) * (1 - d);
      for (const [hv, lt, fast, slow] of PAIRS) {
        const light = s.vol[i * 3 + lt]!;
        const heavy = s.vol[(i + 1) * 3 + hv]!;
        const x = Math.min(light, heavy) * Math.min(0.5, (fast * still + slow) * dt);
        if (x <= 1e-7) continue;
        s.vol[i * 3 + lt] = light - x;
        s.vol[i * 3 + hv]! += x;
        s.vol[(i + 1) * 3 + hv] = heavy - x;
        s.vol[(i + 1) * 3 + lt]! += x;
      }
    }
  }
}

/** How fast a cell clears: oil droplets rise out in a second or two; dissolved honey lingers. */
function clearRate(s: PourState, i: number): number {
  const f = fillOf(s, i);
  if (f <= 1e-9) return 4;
  const h = s.vol[i * 3]! / f;
  const w = s.vol[i * 3 + 1]! / f;
  const o = s.vol[i * 3 + 2]! / f;
  const max = Math.max(h, w, o);
  if (max > 0.97) return 2.5;
  if (o > 0.04) return 0.9;
  return h > 0.04 && w > 0.04 ? 0.02 : 1.5;
}

/** Advance by dt seconds pouring liquid `idx` at rate 0..1. */
export function step(s: PourState, idx: number, rate: number, dt: number): StepInfo {
  s.time += dt;
  const liquid = liquidAt(idx);
  const info: StepInfo = { flow: 0, turbulence: 0, full: s.volume >= CAPACITY - 1e-3 };
  const want = flowFor(rate, liquid);
  if (want > 0 && !info.full) {
    const dv = Math.min(want * dt, CAPACITY - s.volume);
    addVolume(s, idx, dv);
    info.flow = want;
    info.turbulence = turbulenceFor(rate, liquid);
    const top = topCell(s);
    if (info.turbulence > 0.01 && top > 0) {
      // A faster stream plunges deeper into the column.
      const depth = Math.round(3 + info.turbulence * (8 + want * 0.45));
      stir(s, top, info.turbulence, depth, dt);
    }
    info.full = s.volume >= CAPACITY - 1e-3;
  }
  const top = topCell(s);
  settle(s, top, dt);
  for (let i = 0; i <= top; i++) s.disp[i] = s.disp[i]! * Math.exp(-dt * clearRate(s, i));
  return info;
}

export function totals(s: PourState): [number, number, number] {
  const t: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < CELLS; i++) for (let c = 0; c < 3; c++) t[c] = t[c]! + s.vol[i * 3 + c]!;
  return t;
}

/** 0..1: how far the column is from sitting in clean layers by density (0 = perfectly layered). */
export function mixedness(s: PourState): number {
  if (s.volume <= 1e-6) return 0;
  const t = totals(s);
  // The ideal column stacks the totals heaviest first; compare cell by cell.
  const order = [0, 1, 2].sort((a, b) => LIQUIDS[b]!.density - LIQUIDS[a]!.density);
  const left = order.map((c) => t[c]!);
  let li = 0;
  let diff = 0;
  for (let i = 0; i < CELLS; i++) {
    const f = fillOf(s, i);
    if (f <= 1e-9) break;
    const ideal = [0, 0, 0];
    let room = f;
    while (room > 1e-9 && li < 3) {
      const take = Math.min(room, left[li]!);
      const o = order[li]!;
      ideal[o] = ideal[o]! + take;
      left[li] = left[li]! - take;
      room -= take;
      if (left[li]! <= 1e-9) li++;
    }
    for (let c = 0; c < 3; c++) diff += Math.abs(s.vol[i * 3 + c]! - ideal[c]!);
  }
  return clamp01(diff / (2 * s.volume));
}

/** Colour of a cell's mixture, and how milky it looks (dispersed oil scatters light). */
export function mixColor(s: PourState, i: number): [number, number, number, number] {
  const f = fillOf(s, i);
  if (f <= 1e-9) return [0, 0, 0, 0];
  // Strongly coloured liquids dominate a blend, so weight each colour by how much light it absorbs.
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  for (let c = 0; c < 3; c++) {
    const L = LIQUIDS[c]!;
    const k = (s.vol[i * 3 + c]! / f) * L.opacity;
    r += k * L.color[0];
    g += k * L.color[1];
    b += k * L.color[2];
    a += k;
  }
  r /= a;
  g /= a;
  b /= a;
  // Emulsions turn pale and opaque.
  const o = s.vol[i * 3 + 2]! / f;
  const milk = s.disp[i]! * Math.min(1, 4 * o * (1 - o)) * 0.55;
  return [r + (236 - r) * milk, g + (228 - g) * milk, b + (210 - b) * milk, Math.min(0.97, a + milk * 0.4)];
}
