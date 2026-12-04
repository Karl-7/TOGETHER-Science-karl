/** Series housekeeping: unit conversion, windowing, explicit resampling, median filtering, quality. */
import { z } from 'zod';
import type { QualityFlag } from '@together/protocol';
import { diffs, median, usableSamples } from '../numeric.js';
import { checkSameDimension, convertDelta, convertValue } from '../unitCheck.js';
import {
  baseShape, ok, refuse,
  type GridFrames, type OperatorDef, type QualityCounts, type QualityReport, type Scalar, type Series,
} from '../types.js';

export function defineOp<P extends z.ZodTypeAny>(def: OperatorDef<P>): OperatorDef<P> {
  return def;
}

const sliceQuality = (q: QualityFlag[][] | undefined, idx: number[]) => (q ? idx.map((i) => q[i] ?? (['ok'] as QualityFlag[])) : undefined);

function withQuality(s: Series, quality: QualityFlag[][] | undefined): Series {
  const out: Series = { ...s };
  if (quality) out.quality = quality;
  else delete out.quality;
  return out;
}

export const unit_convert = defineOp({
  id: 'unit_convert',
  version: '1.0.0',
  label: 'Convert unit',
  description: 'Converts a series, scalar or grid to another unit of the same dimension. Invalid grid zones stay invalid.',
  inputs: [{ name: 'signal', shapes: ['series', 'scalar', 'grid-frames'], dimension: 'any', description: 'Value to convert' }],
  outputShape: 'series',
  params: z.object({ to: z.string().min(1) }),
  outputUnit: (_u, p) => p.to,
  run(inputs, p) {
    const x = inputs.signal as Series | Scalar | GridFrames;
    const from = x.unit;
    const check = checkSameDimension(from, p.to);
    if (!check.ok) return refuse(check.unknown ? 'UNKNOWN_UNIT' : 'UNIT_MISMATCH', `Cannot convert ${from} to ${p.to}: ${check.message}`);
    const c = (v: number) => convertValue(v, from, p.to);
    const shape = baseShape(x);
    if (shape === 'scalar') {
      const s = x as Scalar;
      const out: Scalar = { value: c(s.value), unit: p.to };
      if (s.uncertainty !== undefined) out.uncertainty = Math.abs(convertDelta(s.uncertainty, from, p.to));
      return ok(out);
    }
    if (shape === 'grid-frames') {
      const g = x as GridFrames;
      return ok({ t: [...g.t], unit: p.to, frames: g.frames.map((f) => ({ ...f, values: f.values.map((v) => (v === null ? null : c(v))) })) });
    }
    const s = x as Series;
    return ok({ ...s, t: [...s.t], v: s.v.map(c), unit: p.to });
  },
});

export const windowOp = defineOp({
  id: 'window',
  version: '1.0.0',
  label: 'Time window',
  description: 'Keeps samples with t0 <= t <= t1 (seconds). Nothing outside the window is used downstream.',
  inputs: [{ name: 'signal', shapes: ['series', 'grid-frames'], dimension: 'any', description: 'Series or grid frames' }],
  outputShape: 'series',
  params: z.object({ t0: z.number(), t1: z.number() }).refine((p) => p.t1 > p.t0, 't1 must be greater than t0'),
  outputUnit: (u) => u.signal ?? '1',
  run(inputs, p) {
    const x = inputs.signal as Series | GridFrames;
    const idx: number[] = [];
    x.t.forEach((t, i) => { if (t >= p.t0 && t <= p.t1) idx.push(i); });
    if (idx.length === 0) return refuse('INSUFFICIENT_DATA', `No samples between ${p.t0} s and ${p.t1} s.`);
    if (baseShape(x) === 'grid-frames') {
      const g = x as GridFrames;
      return ok({ t: idx.map((i) => g.t[i]!), frames: idx.map((i) => g.frames[i]!), unit: g.unit });
    }
    const s = x as Series;
    return ok(withQuality({ ...s, t: idx.map((i) => s.t[i]!), v: idx.map((i) => s.v[i]!) }, sliceQuality(s.quality, idx)));
  },
});

export const resample_uniform = defineOp({
  id: 'resample_uniform',
  version: '1.0.0',
  label: 'Resample (uniform)',
  description:
    'Linearly interpolates onto a uniform time base at rateHz. Never bridges gaps longer than maxGapS ' +
    '(default 3x the median sample interval): no output samples are made inside such gaps. Output is marked resampled.',
  inputs: [{ name: 'signal', shapes: ['series'], dimension: 'any', description: 'Series with strictly increasing t' }],
  outputShape: 'series',
  params: z.object({ rateHz: z.number().positive(), maxGapS: z.number().positive().optional() }),
  outputUnit: (u) => u.signal ?? '1',
  run(inputs, p) {
    const s = inputs.signal as Series;
    const { series: clean, excluded } = usableSamples(s);
    const { t, v } = clean;
    if (t.length < 2) return refuse('INSUFFICIENT_DATA', 'Resampling needs at least two finite samples.');
    for (let i = 1; i < t.length; i++) {
      if (!(t[i]! > t[i - 1]!)) return refuse('NON_MONOTONIC_TIME', `Time is not strictly increasing at sample ${i}; run quality_classify and remove duplicates first.`);
    }
    const maxGap = p.maxGapS ?? 3 * median(diffs(t));
    const dt = 1 / p.rateHz;
    const n = Math.floor((t[t.length - 1]! - t[0]!) / dt + 1e-9) + 1;
    if (n > 1_000_000) return refuse('BAD_PARAMS', `rateHz ${p.rateHz} would create ${n} samples.`);
    const outT: number[] = [];
    const outV: number[] = [];
    let j = 0;
    let skipped = 0;
    for (let k = 0; k < n; k++) {
      const tk = t[0]! + k * dt;
      while (j < t.length - 2 && t[j + 1]! < tk) j++;
      const t0 = t[j]!;
      const t1 = t[j + 1]!;
      if (t1 - t0 > maxGap) { skipped++; continue; }
      const f = (tk - t0) / (t1 - t0);
      outT.push(tk);
      outV.push(v[j]! + f * (v[j + 1]! - v[j]!));
    }
    const warnings = [`Resampled to ${p.rateHz} Hz by linear interpolation: output values lie between measured samples, they are not measurements themselves.`];
    if (skipped > 0) warnings.push(`${skipped} output time(s) fell inside gaps longer than ${maxGap.toPrecision(3)} s and were left out (not invented).`);
    if (excluded) warnings.push(`${excluded} non-finite or flagged sample(s) were not used; nothing is interpolated from them.`);
    return ok({ t: outT, v: outV, unit: s.unit, resampled: true }, warnings);
  },
});

export const moving_median = defineOp({
  id: 'moving_median',
  version: '1.0.0',
  label: 'Moving median',
  description: 'Centered running median over `size` samples (odd); the window shrinks at the ends. Non-finite and flagged (invalid/out-of-range/saturated) samples are ignored inside each window.',
  inputs: [{ name: 'signal', shapes: ['series'], dimension: 'any', description: 'Series to smooth' }],
  outputShape: 'series',
  params: z.object({ size: z.number().int().min(1).refine((n) => n % 2 === 1, 'size must be odd') }),
  outputUnit: (u) => u.signal ?? '1',
  run(inputs, p) {
    const s = inputs.signal as Series;
    const h = (p.size - 1) / 2;
    const bad = new Set(['invalid', 'out-of-range', 'saturated']);
    const usable = s.v.map((x, i) => Number.isFinite(x) && !(s.quality?.[i] ?? []).some((f) => bad.has(f)));
    const v = s.v.map((_, i) => {
      const w: number[] = [];
      for (let k = Math.max(0, i - h); k <= Math.min(s.v.length - 1, i + h); k++) if (usable[k]) w.push(s.v[k]!);
      return w.length ? median(w) : NaN;
    });
    return ok({ ...s, t: [...s.t], v }, [`Smoothed with a ${p.size}-sample moving median.`]);
  },
});

export const quality_classify = defineOp({
  id: 'quality_classify',
  version: '1.0.0',
  label: 'Classify data quality',
  description:
    'Flags gaps (interval > gapFactor x expected interval), stale runs (>= staleRepeats identical values), ' +
    'out-of-range values (outside range or equal to a sentinel), duplicate timestamps and clock regressions. ' +
    'Values are never changed; flags are added to existing ones.',
  inputs: [{ name: 'signal', shapes: ['series'], dimension: 'any', description: 'Raw series' }],
  outputShape: 'quality',
  params: z.object({
    expectedRateHz: z.number().positive().optional(),
    gapFactor: z.number().gt(1).default(3),
    staleRepeats: z.number().int().min(2).default(20),
    range: z.tuple([z.number(), z.number()]).optional(),
    sentinels: z.array(z.number()).default([]),
  }),
  outputUnit: (u) => u.signal ?? '1',
  run(inputs, p) {
    const s = inputs.signal as Series;
    const n = s.t.length;
    const flags: Set<QualityFlag>[] = s.t.map((_, i) => new Set((s.quality?.[i] ?? []).filter((f) => f !== 'ok')));
    const counts: QualityCounts = { samples: n, ok: 0, gaps: 0, stale: 0, outOfRange: 0, duplicates: 0, clockRegressions: 0, nonFinite: 0 };
    const positive = diffs(s.t).filter((d) => d > 0);
    const medDt = positive.length ? median(positive) : NaN;
    const expectedDt = p.expectedRateHz ? 1 / p.expectedRateHz : medDt;
    for (let i = 0; i < n; i++) {
      const v = s.v[i]!;
      if (!Number.isFinite(v) || !Number.isFinite(s.t[i]!)) { flags[i]!.add('invalid'); counts.nonFinite++; }
      else if (p.sentinels.includes(v) || (p.range && (v < p.range[0] || v > p.range[1]))) { flags[i]!.add('out-of-range'); counts.outOfRange++; }
      if (i === 0) continue;
      const dt = s.t[i]! - s.t[i - 1]!;
      if (dt === 0) { flags[i]!.add('duplicate'); counts.duplicates++; }
      else if (dt < 0) { flags[i]!.add('clock-regression'); counts.clockRegressions++; }
      else if (Number.isFinite(expectedDt) && dt > p.gapFactor * expectedDt) { flags[i]!.add('gap-before'); counts.gaps++; }
    }
    // Stale: a run of identical finite values at least staleRepeats long (all members flagged).
    let start = 0;
    for (let i = 1; i <= n; i++) {
      if (i < n && s.v[i] === s.v[start] && Number.isFinite(s.v[i]!)) continue;
      if (i - start >= p.staleRepeats) for (let k = start; k < i; k++) { flags[k]!.add('stale'); counts.stale++; }
      start = i;
    }
    const quality = flags.map((f) => (f.size ? [...f] : (['ok'] as QualityFlag[])));
    counts.ok = quality.filter((q) => q.length === 1 && q[0] === 'ok').length;
    const report: QualityReport = {
      kind: 'quality', t: [...s.t], v: [...s.v], unit: s.unit, quality, counts,
      observedRateHz: Number.isFinite(medDt) ? 1 / medDt : null,
    };
    if (s.resampled) report.resampled = true;
    const warnings: string[] = [];
    if (counts.duplicates) warnings.push(`${counts.duplicates} duplicate timestamp(s): durations from these samples are unreliable.`);
    if (counts.clockRegressions) warnings.push(`${counts.clockRegressions} clock regression(s): time went backwards.`);
    if (counts.gaps) warnings.push(`${counts.gaps} gap(s) longer than ${p.gapFactor}x the expected interval.`);
    return ok(report, warnings);
  },
});
