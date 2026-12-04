import { describe, expect, it } from 'vitest';
import { evaluate as opsEvaluate, parseExpression as opsParse } from '@together/operators';
import { checkExpressionDimensions, evaluateExpression, evaluateQuantity, ExpressionError, expressionSymbols, parseExpression } from './expression';

describe('evaluateExpression', () => {
  it('follows precedence and associativity', () => {
    expect(evaluateExpression('1 + 2 * 3', {})).toBe(7);
    expect(evaluateExpression('(1 + 2) * 3', {})).toBe(9);
    expect(evaluateExpression('2 ^ 3 ^ 2', {})).toBe(512);
    expect(evaluateExpression('-2 ^ 2', {})).toBe(-4);
    expect(evaluateExpression('2 ^ -1', {})).toBe(0.5);
    expect(evaluateExpression('8 / 4 / 2', {})).toBe(1);
    expect(evaluateExpression('1.5e3 - .5', {})).toBe(1499.5);
  });

  it('evaluates the pendulum model', () => {
    expect(evaluateExpression('2*pi*sqrt(L/g)', { L: 0.4, g: 9.82 })).toBeCloseTo(1.2681, 4);
  });

  it('supports the allowed functions', () => {
    expect(evaluateExpression('sin(pi/2) + cos(0) + tan(0) + exp(0) + log(exp(2)) + abs(-3)', {})).toBeCloseTo(8, 12);
  });

  it('rejects anything outside the grammar', () => {
    expect(() => parseExpression('alert(1)')).toThrow(ExpressionError);
    expect(() => parseExpression('toString(1)')).toThrow(ExpressionError);
    expect(() => parseExpression('constructor.constructor')).toThrow(ExpressionError);
    expect(() => parseExpression('x; y')).toThrow(/Unexpected character/);
    expect(() => parseExpression('(1 + 2')).toThrow(/Missing "\)"/);
    expect(() => parseExpression('1 +')).toThrow(/end of expression/);
    expect(() => parseExpression('('.repeat(200) + '1' + ')'.repeat(200))).toThrow(/nested too deeply/);
  });

  it('uses the same grammar as the runtime interpreter (@together/operators)', () => {
    const accept = ['2*pi*sqrt(L/g)', 'ln(x) + log10(x) + log(x)', 'e^2', '-2^2', '2^-1', '.5e1', 'abs(-x) * (x - 1)', ' x\t+\n1 '];
    const reject = ['2·x', '2×x', 'x; y', 'sqrt 4', 'f(x)', '1 +', '', 'a.b', 'x[0]', '"s"', '2 ** 3'];
    const syms = { x: 2.5, L: 0.4, g: 9.82 };
    for (const src of accept) {
      expect(() => opsParse(src), src).not.toThrow();
      expect(evaluateExpression(src, syms), src).toBeCloseTo(opsEvaluate(src, syms), 12);
    }
    for (const src of reject) {
      expect(() => opsParse(src), src).toThrow();
      expect(() => parseExpression(src), src).toThrow(ExpressionError);
    }
  });

  it('constants pi and e give way to declared symbols of the same name', () => {
    expect(evaluateExpression('e', {})).toBeCloseTo(Math.E, 15);
    expect(evaluateExpression('e', { e: 0.5 })).toBe(0.5);
    expect(expressionSymbols('e*x + pi')).toEqual(['x']);
    expect(expressionSymbols('e*x', { e: {} })).toEqual(['e', 'x']);
    expect(checkExpressionDimensions('exp(-t/tau) * e', { t: 's', tau: 's' }).issues).toEqual([]);
  });

  it('never reads inherited properties as symbols', () => {
    expect(() => evaluateExpression('toString', {})).toThrow(/No value/);
    expect(() => evaluateExpression('constructor', {})).toThrow(/No value/);
    expect(() => evaluateExpression('x', {})).toThrow(/No value for "x"/);
  });

  it('lists symbols without constants', () => {
    expect(expressionSymbols('2*pi*sqrt(L/g) + L')).toEqual(['L', 'g']);
  });
});

describe('evaluateQuantity', () => {
  it('converts inputs to SI and the result to the output unit', () => {
    const T = evaluateQuantity('2*pi*sqrt(L/g)', { L: { value: 40, unit: 'cm' }, g: { value: 9.82, unit: 'm/s^2' } }, 'ms');
    expect(T).toBeCloseTo(1268.1, 1);
  });
});

describe('checkExpressionDimensions', () => {
  it('2*pi*sqrt(L/g) with L in m and g in m/s^2 is a time', () => {
    const r = checkExpressionDimensions('2*pi*sqrt(L/g)', { L: 'm', g: 'm/s^2' });
    expect(r.issues).toEqual([]);
    expect(r.unit).toBe('s');
  });

  it('is unit-scale independent (mm and cm still give a time)', () => {
    expect(checkExpressionDimensions('2*pi*sqrt(L/g)', { L: 'mm', g: 'cm/s^2' }).unit).toBe('s');
  });

  it('rejects adding different dimensions', () => {
    const r = checkExpressionDimensions('L + t', { L: 'm', t: 's' });
    expect(r.issues[0]?.code).toBe('EXPR_DIMENSION_MISMATCH');
    expect(r.issues[0]?.message).toBe('Cannot add m and s');
  });

  it('requires plain numbers inside sin/exp/log', () => {
    expect(checkExpressionDimensions('sin(L)', { L: 'm' }).issues[0]?.code).toBe('EXPR_FUNCTION_ARGUMENT');
    expect(checkExpressionDimensions('A*sin(2*pi*f*t)', { A: 'mm', f: 'Hz', t: 's' }).issues).toEqual([]);
    expect(checkExpressionDimensions('sin(w*t)', { w: 'rad/s', t: 's' }).issues).toEqual([]);
  });

  it('allows fixed powers of dimensioned values only', () => {
    expect(checkExpressionDimensions('L^2', { L: 'm' }).unit).toBe('m^2');
    expect(checkExpressionDimensions('L^n', { L: 'm', n: '1' }).issues[0]?.code).toBe('EXPR_EXPONENT');
    expect(checkExpressionDimensions('2^t', { t: 's' }).issues[0]?.code).toBe('EXPR_EXPONENT');
  });

  it('flags degrees Celsius in products and ratios but allows differences', () => {
    const r = checkExpressionDimensions('p*V/(n*R*T)', { p: 'Pa', V: 'm^3', n: 'mol', R: 'J/mol/K', T: 'degC' });
    expect(r.issues.map((i) => i.code)).toContain('AFFINE_TEMPERATURE');
    expect(checkExpressionDimensions('T2 - T1', { T1: 'degC', T2: 'degC' }).issues).toEqual([]);
    expect(checkExpressionDimensions('p*V/(n*R*T)', { p: 'Pa', V: 'm^3', n: 'mol', R: 'J/mol/K', T: 'K' }).unit).toBe('1');
  });

  it('reports undeclared symbols', () => {
    expect(checkExpressionDimensions('L/g', { L: 'm' }).issues[0]?.code).toBe('EXPR_UNKNOWN_SYMBOL');
  });
});
