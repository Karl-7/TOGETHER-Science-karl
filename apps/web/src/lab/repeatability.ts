// Repeatability against a ruler, as the protocol defines it: per trial the mean and standard deviation of
// valid readings, per reference distance the bias (mean reading minus ruler distance) and the repeatability
// (mean of the trial standard deviations). Median and MAD are kept as a robust cross-check. Plain statements
// say what the data cannot yet support. Readings are never filled or smoothed.
import type { Sample } from '@together/protocol';

export const MIN_READINGS = 5;
export const MIN_DISTANCES_FOR_FIT = 3;

export interface RepeatTrialInput {
  id: string;
  index: number;
  /** Ruler distance in the reference unit, if entered. */
  reference: number | undefined;
  samples: Sample[];
  state: 'completed' | 'interrupted' | 'recording' | 'excluded';
}

export interface RepeatTrial {
  id: string;
  index: number;
  reference: number | undefined;
  n: number;
  invalid: number;
  mean: number | null;
  /** Standard deviation of the valid readings (needs MIN_READINGS or more). */
  sd: number | null;
  median: number | null;
  mad: number | null;
  /** Mean reading minus ruler distance. */
  bias: number | null;
  /** Observed sample rate in this trial (Hz), from the sample timestamps. */
  rateHz: number | null;
  issue?: string;
}

export interface DistanceGroup {
  reference: number;
  trials: RepeatTrial[];
  /** Mean of the usable trial means. */
  reading: number | null;
  /** Mean reading minus ruler distance. */
  bias: number | null;
  /** Mean of the within-trial standard deviations: how much repeated readings scatter. */
  repeatability: number | null;
  /** Standard deviation of trial means (needs two or more trials). */
  betweenTrials: number | null;
  /** Robust cross-check: mean of the trial medians, and the median of the within-trial MADs. */
  medianReading: number | null;
  mad: number | null;
  readings: number;
  invalid: number;
}

export interface RepeatSummary {
  trials: RepeatTrial[];
  groups: DistanceGroup[];
  fit: { slope: number; intercept: number; n: number } | null;
  /** Plain sentences: what the data cannot yet show and what to record next. */
  gaps: string[];
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function mad(xs: number[]): number | null {
  const m = median(xs);
  if (m === null) return null;
  return median(xs.map((x) => Math.abs(x - m)));
}

const avg = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function sd(xs: number[]): number | null {
  if (xs.length < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1));
}

const valid = (s: Sample) => typeof s.value === 'number' && Number.isFinite(s.value) && s.quality.every((q) => q === 'ok' || q === 'gap-before');

export function summariseTrial(t: RepeatTrialInput, toRef: (v: number, unit: string) => number | undefined = (v) => v): RepeatTrial {
  const values: number[] = [];
  let invalid = 0;
  for (const s of t.samples) {
    const v = valid(s) ? toRef(s.value as number, s.unit) : undefined;
    if (v === undefined) invalid++;
    else values.push(v);
  }
  const span = t.samples.length > 1 ? t.samples.at(-1)!.t - t.samples[0]!.t : 0;
  const rateHz = span > 0 ? (t.samples.length - 1) / span : null;
  const base = { id: t.id, index: t.index, reference: t.reference, n: values.length, invalid, rateHz };
  if (!values.length) {
    return { ...base, mean: null, sd: null, median: null, mad: null, bias: null, issue: t.samples.length ? 'No valid readings. The card may be out of range or outside the view.' : 'No readings arrived.' };
  }
  const mean = avg(values)!;
  const enough = values.length >= MIN_READINGS;
  return {
    ...base, mean, sd: enough ? sd(values) : null, median: median(values), mad: enough ? mad(values) : null,
    bias: t.reference !== undefined ? mean - t.reference : null,
    issue: values.length < MIN_READINGS ? `Only ${values.length} valid reading${values.length === 1 ? '' : 's'}; ${MIN_READINGS} or more are needed for a spread.` : undefined,
  };
}

function fitLine(xs: number[], ys: number[]) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i]! - mx) ** 2; sxy += (xs[i]! - mx) * (ys[i]! - my); }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, n };
}

export function summariseRepeatability(inputs: RepeatTrialInput[], unit = 'mm', toRef?: (v: number, unit: string) => number | undefined): RepeatSummary {
  const trials = inputs.filter((t) => t.state === 'completed' || t.state === 'interrupted').map((t) => summariseTrial(t, toRef));
  const byRef = new Map<number, RepeatTrial[]>();
  for (const t of trials) if (t.reference !== undefined) byRef.set(t.reference, [...(byRef.get(t.reference) ?? []), t]);
  const groups: DistanceGroup[] = [...byRef.entries()].sort((a, b) => a[0] - b[0]).map(([reference, ts]) => {
    const usable = ts.filter((t) => t.mean !== null);
    const means = usable.map((t) => t.mean!);
    const reading = avg(means);
    const sds = ts.flatMap((t) => (t.sd !== null ? [t.sd] : []));
    const mads = ts.flatMap((t) => (t.mad !== null ? [t.mad] : []));
    return {
      reference, trials: ts, reading, bias: reading !== null ? reading - reference : null,
      repeatability: avg(sds), betweenTrials: sd(means),
      medianReading: avg(usable.map((t) => t.median!)), mad: median(mads),
      readings: ts.reduce((a, t) => a + t.n, 0), invalid: ts.reduce((a, t) => a + t.invalid, 0),
    };
  });

  const gaps: string[] = [];
  const noRef = trials.filter((t) => t.reference === undefined).length;
  if (noRef) gaps.push(`${noRef} trial${noRef > 1 ? 's have' : ' has'} no ruler distance, so ${noRef > 1 ? 'their' : 'its'} bias cannot be found.`);
  const usableGroups = groups.filter((g) => g.reading !== null);
  if (!trials.length) gaps.push('Record a trial with the card still at a measured distance.');
  else if (usableGroups.length < 2) gaps.push('Record at least two different distances to see whether bias changes with distance.');
  const single = usableGroups.filter((g) => g.trials.filter((t) => t.mean !== null).length < 2).map((g) => g.reference);
  if (single.length && usableGroups.length) gaps.push(`Repeat ${single.map((r) => `${fmt(r)} ${unit}`).join(', ')} to see how much the result changes between trials.`);
  if (usableGroups.length >= 2 && usableGroups.length < MIN_DISTANCES_FOR_FIT) gaps.push(`A straight-line check of offset and scale needs ${MIN_DISTANCES_FOR_FIT} or more distances.`);
  const fit = usableGroups.length >= MIN_DISTANCES_FOR_FIT ? fitLine(usableGroups.map((g) => g.reference), usableGroups.map((g) => g.reading!)) : null;
  return { trials, groups, fit, gaps };
}

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
