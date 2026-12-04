/**
 * Value shapes that flow between analysis operators, and the operator contract itself.
 *
 * Inputs arriving from the runtime are plain objects (a Series has no `kind` tag), so the four
 * basic shapes are recognised structurally. Every richer shape an operator produces carries an
 * explicit `kind` so it can be told apart without guessing.
 */
import type { z } from 'zod';
import type { GridValue, QualityFlag, QuantityKind } from '@together/protocol';

/** A time series. `t` is in seconds; `quality[i]` lists the flags of sample i. */
export interface Series {
  t: number[];
  v: number[];
  unit: string;
  quality?: QualityFlag[][];
  /** Set when values were interpolated onto a new time base (resample_uniform). */
  resampled?: boolean;
}

/** A single number with its unit and (optional) standard uncertainty in the same unit. */
export interface Scalar {
  value: number;
  unit: string;
  uncertainty?: number;
}

/** A sequence of grid frames (e.g. the 8x8 zones of a time-of-flight sensor). */
export interface GridFrames {
  t: number[];
  frames: GridValue[];
  unit: string;
}

/** One value per trial, with the trial's condition values. */
export interface TrialValue {
  id: string;
  conditions: Record<string, number>;
  value: number;
  uncertainty?: number;
  state?: 'recording' | 'completed' | 'interrupted' | 'excluded';
}

export interface TrialSet {
  unit: string;
  conditionUnits?: Record<string, string>;
  trials: TrialValue[];
}

/** Paired x/y data, e.g. period against pendulum length. `sy` is the standard uncertainty of y. */
export interface XY {
  kind: 'xy';
  x: number[];
  y: number[];
  sy?: number[];
  xUnit: string;
  yUnit: string;
}

export interface EventMark {
  t: number;
  direction?: 'rising' | 'falling';
  /** Signal value at the event (peaks) in `valueUnit`. */
  value?: number;
  prominence?: number;
}

export interface Events {
  kind: 'events';
  /** Event times are always seconds. */
  unit: 's';
  valueUnit: string;
  events: EventMark[];
  /** Level the events were detected against (threshold or robust baseline), in `valueUnit`. */
  level?: number;
}

export interface Summary {
  kind: 'summary';
  unit: string;
  n: number;
  median: number;
  /** Median absolute deviation from the median (unscaled). */
  mad: number;
  mean: number;
  sd: number;
  min: number;
  max: number;
}

export interface PeriodEstimate extends Scalar {
  kind: 'period';
  unit: 's';
  /** Standard error of the mean period, from cycle-to-cycle spread. */
  uncertainty: number;
  cycles: number;
  sd: number;
  periods: number[];
}

export interface LinearFit {
  kind: 'linear-fit';
  slope: Scalar;
  intercept: Scalar;
  r2: number;
  n: number;
  xUnit: string;
  yUnit: string;
  residuals: XY;
}

export interface PowerFit {
  kind: 'power-fit';
  /** y = prefactor * x^exponent */
  exponent: Scalar;
  prefactor: Scalar;
  /** Coefficient of determination of the log-log line. */
  r2: number;
  n: number;
  xUnit: string;
  yUnit: string;
}

export interface Spectrum {
  kind: 'spectrum';
  f: number[];
  magnitude: number[];
  /** Magnitude unit (same as the signal: single-sided amplitude). */
  unit: string;
  fUnit: 'Hz';
  peak: { f: number; magnitude: number } | null;
  resolutionHz: number;
  nyquistHz: number;
}

export interface Aggregate {
  kind: 'aggregate';
  unit: string;
  by: string[];
  groups: { conditions: Record<string, number>; mean: number; sd: number; n: number; sem: number }[];
  /** Present when grouping by exactly one condition: x = condition value, y = mean, sy = sem. */
  xy?: XY;
}

export interface QualityCounts {
  samples: number;
  ok: number;
  gaps: number;
  stale: number;
  outOfRange: number;
  duplicates: number;
  clockRegressions: number;
  nonFinite: number;
}

export interface QualityReport extends Series {
  kind: 'quality';
  quality: QualityFlag[][];
  counts: QualityCounts;
  observedRateHz: number | null;
}

export interface RayPoint {
  zone: number;
  row: number;
  col: number;
  /** Position in the stated frame, in `unit`. */
  x: number;
  y: number;
  z: number;
  range: number;
}

export interface PointFrames {
  kind: 'points';
  unit: string;
  frame: string;
  frames: { t: number; points: RayPoint[] }[];
  /** Zone angles come from a stated field of view, not a calibration. Always true for now. */
  needsCalibration: boolean;
  assumptions: string[];
}

export interface GridMinSeries extends Series {
  /** Zone index that held the minimum in each frame, null when every zone was invalid. */
  zone: (number | null)[];
}

export type OperatorValue =
  | Series
  | Scalar
  | GridFrames
  | TrialSet
  | XY
  | Events
  | Summary
  | PeriodEstimate
  | LinearFit
  | PowerFit
  | Spectrum
  | Aggregate
  | QualityReport
  | PointFrames;

export type ValueShape =
  | 'series'
  | 'scalar'
  | 'grid-frames'
  | 'trials'
  | 'xy'
  | 'events'
  | 'summary'
  | 'period'
  | 'linear-fit'
  | 'power-fit'
  | 'spectrum'
  | 'aggregate'
  | 'quality'
  | 'points';

/** 'any' | 'same-as:<input name>' | a QuantityKind the input's unit must have the dimension of. */
export type DimensionRule = 'any' | `same-as:${string}` | QuantityKind;

export interface InputSpec {
  name: string;
  /** Accepted shapes. 'series' also accepts tagged series-like outputs (quality reports). */
  shapes: ValueShape[];
  dimension: DimensionRule;
  optional?: boolean;
  description: string;
}

export type RefusalCode =
  | 'UNKNOWN_OPERATOR'
  | 'BAD_PARAMS'
  | 'MISSING_INPUT'
  | 'BAD_SHAPE'
  | 'UNIT_MISMATCH'
  | 'UNKNOWN_UNIT'
  | 'INSUFFICIENT_DATA'
  | 'TOO_FEW_CYCLES'
  | 'NON_UNIFORM_SAMPLING'
  | 'NON_MONOTONIC_TIME'
  | 'NON_POSITIVE_DATA'
  | 'INVALID_SAMPLES'
  | 'MISALIGNED'
  | 'EXPRESSION_ERROR'
  | 'INTERNAL';

export interface Refusal {
  code: RefusalCode;
  message: string;
}

export interface OperatorResult<T extends OperatorValue = OperatorValue> {
  /** null when the operator refused; `refusal` then says why. */
  output: T | null;
  warnings: string[];
  refusal?: Refusal;
  /** Output unit (from the operator's unit rule), present on success. */
  unit?: string;
}

/** Units per input name. xy-like inputs also get `<name>.x` for their x unit. */
export type InputUnits = Record<string, string>;

export interface OperatorDef<P extends z.ZodTypeAny = z.ZodTypeAny> {
  id: string;
  /** Semantic version. Results are only comparable across runs with the same version. */
  version: string;
  label: string;
  description: string;
  inputs: InputSpec[];
  /** When set, inputs with names not listed above are accepted with this spec (model symbols). */
  extraInputs?: Omit<InputSpec, 'name'>;
  outputShape: ValueShape;
  params: P;
  outputUnit(inputUnits: InputUnits, params: z.infer<P>): string;
  run(inputs: Record<string, OperatorValue>, params: z.infer<P>): OperatorResult;
}

const isNumArray = (x: unknown): x is number[] => Array.isArray(x);

/** Recognise the shape of a value. Returns null for anything unrecognised. */
export function shapeOf(value: unknown): ValueShape | null {
  if (!value || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  switch (o.kind) {
    case 'xy': case 'events': case 'summary': case 'period': case 'linear-fit': case 'power-fit':
    case 'spectrum': case 'aggregate': case 'quality': case 'points':
      return o.kind;
  }
  if (typeof o.unit !== 'string') return null;
  if (isNumArray(o.t) && isNumArray(o.v)) return 'series';
  if (isNumArray(o.t) && Array.isArray(o.frames)) return 'grid-frames';
  if (Array.isArray(o.trials)) return 'trials';
  if (typeof o.value === 'number') return 'scalar';
  return null;
}

/** Shapes that can stand in for another shape (a quality report is a series; a period is a scalar). */
export function shapeAccepts(wanted: ValueShape, actual: ValueShape): boolean {
  if (wanted === actual) return true;
  if (wanted === 'series' && actual === 'quality') return true;
  if (wanted === 'scalar' && actual === 'period') return true;
  return false;
}

/** Shape with stand-ins folded to what they stand for (quality -> series, period -> scalar). */
export function baseShape(value: unknown): ValueShape | null {
  const s = shapeOf(value);
  return s === 'quality' ? 'series' : s === 'period' ? 'scalar' : s;
}

/** The primary unit of a value (y unit for xy-like values, value unit for events). */
export function unitOf(value: OperatorValue): string | null {
  const s = shapeOf(value);
  if (!s) return null;
  if (s === 'xy') return (value as XY).yUnit;
  if (s === 'events') return (value as Events).valueUnit;
  if (s === 'linear-fit') return (value as LinearFit).slope.unit;
  if (s === 'power-fit') return '1';
  return (value as { unit?: string }).unit ?? null;
}

/** The x unit of xy-like values, if any. */
export function xUnitOf(value: OperatorValue): string | null {
  const s = shapeOf(value);
  if (s === 'xy') return (value as XY).xUnit;
  if (s === 'aggregate') return (value as Aggregate).xy?.xUnit ?? null;
  if (s === 'series' || s === 'quality') return 's';
  return null;
}

export function ok<T extends OperatorValue>(output: T, warnings: string[] = []): OperatorResult<T> {
  return { output, warnings };
}

export function refuse(code: RefusalCode, message: string, warnings: string[] = []): OperatorResult<never> {
  return { output: null, warnings: [...warnings, message], refusal: { code, message } };
}
