/** Signal operators: derivative and fft. */
import { z } from 'zod';
import { defineOp } from './basic.js';
import { diffs, mean, median, ols, strictlyIncreasing, usableSamples } from '../numeric.js';
import { quotientUnit } from '../unitCheck.js';
import { ok, refuse, type Series, type Spectrum } from '../types.js';

/** Centered moving average over `size` samples (odd), shrinking at the ends. */
function movingAverage(v: number[], size: number): number[] {
  const h = (size - 1) / 2;
  return v.map((_, i) => {
    const lo = Math.max(0, i - h);
    const hi = Math.min(v.length - 1, i + h);
    let s = 0;
    for (let k = lo; k <= hi; k++) s += v[k]!;
    return s / (hi - lo + 1);
  });
}

/**
 * Three-point derivative on a possibly non-uniform grid. Interior points use the weighted central
 * difference, the ends use one-sided three-point formulas; all are exact for quadratics.
 */
export function derivative3(t: number[], v: number[]): number[] {
  const n = t.length;
  const d = new Array<number>(n);
  for (let i = 1; i < n - 1; i++) {
    const h1 = t[i]! - t[i - 1]!;
    const h2 = t[i + 1]! - t[i]!;
    d[i] = (-h2 / (h1 * (h1 + h2))) * v[i - 1]! + ((h2 - h1) / (h1 * h2)) * v[i]! + (h1 / (h2 * (h1 + h2))) * v[i + 1]!;
  }
  {
    const h1 = t[1]! - t[0]!;
    const h2 = t[2]! - t[1]!;
    d[0] = (-(2 * h1 + h2) / (h1 * (h1 + h2))) * v[0]! + ((h1 + h2) / (h1 * h2)) * v[1]! - (h1 / (h2 * (h1 + h2))) * v[2]!;
  }
  {
    const h1 = t[n - 2]! - t[n - 3]!;
    const h2 = t[n - 1]! - t[n - 2]!;
    d[n - 1] = (h2 / (h1 * (h1 + h2))) * v[n - 3]! - ((h1 + h2) / (h1 * h2)) * v[n - 2]! + ((2 * h2 + h1) / (h2 * (h1 + h2))) * v[n - 1]!;
  }
  return d;
}

export const derivative = defineOp({
  id: 'derivative',
  version: '1.0.0',
  label: 'Rate of change',
  description:
    'd(signal)/dt by three-point differences (central inside, one-sided at the ends). Optional centered moving ' +
    'average over smoothWindow samples first. Always warns that differentiation amplifies noise.',
  inputs: [{ name: 'signal', shapes: ['series'], dimension: 'any', description: 'Series with strictly increasing t' }],
  outputShape: 'series',
  params: z.object({ smoothWindow: z.number().int().min(1).refine((n) => n % 2 === 1, 'smoothWindow must be odd').default(1) }),
  outputUnit: (u) => quotientUnit(u.signal ?? '1', 's'),
  run(inputs, p) {
    const raw = inputs.signal as Series;
    const { series: s, excluded } = usableSamples(raw);
    const warnings = [
      'Derivatives amplify measurement noise: a small jitter between neighbouring samples becomes a large rate. ' +
        (p.smoothWindow > 1 ? `Smoothed over ${p.smoothWindow} samples first, which also blurs fast changes.` : 'Consider smoothWindow or fitting a model instead.'),
    ];
    if (excluded) warnings.push(`${excluded} non-finite or flagged sample(s) left out; rates bridge the gaps they leave.`);
    if (s.t.length < 3) return refuse('INSUFFICIENT_DATA', 'A derivative needs at least 3 usable samples.', warnings);
    if (!strictlyIncreasing(s.t)) return refuse('NON_MONOTONIC_TIME', 'Time must be strictly increasing (duplicates or clock regressions found); run quality_classify first.', warnings);
    const dts = diffs(s.t);
    const med = median(dts);
    const gaps = dts.filter((d) => d > 3 * med).length;
    if (gaps) warnings.push(`${gaps} gap(s) longer than 3x the median interval: rates across them are averages over the gap.`);
    const v = p.smoothWindow > 1 ? movingAverage(s.v, p.smoothWindow) : s.v;
    const out: Series = { t: [...s.t], v: derivative3(s.t, v), unit: quotientUnit(s.unit, 's') };
    if (s.quality) out.quality = s.quality;
    if (s.resampled) out.resampled = true;
    return ok(out, warnings);
  },
});

export const fft = defineOp({
  id: 'fft',
  version: '1.0.0',
  label: 'Frequency spectrum',
  description:
    'Single-sided amplitude spectrum (a sine of amplitude A peaks near A). Requires near-uniform sampling: refuses ' +
    'when any interval differs from the median by more than maxJitter (fraction). Removes the mean or a line first ' +
    'and applies a Hann window by default. Reports the Nyquist frequency.',
  inputs: [{ name: 'signal', shapes: ['series'], dimension: 'any', description: 'Uniformly sampled series' }],
  outputShape: 'spectrum',
  params: z.object({
    maxJitter: z.number().positive().max(0.5).default(0.05),
    detrend: z.enum(['none', 'mean', 'linear']).default('mean'),
    window: z.enum(['none', 'hann']).default('hann'),
  }),
  outputUnit: (u) => u.signal ?? '1',
  run(inputs, p) {
    const s = inputs.signal as Series;
    const n = s.v.length;
    if (n < 8) return refuse('INSUFFICIENT_DATA', `A spectrum needs at least 8 samples; got ${n}.`);
    if (n > 65536) return refuse('INSUFFICIENT_DATA', `Too many samples for this spectrum (${n} > 65536); window the series first.`);
    if (usableSamples(s).excluded > 0) return refuse('INVALID_SAMPLES', 'The series contains non-finite or flagged samples; a spectrum needs every sample to be valid. Window around them or use a clean stretch.');
    const dts = diffs(s.t);
    const dt = median(dts);
    if (!(dt > 0)) return refuse('NON_MONOTONIC_TIME', 'Time must be strictly increasing.');
    const jitter = Math.max(...dts.map((d) => Math.abs(d - dt))) / dt;
    if (jitter > p.maxJitter) {
      return refuse('NON_UNIFORM_SAMPLING', `Sample intervals vary by up to ${(jitter * 100).toFixed(1)}% of the median ${dt.toPrecision(3)} s (limit ${(p.maxJitter * 100).toFixed(1)}%). Use resample_uniform explicitly first.`);
    }
    const warnings: string[] = [];
    let x = [...s.v];
    if (p.detrend === 'mean') { const m = mean(x); x = x.map((v) => v - m); }
    else if (p.detrend === 'linear') { const f = ols(s.t, x); x = x.map((v, i) => v - (f.intercept + f.slope * s.t[i]!)); }
    const w = x.map((_, i) => (p.window === 'hann' ? 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)) : 1));
    const wsum = w.reduce((a, b) => a + b, 0);
    const xw = x.map((v, i) => v * w[i]!);
    // Plain DFT over the one-sided bins with a cosine/sine table: O(n²) but transparent.
    const cosT = Array.from({ length: n }, (_, k) => Math.cos((2 * Math.PI * k) / n));
    const sinT = Array.from({ length: n }, (_, k) => Math.sin((2 * Math.PI * k) / n));
    const half = Math.floor(n / 2);
    const f: number[] = [];
    const mag: number[] = [];
    for (let k = 0; k <= half; k++) {
      let re = 0;
      let im = 0;
      for (let j = 0, idx = 0; j < n; j++, idx = (idx + k) % n) { re += xw[j]! * cosT[idx]!; im -= xw[j]! * sinT[idx]!; }
      const scale = k === 0 || (n % 2 === 0 && k === half) ? 1 : 2;
      f.push(k / (n * dt));
      mag.push((scale * Math.hypot(re, im)) / wsum);
    }
    const nyquistHz = 1 / (2 * dt);
    let peak: Spectrum['peak'] = null;
    let best = 1;
    for (let k = 2; k < mag.length; k++) if (mag[k]! > mag[best]!) best = k;
    if (mag[best]! > 0) {
      // Parabolic interpolation between neighbouring bins refines the peak frequency.
      let delta = 0;
      if (best > 1 && best < mag.length - 1) {
        const a = mag[best - 1]!;
        const b = mag[best]!;
        const c = mag[best + 1]!;
        const den = a - 2 * b + c;
        if (den !== 0) delta = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den));
      }
      peak = { f: (best + delta) / (n * dt), magnitude: mag[best]! };
    }
    warnings.push(`Nyquist frequency is ${nyquistHz.toPrecision(3)} Hz: motion faster than this cannot be seen and folds back to a lower frequency.`);
    if (peak && peak.f > 0.8 * nyquistHz) warnings.push('The strongest peak is close to the Nyquist frequency: it may be an alias. Sample faster to check.');
    if (s.resampled) warnings.push('This spectrum was computed from resampled (interpolated) data, which damps high frequencies.');
    const resolutionHz = 1 / (n * dt);
    const out: Spectrum = { kind: 'spectrum', f, magnitude: mag, unit: s.unit, fUnit: 'Hz', peak, resolutionHz, nyquistHz };
    return ok(out, warnings);
  },
});
