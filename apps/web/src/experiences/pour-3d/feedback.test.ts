import { describe, expect, it } from 'vitest';
import type { RGB } from '../_handson/board/useBoard';
import { DYE } from './dye';
import { fastestPour, flaskLights, pourFeedback, toSrgb } from './feedback';
import { BAND, CHEM, Q_DRIP } from './pourPhysics';
import type { PourTelemetry } from './pourScene';

const tel = (o: Partial<PourTelemetry>): PourTelemetry => ({
  q: 0, state: 'idle', tilt: 0, left: 34, poured: 0, shade: 'yellow', oxygen: 0, dye: [1, 0, 0], fill: 0.5, landed: 0, ...o,
});
const effects = (fb: ReturnType<typeof pourFeedback>) => (fb.sounds ?? []).map((s) => s.effect);

describe('pour-3d on the board', () => {
  it('drips for drops, pours for a stream, and bubbles only when the stream drags air in', () => {
    expect(effects(pourFeedback(tel({ q: Q_DRIP / 2, landed: 1 }), null))).toEqual(['drip']);
    expect(effects(pourFeedback(tel({ q: Q_DRIP / 2, landed: 0 }), null))).toEqual([]);
    const between = (Q_DRIP + CHEM.q0) / 2;
    expect(effects(pourFeedback(tel({ q: between }), null))).toEqual(['pour']);
    expect(effects(pourFeedback(tel({ q: BAND.green[0] }), null))).toEqual(['pour', 'bubble']);
  });

  it('pours and bubbles louder for a faster stream', () => {
    const slow = pourFeedback(tel({ q: BAND.red[0] }), null).sounds!;
    const fast = pourFeedback(tel({ q: fastestPour() }), null).sounds!;
    expect(fast[0]!.level!).toBeGreaterThan(slow[0]!.level!);
    expect(fast[1]!.level!).toBeGreaterThan(slow[1]!.level!);
    expect(fast[0]!.level).toBeCloseTo(1, 6);
  });

  it('is heard across the flows the lab asks for, not squeezed into the bottom of the scale', () => {
    // The whole vial tipped at once is far faster than any band the lab scores.
    expect(fastestPour()).toBeGreaterThan(BAND.green[1]);
    const level = (q: number) => pourFeedback(tel({ q }), null).sounds!.map((s) => s.level!);
    const [redPour, redAir] = level((BAND.red[0] + BAND.red[1]) / 2);
    const [greenPour, greenAir] = level((BAND.green[0] + BAND.green[1]) / 2);
    expect(redPour).toBeGreaterThan(0.25);
    expect(redAir).toBeGreaterThan(0.15);
    expect(greenPour).toBeGreaterThan(redPour!);
    expect(greenAir).toBeGreaterThan(redAir!);
  });

  it('lights the flask in the colour the dye shows', () => {
    for (const [shade, dye] of [['yellow', [1, 0, 0]], ['red', [0, 1, 0]], ['green', [0, 0, 1]]] as const) {
      const fb = pourFeedback(tel({ dye: [...dye], fill: 1 }), null);
      expect((fb.lights as RGB[])[4]).toEqual(toSrgb(DYE[shade]));
    }
  });

  it('fills the grid from the bottom row as high as the liquid stands', () => {
    const c: RGB = [200, 100, 0];
    const rows = (fill: number) => {
      const l = flaskLights(c, fill);
      return [l[0]!, l[3]!, l[6]!].map((x) => x[0]); // top, middle, bottom row
    };
    expect(rows(0)).toEqual([0, 0, 0]);
    expect(rows(1 / 3)).toEqual([0, 0, 200]);
    expect(rows(0.5)).toEqual([0, 100, 200]);
    expect(rows(1)).toEqual([200, 200, 200]);
  });

  it('shows the colour to aim for on the knob ring and its flow band on the screen', () => {
    const fb = pourFeedback(tel({}), 'red');
    expect(fb.ring).toEqual(toSrgb(DYE.red));
    expect(fb.screen?.note).toContain(`${BAND.red[0]}-${BAND.red[1]}`);
  });

  it('converts linear light with the sRGB transfer function', () => {
    expect(toSrgb([0, 1, 0.5])).toEqual([0, 255, 188]);
  });
});
