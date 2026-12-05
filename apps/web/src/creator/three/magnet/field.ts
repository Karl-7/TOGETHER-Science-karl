/**
 * Field of two neodymium bar magnets lying on the paper, in real metres and tesla. Each magnet is a finite dipole:
 * a north and a south pole a little inside each end, with pole strength q = Br·A/(4π) so that B = q·r/|r|³. Far
 * away this is the dipole field the lab's readouts use; close up it gives the real shape around the ends.
 * No allocation in any function here: everything writes into caller-owned objects.
 */

export const MAG_L = 0.04;
export const MAG_W = 0.01;
export const MAG_H = 0.01;
/** Height of the magnets' axis above the bench. */
export const AXIS_Y = MAG_H / 2;
/** Poles sit this far in from each end face. */
export const POLE_INSET = 0.0035;
/** Centre of the fixed magnet on the x axis; its north end faces +x. */
export const A_X = -0.075;
/** Top of the paper sheet. */
export const PAPER_Y = 0.0009;
export const PAPER_W = 0.25;
export const PAPER_D = 0.17;
const AREA = MAG_W * MAG_H;
const SOFT2 = 0.0012 * 0.0012;

export interface Pole {
  x: number;
  z: number;
  /** Signed pole strength in T·m² (positive is north). */
  q: number;
}

export interface MagnetPair {
  poles: [Pole, Pole, Pole, Pole];
  /** Centre of the moving magnet. */
  bx: number;
  /** Direction the moving magnet's north end points, in the paper plane (x, z). */
  bdx: number;
  bdz: number;
  /** Pole strength of one pole, T·m². */
  q0: number;
}

export function makePair(): MagnetPair {
  return {
    poles: [
      { x: 0, z: 0, q: 0 },
      { x: 0, z: 0, q: 0 },
      { x: 0, z: 0, q: 0 },
      { x: 0, z: 0, q: 0 },
    ],
    bx: 0,
    bdx: 1,
    bdz: 0,
    q0: 0,
  };
}

/** Place the poles for a gap (m) between the facing ends, a flip angle (0 opposite poles facing, π same poles facing) and a remanence (T). */
export function setPair(p: MagnetPair, gap: number, flip: number, remanence: number): void {
  const q0 = (remanence * AREA) / (4 * Math.PI);
  const d = MAG_L / 2 - POLE_INSET;
  p.q0 = q0;
  const [an, as, bn, bs] = p.poles;
  an.x = A_X + d;
  an.z = 0;
  an.q = q0;
  as.x = A_X - d;
  as.z = 0;
  as.q = -q0;
  p.bx = A_X + MAG_L + gap;
  p.bdx = Math.cos(flip);
  p.bdz = Math.sin(flip);
  bn.x = p.bx + p.bdx * d;
  bn.z = p.bdz * d;
  bn.q = q0;
  bs.x = p.bx - p.bdx * d;
  bs.z = -p.bdz * d;
  bs.q = -q0;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** Magnetic flux density (T) at a point; returns its magnitude. */
export function fieldAt(p: MagnetPair, x: number, y: number, z: number, out: Vec3Like): number {
  let bx = 0;
  let by = 0;
  let bz = 0;
  const dy = y - AXIS_Y;
  for (let i = 0; i < 4; i++) {
    const pole = p.poles[i]!;
    const dx = x - pole.x;
    const dz = z - pole.z;
    const r2 = dx * dx + dy * dy + dz * dz + SOFT2;
    const k = pole.q / (r2 * Math.sqrt(r2));
    bx += dx * k;
    by += dy * k;
    bz += dz * k;
  }
  out.x = bx;
  out.y = by;
  out.z = bz;
  return Math.sqrt(bx * bx + by * by + bz * bz);
}

/**
 * Flux function in units of one pole's flux: its contours are the field lines in a plane through the axis. Filings
 * gather along these contours, which is where the familiar streaks come from.
 */
export function fluxAt(p: MagnetPair, x: number, y: number, z: number): number {
  let s = 0;
  const dy = y - AXIS_Y;
  for (let i = 0; i < 4; i++) {
    const pole = p.poles[i]!;
    const dx = x - pole.x;
    const dz = z - pole.z;
    const r = Math.sqrt(dx * dx + dy * dy + dz * dz + SOFT2);
    s += Math.sign(pole.q) * (1 - dx / r);
  }
  return s;
}

/** True when (x, z) lies under either magnet, with a small margin. */
export function underMagnet(p: MagnetPair, x: number, z: number, margin: number): boolean {
  const hl = MAG_L / 2 + margin;
  const hw = MAG_W / 2 + margin;
  if (Math.abs(x - A_X) < hl && Math.abs(z) < hw) return true;
  const dx = x - p.bx;
  const along = dx * p.bdx + z * p.bdz;
  const across = -dx * p.bdz + z * p.bdx;
  return Math.abs(along) < hl && Math.abs(across) < hw;
}

const k1 = { x: 0, y: 0, z: 0 };
const k2 = { x: 0, y: 0, z: 0 };
const k3 = { x: 0, y: 0, z: 0 };
const k4 = { x: 0, y: 0, z: 0 };

function dirAt(p: MagnetPair, x: number, z: number, out: Vec3Like): void {
  fieldAt(p, x, AXIS_Y, z, out);
  const m = Math.hypot(out.x, out.z) || 1;
  out.x /= m;
  out.z /= m;
}

/**
 * Trace one field line in the plane of the axis with fourth-order Runge-Kutta, from (x0, z0) along the field, into
 * xs/zs. Stops at a south pole, at the edge of the paper or at the buffer's end. Returns the number of points.
 */
export function traceLine(p: MagnetPair, x0: number, z0: number, step: number, xs: Float32Array, zs: Float32Array, xLim: number, zLim: number): number {
  let x = x0;
  let z = z0;
  const max = xs.length;
  let n = 0;
  xs[n] = x;
  zs[n] = z;
  n++;
  while (n < max) {
    dirAt(p, x, z, k1);
    dirAt(p, x + 0.5 * step * k1.x, z + 0.5 * step * k1.z, k2);
    dirAt(p, x + 0.5 * step * k2.x, z + 0.5 * step * k2.z, k3);
    dirAt(p, x + step * k3.x, z + step * k3.z, k4);
    x += (step / 6) * (k1.x + 2 * k2.x + 2 * k3.x + k4.x);
    z += (step / 6) * (k1.z + 2 * k2.z + 2 * k3.z + k4.z);
    xs[n] = x;
    zs[n] = z;
    n++;
    if (Math.abs(x) > xLim || Math.abs(z) > zLim) break;
    let hit = false;
    for (let i = 0; i < 4; i++) {
      const pole = p.poles[i]!;
      if (pole.q < 0 && Math.hypot(x - pole.x, z - pole.z) < step * 1.6) {
        if (n < max) {
          xs[n] = pole.x;
          zs[n] = pole.z;
          n++;
        }
        hit = true;
        break;
      }
    }
    if (hit) break;
  }
  return n;
}
