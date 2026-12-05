import { describe, expect, it } from 'vitest';
import {
  attracts,
  axialForce,
  dipoleField,
  fieldAt,
  fieldLines,
  gapFromDistance,
  GAP_MAX,
  gapMm,
  pairLayout,
  polesOf,
  polesOfPair,
  relativeForce,
  relativeMidField,
  stepSnap,
  traceLine,
} from './model';
import { PULL_COLOR, PUSH_COLOR, magnetsFeedback, strengthOf } from './feedback';

describe('dipoleField', () => {
  it('points along the moment on the axis and against it on the equator', () => {
    const onAxis = dipoleField(2, 0, 1, 0);
    expect(onAxis.x).toBeGreaterThan(0);
    expect(Math.abs(onAxis.y)).toBeLessThan(1e-9);
    const equator = dipoleField(0, 2, 1, 0);
    expect(equator.x).toBeLessThan(0);
  });

  it('falls off as 1 over distance cubed', () => {
    const a = Math.hypot(dipoleField(1, 0, 1, 0).x, dipoleField(1, 0, 1, 0).y);
    const b = Math.hypot(dipoleField(2, 0, 1, 0).x, dipoleField(2, 0, 1, 0).y);
    expect(a / b).toBeCloseTo(8, 3);
  });
});

describe('bar magnet field', () => {
  const m = { cx: 0, cy: 0, angle: 0 };
  const poles = polesOf(m);

  it('leaves the north pole and enters the south pole', () => {
    expect(poles[0].q).toBe(1);
    expect(fieldAt(poles, 1, 0).x).toBeGreaterThan(0);
    expect(fieldAt(poles, -1, 0).x).toBeGreaterThan(0);
    expect(fieldAt(poles, 0, 1).x).toBeLessThan(0);
  });

  it('matches a point dipole far away', () => {
    const d = 12;
    const bar = fieldAt(poles, d, 0);
    const sep = poles[0].x - poles[1].x;
    const dip = dipoleField(d, 0, sep, 0);
    expect(bar.x / dip.x).toBeCloseTo(1, 1);
  });

  it('weakens with distance', () => {
    const near = Math.hypot(fieldAt(poles, 1, 0).x, fieldAt(poles, 1, 0).y);
    const far = Math.hypot(fieldAt(poles, 3, 0).x, fieldAt(poles, 3, 0).y);
    expect(far).toBeLessThan(near / 5);
  });
});

describe('pair', () => {
  it('attracts when unlike poles face and repels when flipped', () => {
    const [a, b] = pairLayout(0.5, 0);
    expect(attracts(0)).toBe(true);
    expect(axialForce(a, b)).toBeLessThan(0);
    const [a2, b2] = pairLayout(0.5, 1);
    expect(attracts(1)).toBe(false);
    expect(axialForce(a2, b2)).toBeGreaterThan(0);
  });

  it('pulls harder when closer', () => {
    const near = Math.abs(axialForce(...pairLayout(0.3, 0)));
    const far = Math.abs(axialForce(...pairLayout(1.5, 0)));
    expect(near).toBeGreaterThan(far * 4);
  });

  it('maps sensor distance to gap', () => {
    expect(gapFromDistance(30)).toBe(0);
    expect(gapFromDistance(400)).toBeGreaterThan(gapFromDistance(200));
    expect(gapFromDistance(5)).toBe(0);
  });
});

describe('field lines', () => {
  const o = { bx: 5, by: 3 };

  it('join across the gap when attracting', () => {
    const [a, b] = pairLayout(0.8, 0);
    const lines = fieldLines(a, b, 16, o);
    const crossing = lines.filter((l) => {
      const p = l.pts;
      return p[0]! < 0 && p[p.length - 2]! > 0 && l.closed;
    });
    expect(crossing.length).toBeGreaterThan(2);
  });

  it('push apart when repelling: no line crosses the middle', () => {
    const [a, b] = pairLayout(0.8, 1);
    const lines = fieldLines(a, b, 16, o);
    for (const l of lines) {
      const p = l.pts;
      const startsLeft = p[0]! < 0;
      for (let i = 0; i < p.length; i += 2) {
        if (startsLeft) expect(p[i]!).toBeLessThan(0.05);
        else expect(p[i]!).toBeGreaterThan(-0.05);
      }
    }
  });

  it('a lone magnet line returns to its own south pole', () => {
    const poles = polesOf({ cx: 0, cy: 0, angle: 0 });
    const l = traceLine(poles, poles[0].x + 0.09 * Math.cos(2), poles[0].y + 0.09 * Math.sin(2),{ bx: 9, by: 9 });
    expect(l.closed).toBe(true);
  });

  it('snap has hysteresis', () => {
    let s = { snapped: false };
    s = stepSnap(s, 0.5, true);
    expect(s.snapped).toBe(false);
    s = stepSnap(s, 0.1, true);
    expect(s.snapped).toBe(true);
    s = stepSnap(s, 0.6, true);
    expect(s.snapped).toBe(true);
    s = stepSnap(s, 1.5, true);
    expect(s.snapped).toBe(false);
    s = stepSnap({ snapped: true }, 0, false);
    expect(s.snapped).toBe(false);
    expect(polesOfPair(...pairLayout(1, 0)).length).toBe(4);
  });
});

describe('readouts', () => {
  it('reports the gap in millimetres', () => {
    expect(gapMm(0)).toBe(0);
    expect(gapMm(0.5)).toBeCloseTo(30, 6);
    expect(gapMm(-1)).toBe(0);
  });

  it('force is 1 pull at the reference gap, pushes when flipped and fades with distance', () => {
    expect(relativeForce(0.1, 0)).toBeCloseTo(-1, 6);
    expect(relativeForce(0.5, 1)).toBeGreaterThan(0);
    expect(Math.abs(relativeForce(2, 0))).toBeLessThan(Math.abs(relativeForce(0.5, 0)) / 4);
  });

  it('the centre field is strong between unlike poles and cancels between like poles', () => {
    expect(relativeMidField(0.1, 0)).toBeCloseTo(1, 6);
    expect(relativeMidField(0.5, 0)).toBeGreaterThan(0.05);
    expect(relativeMidField(0.5, 1)).toBeLessThan(1e-6);
  });
});

describe('board feedback', () => {
  const base = { flip: 0, attract: true, snapped: false, clicked: false, flipped: false };
  const lit = (g: number, flip = 0) =>
    magnetsFeedback({ ...base, gap: g, flip, attract: flip < 0.5 }).lights!.reduce((n, c) => n + (c as number[])[0]! + (c as number[])[1]! + (c as number[])[2]!, 0);

  it('lights more of the grid as the gap closes, and strength runs 0..1', () => {
    expect(strengthOf(relativeForce(GAP_MAX, 0))).toBe(0);
    expect(strengthOf(relativeForce(0.02, 0))).toBeCloseTo(1, 5);
    expect(lit(0.1)).toBeGreaterThan(lit(1));
    expect(lit(1)).toBeGreaterThan(lit(GAP_MAX));
  });
  it('is blue for a pull and red for a push, and the button light shows the same colour', () => {
    const pull = magnetsFeedback({ ...base, gap: 0.3 });
    const push = magnetsFeedback({ ...base, gap: 0.3, flip: 1, attract: false });
    expect(pull.buttons![0]).toEqual(PULL_COLOR);
    expect(push.buttons![0]).toEqual(PUSH_COLOR);
    expect((pull.lights as number[][])[4]![2]).toBeGreaterThan((pull.lights as number[][])[4]![0]!);
    expect((push.lights as number[][])[4]![0]).toBeGreaterThan((push.lights as number[][])[4]![2]!);
  });
  it('beeps on the click, buzzes with force only while free, and shows gap and force on the screen', () => {
    expect(magnetsFeedback({ ...base, gap: 0.1, clicked: true }).beep).toBeDefined();
    expect(magnetsFeedback({ ...base, gap: 0.3 }).beep).toBeUndefined();
    expect(magnetsFeedback({ ...base, gap: 0.1, snapped: true }).buzz).toBe(0);
    expect(magnetsFeedback({ ...base, gap: 0.2, flip: 1, attract: false }).buzz!).toBeGreaterThan(magnetsFeedback({ ...base, gap: 1.5, flip: 1, attract: false }).buzz!);
    expect(magnetsFeedback({ ...base, gap: 0.5 }).screen!.big).toBe('30 mm');
  });
});
