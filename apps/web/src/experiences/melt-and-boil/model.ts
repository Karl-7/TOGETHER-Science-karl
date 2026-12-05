// Melt and boil: heat goes into a box of particles.
// - Heat input (0..120) warms the box through a lag; ice sits at 0 while it melts (latent heat), water sits at
//   100 while it boils, exactly like the real thing.
// - Each particle has its own melt and boil threshold, so the lattice crumbles from the top and steam appears
//   a few particles at a time instead of all at once.

export const HEAT_MAX = 120;
export const T_START = -10;
export const T_MELT = 0;
export const T_BOIL = 100;
export const T_TOP = 130;
/** Energy needed to melt all the ice / boil all the water. */
export const L_MELT = 120;
export const L_BOIL = 40;
const K = 0.5;

const H_LIQ0 = L_MELT;
const H_BOIL0 = L_MELT + (T_BOIL - T_MELT);
const H_GAS0 = H_BOIL0 + L_BOIL;
export const H_MAX = H_GAS0 + (T_TOP - T_BOIL);

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Box temperature for stored energy H. */
export function tempOf(H: number): number {
  if (H < 0) return T_START + ((H - T_START) * (T_MELT - T_START)) / (0 - T_START);
  if (H < H_LIQ0) return T_MELT;
  if (H < H_BOIL0) return T_MELT + (H - H_LIQ0);
  if (H < H_GAS0) return T_BOIL;
  return T_BOIL + (H - H_GAS0);
}
/** Fraction melted, 0..1. */
export const meltOf = (H: number) => clamp(H / L_MELT, 0, 1);
/** Fraction of the water that has boiled, 0..1. */
export const boilOf = (H: number) => clamp((H - H_BOIL0) / L_BOIL, 0, 1);

/** Energy of a fresh block of ice. */
export const H_ICE = T_START;

/** Advance the stored energy by dt seconds with a heat source at `heat` (0..120). */
export function warm(H: number, heat: number, dt: number): number {
  const flow = (heat - tempOf(H)) * K;
  return clamp(H + flow * dt, T_START, H_MAX);
}

/**
 * A hand on the kit's temperature sensor: about 23 C (room) to 32 C (warm hand) drives the whole 0..120 range.
 */
export function heatFromSensor(celsius: number): number {
  return clamp((celsius - 23) / (32 - 23), 0, 1) * HEAT_MAX;
}
export const heatFromNormalized = (n: number) => clamp(n, 0, 1) * HEAT_MAX;

export type Phase = 'solid' | 'liquid' | 'gas';
export const phaseName = (H: number): Phase => (meltOf(H) < 1 ? 'solid' : boilOf(H) < 0.5 ? 'liquid' : 'gas');

export const isMelted = (H: number) => meltOf(H) >= 0.98;
export const isBoiling = (H: number) => boilOf(H) >= 0.5;

/* ---------------- particles ---------------- */

export const BOX_W = 14;
export const BOX_H = 18;
export const COLS = 12;
export const ROWS = 8;
const GRAV = 15;

export interface Particle {
  hx: number;
  hy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Melts once the melt fraction passes this. */
  u: number;
  /** Turns to steam once the boil fraction passes this. */
  v: number;
  ph: number;
  phase: 0 | 1 | 2;
}

/** Small deterministic random generator so tests and screenshots repeat. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createParticles(seed = 7): Particle[] {
  const r = rng(seed);
  const out: Particle[] = [];
  const x0 = (BOX_W - (COLS - 0.5)) / 2 + 0.5;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const hx = x0 + col + (row % 2) * 0.5 - 0.25;
      const hy = BOX_H - 0.55 - row * 0.87;
      const rowFrac = row / (ROWS - 1);
      out.push({
        hx,
        hy,
        x: hx,
        y: hy,
        vx: 0,
        vy: 0,
        // the top of the block melts first, so the rest keeps standing on a solid base
        u: 0.04 + 0.92 * (0.6 * rowFrac + 0.4 * r()),
        v: 0.05 + 0.9 * r(),
        ph: r() * Math.PI * 2,
        phase: 0,
      });
    }
  }
  return out;
}

export const liquidSpeed = (T: number) => 1.2 + 0.03 * clamp(T, 0, 100);
export const gasSpeed = (T: number) => 6 + 0.06 * clamp(T, 0, 130);
/** How far a solid particle shakes around its lattice site. */
export const shake = (T: number, melt: number) => 0.035 + 0.05 * clamp((T - T_START) / 10, 0, 1) + 0.15 * melt;

export interface Counts {
  solid: number;
  liquid: number;
  gas: number;
}

export function stepParticles(ps: Particle[], H: number, dt: number, time: number, r: () => number = Math.random): Counts {
  const T = tempOf(H);
  const m = meltOf(H);
  const b = boilOf(H);
  const counts: Counts = { solid: 0, liquid: 0, gas: 0 };
  const sub = Math.max(1, Math.ceil(dt / 0.02));
  const h = dt / sub;
  for (const p of ps) {
    const want: 0 | 1 | 2 = b > p.v ? 2 : m > p.u ? 1 : 0;
    if (want !== p.phase) {
      if (want > p.phase) {
        const a = r() * Math.PI * 2;
        const s = want === 2 ? gasSpeed(T) : liquidSpeed(T);
        p.vx = Math.cos(a) * s;
        p.vy = want === 2 ? -Math.abs(Math.sin(a)) * s : Math.sin(a) * s * 0.4;
      }
      p.phase = want;
    }
    counts[p.phase === 0 ? 'solid' : p.phase === 1 ? 'liquid' : 'gas'] += 1;
  }
  const lq = liquidSpeed(T);
  const gs = gasSpeed(T);
  const A = shake(T, m);
  const omega = 14 + 0.18 * clamp(T + 10, 0, 140);
  for (let n = 0; n < sub; n++) {
    for (const p of ps) {
      if (p.phase === 0) {
        p.x = p.hx + A * Math.sin(p.ph + time * omega);
        p.y = p.hy + A * Math.cos(p.ph * 1.7 + time * omega * 1.13);
        p.vx = p.vy = 0;
      } else if (p.phase === 1) {
        p.vy += GRAV * h;
        p.vx += (r() - 0.5) * lq * 14 * h;
        p.vy += (r() - 0.5) * lq * 14 * h;
        const damp = Math.exp(-h * 1.1);
        p.vx *= damp;
        p.vy *= damp;
        const sp = Math.hypot(p.vx, p.vy);
        const cap = lq * 2.6;
        if (sp > cap) {
          p.vx *= cap / sp;
          p.vy *= cap / sp;
        }
        p.x += p.vx * h;
        p.y += p.vy * h;
      } else {
        const sp = Math.hypot(p.vx, p.vy) || 1;
        const k = 1 + (gs / sp - 1) * Math.min(1, h * 3);
        p.vx *= k;
        p.vy *= k;
        p.x += p.vx * h;
        p.y += p.vy * h;
      }
      // glass walls
      const gas = p.phase === 2;
      const rest = gas ? 1 : 0.25;
      if (p.x < 0.5) {
        p.x = 0.5;
        p.vx = Math.abs(p.vx) * rest;
      } else if (p.x > BOX_W - 0.5) {
        p.x = BOX_W - 0.5;
        p.vx = -Math.abs(p.vx) * rest;
      }
      if (p.y > BOX_H - 0.5) {
        p.y = BOX_H - 0.5;
        p.vy = -Math.abs(p.vy) * rest;
      } else if (p.y < 0.5) {
        p.y = 0.5;
        p.vy = Math.abs(p.vy) * rest;
      }
    }
    // soft collisions: liquid and steam are pushed out of everything they overlap
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i]!;
      if (a.phase === 0) continue;
      for (let j = i + 1; j < ps.length; j++) {
        const c = ps[j]!;
        if (a.phase === 2 && c.phase === 2) continue;
        const dx = c.x - a.x;
        const dy = c.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 0.9 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (0.95 - d) * 0.5;
        const nx = dx / d;
        const ny = dy / d;
        const aMoves = 1;
        const cMoves = c.phase !== 0 ? 1 : 0;
        const tot = aMoves + cMoves;
        a.x -= nx * push * (aMoves / tot) * 2;
        a.y -= ny * push * (aMoves / tot) * 2;
        c.x += nx * push * (cMoves / tot) * 2;
        c.y += ny * push * (cMoves / tot) * 2;
        if (a.phase === 1 && c.phase === 1) {
          const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
          if (rv < 0) {
            a.vx += nx * rv * 0.5;
            a.vy += ny * rv * 0.5;
            c.vx -= nx * rv * 0.5;
            c.vy -= ny * rv * 0.5;
          }
        }
      }
    }
  }
  return counts;
}
