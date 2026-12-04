import { describe, expect, it } from 'vitest';
import { estimatePeriod, periodFromEvents, thresholdEvents, evalExpression, formatWithUncertainty, readDerived, sentence, simpleConvert, validPoints } from './analysis';
import type { Sample } from '@together/protocol';

const wave = (T: number, seconds: number, rate = 10) => {
  const t: number[] = [];
  const v: number[] = [];
  for (let i = 0; i < seconds * rate; i++) { t.push(i / rate); v.push(150 + 40 * Math.cos((2 * Math.PI * i) / rate / T)); }
  return { t, v };
};

describe('estimatePeriod', () => {
  it('recovers the period of a clean swing', () => {
    const { t, v } = wave(1.42, 12);
    const r = estimatePeriod(t, v);
    expect(r.ok).toBe(true);
    expect(r.value!).toBeCloseTo(1.42, 1);
    expect(r.cycles).toBeGreaterThanOrEqual(6);
  });
  it('is honest about a flat signal', () => {
    const r = estimatePeriod([0, 1, 2, 3, 4, 5, 6, 7, 8], [150, 150, 150, 150, 150, 150, 150, 150, 150]);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/No regular swing/);
  });
  it('refuses a single cycle', () => {
    const { t, v } = wave(2, 2.5);
    expect(estimatePeriod(t, v).ok).toBe(false);
  });
});

describe('helpers', () => {
  it('drops invalid samples instead of patching them', () => {
    const s = (value: number, quality: Sample['quality']): Sample => ({ stationId: 'x', channelId: 'c', t: 0, clockDomain: 'fixture', value, unit: 'mm', source: 'synthetic-fixture', quality });
    expect(validPoints([s(1, ['ok']), s(32767, ['out-of-range']), s(3, ['ok'])]).v).toEqual([1, 3]);
  });
  it('formats value and uncertainty to matching places', () => {
    expect(formatWithUncertainty(1.4234, 0.021, 's')).toBe('1.42 s ± 0.02');
    expect(formatWithUncertainty(1.4234, 0.014, 's')).toBe('1.423 s ± 0.014');
  });
  it('reads derived shapes into a sentence', () => {
    expect(sentence('Period', readDerived({ value: 1.42, uncertainty: 0.02, unit: 's', cycles: 8 }))).toBe('Period 1.42 s ± 0.02 (8 cycles)');
    expect(readDerived({ ok: false, reason: 'Too short' }).reason).toBe('Too short');
  });
  it('evaluates the pendulum model safely', () => {
    expect(evalExpression('2*pi*sqrt(L/g)', { L: 0.5, g: 9.81 })).toBeCloseTo(1.4185, 3);
    expect(evalExpression('-2^2', {})).toBe(-4);
    expect(() => evalExpression('alert(1)', {})).toThrow();
  });
  it('converts lengths', () => {
    expect(simpleConvert(500, 'mm', 'm')).toBeCloseTo(0.5);
    expect(simpleConvert(1, 'm', 'degC')).toBeUndefined();
  });
});

describe('pass timing', () => {
  it('finds bob passes and turns two passes into one period', () => {
    const t: number[] = [];
    const v: number[] = [];
    const T = 1.27;
    for (let i = 0; i < 200; i++) { const x = 75 * Math.cos((2 * Math.PI * i) / 10 / T); t.push(i / 10); v.push(Math.abs(x) < 30 ? 85 : 410); }
    const ev = thresholdEvents(t, v, 200, 'falling', 20);
    const r = periodFromEvents(ev, 2, 5);
    expect(r.ok).toBe(true);
    expect(r.value!).toBeCloseTo(T, 1);
    expect(periodFromEvents(ev.slice(0, 5), 2, 5).ok).toBe(false);
  });
});
