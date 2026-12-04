import { describe, expect, it } from 'vitest';
import { parseExpression } from '@together/compiler';
import type { ModelSpec } from '@together/protocol';
import { speak } from './math';
import { analyseModel, residualOf, sweep } from './model';

const pendulum: ModelSpec = {
  id: 'small_angle',
  label: 'Simple pendulum',
  expression: '2*pi*sqrt(L/g)',
  output: { symbol: 'T', quantity: 'time', unit: 's' },
  symbols: {
    L: { quantity: 'length', unit: 'm', from: 'var:length' },
    g: { quantity: 'acceleration', unit: 'm/s^2', value: 9.82 },
  },
  assumptions: [],
};
const L = { value: 40, unit: 'cm', evidence: 'measured' as const, source: 'ruler' };

describe('speak', () => {
  it('reads the pendulum model aloud', () => {
    expect(`T equals ${speak(parseExpression('2*pi*sqrt(L/g)'))}`).toBe('T equals 2 pi times the square root of L over g');
  });
  it('uses squared and marks compound fractions', () => {
    expect(speak(parseExpression('g*T^2/(4*pi^2)'))).toBe('the fraction g times T squared, over 4 times pi squared, end fraction');
  });
});

describe('analyseModel', () => {
  it('evaluates with unit conversion and the model constant', () => {
    const s = analyseModel(pendulum, pendulum.expression, { L });
    expect(s.issues).toEqual([]);
    expect(s.theory).toBeCloseTo(2 * Math.PI * Math.sqrt(0.4 / 9.82), 6);
  });
  it('rejects a dimensionally invalid edit', () => {
    const s = analyseModel(pendulum, 'L + g', { L });
    expect(s.theory).toBeUndefined();
    expect(s.issues[0]?.message).toMatch(/Cannot add/);
  });
  it('rejects a result in the wrong unit for the output', () => {
    const s = analyseModel(pendulum, '2*pi*sqrt(L*g)', { L });
    expect(s.theory).toBeUndefined();
    expect(s.issues[0]?.message).toMatch(/but T is in s/);
  });
  it('reports parse errors and unknown symbols', () => {
    expect(analyseModel(pendulum, '2*pi*sqrt(L/g', { L }).issues[0]?.message).toMatch(/\)/);
    expect(analyseModel(pendulum, '2*pi*sqrt(L/m)', { L }).issues[0]?.message).toMatch(/"m" is not a declared symbol/);
  });
});

describe('residual and sweep', () => {
  it('converts the measured output and gives measured minus theory', () => {
    const s = analyseModel(pendulum, pendulum.expression, { L });
    const r = residualOf(pendulum, s.theory, { value: 1274, unit: 'ms', evidence: 'derived', source: 'x' })!;
    expect(r.measured).toBeCloseTo(1.274, 9);
    expect(r.residual).toBeCloseTo(1.274 - s.theory!, 9);
  });
  it('gives T an elasticity of one half in L', () => {
    const s = analyseModel(pendulum, pendulum.expression, { L });
    const sw = sweep(pendulum, s, { L }, 'L')!;
    expect(sw.elasticity).toBeCloseTo(0.5, 3);
    expect(sw.xs[0]).toBeCloseTo(10, 9);
    expect(sw.ys[sw.ys.length - 1]! > sw.ys[0]!).toBe(true);
  });
});
