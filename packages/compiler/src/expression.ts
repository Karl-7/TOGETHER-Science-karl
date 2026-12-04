/**
 * Safe model expressions: a small recursive-descent parser and interpreter. No eval, no Function.
 *
 * Grammar
 *   expr    := term (("+" | "-") term)*
 *   term    := unary (("*" | "/") unary)*
 *   unary   := ("+" | "-") unary | power
 *   power   := primary ("^" unary)?          right-associative; -2^2 = -(2^2)
 *   primary := number | "pi" | symbol | func "(" expr ")" | "(" expr ")"
 *   func    := sqrt | sin | cos | tan | exp | log | abs      (log is the natural logarithm)
 */
import {
  type Dim, ZERO, divDim, dimEqLoose, formatDim, isDimensionless, mulDim, parseUnitLocal, powDim, UnitError,
} from './dims';

export type ExprNode =
  | { type: 'num'; value: number; pos: number }
  | { type: 'sym'; name: string; pos: number }
  | { type: 'const'; name: 'pi'; pos: number }
  | { type: 'neg'; arg: ExprNode; pos: number }
  | { type: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: ExprNode; right: ExprNode; pos: number }
  | { type: 'call'; fn: FnName; arg: ExprNode; pos: number };

export const FUNCTIONS = ['sqrt', 'sin', 'cos', 'tan', 'exp', 'log', 'abs'] as const;
export type FnName = (typeof FUNCTIONS)[number];
const CONSTANTS = new Set(['pi']);

const MAX_LENGTH = 1000;
const MAX_DEPTH = 64;

export class ExpressionError extends Error {
  constructor(message: string, public readonly pos: number) {
    super(message);
  }
}

type Tok = { k: 'num'; v: number; pos: number } | { k: 'id'; v: string; pos: number } | { k: 'op'; v: string; pos: number } | { k: 'end'; pos: number };

function tokenize(src: string): Tok[] {
  if (src.length > MAX_LENGTH) throw new ExpressionError(`Expression is longer than ${MAX_LENGTH} characters`, 0);
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(src.slice(i));
    if (num) { out.push({ k: 'num', v: Number(num[0]), pos: i }); i += num[0].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) { out.push({ k: 'id', v: id[0], pos: i }); i += id[0].length; continue; }
    if ('+-*/^()'.includes(c)) { out.push({ k: 'op', v: c, pos: i }); i++; continue; }
    if (c === '·' || c === '×') { out.push({ k: 'op', v: '*', pos: i }); i++; continue; }
    throw new ExpressionError(`Unexpected character "${c}" at position ${i + 1}`, i);
  }
  out.push({ k: 'end', pos: src.length });
  return out;
}

/** Parse an expression into a tree. Throws ExpressionError with a position. */
export function parseExpression(src: string): ExprNode {
  const toks = tokenize(src);
  let p = 0;
  let depth = 0;
  const peek = () => toks[p]!;
  const isOp = (v: string) => { const t = peek(); return t.k === 'op' && t.v === v; };
  const enter = (pos: number) => { if (++depth > MAX_DEPTH) throw new ExpressionError('Expression is nested too deeply', pos); };

  function expr(): ExprNode {
    let left = term();
    while (isOp('+') || isOp('-')) {
      const t = toks[p++]! as { v: '+' | '-'; pos: number };
      left = { type: 'bin', op: t.v, left, right: term(), pos: t.pos };
    }
    return left;
  }
  function term(): ExprNode {
    let left = unary();
    while (isOp('*') || isOp('/')) {
      const t = toks[p++]! as { v: '*' | '/'; pos: number };
      left = { type: 'bin', op: t.v, left, right: unary(), pos: t.pos };
    }
    return left;
  }
  function unary(): ExprNode {
    const t = peek();
    if (isOp('-') || isOp('+')) {
      p++;
      enter(t.pos);
      const arg = unary();
      depth--;
      return t.k === 'op' && t.v === '-' ? { type: 'neg', arg, pos: t.pos } : arg;
    }
    return power();
  }
  function power(): ExprNode {
    const base = primary();
    if (isOp('^')) {
      const t = toks[p++]!;
      enter(t.pos);
      const right = unary();
      depth--;
      return { type: 'bin', op: '^', left: base, right, pos: t.pos };
    }
    return base;
  }
  function primary(): ExprNode {
    const t = toks[p]!;
    if (t.k === 'num') { p++; return { type: 'num', value: t.v, pos: t.pos }; }
    if (t.k === 'id') {
      p++;
      if ((FUNCTIONS as readonly string[]).includes(t.v)) {
        if (!isOp('(')) throw new ExpressionError(`${t.v} needs brackets, e.g. ${t.v}(x)`, t.pos);
        p++;
        enter(t.pos);
        const arg = expr();
        depth--;
        if (!isOp(')')) throw new ExpressionError(`Missing ")" after ${t.v}(`, peek().pos);
        p++;
        return { type: 'call', fn: t.v as FnName, arg, pos: t.pos };
      }
      if (isOp('(')) throw new ExpressionError(`"${t.v}" is not an allowed function (use ${FUNCTIONS.join(', ')})`, t.pos);
      if (CONSTANTS.has(t.v)) return { type: 'const', name: 'pi', pos: t.pos };
      return { type: 'sym', name: t.v, pos: t.pos };
    }
    if (t.k === 'op' && t.v === '(') {
      p++;
      enter(t.pos);
      const e = expr();
      depth--;
      if (!isOp(')')) throw new ExpressionError(`Missing ")" at position ${peek().pos + 1}`, peek().pos);
      p++;
      return e;
    }
    if (t.k === 'end') throw new ExpressionError('Expression ends too early', t.pos);
    throw new ExpressionError(`Unexpected "${t.k === 'op' ? t.v : ''}" at position ${t.pos + 1}`, t.pos);
  }

  const tree = expr();
  if (peek().k !== 'end') throw new ExpressionError(`Unexpected text at position ${peek().pos + 1}`, peek().pos);
  return tree;
}

/** Symbols used by an expression (excluding constants), in first-use order. */
export function expressionSymbols(e: ExprNode | string): string[] {
  const tree = typeof e === 'string' ? parseExpression(e) : e;
  const out: string[] = [];
  const walk = (n: ExprNode): void => {
    if (n.type === 'sym') { if (!out.includes(n.name)) out.push(n.name); }
    else if (n.type === 'neg' || n.type === 'call') walk(n.arg);
    else if (n.type === 'bin') { walk(n.left); walk(n.right); }
  };
  walk(tree);
  return out;
}

const FN: Record<FnName, (x: number) => number> = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, log: Math.log, abs: Math.abs,
};

function evalTree(n: ExprNode, symbols: Record<string, number>): number {
  switch (n.type) {
    case 'num': return n.value;
    case 'const': return Math.PI;
    case 'sym': {
      if (!Object.prototype.hasOwnProperty.call(symbols, n.name)) throw new ExpressionError(`No value for "${n.name}"`, n.pos);
      const v = symbols[n.name];
      if (typeof v !== 'number') throw new ExpressionError(`"${n.name}" is not a number`, n.pos);
      return v;
    }
    case 'neg': return -evalTree(n.arg, symbols);
    case 'call': return FN[n.fn](evalTree(n.arg, symbols));
    case 'bin': {
      const a = evalTree(n.left, symbols);
      const b = evalTree(n.right, symbols);
      switch (n.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return a / b;
        case '^': return a ** b;
      }
    }
  }
}

/** Evaluate with plain numbers. NaN/Infinity propagate (e.g. sqrt(-1)); missing symbols throw. */
export function evaluateExpression(expr: string | ExprNode, symbols: Record<string, number>): number {
  return evalTree(typeof expr === 'string' ? parseExpression(expr) : expr, symbols);
}

/**
 * Evaluate with units: each symbol is converted to SI before evaluation and the result is returned in
 * `outputUnit`. Example: L = 40 cm, g = 9.82 m/s^2, "2*pi*sqrt(L/g)" -> 1.268 in "s".
 */
export function evaluateQuantity(
  expr: string | ExprNode,
  symbols: Record<string, { value: number; unit: string }>,
  outputUnit: string,
): number {
  const si: Record<string, number> = {};
  for (const [k, q] of Object.entries(symbols)) {
    const u = parseUnitLocal(q.unit);
    si[k] = q.value * u.scale + u.offset;
  }
  const v = evaluateExpression(expr, si);
  const out = parseUnitLocal(outputUnit);
  return (v - out.offset) / out.scale;
}

// ---------------------------------------------------------------------------------------------
// Dimension checking
// ---------------------------------------------------------------------------------------------

export interface DimIssue {
  code: 'EXPR_DIMENSION_MISMATCH' | 'EXPR_FUNCTION_ARGUMENT' | 'EXPR_EXPONENT' | 'EXPR_UNKNOWN_SYMBOL' | 'EXPR_UNIT_UNKNOWN' | 'AFFINE_TEMPERATURE';
  message: string;
  pos: number;
}

export interface DimResult {
  /** Dimension of the result; undefined if it could not be determined. */
  dim?: Dim;
  /** SI form of the result dimension, e.g. "s". */
  unit?: string;
  issues: DimIssue[];
}

type DimVal = { dim: Dim; value?: number; affine?: string } | undefined;

/**
 * Dimension-check an expression given the units of its symbols. `2*pi*sqrt(L/g)` with L in m and g in
 * m/s^2 gives s. Angles are treated as dimensionless (SI), so sin(w*t) with w in rad/s is accepted.
 */
export function checkExpressionDimensions(expr: string | ExprNode, symbolUnits: Record<string, string>): DimResult {
  const tree = typeof expr === 'string' ? parseExpression(expr) : expr;
  const issues: DimIssue[] = [];
  const name = (v: DimVal) => (v ? formatDim(v.dim) : '?');

  const visit = (n: ExprNode): DimVal => {
    switch (n.type) {
      case 'num': return { dim: ZERO, value: n.value };
      case 'const': return { dim: ZERO, value: Math.PI };
      case 'sym': {
        const u = symbolUnits[n.name];
        if (u === undefined) { issues.push({ code: 'EXPR_UNKNOWN_SYMBOL', message: `"${n.name}" is not a declared symbol`, pos: n.pos }); return undefined; }
        try {
          const p = parseUnitLocal(u);
          return { dim: p.dim, affine: p.offset !== 0 ? n.name : undefined };
        } catch {
          issues.push({ code: 'EXPR_UNIT_UNKNOWN', message: `Unit "${u}" of "${n.name}" is not recognised`, pos: n.pos });
          return undefined;
        }
      }
      case 'neg': {
        const a = visit(n.arg);
        return a && { ...a, value: a.value === undefined ? undefined : -a.value };
      }
      case 'call': {
        const a = visit(n.arg);
        if (a?.affine) affine(a.affine, n.pos, `${n.fn}()`);
        if (!a) return undefined;
        const value = a.value === undefined ? undefined : FN[n.fn](a.value);
        if (n.fn === 'sqrt') return { dim: powDim(a.dim, 0.5), value };
        if (n.fn === 'abs') return { dim: a.dim, value, affine: a.affine };
        if (!isDimensionless(a.dim)) {
          issues.push({ code: 'EXPR_FUNCTION_ARGUMENT', message: `${n.fn}() needs a plain number or angle, but its argument is in ${name(a)}`, pos: n.pos });
        }
        return { dim: ZERO, value };
      }
      case 'bin': {
        const a = visit(n.left);
        const b = visit(n.right);
        if (n.op === '+' || n.op === '-') {
          if (a && b && !dimEqLoose(a.dim, b.dim)) {
            issues.push({ code: 'EXPR_DIMENSION_MISMATCH', message: `Cannot ${n.op === '+' ? 'add' : 'subtract'} ${name(a)} and ${name(b)}`, pos: n.pos });
          }
          const value = a?.value !== undefined && b?.value !== undefined ? (n.op === '+' ? a.value + b.value : a.value - b.value) : undefined;
          // Differences of the same affine temperature are fine; sums are not.
          if (n.op === '+' && a?.affine && b?.affine) affine(a.affine, n.pos, 'a sum');
          const base = a ?? b;
          return base && { dim: base.dim, value, affine: n.op === '+' ? a?.affine ?? b?.affine : undefined };
        }
        if (a?.affine) affine(a.affine, n.pos, n.op === '^' ? 'a power' : 'a product or ratio');
        if (b?.affine) affine(b.affine, n.pos, n.op === '^' ? 'a power' : 'a product or ratio');
        if (n.op === '^') {
          if (b && !isDimensionless(b.dim)) issues.push({ code: 'EXPR_EXPONENT', message: `An exponent must be a plain number, not ${name(b)}`, pos: n.pos });
          if (!a) return undefined;
          if (isDimensionless(a.dim)) return { dim: ZERO, value: a.value !== undefined && b?.value !== undefined ? a.value ** b.value : undefined };
          if (b?.value === undefined) {
            issues.push({ code: 'EXPR_EXPONENT', message: `${name(a)} can only be raised to a fixed number`, pos: n.pos });
            return undefined;
          }
          return { dim: powDim(a.dim, b.value), value: a.value !== undefined ? a.value ** b.value : undefined };
        }
        if (!a || !b) return undefined;
        const value = a.value !== undefined && b.value !== undefined ? (n.op === '*' ? a.value * b.value : a.value / b.value) : undefined;
        return { dim: n.op === '*' ? mulDim(a.dim, b.dim) : divDim(a.dim, b.dim), value };
      }
    }
  };
  const reported = new Set<string>();
  function affine(sym: string, pos: number, where: string) {
    if (reported.has(sym)) return;
    reported.add(sym);
    issues.push({ code: 'AFFINE_TEMPERATURE', message: `"${sym}" is in degrees Celsius/Fahrenheit, which cannot be used in ${where}; use kelvin (K)`, pos });
  }

  const r = visit(tree);
  return { dim: r?.dim, unit: r ? formatDim(r.dim) : undefined, issues };
}

export { UnitError };
