// Roll the marble: a glass marble on a tilting wooden board, in real units (metres, seconds).
// A solid ball rolling without slipping accelerates at (5/7) g sin(angle) down the slope; rolling resistance and
// a little air drag slow it; the rails, wooden blocks and rubber-ringed posts bounce it back.
// Board frame: x right, y down, z into the board. The board is BOARD_W by BOARD_H inside its rails.

export const BOARD_W = 0.36;
export const BOARD_H = 0.54;
/** A 32 mm glass marble. */
export const MARBLE_R = 0.016;
export const G = 9.81;
/** Steepest tilt the board takes (radians), 20 degrees. */
export const MAX_TILT = (20 * Math.PI) / 180;
/** Rolling resistance coefficient, glass on varnished wood. */
export const ROLL_FRICTION = 0.012;
/** Quadratic air drag per metre for this marble (0.5 rho Cd A / m). */
export const AIR_DRAG = 0.0053;
/** Coefficients of restitution: wooden rails and blocks, rubber-ringed posts. */
export const WOOD_E = 0.5;
export const POST_E = 0.78;
/** Below this normal speed (m/s) a contact does not bounce, the ball just rests against it. */
const REST_SPEED = 0.04;
/** Fraction of the speed along the surface kept in a hit (scrape). */
const SCRAPE = 0.97;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface Post {
  x: number;
  y: number;
  r: number;
}
export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Board {
  start: { x: number; y: number };
  posts: Post[];
  blocks: Block[];
}

export const BOARD: Board = {
  start: { x: 0.18, y: 0.46 },
  posts: [
    { x: 0.1, y: 0.15, r: 0.02 },
    { x: 0.265, y: 0.25, r: 0.02 },
    { x: 0.105, y: 0.36, r: 0.02 },
  ],
  blocks: [
    { x: 0.19, y: 0.1, w: 0.11, h: 0.02 },
    { x: 0.21, y: 0.37, w: 0.02, h: 0.075 },
  ],
};

export interface Marble {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Orientation as a row-major 3x3 rotation matrix (body to board frame), for the swirl inside the glass. */
  rot: number[];
  /** Hardest normal impact speed this step (m/s). */
  bump: number;
}

export const spawn = (b: Board = BOARD): Marble => ({
  x: b.start.x,
  y: b.start.y,
  vx: 0,
  vy: 0,
  // Tipped a little so the swirl reads as 3D from the start.
  rot: [1, 0, 0, 0, 0.8, -0.6, 0, 0.6, 0.8],
  bump: 0,
});

/** Tilt in the board frame: the angle (radians) the board is lowered along each axis. +x lowers the right side,
 * +y lowers the bottom, so the ball rolls that way. */
export interface Tilt {
  x: number;
  y: number;
}

/** Acceleration of a rolling solid ball down a slope of this angle. */
export const slopeAccel = (angle: number) => (5 / 7) * G * Math.sin(angle);

/** Deceleration from rolling resistance on a slope of this angle. */
export const rollingDecel = (angle: number) => (5 / 7) * ROLL_FRICTION * G * Math.cos(angle);

/** A 0..1 tilt strength and a direction to a board tilt. */
export function tiltFrom(strength: number, dirX: number, dirY: number): Tilt {
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-9) return { x: 0, y: 0 };
  const s = Math.sin(clamp(strength, 0, 1) * MAX_TILT);
  return { x: Math.asin((s * dirX) / len), y: Math.asin((s * dirY) / len) };
}

/** The steepest slope angle of a tilted board (radians). */
export function tiltAngle(t: Tilt): number {
  return Math.asin(clamp(Math.hypot(Math.sin(t.x), Math.sin(t.y)), 0, 1));
}

function bounce(m: Marble, nx: number, ny: number, e: number) {
  const vn = m.vx * nx + m.vy * ny;
  if (vn >= 0) return;
  // A real impact bounces and scrapes; a ball resting against a surface just rolls along it.
  const hit = -vn > REST_SPEED;
  const k = hit ? e : 0;
  const keep = hit ? SCRAPE : 1;
  const tx = m.vx - vn * nx;
  const ty = m.vy - vn * ny;
  m.vx = tx * keep - k * vn * nx;
  m.vy = ty * keep - k * vn * ny;
  m.bump = Math.max(m.bump, -vn);
}

function hitPost(m: Marble, p: Post) {
  const dx = m.x - p.x;
  const dy = m.y - p.y;
  const reach = p.r + MARBLE_R;
  const d2 = dx * dx + dy * dy;
  if (d2 >= reach * reach) return;
  const d = Math.sqrt(d2) || 1e-9;
  const nx = d2 > 0 ? dx / d : 0;
  const ny = d2 > 0 ? dy / d : -1;
  m.x = p.x + nx * reach;
  m.y = p.y + ny * reach;
  bounce(m, nx, ny, POST_E);
}

function hitBlock(m: Marble, b: Block) {
  const cx = clamp(m.x, b.x, b.x + b.w);
  const cy = clamp(m.y, b.y, b.y + b.h);
  const dx = m.x - cx;
  const dy = m.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= MARBLE_R * MARBLE_R) return;
  let nx: number;
  let ny: number;
  let pen: number;
  if (d2 > 1e-14) {
    const d = Math.sqrt(d2);
    nx = dx / d;
    ny = dy / d;
    pen = MARBLE_R - d;
  } else {
    const l = m.x - b.x;
    const r = b.x + b.w - m.x;
    const t = m.y - b.y;
    const bt = b.y + b.h - m.y;
    const mn = Math.min(l, r, t, bt);
    nx = mn === l ? -1 : mn === r ? 1 : 0;
    ny = nx !== 0 ? 0 : mn === t ? -1 : 1;
    pen = mn + MARBLE_R;
  }
  m.x += nx * pen;
  m.y += ny * pen;
  bounce(m, nx, ny, WOOD_E);
}

/** Turn the marble as it rolls a displacement (dx, dy) without slipping: about the axis (dy, -dx, 0) by |d| / r. */
export function rollBy(rot: number[], dx: number, dy: number): void {
  const d = Math.hypot(dx, dy);
  if (d < 1e-12) return;
  const kx = dy / d;
  const ky = -dx / d;
  const a = d / MARBLE_R;
  const s = Math.sin(a);
  const c1 = 1 - Math.cos(a);
  // Rodrigues: Q = I + s K + (1 - cos) K^2 for the unit axis (kx, ky, 0).
  const q = [1 + c1 * (kx * kx - 1), c1 * kx * ky, s * ky, c1 * kx * ky, 1 + c1 * (ky * ky - 1), -s * kx, -s * ky, s * kx, 1 - c1];
  const r = rot.slice();
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) rot[i * 3 + j] = q[i * 3]! * r[j]! + q[i * 3 + 1]! * r[3 + j]! + q[i * 3 + 2]! * r[6 + j]!;
  orthonormalize(rot);
}

function orthonormalize(m: number[]) {
  // Gram-Schmidt on the columns keeps rounding from slowly skewing the matrix.
  let ax = m[0]!, ay = m[3]!, az = m[6]!;
  let l = Math.hypot(ax, ay, az);
  ax /= l; ay /= l; az /= l;
  let bx = m[1]!, by = m[4]!, bz = m[7]!;
  const dp = ax * bx + ay * by + az * bz;
  bx -= dp * ax; by -= dp * ay; bz -= dp * az;
  l = Math.hypot(bx, by, bz);
  bx /= l; by /= l; bz /= l;
  m[0] = ax; m[3] = ay; m[6] = az;
  m[1] = bx; m[4] = by; m[7] = bz;
  m[2] = ay * bz - az * by;
  m[5] = az * bx - ax * bz;
  m[8] = ax * by - ay * bx;
}

/** Advance the marble by dt seconds on a board with this tilt. */
export function stepMarble(m: Marble, board: Board, tilt: Tilt, dt: number): void {
  m.bump = 0;
  if (dt <= 0) return;
  const sub = Math.max(1, Math.ceil(dt / 0.002));
  const h = dt / sub;
  const slope = tiltAngle(tilt);
  const ax = slopeAccel(tilt.x);
  const ay = slopeAccel(tilt.y);
  const bite = rollingDecel(slope);
  const x0 = m.x;
  const y0 = m.y;
  let path = 0;
  let pdx = 0;
  let pdy = 0;
  for (let i = 0; i < sub; i++) {
    let vx = m.vx;
    let vy = m.vy;
    const sp = Math.hypot(vx, vy);
    const push = Math.hypot(ax, ay);
    if (sp < 1e-6 && push <= bite) {
      // Static: the slope is too gentle to overcome rolling resistance.
      m.vx = 0;
      m.vy = 0;
      continue;
    }
    vx += ax * h;
    vy += ay * h;
    const sp2 = Math.hypot(vx, vy);
    if (sp2 > 0) {
      const slow = (bite + (5 / 7) * AIR_DRAG * sp2 * sp2) * h;
      const k = Math.max(0, sp2 - slow) / sp2;
      vx *= k;
      vy *= k;
    }
    m.vx = vx;
    m.vy = vy;
    const px = m.x;
    const py = m.y;
    m.x += vx * h;
    m.y += vy * h;

    // Rails.
    if (m.x < MARBLE_R) {
      m.x = MARBLE_R;
      bounce(m, 1, 0, WOOD_E);
    } else if (m.x > BOARD_W - MARBLE_R) {
      m.x = BOARD_W - MARBLE_R;
      bounce(m, -1, 0, WOOD_E);
    }
    if (m.y < MARBLE_R) {
      m.y = MARBLE_R;
      bounce(m, 0, 1, WOOD_E);
    } else if (m.y > BOARD_H - MARBLE_R) {
      m.y = BOARD_H - MARBLE_R;
      bounce(m, 0, -1, WOOD_E);
    }
    for (const p of board.posts) hitPost(m, p);
    for (const b of board.blocks) hitBlock(m, b);
    const sx = m.x - px;
    const sy = m.y - py;
    path += Math.hypot(sx, sy);
    pdx += sx;
    pdy += sy;
  }
  // Roll along the net direction for the distance actually travelled.
  const net = Math.hypot(pdx, pdy);
  if (path > 0) {
    const k = net > 1e-12 ? path / net : 0;
    rollBy(m.rot, (m.x - x0) * k, (m.y - y0) * k);
  }
}
