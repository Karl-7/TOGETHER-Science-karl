// Shake the city: spring-mass towers that sway at their own natural rhythm, damage that builds up, and
// tumbling blocks when a weak building gives way. Pure logic; the stage only draws it.
// World units: x to the right, y UP from the top of the ground slab, 1 floor is FLOOR_H high.

export const FLOOR_H = 0.62;
export const GRAVITY = 17;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Taller towers have a slower natural rhythm (Hz): a skyscraper rocks slowly, a cottage rattles fast. */
export const naturalFreq = (floors: number) => 9.5 / Math.pow(floors + 1.5, 0.9);

export interface BuildingSpec {
  id: string;
  /** Centre x on the slab. */
  x: number;
  w: number;
  floors: number;
  /** Drift ratio (sway / height) it can take before it starts to give way. */
  strength: number;
  /** Palette index used by the stage. */
  look: number;
  roof: 'flat' | 'gable' | 'antenna' | 'dome';
}

export const CITY: BuildingSpec[] = [
  { id: 'cottage', x: -3.95, w: 1.15, floors: 2, strength: 0.052, look: 0, roof: 'gable' },
  { id: 'tower', x: -2.5, w: 1.08, floors: 7, strength: 0.085, look: 1, roof: 'antenna' },
  { id: 'office', x: -0.95, w: 1.32, floors: 4, strength: 0.07, look: 2, roof: 'flat' },
  { id: 'shop', x: 0.42, w: 1.12, floors: 1, strength: 0.05, look: 3, roof: 'gable' },
  { id: 'glass', x: 1.92, w: 1.16, floors: 6, strength: 0.08, look: 4, roof: 'dome' },
  { id: 'flats', x: 3.5, w: 1.42, floors: 3, strength: 0.06, look: 5, roof: 'flat' },
];

export const heightOf = (b: BuildingSpec) => b.floors * FLOOR_H;

export interface BuildingState {
  spec: BuildingSpec;
  /** Sway as a fraction of height (positive = top leans right). */
  q: number;
  qv: number;
  /** Accumulated damage 0..1; at 1 it falls. */
  damage: number;
  /** Permanent lean that grows with damage (radians-ish, fraction). */
  lean: number;
  fallen: boolean;
  /** Seconds since it fell. */
  fallenFor: number;
}

export const makeBuilding = (spec: BuildingSpec): BuildingState => ({ spec, q: 0, qv: 0, damage: 0, lean: 0, fallen: false, fallenFor: 0 });
export const makeCity = () => CITY.map(makeBuilding);

/** How much of the ground motion reaches the buildings: 1 on bare ground, small on a strong base. */
export const groundGain = (baseMix: number) => lerp(1, 0.26, baseMix);
/** Damping of the sway: a strong base soaks up the energy. */
export const damping = (baseMix: number) => lerp(0.075, 0.34, baseMix);

/** Shake strength 0..1 to the forcing amplitude (drift ratio). */
export const forcing = (n: number) => 0.034 * Math.pow(clamp(n, 0, 1), 1.25);

/** Ground wobble in world units for the picture. */
export const groundSwing = (n: number) => 0.14 * Math.pow(clamp(n, 0, 1), 0.9);

/** A quake that slides through slow and fast rhythms, so every height gets its turn. */
export function sweepFreq(t: number): number {
  return 1.1 + 4.1 * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / 11));
}

/** One damped spring step: q'' = w^2 (u - q) - 2 z w q'. Semi-implicit and sub-stepped, stable up to 8 Hz. */
export function stepSway(b: BuildingState, u: number, dt: number, baseMix: number): void {
  if (b.fallen) return;
  const w = 2 * Math.PI * naturalFreq(b.spec.floors);
  const z = damping(baseMix);
  const n = Math.max(1, Math.ceil(dt / 0.004));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    const a = w * w * (u * groundGain(baseMix) - b.q) - 2 * z * w * b.qv;
    b.qv += a * h;
    b.q += b.qv * h;
  }
}

/** Damage builds only while the sway is past what the building can take. Returns true when it just fell. */
export function stepDamage(b: BuildingState, dt: number): boolean {
  if (b.fallen) {
    b.fallenFor += dt;
    return false;
  }
  const over = Math.abs(b.q) / b.spec.strength;
  if (over > 1) b.damage += dt * 0.8 * (over - 0.9);
  else b.damage = Math.max(0, b.damage - dt * 0.02);
  b.damage = clamp(b.damage, 0, 1);
  b.lean = lerp(b.lean, Math.sign(b.q || 1) * b.damage * 0.04, Math.min(1, dt * 0.6));
  if (b.damage >= 1) {
    b.fallen = true;
    return true;
  }
  return false;
}

export const standingCount = (city: BuildingState[]) => city.filter((b) => !b.fallen).length;

// ---------------------------------------------------------------------------------------------------------
// Tumbling blocks

export interface Block {
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  va: number;
  w: number;
  h: number;
  /** Which building and floor it came from (for colouring). */
  look: number;
  floor: number;
  /** Seconds spent nearly still; blocks fall asleep after a moment. */
  calm: number;
  asleep: boolean;
}

/** Break a building into chunky blocks that start with the sway's motion. Deterministic given `rand`. */
export function spawnBlocks(b: BuildingState, rand: () => number = Math.random): Block[] {
  const { spec } = b;
  const out: Block[] = [];
  const H = heightOf(spec);
  const cols = spec.w > 1.25 ? 3 : 2;
  const bw = spec.w / cols;
  for (let f = 0; f < spec.floors; f++) {
    const yc = (f + 0.5) * FLOOR_H;
    const along = yc / H;
    const lateral = (b.q + b.lean) * H * Math.pow(along, 1.4);
    for (let c = 0; c < cols; c++) {
      const dir = Math.sign(b.q + b.lean || (rand() < 0.5 ? -1 : 1));
      out.push({
        x: spec.x + (c - (cols - 1) / 2) * bw + lateral,
        y: yc,
        vx: dir * (0.6 + 1.9 * along) + b.qv * H * along * 0.5 + (rand() - 0.5) * 1.2,
        vy: 0.4 + rand() * 1.6 * along,
        a: 0,
        va: dir * (-0.4 - rand() * 1.8) * (0.5 + along),
        w: bw * 0.94,
        h: FLOOR_H * 0.94,
        look: spec.look,
        floor: f,
        calm: 0,
        asleep: false,
      });
    }
  }
  return out;
}

export interface Impact {
  x: number;
  speed: number;
}

/** Rigid blocks against the slab (corner contact with friction) and loosely against each other. */
export function stepBlocks(blocks: Block[], dt: number, onImpact?: (i: Impact) => void): void {
  const sub = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / sub;
  for (let s = 0; s < sub; s++) {
    for (const k of blocks) {
      if (k.asleep) continue;
      k.vy -= GRAVITY * h;
      k.x += k.vx * h;
      k.y += k.vy * h;
      k.a += k.va * h;
      const c = Math.cos(k.a);
      const sn = Math.sin(k.a);
      const hw = k.w / 2;
      const hh = k.h / 2;
      // Lowest corner.
      let low = Infinity;
      let rx = 0;
      let ry = 0;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const px = sx * hw * c - sy * hh * sn;
        const py = sx * hw * sn + sy * hh * c;
        if (k.y + py < low) {
          low = k.y + py;
          rx = px;
          ry = py;
        }
      }
      if (low < 0) {
        k.y -= low;
        const m = k.w * k.h;
        const I = (m * (k.w * k.w + k.h * k.h)) / 12;
        const vcx = k.vx - k.va * ry;
        const vcy = k.vy + k.va * rx;
        if (vcy < 0) {
          const e = Math.abs(vcy) > 1.5 ? 0.28 : 0;
          const denom = 1 / m + (rx * rx) / I;
          const j = (-(1 + e) * vcy) / denom;
          k.vy += j / m;
          k.va += (rx * j) / I;
          // Friction along the slab.
          const dn = 1 / m + (ry * ry) / I;
          let jt = -vcx / dn;
          const lim = 0.7 * j;
          jt = clamp(jt, -lim, lim);
          k.vx += jt / m;
          k.va += (-ry * jt) / I;
          if (j / m > 1.4) onImpact?.({ x: k.x + rx, speed: j / m });
        }
        k.va *= 0.985;
      }
    }
    // Blocks lean on each other: soft circle push-apart keeps the rubble heap from overlapping flat.
    for (let i = 0; i < blocks.length; i++) {
      const p = blocks[i]!;
      for (let j = i + 1; j < blocks.length; j++) {
        const q = blocks[j]!;
        if (p.asleep && q.asleep) continue;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const r = 0.5 * (Math.min(p.w, p.h) + Math.min(q.w, q.h)) * 0.5 + 0.12;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r || d2 < 1e-8) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const push = (r - d) * 0.5;
        if (!p.asleep) {
          p.x -= nx * push;
          p.y -= ny * push;
        }
        if (!q.asleep) {
          q.x += nx * push;
          q.y += ny * push;
        }
        const rel = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
        if (rel < 0) {
          const jn = -rel * 0.45;
          if (!p.asleep) {
            p.vx -= nx * jn;
            p.vy -= ny * jn;
          }
          if (!q.asleep) {
            q.vx += nx * jn;
            q.vy += ny * jn;
          }
        }
      }
    }
    for (const k of blocks) {
      if (k.asleep) continue;
      if (Math.hypot(k.vx, k.vy) + Math.abs(k.va) * 0.3 < 0.5 && k.y < 0.6) k.calm += h;
      else k.calm = 0;
      if (k.calm > 0.7) {
        k.asleep = true;
        k.vx = k.vy = k.va = 0;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// Goal

export const STRONG_SHAKE = 0.55;
export const HOLD_SECONDS = 3;

/** Seconds of strong shaking survived with the strong base on and every tower standing. */
export function stepGoal(held: number, dt: number, shake: number, baseMix: number, city: BuildingState[]): number {
  const ok = shake >= STRONG_SHAKE && baseMix > 0.95 && standingCount(city) === city.length;
  return ok ? held + dt : Math.max(0, held - dt * 2);
}

/** Estimates the rub rhythm (Hz) from direction reversals of a pointer. Returns the new estimate. */
export function rubFreq(prev: number, sinceReversal: number): number {
  if (sinceReversal <= 0) return prev;
  return lerp(prev, clamp(1 / (2 * sinceReversal), 0.8, 6.5), 0.5);
}
