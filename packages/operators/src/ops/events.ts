/** Summaries and event detection: robust_summary, summary_stat, threshold_events, zero_crossings, peak_detect, period_estimate. */
import { z } from 'zod';
import { defineOp } from './basic.js';
import { excludedWarning, MAD_TO_SD, mad, mean, median, sd, usableSamples } from '../numeric.js';
import { ok, refuse, type EventMark, type Events, type PeriodEstimate, type Scalar, type Series, type Summary } from '../types.js';

export const robust_summary = defineOp({
  id: 'robust_summary',
  version: '1.0.0',
  label: 'Robust summary',
  description: 'Median, MAD (unscaled), mean, sd (n-1), n, min and max of the usable samples.',
  inputs: [{ name: 'signal', shapes: ['series'], dimension: 'any', description: 'Series to summarise' }],
  outputShape: 'summary',
  params: z.object({}).default({}),
  outputUnit: (u) => u.signal ?? '1',
  run(inputs) {
    const { series, excluded } = usableSamples(inputs.signal as Series);
    const v = series.v;
    const warnings = excludedWarning(excluded);
    if (v.length === 0) return refuse('INSUFFICIENT_DATA', 'No usable samples to summarise.', warnings);
    if (v.length < 2) warnings.push('Only one usable sample: sd is undefined.');
    const out: Summary = {
      kind: 'summary', unit: series.unit, n: v.length, median: median(v), mad: mad(v),
      mean: mean(v), sd: sd(v), min: Math.min(...v), max: Math.max(...v),
    };
    return ok(out, warnings);
  },
});

const SummaryStat = z.enum(['mean', 'median', 'sd', 'mad', 'n', 'min', 'max']);

export const summary_stat = defineOp({
  id: 'summary_stat',
  version: '1.0.0',
  label: 'Summary statistic',
  description:
    'One named statistic of a robust summary as a single value, so it can be collected per trial (for example the ' +
    'mean error of each trial for trial_aggregate). The mean carries its standard error sd/sqrt(n); the other ' +
    'statistics carry no uncertainty. n is a count (unit 1).',
  inputs: [{ name: 'summary', shapes: ['summary'], dimension: 'any', description: 'Output of robust_summary' }],
  outputShape: 'scalar',
  params: z.object({ stat: SummaryStat }),
  outputUnit: (u, p) => (p.stat === 'n' ? '1' : u.summary ?? '1'),
  run(inputs, p) {
    const s = inputs.summary as Summary;
    const value = s[p.stat];
    if (!Number.isFinite(value)) {
      return refuse('INSUFFICIENT_DATA', `The ${p.stat} is undefined for this summary (${s.n} usable sample${s.n === 1 ? '' : 's'}).`);
    }
    const out: Scalar = { value, unit: p.stat === 'n' ? '1' : s.unit };
    if (p.stat === 'mean' && s.n >= 2 && Number.isFinite(s.sd)) out.uncertainty = s.sd / Math.sqrt(s.n);
    return ok(out);
  },
});

/**
 * Schmitt-trigger crossings of `level` with a dead band of +/- hysteresis/2. Each crossing time is
 * linearly interpolated between the two samples that straddle `level` itself.
 */
export function crossings(s: Series, level: number, hysteresis: number, direction: 'rising' | 'falling' | 'both'): EventMark[] {
  const hi = level + hysteresis / 2;
  const lo = level - hysteresis / 2;
  const out: EventMark[] = [];
  let state: 'above' | 'below' | null = null;
  for (let i = 0; i < s.v.length; i++) {
    const v = s.v[i]!;
    const next: 'above' | 'below' | null = v > hi ? 'above' : v < lo ? 'below' : state;
    if (state !== null && next !== state) {
      const dir = next === 'above' ? 'rising' : 'falling';
      // Walk back to the sample pair that straddles the level.
      let j = i - 1;
      while (j > 0 && (dir === 'rising' ? s.v[j]! >= level : s.v[j]! <= level)) j--;
      const a = s.v[j]!;
      const b = s.v[j + 1]!;
      const f = b === a ? 0 : (level - a) / (b - a);
      const t = s.t[j]! + Math.min(1, Math.max(0, f)) * (s.t[j + 1]! - s.t[j]!);
      if (direction === 'both' || direction === dir) out.push({ t, direction: dir });
    }
    state = next;
  }
  return out;
}

const Direction = z.enum(['rising', 'falling', 'both']).default('both');

export const threshold_events = defineOp({
  id: 'threshold_events',
  version: '1.0.0',
  label: 'Threshold events',
  description: 'Times where the signal crosses `level` (input unit), with optional hysteresis to reject noise chatter.',
  inputs: [{ name: 'signal', shapes: ['series'], dimension: 'any', description: 'Series' }],
  outputShape: 'events',
  params: z.object({ level: z.number(), hysteresis: z.number().min(0).default(0), direction: Direction }),
  outputUnit: () => 's',
  run(inputs, p) {
    const { series, excluded } = usableSamples(inputs.signal as Series);
    const warnings = excludedWarning(excluded);
    if (series.v.length < 2) return refuse('INSUFFICIENT_DATA', 'Need at least two usable samples.', warnings);
    const events = crossings(series, p.level, p.hysteresis, p.direction);
    if (events.length === 0) warnings.push(`The signal never crossed ${p.level} ${series.unit}.`);
    const out: Events = { kind: 'events', unit: 's', valueUnit: series.unit, events, level: p.level };
    return ok(out, warnings);
  },
});

export const zero_crossings = defineOp({
  id: 'zero_crossings',
  version: '1.0.0',
  label: 'Baseline crossings',
  description:
    'Crossings of a robust baseline (median of the signal, or a stated level). Default hysteresis is ' +
    '0.5 x the robust spread (1.4826 x MAD), which rejects noise much smaller than the oscillation.',
  inputs: [{ name: 'signal', shapes: ['series'], dimension: 'any', description: 'Oscillating series' }],
  outputShape: 'events',
  params: z.object({
    baseline: z.union([z.literal('median'), z.number()]).default('median'),
    hysteresis: z.union([z.literal('auto'), z.number().min(0)]).default('auto'),
    direction: Direction,
  }),
  outputUnit: () => 's',
  run(inputs, p) {
    const { series, excluded } = usableSamples(inputs.signal as Series);
    const warnings = excludedWarning(excluded);
    if (series.v.length < 3) return refuse('INSUFFICIENT_DATA', 'Need at least three usable samples.', warnings);
    const level = p.baseline === 'median' ? median(series.v) : p.baseline;
    const spread = MAD_TO_SD * mad(series.v);
    const hyst = p.hysteresis === 'auto' ? 0.5 * spread : p.hysteresis;
    if (spread === 0) warnings.push('The signal has no spread around its baseline: no oscillation to detect.');
    const events = crossings(series, level, hyst, p.direction);
    return ok({ kind: 'events', unit: 's', valueUnit: series.unit, events, level } satisfies Events, warnings);
  },
});

/** Prominence of the peak at index i (scipy-style): height above the higher of the two flanking minima. */
function prominence(v: number[], i: number): number {
  const h = v[i]!;
  let leftMin = h;
  for (let k = i - 1; k >= 0 && v[k]! <= h; k--) leftMin = Math.min(leftMin, v[k]!);
  let rightMin = h;
  for (let k = i + 1; k < v.length && v[k]! <= h; k++) rightMin = Math.min(rightMin, v[k]!);
  return h - Math.max(leftMin, rightMin);
}

export const peak_detect = defineOp({
  id: 'peak_detect',
  version: '1.0.0',
  label: 'Peak detection',
  description:
    'Local maxima (or minima) with prominence >= minProminence (input unit; default 1.4826 x MAD) and at least ' +
    'minSeparationS seconds apart; when two peaks are closer, the taller one is kept.',
  inputs: [{ name: 'signal', shapes: ['series'], dimension: 'any', description: 'Series' }],
  outputShape: 'events',
  params: z.object({
    minProminence: z.number().min(0).optional(),
    minSeparationS: z.number().min(0).default(0),
    polarity: z.enum(['max', 'min']).default('max'),
  }),
  outputUnit: () => 's',
  run(inputs, p) {
    const { series, excluded } = usableSamples(inputs.signal as Series);
    const warnings = excludedWarning(excluded);
    if (series.v.length < 3) return refuse('INSUFFICIENT_DATA', 'Need at least three usable samples.', warnings);
    const sign = p.polarity === 'max' ? 1 : -1;
    const v = series.v.map((x) => sign * x);
    const minProm = p.minProminence ?? MAD_TO_SD * mad(series.v);
    const candidates: { i: number; prom: number }[] = [];
    for (let i = 1; i < v.length - 1; i++) {
      if (!(v[i]! > v[i - 1]!)) continue;
      // Plateau: take its first sample if the plateau ends with a descent.
      let k = i;
      while (k < v.length - 1 && v[k + 1] === v[i]) k++;
      if (k < v.length - 1 && v[k + 1]! < v[i]!) {
        const prom = prominence(v, i);
        if (prom >= minProm && prom > 0) candidates.push({ i, prom });
      }
      i = k;
    }
    candidates.sort((a, b) => v[b.i]! - v[a.i]!);
    const kept: { i: number; prom: number }[] = [];
    for (const c of candidates) {
      if (kept.every((k) => Math.abs(series.t[k.i]! - series.t[c.i]!) >= p.minSeparationS)) kept.push(c);
    }
    kept.sort((a, b) => a.i - b.i);
    const events: EventMark[] = kept.map((k) => ({ t: series.t[k.i]!, value: series.v[k.i]!, prominence: k.prom }));
    if (events.length === 0) warnings.push('No peaks met the prominence and separation rules.');
    return ok({ kind: 'events', unit: 's', valueUnit: series.unit, events } satisfies Events, warnings);
  },
});

export const period_estimate = defineOp({
  id: 'period_estimate',
  version: '1.0.0',
  label: 'Period from cycles',
  description:
    'Mean period over whole cycles of crossing or peak events, with standard error from the cycle-to-cycle spread ' +
    '(sd / sqrt(cycles)). Refuses with fewer than minCycles (>= 3) cycles. By default uses same-direction ' +
    'crossings (one event per cycle); set eventsPerCycle to 2 when every crossing is used.',
  inputs: [{ name: 'events', shapes: ['events'], dimension: 'any', description: 'Events from zero_crossings, threshold_events or peak_detect' }],
  outputShape: 'period',
  params: z.object({
    select: z.enum(['auto', 'rising', 'falling', 'all']).default('auto'),
    eventsPerCycle: z.number().int().min(1).default(1),
    minCycles: z.number().int().min(3).default(3),
  }),
  outputUnit: () => 's',
  run(inputs, p) {
    const ev = (inputs.events as Events).events;
    let chosen = ev;
    let select = p.select;
    if (select === 'auto') {
      const rising = ev.filter((e) => e.direction === 'rising').length;
      const falling = ev.filter((e) => e.direction === 'falling').length;
      select = rising + falling === 0 ? 'all' : rising >= falling ? 'rising' : 'falling';
    }
    if (select !== 'all') chosen = ev.filter((e) => e.direction === select);
    const t = chosen.map((e) => e.t).sort((a, b) => a - b);
    const m = p.eventsPerCycle;
    const cycles = Math.max(0, Math.floor((t.length - 1) / m));
    if (cycles < p.minCycles) {
      return refuse('TOO_FEW_CYCLES', `Only ${cycles} complete cycle(s) found (${t.length} ${select} event(s)); at least ${p.minCycles} are needed for a period with an uncertainty. Record for longer or check the detection settings.`);
    }
    const periods: number[] = [];
    for (let j = 0; j < cycles; j++) periods.push(t[(j + 1) * m]! - t[j * m]!);
    const meanP = mean(periods);
    const sdP = sd(periods);
    const warnings: string[] = [];
    const medP = median(periods);
    const odd = periods.filter((x) => Math.abs(x - medP) > 0.25 * medP).length;
    if (odd > 0) warnings.push(`${odd} cycle(s) differ from the median period by more than 25%: an event may have been missed or doubled.`);
    const out: PeriodEstimate = {
      kind: 'period', value: meanP, unit: 's', uncertainty: sdP / Math.sqrt(cycles), cycles, sd: sdP, periods,
    };
    return ok(out, warnings);
  },
});
