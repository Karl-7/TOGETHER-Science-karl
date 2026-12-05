// Careful pour: a column of liquid, poured in order, layered by density.
// The beaker is a stack of thin cells (bottom to top). Each cell holds a mix of the three liquids.
// Pouring adds liquid at the top. A gentle pour keeps the layers sharp; a fast pour stirs the column
// (diffusion down from the surface), whips up foam, and at the extreme blows a cartoon-safe puff.

export type LiquidId = 'syrup' | 'water' | 'oil';

export interface Liquid {
  id: LiquidId;
  name: string;
  /** Relative density: heavy sinks, light floats. */
  density: number;
  color: [number, number, number];
}

/** Pour order. Heaviest first, so a gentle pour stacks into a rainbow. */
export const LIQUIDS: readonly Liquid[] = [
  { id: 'syrup', name: 'Golden syrup', density: 1.4, color: [236, 150, 18] },
  { id: 'water', name: 'Blue water', density: 1.0, color: [38, 132, 238] },
  { id: 'oil', name: 'Green oil', density: 0.8, color: [86, 196, 70] },
];

export const liquidAt = (i: number): Liquid => LIQUIDS[Math.max(0, Math.min(LIQUIDS.length - 1, i))] as Liquid;

export const CELLS = 60;
export const CELL_VOL = 1 / CELLS;
/** Volume of each liquid (the beaker holds 1). */
export const BUDGET = 0.26;
/** Beaker volume taken up by fully risen foam. */
export const FOAM_H = 0.3;
/** Above this pour rate the column starts to stir. */
export const GENTLE = 0.38;
/** Above this pour rate for long enough, it goes boom. */
export const BOOM_RATE = 0.92;
export const BOOM_AFTER = 0.9;
export const PERFECT_PURITY = 0.9;

export type Phase = 'ready' | 'pouring' | 'done' | 'boom';

export interface PourState {
  /** CELLS x 3 liquid fractions (sum 1 where filled). */
  comp: Float32Array;
  /** Volume held in each cell, 0..CELL_VOL. */
  fill: Float32Array;
  volume: number;
  /** Index into LIQUIDS being poured now; LIQUIDS.length once all three are in. */
  stage: number;
  /** Volume of the current liquid poured so far. */
  poured: number;
  /** 0..1.2 how much foam has risen. */
  foam: number;
  /** Volume that left the beaker (overflow). */
  spilled: number;
  /** 0..1 builds while the rate is extreme. */
  boom: number;
  phase: Phase;
  time: number;
  boomAt: number;
}

export interface StepInfo {
  flow: number;
  turbulence: number;
  /** Volume that went over the rim this step. */
  spilled: number;
  /** True on the step that went boom. */
  boomed: boolean;
  /** True on the step that finished one liquid. */
  stageChanged: boolean;
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function createState(): PourState {
  return {
    comp: new Float32Array(CELLS * 3),
    fill: new Float32Array(CELLS),
    volume: 0,
    stage: 0,
    poured: 0,
    foam: 0,
    spilled: 0,
    boom: 0,
    phase: 'ready',
    time: 0,
    boomAt: -1,
  };
}

/** Volume per second leaving the jug for a pour rate 0..1 (0 until the jug is tipped enough). */
export function flowFor(rate: number): number {
  if (rate < 0.06) return 0;
  const r = clamp01((rate - 0.06) / 0.94);
  return 0.012 + 0.26 * Math.pow(r, 1.5);
}

/** How violently the stream hits the surface, 0 (silky) to 1 (crashing). */
export function turbulenceFor(rate: number): number {
  return smoothstep(GENTLE, 0.85, rate);
}

export function densityOf(comp: Float32Array, i: number): number {
  return comp[i * 3]! * liquidAt(0).density + comp[i * 3 + 1]! * liquidAt(1).density + comp[i * 3 + 2]! * liquidAt(2).density;
}

/** Index of the highest cell holding liquid, or -1. */
export function topCell(s: PourState): number {
  for (let i = CELLS - 1; i >= 0; i--) if (s.fill[i]! > 1e-9) return i;
  return -1;
}

/** Pour `dv` of a liquid onto the top. Returns the volume that did not fit. */
export function addVolume(s: PourState, liquid: Liquid, dv: number): number {
  const idx = LIQUIDS.indexOf(liquid);
  let rem = dv;
  let guard = 0;
  while (rem > 1e-9 && guard++ < CELLS + 2) {
    let k = topCell(s);
    if (k < 0 || CELL_VOL - s.fill[k]! <= 1e-9) k += 1;
    if (k >= CELLS) return rem;
    const cap = CELL_VOL - s.fill[k]!;
    const amt = Math.min(rem, cap);
    const f = s.fill[k];
    for (let c = 0; c < 3; c++) {
      const cur = f! > 0 ? s.comp[k * 3 + c] : 0;
      s.comp[k * 3 + c] = (cur! * f! + (c === idx ? amt : 0)) / (f! + amt);
    }
    s.fill[k] = f! + amt;
    s.volume += amt;
    rem -= amt;
  }
  return 0;
}

/** Stir the column from the surface down: diffusion between neighbouring cells. */
function stir(s: PourState, turb: number, flow: number, dt: number) {
  if (turb <= 0.02) return;
  const top = topCell(s);
  if (top < 1) return;
  const alpha = Math.min(0.4, Math.pow(turb, 1.5) * 9 * dt * (0.4 + flow * 3));
  const depth = Math.round(2 + turb * 28);
  const lo = Math.max(0, top - depth);
  const tmp = new Float32Array(CELLS * 3);
  for (let pass = 0; pass < 2; pass++) {
    tmp.set(s.comp);
    for (let i = lo; i <= top; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(top, i + 1);
      for (let c = 0; c < 3; c++) {
        const v = tmp[i * 3 + c];
        s.comp[i * 3 + c] = v! + alpha * (tmp[a * 3 + c]! + tmp[b * 3 + c]! - 2 * v!);
      }
    }
  }
}

/** Denser cells sink under lighter ones, one step per call. */
function settle(s: PourState) {
  const top = topCell(s);
  for (let i = 0; i < top; i++) {
    if (densityOf(s.comp, i + 1) - densityOf(s.comp, i) > 0.08) {
      for (let c = 0; c < 3; c++) {
        const t = s.comp[i * 3 + c] as number;
        s.comp[i * 3 + c] = s.comp[(i + 1) * 3 + c] as number;
        s.comp[(i + 1) * 3 + c] = t;
      }
    }
  }
}

/** Advance the pour by dt seconds at pour rate 0..1. */
export function step(s: PourState, rate: number, dt: number): StepInfo {
  s.time += dt;
  const info: StepInfo = { flow: 0, turbulence: 0, spilled: 0, boomed: false, stageChanged: false };
  const active = s.phase === 'ready' || s.phase === 'pouring';

  if (active) {
    const flow = flowFor(rate);
    if (flow > 0) {
      info.flow = flow;
      info.turbulence = turbulenceFor(rate);
      const liq = LIQUIDS[s.stage];
      const dv = Math.min(flow * dt, BUDGET - s.poured);
      info.spilled += addVolume(s, liq!, dv);
      s.poured += dv;
      s.phase = 'pouring';
      if (s.poured >= BUDGET - 1e-9) {
        s.stage += 1;
        s.poured = 0;
        info.stageChanged = true;
        if (s.stage >= LIQUIDS.length) s.phase = 'done';
      }
      stir(s, info.turbulence, flow, dt);
      s.foam = Math.min(1.2, s.foam + Math.pow(info.turbulence, 2) * flow * 3 * dt);
    }
    s.boom = rate > BOOM_RATE ? s.boom + dt / BOOM_AFTER : Math.max(0, s.boom - dt / 1.6);
    if (s.boom >= 1) {
      s.boom = 1;
      s.phase = 'boom';
      s.boomAt = s.time;
      info.boomed = true;
      for (let i = 0; i < CELLS; i++) s.fill[i]! *= 0.3;
      s.volume *= 0.3;
      s.spilled += 0.7 * s.volume;
      s.foam = 0;
    }
  }

  // Foam settles back down, and spills over the rim when there is no room.
  s.foam = Math.max(0, s.foam - dt * (0.22 + 0.2 * s.foam));
  const free = Math.max(0, 1 - s.volume);
  const cap = free / FOAM_H;
  if (s.foam > cap) {
    const excess = s.foam - cap;
    s.foam = cap;
    s.spilled += excess * FOAM_H * 0.4;
    info.spilled += excess * FOAM_H * 0.4;
  }
  if (s.phase !== 'boom') settle(s);
  return info;
}

/** 0..1: how cleanly the liquids sit apart (1 = every cell is one pure liquid). */
export function purity(s: PourState): number {
  if (s.volume <= 1e-9) return 1;
  let sum = 0;
  for (let i = 0; i < CELLS; i++) {
    const f = s.fill[i];
    if (f! <= 0) continue;
    sum += f! * Math.max(s.comp[i * 3]!, s.comp[i * 3 + 1]!, s.comp[i * 3 + 2]!);
  }
  return sum / s.volume;
}

export type Grade = 'perfect' | 'murky';

/** Result once the third liquid is in (or the experiment has failed); null while still pouring. */
export function grade(s: PourState): Grade | null {
  if (s.phase === 'boom') return 'murky';
  if (s.phase !== 'done') return null;
  return purity(s) >= PERFECT_PURITY && s.spilled < 0.03 ? 'perfect' : 'murky';
}

const MURK: [number, number, number] = [124, 108, 92];

/** Colour of a cell: its liquids blended, greyed toward murk the more they are mixed. */
export function cellColor(s: PourState, i: number): [number, number, number] {
  const a = s.comp[i * 3];
  const b = s.comp[i * 3 + 1];
  const c = s.comp[i * 3 + 2];
  const mixed = clamp01(Math.pow(1 - Math.max(a!, b!, c!), 1.5) * 1.3);
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const blend = a! * liquidAt(0).color[k]! + b! * liquidAt(1).color[k]! + c! * liquidAt(2).color[k]!;
    out[k] = Math.round(blend * (1 - mixed) + MURK[k]! * mixed);
  }
  return out;
}
