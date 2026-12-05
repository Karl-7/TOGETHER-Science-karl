import { describe, expect, it } from 'vitest';
import type { RGB } from '../_handson/board/useBoard';
import { HEARD_SWIRL, titrationFeedback, toSrgb, type TitrationFrame } from './feedback';
import { BURETTE_ML, phAfter, phenolphthaleinColour } from './titrationModel';

const tenth = { cBase: 0.1, cAcid: 0.1, vAcid: 25 };
const frame = (o: Partial<TitrationFrame>): TitrationFrame => ({
  reading: 0,
  flask: phenolphthaleinColour(1),
  cloud: 0,
  cloudPh: 13,
  landed: 0,
  swirl: 0,
  stage: 'acid',
  empty: false,
  ...o,
});
const effects = (f: Partial<TitrationFrame>) => (titrationFeedback(frame(f)).sounds ?? []).map((s) => s.effect);

describe('titration-3d on the board', () => {
  it('drips once for a drop that lands, and is quiet otherwise', () => {
    expect(effects({ landed: 1 })).toEqual(['drip']);
    expect(effects({ landed: 0 })).toEqual([]);
  });

  it('sloshes only for a swirl that mixes faster than the standing flask, louder for a harder swirl', () => {
    expect(effects({ swirl: HEARD_SWIRL / 2 })).toEqual([]);
    const soft = titrationFeedback(frame({ swirl: HEARD_SWIRL * 2 })).sounds!;
    const hard = titrationFeedback(frame({ swirl: 1 })).sounds!;
    expect(soft.map((s) => s.effect)).toEqual(['pour']);
    expect(hard[0]!.level!).toBeGreaterThan(soft[0]!.level!);
  });

  it('lights the flask in the mixed colour: white light through colourless acid, pink past the end point', () => {
    const acid = titrationFeedback(frame({})).lights as RGB[];
    expect(acid).toHaveLength(9);
    expect(acid[0]).toEqual([255, 255, 255]);
    const end = phenolphthaleinColour(phAfter(tenth, 25.05));
    const pink = titrationFeedback(frame({ flask: end, stage: 'end' })).lights as RGB[];
    expect(pink[0]).toEqual(toSrgb(end));
    expect(pink[0]![1]).toBeLessThan(pink[0]![0]); // green is taken out: pink
  });

  it('flashes the cloud pink in the middle light while it is unmixed', () => {
    const l = titrationFeedback(frame({ cloud: 1 })).lights as RGB[];
    expect(l[4]).toEqual(toSrgb(phenolphthaleinColour(13)));
    expect(l[0]).toEqual([255, 255, 255]);
    const half = titrationFeedback(frame({ cloud: 0.5 })).lights as RGB[];
    expect(half[4]![1]).toBeGreaterThan(l[4]![1]);
    expect(half[4]![1]).toBeLessThan(255);
  });

  it('shows the burette reading, the state and the volume on the screen', () => {
    const s = titrationFeedback(frame({ reading: 24.35, stage: 'mixing' })).screen!;
    expect(s.title).toBe('TITRATION');
    expect(s.big).toBe('24.35 mL');
    expect(s.big.length).toBeLessThanOrEqual(10);
    expect(s.note).toBe('swirl to mix');
    expect(s.level).toBeCloseTo(24.35 / BURETTE_ML, 10);
    expect(titrationFeedback(frame({ stage: 'acid' })).screen!.note).toBe('acid left');
    expect(titrationFeedback(frame({ stage: 'end' })).screen!.note).toBe('end point?');
    expect(titrationFeedback(frame({ stage: 'over' })).screen!.note).toBe('overshoot');
    expect(titrationFeedback(frame({ empty: true })).screen!.note).toBe('burette empty');
  });

  it('lights the knob ring pink only once the end point is reached', () => {
    expect(titrationFeedback(frame({ stage: 'acid' })).ring).toBeNull();
    expect(titrationFeedback(frame({ stage: 'mixing' })).ring).toBeNull();
    const end = phenolphthaleinColour(9.5);
    expect(titrationFeedback(frame({ flask: end, stage: 'end' })).ring).toEqual(toSrgb(end));
  });
});
