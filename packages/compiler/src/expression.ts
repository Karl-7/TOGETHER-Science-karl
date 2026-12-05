/**
 * Safe model expressions. There is one grammar for the whole product: parsing is delegated to
 * @together/operators (the interpreter the runtime uses), and this module adds evaluation with units and
 * dimension checking on the same tree. No eval, no Function, no property access.
 *
 * Grammar (from @together/operators)
 *   expr    := term (("+" | "-") term)*
 *   term    := unary (("*" | "/") unary)*
 *   unary   := ("+" | "-") unary | power
 *   power   := atom ("^" unary)?             right-associative; -2^2 = -(2^2)
 *   atom    := number | name | func "(" expr ")" | "(" expr ")"
 *   func    := sqrt | sin | cos | tan | exp | log | ln | log10 | abs   (log and ln are natural)
 *   Constants pi and e, unless the model declares a symbol of that name.
 */
import * as ops from '@together/operators';
import {
  type Dim, ZERO, divDim, dimEqLoose, formatDim, isDimensionless, mulDim, parseUnitLocal, powDim, UnitError,
} from './dims';

export type ExprNode =
  | { type: 'num'; value: number; pos: number }
  | { type: 'sym'; name: string; pos: number }
  | { type: 'neg'; arg: ExprNode; pos: number }
  | { type: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: ExprNode; right: ExprNode; pos: number }
  | { type: 'call'; fn: FnName; arg: ExprNode; pos: number };

export const FUNCTIONS = ['sqrt', 'sin', 'cos', 'tan', 'exp', 'log', 'ln', 'log10', 'abs'] as const;
export type FnName = (typeof FUNCTIONS)[number];
export const CONSTANTS: Readonly<Record<string, number>> = Object.freeze({ pi: Math.PI, e: Math.E });
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export class ExpressionError extends Error {
  /** Character position when known, else -1. */
  constructor(message: string, public readonly pos: number = -1) {
    super(message);
  }
}

type OpsAst =
  | { type: 'num'; value: number }
  | { type: 'sym'; name: string }
  | { type: 'neg'; arg: OpsAst }
  | { type: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: OpsAst; right: OpsAst }
  | { type: 'call'; fn: string; arg: OpsAst };

const opsParse = (ops as unknown as { parseExpression?: (src: string) => OpsAst }).parseExpression;

/** Parsed nodes carry pos 0 (the shared parser keeps no positions); -1 stays free for callers' synthetic nodes. */
function fromOps(a: OpsAst): ExprNode {
  switch (a.type) {
    case 'num': return { type: 'num', value: a.value, pos: 0 };
    case 'sym': return { type: 'sym', name: a.name, pos: 0 };
    case 'neg': return { type: 'neg', arg: fromOps(a.arg), pos: 0 };
    case 'bin': return { type: 'bin', op: a.op, left: fromOps(a.left), right: fromOps(a.right), pos: 0 };
    case 'call':
      if (!(FUNCTIONS as readonly string[]).includes(a.fn)) throw new ExpressionError(`Unknown function "${a.fn}"`);
      return { type: 'call', fn: a.fn as FnName, arg: fromOps(a.arg), pos: 0 };
  }
}

/** Teacher-facing wording for the shared parser's messages. */
function friendly(message: string): string {
  return message
    .replace(/\.$/, '')
    .replace(/^Expected "(.)"$/, 'Missing "$1"')
    .replace(/^Unexpected end of expression$/, 'The expression ends too early (unexpected end of expression)');
}

/** Parse an expression into a tree. Throws ExpressionError. */
export function parseExpression(src: string): ExprNode {
  if (typeof opsParse !== 'function') throw new ExpressionError('The expression parser is not available.');
  try {
    return fromOps(opsParse(src));
  } catch (e) {
    if (e instanceof ExpressionError) throw e;
    throw new ExpressionError(e instanceof Error ? friendly(e.message) : String(e));
  }
}

/** Symbols used by an expression, excluding the constants pi and e unless declared in `declared`. */
export function expressionSymbols(e: ExprNode | string, declared: Record<string, unknown> = {}): string[] {
  const tree = typeof e === 'string' ? parseExpression(e) : e;
  const out: string[] = [];
  const walk = (n: ExprNode): void => {
    if (n.type === 'sym') { if (!out.includes(n.name) && (own(declared, n.name) || !own(CONSTANTS, n.name))) out.push(n.name); }
    else if (n.type === 'neg' || n.type === 'call') walk(n.arg);
    else if (n.type === 'bin') { walk(n.left); walk(n.right); }
  };
  walk(tree);
  return out;
}

const FN: Record<FnName, (x: number) => number> = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, log: Math.log, ln: Math.log, log10: Math.log10, abs: Math.abs,
};

function evalTree(n: ExprNode, symbols: Record<string, number>): number {
  switch (n.type) {
    case 'num': return n.value;
    case 'sym': {
      if (own(symbols, n.name)) {
        const v = symbols[n.name];
        if (typeof v !== 'number') throw new ExpressionError(`"${n.name}" is not a number`);
        return v;
      }
      if (own(CONSTANTS, n.name)) return CONSTANTS[n.name]!;
      throw new ExpressionError(`No value for "${n.name}"`);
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
  const si: Record<string, number> = Object.create(null) as Record<string, number>;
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
      case 'sym': {
        const u = own(symbolUnits, n.name) ? symbolUnits[n.name] : undefined;
        if (u === undefined && own(CONSTANTS, n.name)) return { dim: ZERO, value: CONSTANTS[n.name] };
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
