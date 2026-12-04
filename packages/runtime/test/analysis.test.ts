import { describe, expect, it } from 'vitest';
import type { Trial } from '@together/protocol';
import { executeAnalysis, generateSynthetic } from '../src';
import { manifest, report } from './helpers';

const PENDULUM_MODEL = {
  id: 'pendulum', label: 'Small-angle pendulum', expression: '2*pi*sqrt(L/g)',
  output: { symbol: 'T', quantity: 'time', unit: 's' },
  symbols: { L: { quantity: 'length', unit: 'm', from: 'var:length' }, g: { quantity: 'acceleration', unit: 'm/s^2', value: 9.81 } },
  assumptions: ['small angles'],
};

const trial = (id: string, index: number, range: [number, number], length: number, state: Trial['state'] = 'completed'): Trial => ({
  id, index, conditions: { length }, manual: {}, startedAt: '2026-12-04T22:00:00Z', state, sampleRange: range,
});

describe('executeAnalysis', () => {
  const graph: { id: string; op: string; inputs: Record<string, string> }[] = [
    { id: 'crossings', op: 'zero_crossings', inputs: { signal: 'channel:tof.min_distance' } },
    { id: 'period', op: 'period_estimate', inputs: { events: 'node:crossings' } },
  ];

  it('finds the period of a synthetic oscillation via period_estimate', () => {
    const samples = generateSynthetic({ kind: 'oscillation', centerMm: 300, amplitudeMm: 100, periodS: 1.6, rateHz: 15, noiseMm: 1, seed: 3 }, 0, 150);
    const r = executeAnalysis(manifest(graph), report(['crossings', 'period']), samples, [trial('t1', 1, [0, 150], 0.64)]);
    const period = r.derived.period!;
    expect(period.refusal).toBeUndefined();
    expect((period.value as { value: number }).value).toBeCloseTo(1.6, 1);
    expect(Math.abs((period.value as { value: number }).value - 1.6)).toBeLessThan(0.02);
    expect(period.unit).toBe('s');
    expect(r.evidence).toEqual({ crossings: 'derived', period: 'derived' });
    expect(r.trialsUsed).toEqual(['t1']);
  });

  it('runs per trial, aggregates across trials, and labels model output as predicted', () => {
    const periods = [1.2, 1.6, 2.0];
    const samples = periods.flatMap((p, i) => generateSynthetic({ kind: 'oscillation', periodS: p, rateHz: 20, seed: i + 1 }, 0, 200));
    const trials = periods.map((p, i) => trial(`t${i + 1}`, i + 1, [i * 200, (i + 1) * 200], (9.81 * p * p) / (4 * Math.PI ** 2)));
    trials.push(trial('t4', 4, [600, 600], 0.3, 'excluded'));
    const m = manifest([
      ...graph,
      { id: 'agg', op: 'trial_aggregate', inputs: { trials: 'node:period' }, params: { by: ['length'] } },
      { id: 'theory', op: 'model_eval', inputs: { L: 'var:length' }, params: { model: 'pendulum' } },
    ], { models: [PENDULUM_MODEL] });
    const r = executeAnalysis(m, report(['crossings', 'period', 'agg', 'theory']), samples, trials);
    expect(r.trialsUsed).toEqual(['t1', 't2', 't3']);
    const byTrial = r.derived.period!.byTrial!;
    periods.forEach((p, i) => expect(Math.abs((byTrial[`t${i + 1}`] as { value: number }).value - p)).toBeLessThan(0.02));
    const agg = r.derived.agg!;
    expect(agg.scope).toBe('across-trials');
    expect(agg.refusal).toBeUndefined();
    expect((agg.value as { groups: unknown[] }).groups).toHaveLength(3);
    expect(r.evidence.theory).toBe('predicted');
    expect(r.derived.theory!.refusal).toBeUndefined();
    expect(Math.abs((r.derived.theory!.value as { value: number }).value - 2.0)).toBeLessThan(0.01);
  });

  it('excludes interrupted trials under flag-and-exclude, includes them with a warning otherwise', () => {
    const samples = generateSynthetic({ kind: 'oscillation', periodS: 1, rateHz: 20 }, 0, 400);
    const trials = [trial('a', 1, [0, 200], 0.25), trial('b', 2, [200, 260], 0.25, 'interrupted')];
    const flag = executeAnalysis(manifest(graph), report(['crossings', 'period']), samples, trials);
    expect(flag.trialsUsed).toEqual(['a', 'b']);
    expect(flag.warnings.join(' ')).toMatch(/interrupted/);
    const m = manifest(graph, { acquisition: { trials: { conditions: [], repeats: 1 }, durationS: 10, missingData: 'flag-and-exclude' } });
    expect(executeAnalysis(m, report(['crossings', 'period']), samples, trials).trialsUsed).toEqual(['a']);
  });

  it('leaves invalid samples out, refuses downstream cleanly and never throws on unknown ops', () => {
    const samples = generateSynthetic({ kind: 'oscillation', periodS: 1, rateHz: 20 }, 0, 100).map((s, i) =>
      i % 10 === 5 ? { ...s, value: 32767, quality: ['out-of-range' as const, 'invalid' as const] } : s);
    const m = manifest([...graph, { id: 'bogus', op: 'not_an_op', inputs: { x: 'node:period' } }]);
    const r = executeAnalysis(m, report(['crossings', 'period', 'bogus']), samples, []);
    expect(r.derived.crossings!.warnings.join(' ')).toMatch(/10 invalid or out-of-range/);
    expect(r.derived.bogus!.refusal?.code).toBe('UNKNOWN_OPERATOR');
    expect(Math.abs((r.derived.period!.value as { value: number }).value - 1)).toBeLessThan(0.03);
  });
});
