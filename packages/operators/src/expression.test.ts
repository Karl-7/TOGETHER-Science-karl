import { describe, expect, it } from 'vitest';
import {
  CONSTANTS, ExpressionError, FUNCTIONS, OPERATORS, RESERVED_NAMES, checkOperator, evaluate, evaluateAst,
  expressionSymbols, isConstantName, isFunctionName, parseExpression, runOperator, type Ast, type Scalar,
} from './index.js';

/** Members every plain object inherits from Object.prototype. None may act as a function or constant. */
const INHERITED = ['toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', '__defineGetter__', '__lookupGetter__'];

describe('expression names use own-property allowlists', () => {
  it('refuses inherited object members as function calls', () => {
    for (const name of [...INHERITED, 'constructor', '__proto__']) {
      expect(() => parseExpression(`${name}(1)`), name).toThrow(ExpressionError);
      expect(() => parseExpression(`${name}(1)`), name).toThrow(/Unknown function/);
    }
  });

  it('only the documented functions and constants exist', () => {
    expect(Object.keys(FUNCTIONS).sort()).toEqual(['abs', 'cos', 'exp', 'ln', 'log', 'log10', 'sin', 'sqrt', 'tan']);
    expect(Object.keys(CONSTANTS).sort()).toEqual(['e', 'pi']);
    for (const name of [...INHERITED, 'constructor', '__proto__']) {
      expect(isFunctionName(name), name).toBe(false);
      expect(isConstantName(name), name).toBe(false);
      expect(name in FUNCTIONS, name).toBe(false);
      expect(name in CONSTANTS, name).toBe(false);
    }
    expect(isFunctionName('sqrt')).toBe(true);
    expect(isConstantName('pi')).toBe(true);
    expect(Object.isFrozen(FUNCTIONS) && Object.isFrozen(CONSTANTS)).toBe(true);
  });

  it('refuses __proto__ as a symbol', () => {
    for (const name of RESERVED_NAMES) {
      expect(() => parseExpression(name), name).toThrow(/reserved name/);
      expect(() => parseExpression(`2*${name} + 1`), name).toThrow(/reserved name/);
      expect(() => evaluate(name, { [name]: 1 }), name).toThrow(ExpressionError);
    }
    // A hand-built tree cannot sneak a reserved symbol past the evaluator either.
    expect(() => evaluateAst({ type: 'sym', name: '__proto__' }, {})).toThrow(/reserved name/);
  });

  it('constructor and prototype are ordinary symbols that never resolve through inheritance', () => {
    for (const name of ['constructor', 'prototype']) {
      expect(expressionSymbols(parseExpression(`${name} + 1`)), name).toEqual([name]);
      expect(() => evaluate(name, {}), name).toThrow(/No value for symbol/);
      expect(evaluate(`${name} * 2`, { [name]: 4 }), name).toBe(8);
    }
  });

  it('treats inherited member names as ordinary free symbols without a value', () => {
    for (const name of [...INHERITED, 'constructor']) {
      expect(expressionSymbols(parseExpression(`${name} * 2`)), name).toEqual([name]);
      expect(() => evaluate(name, {}), name).toThrow(/No value for symbol/);
    }
  });

  it('resolves a symbol only from an own property of the value map', () => {
    expect(evaluate('toString + valueOf', { toString: 2, valueOf: 3 })).toBe(5);
    expect(evaluate('hasOwnProperty * 4', { hasOwnProperty: 0.5 })).toBe(2);
    const inherited = Object.create({ x: 7 }) as Record<string, number>;
    expect(() => evaluate('x', inherited)).toThrow(/No value for symbol "x"/);
    expect(() => evaluate('x', { x: 'one' } as unknown as Record<string, number>)).toThrow(/not a number/);
  });

  it('a value map cannot shadow the evaluator with prototype keys', () => {
    const map = JSON.parse('{"__proto__": {"x": 9}, "y": 1}') as Record<string, number>;
    expect(() => evaluate('x', map)).toThrow(/No value for symbol "x"/);
    expect(evaluate('y + pi', map)).toBeCloseTo(1 + Math.PI, 12);
  });

  it('special names: constants can be shadowed by declared values, functions cannot be symbols', () => {
    expect(evaluate('pi', {})).toBeCloseTo(Math.PI, 12);
    expect(evaluate('pi', { pi: 3 })).toBe(3);
    expect(evaluate('e', { e: 2 })).toBe(2);
    expect(expressionSymbols(parseExpression('e*x + pi'))).toEqual(['x']);
    expect(evaluate('sqrt + 1', { sqrt: 1 })).toBe(2);
    expect(() => parseExpression('_ + __x')).not.toThrow();
  });

  it('a hand-built call node for an unlisted function is refused', () => {
    const ast = { type: 'call', fn: 'toString', arg: { type: 'num', value: 1 } } as Ast;
    expect(() => evaluateAst(ast, {})).toThrow(/Unknown function "toString"/);
    const bad = { type: 'nope' } as unknown as Ast;
    expect(() => evaluateAst(bad, {})).toThrow(ExpressionError);
  });
});

describe('operator lookup uses own properties', () => {
  it('inherited names are unknown operators and never throw', () => {
    for (const name of [...INHERITED, 'constructor', '__proto__']) {
      expect(OPERATORS[name], name).toBeUndefined();
      expect(runOperator(name, {}).refusal?.code, name).toBe('UNKNOWN_OPERATOR');
      expect(checkOperator(name, {}).refusal?.code, name).toBe('UNKNOWN_OPERATOR');
    }
  });

  it('model_eval ignores inherited input and symbol names', () => {
    const model = {
      id: 'm', label: 'm', expression: 'toString * 2',
      output: { symbol: 'y', quantity: 'length', unit: 'm' },
      symbols: { toString: { quantity: 'length', unit: 'm' } },
      assumptions: [],
    };
    const r = runOperator('model_eval', { toString: { value: 3, unit: 'm' } }, { model });
    expect(r.refusal).toBeUndefined();
    expect((r.output as Scalar).value).toBe(6);
    // valueOf is neither an input nor a declared symbol: it must not resolve through the prototype.
    const missing = runOperator('model_eval', {}, { model: { ...model, expression: 'valueOf * 2', symbols: {} } });
    expect(missing.refusal?.code).toBe('MISSING_INPUT');
    const ctor = runOperator('model_eval', {}, { model: { ...model, expression: 'constructor * 2', symbols: {} } });
    expect(ctor.refusal?.code).toBe('MISSING_INPUT');
    const reserved = runOperator('model_eval', {}, { model: { ...model, expression: '__proto__ * 2' } });
    expect(reserved.refusal?.code).toBe('EXPRESSION_ERROR');
  });
});
