import { describe, expect, it } from 'vitest';
import { SPEED_TOP, dotCells, marbleFeedback } from './feedback';
import {
  BOARD,
  BOARD_H,
  BOARD_W,
  G,
  MARBLE_R,
  MAX_TILT,
  POST_E,
  ROLL_FRICTION,
  WOOD_E,
  rollBy,
  rollingDecel,
  slopeAccel,
  spawn,
  stepMarble,
  tiltAngle,
  tiltFrom,
  type Board,
  type Marble,
  type Tilt,
} from './model';

const open: Board = { start: { x: BOARD_W / 2, y: 0.05 }, posts: [], blocks: [] };

function run(b: Board, tilt: Tilt, secs: number, setup?: (m: Marble) => void) {
  const m = spawn(b);
  setup?.(m);
  for (let i = 0; i < secs * 120; i++) stepMarble(m, b, tilt, 1 / 120);
  return m;
}

describe('rolling on a slope', () => {
  it('accelerates at (5/7) g sin(angle) minus rolling resistance', () => {
    const tilt = tiltFrom(0.5, 0, 1);
    const angle = tiltAngle(tilt);
    const m = run(open, tilt, 0.25);
    const expected = slopeAccel(angle) - rollingDecel(angle);
    expect(m.vy / 0.25).toBeCloseTo(expected, 1);
    expect(Math.abs(m.vx)).toBeLessThan(1e-9);
  });

  it('a steeper tilt pulls harder and gets further in the same time', () => {
    expect(slopeAccel(0.3)).toBeGreaterThan(slopeAccel(0.1) * 2);
    const gentle = run(open, tiltFrom(0.25, 0, 1), 0.3);
    const steep = run(open, tiltFrom(1, 0, 1), 0.3);
    expect(steep.y - 0.05).toBeGreaterThan(3 * (gentle.y - 0.05));
  });

  it('rolls the way the board is low', () => {
    const m = run({ ...open, start: { x: 0.05, y: 0.3 } }, tiltFrom(0.6, 1, 0), 0.3);
    expect(m.x).toBeGreaterThan(0.1);
    expect(m.y).toBeCloseTo(0.3, 6);
  });

  it('stays put below the rolling resistance threshold and rolls to a stop on a level board', () => {
    const slight = Math.atan(ROLL_FRICTION * 0.5);
    const still = run(open, { x: 0, y: slight }, 2);
    expect(still.y).toBeCloseTo(0.05, 9);
    const m = run({ ...open, start: { x: 0.18, y: 0.1 } }, { x: 0, y: 0 }, 8, (k) => (k.vy = 0.3));
    expect(Math.hypot(m.vx, m.vy)).toBe(0);
    // v^2 / (2 a): a 0.3 m/s ball stops after about 0.54 m of rolling resistance alone (less with air drag).
    const stop = (0.3 * 0.3) / (2 * rollingDecel(0));
    expect(m.y - 0.1).toBeLessThanOrEqual(Math.min(stop, BOARD_H) + 1e-6);
  });

  it('the strongest tilt is 20 degrees, in any direction', () => {
    expect(tiltAngle(tiltFrom(1, 0, 1))).toBeCloseTo(MAX_TILT, 9);
    expect(tiltAngle(tiltFrom(1, 1, 1))).toBeCloseTo(MAX_TILT, 9);
    expect(tiltAngle(tiltFrom(0, 1, 1))).toBe(0);
  });
});

describe('bounces', () => {
  it('a rail returns at most its restitution of the impact speed', () => {
    const m = spawn({ ...open, start: { x: 0.18, y: 0.27 } });
    m.vx = 1.2;
    let before = 0;
    let after = 0;
    for (let i = 0; i < 120; i++) {
      const v = m.vx;
      stepMarble(m, open, { x: 0, y: 0 }, 1 / 120);
      if (v > 0 && m.vx < 0) {
        before = v;
        after = -m.vx;
        break;
      }
    }
    expect(before).toBeGreaterThan(1);
    expect(after).toBeLessThanOrEqual(WOOD_E * before + 1e-6);
    expect(after).toBeGreaterThan(0.3 * before);
  });

  it('rubber posts are livelier than wood', () => expect(POST_E).toBeGreaterThan(WOOD_E));

  it('never leaves the board or passes through a post or block under random hard tilting', () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const m = spawn(BOARD);
    let tilt = tiltFrom(1, 1, 1);
    for (let i = 0; i < 120 * 40; i++) {
      if (i % 50 === 0) tilt = tiltFrom(rand(), rand() * 2 - 1, rand() * 2 - 1);
      stepMarble(m, BOARD, tilt, 1 / 60);
      expect(m.x).toBeGreaterThanOrEqual(MARBLE_R - 1e-9);
      expect(m.x).toBeLessThanOrEqual(BOARD_W - MARBLE_R + 1e-9);
      expect(m.y).toBeGreaterThanOrEqual(MARBLE_R - 1e-9);
      expect(m.y).toBeLessThanOrEqual(BOARD_H - MARBLE_R + 1e-9);
      for (const p of BOARD.posts) expect(Math.hypot(m.x - p.x, m.y - p.y)).toBeGreaterThan(p.r + MARBLE_R - 1e-4);
      for (const b of BOARD.blocks) {
        const cx = Math.min(b.x + b.w, Math.max(b.x, m.x));
        const cy = Math.min(b.y + b.h, Math.max(b.y, m.y));
        expect(Math.hypot(m.x - cx, m.y - cy)).toBeGreaterThan(MARBLE_R - 1e-4);
      }
      expect(Math.hypot(m.vx, m.vy)).toBeLessThan(Math.sqrt(2 * G * BOARD_H) + 1);
    }
  });

  it('obstacles sit inside the board, clear of the start', () => {
    for (const p of BOARD.posts) {
      expect(p.x - p.r).toBeGreaterThan(2 * MARBLE_R);
      expect(p.x + p.r).toBeLessThan(BOARD_W - 2 * MARBLE_R);
      expect(Math.hypot(p.x - BOARD.start.x, p.y - BOARD.start.y)).toBeGreaterThan(p.r + 2 * MARBLE_R);
    }
    for (const b of BOARD.blocks) expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= BOARD_W && b.y + b.h <= BOARD_H).toBe(true);
  });
});

describe('rolling without slipping', () => {
  it('one circumference of travel turns the marble exactly once', () => {
    const m = spawn(open);
    const r0 = m.rot.slice();
    const steps = 200;
    for (let i = 0; i < steps; i++) rollBy(m.rot, (2 * Math.PI * MARBLE_R) / steps, 0);
    m.rot.forEach((v, i) => expect(v).toBeCloseTo(r0[i]!, 6));
  });

  it('a quarter circumference turns it a quarter turn, the way a rolling ball turns', () => {
    const rot = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    rollBy(rot, (Math.PI / 2) * MARBLE_R, 0);
    // The point facing the viewer (z = -1) rolls forward to face +x.
    const z = [0, 0, -1];
    const wx = rot[0]! * z[0]! + rot[1]! * z[1]! + rot[2]! * z[2]!;
    expect(wx).toBeCloseTo(1, 9);
  });

  it('the orientation stays a rotation through a long run', () => {
    const m = run(BOARD, tiltFrom(1, 0.4, 1), 10);
    const r = m.rot;
    const det = r[0]! * (r[4]! * r[8]! - r[5]! * r[7]!) - r[1]! * (r[3]! * r[8]! - r[5]! * r[6]!) + r[2]! * (r[3]! * r[7]! - r[4]! * r[6]!);
    expect(det).toBeCloseTo(1, 9);
  });
});

describe('board feedback', () => {
  const rest = { vx: 0, vy: 0, bump: 0, tiltDeg: 0 };
  const sum = (c: number[]) => c[0]! + c[1]! + c[2]!;
  it('lights the cell the marble is in and moves with it', () => {
    const nine = (x: number, y: number) => marbleFeedback({ ...rest, x, y }).lights as number[][];
    const top = nine(BOARD_W * 0.1, BOARD_H * 0.1);
    const bottom = nine(BOARD_W * 0.9, BOARD_H * 0.9);
    expect(top.map(sum).indexOf(Math.max(...top.map(sum)))).toBe(0);
    expect(bottom.map(sum).indexOf(Math.max(...bottom.map(sum)))).toBe(8);
    const mid = dotCells(BOARD_W / 2, BOARD_H / 2);
    expect(mid[4]).toBe(1);
  });
  it('is silent at rest, rises in pitch and heat with speed, and beeps on a wall hit', () => {
    const at = { x: 0.1, y: 0.2 };
    expect(marbleFeedback({ ...rest, ...at }).tone).toBeNull();
    const slow = marbleFeedback({ ...rest, ...at, vx: 0.1 });
    const fast = marbleFeedback({ ...rest, ...at, vx: SPEED_TOP });
    expect(fast.tone!.f).toBeGreaterThan(slow.tone!.f);
    expect((fast.screen!.color as number[])[0]).toBeGreaterThan((slow.screen!.color as number[])[0]!);
    expect(marbleFeedback({ ...rest, ...at, bump: 1 }).beep).toBeDefined();
    expect(marbleFeedback({ ...rest, ...at, bump: 0.1 }).beep).toBeUndefined();
    expect(fast.screen!.big.length).toBeLessThanOrEqual(10);
  });
});
