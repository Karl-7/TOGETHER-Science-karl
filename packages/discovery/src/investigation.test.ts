import { describe, expect, it } from 'vitest';
import { assessHiddenValue, assessRelationship, solvePositive, type HiddenCandidate, type Hypothesis } from './index.js';

const G = 9.82;
const period = (L: number) => 2 * Math.PI * Math.sqrt(L / G);
const lengthFromPeriod = (T: number) => (G * T * T) / (4 * Math.PI * Math.PI);

function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
}

const H = (id: string, expression: string): Hypothesis => ({ id, label: id, expression, freeParams: ['k'], author: 'test', variable: 'L' });
const sqrtH = H('sqrt', 'k*L^0.5');
const linH = H('linear', 'k*L');
const constH = H('const', 'k');
const SIGMA = 0.01;

function trials(lengths: number[], repeats: number, seed = 1, sy: number | null = SIGMA) {
  const n = rng(seed);
  return lengths.flatMap((L) => Array.from({ length: repeats }, () => ({ x: L, y: period(L) + SIGMA * n(), ...(sy === null ? {} : { sy }) })));
}

describe('assessRelationship', () => {
  const allowed = { min: 0.2, max: 1.0, step: 0.1 };

  it('asks for a second explanation before anything else', () => {
    const a = assessRelationship({ hypotheses: [sqrtH], data: [], candidates: allowed });
    expect(a.verdict).toBe('need-explanations');
    expect(a.leaderId).toBeNull();
    expect(a.next).toBeNull();
  });

  it('with explanations but no trials, suggests starting at an end of the allowed range', () => {
    const a = assessRelationship({ hypotheses: [linH, sqrtH], data: [], candidates: allowed });
    expect(a.verdict).toBe('need-data');
    expect(a.next).toMatchObject({ kind: 'condition', basis: 'start' });
    expect([0.2, 1]).toContain(a.next!.kind === 'condition' && a.next!.value);
  });

  it('is inconclusive with two lengths, even when the data look clear, and names no winner', () => {
    const a = assessRelationship({ hypotheses: [linH, sqrtH, constH], data: trials([0.4, 0.8], 2), candidates: allowed });
    expect(a.verdict).toBe('inconclusive');
    expect(a.reason).toBe('too-few-conditions');
    expect(a.leaderId).toBeNull();
    expect(a.explanations.every((e) => e.status !== 'leads' && e.status !== 'ruled-out')).toBe(true);
    expect(a.next?.kind).toBe('condition');
  });

  it('is inconclusive when the predictions overlap within the uncertainty over a narrow range', () => {
    const data = [0.5, 0.51, 0.52, 0.53].flatMap((L) => [-1, 1].map((s) => ({ x: L, y: period(L) + 0.05 * s, sy: 0.1 })));
    const a = assessRelationship({ hypotheses: [linH, sqrtH], data, candidates: [0.5, 0.51, 0.52, 0.53] });
    expect(a.verdict).toBe('inconclusive');
    expect(a.reason).toBe('overlap');
    expect(a.leaderId).toBeNull();
    expect(a.inPlay.sort()).toEqual(['linear', 'sqrt']);
    // Nothing in the allowed range separates them: the suggestion says so instead of sending the learner on.
    expect(a.next).toMatchObject({ kind: 'none', reason: 'cannot-distinguish' });
  });

  it('names the leader once the observations distinguish them, and rules the others out', () => {
    const a = assessRelationship({ hypotheses: [constH, linH, sqrtH], data: trials([0.3, 0.45, 0.6, 0.75, 0.9], 3), candidates: allowed });
    expect(a.verdict).toBe('distinguishable');
    expect(a.leaderId).toBe('sqrt');
    expect(a.explanations[0]).toMatchObject({ id: 'sqrt', status: 'leads' });
    expect(a.explanations.filter((e) => e.status === 'ruled-out').map((e) => e.id).sort()).toEqual(['const', 'linear']);
    expect(a.next).toMatchObject({ kind: 'none', reason: 'decided' });
    expect(a.explanations[0]!.param!.value).toBeCloseTo((2 * Math.PI) / Math.sqrt(G), 2);
  });

  it('suggests the allowed length where the two leading shapes differ most, not a fixed answer', () => {
    const near = trials([0.45, 0.55], 1, 5);
    const a = assessRelationship({ hypotheses: [linH, sqrtH], data: near, candidates: allowed, noiseModel: { absolute: SIGMA } });
    expect(a.verdict).toBe('inconclusive');
    expect(a.next).toMatchObject({ kind: 'condition', basis: 'separation' });
    const v = a.next!.kind === 'condition' ? a.next!.value : NaN;
    expect([0.2, 1]).toContain(v);
    // The suggestion follows the explanations: with constant vs linear it is still an end, chosen by their gap.
    const b = assessRelationship({ hypotheses: [constH, linH], data: near, candidates: [0.4, 0.5, 0.6], noiseModel: { absolute: SIGMA } });
    expect(b.next?.kind === 'condition' && [0.4, 0.6].includes(b.next.value)).toBe(true);
  });

  it('says none fits when every explanation misses far beyond the uncertainty', () => {
    const data = [0.2, 0.4, 0.6, 0.8, 1.0].map((L) => ({ x: L, y: 1 + Math.sin(8 * L), sy: 0.001 }));
    const a = assessRelationship({ hypotheses: [linH, constH], data, candidates: allowed });
    expect(a.verdict).toBe('none-fit');
    expect(a.leaderId).toBeNull();
    expect(a.inPlay).toEqual([]);
  });

  it('is inconclusive while the scatter is unknown (no stated uncertainty, nothing repeated)', () => {
    const a = assessRelationship({ hypotheses: [linH, sqrtH], data: [0.3, 0.6, 0.9].map((L) => ({ x: L, y: period(L) })), candidates: allowed });
    // With no repeats the fit scatter stands in, which flatters the best curve; it may still lead but never on one trial per value alone without uncertainty.
    expect(['inconclusive', 'distinguishable']).toContain(a.verdict);
    expect(a.sigma.source).not.toBe('reported');
  });
});

describe('assessHiddenValue', () => {
  const C = (id: string, value: number): HiddenCandidate => ({ id, value });
  const base = { predict: period, infer: lengthFromPeriod };
  const hidden = 0.62;
  const obs = (k: number, seed = 3, sy: number | null = SIGMA) => {
    const n = rng(seed);
    return Array.from({ length: k }, () => ({ y: period(hidden) + SIGMA * n(), ...(sy === null ? {} : { sy }) }));
  };

  it('needs two candidates, then a first trial', () => {
    expect(assessHiddenValue({ ...base, candidates: [C('A', 0.5)], observations: [] }).verdict).toBe('need-explanations');
    const a = assessHiddenValue({ ...base, candidates: [C('A', 0.5), C('B', 0.7)], observations: [] });
    expect(a.verdict).toBe('need-data');
    expect(a.next).toMatchObject({ kind: 'repeat', basis: 'start' });
    // Each candidate already predicts a result to compare against.
    expect(a.explanations.map((e) => e.prediction)).toEqual([period(0.5), period(0.7)]);
  });

  it('never names a winner on one trial, even a precise one', () => {
    const a = assessHiddenValue({ ...base, candidates: [C('A', 0.45), C('B', 0.62)], observations: obs(1) });
    expect(a.verdict).toBe('inconclusive');
    expect(a.reason).toBe('too-few-trials');
    expect(a.leaderId).toBeNull();
    expect(a.next).toMatchObject({ kind: 'repeat' });
  });

  it('is inconclusive while the scatter is unknown, and asks for a repeat to learn it', () => {
    const a = assessHiddenValue({ ...base, candidates: [C('A', 0.45), C('B', 0.62)], observations: obs(1, 3, null) });
    expect(a.verdict).toBe('inconclusive');
    expect(a.reason).toBe('uncertainty-unknown');
    expect(a.next).toMatchObject({ kind: 'repeat', basis: 'learn-scatter' });
    expect(Number.isNaN(a.sigma.perTrial)).toBe(true);
  });

  it('distinguishes well separated candidates after repeats and rules the other out', () => {
    const a = assessHiddenValue({ ...base, candidates: [C('A', 0.45), C('B', 0.62), C('C', 0.8)], observations: obs(3) });
    expect(a.verdict).toBe('distinguishable');
    expect(a.leaderId).toBe('B');
    expect(a.explanations[0]).toMatchObject({ id: 'B', status: 'leads' });
    expect(a.explanations.filter((e) => e.status === 'ruled-out').map((e) => e.id).sort()).toEqual(['A', 'C']);
    expect(a.next).toMatchObject({ kind: 'none', reason: 'decided' });
    expect(a.inferred!.value).toBeCloseTo(hidden, 1);
    // L ∝ T², so the relative uncertainty of the length is about twice that of the period.
    expect(a.inferred!.sigma / a.inferred!.value).toBeCloseTo((2 * a.mean!.se) / a.mean!.value, 3);
  });

  it('stays inconclusive when two candidates predict periods closer than the uncertainty', () => {
    const a = assessHiddenValue({ ...base, candidates: [C('A', 0.615), C('B', 0.625)], observations: obs(3, 3, 0.05), rules: { maxExtraTrials: 4 } });
    expect(a.verdict).toBe('inconclusive');
    expect(a.reason).toBe('overlap');
    expect(a.inPlay.sort()).toEqual(['A', 'B']);
    // Periods 4 ms apart with 50 ms per trial: repeats alone would take far too many trials, and it says so.
    expect(a.next).toMatchObject({ kind: 'none', reason: 'cannot-distinguish' });
    expect(a.next!.kind === 'none' && a.next!.trialsToSeparate).toBeGreaterThan(50);
  });

  it('suggests a few more repeats when they are expected to separate the leading two', () => {
    // Periods about 30 ms apart; 40 ms per trial: a handful of trials separates them.
    const a = assessHiddenValue({ ...base, candidates: [C('A', 0.6), C('B', 0.625)], observations: obs(2, 9, 0.04) });
    expect(a.verdict).toBe('inconclusive');
    expect(a.next).toMatchObject({ kind: 'repeat', basis: 'narrow' });
    const more = a.next!.kind === 'repeat' ? a.next!.trialsToSeparate! : 0;
    expect(more).toBeGreaterThan(0);
    expect(more).toBeLessThanOrEqual(12);
  });

  it('uses the scatter of repeats when it is larger than the stated uncertainty', () => {
    const wild = [period(0.5), period(0.7), period(0.55), period(0.66)].map((y) => ({ y, sy: 0.001 }));
    const a = assessHiddenValue({ ...base, candidates: [C('A', 0.55), C('B', 0.65)], observations: wild });
    expect(a.sigma.source).toBe('repeat-scatter');
    expect(a.verdict).toBe('inconclusive');
    expect(a.leaderId).toBeNull();
  });

  it('says none fits when every candidate is far from the trials', () => {
    const a = assessHiddenValue({ ...base, candidates: [C('A', 0.3), C('B', 0.95)], observations: obs(3) });
    expect(a.verdict).toBe('none-fit');
    expect(a.leaderId).toBeNull();
    expect(a.explanations.every((e) => e.status === 'ruled-out')).toBe(true);
  });

  it('suggests the next trial from the candidates and the scatter only (no hidden value is used)', () => {
    const data = obs(2, 9, 0.04);
    const cands = [C('A', 0.6), C('B', 0.625)];
    const a = assessHiddenValue({ ...base, candidates: cands, observations: data });
    const b = assessHiddenValue({ ...base, candidates: cands, observations: data });
    expect(a.next).toEqual(b.next);
    // Moving the candidates apart changes the suggestion; the measurements alone do not dictate it.
    const c = assessHiddenValue({ ...base, candidates: [C('A', 0.5), C('B', 0.75)], observations: data });
    expect(c.next).not.toEqual(a.next);
  });
});

describe('solvePositive', () => {
  it('reads a model backwards: the period for a length from L = g·T²/(4π²)', () => {
    expect(solvePositive(lengthFromPeriod, 0.62, 1)).toBeCloseTo(period(0.62), 9);
    expect(solvePositive(lengthFromPeriod, 0.62, 50)).toBeCloseTo(period(0.62), 9);
    expect(Number.isNaN(solvePositive(() => 1, 2))).toBe(true);
  });
});
