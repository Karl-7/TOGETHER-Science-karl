import { CONSTANTS, ExpressionError, evaluateAst, expressionSymbols, parseExpression, type Ast } from '@together/operators';

/**
 * A falsifiable hypothesis written in the safe expression grammar, e.g. "k*L^0.5".
 * `variable` is the controlled quantity (defaults to the one symbol that is neither a free parameter nor a
 * named constant). At most one free parameter: with more, small classroom data sets can fit almost anything.
 */
export interface Hypothesis {
  id: string;
  label: string;
  expression: string;
  freeParams: string[];
  author: string;
  variable?: string;
  /** Fixed values for other symbols, e.g. { g: 9.82 }. */
  constants?: Record<string, number>;
}

export interface DataPoint {
  x: number;
  y: number;
  /** Standard uncertainty of y, same unit as y. */
  sy?: number;
}

export interface CompiledHypothesis {
  hypothesis: Hypothesis;
  variable: string;
  param: string | null;
  /** Prediction at x for parameter value k (k is ignored when there is no free parameter). */
  f: (x: number, k: number) => number;
}

/** Problems that stop a hypothesis from being fitted, in plain language. Empty means valid. */
export function validateHypothesis(h: Hypothesis): string[] {
  try {
    compileHypothesis(h);
    return [];
  } catch (e) {
    return [e instanceof Error ? e.message : String(e)];
  }
}

export function compileHypothesis(h: Hypothesis): CompiledHypothesis {
  if (h.freeParams.length > 1) throw new ExpressionError('Use at most one free parameter (for example k).');
  let ast: Ast;
  try {
    ast = parseExpression(h.expression);
  } catch (e) {
    throw new ExpressionError(`"${h.expression}" is not a valid expression: ${e instanceof Error ? e.message : e}`);
  }
  const consts = h.constants ?? {};
  const syms = expressionSymbols(ast);
  const param = h.freeParams[0] ?? null;
  if (param !== null && !syms.includes(param)) throw new ExpressionError(`The free parameter "${param}" does not appear in "${h.expression}".`);
  const open = syms.filter((s) => s !== param && !(s in consts));
  let variable = h.variable;
  if (variable === undefined) {
    if (open.length > 1) throw new ExpressionError(`"${h.expression}" has several unknown symbols (${open.join(', ')}); name the variable or give values for the others.`);
    variable = open[0] ?? 'x';
  } else {
    const unknown = open.filter((s) => s !== variable);
    if (unknown.length) throw new ExpressionError(`No value for ${unknown.map((s) => `"${s}"`).join(', ')} in "${h.expression}".`);
  }
  if (variable in CONSTANTS) throw new ExpressionError(`"${variable}" is a built-in constant and cannot be the variable.`);
  const v = variable;
  const f = (x: number, k: number) => {
    const symbols: Record<string, number> = { ...consts, [v]: x };
    if (param !== null) symbols[param] = k;
    return evaluateAst(ast, symbols);
  };
  return { hypothesis: h, variable: v, param, f };
}

/**
 * Build a hypothesis from what a student typed. Every symbol other than the variable and the known constants
 * is the free parameter; more than one is refused.
 */
export function hypothesisFromExpression(
  expression: string,
  opts: { id: string; label: string; author: string; variable: string; constants?: Record<string, number> },
): { hypothesis?: Hypothesis; error?: string } {
  const text = expression.trim();
  if (!text) return { error: 'Write an expression first, for example k*L^0.5.' };
  let syms: string[];
  try {
    syms = expressionSymbols(parseExpression(text));
  } catch (e) {
    return { error: `Cannot read "${text}": ${e instanceof Error ? e.message : e}` };
  }
  const free = syms.filter((s) => s !== opts.variable && !(opts.constants && s in opts.constants));
  if (free.length > 1) return { error: `Use one unknown constant (like k), not ${free.length}: ${free.join(', ')}.` };
  const hypothesis: Hypothesis = { id: opts.id, label: opts.label, expression: text, freeParams: free, author: opts.author, variable: opts.variable };
  if (opts.constants && Object.keys(opts.constants).length) hypothesis.constants = opts.constants;
  const problems = validateHypothesis(hypothesis);
  return problems.length ? { error: problems[0] } : { hypothesis };
}

/** Readable form of an expression for labels: "k*L^0.5" -> "k·L^0.5", "sqrt(L)" -> "√(L)". */
export function prettyExpression(expr: string): string {
  return expr.replace(/\s+/g, '').replace(/\*/g, '·').replace(/sqrt\(/g, '√(');
}

/** Common starting hypotheses for a variable symbol, for students who prefer to choose rather than write. */
export function presetHypotheses(symbol: string, author = 'preset'): Hypothesis[] {
  const s = symbol;
  return [
    { id: 'const', label: 'Does not depend on ' + s, expression: 'k', freeParams: ['k'], author, variable: s },
    { id: 'linear', label: 'Proportional to ' + s, expression: `k*${s}`, freeParams: ['k'], author, variable: s },
    { id: 'sqrt', label: `Proportional to √${s}`, expression: `k*${s}^0.5`, freeParams: ['k'], author, variable: s },
    { id: 'square', label: `Proportional to ${s}²`, expression: `k*${s}^2`, freeParams: ['k'], author, variable: s },
  ];
}
