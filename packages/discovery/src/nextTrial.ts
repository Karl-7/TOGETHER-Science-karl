import type { DataPoint, Hypothesis } from './hypothesis.js';
import type { NoiseModel } from './noise.js';
import { fmt, quote, rankHypotheses, withUnit } from './rank.js';

/** Teacher-approved conditions: an explicit list, or an inclusive range with a step. */
export type CandidateSpec = number[] | { min: number; max: number; step: number };

export interface TrialOptions {
  candidates: CandidateSpec;
  /** Expected uncertainty of one new trial. Without it, the uncertainty is estimated from the data. */
  noiseModel?: NoiseModel;
  /** Symbol and unit of the condition for messages, e.g. "L" and "m". */
  symbol?: string;
  unit?: string;
  /** Unit of the measured quantity, e.g. "s". */
  yUnit?: string;
}

export type NextTrialVerdict =
  | 'informative'
  | 'cannot-distinguish'
  | 'unknown-uncertainty'
  | 'need-data'
  | 'need-more-hypotheses'
  | 'no-candidates';

export interface NextTrialResult {
  verdict: NextTrialVerdict;
  /** Suggested condition, always one of the candidates; null only when there is nothing to suggest. */
  condition: number | null;
  /** Ids of the two leading hypotheses being separated. */
  between: [string, string] | null;
  /** Predicted difference between the two leading hypotheses at the condition. */
  separation: number;
  /** Expected uncertainty of that difference (measurement and fitted-parameter uncertainty combined). */
  sigma: number;
  /** separation / sigma. Below 1 the equipment cannot tell the hypotheses apart there. */
  zScore: number;
  rationale: string;
  /** Score for every candidate, for plotting. */
  scores: { x: number; separation: number; z: number }[];
}

const MAX_CANDIDATES = 2000;

export function expandCandidates(spec: CandidateSpec): number[] {
  let xs: number[];
  if (Array.isArray(spec)) xs = spec;
  else {
    const { min, max, step } = spec;
    if (!(step > 0) || !(max >= min) || !Number.isFinite(min) || !Number.isFinite(max)) return [];
    const count = Math.min(Math.floor((max - min) / step + 1e-9) + 1, MAX_CANDIDATES);
    xs = Array.from({ length: count }, (_, i) => Number((min + i * step).toPrecision(12)));
  }
  return [...new Set(xs.filter((x) => Number.isFinite(x)))].sort((a, b) => a - b);
}

/**
 * Choose the allowed condition where the two leading hypotheses disagree most, relative to the expected
 * uncertainty of one new trial. The student decides whether to use it.
 */
export function nextTrial(hs: Hypothesis[], data: DataPoint[], opts: TrialOptions): NextTrialResult {
  const xs = expandCandidates(opts.candidates);
  const sym = opts.symbol ?? 'x';
  const at = (x: number) => `${sym} = ${withUnit(fmt(x), opts.unit)}`;
  const base = { between: null, separation: NaN, sigma: NaN, zScore: NaN, scores: [] };
  if (!xs.length) return { ...base, verdict: 'no-candidates', condition: null, rationale: 'No allowed conditions to choose from. Ask your teacher for the range you may use.' };
  if (hs.length < 2) return { ...base, verdict: 'need-more-hypotheses', condition: null, rationale: 'Write at least two competing hypotheses first; a trial is informative only if it could tell them apart.' };

  const { ranked, noise } = rankHypotheses(hs, data, opts.noiseModel);
  const fitted = ranked.filter((r) => r.fit.ok);
  if (fitted.length < 2) {
    const lo = xs[0]!;
    const hi = xs[xs.length - 1]!;
    const next = data.length === 0 ? lo : Math.abs(lo - data[0]!.x) >= Math.abs(hi - data[0]!.x) ? lo : hi;
    return {
      ...base, verdict: 'need-data', condition: next,
      rationale: data.length === 0
        ? `Start at one end of the allowed range (${at(lo)}), then the other (${at(hi)}).`
        : `A trial far from your first one (${at(next)}) helps most.`,
    };
  }

  const [a, b] = [fitted[0]!, fitted[1]!];
  const scores = xs.map((x) => {
    const ya = a.fit.predict(x);
    const yb = b.fit.predict(x);
    const separation = Math.abs(ya - yb);
    const meas = opts.noiseModel ? noise.at((ya + yb) / 2) : noise.typical;
    const pa = a.fit.predictSigma(x);
    const pb = b.fit.predictSigma(x);
    const sigma = Math.sqrt(meas * meas + (Number.isFinite(pa) ? pa * pa : 0) + (Number.isFinite(pb) ? pb * pb : 0));
    return { x, ya, yb, separation, sigma, z: separation / sigma };
  }).filter((s) => Number.isFinite(s.separation));
  if (!scores.length) return { ...base, verdict: 'no-candidates', condition: null, rationale: 'The leading hypotheses give no real value anywhere in the allowed range.' };

  const known = scores.every((s) => Number.isFinite(s.z));
  const key = (s: (typeof scores)[number]) => (known ? s.z : s.separation);
  const best = scores.reduce((m, s) => (key(s) > key(m) ? s : m));
  const between: [string, string] = [a.hypothesis.id, b.hypothesis.id];
  const yu = opts.yUnit;
  const preds = `${quote(a.hypothesis)} predicts ${withUnit(fmt(best.ya), yu)} and ${quote(b.hypothesis)} predicts ${withUnit(fmt(best.yb), yu)}`;
  const out = { between, separation: best.separation, sigma: best.sigma, zScore: best.z, scores: scores.map(({ x, separation, z }) => ({ x, separation, z })) };

  if (!known) {
    return {
      ...out, verdict: 'unknown-uncertainty', condition: best.x,
      rationale: `At ${at(best.x)}, ${preds}: the widest gap in the allowed range. Repeat a trial or state the equipment's uncertainty to judge it.`,
    };
  }
  if (best.z < 1) {
    return {
      ...out, verdict: 'cannot-distinguish', condition: best.x,
      rationale: `Even at ${at(best.x)}, ${preds}: only ${fmt(best.z, 2)}× the expected uncertainty (${withUnit(fmt(best.sigma, 2), yu)}), so they cannot be told apart. A wider range or a more precise measurement would help.`,
    };
  }
  return {
    ...out, verdict: 'informative', condition: best.x,
    rationale: `At ${at(best.x)}, ${preds}: about ${fmt(best.z, 2)}× the expected uncertainty (${withUnit(fmt(best.sigma, 2), yu)}), the widest gap in the allowed range.`,
  };
}
