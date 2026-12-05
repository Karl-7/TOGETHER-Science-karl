// An 8x8 depth picture: the sensor splits its square view (about 45° across) into 64 zones and reports
// one distance per zone. Here we cast a few rays per zone at a simple 3D object and take the distance
// straight out from the sensor to what they hit. A zone that is mostly empty returns nothing.
//
// Coordinates in millimetres: sensor window at the origin, x straight ahead, y to the side, z up.

export const GRID = 8;
export const HALF_VIEW_DEG = 22.5;
/** Beyond this the sensor gets no usable echo in this lab. */
export const MAX_RANGE_MM = 1200;
/** Colour legend range. */
export const LEGEND_MIN_MM = 0;
export const LEGEND_MAX_MM = 1000;
/** Where the object may be dragged. */
export const X_MIN = 60;
export const X_MAX = 900;
export const Z_LIMIT = 260;

export type ShapeKind = 'hand' | 'box' | 'ball';

interface Box {
  kind: 'box';
  min: [number, number, number];
  max: [number, number, number];
}
interface Sphere {
  kind: 'sphere';
  c: [number, number, number];
  r: number;
}
export type Solid = Box | Sphere;

const box = (cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): Box => ({
  kind: 'box',
  min: [cx - dx / 2, cy - dy / 2, cz - dz / 2],
  max: [cx + dx / 2, cy + dy / 2, cz + dz / 2],
});

/** Build the solids for an object whose centre is `x` mm ahead and `z` mm above the sensor axis. */
export function buildShape(kind: ShapeKind, x: number, z: number): Solid[] {
  // A football, 22 cm across.
  if (kind === 'ball') return [{ kind: 'sphere', c: [x + 110, 0, z], r: 110 }];
  if (kind === 'box') return [box(x + 60, 0, z, 120, 170, 120)];
  // Hand, palm facing the sensor, fingers up, arm coming in from below. `x` is the palm's front face.
  const t = 26;
  const px = x + t / 2;
  const solids: Solid[] = [box(px, 0, z, t, 88, 96)];
  const fingerW = 18;
  const gap = 5;
  const lengths = [62, 78, 82, 72];
  const startY = -((fingerW * 4 + gap * 3) / 2) + fingerW / 2;
  lengths.forEach((len, i) => {
    solids.push(box(px, startY + i * (fingerW + gap), z + 48 + len / 2, t * 0.8, fingerW, len));
  });
  // Thumb, out to one side.
  solids.push(box(px, 58, z + 8, t * 0.85, 26, 58));
  // Wrist and forearm going down and out of view.
  solids.push(box(px + 12, 0, z - 48 - 220, t + 8, 64, 440));
  return solids;
}

function hitBox(o: [number, number, number], d: [number, number, number], b: Box): number {
  let tmin = -Infinity;
  let tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    const di = d[i]!;
    const oi = o[i]!;
    const lo = b.min[i]!;
    const hi = b.max[i]!;
    if (Math.abs(di) < 1e-12) {
      if (oi < lo || oi > hi) return Infinity;
      continue;
    }
    let t1 = (lo - oi) / di;
    let t2 = (hi - oi) / di;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  return tmin > 0 ? tmin : Infinity;
}

function hitSphere(d: [number, number, number], s: Sphere): number {
  // Ray from the origin.
  const b = d[0] * s.c[0] + d[1] * s.c[1] + d[2] * s.c[2];
  const cc = s.c[0] ** 2 + s.c[1] ** 2 + s.c[2] ** 2 - s.r * s.r;
  const disc = b * b - cc;
  if (disc < 0) return Infinity;
  const t = b - Math.sqrt(disc);
  return t > 0 ? t : Infinity;
}

const SUB = 3;
const ZONE_DEG = (2 * HALF_VIEW_DEG) / GRID;

/** Direction of a ray at azimuth/elevation (degrees). Not normalised: x component is 1. */
function ray(azDeg: number, elDeg: number): [number, number, number] {
  return [1, Math.tan((azDeg * Math.PI) / 180), Math.tan((elDeg * Math.PI) / 180)];
}

/**
 * The 64 zone distances, row 0 at the top, column 0 on the left as seen from the sensor.
 * Each value is the distance straight ahead (mm) to what the zone sees, or null for no echo.
 */
export function depthFrame(solids: Solid[], noise?: () => number): (number | null)[] {
  const out: (number | null)[] = [];
  const origin: [number, number, number] = [0, 0, 0];
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      let sum = 0;
      let hits = 0;
      for (let i = 0; i < SUB; i++) {
        for (let j = 0; j < SUB; j++) {
          const el = HALF_VIEW_DEG - (r + (i + 0.5) / SUB) * ZONE_DEG;
          // Column 0 is on the sensor's left, which is +y when looking along +x with z up.
          const az = HALF_VIEW_DEG - (c + (j + 0.5) / SUB) * ZONE_DEG;
          const d = ray(az, el);
          let best = Infinity;
          for (const s of solids) {
            // For x-unit rays, the parameter t equals the forward distance x.
            const t = s.kind === 'box' ? hitBox(origin, d, s) : hitSphere(normalise(d), s) / norm(d);
            if (t < best) best = t;
          }
          if (best <= MAX_RANGE_MM) {
            sum += best;
            hits += 1;
          }
        }
      }
      if (hits * 3 < SUB * SUB) {
        out.push(null);
      } else {
        const mean = sum / hits;
        const sd = 1.5 + 0.005 * mean;
        out.push(Math.round(noise ? mean + sd * noise() : mean));
      }
    }
  }
  return out;
}

function norm(d: [number, number, number]): number {
  return Math.hypot(d[0], d[1], d[2]);
}
function normalise(d: [number, number, number]): [number, number, number] {
  const n = norm(d);
  return [d[0] / n, d[1] / n, d[2] / n];
}

/** Colour stops from near (warm) to far (cool). */
export const DEPTH_STOPS: [number, number, number][] = [
  [214, 40, 57],
  [244, 114, 44],
  [247, 196, 49],
  [96, 180, 92],
  [38, 150, 170],
  [52, 98, 196],
  [74, 56, 150],
];

/** Colour for a distance, as an rgb() string. */
export function depthColor(mm: number, min = LEGEND_MIN_MM, max = LEGEND_MAX_MM): string {
  const f = Math.min(1, Math.max(0, (mm - min) / (max - min)));
  const p = f * (DEPTH_STOPS.length - 1);
  const i = Math.min(DEPTH_STOPS.length - 2, Math.floor(p));
  const k = p - i;
  const a = DEPTH_STOPS[i]!;
  const b = DEPTH_STOPS[i + 1]!;
  const mix = (n: 0 | 1 | 2) => Math.round(a[n] + (b[n] - a[n]) * k);
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}

/** Nearest reading in a frame, or null if every zone is empty. */
export function nearest(frame: (number | null)[]): number | null {
  let best: number | null = null;
  for (const v of frame) if (v !== null && (best === null || v < best)) best = v;
  return best;
}

export function clampPos(x: number, z: number): { x: number; z: number } {
  return { x: Math.min(X_MAX, Math.max(X_MIN, x)), z: Math.min(Z_LIMIT, Math.max(-Z_LIMIT, z)) };
}
