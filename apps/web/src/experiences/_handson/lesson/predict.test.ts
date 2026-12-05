import { describe, expect, it } from 'vitest';
import { describeDifference, makeTrial, parsePrediction, withUnit } from './predict';

describe('parsePrediction', () => {
  it('accepts numbers and refuses anything else', () => {
    expect(parsePrediction('250')).toBe(250);
    expect(parsePrediction(' -1.5 ')).toBe(-1.5);
    expect(parsePrediction('abc')).toBeNull();
    expect(parsePrediction('')).toBeNull();
    expect(parsePrediction('Infinity')).toBeNull();
  });
});

describe('makeTrial', () => {
  it('has no trial before a reading exists', () => {
    expect(makeTrial(1, 250, undefined)).toBeNull();
    expect(makeTrial(1, 250, Number.NaN)).toBeNull();
  });

  it('compares the reading with the prediction', () => {
    const t = makeTrial(2, 10, 12.5)!;
    expect(t).toEqual({ n: 2, predicted: 10, measured: 12.5, difference: 2.5, percent: 20 });
  });

  it('keeps a negative difference as a share of the size of the reading', () => {
    expect(makeTrial(1, 20, 10)!.percent).toBe(-100);
  });

  it('has no percentage when the measurement is zero, and no float noise', () => {
    expect(makeTrial(1, 3, 0)!.percent).toBeNull();
    expect(makeTrial(1, 0.1, 0.4)!.difference).toBe(0.3);
  });
});

describe('formatting', () => {
  it('writes values with their unit', () => {
    expect(withUnit(250, 'ms')).toBe('250 ms');
    expect(withUnit(250, '')).toBe('250');
    expect(withUnit(1.23456, 's', 2)).toBe('1.23 s');
  });

  it('signs the difference and adds the percentage', () => {
    expect(describeDifference(makeTrial(1, 10, 12.5)!, 's', 1)).toBe('+2.5 s (+20%)');
    expect(describeDifference(makeTrial(1, 20, 10)!, 's')).toBe('-10 s (-100%)');
    expect(describeDifference(makeTrial(1, 3, 0)!, '')).toBe('-3');
  });
});
