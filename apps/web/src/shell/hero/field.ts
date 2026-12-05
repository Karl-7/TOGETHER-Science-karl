/**
 * Magnetic field of two bar magnets, shared by the 3D hero and its static fallback.
 *
 * Each magnet is modelled the way physics teachers draw it: two magnetic poles of equal and opposite
 * strength sitting just inside its ends (the Gilbert model). Outside the magnet that gives the real
 * bar-magnet field, B = sum q (r - r_i) / |r - r_i|^3, with lines leaving the north end and curling round
 * into a south end. Pure TypeScript with no three.js, so the fallback can use it without loading WebGL.
 */

/** Magnet size in scene units (about 1 unit = 5 cm). */
export const MAGNET = { length: 1.6, width: 0.36, height: 0.26, poleInset: 0.14 } as const;
/** Distance from a magnet's centre to each of its poles. */
export const POLE_OFFSET = MAGNET.length / 2 - MAGNET.poleInset;
/** Height of the magnets' centres above the table; field lines seeded here stay in the upper half-space. */
export const CENTER_Y = MAGNET.height / 2;

export interface MagnetPose {
  x: number;
  z: number;
  /** Rotation about the vertical axis; 0 means the north end points along +x. */
  angle: number;
}

/** Where the two magnets sit on the table. */
export const MAGNET_A = { x: -1.02, z: 0.08 } as const;
export const MAGNET_B = { x: 1.02, z: -0.08 } as const;

/** Vertical field of view of the hero camera, degrees. */
export const CAMERA_FOV = 28;

export interface HeroView {
  /** Orbit angle about the vertical axis and elevation above the table, radians. */
  azimuth: number;
  elevation: number;
  distance: number;
  target: [number, number, number];
}

/**
 * Where the camera sits for a viewport shape. Wide screens see the pair side on; portrait screens turn
 * it onto a diagonal and look down a little more, so the magnets stay large on a phone.
 */
export function heroView(aspect: number): HeroView {
  const portrait = Math.max(0, Math.min(1, (1.25 - aspect) / 0.55));
  const halfX = 2.45 - 0.42 * portrait;
  const halfY = 1.35;
  const tanV = Math.tan(((CAMERA_FOV / 2) * Math.PI) / 180);
  return {
    azimuth: -0.24 - 0.5 * portrait,
    elevation: 0.5 + 0.16 * portrait,
    distance: Math.max(halfX / (tanV * aspect), halfY / tanV, 6),
    target: [0.1, 0.36 + 0.55 * portrait, 0],
  };
}

/**
 * Opening angle of the right-hand magnet: just short of facing the left one north to north, so the first
 * seconds sweep through the repelling field, the most striking pose, before it carries on turning.
 */
export const START_ANGLE_B = 2.75;

/** Most points one field line may have, and the step between them. */
export const MAX_POINTS = 220;
const STEP = 0.04;
const CAPTURE = 0.075;
const ESCAPE_R = 7;
const ESCAPE_Y = 4.5;

/**
 * Starting directions around a north pole in the magnet's own frame (x along the magnet, y up).
 * Rings at three heights above the symmetry plane, skipping directions that would run straight back
 * through the magnet body. Seeds spaced evenly over the sphere carry equal magnetic flux, so the density
 * of the drawn lines honestly shows where the field is strong.
 */
function makeSeeds(): number[] {
  const out: number[] = [];
  const rings: Array<[number, number, number]> = [
    // elevation (deg), count, azimuth offset (deg)
    [0, 16, 0],
    [30, 12, 15],
    [58, 7, 0],
    [90, 1, 0],
  ];
  for (const [elev, count, off] of rings) {
    const e = (elev * Math.PI) / 180;
    for (let k = 0; k < count; k++) {
      const az = ((off + (360 * k) / count) * Math.PI) / 180;
      const x = Math.cos(e) * Math.cos(az);
      if (x < -0.3) continue;
      out.push(x, Math.sin(e), Math.cos(e) * Math.sin(az));
    }
  }
  return out;
}

const SEEDS = makeSeeds();
/** Field lines leaving each north pole. */
export const LINES_PER_MAGNET = SEEDS.length / 3;
export const LINE_COUNT = LINES_PER_MAGNET * 2;

/**
 * Traces field lines for a pair of magnets into a flat buffer, LINE_COUNT rows of MAX_POINTS points,
 * 4 floats each: x, y, z and arc length. Points after a line ends repeat its last position with
 * w = -1 - arcLength, so a renderer can tell them apart. Allocation-free after construction.
 */
export class FieldTracer {
  /** Four poles: x, y, z, strength (+1 north, -1 south). */
  readonly charges = new Float64Array(16);
  readonly out: Float32Array<ArrayBuffer>;
  private readonly d = new Float64Array(3);
  private readonly lastA = new Float64Array(2).fill(NaN);

  constructor(out?: Float32Array<ArrayBuffer>) {
    this.out = out ?? new Float32Array(LINE_COUNT * MAX_POINTS * 4);
  }

  /** Places the poles for two magnet angles. Returns false when nothing moved since the last call. */
  setAngles(angleA: number, angleB: number): boolean {
    if (angleA === this.lastA[0] && angleB === this.lastA[1]) return false;
    this.lastA[0] = angleA;
    this.lastA[1] = angleB;
    this.place(0, MAGNET_A.x, MAGNET_A.z, angleA);
    this.place(8, MAGNET_B.x, MAGNET_B.z, angleB);
    return true;
  }

  private place(o: number, cx: number, cz: number, angle: number) {
    const ax = Math.cos(angle);
    const az = -Math.sin(angle);
    const c = this.charges;
    c[o] = cx + ax * POLE_OFFSET;
    c[o + 1] = CENTER_Y;
    c[o + 2] = cz + az * POLE_OFFSET;
    c[o + 3] = 1;
    c[o + 4] = cx - ax * POLE_OFFSET;
    c[o + 5] = CENTER_Y;
    c[o + 6] = cz - az * POLE_OFFSET;
    c[o + 7] = -1;
  }

  /** Unit field direction at a point into this.d; returns |B| (0 at a null point). */
  private dir(x: number, y: number, z: number): number {
    const c = this.charges;
    let bx = 0;
    let by = 0;
    let bz = 0;
    for (let k = 0; k < 16; k += 4) {
      const dx = x - c[k]!;
      const dy = y - c[k + 1]!;
      const dz = z - c[k + 2]!;
      const d2 = dx * dx + dy * dy + dz * dz + 1e-6;
      const inv = 1 / Math.sqrt(d2);
      const s = c[k + 3]! * inv * inv * inv;
      bx += dx * s;
      by += dy * s;
      bz += dz * s;
    }
    const m = Math.sqrt(bx * bx + by * by + bz * bz);
    const d = this.d;
    if (m < 1e-7) {
      d[0] = 0;
      d[1] = 0;
      d[2] = 0;
      return 0;
    }
    d[0] = bx / m;
    d[1] = by / m;
    d[2] = bz / m;
    return m;
  }

  /** Traces every line for the current pole positions into this.out. */
  trace(): void {
    const c = this.charges;
    const out = this.out;
    const d = this.d;
    const nSeeds = LINES_PER_MAGNET;
    for (let m = 0; m < 2; m++) {
      const o = m * 8;
      const nx = c[o]!;
      const ny = c[o + 1]!;
      const nz = c[o + 2]!;
      // magnet axis from its south pole to its north pole
      const ax = nx - c[o + 4]!;
      const az = nz - c[o + 6]!;
      const al = Math.hypot(ax, az);
      const cos = ax / al;
      const sin = -az / al;
      for (let s = 0; s < nSeeds; s++) {
        const lx = SEEDS[s * 3]!;
        const ly = SEEDS[s * 3 + 1]!;
        const lz = SEEDS[s * 3 + 2]!;
        // rotate the local seed direction by the magnet angle (three.js rotation.y convention)
        const wx = lx * cos + lz * sin;
        const wz = -lx * sin + lz * cos;
        let x = nx + wx * 0.05;
        let y = ny + ly * 0.05;
        let z = nz + wz * 0.05;
        const row = (m * nSeeds + s) * MAX_POINTS * 4;
        let arc = 0;
        let n = 0;
        out[row] = x;
        out[row + 1] = y;
        out[row + 2] = z;
        out[row + 3] = 0;
        n = 1;
        let ended = false;
        while (n < MAX_POINTS && !ended) {
          // fine steps near the magnets, longer ones far away where lines are gentle and faded out
          const r = Math.sqrt(x * x + y * y + z * z);
          const h = STEP * (1 + Math.max(0, r - 1.9) * 1.1);
          // midpoint (RK2) step along the unit field direction
          if (this.dir(x, y, z) === 0) break;
          const mx = x + d[0]! * h * 0.5;
          const my = y + d[1]! * h * 0.5;
          const mz = z + d[2]! * h * 0.5;
          if (this.dir(mx, my, mz) === 0) break;
          x += d[0]! * h;
          y += d[1]! * h;
          z += d[2]! * h;
          if (y < CENTER_Y) y = CENTER_Y; // numerical guard: the field is symmetric about this plane
          arc += h;
          // reached a south pole: finish the line inside that magnet
          for (let k = 4; k < 16; k += 8) {
            const dx = x - c[k]!;
            const dy = y - c[k + 1]!;
            const dz = z - c[k + 2]!;
            if (dx * dx + dy * dy + dz * dz < CAPTURE * CAPTURE) {
              x = c[k]!;
              y = c[k + 1]!;
              z = c[k + 2]!;
              ended = true;
            }
          }
          if (x * x + z * z > ESCAPE_R * ESCAPE_R || y > ESCAPE_Y) ended = true;
          const p = row + n * 4;
          out[p] = x;
          out[p + 1] = y;
          out[p + 2] = z;
          out[p + 3] = arc;
          n++;
        }
        const tail = -1 - arc;
        for (let k = n; k < MAX_POINTS; k++) {
          const p = row + k * 4;
          out[p] = x;
          out[p + 1] = y;
          out[p + 2] = z;
          out[p + 3] = tail;
        }
      }
    }
  }
}
