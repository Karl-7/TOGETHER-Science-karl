import { describe, expect, it } from 'vitest';
import {
  applyKnob,
  chromaticity,
  colourName,
  dialAngle,
  dominantWavelength,
  levelFromPointer,
  CHANNEL_BEEP_HZ,
  mixLights,
  mixScreen,
  pickerLights,
  mix,
  nextChannel,
  stageGeom,
  toHex,
  WHITE,
  type KnobState,
  type Rgb,
} from './model';

describe('additive mixing', () => {
  it('red + green is yellow, all three is white', () => {
    expect(mix([1, 1, 0])).toEqual([1, 1, 0]);
    expect(mix([1, 1, 1])).toEqual([1, 1, 1]);
    expect(mix([2, -1, 0.5])).toEqual([1, 0, 0.5]);
  });
  it('writes the mix as a hex code', () => {
    expect(toHex([1, 1, 0])).toBe('#FFFF00');
    expect(toHex([0, 0.5, 1])).toBe('#0080FF');
    expect(toHex([0, 0, 0])).toBe('#000000');
  });
  it('names the mix', () => {
    expect(colourName([1, 1, 0])).toBe('yellow');
    expect(colourName([0, 1, 1])).toBe('cyan');
    expect(colourName([1, 0, 1])).toBe('magenta');
    expect(colourName([1, 1, 1])).toBe('white');
    expect(colourName([0, 0, 0])).toBe('darkness');
  });
});

describe('dominant wavelength', () => {
  const nm = (c: Rgb) => {
    const w = dominantWavelength(c);
    return w.kind === 'spectral' || w.kind === 'purple' ? w.nm : NaN;
  };
  it('white light sits on the white point', () => {
    const xy = chromaticity([1, 1, 1])!;
    expect(xy[0]).toBeCloseTo(WHITE[0], 3);
    expect(xy[1]).toBeCloseTo(WHITE[1], 3);
    expect(dominantWavelength([1, 1, 1]).kind).toBe('white');
    expect(dominantWavelength([0.5, 0.5, 0.5]).kind).toBe('white');
    expect(dominantWavelength([0, 0, 0]).kind).toBe('none');
  });
  it('matches the known values for the display primaries and yellow', () => {
    expect(nm([1, 0, 0])).toBeGreaterThan(605);
    expect(nm([1, 0, 0])).toBeLessThan(616);
    expect(nm([0, 1, 0])).toBeGreaterThan(544);
    expect(nm([0, 1, 0])).toBeLessThan(554);
    expect(nm([0, 0, 1])).toBeGreaterThan(459);
    expect(nm([0, 0, 1])).toBeLessThan(470);
    expect(nm([1, 1, 0])).toBeGreaterThan(568);
    expect(nm([1, 1, 0])).toBeLessThan(576);
    expect(nm([0, 1, 1])).toBeGreaterThan(485);
    expect(nm([0, 1, 1])).toBeLessThan(496);
  });
  it('magenta has no single wavelength, only a green complement', () => {
    const w = dominantWavelength([1, 0, 1]);
    expect(w.kind).toBe('purple');
    expect(nm([1, 0, 1])).toBeGreaterThan(520);
    expect(nm([1, 0, 1])).toBeLessThan(570);
  });
  it('moves from red toward yellow as green is added', () => {
    expect(nm([1, 0.5, 0])).toBeGreaterThan(nm([1, 0, 0]) - 25);
    expect(nm([1, 0.5, 0])).toBeLessThan(nm([1, 0, 0]));
    expect(nm([1, 0.5, 0])).toBeGreaterThan(nm([1, 1, 0]));
  });
});

describe('one knob, three lights', () => {
  it('does not jump when the light changes, then follows the knob', () => {
    let st: KnobState = { selected: 0, anchor: null };
    let levels: Rgb = [0.8, 0, 0];
    st = nextChannel(st, 0.8);
    expect(st.selected).toBe(1);
    let r = applyKnob(st, levels, 0.81);
    expect(r.levels).toEqual(levels);
    r = applyKnob(r.state, levels, 0.4);
    expect(r.levels).toEqual([0.8, 0.4, 0]);
    levels = r.levels;
    r = applyKnob(r.state, levels, 0.45);
    expect(r.levels[1]).toBe(0.45);
  });
  it('cycles back to red', () => {
    let st: KnobState = { selected: 2, anchor: null };
    st = nextChannel(st, 0);
    expect(st.selected).toBe(0);
  });
});

describe('dials', () => {
  it('maps level to angle and back', () => {
    expect(dialAngle(0)).toBe(-135);
    expect(dialAngle(1)).toBe(135);
    expect(levelFromPointer(0, -1, 0)).toBeCloseTo(0.5, 6);
    expect(levelFromPointer(1, 0, 0)).toBeCloseTo(0.8333333, 5);
    expect(levelFromPointer(0, 1, 0.9)).toBe(1);
    expect(levelFromPointer(0, 1, 0.1)).toBe(0);
  });
});

describe('stage', () => {
  it('pools overlap around the ball and stay on the floor', () => {
    for (const [w, top, bottom] of [
      [1408, 92, 614],
      [390, 84, 574],
    ] as const) {
      const g = stageGeom(w, top, bottom);
      for (const [px, py] of g.pools) {
        expect(py).toBeGreaterThan(g.horizon);
        expect(py).toBeLessThan(bottom);
        expect(px - g.R).toBeGreaterThan(-g.R * 0.2);
        expect(px + g.R).toBeLessThan(w + g.R * 0.2);
        // every pool covers the ball, so its shadows show the other two colours
        const dx = (g.ball.x - px) / g.R;
        const dy = (g.ball.y - py) / (g.R * g.squash);
        expect(Math.hypot(dx, dy)).toBeLessThan(0.65);
      }
      for (const [, ly] of g.lamps) expect(ly).toBeGreaterThan(top);
    }
  });
});

describe('board feedback', () => {
  it('all nine lights show the mixed colour, bytes of the levels', () => {
    const l = mixLights([1, 0.5, 0]);
    expect(l).toHaveLength(9);
    expect(l.every((c) => c[0] === 255 && c[1] === 128 && c[2] === 0)).toBe(true);
    expect(mixLights([0, 0, 0])[0]).toEqual([0, 0, 0]);
  });

  it('the ring shows the picked lamp, brighter as it is turned up; the button shows the next lamp', () => {
    const lo = pickerLights([0, 0, 0], 1);
    const hi = pickerLights([0, 1, 0], 1);
    expect(hi.ring).toEqual([0, 255, 0]);
    expect(hi.ring[1]).toBeGreaterThan(lo.ring[1]);
    expect(lo.ring[0]).toBe(0);
    expect(hi.next[2]).toBeGreaterThan(0);
    expect(hi.next[1]).toBe(0);
    expect(pickerLights([0, 0, 0], 2).next[0]).toBeGreaterThan(0);
  });

  it('the screen names the lamp, shows the hex code and colour name, and fits', () => {
    const s = mixScreen([1, 1, 0], 0);
    expect(s.title).toBe('Red 100%');
    expect(s.big).toBe('#FFFF00');
    expect(s.note).toBe('yellow');
    expect(s.level).toBe(1);
    expect(s.big.length).toBeLessThanOrEqual(10);
    expect(CHANNEL_BEEP_HZ[0]).toBeLessThan(CHANNEL_BEEP_HZ[2]);
  });
});
