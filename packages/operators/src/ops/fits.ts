/** Fits, models and comparisons: linear_fit, power_fit, model_eval, residual, trial_aggregate. */
import { z } from 'zod';
import { ModelSpec } from '@together/protocol';
import { defineOp } from './basic.js';
import { evaluateAst, expressionSymbols, parseExpression, type Ast } from '../expression.js';
import { excludedWarning, isUsable, mean, ols, sd, usableSamples } from '../numeric.js';
import { affine, checkSameDimension, convertValue, differenceUnit, quotientUnit } from '../unitCheck.js';
import {
  baseShape, ok, refuse,
  type Aggregate, type LinearFit, type OperatorResult, type OperatorValue, type PowerFit, type Scalar,
  type Series, type TrialSet, type XY,
} from '../types.js';

type Pairs = { x: number[]; y: number[]; xUnit: string; yUnit: string; warnings: string[] };

/** Turn the fit inputs into finite (x, y) pairs. Series use t as x unless an `x` series is given. */
function toPairs(yIn: OperatorValue, xIn: OperatorValue | undefined): Pairs | OperatorResult<never> {
  const shape = baseShape(yIn);
  let x: number[];
  let y: number[];
  let xUnit: string;
  let yUnit: string;
  const warnings: string[] = [];
  if (shape === 'series') {
    const raw = yIn as Series;
    if (xIn) {
      // A pair is used only when both its x and its y sample are usable.
      const xs = xIn as Series;
      if (xs.v.length !== raw.v.length) return refuse('MISALIGNED', `x has ${xs.v.length} samples but y has ${raw.v.length}.`);
      x = []; y = [];
      let dropped = 0;
      raw.v.forEach((yv, i) => {
        if (isUsable(raw, i) && isUsable(xs, i)) { x.push(xs.v[i]!); y.push(yv); } else dropped++;
      });
      if (dropped) warnings.push(`${dropped} x/y pair(s) excluded (x or y non-finite or flagged invalid/out-of-range/saturated).`);
      xUnit = xs.unit;
    } else {
      const { series, excluded } = usableSamples(raw);
      warnings.push(...excludedWarning(excluded));
      x = series.t; y = series.v; xUnit = 's';
    }
    yUnit = raw.unit;
  } else {
    const xy = shape === 'aggregate' ? (yIn as Aggregate).xy : (yIn as XY);
    if (!xy) return refuse('BAD_SHAPE', 'This aggregate groups by more than one condition, so it has no single x axis to fit against.');
    x = []; y = [];
    xy.x.forEach((xv, i) => { const yv = xy.y[i]!; if (Number.isFinite(xv) && Number.isFinite(yv)) { x.push(xv); y.push(yv); } });
    xUnit = xy.xUnit; yUnit = xy.yUnit;
  }
  return { x, y, xUnit, yUnit, warnings };
}

const isRefusal = (r: Pairs | OperatorResult<never>): r is OperatorResult<never> => 'refusal' in r;

const fitInputs = [
  { name: 'y', shapes: ['series', 'xy', 'aggregate'] as const, dimension: 'any' as const, description: 'Dependent values (series: x defaults to t in seconds)' },
  { name: 'x', shapes: ['series'] as const, dimension: 'any' as const, optional: true, description: 'Optional x values aligned sample-by-sample with y' },
].map((s) => ({ ...s, shapes: [...s.shapes] }));

const xUnitFrom = (u: Record<string, string>) => u.x ?? u['y.x'] ?? 's';

export const linear_fit = defineOp({
  id: 'linear_fit',
  version: '1.0.0',
  label: 'Linear fit',
  description: 'Ordinary least squares y = intercept + slope * x, with standard errors of both, r² and residuals. Needs 3+ points.',
  inputs: fitInputs,
  outputShape: 'linear-fit',
  params: z.object({}).default({}),
  outputUnit: (u) => quotientUnit(u.y ?? '1', xUnitFrom(u)),
  run(inputs) {
    const pr = toPairs(inputs.y!, inputs.x);
    if (isRefusal(pr)) return pr;
    const { x, y, xUnit, yUnit, warnings } = pr;
    if (x.length < 3) return refuse('INSUFFICIENT_DATA', `A line with uncertainties needs at least 3 points; got ${x.length}.`, warnings);
    if (Math.max(...x) === Math.min(...x)) return refuse('INSUFFICIENT_DATA', 'All x values are equal: the slope is undefined.', warnings);
    const f = ols(x, y);
    if (x.length === 3) warnings.push('Only 3 points: the standard errors rest on a single degree of freedom.');
    const out: LinearFit = {
      kind: 'linear-fit',
      slope: { value: f.slope, unit: quotientUnit(yUnit, xUnit), uncertainty: f.seSlope },
      intercept: { value: f.intercept, unit: yUnit, uncertainty: f.seIntercept },
      r2: f.r2, n: x.length, xUnit, yUnit,
      residuals: { kind: 'xy', x, y: f.residuals, xUnit, yUnit },
    };
    return ok(out, warnings);
  },
});

export const power_fit = defineOp({
  id: 'power_fit',
  version: '1.0.0',
  label: 'Power-law fit',
  description:
    'Fits y = prefactor * x^exponent as a straight line in ln(y) against ln(x). Refuses non-positive x or y. ' +
    'The exponent carries the slope standard error; r² is for the log-log line.',
  inputs: fitInputs,
  outputShape: 'power-fit',
  params: z.object({}).default({}),
  outputUnit: () => '1',
  run(inputs) {
    const pr = toPairs(inputs.y!, inputs.x);
    if (isRefusal(pr)) return pr;
    const { x, y, xUnit, yUnit, warnings } = pr;
    const bad = x.filter((v, i) => !(v > 0) || !(y[i]! > 0)).length;
    if (bad > 0) return refuse('NON_POSITIVE_DATA', `${bad} point(s) have x <= 0 or y <= 0; a power law needs positive data (logarithms).`, warnings);
    if (x.length < 3) return refuse('INSUFFICIENT_DATA', `A power-law fit needs at least 3 points; got ${x.length}.`, warnings);
    if (Math.max(...x) === Math.min(...x)) return refuse('INSUFFICIENT_DATA', 'All x values are equal: the exponent is undefined.', warnings);
    const f = ols(x.map(Math.log), y.map(Math.log));
    const a = Math.exp(f.intercept);
    const b = f.slope;
    const out: PowerFit = {
      kind: 'power-fit',
      exponent: { value: b, unit: '1', uncertainty: f.seSlope },
      // d(a)/d(ln a) = a, so the prefactor's standard error is a * se(ln a) (first order).
      prefactor: { value: a, unit: xUnit === '1' ? yUnit : `${yUnit}/${xUnit}^${+b.toFixed(3)}`, uncertainty: a * f.seIntercept },
      r2: f.r2, n: x.length, xUnit, yUnit,
    };
    return ok(out, warnings);
  },
});

const ModelEvalParams = z.object({
  model: ModelSpec,
  /** Optional sweep of one symbol to draw the model as a curve (e.g. T against L). */
  sweep: z.object({ symbol: z.string(), from: z.number(), to: z.number(), n: z.number().int().min(2).max(10_000) }).optional(),
});

export const model_eval = defineOp({
  id: 'model_eval',
  version: '1.0.0',
  label: 'Evaluate model',
  description:
    'Evaluates a model expression with the safe interpreter. Each model symbol takes its value from the input of the ' +
    'same name (converted to the symbol unit), else from the model\'s stated value. With a series input the result ' +
    'is a series on that time base; with `sweep` it is an xy curve.',
  inputs: [],
  extraInputs: { shapes: ['scalar', 'series'], dimension: 'any', description: 'Value for the model symbol of the same name' },
  outputShape: 'series',
  params: ModelEvalParams,
  outputUnit: (_u, p) => p.model.output.unit,
  run(inputs, p) {
    const model = p.model;
    let ast: Ast;
    try { ast = parseExpression(model.expression); } catch (e) {
      return refuse('EXPRESSION_ERROR', `Model "${model.id}": ${(e as Error).message}`);
    }
    const warnings: string[] = [];
    // Null-prototype maps so a symbol name can never reach or replace an inherited member.
    const scalars = Object.create(null) as Record<string, number>;
    const arrays = Object.create(null) as Record<string, number[]>;
    const ownSpec = (sym: string) => (Object.prototype.hasOwnProperty.call(model.symbols, sym) ? model.symbols[sym] : undefined);
    let timeBase: Series | null = null;
    for (const sym of expressionSymbols(ast)) {
      const spec = ownSpec(sym);
      if (p.sweep?.symbol === sym) continue;
      const input = Object.prototype.hasOwnProperty.call(inputs, sym) ? inputs[sym] : undefined;
      if (input) {
        const from = (input as Scalar | Series).unit;
        const to = spec?.unit ?? from;
        const check = checkSameDimension(from, to);
        if (!check.ok) return refuse(check.unknown ? 'UNKNOWN_UNIT' : 'UNIT_MISMATCH', `Symbol ${sym}: input in ${from} cannot be used as ${to}. ${check.message}`);
        if (baseShape(input) === 'series') {
          const s = input as Series;
          if (timeBase && s.v.length !== timeBase.v.length) return refuse('MISALIGNED', `Series inputs for the model have different lengths (${sym}).`);
          timeBase = timeBase ?? s;
          arrays[sym] = s.v.map((v) => convertValue(v, from, to));
        } else {
          scalars[sym] = convertValue((input as Scalar).value, from, to);
        }
      } else if (spec?.value !== undefined) {
        scalars[sym] = spec.value;
      } else {
        return refuse('MISSING_INPUT', `Model "${model.id}" needs a value for symbol "${sym}" (no input and no stated value).`);
      }
    }
    if (model.assumptions.length) warnings.push(`Model assumes: ${model.assumptions.join('; ')}.`);
    const unit = model.output.unit;
    const evalAt = (extra: Record<string, number>) => {
      const v = evaluateAst(ast, Object.assign(Object.create(null) as Record<string, number>, scalars, extra));
      return Number.isFinite(v) ? v : NaN;
    };
    try {
      if (p.sweep) {
        const { symbol, from, to, n } = p.sweep;
        if (Object.keys(arrays).length) return refuse('BAD_PARAMS', 'A sweep cannot be combined with series inputs.');
        const x = Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
        const xy: XY = { kind: 'xy', x, y: x.map((xv) => evalAt({ [symbol]: xv })), xUnit: ownSpec(symbol)?.unit ?? '1', yUnit: unit };
        return ok(xy, warnings);
      }
      if (timeBase) {
        const tb: Series = timeBase;
        const v = tb.t.map((_, i) => {
          const extra = Object.create(null) as Record<string, number>;
          for (const [k, arr] of Object.entries(arrays)) extra[k] = arr[i]!;
          return evalAt(extra);
        });
        if (v.some((x) => Number.isNaN(x))) warnings.push('The model is undefined for some inputs (e.g. square root of a negative); those points are NaN.');
        return ok({ t: [...tb.t], v, unit }, warnings);
      }
      const value = evalAt({});
      if (Number.isNaN(value)) return refuse('EXPRESSION_ERROR', `Model "${model.id}" is undefined for the given values.`, warnings);
      return ok({ value, unit } satisfies Scalar, warnings);
    } catch (e) {
      return refuse('EXPRESSION_ERROR', `Model "${model.id}": ${(e as Error).message}`, warnings);
    }
  },
});

export const residual = defineOp({
  id: 'residual',
  version: '1.0.0',
  label: 'Residual',
  description:
    'Measured minus predicted. Both must be in the same unit string (insert unit_convert otherwise). Series must share ' +
    'their time base; a scalar prediction is compared with every sample. Scalar uncertainties combine in quadrature.',
  inputs: [
    { name: 'measured', shapes: ['series', 'scalar', 'xy'], dimension: 'any', description: 'Measured values' },
    { name: 'predicted', shapes: ['series', 'scalar', 'xy'], dimension: 'same-as:measured', description: 'Model or predicted values' },
  ],
  outputShape: 'series',
  params: z.object({ timeTolerance: z.number().min(0).default(1e-6) }),
  outputUnit: (u) => differenceUnit(u.measured ?? '1'),
  run(inputs, p) {
    const m = inputs.measured!;
    const pr = inputs.predicted!;
    const mu = (m as { unit?: string; yUnit?: string });
    const pu = (pr as { unit?: string; yUnit?: string });
    const mUnit = (mu.yUnit ?? mu.unit)!;
    const pUnit = (pu.yUnit ?? pu.unit)!;
    if (mUnit !== pUnit) {
      const c = checkSameDimension(mUnit, pUnit);
      const hint = c.ok ? ` Convert one with unit_convert (to: "${mUnit}").` : ` ${c.message}`;
      return refuse('UNIT_MISMATCH', `Measured is in ${mUnit} but predicted is in ${pUnit}.${hint}`);
    }
    const warnings: string[] = [];
    const rUnit = differenceUnit(mUnit);
    if (affine(mUnit)) warnings.push(`Residuals of ${mUnit} readings are temperature differences, reported in ${rUnit}.`);
    const ms = baseShape(m);
    const ps = baseShape(pr);
    if (ms === 'scalar' && ps === 'scalar') {
      const a = m as Scalar;
      const b = pr as Scalar;
      const out: Scalar = { value: a.value - b.value, unit: rUnit };
      if (a.uncertainty !== undefined || b.uncertainty !== undefined) out.uncertainty = Math.hypot(a.uncertainty ?? 0, b.uncertainty ?? 0);
      return ok(out, warnings);
    }
    const values = (x: OperatorValue) => (baseShape(x) === 'xy' ? (x as XY).y : (x as Series).v);
    const axis = (x: OperatorValue) => (baseShape(x) === 'xy' ? (x as XY).x : (x as Series).t);
    if (ms === 'scalar') return refuse('BAD_SHAPE', 'Measured is a single value but predicted is a set; compare a set of measurements against a prediction instead.');
    const mv = values(m);
    let pv: number[];
    if (ps === 'scalar') pv = mv.map(() => (pr as Scalar).value);
    else {
      if ((ms === 'xy') !== (ps === 'xy')) return refuse('BAD_SHAPE', 'Cannot subtract an xy set and a time series.');
      const ma = axis(m);
      const pa = axis(pr);
      if (ma.length !== pa.length || ma.some((x, i) => Math.abs(x - pa[i]!) > p.timeTolerance)) {
        return refuse('MISALIGNED', 'Measured and predicted are not on the same axis; evaluate the model on the measured series (model_eval with it as input).');
      }
      pv = values(pr);
    }
    const r = mv.map((v, i) => v - pv[i]!);
    if (ms === 'xy') {
      const xy = m as XY;
      return ok({ kind: 'xy', x: [...xy.x], y: r, xUnit: xy.xUnit, yUnit: rUnit } satisfies XY, warnings);
    }
    const s = m as Series;
    const out: Series = { t: [...s.t], v: r, unit: rUnit };
    if (s.quality) out.quality = s.quality;
    return ok(out, warnings);
  },
});

export const trial_aggregate = defineOp({
  id: 'trial_aggregate',
  version: '1.0.0',
  label: 'Aggregate trials',
  description:
    'Groups trials by condition values and reports mean, sd (n-1), n and standard error per group. Excluded or ' +
    'interrupted trials are left out. With a single grouping variable it also returns an xy set ready to fit.',
  inputs: [{ name: 'trials', shapes: ['trials'], dimension: 'any', description: 'One value per trial with its conditions' }],
  outputShape: 'aggregate',
  params: z.object({ by: z.array(z.string()).optional() }),
  outputUnit: (u) => u.trials ?? '1',
  run(inputs, p) {
    const set = inputs.trials as TrialSet;
    const warnings: string[] = [];
    const usable = set.trials.filter((t) => t.state !== 'excluded' && t.state !== 'interrupted' && Number.isFinite(t.value));
    if (usable.length < set.trials.length) warnings.push(`${set.trials.length - usable.length} trial(s) left out (excluded, interrupted or without a value).`);
    if (usable.length === 0) return refuse('INSUFFICIENT_DATA', 'No usable trials.', warnings);
    const by = p.by ?? [...new Set(usable.flatMap((t) => Object.keys(t.conditions)))].sort();
    const missing = usable.filter((t) => by.some((k) => !Number.isFinite(t.conditions[k])));
    if (missing.length) return refuse('INSUFFICIENT_DATA', `${missing.length} trial(s) lack a value for ${by.join(', ')}.`, warnings);
    const groups = new Map<string, { conditions: Record<string, number>; values: number[] }>();
    for (const t of usable) {
      const conditions = Object.fromEntries(by.map((k) => [k, t.conditions[k]!]));
      const key = JSON.stringify(by.map((k) => conditions[k]));
      const g = groups.get(key) ?? { conditions, values: [] };
      g.values.push(t.value);
      groups.set(key, g);
    }
    const rows = [...groups.values()]
      .map((g) => {
        const s = sd(g.values);
        return { conditions: g.conditions, mean: mean(g.values), sd: s, n: g.values.length, sem: s / Math.sqrt(g.values.length) };
      })
      .sort((a, b) => {
        for (const k of by) if (a.conditions[k] !== b.conditions[k]) return a.conditions[k]! - b.conditions[k]!;
        return 0;
      });
    const singles = rows.filter((r) => r.n < 2).length;
    if (singles) warnings.push(`${singles} condition(s) have a single trial: no spread can be estimated there. Repeat trials to get one.`);
    const out: Aggregate = { kind: 'aggregate', unit: set.unit, by, groups: rows };
    if (by.length === 1) {
      const k = by[0]!;
      out.xy = { kind: 'xy', x: rows.map((r) => r.conditions[k]!), y: rows.map((r) => r.mean), sy: rows.map((r) => r.sem), xUnit: set.conditionUnits?.[k] ?? '1', yUnit: set.unit };
    }
    return ok(out, warnings);
  },
});
