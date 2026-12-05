// Magnet pull: pure field math and state rules. No DOM, no React.
// World units: one bar magnet is 1 unit long. The magnets sit on the x axis, moment pointing along `angle`.
//
// A bar magnet is a finite dipole: a north pole (+1) and a south pole (-1) a little inside each end. Field of a
// pole at p: B = q (r - p) / |r - p|^3, so lines leave north and arrive at south, and far away the pair behaves like
// a point dipole (`dipoleField`).

export interface Vec {
  x: number;
  y: number;
}

export interface Pole extends Vec {
  /** +1 north, -1 south. */
  q: number;
}

export interface Magnet {
  cx: number;
  cy: number;
  /** Direction of the south-to-north moment, radians (0 = north points to +x). */
  angle: number;
}

export const MAGNET_LENGTH = 1;
export const MAGNET_THICKNESS = 0.34;
/** Poles sit this far in from each end. */
export const POLE_INSET = 0.1;
const SOFT = 0.05;

/** Sensor distance range (mm) that the experiment maps onto the stage. */
export const DIST_MIN = 30;
export const DIST_MAX = 400;
/** Gap between the facing ends, in magnet lengths, at the far end of the sensor range. */
export const GAP_MAX = 3.0;

export const SNAP_ON = 0.22;
export const SNAP_OFF = 1.0;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Sensor distance (mm) to the gap between the two magnets' facing ends. 30 mm is touching. */
export function gapFromDistance(mm: number): number {
  const t = clamp((mm - DIST_MIN) / (DIST_MAX - DIST_MIN), 0, 1);
  return t * GAP_MAX;
}

export function distanceFromGap(gap: number): number {
  return DIST_MIN + clamp(gap / GAP_MAX, 0, 1) * (DIST_MAX - DIST_MIN);
}

/** The two poles of a magnet. */
export function polesOf(m: Magnet): [Pole, Pole] {
  const d = MAGNET_LENGTH / 2 - POLE_INSET;
  const ux = Math.cos(m.angle);
  const uy = Math.sin(m.angle);
  return [
    { x: m.cx + ux * d, y: m.cy + uy * d, q: 1 },
    { x: m.cx - ux * d, y: m.cy - uy * d, q: -1 },
  ];
}

/** Field of a point dipole with moment (mx, my) at the origin, evaluated at (x, y). Scaled so |m| = 1 gives 1 at r = 1 on the axis / 2. */
export function dipoleField(x: number, y: number, mx: number, my: number): Vec {
  const r2 = x * x + y * y + 1e-9;
  const r = Math.sqrt(r2);
  const mdot = (mx * x + my * y) / r2;
  const k = 1 / (r2 * r);
  return { x: k * (3 * mdot * x - mx), y: k * (3 * mdot * y - my) };
}

/** Field at (x, y) from a set of poles. */
export function fieldAt(poles: readonly Pole[], x: number, y: number): Vec {
  let bx = 0;
  let by = 0;
  for (const p of poles) {
    const dx = x - p.x;
    const dy = y - p.y;
    const r2 = dx * dx + dy * dy + SOFT * SOFT;
    const k = p.q / (r2 * Math.sqrt(r2));
    bx += k * dx;
    by += k * dy;
  }
  return { x: bx, y: by };
}

export const fieldStrength = (b: Vec) => Math.hypot(b.x, b.y);

/** All four poles for a pair of magnets. */
export function polesOfPair(a: Magnet, b: Magnet): Pole[] {
  return [...polesOf(a), ...polesOf(b)];
}

/**
 * Net force of magnet A on magnet B along +x (positive pushes B away from A, negative pulls it in).
 * Inverse-square between poles: like poles repel, unlike attract.
 */
export function axialForce(a: Magnet, b: Magnet): number {
  let f = 0;
  for (const pa of polesOf(a)) {
    for (const pb of polesOf(b)) {
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const r2 = dx * dx + dy * dy + SOFT * SOFT;
      const r = Math.sqrt(r2);
      f += (pa.q * pb.q * dx) / (r2 * r);
    }
  }
  return f;
}

export interface LineOpts {
  /** Stop when a point leaves [-bx, bx] x [-by, by]. */
  bx: number;
  by: number;
  /** Arc length per step. */
  step?: number;
  maxSteps?: number;
  /** Stop when this close to a pole the line is flowing into. */
  sinkRadius?: number;
  /** Follow the field backwards (south to north); the returned points are still ordered north to south. */
  reverse?: boolean;
}

export interface FieldLine {
  /** x0, y0, x1, y1, ... */
  pts: number[];
  /** Did the line arrive at a south pole (rather than running off the stage)? */
  closed: boolean;
  /** Runs in from off stage to a south pole (drawn fading in). */
  fromFar?: boolean;
}

/** Trace one field line from a seed, following the field direction (north to south), with RK4 on the unit field. */
export function traceLine(poles: readonly Pole[], sx: number, sy: number, o: LineOpts): FieldLine {
  const h = o.step ?? 0.05;
  const maxSteps = o.maxSteps ?? 520;
  const sink = o.sinkRadius ?? 0.07;
  const sign = o.reverse ? -1 : 1;
  const dir = (x: number, y: number): Vec => {
    const b = fieldAt(poles, x, y);
    const m = Math.hypot(b.x, b.y);
    return m < 1e-9 ? { x: 0, y: 0 } : { x: (sign * b.x) / m, y: (sign * b.y) / m };
  };
  const pts = [sx, sy];
  let x = sx;
  let y = sy;
  let closed = false;
  for (let i = 0; i < maxSteps; i++) {
    const k1 = dir(x, y);
    if (k1.x === 0 && k1.y === 0) break;
    const k2 = dir(x + (k1.x * h) / 2, y + (k1.y * h) / 2);
    const k3 = dir(x + (k2.x * h) / 2, y + (k2.y * h) / 2);
    const k4 = dir(x + k3.x * h, y + k3.y * h);
    x += (h / 6) * (k1.x + 2 * k2.x + 2 * k3.x + k4.x);
    y += (h / 6) * (k1.y + 2 * k2.y + 2 * k3.y + k4.y);
    pts.push(x, y);
    let hit = false;
    for (const p of poles) {
      if (p.q * sign < 0 && Math.hypot(x - p.x, y - p.y) < sink) {
        pts[pts.length - 2] = p.x;
        pts[pts.length - 1] = p.y;
        hit = true;
        break;
      }
    }
    if (hit) {
      closed = true;
      break;
    }
    if (Math.abs(x) > o.bx || Math.abs(y) > o.by) break;
  }
  if (o.reverse) {
    const r: number[] = [];
    for (let i = pts.length - 2; i >= 0; i -= 2) r.push(pts[i]!, pts[i + 1]!);
    return { pts: r, closed };
  }
  return { pts, closed };
}

/** Seed points on a ring around a pole. `phase` rotates the ring (0..1 of one spacing). */
export function ringSeeds(p: Vec, n: number, radius: number, phase = 0, skew = 0): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + phase) / n) * Math.PI * 2 + skew;
    out.push({ x: p.x + Math.cos(a) * radius, y: p.y + Math.sin(a) * radius });
  }
  return out;
}

/** All field lines for a pair of magnets: seeds around each north pole. */
export function fieldLines(a: Magnet, b: Magnet, perPole: number, o: LineOpts): FieldLine[] {
  const poles = polesOfPair(a, b);
  const lines: FieldLine[] = [];
  for (const p of poles) {
    if (p.q < 0) continue;
    for (const s of ringSeeds(p, perPole, 0.09, 0.5)) lines.push(traceLine(poles, s.x, s.y, o));
  }
  // Lines that arrive at a south pole from far away (the ones that do not start at a north pole on stage).
  for (const p of poles) {
    if (p.q > 0) continue;
    for (const s of ringSeeds(p, Math.round(perPole * 0.8), 0.09, 0.25)) {
      const l = traceLine(poles, s.x, s.y, { ...o, reverse: true });
      if (!l.closed) lines.push({ pts: l.pts, closed: false, fromFar: true });
    }
  }
  return lines;
}

export interface SnapState {
  snapped: boolean;
}

/** Magnets click together when they attract and get close; they stay stuck until pulled well apart or flipped. */
export function stepSnap(s: SnapState, gap: number, attract: boolean): SnapState {
  if (!attract) return s.snapped ? { snapped: false } : s;
  if (!s.snapped && gap <= SNAP_ON) return { snapped: true };
  if (s.snapped && gap > SNAP_OFF) return { snapped: false };
  return s;
}

/** Real length of one bar magnet on the stage, for the millimetre readout. */
export const MAGNET_MM = 60;

/** Gap between the facing ends in millimetres. */
export const gapMm = (gap: number) => Math.max(0, gap) * MAGNET_MM;

/** Reference spacing (magnet lengths) that the relative readouts are scaled to: 1.00 at a 6 mm gap. */
const REF_GAP = 0.1;

/**
 * Force on the right-hand magnet relative to the pull of an unlike pair 6 mm apart: negative pulls together,
 * positive pushes apart.
 */
export function relativeForce(gap: number, flip: number): number {
  const ref = Math.abs(axialForce(...pairLayout(REF_GAP, 0)));
  return axialForce(...pairLayout(gap, flip)) / ref;
}

/** Field strength halfway between the facing ends, relative to the same point for an unlike pair 6 mm apart. */
export function relativeMidField(gap: number, flip: number): number {
  const ref = fieldStrength(fieldAt(polesOfPair(...pairLayout(REF_GAP, 0)), 0, 0));
  return fieldStrength(fieldAt(polesOfPair(...pairLayout(gap, flip)), 0, 0)) / ref;
}

/** Layout of the pair on the axis for a given facing gap. B can be flipped (angle = pi, animated by `flip` 0..1). */
export function pairLayout(gap: number, flip: number): [Magnet, Magnet] {
  const half = gap / 2 + MAGNET_LENGTH / 2;
  const a: Magnet = { cx: -half, cy: 0, angle: 0 };
  // Unflipped B has its south on the side facing A, so the two attract.
  // angle 0 = north on +x (south faces A). Flipped = angle pi, north faces A.
  const b: Magnet = { cx: half, cy: 0, angle: Math.PI * clamp(flip, 0, 1) };
  return [a, b];
}

/** True when the facing poles are unlike (the pair attracts). */
export function attracts(flip: number): boolean {
  return flip < 0.5;
}

/** Extra gap (magnet lengths) when repelling, so the magnets are visibly shoved apart. */
export function repelShove(gap: number): number {
  return 0.5 * Math.exp(-gap * 1.3);
}

/** Small pull toward each other when attracting, felt just before the snap. */
export function attractPull(gap: number): number {
  return 0.12 * Math.exp(-gap * 2.2);
}
