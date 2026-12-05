/**
 * Referee: hostile names in model expressions and units. Inherited object members (toString, constructor,
 * valueOf, hasOwnProperty, __proto__) must never resolve as functions, constants, symbols or units, and a
 * hostile name must fail with the product's own error type, never a TypeError from deep inside a lookup.
 */
import { describe, expect, it } from 'vitest';
import * as ops from '@together/operators';
import { checkExpressionDimensions, evaluateExpression, ExpressionError, expressionSymbols, parseExpression } from '../../packages/compiler/src/expression';
import { parseUnitLocal, UnitError as LocalUnitError } from '../../packages/compiler/src/dims';
import { parseUnit, tryParseUnit, UnitError, unitMatchesKind } from '@together/units';

const INHERITED = ['toString', 'constructor', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', '__defineGetter__', '__lookupGetter__'];

describe('operators interpreter (runtime grammar)', () => {
  it.each(INHERITED)('%s(1) is not a function', (name) => {
    expect(() => ops.parseExpression(`${name}(1)`)).toThrow(ops.ExpressionError);
    expect(() => ops.evaluate(`${name}(1)`, {})).toThrow(ops.ExpressionError);
    expect(ops.isFunctionName(name)).toBe(false);
    expect(ops.isConstantName(name)).toBe(false);
  });

  it.each(INHERITED)('%s as a bare symbol has no value unless the value map owns it', (name) => {
    expect(() => ops.evaluate(name, {})).toThrow(/No value/);
    expect(() => ops.evaluate(`2*${name}`, Object.create({ [name]: 5 }))).toThrow(/No value/);
    expect(ops.evaluate(`2*${name}`, { [name]: 5 })).toBe(10);
  });

  it('__proto__ is refused as a symbol at parse and evaluation time', () => {
    expect(() => ops.parseExpression('__proto__')).toThrow(/reserved/);
    expect(() => ops.parseExpression('1 + __proto__ * 2')).toThrow(/reserved/);
    const forged = { type: 'sym', name: '__proto__' } as ops.Ast;
    expect(() => ops.evaluateAst(forged, JSON.parse('{"__proto__": 3}'))).toThrow(/reserved/);
  });

  it('inherited symbols on a polluted Object.prototype do not leak into evaluation', () => {
    const proto = Object.prototype as Record<string, unknown>;
    proto.L = 99;
    try {
      expect(() => ops.evaluate('L', {})).toThrow(/No value/);
      expect(() => ops.evaluate('L', Object.create(null))).toThrow(/No value/);
    } finally {
      delete proto.L;
    }
  });

  it('a forged call node naming an inherited member is refused', () => {
    const forged = { type: 'call', fn: 'constructor', arg: { type: 'num', value: 1 } } as ops.Ast;
    expect(() => ops.evaluateAst(forged, {})).toThrow(ops.ExpressionError);
  });

  it('property access, strings, brackets, commas and assignment are not part of the grammar', () => {
    for (const src of ['a.constructor', 'constructor.constructor("return 1")()', "'x'", 'a[0]', 'sqrt(1,2)', 'a=1', 'a;b', '`x`', 'a=>1', 'new Date']) {
      expect(() => ops.parseExpression(src), src).toThrow(ops.ExpressionError);
    }
  });

  it('length and nesting limits hold (no stack overflow on hostile input)', () => {
    expect(() => ops.parseExpression('1+'.repeat(1500) + '1')).toThrow(ops.ExpressionError);
    expect(() => ops.parseExpression('('.repeat(500) + '1' + ')'.repeat(500))).toThrow(ops.ExpressionError);
    expect(() => ops.parseExpression('-'.repeat(1999) + '1')).not.toThrow(RangeError);
  });
});

describe('compiler expressions (units and dimensions on the same tree)', () => {
  it.each(INHERITED)('%s(1) is refused by the compiler parser', (name) => {
    expect(() => parseExpression(`${name}(1)`)).toThrow(ExpressionError);
  });

  it.each(INHERITED)('%s resolves only from own symbol values and declared units', (name) => {
    expect(() => evaluateExpression(name, {})).toThrow(ExpressionError);
    expect(evaluateExpression(`${name}+1`, { [name]: 1 })).toBe(2);
    expect(expressionSymbols(name)).toEqual([name]);
    const dim = checkExpressionDimensions(`${name}*2`, {});
    expect(dim.issues.map((i) => i.code)).toContain('EXPR_UNKNOWN_SYMBOL');
  });

  it('pi and e are constants only while the model does not declare them', () => {
    expect(evaluateExpression('pi', {})).toBeCloseTo(Math.PI);
    expect(evaluateExpression('pi', { pi: 3 })).toBe(3);
    expect(expressionSymbols('2*pi*e')).toEqual([]);
  });
});

describe('unit names', () => {
  it.each(INHERITED.concat('__proto__'))('compiler unit parser refuses "%s" with a UnitError', (name) => {
    expect(() => parseUnitLocal(name)).toThrow(LocalUnitError);
    expect(() => parseUnitLocal(`m/${name}`)).toThrow(LocalUnitError);
  });

  // FINDINGS science: packages/units resolves atoms through plain object literals, so an inherited member
  // name returns Object's own function and the parser then crashes with a TypeError. tryParseUnit, which
  // promises never to throw, throws, and unitMatchesKind and the conformance descriptor check crash with it.
  it.fails.each(INHERITED.concat('__proto__'))('@together/units refuses "%s" with a UnitError, and tryParseUnit never throws', (name) => {
    expect(() => parseUnit(name)).toThrow(UnitError);
    const r = tryParseUnit(name);
    expect(r.ok).toBe(false);
    expect(unitMatchesKind(name, 'length')).toBe(false);
  });

  it('ordinary unknown units already fail cleanly (control)', () => {
    expect(() => parseUnit('furlongs')).toThrow(UnitError);
    expect(tryParseUnit('furlongs').ok).toBe(false);
  });
});
