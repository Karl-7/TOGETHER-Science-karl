import { describe, expect, it } from 'vitest';
import { DEMO_PATH, autopilot, BOARD_H, BOARD_W, LEVELS, MARBLE_R, MAX_TILT, ROLL_FRICTION, G, reachable, slopeAccel, spawn, stepMarble, tiltFrom, type Level } from './model';

const empty: Level = { start: { x: 4, y: 1 }, cup: { x: 1, y: 11, r: 0.6 }, walls: [], holes: [] };

function run(l: Level, tilt: { x: number; y: number }, secs: number, setup?: (m: ReturnType<typeof spawn>) => void) {
  const m = spawn(l);
  setup?.(m);
  for (let i = 0; i < secs * 120; i++) stepMarble(m, l, tilt, 1 / 120);
  return m;
}

describe('slope physics', () => {
  it('pulls harder on a steeper slope', () => {
    expect(slopeAccel(0.3)).toBeGreaterThan(slopeAccel(0.1) * 2);
    expect(slopeAccel(0)).toBe(0);
  });

  it('a steeper tilt gets the ball further in the same time', () => {
    const gentle = run(empty, tiltFrom(0.3, 0, 1), 1.2);
    const steep = run(empty, tiltFrom(1, 0, 1), 1.2);
    expect(steep.y).toBeGreaterThan(gentle.y + 1);
  });

  it('rolls the way the board is low', () => {
    const m = run(empty, tiltFrom(0.6, 1, 0), 0.8);
    expect(m.x).toBeGreaterThan(4.5);
    expect(Math.abs(m.y - 1)).toBeLessThan(0.01);
  });

  it('stays put on a nearly flat board (friction wins) and rolls to a stop', () => {
    const slight = Math.asin((ROLL_FRICTION * 0.5 * G) / ((5 / 7) * G));
    expect(run(empty, { x: 0, y: slight }, 2).y).toBeCloseTo(1, 3);
    const m = run(empty, { x: 0, y: 0 }, 6, (k) => (k.vy = 5));
    expect(Math.hypot(m.vx, m.vy)).toBeLessThan(1e-6);
  });

  it('keeps the ball on the board', () => {
    const m = run(empty, tiltFrom(1, 0.3, 1), 6);
    expect(m.x).toBeGreaterThanOrEqual(MARBLE_R - 1e-6);
    expect(m.x).toBeLessThanOrEqual(BOARD_W - MARBLE_R + 1e-6);
    expect(m.y).toBeLessThanOrEqual(BOARD_H - MARBLE_R + 1e-6);
  });
});

describe('walls, holes and the cup', () => {
  it('a wall stops the ball and never lets it through', () => {
    const l: Level = { ...empty, walls: [{ x: 0, y: 5, w: 8, h: 0.3 }] };
    const m = run(l, tiltFrom(1, 0, 1), 4);
    expect(m.y).toBeLessThanOrEqual(5 - MARBLE_R + 1e-3);
  });

  it('a hole swallows a ball rolling over its middle', () => {
    const l: Level = { ...empty, holes: [{ x: 4, y: 5, r: 0.5 }] };
    const m = run(l, tiltFrom(0.6, 0, 1), 4);
    expect(m.phase).toBe('fall');
  });

  it('a ball can roll past a hole beside it', () => {
    const l: Level = { ...empty, start: { x: 6, y: 1 }, holes: [{ x: 2, y: 5, r: 0.5 }] };
    const m = run(l, tiltFrom(0.6, 0, 1), 3);
    expect(m.phase).toBe('roll');
  });

  it('the cup catches a ball that arrives gently', () => {
    const l: Level = { ...empty, start: { x: 1, y: 8 }, cup: { x: 1, y: 11, r: 0.6 } };
    const m = spawn(l);
    let scored = false;
    for (let i = 0; i < 360; i++) scored = stepMarble(m, l, tiltFrom(0.25, 0, 1), 1 / 120).scored || scored;
    expect(scored).toBe(true);
    expect(m.phase).toBe('cup');
  });

  it('a ball moving too fast skips over the cup', () => {
    const l: Level = { ...empty, start: { x: 1, y: 10.9 }, cup: { x: 1, y: 11, r: 0.6 } };
    const m = spawn(l);
    m.y = 10;
    m.vy = 12;
    let scored = false;
    for (let i = 0; i < 6; i++) scored = stepMarble(m, l, { x: 0, y: 0 }, 1 / 120).scored || scored;
    expect(scored).toBe(false);
  });
});

describe('levels', () => {
  it('has three levels', () => expect(LEVELS).toHaveLength(3));

  it.each(LEVELS.map((l, i) => [i + 1, l] as const))('level %i is inside the board and can be finished', (_n, l) => {
    expect(l.start.x).toBeGreaterThan(MARBLE_R);
    expect(l.cup.y).toBeLessThan(BOARD_H);
    for (const w of l.walls) {
      expect(w.x).toBeGreaterThanOrEqual(0);
      expect(w.x + w.w).toBeLessThanOrEqual(BOARD_W);
      expect(w.y + w.h).toBeLessThanOrEqual(BOARD_H);
      // The ball starts clear of every wall and hole.
      expect(Math.hypot(l.start.x - Math.min(Math.max(l.start.x, w.x), w.x + w.w), l.start.y - Math.min(Math.max(l.start.y, w.y), w.y + w.h))).toBeGreaterThan(MARBLE_R);
    }
    for (const h of l.holes) expect(Math.hypot(h.x - l.start.x, h.y - l.start.y)).toBeGreaterThan(h.r + MARBLE_R * 2);
    expect(reachable(l)).toBe(true);
  });

  it('the strongest tilt is about 22 degrees', () => {
    const t = tiltFrom(1, 0, 1);
    expect(t.y).toBeCloseTo(MAX_TILT, 5);
    expect(tiltFrom(0, 1, 1)).toEqual({ x: 0, y: 0 });
  });
});

describe('demo autopilot', () => {
  it('steers level 1 into the cup without falling in a hole', () => {
    const l = LEVELS[0]!;
    const m = spawn(l);
    let wp = 0;
    let scored = false;
    for (let i = 0; i < 120 * 30 && !scored; i++) {
      const tgt = DEMO_PATH[wp]!;
      if (Math.hypot(tgt[0] - m.x, tgt[1] - m.y) < 0.5 && wp < DEMO_PATH.length - 1) wp++;
      scored = stepMarble(m, l, autopilot(m, tgt), 1 / 120).scored;
      expect(m.phase).not.toBe('fall');
    }
    expect(scored).toBe(true);
  });
});
