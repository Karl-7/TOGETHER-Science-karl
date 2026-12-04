import type { FitResult } from './fit.js';
import type { DataPoint, Hypothesis } from './hypothesis.js';
import { SIGMA_SOURCE_TEXT, type NoiseModel, type SigmaSource } from './noise.js';
import { nextTrial, type CandidateSpec, type NextTrialResult } from './nextTrial.js';
import { fmt, quote, rankHypotheses, withUnit } from './rank.js';

export interface CompareOptions {
  /** Allowed conditions for the "collect a trial at ..." suggestion. */
  candidates?: CandidateSpec;
  noiseModel?: NoiseModel;
  symbol?: string;
  unit?: string;
  yUnit?: string;
  /** AIC lead (equal to the chi-square lead for one-parameter hypotheses) needed to name a leader. Default 6. */
  threshold?: number;
  /** Distinct conditions needed before the shape of a relationship can be judged. Default 3. */
  minConditions?: number;
}

export type CompareVerdict = 'leader' | 'not-yet-distinguishable' | 'none-fit' | 'need-more-hypotheses';

export interface RankedHypothesis {
  hypothesis: Hypothesis;
  fit: FitResult;
  rank: number;
  /** AIC difference from the best (0 for the best). */
  deltaAic: number;
  /** Akaike weight: relative support among these hypotheses only, given these uncertainties. */
  weight: number;
  /** Points whose measured value lies within 2 uncertainties of this hypothesis. */
  within2Sigma: number;
  reasons: string[];
}

export interface Comparison {
  verdict: CompareVerdict;
  leaderId: string | null;
  ranking: RankedHypothesis[];
  /** One plain-language sentence for the student. */
  summary: string;
  caveats: string[];
  sigmaSource: SigmaSource;
  /** Suggested next trial when the hypotheses are not yet distinguishable and candidates were given. */
  suggestion?: NextTrialResult;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function strength(delta: number): string {
  if (delta < 2) return 'about as well as';
  if (delta < 6) return 'slightly less well than';
  if (delta < 10) return 'clearly less well than';
  return 'far less well than';
}

/**
 * Rank competing hypotheses on the same data and explain why. Names a leader only when the data can tell the
 * top two apart; otherwise says what to measure next.
 */
export function compareHypotheses(hs: Hypothesis[], data: DataPoint[], opts: CompareOptions = {}): Comparison {
  const threshold = opts.threshold ?? 6;
  const minConditions = opts.minConditions ?? 3;
  const sym = opts.symbol ?? 'x';
  const { ranked, noise } = rankHypotheses(hs, data, opts.noiseModel);
  const sd = noise.data;
  const conditions = new Set(data.map((d) => d.x)).size;
  const bestAic = ranked.find((r) => r.fit.ok)?.fit.aic ?? Infinity;
  const weights = ranked.map((r) => (r.fit.ok && Number.isFinite(bestAic) ? Math.exp(-(r.fit.aic - bestAic) / 2) : 0));
  const wsum = weights.reduce((a, b) => a + b, 0) || 1;
  const leaderLabel = ranked[0] ? quote(ranked[0].hypothesis) : '';

  const ranking: RankedHypothesis[] = ranked.map((r, i) => {
    const f = r.fit;
    const deltaAic = f.ok ? f.aic - bestAic : Infinity;
    const within = f.ok && f.normalized ? f.normalized.filter((z) => Math.abs(z) <= 2).length : 0;
    const reasons: string[] = [];
    if (!f.ok) reasons.push(f.error ?? 'Could not be fitted.');
    else {
      if (f.normalized) reasons.push(`Passes within 2 uncertainties of ${within} of ${plural(f.n, 'point')}.`);
      if (f.chi2 !== undefined && f.dof > 0) {
        const r2 = f.chi2 / f.dof;
        const verdict = r2 < 0.3 ? 'smaller than chance scatter would give; the uncertainties may be overestimated'
          : r2 <= 2 ? 'about what chance scatter gives'
            : r2 <= 4 ? 'somewhat larger than chance scatter'
              : 'much larger than chance scatter';
        reasons.push(`Misses add up to χ² = ${fmt(f.chi2, 2)} for ${plural(f.dof, 'degree')} of freedom: ${verdict}.`);
      }
      if (i > 0) reasons.push(`Fits ${strength(deltaAic)} ${leaderLabel} (ΔAIC = ${fmt(deltaAic, 2)}).`);
    }
    return { hypothesis: r.hypothesis, fit: f, rank: i + 1, deltaAic, weight: weights[i]! / wsum, within2Sigma: within, reasons };
  });

  const caveats: string[] = [`Uncertainty: ${SIGMA_SOURCE_TEXT[noise.source]}.`];
  if (noise.source === 'fit-scatter') caveats.push('That flatters the best curve, so the ranking is provisional.');
  if (data.length > 0 && data.length < 6) caveats.push(`With ${plural(data.length, 'measurement')}, ΔAIC is only a rough guide.`);
  caveats.push('A better fit supports a hypothesis within the measured range; it does not prove it.');

  const suggest = () => (opts.candidates ? nextTrial(hs, data, { candidates: opts.candidates, noiseModel: opts.noiseModel, symbol: sym, unit: opts.unit, yUnit: opts.yUnit }) : undefined);
  const notYet = (why: string): Comparison => {
    const suggestion = suggest();
    const where = suggestion?.condition != null && suggestion.verdict !== 'cannot-distinguish'
      ? `collect a trial at ${sym} ≈ ${withUnit(fmt(suggestion.condition), opts.unit)}`
      : suggestion?.verdict === 'cannot-distinguish'
        ? 'this equipment cannot separate them in the allowed range'
        : `collect trials at more, widely spread values of ${sym}`;
    return { verdict: 'not-yet-distinguishable', leaderId: null, ranking, summary: `Not yet distinguishable: ${where}. ${why}`, caveats, sigmaSource: noise.source, suggestion };
  };

  if (hs.length < 2) {
    return { verdict: 'need-more-hypotheses', leaderId: null, ranking, summary: 'Add a competing hypothesis: a fit means more when another could have fitted instead.', caveats, sigmaSource: noise.source };
  }
  const fitted = ranking.filter((r) => r.fit.ok);
  if (fitted.length < 2) return notYet('Too few measurements to fit.');
  if (conditions < minConditions) {
    return notYet(`Only ${plural(conditions, 'value')} of ${sym} so far; a shape needs at least ${minConditions}.`);
  }
  if (noise.source === 'unknown') return notYet('The uncertainty is unknown, so differences cannot be judged yet.');

  const [first, second] = [fitted[0]!, fitted[1]!];
  if (second.deltaAic < threshold) {
    const gap = Math.max(...sd.map((d) => Math.abs(first.fit.predict(d.x) - second.fit.predict(d.x)) / (d.sy ?? NaN)).filter(Number.isFinite), 0);
    const why = gap < 1
      ? `So far, ${quote(first.hypothesis)} and ${quote(second.hypothesis)} predict values closer together than the measurement uncertainty.`
      : `${quote(first.hypothesis)} leads ${quote(second.hypothesis)}, but not by enough to rule it out.`;
    return notYet(why);
  }
  const r2 = first.fit.reducedChi2;
  if (r2 !== undefined && first.fit.dof >= 2 && r2 > 4 && noise.source !== 'fit-scatter') {
    return {
      verdict: 'none-fit', leaderId: null, ranking, caveats, sigmaSource: noise.source,
      summary: `None passes within the uncertainty of your points; ${quote(first.hypothesis)} misses least. Check the measurements and the stated uncertainty.`,
    };
  }
  const evidence = second.deltaAic >= 10 ? 'strong' : 'moderate';
  return {
    verdict: 'leader', leaderId: first.hypothesis.id, ranking, caveats, sigmaSource: noise.source,
    summary: `${quote(first.hypothesis)} fits best so far, with ${evidence} evidence over ${quote(second.hypothesis)} across ${sym} = ${withUnit(`${fmt(Math.min(...data.map((d) => d.x)))}–${fmt(Math.max(...data.map((d) => d.x)))}`, opts.unit)}.`,
  };
}
