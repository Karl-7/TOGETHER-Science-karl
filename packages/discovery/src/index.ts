/**
 * @together/discovery: students commit competing hypotheses before measuring; these functions fit them,
 * say honestly whether the data can tell them apart, and point to the most informative next trial.
 */
export { compileHypothesis, validateHypothesis, hypothesisFromExpression, prettyExpression, presetHypotheses } from './hypothesis.js';
export type { Hypothesis, DataPoint, CompiledHypothesis } from './hypothesis.js';
export { fitHypothesis } from './fit.js';
export type { FitResult, ParamEstimate } from './fit.js';
export { noiseSigma, repeatScatter, resolveNoise, SIGMA_SOURCE_TEXT } from './noise.js';
export type { NoiseModel, SigmaSource, ResolvedNoise } from './noise.js';
export { rankHypotheses, fmt } from './rank.js';
export { nextTrial, expandCandidates } from './nextTrial.js';
export type { CandidateSpec, TrialOptions, NextTrialResult, NextTrialVerdict } from './nextTrial.js';
export { compareHypotheses } from './compare.js';
export type { CompareOptions, CompareVerdict, Comparison, RankedHypothesis } from './compare.js';
export { mysteryCheck } from './mystery.js';
export type { Estimate, Reveal, MysteryResult } from './mystery.js';
export { assessRelationship, assessHiddenValue, solvePositive } from './investigation.js';
export type {
  Assessment, DecisionRules, EvidenceVerdict, ExplanationAssessment, ExplanationStatus, HiddenCandidate, HiddenValueInput,
  InconclusiveReason, InvestigationKind, NextMeasurement, RelationshipInput,
} from './investigation.js';
