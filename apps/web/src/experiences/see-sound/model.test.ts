import { describe, expect, it } from 'vitest';
import {
  BASE_Y,
  MAX_RISE,
  WAVE_SPEED,
  WaveHistory,
  allLit,
  SOUND_CUE_LEVEL,
  amplitudeFor,
  cueDone,
  cueLabel,
  frequencyFor,
  isClap,
  makeStars,
  stepStar,
  wavelengthFor,
} from './model';

describe('wave mapping', () => {
  it('higher pitch puts waves closer together', () => {
    expect(wavelengthFor(1)).toBeLessThan(wavelengthFor(0.5));
    expect(wavelengthFor(0.5)).toBeLessThan(wavelengthFor(0));
    expect(frequencyFor(1)).toBeGreaterThan(frequencyFor(0));
  });
  it('louder makes taller waves, clamped to 0..1', () => {
    expect(amplitudeFor(0.2)).toBeLessThan(amplitudeFor(0.8));
    expect(amplitudeFor(-1)).toBe(0);
    expect(amplitudeFor(4)).toBe(1);
  });
  it('detects a sudden jump as a clap, with a cooldown', () => {
    expect(isClap(0.05, 0.7, 1)).toBe(true);
    expect(isClap(0.5, 0.6, 1)).toBe(false);
    expect(isClap(0.05, 0.7, 0.1)).toBe(false);
  });
});

describe('travelling wave history', () => {
  it('shows an older sound farther from the source', () => {
    const h = new WaveHistory(4);
    h.push(1, 0.2, 2);
    h.push(1 / 60, 1, 2);
    expect(h.envelope(0)).toBeCloseTo(1, 1);
    expect(h.envelope(0.5)).toBeCloseTo(0.2, 1);
  });
  it('wavelength in space matches the mapping', () => {
    const pitch = 0.6;
    const h = new WaveHistory(4);
    const f = frequencyFor(pitch);
    h.push(3, 1, f);
    const d = wavelengthFor(pitch) / WAVE_SPEED; // one wavelength of travel time
    const a = h.height(0.2);
    const b = h.height(0.2 + d);
    expect(Math.abs(a - b)).toBeLessThan(0.08);
  });
});

describe('stars', () => {
  it('sit where a wave of the needed height has its crest', () => {
    for (const s of makeStars(5)) expect(s.y).toBeCloseTo(BASE_Y - s.need * MAX_RISE, 6);
  });
  it('charge only while reached, then fade', () => {
    let c = 0;
    for (let i = 0; i < 60; i++) c = stepStar(c, 0.9, 0.7, 0.02);
    expect(c).toBe(1);
    c = stepStar(c, 0.1, 0.7, 0.5);
    expect(c).toBeLessThan(1);
  });
  it('goal needs every star lit', () => {
    expect(allLit([1, 1, 1])).toBe(true);
    expect(allLit([1, 0.9, 1])).toBe(false);
    expect(allLit([])).toBe(false);
  });
});

describe('touch cue', () => {
  it('stays until the child touches the stage or makes a sound', () => {
    expect(cueDone(false, false, 0)).toBe(false);
    expect(cueDone(false, true, 0)).toBe(true);
    expect(cueDone(false, false, SOUND_CUE_LEVEL + 0.01)).toBe(true);
    expect(cueDone(false, false, SOUND_CUE_LEVEL)).toBe(false);
  });
  it('once done, stays done', () => {
    expect(cueDone(true, false, 0)).toBe(true);
  });
  it('labels are two to four words', () => {
    for (const src of ['kit', 'phone', 'touch'] as const) {
      const words = cueLabel(src).split(' ').length;
      expect(words).toBeGreaterThanOrEqual(2);
      expect(words).toBeLessThanOrEqual(4);
    }
    expect(cueLabel('touch')).toBe('Drag up');
  });
});
