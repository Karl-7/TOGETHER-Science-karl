/** The operator registry and the single entry point that validates inputs and params before running. */
import { QuantityKind } from '@together/protocol';
import { moving_median, quality_classify, resample_uniform, unit_convert, windowOp } from './ops/basic.js';
import { peak_detect, period_estimate, robust_summary, summary_stat, threshold_events, zero_crossings } from './ops/events.js';
import { linear_fit, model_eval, power_fit, residual, trial_aggregate } from './ops/fits.js';
import { grid_min, grid_select_zone, grid_to_points } from './ops/grid.js';
import { derivative, fft } from './ops/signal.js';
import { checkKind, checkSameDimension } from './unitCheck.js';
import {
  refuse, shapeAccepts, shapeOf, unitOf, xUnitOf,
  type InputSpec, type InputUnits, type OperatorDef, type OperatorResult, type OperatorValue, type Refusal,
} from './types.js';

const ALL: OperatorDef[] = [
  unit_convert, windowOp, resample_uniform, moving_median, robust_summary, threshold_events, zero_crossings,
  peak_detect, period_estimate, linear_fit, power_fit, derivative, fft, model_eval, residual, trial_aggregate,
  quality_classify, grid_select_zone, grid_min, grid_to_points, summary_stat,
];

/** Operator table with no prototype: `OPERATORS['toString']` is undefined, never an inherited member. */
export const OPERATORS: Readonly<Record<string, OperatorDef>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, OperatorDef>, Object.fromEntries(ALL.map((op) => [op.id, op]))),
);

export const OPERATOR_IDS = ALL.map((op) => op.id);

function specFor(op: OperatorDef, name: string): InputSpec | undefined {
  const s = op.inputs.find((i) => i.name === name);
  if (s) return s;
  return op.extraInputs ? { ...op.extraInputs, name } : undefined;
}

/** Check one input's dimension rule against the unit map. Null when it passes. */
function checkDimension(spec: InputSpec, units: InputUnits): Refusal | null {
  const unit = units[spec.name];
  if (unit === undefined || spec.dimension === 'any') return null;
  if (spec.dimension.startsWith('same-as:')) {
    const other = units[spec.dimension.slice('same-as:'.length)];
    if (other === undefined) return null;
    const c = checkSameDimension(unit, other);
    return c.ok ? null : { code: c.unknown ? 'UNKNOWN_UNIT' : 'UNIT_MISMATCH', message: `Input "${spec.name}" (${unit}) must have the same dimension as ${spec.dimension.slice(8)} (${other}). ${c.message}` };
  }
  const kind = QuantityKind.safeParse(spec.dimension);
  if (!kind.success) return null;
  const c = checkKind(unit, kind.data);
  return c.ok ? null : { code: c.unknown ? 'UNKNOWN_UNIT' : 'UNIT_MISMATCH', message: `Input "${spec.name}" must be a ${kind.data} quantity. ${c.message}` };
}

export interface OperatorCheck {
  ok: boolean;
  /** Output unit when every check passed. */
  unit?: string;
  refusal?: Refusal;
  warnings: string[];
}

/**
 * Static check without data (for the compiler): operator exists, params are valid, required inputs
 * are named, dimension rules hold for the given units, and the output unit rule.
 */
export function checkOperator(id: string, inputUnits: InputUnits, params: unknown = {}): OperatorCheck {
  const op = OPERATORS[id];
  if (!op) return { ok: false, warnings: [], refusal: { code: 'UNKNOWN_OPERATOR', message: `No vetted operator named "${id}".` } };
  const parsed = op.params.safeParse(params ?? {});
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.') || 'params'}: ${i.message}`).join('; ');
    return { ok: false, warnings: [], refusal: { code: 'BAD_PARAMS', message: `${id}: ${msg}` } };
  }
  const warnings: string[] = [];
  for (const spec of op.inputs) {
    if (!spec.optional && !(spec.name in inputUnits)) return { ok: false, warnings, refusal: { code: 'MISSING_INPUT', message: `${id} needs input "${spec.name}" (${spec.description}).` } };
  }
  for (const name of Object.keys(inputUnits)) {
    if (name.includes('.')) continue;
    const spec = specFor(op, name);
    if (!spec) { warnings.push(`${id} ignores unknown input "${name}".`); continue; }
    const bad = checkDimension(spec, inputUnits);
    if (bad) return { ok: false, warnings, refusal: bad };
  }
  try {
    return { ok: true, unit: op.outputUnit(inputUnits, parsed.data), warnings };
  } catch (e) {
    const unitProblem = (e as Error).name === 'UnitError';
    return { ok: false, warnings, refusal: { code: unitProblem ? 'UNKNOWN_UNIT' : 'INTERNAL', message: `${id}: ${(e as Error).message}` } };
  }
}

/**
 * Run a vetted operator. Never throws: unknown operators, invalid params, wrong shapes, unit
 * problems and numerical refusals all come back as `{ output: null, refusal, warnings }`.
 */
export function runOperator(id: string, inputs: Record<string, OperatorValue | undefined>, params: unknown = {}): OperatorResult {
  const op = OPERATORS[id];
  if (!op) return refuse('UNKNOWN_OPERATOR', `No vetted operator named "${id}".`);
  const present: Record<string, OperatorValue> = {};
  const units: InputUnits = {};
  const warnings: string[] = [];
  for (const [name, value] of Object.entries(inputs)) {
    if (value === undefined) continue;
    const spec = specFor(op, name);
    if (!spec) { warnings.push(`${id} ignores unknown input "${name}".`); continue; }
    const shape = shapeOf(value);
    if (!shape || !spec.shapes.some((s) => shapeAccepts(s, shape))) {
      return refuse('BAD_SHAPE', `${id}: input "${name}" must be ${spec.shapes.join(' or ')}, got ${shape ?? 'an unrecognised value'}.`, warnings);
    }
    present[name] = value;
    const u = unitOf(value);
    if (u !== null) units[name] = u;
    const xu = shape === 'xy' || shape === 'aggregate' ? xUnitOf(value) : null;
    if (xu !== null) units[`${name}.x`] = xu;
  }
  const check = checkOperator(id, units, params);
  if (!check.ok) {
    const r = check.refusal!;
    return refuse(r.code, r.message, [...warnings, ...check.warnings.filter((w) => !warnings.includes(w))]);
  }
  const parsed = op.params.parse(params ?? {});
  let result: OperatorResult;
  try {
    result = op.run(present, parsed);
  } catch (e) {
    return refuse('INTERNAL', `${id} failed: ${(e as Error).message}`, warnings);
  }
  const out: OperatorResult = { ...result, warnings: [...warnings, ...result.warnings] };
  if (result.output !== null) out.unit = check.unit!;
  return out;
}

/** Plain description of every operator for docs and the authoring UI. */
export function describeOperators() {
  return ALL.map((op) => ({
    id: op.id, version: op.version, label: op.label, description: op.description,
    inputs: op.inputs, extraInputs: op.extraInputs, outputShape: op.outputShape,
  }));
}
