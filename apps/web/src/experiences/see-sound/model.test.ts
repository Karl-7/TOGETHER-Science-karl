import { describe, expect, it } from 'vitest';
import {
  DB_FLOOR,
  F_MAX,
  F_MIN,
  REEDS,
  TONE_FLOOR,
  pitchColour,
  soundScreen,
  soundTone,
  spectrumLights,
  wavelengthCm,
  SOUND_CUE_LEVEL,
  amplitudeFor,
  cueDone,
  cueLabel,
  cyclesOnScreen,
  dbFrom,
  hzFrom,
  isClap,
  layoutFor,
  noteName,
  reedResponse,
  specHz,
  specX,
  spectrumDb,
  waveAt,
} from './model';

describe('pitch and level', () => {
  it('maps normalized pitch onto 100 to 1000 Hz, log spaced', () => {
    expect(hzFrom(0)).toBeCloseTo(F_MIN, 6);
    expect(hzFrom(1)).toBeCloseTo(F_MAX, 6);
    expect(hzFrom(0.5)).toBeCloseTo(Math.sqrt(F_MIN * F_MAX), 6);
    expect(hzFrom(2)).toBeCloseTo(F_MAX, 6);
  });
  it('reports level in dB relative to full scale with a floor', () => {
    expect(dbFrom(1)).toBeCloseTo(0, 6);
    expect(dbFrom(0.1)).toBeCloseTo(-20, 6);
    expect(dbFrom(0)).toBe(DB_FLOOR);
    expect(dbFrom(0.0001)).toBe(DB_FLOOR);
  });
  it('louder makes a taller trace, clamped to 0..1', () => {
    expect(amplitudeFor(0.2)).toBeLessThan(amplitudeFor(0.8));
    expect(amplitudeFor(-1)).toBe(0);
    expect(amplitudeFor(4)).toBe(1);
  });
  it('names notes from A4 = 440 Hz', () => {
    expect(noteName(440)).toBe('A4');
    expect(noteName(261.63)).toBe('C4');
    expect(noteName(110)).toBe('A2');
    expect(noteName(0)).toBe('');
  });
});

describe('scope trace', () => {
  it('starts at a rising zero and peaks at the given amplitude', () => {
    expect(waveAt(0, 200, 1)).toBeCloseTo(0, 9);
    let peak = 0;
    for (let i = 0; i < 2000; i++) peak = Math.max(peak, Math.abs(waveAt(i / 200000, 200, 0.6)));
    expect(peak).toBeLessThanOrEqual(0.6 + 1e-9);
    expect(peak).toBeGreaterThan(0.45);
  });
  it('repeats once per period', () => {
    const hz = 330;
    for (const t of [0.0003, 0.0011, 0.0024]) expect(waveAt(t + 1 / hz, hz, 1)).toBeCloseTo(waveAt(t, hz, 1), 6);
  });
  it('a higher pitch fits more cycles on screen', () => {
    expect(cyclesOnScreen(1000, 10)).toBeCloseTo(20, 6);
    expect(cyclesOnScreen(100, 10)).toBeCloseTo(2, 6);
  });
  it('detects a sudden jump as a clap, with a cooldown', () => {
    expect(isClap(0.05, 0.7, 1)).toBe(true);
    expect(isClap(0.5, 0.6, 1)).toBe(false);
    expect(isClap(0.05, 0.7, 0.1)).toBe(false);
  });
});

describe('spectrum', () => {
  it('maps the axis both ways', () => {
    for (const f of [63, 440, 2000]) expect(specHz(specX(f))).toBeCloseTo(f, 6);
  });
  it('peaks at the fundamental, with weaker harmonics', () => {
    const at = (f: number) => spectrumDb(f, 220, 0.5);
    expect(at(220)).toBeCloseTo(dbFrom(0.5), 6);
    expect(at(440)).toBeLessThan(at(220));
    expect(at(440)).toBeGreaterThan(at(330));
    expect(at(300)).toBeLessThan(at(220) - 10);
  });
  it('sits on the noise floor when silent', () => {
    expect(spectrumDb(500, 500, 0)).toBe(DB_FLOOR);
  });
});

describe('tuned reeds', () => {
  it('are a third of an octave apart from 110 to 880 Hz', () => {
    expect(REEDS[0]).toBeCloseTo(110, 6);
    expect(REEDS[REEDS.length - 1]).toBeCloseTo(880, 6);
    for (let i = 1; i < REEDS.length; i++) expect(REEDS[i]! / REEDS[i - 1]!).toBeCloseTo(2 ** (1 / 3), 6);
  });
  it('answer fully only at their own frequency', () => {
    expect(reedResponse(440, 440)).toBeCloseTo(1, 6);
    expect(reedResponse(440 * 2 ** (1 / 3), 440)).toBeLessThan(0.2);
    expect(reedResponse(220, 440)).toBeLessThan(0.12);
  });
  it('the reed nearest the pitch moves most', () => {
    const hz = 300;
    const r = REEDS.map((f0) => reedResponse(hz, f0));
    const best = r.indexOf(Math.max(...r));
    const nearest = REEDS.reduce((b, f, i) => (Math.abs(Math.log(f / hz)) < Math.abs(Math.log(REEDS[b]! / hz)) ? i : b), 0);
    expect(best).toBe(nearest);
  });
});

describe('layout', () => {
  it('keeps every panel on the stage at desk and phone sizes', () => {
    for (const [w, h] of [
      [1408, 800],
      [390, 740],
      [800, 500],
      [667, 330],
      [568, 300],
      [667, 272],
      [740, 252],
    ] as const) {
      const L = layoutFor(w, h, 64);
      for (const r of [L.scope, L.spec, L.reeds]) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(64);
        expect(r.x + r.w).toBeLessThanOrEqual(w);
        expect(r.y + r.h).toBeLessThanOrEqual(h);
        expect(r.h).toBeGreaterThan(40);
      }
      // The reed bank needs room for its clamp bar, reeds and labels.
      expect(L.reeds.h).toBeGreaterThanOrEqual(70);
    }
  });
});

describe('cue', () => {
  it('stays until the stage is touched or a sound is heard', () => {
    expect(cueDone(false, false, 0)).toBe(false);
    expect(cueDone(false, true, 0)).toBe(true);
    expect(cueDone(false, false, SOUND_CUE_LEVEL + 0.01)).toBe(true);
    expect(cueDone(false, false, SOUND_CUE_LEVEL)).toBe(false);
    expect(cueDone(true, false, 0)).toBe(true);
  });
  it('labels are short', () => {
    for (const src of ['kit', 'phone', 'touch'] as const) {
      const words = cueLabel(src).split(' ').length;
      expect(words).toBeGreaterThanOrEqual(2);
      expect(words).toBeLessThanOrEqual(5);
    }
  });
});

describe('board feedback', () => {
  it('the speaker plays the displayed pitch at the displayed loudness, silent when flat', () => {
    expect(soundTone(440.4, 0.6)).toEqual({ f: 440, vol: 0.6 });
    expect(soundTone(440, TONE_FLOOR / 2)).toBeNull();
  });

  it('wavelength is speed over frequency: 343 Hz is 1 m, higher notes are shorter', () => {
    expect(wavelengthCm(343)).toBeCloseTo(100, 6);
    expect(wavelengthCm(1000)).toBeLessThan(wavelengthCm(100));
  });

  it('spectrum lights: louder lights more cells, nothing lit when silent, bar one is lit first', () => {
    const lit = (l: number[][]) => l.filter((c) => c.some((v) => v > 10)).length;
    expect(lit(spectrumLights(300, 0))).toBe(0);
    expect(lit(spectrumLights(300, 0.3))).toBeLessThan(lit(spectrumLights(300, 1)));
    const quiet = spectrumLights(300, 0.3);
    // bottom row (indices 6..8): the fundamental's column is brighter than the third harmonic's
    expect(quiet[6]!.reduce((a, b) => a + b)).toBeGreaterThan(quiet[8]!.reduce((a, b) => a + b));
  });

  it('pitch colour runs from warm to cool and the screen text fits the board', () => {
    const lo = pitchColour(F_MIN);
    const hi = pitchColour(F_MAX);
    expect(lo[0]).toBeGreaterThan(lo[2]);
    expect(hi[2]).toBeGreaterThan(hi[1]);
    for (const hz of [F_MIN, 440, F_MAX]) {
      const s = soundScreen(hz, 0.5);
      expect(s.title.length).toBeLessThanOrEqual(20);
      expect(s.big.length).toBeLessThanOrEqual(10);
      expect(s.note.length).toBeLessThanOrEqual(20);
    }
    expect(soundScreen(100, 1).note).toBe('wave 3.43 m');
    expect(soundScreen(440, 1).note).toBe('wave 78 cm');
  });
});
