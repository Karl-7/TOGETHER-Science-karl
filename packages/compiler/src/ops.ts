/**
 * Operator signatures for type checking. Read from @together/operators (OPERATORS) when it provides the
 * operator; a minimal local table covers the named operators otherwise, so manifests can be checked
 * while the operator set grows.
 */
import type { QuantityKind } from '@together/protocol';
import * as operatorsPkg from '@together/operators';
import { divideUnitStrings } from './dims';

export type Shape =
  | 'series' | 'scalar' | 'grid-frames' | 'trials' | 'xy' | 'events' | 'summary' | 'period' | 'linear-fit'
  | 'power-fit' | 'spectrum' | 'aggregate' | 'quality' | 'points';

export interface InputSig {
  name: string;
  shapes: Shape[];
  /** 'any' | 'same-as:<input>' | a QuantityKind. */
  dimension: string;
  optional?: boolean;
}

interface ZodLike {
  safeParse(v: unknown): { success: true; data: unknown } | { success: false; error: { issues: { path: (string | number)[]; message: string }[] } };
}

export interface OpSig {
  id: string;
  inputs: InputSig[];
  /** Extra inputs allowed (e.g. model symbols for model_eval). */
  extraInputs?: Omit<InputSig, 'name'>;
  outputShape: Shape;
  params?: ZodLike;
  outputUnit?: (inputUnits: Record<string, string>, params: Record<string, unknown>) => string;
  source: 'operators' | 'local';
}

const any = (name: string, shapes: Shape[] = ['series'], optional = false): InputSig => ({ name, shapes, dimension: 'any', optional });
const same = (u: Record<string, string>, k = 'signal') => u[k] ?? Object.values(u)[0] ?? '1';

/** Minimal local signatures (used only for operators @together/operators does not define). */
const LOCAL: Record<string, Omit<OpSig, 'id' | 'source'>> = {
  unit_convert: { inputs: [any('signal')], outputShape: 'series', outputUnit: (_u, p) => String(p.to ?? p.unit ?? '1') },
  window: { inputs: [any('signal')], outputShape: 'series', outputUnit: (u) => same(u) },
  resample_uniform: { inputs: [any('signal')], outputShape: 'series', outputUnit: (u) => same(u) },
  moving_median: { inputs: [any('signal')], outputShape: 'series', outputUnit: (u) => same(u) },
  robust_summary: { inputs: [any('signal')], outputShape: 'summary', outputUnit: (u) => same(u) },
  threshold_events: { inputs: [any('signal')], outputShape: 'events', outputUnit: () => 's' },
  zero_crossings: { inputs: [any('signal')], outputShape: 'events', outputUnit: () => 's' },
  peak_detect: { inputs: [any('signal')], outputShape: 'events', outputUnit: () => 's' },
  period_estimate: { inputs: [any('events', ['events'])], outputShape: 'period', outputUnit: () => 's' },
  linear_fit: { inputs: [any('y', []), any('x', [], true)], outputShape: 'linear-fit', outputUnit: (u) => divideUnitStrings(u.y ?? '1', u.x ?? '1') },
  power_fit: { inputs: [any('y', []), any('x', [], true)], outputShape: 'power-fit', outputUnit: () => '1' },
  derivative: { inputs: [any('signal')], outputShape: 'series', outputUnit: (u) => divideUnitStrings(same(u), 's') },
  fft: { inputs: [any('signal')], outputShape: 'spectrum', outputUnit: (u) => same(u) },
  model_eval: { inputs: [], extraInputs: { shapes: [], dimension: 'any' }, outputShape: 'series', outputUnit: (_u, p) => String((p.model as { output?: { unit?: string } } | undefined)?.output?.unit ?? '1') },
  residual: { inputs: [any('measured', []), { name: 'predicted', shapes: [], dimension: 'same-as:measured' }], outputShape: 'series', outputUnit: (u) => u.measured ?? '1' },
  trial_aggregate: { inputs: [any('trials', ['trials'])], outputShape: 'aggregate', outputUnit: (u) => u.trials ?? '1' },
  quality_classify: { inputs: [any('signal')], outputShape: 'quality', outputUnit: (u) => same(u) },
  grid_select_zone: { inputs: [any('grid', ['grid-frames'])], outputShape: 'series', outputUnit: (u) => same(u, 'grid') },
  grid_min: { inputs: [any('grid', ['grid-frames'])], outputShape: 'series', outputUnit: (u) => same(u, 'grid') },
  grid_to_points: { inputs: [any('grid', ['grid-frames'])], outputShape: 'points', outputUnit: (u) => same(u, 'grid') },
};

/** Operators that reduce noise before differentiation. */
export const SMOOTHING_OPS = new Set(['moving_median', 'linear_fit', 'power_fit', 'robust_summary', 'resample_uniform', 'trial_aggregate']);

function external(): Record<string, unknown> {
  const o = (operatorsPkg as unknown as { OPERATORS?: Record<string, unknown> }).OPERATORS;
  return o && typeof o === 'object' ? o : {};
}

export function operatorIds(): string[] {
  return [...new Set([...Object.keys(external()), ...Object.keys(LOCAL)])].sort();
}

export function getOperator(id: string): OpSig | undefined {
  const ext = external();
  // Own properties only: "constructor" or "toString" must not resolve through Object.prototype.
  const def = (Object.prototype.hasOwnProperty.call(ext, id) ? ext[id] : undefined) as Partial<OpSig> & { inputs?: unknown } | undefined;
  if (def && Array.isArray(def.inputs)) {
    return {
      id,
      inputs: def.inputs as InputSig[],
      extraInputs: def.extraInputs,
      outputShape: (def.outputShape ?? 'series') as Shape,
      params: def.params && typeof (def.params as ZodLike).safeParse === 'function' ? def.params : undefined,
      outputUnit: typeof def.outputUnit === 'function' ? def.outputUnit.bind(def) : undefined,
      source: 'operators',
    };
  }
  const local = Object.prototype.hasOwnProperty.call(LOCAL, id) ? LOCAL[id] : undefined;
  return local ? { id, ...local, source: 'local' } : undefined;
}

/** A quality report is a series; a period is a scalar. */
export function shapeAccepts(wanted: Shape, actual: Shape): boolean {
  return wanted === actual || (wanted === 'series' && actual === 'quality') || (wanted === 'scalar' && actual === 'period');
}

export const isKindRule = (rule: string): rule is QuantityKind => rule !== 'any' && !rule.startsWith('same-as:');

/** Closest known operator id, for "did you mean" remedies. */
export function closestOperator(id: string): string | undefined {
  let best: string | undefined;
  let bestD = Infinity;
  for (const cand of operatorIds()) {
    const dd = levenshtein(id, cand);
    if (dd < bestD) { bestD = dd; best = cand; }
  }
  return bestD <= Math.max(2, Math.floor(id.length / 3)) ? best : undefined;
}

export function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}
