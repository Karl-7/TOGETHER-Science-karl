// Roll the marble: a ball on a tilting board. Real acceleration (5/7 g sin(angle) for a rolling ball), rolling
// friction, bouncy walls, holes that swallow it and a gold cup that catches a ball that arrives gently.
// Board units: x right, y down, the board is BOARD_W by BOARD_H. The marble's radius is MARBLE_R.

export const BOARD_W = 8;
export const BOARD_H = 12;
export const MARBLE_R = 0.3;
/** Gravity in board units per second squared. */
export const G = 38;
/** Steepest tilt the board takes (radians), about 22 degrees. */
export const MAX_TILT = (22 * Math.PI) / 180;
/** Rolling resistance as a fraction of the weight. */
export const ROLL_FRICTION = 0.03;
export const RESTITUTION = 0.42;
/** A ball faster than this skips over the cup instead of dropping in. */
export const CUP_MAX_SPEED = 7;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface Wall {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Spot {
  x: number;
  y: number;
  r: number;
}
export interface Level {
  start: { x: number; y: number };
  cup: Spot;
  walls: Wall[];
  holes: Spot[];
}

export const LEVELS: Level[] = [
  {
    start: { x: 1.4, y: 1.5 },
    cup: { x: 1.6, y: 10.4, r: 0.62 },
    walls: [
      { x: 0, y: 4.2, w: 5.4, h: 0.34 },
      { x: 2.6, y: 7.6, w: 5.4, h: 0.34 },
    ],
    holes: [{ x: 6.5, y: 6.0, r: 0.52 }],
  },
  {
    start: { x: 6.5, y: 1.4 },
    cup: { x: 6.3, y: 10.6, r: 0.62 },
    walls: [
      { x: 2.4, y: 3.1, w: 5.6, h: 0.34 },
      { x: 0, y: 6.0, w: 5.4, h: 0.34 },
      { x: 3.3, y: 8.4, w: 0.34, h: 3.6 },
    ],
    holes: [
      { x: 1.2, y: 4.6, r: 0.52 },
      { x: 4.5, y: 7.4, r: 0.52 },
      { x: 5.2, y: 9.6, r: 0.52 },
    ],
  },
  {
    start: { x: 1.3, y: 1.3 },
    cup: { x: 6.5, y: 10.7, r: 0.62 },
    walls: [
      { x: 2.2, y: 0, w: 0.34, h: 2.8 },
      { x: 0, y: 3.9, w: 5.6, h: 0.34 },
      { x: 2.4, y: 6.4, w: 5.6, h: 0.34 },
      { x: 4.9, y: 8.7, w: 0.34, h: 3.3 },
      { x: 1.2, y: 8.7, w: 3.0, h: 0.34 },
    ],
    holes: [
      { x: 6.4, y: 3.0, r: 0.52 },
      { x: 3.4, y: 5.2, r: 0.52 },
      { x: 1.0, y: 6.6, r: 0.52 },
      { x: 6.6, y: 8.4, r: 0.52 },
      { x: 3.6, y: 10.6, r: 0.52 },
    ],
  },
];

export type Phase = 'roll' | 'fall' | 'cup';

export interface Marble {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Rolling angle (radians) for the swirl on the ball. */
  roll: number;
  phase: Phase;
  /** Seconds in the current phase (fall and cup animations). */
  t: number;
  /** Where it went in (fall/cup), for the animation. */
  into: { x: number; y: number };
  /** Hardest wall hit this step, for sound-like feedback in the picture. */
  bump: number;
}

export const spawn = (l: Level): Marble => ({ x: l.start.x, y: l.start.y, vx: 0, vy: 0, roll: 0, phase: 'roll', t: 0, into: { x: 0, y: 0 }, bump: 0 });

/** Tilt in the board plane: the angle (radians) the board is lifted along each axis. +x means the right side is
 * low, +y means the bottom is low, so the ball rolls that way. */
export interface Tilt {
  x: number;
  y: number;
}

/** Acceleration of a rolling solid ball down a slope: (5/7) g sin(angle). Steeper tilt, harder pull. */
export function slopeAccel(angle: number): number {
  return (5 / 7) * G * Math.sin(angle);
}

/** A 0..1 tilt strength and a direction to a board tilt. */
export function tiltFrom(strength: number, dirX: number, dirY: number): Tilt {
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-6) return { x: 0, y: 0 };
  const a = clamp(strength, 0, 1) * MAX_TILT;
  return { x: Math.asin(Math.sin(a) * (dirX / len)), y: Math.asin(Math.sin(a) * (dirY / len)) };
}

function collideRect(m: Marble, w: Wall): void {
  const cx = clamp(m.x, w.x, w.x + w.w);
  const cy = clamp(m.y, w.y, w.y + w.h);
  let dx = m.x - cx;
  let dy = m.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= MARBLE_R * MARBLE_R) return;
  let nx: number;
  let ny: number;
  let pen: number;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    nx = dx / d;
    ny = dy / d;
    pen = MARBLE_R - d;
  } else {
    // Centre inside the wall: leave by the nearest face.
    const l = m.x - w.x;
    const r = w.x + w.w - m.x;
    const t = m.y - w.y;
    const b = w.y + w.h - m.y;
    const mn = Math.min(l, r, t, b);
    nx = mn === l ? -1 : mn === r ? 1 : 0;
    ny = mn === t ? -1 : mn === b ? 1 : 0;
    if (nx === 0 && ny === 0) ny = 1;
    pen = mn + MARBLE_R;
    dx = 0;
    dy = 0;
  }
  m.x += nx * pen;
  m.y += ny * pen;
  const vn = m.vx * nx + m.vy * ny;
  if (vn < 0) {
    const e = -vn > 1 ? RESTITUTION : 0;
    m.vx -= (1 + e) * vn * nx;
    m.vy -= (1 + e) * vn * ny;
    // Scrape: a little friction along the wall.
    m.vx *= 0.995;
    m.vy *= 0.995;
    m.bump = Math.max(m.bump, -vn);
  }
}

export interface StepResult {
  /** The ball just fell in a hole. */
  fell: boolean;
  /** The ball just dropped into the cup. */
  scored: boolean;
}

/** Advance one frame. The tilt is in the board's own frame. */
export function stepMarble(m: Marble, level: Level, tilt: Tilt, dt: number): StepResult {
  const res: StepResult = { fell: false, scored: false };
  m.bump = 0;
  if (m.phase !== 'roll') {
    m.t += dt;
    return res;
  }
  const sub = Math.max(1, Math.ceil(dt / 0.004));
  const h = dt / sub;
  for (let i = 0; i < sub; i++) {
    const ax = slopeAccel(tilt.x);
    const ay = slopeAccel(tilt.y);
    m.vx += ax * h;
    m.vy += ay * h;
    // Rolling friction opposes the motion with a constant bite and a little air drag.
    const sp = Math.hypot(m.vx, m.vy);
    if (sp > 0) {
      const slope = Math.hypot(tilt.x, tilt.y);
      const bite = ROLL_FRICTION * G * Math.cos(slope) * h;
      const k = Math.max(0, sp - bite) / sp;
      m.vx *= k * (1 - 0.06 * h);
      m.vy *= k * (1 - 0.06 * h);
    }
    // The ball must start rolling against friction: below the threshold slope it stays put.
    m.x += m.vx * h;
    m.y += m.vy * h;
    m.roll += (Math.hypot(m.vx, m.vy) * h) / MARBLE_R;

    // The frame around the board.
    if (m.x < MARBLE_R) {
      m.x = MARBLE_R;
      if (m.vx < 0) {
        m.bump = Math.max(m.bump, -m.vx);
        m.vx = -m.vx * (-m.vx > 1 ? RESTITUTION : 0);
      }
    } else if (m.x > BOARD_W - MARBLE_R) {
      m.x = BOARD_W - MARBLE_R;
      if (m.vx > 0) {
        m.bump = Math.max(m.bump, m.vx);
        m.vx = -m.vx * (m.vx > 1 ? RESTITUTION : 0);
      }
    }
    if (m.y < MARBLE_R) {
      m.y = MARBLE_R;
      if (m.vy < 0) {
        m.bump = Math.max(m.bump, -m.vy);
        m.vy = -m.vy * (-m.vy > 1 ? RESTITUTION : 0);
      }
    } else if (m.y > BOARD_H - MARBLE_R) {
      m.y = BOARD_H - MARBLE_R;
      if (m.vy > 0) {
        m.bump = Math.max(m.bump, m.vy);
        m.vy = -m.vy * (m.vy > 1 ? RESTITUTION : 0);
      }
    }
    for (const w of level.walls) collideRect(m, w);

    // Holes tug a ball that comes close and swallow it when its centre is over the opening.
    for (const hole of level.holes) {
      const dx = hole.x - m.x;
      const dy = hole.y - m.y;
      const d = Math.hypot(dx, dy);
      const reach = hole.r + MARBLE_R * 0.9;
      if (d < reach && d > 1e-6) {
        const pull = 14 * (1 - d / reach);
        m.vx += (dx / d) * pull * h;
        m.vy += (dy / d) * pull * h;
      }
      if (d < hole.r * 0.82) {
        m.phase = 'fall';
        m.t = 0;
        m.into = { x: hole.x, y: hole.y };
        res.fell = true;
        return res;
      }
    }
    const c = level.cup;
    const cd = Math.hypot(c.x - m.x, c.y - m.y);
    if (cd < c.r * 0.8 && Math.hypot(m.vx, m.vy) < CUP_MAX_SPEED) {
      m.phase = 'cup';
      m.t = 0;
      m.into = { x: c.x, y: c.y };
      res.scored = true;
      return res;
    }
    if (cd < c.r + MARBLE_R && cd > 1e-6) {
      const pull = 9 * (1 - cd / (c.r + MARBLE_R));
      m.vx += ((c.x - m.x) / cd) * pull * h;
      m.vy += ((c.y - m.y) / cd) * pull * h;
    }
  }
  return res;
}

/** Can a ball get from the start to the cup if it may roll anywhere that is not a wall or a hole? A level check. */
export function reachable(l: Level, cell = 0.2): boolean {
  const nx = Math.ceil(BOARD_W / cell);
  const ny = Math.ceil(BOARD_H / cell);
  const free = (ix: number, iy: number) => {
    const x = (ix + 0.5) * cell;
    const y = (iy + 0.5) * cell;
    if (x < MARBLE_R || y < MARBLE_R || x > BOARD_W - MARBLE_R || y > BOARD_H - MARBLE_R) return false;
    for (const w of l.walls) {
      const cx = clamp(x, w.x, w.x + w.w);
      const cy = clamp(y, w.y, w.y + w.h);
      if (Math.hypot(x - cx, y - cy) < MARBLE_R) return false;
    }
    for (const hl of l.holes) if (Math.hypot(x - hl.x, y - hl.y) < hl.r) return false;
    return true;
  };
  const sx = Math.floor(l.start.x / cell);
  const sy = Math.floor(l.start.y / cell);
  const seen = new Uint8Array(nx * ny);
  const q: number[] = [sx, sy];
  seen[sy * nx + sx] = 1;
  while (q.length) {
    const iy = q.pop()!;
    const ix = q.pop()!;
    const x = (ix + 0.5) * cell;
    const y = (iy + 0.5) * cell;
    if (Math.hypot(x - l.cup.x, y - l.cup.y) < l.cup.r * 0.6) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const jx = ix + dx;
      const jy = iy + dy;
      if (jx < 0 || jy < 0 || jx >= nx || jy >= ny || seen[jy * nx + jx] || !free(jx, jy)) continue;
      seen[jy * nx + jx] = 1;
      q.push(jx, jy);
    }
  }
  return false;
}

/** Waypoints for level 1 used by the looping card's self-driving board. */
export const DEMO_PATH: Array<[number, number]> = [
  [6.9, 2.6],
  [6.9, 5.0],
  [4.2, 5.4],
  [1.3, 6.4],
  [1.3, 9.6],
  [1.6, 10.4],
];

/** A steering rule for the demo: tip the board toward the next waypoint and brake near it. */
export function autopilot(m: Marble, wp: [number, number]): Tilt {
  const ux = (wp[0] - m.x) * 1.6 - m.vx * 1.1;
  const uy = (wp[1] - m.y) * 1.6 - m.vy * 1.1;
  const len = Math.hypot(ux, uy);
  return tiltFrom(Math.min(1, len / 5), ux, uy);
}
