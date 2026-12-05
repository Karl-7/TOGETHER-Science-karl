import { compareHypotheses, type Comparison } from './compare.js';
import type { DataPoint, Hypothesis } from './hypothesis.js';
import { nextTrial, type CandidateSpec } from './nextTrial.js';
import { noiseSigma, type NoiseModel, type SigmaSource } from './noise.js';

/**
 * One decision layer for an investigation, shared by both kinds of mystery:
 *
 * - relationship: the learner changes a variable (pendulum length) and competing explanations are shapes
 *   (T ∝ √L, T ∝ L, ...), each fitted to the trials;
 * - hidden value: a quantity cannot be reached (a hidden length) and competing explanations are candidate values,
 *   each predicting the measured result (the period) through the experiment's model.
 *
 * The answer is structured, so the interface can word it in any language. It names a leader only when the
 * observations can tell the explanations apart, and its next measurement comes from the explanations' own
 * predictions and the measured scatter, never from a hidden answer.
 */

export type InvestigationKind = 'relationship' | 'hidden-value';

export type EvidenceVerdict = 'need-explanations' | 'need-data' | 'inconclusive' | 'distinguishable' | 'none-fit';

/** Why the evidence is inconclusive. */
export type InconclusiveReason =
  /** Fewer trials than needed before a leader may be named (a single trial cannot show it repeats). */
  | 'too-few-trials'
  /** Too few distinct values of the changed variable to judge a shape. */
  | 'too-few-conditions'
  /** No stated uncertainty and nothing repeated yet, so a miss cannot be judged. */
  | 'uncertainty-unknown'
  /** The leading explanations predict values closer together than the uncertainty. */
  | 'overlap'
  /** One explanation leads, but not by enough to rule the next one out. */
  | 'close-lead';

/** Where an explanation stands. "in-play" means not ruled out; it never means confirmed. */
export type ExplanationStatus = 'leads' | 'in-play' | 'ruled-out' | 'cannot-fit';

export interface ExplanationAssessment {
  id: string;
  status: ExplanationStatus;
  /** Gap from the best explanation: ΔAIC (relationship) or Δχ² (hidden value). 0 for the best, Infinity when it cannot be fitted. */
  delta: number;
  /** Fitted free parameter (relationship). */
  param?: { name: string; value: number; sigma: number };
  /** Hidden value: the candidate value and the result it predicts. */
  candidate?: number;
  prediction?: number;
  /** Hidden value: (measured mean − prediction) / standard error of the mean. */
  z?: number;
  /** Trials within 2 uncertainties of this explanation (relationship, when uncertainties are known). */
  within2Sigma?: number;
  /** Plain reason when it cannot be fitted (English, for details). */
  error?: string;
}

export type NextMeasurement =
  | {
      /** Measure at this value of the changed variable (always one of the allowed values). */
      kind: 'condition';
      value: number;
      /** The two explanations the measurement separates, when known. */
      between: [string, string] | null;
      /** Their predicted difference at that value, and the expected uncertainty of the difference. */
      separation: number;
      sigma: number;
      /** separation / sigma; NaN while the uncertainty is unknown. */
      z: number;
      /** 'start' before there is enough data to fit; 'scatter-unknown' while the uncertainty is unknown. */
      basis: 'separation' | 'scatter-unknown' | 'start';
    }
  | {
      /** Record another trial under the same conditions (the only option when nothing can be changed). */
      kind: 'repeat';
      between: [string, string] | null;
      separation: number;
      /** Standard error of the mean after one more trial. */
      sigma: number;
      /** More trials expected before the two can be separated, when that is a sensible number. */
      trialsToSeparate: number | null;
      basis: 'start' | 'learn-scatter' | 'narrow' | 'between';
    }
  | {
      /** No measurement within reach is expected to help, or the question is already answered. */
      kind: 'none';
      reason: 'decided' | 'cannot-distinguish' | 'no-candidates';
      between: [string, string] | null;
      /** Best value tried, for the cannot-distinguish message (relationship). */
      value?: number;
      separation: number;
      sigma: number;
      /** Hidden value: trials repeats alone would need. */
      trialsToSeparate?: number;
    };

export interface Assessment {
  kind: InvestigationKind;
  verdict: EvidenceVerdict;
  reason?: InconclusiveReason;
  /** Set only when the verdict is 'distinguishable'. */
  leaderId: string | null;
  explanations: ExplanationAssessment[];
  /** Explanations not ruled out (best first). */
  inPlay: string[];
  /** Completed trials, and distinct values of the changed variable (relationship). */
  n: number;
  conditions: number;
  /** Uncertainty of one trial and where it came from. */
  sigma: { source: SigmaSource; perTrial: number };
  /** Hidden value: the mean measured result and its standard error. */
  mean?: { value: number; se: number };
  /** Hidden value: the hidden quantity inferred from the mean through the model, with its standard uncertainty. */
  inferred?: { value: number; sigma: number };
  next: NextMeasurement | null;
  /** Relationship: the full fit comparison, for the details view. */
  comparison?: Comparison;
}

/** Rule thresholds; the defaults are documented heuristics, not significance tests. */
export interface DecisionRules {
  /** Gap (ΔAIC or Δχ²) needed to rule an explanation out. Default 6. */
  threshold?: number;
  /** Trials needed before a leader may be named. Default 2. */
  minTrials?: number;
  /** Distinct values of the changed variable needed to judge a shape. Default 3. */
  minConditions?: number;
  /** Hidden value: suggest repeats only while separation needs at most this many more trials. Default 12. */
  maxExtraTrials?: number;
  /** Hidden value: the best explanation must lie within this many standard errors, or none fits. Default 3. */
  fitLimit?: number;
}

const DEFAULTS = { threshold: 6, minTrials: 2, minConditions: 3, maxExtraTrials: 12, fitLimit: 3 };

// ---------------------------------------------------------------------------------------------
// Relationship
// ---------------------------------------------------------------------------------------------

export interface RelationshipInput {
  hypotheses: Hypothesis[];
  data: DataPoint[];
  /** Values of the changed variable the learner may use. */
  candidates?: CandidateSpec;
  noiseModel?: NoiseModel;
  rules?: DecisionRules;
}

/** Assess competing shapes on the same trials, and choose the measurement that separates the leading two most. */
export function assessRelationship(input: RelationshipInput): Assessment {
  const rules = { ...DEFAULTS, ...input.rules };
  const { hypotheses: hs, data } = input;
  const n = data.length;
  const conditions = new Set(data.map((d) => d.x)).size;
  const comparison = compareHypotheses(hs, data, {
    candidates: input.candidates, noiseModel: input.noiseModel, threshold: rules.threshold, minConditions: rules.minConditions,
  });
  const perTrial = typicalSigma(comparison);

  const judged = comparison.sigmaSource !== 'unknown' && conditions >= rules.minConditions && n >= rules.minTrials;
  const explanations: ExplanationAssessment[] = comparison.ranking.map((r) => {
    const f = r.fit;
    const name = r.hypothesis.freeParams[0];
    const p = name ? f.params[name] : undefined;
    const base: ExplanationAssessment = {
      id: r.hypothesis.id,
      status: !f.ok ? 'cannot-fit' : 'in-play',
      delta: r.deltaAic,
      ...(p && name ? { param: { name, value: p.value, sigma: p.sigma } } : {}),
      ...(f.ok && f.normalized ? { within2Sigma: r.within2Sigma } : {}),
      ...(!f.ok ? { error: f.error } : {}),
    };
    if (f.ok && judged && r.deltaAic >= rules.threshold) base.status = 'ruled-out';
    return base;
  });

  let verdict: EvidenceVerdict;
  let reason: InconclusiveReason | undefined;
  let leaderId: string | null = null;
  if (hs.length < 2) verdict = 'need-explanations';
  else if (n === 0) verdict = 'need-data';
  else if (comparison.verdict === 'none-fit') verdict = 'none-fit';
  else if (comparison.verdict === 'leader' && n >= rules.minTrials) {
    verdict = 'distinguishable';
    leaderId = comparison.leaderId;
  } else {
    verdict = 'inconclusive';
    const fitted = comparison.ranking.filter((r) => r.fit.ok);
    if (fitted.length < 2 || n < rules.minTrials) reason = 'too-few-trials';
    else if (conditions < rules.minConditions) reason = 'too-few-conditions';
    else if (comparison.sigmaSource === 'unknown') reason = 'uncertainty-unknown';
    else reason = /closer together/.test(comparison.summary) ? 'overlap' : 'close-lead';
  }
  if (verdict === 'none-fit') for (const e of explanations) if (e.status === 'in-play') e.status = 'ruled-out';
  if (leaderId) explanations.find((e) => e.id === leaderId)!.status = 'leads';

  let next: NextMeasurement | null = null;
  if (verdict === 'distinguishable') next = { kind: 'none', reason: 'decided', between: null, separation: NaN, sigma: NaN };
  else if (hs.length >= 2 && input.candidates) {
    const s = comparison.suggestion ?? nextTrial(hs, data, { candidates: input.candidates, noiseModel: input.noiseModel });
    if (s.condition === null) next = { kind: 'none', reason: 'no-candidates', between: null, separation: NaN, sigma: NaN };
    else if (s.verdict === 'cannot-distinguish') {
      next = { kind: 'none', reason: 'cannot-distinguish', between: s.between, value: s.condition, separation: s.separation, sigma: s.sigma };
    } else {
      next = {
        kind: 'condition', value: s.condition, between: s.between, separation: s.separation, sigma: s.sigma, z: s.zScore,
        basis: s.verdict === 'need-data' ? 'start' : s.verdict === 'unknown-uncertainty' ? 'scatter-unknown' : 'separation',
      };
    }
  }

  const order = new Map(comparison.ranking.map((r, i) => [r.hypothesis.id, i]));
  explanations.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return {
    kind: 'relationship', verdict, ...(reason ? { reason } : {}), leaderId, explanations,
    inPlay: explanations.filter((e) => e.status === 'leads' || e.status === 'in-play').map((e) => e.id),
    n, conditions, sigma: { source: comparison.sigmaSource, perTrial }, next, comparison,
  };
}

function typicalSigma(c: Comparison): number {
  const f = c.ranking.find((r) => r.fit.ok)?.fit;
  if (!f || !f.normalized) return NaN;
  const s = f.residuals.map((r, i) => Math.abs(r / f.normalized![i]!)).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
}

// ---------------------------------------------------------------------------------------------
// Hidden value
// ---------------------------------------------------------------------------------------------

export interface HiddenCandidate {
  id: string;
  /** Candidate value of the hidden quantity, e.g. a length in m. */
  value: number;
}

export interface HiddenValueInput {
  candidates: HiddenCandidate[];
  /** Measured results from completed trials (e.g. periods), with their standard uncertainty when known. */
  observations: { y: number; sy?: number }[];
  /** The result each candidate predicts through the experiment's model (e.g. the period for a length). */
  predict: (hidden: number) => number;
  /** The hidden quantity implied by a measured result (the model read backwards), for the estimate. */
  infer?: (y: number) => number;
  noiseModel?: NoiseModel;
  rules?: DecisionRules;
}

const sq = (v: number) => v * v;

/**
 * Compare candidate hidden values by the result each predicts. The mean of the trials is compared with every
 * prediction using its standard error; a candidate is ruled out when its Δχ² from the best reaches the threshold.
 * When the scatter of repeats is larger than the stated per-trial uncertainty, the scatter is used, so a
 * confident-looking uncertainty cannot hide trials that disagree with each other.
 */
export function assessHiddenValue(input: HiddenValueInput): Assessment {
  const rules = { ...DEFAULTS, ...input.rules };
  const obs = input.observations.filter((o) => Number.isFinite(o.y));
  const n = obs.length;
  const rows: ExplanationAssessment[] = input.candidates.map((c) => {
    const prediction = input.predict(c.value);
    return Number.isFinite(prediction)
      ? { id: c.id, status: 'in-play', delta: NaN, candidate: c.value, prediction }
      : { id: c.id, status: 'cannot-fit', delta: Infinity, candidate: c.value, error: 'The model gives no result for this value.' };
  });
  const usable = rows.filter((r) => r.status !== 'cannot-fit');

  // Per-trial uncertainty and the standard error of the mean.
  const ok = (s: number | undefined): s is number => s !== undefined && s > 0 && Number.isFinite(s);
  let source: SigmaSource = 'unknown';
  let mean = NaN;
  let se = NaN;
  if (n > 0) {
    const plain = obs.reduce((a, o) => a + o.y, 0) / n;
    const scatter = n >= 2 ? Math.sqrt(obs.reduce((a, o) => a + sq(o.y - plain), 0) / (n - 1)) : NaN;
    let sigmas: number[] | null = null;
    if (obs.every((o) => ok(o.sy))) { sigmas = obs.map((o) => o.sy!); source = 'reported'; }
    else if (input.noiseModel && ((input.noiseModel.absolute ?? 0) > 0 || (input.noiseModel.relative ?? 0) > 0)) {
      sigmas = obs.map((o) => noiseSigma(input.noiseModel!, o.y));
      source = 'noise-model';
    }
    if (sigmas) {
      const w = sigmas.map((s) => 1 / sq(s));
      const wsum = w.reduce((a, b) => a + b, 0);
      mean = obs.reduce((a, o, i) => a + w[i]! * o.y, 0) / wsum;
      se = 1 / Math.sqrt(wsum);
      if (n >= 3 && Number.isFinite(scatter) && scatter / Math.sqrt(n) > se) { se = scatter / Math.sqrt(n); source = 'repeat-scatter'; }
    } else if (n >= 2 && scatter > 0) {
      mean = plain; se = scatter / Math.sqrt(n); source = 'repeat-scatter';
    } else {
      mean = plain;
    }
  }
  const known = Number.isFinite(se) && se > 0;
  const perTrial = known ? se * Math.sqrt(n) : NaN;

  if (n > 0 && known) {
    for (const r of usable) r.z = (mean - r.prediction!) / se;
    const best = Math.min(...usable.map((r) => sq(r.z!)));
    for (const r of usable) r.delta = sq(r.z!) - best;
  }
  usable.sort((a, b) => (Number.isFinite(a.delta) && Number.isFinite(b.delta) ? a.delta - b.delta : Math.abs(mean - a.prediction!) - Math.abs(mean - b.prediction!)));
  // Without data, keep the learner's order.
  const ordered = n > 0 ? [...usable, ...rows.filter((r) => r.status === 'cannot-fit')] : rows;

  let verdict: EvidenceVerdict;
  let reason: InconclusiveReason | undefined;
  let leaderId: string | null = null;
  const [first, second] = [usable[0], usable[1]];
  if (input.candidates.length < 2 || usable.length < 2) verdict = 'need-explanations';
  else if (n === 0) verdict = 'need-data';
  else if (!known) { verdict = 'inconclusive'; reason = 'uncertainty-unknown'; }
  else if (Math.abs(first!.z!) > rules.fitLimit) verdict = 'none-fit';
  else if (n < rules.minTrials) { verdict = 'inconclusive'; reason = 'too-few-trials'; }
  else if (second!.delta < rules.threshold) {
    verdict = 'inconclusive';
    reason = Math.abs(first!.prediction! - second!.prediction!) < 2 * se ? 'overlap' : 'close-lead';
  } else { verdict = 'distinguishable'; leaderId = first!.id; }

  if (known && n > 0) {
    const decisive = verdict === 'distinguishable' || verdict === 'none-fit' || (verdict === 'inconclusive' && reason !== 'too-few-trials');
    for (const r of usable) {
      if (verdict === 'none-fit') r.status = 'ruled-out';
      else if (decisive && r.delta >= rules.threshold) r.status = 'ruled-out';
    }
  }
  if (leaderId) usable[0]!.status = 'leads';

  // Next measurement: only repeats are possible; ask whether they can separate the two leading candidates.
  let next: NextMeasurement | null = null;
  const live = usable.filter((r) => r.status === 'in-play' || r.status === 'leads');
  const pair: [ExplanationAssessment, ExplanationAssessment] | null = live.length >= 2 ? [live[0]!, live[1]!] : null;
  const between: [string, string] | null = pair ? [pair[0].id, pair[1].id] : null;
  const gap = pair ? Math.abs(pair[0].prediction! - pair[1].prediction!) : NaN;
  if (verdict === 'need-explanations') next = null;
  else if (verdict === 'distinguishable') next = { kind: 'none', reason: 'decided', between: null, separation: NaN, sigma: NaN };
  else if (n === 0) next = { kind: 'repeat', between, separation: gap, sigma: NaN, trialsToSeparate: null, basis: 'start' };
  else if (!known) next = { kind: 'repeat', between, separation: gap, sigma: NaN, trialsToSeparate: null, basis: 'learn-scatter' };
  else if (verdict === 'none-fit') next = { kind: 'repeat', between: null, separation: NaN, sigma: perTrial / Math.sqrt(n + 1), trialsToSeparate: null, basis: 'narrow' };
  else if (pair) {
    const needed = gap > 0 ? Math.ceil(sq((Math.sqrt(rules.threshold) * perTrial) / gap)) : Infinity;
    const sigmaNext = perTrial / Math.sqrt(n + 1);
    if (needed <= n) {
      // Precise enough to separate them, yet the mean sits between the two: more trials narrow it further.
      next = { kind: 'repeat', between, separation: gap, sigma: sigmaNext, trialsToSeparate: null, basis: n < rules.minTrials ? 'narrow' : 'between' };
    } else if (needed - n <= rules.maxExtraTrials) {
      next = { kind: 'repeat', between, separation: gap, sigma: sigmaNext, trialsToSeparate: needed - n, basis: 'narrow' };
    } else {
      next = { kind: 'none', reason: 'cannot-distinguish', between, separation: gap, sigma: se, ...(Number.isFinite(needed) ? { trialsToSeparate: needed } : {}) };
    }
  } else next = { kind: 'repeat', between: null, separation: NaN, sigma: perTrial / Math.sqrt(n + 1), trialsToSeparate: null, basis: 'narrow' };

  let inferred: Assessment['inferred'];
  if (input.infer && n > 0 && Number.isFinite(mean)) {
    const value = input.infer(mean);
    const h = 1e-6 * Math.max(1, Math.abs(mean));
    const slope = (input.infer(mean + h) - input.infer(mean - h)) / (2 * h);
    if (Number.isFinite(value)) inferred = { value, sigma: known ? Math.abs(slope) * se : NaN };
  }

  return {
    kind: 'hidden-value', verdict, ...(reason ? { reason } : {}), leaderId, explanations: ordered,
    inPlay: live.map((r) => r.id), n, conditions: n > 0 ? 1 : 0,
    sigma: { source, perTrial }, ...(n > 0 ? { mean: { value: mean, se } } : {}), ...(inferred ? { inferred } : {}), next,
  };
}

// ---------------------------------------------------------------------------------------------
// Model helpers
// ---------------------------------------------------------------------------------------------

/**
 * Solve f(x) = target for x > 0, for a model that is monotonic on the positive axis (e.g. L = g·T²/(4π²)
 * solved for T). Brackets outward from `hint`, then bisects. NaN when no solution is found.
 */
export function solvePositive(f: (x: number) => number, target: number, hint = 1): number {
  if (!Number.isFinite(target)) return NaN;
  let lo = Math.max(hint, 1e-9) / 2;
  let hi = Math.max(hint, 1e-9) * 2;
  const g = (x: number) => f(x) - target;
  let glo = g(lo);
  let ghi = g(hi);
  for (let i = 0; i < 80 && Number.isFinite(glo) && Number.isFinite(ghi) && glo * ghi > 0; i++) {
    if (Math.abs(glo) < Math.abs(ghi)) { lo /= 2; glo = g(lo); } else { hi *= 2; ghi = g(hi); }
  }
  if (!(Number.isFinite(glo) && Number.isFinite(ghi)) || glo * ghi > 0) return NaN;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const gm = g(mid);
    if (!Number.isFinite(gm)) return NaN;
    if (gm === 0 || (hi - lo) / 2 < 1e-12 * Math.max(1, Math.abs(mid))) return mid;
    if (gm * glo < 0) { hi = mid; } else { lo = mid; glo = gm; }
  }
  return (lo + hi) / 2;
}
