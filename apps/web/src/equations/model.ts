// Pure model maths for Live Equations: unit-checked evaluation, residuals and sensitivity sweeps.
import type { ModelSpec } from '@together/protocol';
import { checkExpressionDimensions, evaluateQuantity, ExpressionError, expressionSymbols, parseExpression, type ExprNode } from '@together/compiler';
import { convert, prettyUnit } from '@together/units';

export type Evidence = 'measured' | 'derived' | 'predicted' | 'illustrative';

/** One symbol's value and where it came from. `source` is a short human description. */
export interface SymbolValue {
  value: number;
  unit: string;
  evidence: Evidence;
  source: string;
}
export type SymbolValues = Record<string, SymbolValue>;

export interface ExpressionIssue {
  message: string;
  /** Character position in the expression, when known. */
  pos?: number;
}

export interface ModelState {
  tree?: ExprNode;
  /** Symbols used by the expression (excluding pi), in first-use order. */
  inputs: string[];
  issues: ExpressionIssue[];
  /** Theory value in the output unit, when the expression is valid and every input has a value. */
  theory?: number;
  missing: string[];
}

/** Input values: the caller's values first, then constants declared in the model. */
export function resolveInputs(model: ModelSpec, values: SymbolValues): SymbolValues {
  const out: SymbolValues = {};
  for (const [name, s] of Object.entries(model.symbols)) {
    const v = values[name];
    if (v) out[name] = v;
    else if (s.value !== undefined) out[name] = { value: s.value, unit: s.unit, evidence: 'predicted', source: 'Model constant' };
  }
  for (const [name, v] of Object.entries(values)) if (!(name in out) && name !== model.output.symbol) out[name] = v;
  return out;
}

/** Parse, dimension-check against the output unit, and evaluate. */
export function analyseModel(model: ModelSpec, expression: string, values: SymbolValues): ModelState {
  let tree: ExprNode;
  try {
    tree = parseExpression(expression);
  } catch (e) {
    const pos = e instanceof ExpressionError && e.pos >= 0 ? e.pos : undefined;
    return { inputs: [], issues: [{ message: e instanceof Error ? e.message : String(e), pos }], missing: [] };
  }
  const inputs = expressionSymbols(tree, model.symbols);
  const resolved = resolveInputs(model, values);
  const units: Record<string, string> = {};
  for (const name of inputs) {
    const u = resolved[name]?.unit ?? model.symbols[name]?.unit;
    if (u !== undefined && (name in model.symbols || name in resolved)) units[name] = u;
  }
  const dims = checkExpressionDimensions(tree, units);
  const issues: ExpressionIssue[] = dims.issues.map((i) => ({ message: i.message, pos: i.pos }));
  if (!issues.length) {
    // Compare the result with the output unit by asking the checker to subtract the two.
    const OUT = '__output__';
    const vs = checkExpressionDimensions({ type: 'bin', op: '-', left: tree, right: { type: 'sym', name: OUT, pos: 0 }, pos: -1 }, { ...units, [OUT]: model.output.unit });
    if (vs.issues.some((i) => i.code === 'EXPR_DIMENSION_MISMATCH')) {
      issues.push({ message: `The result comes out in ${prettyUnit(dims.unit ?? '?')}, but ${model.output.symbol} is in ${prettyUnit(model.output.unit)}.` });
    }
  }
  const missing = inputs.filter((n) => !resolved[n]);
  let theory: number | undefined;
  if (!issues.length && !missing.length) {
    const t = theoryAt(tree, model.output.unit, resolved, inputs);
    if (Number.isFinite(t)) theory = t;
    else issues.push({ message: 'The expression has no real value for these inputs (for example a square root of a negative number).' });
  }
  return { tree, inputs, issues, theory, missing };
}

function theoryAt(tree: ExprNode, outputUnit: string, resolved: SymbolValues, inputs: string[], override?: { name: string; value: number }): number {
  const q: Record<string, { value: number; unit: string }> = {};
  for (const n of inputs) {
    const v = resolved[n]!;
    q[n] = { value: override && override.name === n ? override.value : v.value, unit: v.unit };
  }
  try {
    return evaluateQuantity(tree, q, outputUnit);
  } catch {
    return Number.NaN;
  }
}

/** Measured output converted to the output unit, and the residual measured − theory. */
export function residualOf(model: ModelSpec, theory: number | undefined, measured: SymbolValue | undefined) {
  if (!measured) return undefined;
  let m: number;
  try {
    m = convert(measured.value, measured.unit, model.output.unit);
  } catch {
    return undefined;
  }
  if (theory === undefined) return { measured: m };
  const residual = m - theory;
  return { measured: m, residual, relative: theory !== 0 ? residual / theory : undefined };
}

export interface Sweep {
  name: string;
  unit: string;
  xs: number[];
  ys: number[];
  current: { x: number; y: number };
  /** Relative sensitivity: % change in the output per 1% change in this symbol. */
  elasticity?: number;
}

/** Output against one symbol from 25% to 200% of its current value (both sides of zero if it is zero). */
export function sweep(model: ModelSpec, state: ModelState, values: SymbolValues, name: string, points = 48): Sweep | undefined {
  if (!state.tree || state.theory === undefined) return undefined;
  const resolved = resolveInputs(model, values);
  const v = resolved[name];
  if (!v) return undefined;
  const x0 = v.value;
  const [lo, hi] = x0 === 0 ? [-1, 1] : x0 > 0 ? [x0 * 0.25, x0 * 2] : [x0 * 2, x0 * 0.25];
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < points; i++) {
    const x = lo + ((hi - lo) * i) / (points - 1);
    const y = theoryAt(state.tree, model.output.unit, resolved, state.inputs, { name, value: x });
    if (Number.isFinite(y)) { xs.push(x); ys.push(y); }
  }
  const up = theoryAt(state.tree, model.output.unit, resolved, state.inputs, { name, value: x0 * 1.001 });
  const down = theoryAt(state.tree, model.output.unit, resolved, state.inputs, { name, value: x0 * 0.999 });
  const elasticity = x0 !== 0 && state.theory !== 0 && Number.isFinite(up) && Number.isFinite(down) ? (up - down) / (0.002 * state.theory) : undefined;
  return { name, unit: v.unit, xs, ys, current: { x: x0, y: state.theory }, elasticity };
}
