import { describe, expect, it } from 'vitest';
import {
  compareHypotheses, expandCandidates, fitHypothesis, hypothesisFromExpression, mysteryCheck, nextTrial, resolveNoise, validateHypothesis,
  type DataPoint, type Hypothesis,
} from './index.js';

const G = 9.82;
const period = (L: number) => 2 * Math.PI * Math.sqrt(L / G);

/** Seeded normal noise so the tests are repeatable. */
function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
}

const H = (id: string, expression: string): Hypothesis => ({ id, label: id, expression, freeParams: ['k'], author: 'test', variable: 'L' });
const sqrtH = H('sqrt', 'k*L^0.5');
const constH = H('const', 'k');
const linH = H('linear', 'k*L');
const all = [constH, linH, sqrtH];
const SIGMA = 0.01;

function pendulum(lengths: number[], repeats: number, seed = 1, sy: number | null = SIGMA): DataPoint[] {
  const n = rng(seed);
  return lengths.flatMap((L) => Array.from({ length: repeats }, () => ({ x: L, y: period(L) + SIGMA * n(), ...(sy === null ? {} : { sy }) })));
}

describe('fitHypothesis', () => {
  it('recovers k = 2π/√g for the square-root law, with a sensible uncertainty', () => {
    const f = fitHypothesis(sqrtH, pendulum([0.3, 0.5, 0.7, 0.9], 3));
    expect(f.ok).toBe(true);
    const k = f.params.k!;
    expect(k.value).toBeCloseTo((2 * Math.PI) / Math.sqrt(G), 2);
    expect(k.sigma).toBeGreaterThan(0);
    expect(k.sigma).toBeLessThan(0.01);
    expect(f.chi2!).toBeLessThan(30);
    expect(f.residuals).toHaveLength(12);
  });

  it('fits a non-proportional hypothesis by iteration', () => {
    const data = [0.2, 0.4, 0.6, 0.8].map((L) => ({ x: L, y: 1 + 0.5 * L * L }));
    const f = fitHypothesis({ ...H('shift', '1 + k*L^2') }, data);
    expect(f.params.k!.value).toBeCloseTo(0.5, 6);
    const g = fitHypothesis({ ...H('exp', 'exp(k*L)') }, [0.1, 0.5, 1].map((L) => ({ x: L, y: Math.exp(1.3 * L) })));
    expect(g.params.k!.value).toBeCloseTo(1.3, 5);
  });

  it('evaluates a hypothesis with no free parameter and named constants', () => {
    const f = fitHypothesis({ id: 'model', label: 'model', expression: '2*pi*sqrt(L/g)', freeParams: [], author: 't', constants: { g: G } }, [{ x: 0.4, y: period(0.4), sy: 0.01 }]);
    expect(f.ok).toBe(true);
    expect(f.residuals[0]).toBeCloseTo(0, 9);
    expect(f.chi2).toBeCloseTo(0, 9);
  });

  it('reports invalid hypotheses in plain language instead of throwing', () => {
    expect(validateHypothesis(H('bad', 'k*L^'))).not.toHaveLength(0);
    expect(validateHypothesis({ ...H('two', 'a*L+b'), freeParams: ['a', 'b'] })[0]).toMatch(/at most one/);
    expect(validateHypothesis({ ...H('m', 'k*L*m') })[0]).toMatch(/"m"/);
    expect(fitHypothesis(H('bad', 'k*L^'), []).ok).toBe(false);
    expect(fitHypothesis(sqrtH, []).error).toMatch(/No measurements/);
  });
});

describe('hypothesisFromExpression', () => {
  const o = { id: 'h-A', label: 'Hypothesis A', author: 's', variable: 'L', constants: { g: G } };
  it('treats the one unknown symbol as the free parameter and known constants as fixed', () => {
    expect(hypothesisFromExpression('a*sqrt(L)', o).hypothesis?.freeParams).toEqual(['a']);
    expect(hypothesisFromExpression('2*pi*sqrt(L/g)', o).hypothesis?.freeParams).toEqual([]);
  });
  it('refuses two unknowns and unreadable input', () => {
    expect(hypothesisFromExpression('a*L+b', o).error).toMatch(/one unknown/);
    expect(hypothesisFromExpression('k*(L', o).error).toBeTruthy();
    expect(hypothesisFromExpression('  ', o).error).toBeTruthy();
  });
});

describe('compareHypotheses', () => {
  it('prefers k·L^0.5 over k and k·L with enough pendulum trials', () => {
    const c = compareHypotheses(all, pendulum([0.3, 0.45, 0.6, 0.75, 0.9], 3), { symbol: 'L', unit: 'm' });
    expect(c.verdict).toBe('leader');
    expect(c.leaderId).toBe('sqrt');
    expect(c.ranking.map((r) => r.hypothesis.id)).toEqual(['sqrt', 'linear', 'const']);
    expect(c.ranking[1]!.deltaAic).toBeGreaterThan(10);
    expect(c.ranking[0]!.weight).toBeGreaterThan(0.99);
    expect(c.summary).toMatch(/fits best so far/);
    expect(c.sigmaSource).toBe('reported');
  });

  it('refuses a winner with only 2 noisy points and suggests where to measure', () => {
    const c = compareHypotheses(all, pendulum([0.4, 0.6], 1, 3), { symbol: 'L', unit: 'm', candidates: { min: 0.2, max: 1.0, step: 0.1 } });
    expect(c.verdict).toBe('not-yet-distinguishable');
    expect(c.leaderId).toBeNull();
    expect(c.summary).toMatch(/^Not yet distinguishable: collect a trial at L ≈ (0\.2|1) m\./);
  });

  it('refuses a winner when the predictions overlap within the uncertainty', () => {
    // Over a narrow range, with large uncertainty, linear and square-root curves are indistinguishable.
    const data = [0.5, 0.51, 0.52, 0.53].flatMap((L) => [-1, 1].map((s) => ({ x: L, y: period(L) + 0.05 * s, sy: 0.1 })));
    const c = compareHypotheses([linH, sqrtH], data, { symbol: 'L', unit: 'm' });
    expect(c.verdict).toBe('not-yet-distinguishable');
    expect(c.summary).toMatch(/closer together than the measurement uncertainty/);
  });

  it('says none fits when every hypothesis misses well beyond the uncertainty', () => {
    const data = [0.2, 0.4, 0.6, 0.8, 1.0].map((L) => ({ x: L, y: 1 + Math.sin(8 * L), sy: 0.001 }));
    const c = compareHypotheses([linH, constH], data, { symbol: 'L' });
    expect(c.verdict).toBe('none-fit');
    expect(c.leaderId).toBeNull();
  });

  it('asks for a competitor when there is only one hypothesis', () => {
    expect(compareHypotheses([sqrtH], pendulum([0.3, 0.6, 0.9], 2)).verdict).toBe('need-more-hypotheses');
  });

  it('estimates the uncertainty from repeats when none is recorded', () => {
    const data = pendulum([0.3, 0.6, 0.9], 3, 4, null);
    const noise = resolveNoise(data, all);
    expect(noise.source).toBe('repeat-scatter');
    expect(noise.typical).toBeGreaterThan(0.002);
    expect(noise.typical).toBeLessThan(0.03);
  });
});

describe('nextTrial', () => {
  it('picks the extreme L where square-root and linear separate most', () => {
    const data = pendulum([0.45, 0.5, 0.55], 1, 5);
    const r = nextTrial([linH, sqrtH], data, { candidates: { min: 0.2, max: 1.0, step: 0.05 }, noiseModel: { absolute: SIGMA }, symbol: 'L', unit: 'm', yUnit: 's' });
    expect(r.verdict).toBe('informative');
    expect(r.condition).toBe(1);
    expect(r.zScore).toBeGreaterThan(1);
    expect(new Set(r.between)).toEqual(new Set(['linear', 'sqrt']));
    expect(r.rationale).toMatch(/L = 1 m/);
    // The score is lowest near the measured lengths, where both curves were fitted.
    const near = r.scores.find((s) => Math.abs(s.x - 0.5) < 1e-9)!;
    expect(near.z).toBeLessThan(r.zScore / 5);
  });

  it('only suggests teacher-approved candidates', () => {
    const r = nextTrial([linH, sqrtH], pendulum([0.45, 0.5, 0.55], 1, 5), { candidates: [0.4, 0.6, 0.7], noiseModel: { absolute: SIGMA } });
    expect([0.4, 0.6, 0.7]).toContain(r.condition);
    expect(r.condition).toBe(0.7);
  });

  it("says the equipment can't distinguish when the best separation is below 1σ", () => {
    const data = pendulum([0.5, 0.52], 1, 6);
    const r = nextTrial([linH, sqrtH], data, { candidates: { min: 0.49, max: 0.53, step: 0.01 }, noiseModel: { absolute: 0.5 } });
    expect(r.verdict).toBe('cannot-distinguish');
    expect(r.zScore).toBeLessThan(1);
    expect(r.rationale).toMatch(/cannot be told apart/);
  });

  it('starts at an end of the range when there is no data', () => {
    const r = nextTrial(all, [], { candidates: [0.6, 0.2, 1.0] });
    expect(r.verdict).toBe('need-data');
    expect(r.condition).toBe(0.2);
  });

  it('needs at least two hypotheses and some candidates', () => {
    expect(nextTrial([sqrtH], [], { candidates: [1] }).verdict).toBe('need-more-hypotheses');
    expect(nextTrial(all, [], { candidates: { min: 1, max: 0, step: 0.1 } }).verdict).toBe('no-candidates');
    expect(expandCandidates({ min: 0.2, max: 0.5, step: 0.1 })).toEqual([0.2, 0.3, 0.4, 0.5]);
  });
});

describe('mysteryCheck', () => {
  it('reveals nothing until the teacher reveals the value', () => {
    const r = mysteryCheck({ value: 9.5, uncertainty: 0.2, unit: 'm/s^2' }, null);
    expect(r.status).toBe('hidden');
    expect(JSON.stringify(r)).not.toMatch(/9\.8/);
  });

  it('compares with the revealed value using the combined uncertainty', () => {
    const ok = mysteryCheck({ value: 9.6, uncertainty: 0.2, unit: 'm/s^2' }, { value: 9.82, unit: 'm/s^2' });
    expect(ok.status === 'revealed' && ok.verdict).toBe('consistent');
    const off = mysteryCheck({ value: 9.0, uncertainty: 0.1, unit: 'm/s^2' }, { value: 9.82, unit: 'm/s^2' });
    expect(off.status === 'revealed' && off.verdict).toBe('not-consistent');
    expect(off.status === 'revealed' && off.z).toBeCloseTo(8.2, 5);
  });

  it('converts units and refuses incompatible ones', () => {
    const r = mysteryCheck({ value: 400, uncertainty: 2, unit: 'mm' }, { value: 0.401, unit: 'm' });
    expect(r.status === 'revealed' && r.hidden).toBeCloseTo(401, 6);
    expect(mysteryCheck({ value: 1, unit: 's' }, { value: 1, unit: 'm' }).status).toBe('unit-mismatch');
  });
});
