import { describe, expect, it } from 'vitest';
import { LabelBoard, SLOT_COUNT, segmentHitsRect, type LabelSpot } from './labels';

const spot = (): LabelSpot => ({ slot: 0, x: 0, y: 0, step: 0, side: 0, cost: 0 });
const ball = { cx: 200, cy: 150, w: 20, h: 20 };
const TW = 40;
const TH = 14;
const GAP = 6;

function stage() {
  const b = new LabelBoard();
  b.begin(0, 0, 400, 300);
  return b;
}

describe('segmentHitsRect', () => {
  it('finds crossings, contained segments and misses', () => {
    expect(segmentHitsRect(0, 5, 20, 5, 5, 0, 10, 10)).toBe(true); // passes through
    expect(segmentHitsRect(6, 4, 8, 6, 5, 0, 10, 10)).toBe(true); // inside
    expect(segmentHitsRect(0, 20, 20, 20, 5, 0, 10, 10)).toBe(false); // below
    expect(segmentHitsRect(0, 0, 4, 10, 5, 0, 10, 10)).toBe(false); // beside
  });
});

describe('LabelBoard.place', () => {
  it('puts a label below its body when nothing is there', () => {
    const b = stage();
    const s = b.place(ball, TW, TH, GAP, false, -1, spot());
    expect(s.slot).toBe(0);
    expect(s.side).toBe(0);
    expect(s.y).toBeGreaterThan(ball.cy + ball.h / 2);
    expect(s.cost).toBe(0);
  });

  it('avoids a segment crossing its default spot', () => {
    const b = stage();
    // A velocity arrow running right under the ball, through where the label would go.
    const under = ball.cy + ball.h / 2 + GAP + TH / 2;
    b.addSegment(150, under, 260, under, 2);
    const s = b.place(ball, TW, TH, GAP, false, -1, spot());
    expect(s.side).not.toBe(0);
    expect(s.cost).toBe(0);
    const l = s.x - TW / 2;
    const t = s.y - TH / 2;
    expect(segmentHitsRect(150, under, 260, under, l - 2, t - 2, l + TW + 2, t + TH + 2)).toBe(false);
  });

  it('stays in the stage and off gauges and other labels', () => {
    const b = stage();
    b.addBox(170, 150, 230, 200, true); // a gauge below
    b.addBox(170, 100, 230, 140, true); // a label above
    const s = b.place(ball, TW, TH, GAP, false, -1, spot());
    expect(s.side === 2 || s.side === 3).toBe(true);
    expect(s.x - TW / 2).toBeGreaterThanOrEqual(0);
    expect(s.x + TW / 2).toBeLessThanOrEqual(400);
  });

  it('is stable across frames when unobstructed, even if a better spot frees up', () => {
    const b = stage();
    const under = ball.cy + ball.h / 2 + GAP + TH / 2;
    b.addSegment(150, under, 260, under, 2);
    const first = b.place(ball, TW, TH, GAP, false, -1, spot());
    let prev = first.slot;
    for (let f = 0; f < 120; f++) {
      b.begin(0, 0, 400, 300); // the arrow is gone now
      const moved = { ...ball, cx: ball.cx + Math.sin(f / 10) * 3 }; // the body drifts a little
      const s = b.place(moved, TW, TH, GAP, false, prev, spot());
      expect(s.slot).toBe(first.slot);
      prev = s.slot;
    }
  });

  it('moves only when its current spot becomes blocked', () => {
    const b = stage();
    let s = b.place(ball, TW, TH, GAP, false, -1, spot());
    expect(s.slot).toBe(0);
    const under = ball.cy + ball.h / 2 + GAP + TH / 2;
    b.begin(0, 0, 400, 300);
    b.addSegment(150, under, 260, under, 2);
    s = b.place(ball, TW, TH, GAP, false, s.slot, spot());
    expect(s.slot).not.toBe(0);
    expect(s.cost).toBe(0);
  });

  it('is deterministic and picks the least bad spot when all are blocked', () => {
    const run = () => {
      const b = stage();
      b.addBox(0, 0, 400, 300, false); // a backdrop body under everything
      return b.place(ball, TW, TH, GAP, false, -1, spot()).slot;
    };
    expect(run()).toBe(run());
    expect(run()).toBeGreaterThanOrEqual(0);
    expect(run()).toBeLessThan(SLOT_COUNT);
  });
});
