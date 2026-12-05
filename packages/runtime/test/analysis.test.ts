import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, parseManifest } from '@together/compiler';
import type { Trial } from '@together/protocol';
import { buildProfile, DEFAULT_MODULES, executeAnalysis, generateSynthetic } from '../src';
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

  it('refuses a per-trial summary as a trial value, and aggregates once summary_stat picks the statistic', () => {
    const samples = [0, 1, 2].flatMap((k) => generateSynthetic({ kind: 'oscillation', periodS: 1.5, rateHz: 20, seed: k + 1 }, 0, 100));
    const trials = [0, 1, 2].map((k) => trial(`t${k + 1}`, k + 1, [k * 100, (k + 1) * 100], 0.5 + k * 0.1));
    const direct = manifest([
      { id: 'sum', op: 'robust_summary', inputs: { signal: 'channel:tof.min_distance' } },
      { id: 'agg', op: 'trial_aggregate', inputs: { trials: 'node:sum' }, params: { by: ['length'] } },
    ]);
    const r1 = executeAnalysis(direct, report(['sum', 'agg']), samples, trials);
    expect(r1.derived.agg!.refusal?.code).toBe('SUMMARY_NOT_SCALAR');
    expect(r1.derived.agg!.refusal?.message).toMatch(/summary_stat/);
    const picked = manifest([
      { id: 'sum', op: 'robust_summary', inputs: { signal: 'channel:tof.min_distance' } },
      { id: 'mean', op: 'summary_stat', inputs: { summary: 'node:sum' }, params: { stat: 'mean' } },
      { id: 'agg', op: 'trial_aggregate', inputs: { trials: 'node:mean' }, params: { by: ['length'] } },
    ]);
    const r2 = executeAnalysis(picked, report(['sum', 'mean', 'agg']), samples, trials);
    expect(r2.derived.agg!.refusal).toBeUndefined();
    expect((r2.derived.agg!.value as { groups: unknown[] }).groups).toHaveLength(3);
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

  it('runs the pendulum package: per-trial period, aggregate T vs L, and the model comparison', () => {
    const yaml = readFileSync(fileURLToPath(new URL('../../../experiments/mechanics.pendulum-period/experiment.yaml', import.meta.url)), 'utf8');
    const { manifest: m, diagnostics } = parseManifest(yaml);
    expect(m, JSON.stringify(diagnostics)).toBeDefined();
    const station = buildProfile({ stationId: 'rehearsal', label: 'Rehearsal', transport: 'synthetic', channels: DEFAULT_MODULES[0]!.channels.map((c) => ({ ...c, rateHz: 15 })) });
    const rep = compile(m!, { station, registry: DEFAULT_MODULES });
    expect(rep.plan).toEqual(expect.arrayContaining(['passes', 'period', 'model_period', 'residual', 'by_length', 'power_law']));

    const lengths = [0.3, 0.5, 0.8];
    const n = 20 * 30; // 20 s at 30 Hz per trial
    const samples = lengths.flatMap((L, i) => generateSynthetic({ kind: 'pendulum-pass', lengthM: L, rateHz: 30, noiseMm: 2, seed: i + 1 }, 0, n));
    const trials = lengths.map((L, i) => ({
      ...trial(`t${i + 1}`, i + 1, [i * n, (i + 1) * n] as [number, number], L),
      conditions: {},
      manual: { length: { value: L, unit: 'm', instrument: 'ruler' } },
    }));
    const r = executeAnalysis(m!, rep, samples, trials);
    const T = (L: number) => 2 * Math.PI * Math.sqrt(L / 9.82);

    lengths.forEach((L, i) => {
      const measured = r.derived.period!.byTrial![`t${i + 1}`] as { value: number };
      const model = r.derived.model_period!.byTrial![`t${i + 1}`] as { value: number };
      expect(Math.abs(measured.value - T(L))).toBeLessThan(0.01);
      expect(model.value).toBeCloseTo(T(L), 6);
      expect(Math.abs((r.derived.residual!.byTrial![`t${i + 1}`] as { value: number }).value)).toBeLessThan(0.01);
    });
    const agg = r.derived.by_length!;
    expect(agg.scope).toBe('across-trials');
    expect(agg.refusal).toBeUndefined();
    const groups = (agg.value as { groups: { conditions: { length: number }; mean: number }[] }).groups;
    expect(groups.map((g) => g.conditions.length).sort()).toEqual(lengths);
    groups.forEach((g) => expect(Math.abs(g.mean - T(g.conditions.length))).toBeLessThan(0.01));
    expect(r.evidence).toMatchObject({ period: 'derived', model_period: 'predicted', residual: 'derived', by_length: 'derived' });
    expect(r.derived.power_law!.scope).toBe('across-trials');
    expect(r.derived.power_law!.refusal).toBeUndefined();
    expect(Math.abs((r.derived.power_law!.value as { exponent: { value: number } }).exponent.value - 0.5)).toBeLessThan(0.02);
  });
});
