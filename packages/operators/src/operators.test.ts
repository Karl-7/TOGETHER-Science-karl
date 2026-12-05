import { describe, expect, it } from 'vitest';
import {
  OPERATORS, OPERATOR_IDS, checkOperator, evaluate, runOperator,
  type Aggregate, type Events, type GridFrames, type GridMinSeries, type LinearFit, type PeriodEstimate,
  type PointFrames, type PowerFit, type QualityReport, type Scalar, type Series, type Spectrum, type Summary,
  type TrialSet, type XY,
} from './index.js';

// Deterministic noise: mulberry32 + Box-Muller, so failures reproduce.
function rng(seed: number) {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
}

function sampled(rateHz: number, durationS: number, f: (t: number) => number, unit = 'mm'): Series {
  const n = Math.round(durationS * rateHz);
  const t = Array.from({ length: n }, (_, i) => i / rateHz);
  return { t, v: t.map(f), unit };
}

/** 0.5 Hz sine, amplitude 20 mm around 300 mm, with 1 mm Gaussian noise, 10 Hz for 20 s. */
function noisySine(): Series {
  const g = rng(42);
  return sampled(10, 20, (t) => 300 + 20 * Math.sin(2 * Math.PI * 0.5 * t) + g());
}

const run = <T>(id: string, inputs: Record<string, unknown>, params: unknown = {}) => {
  const r = runOperator(id, inputs as never, params);
  return { ...r, out: r.output as T };
};

describe('registry', () => {
  it('lists every required operator with id, version, schema and unit rule', () => {
    const required = ['unit_convert', 'window', 'resample_uniform', 'moving_median', 'robust_summary', 'threshold_events', 'zero_crossings',
      'peak_detect', 'period_estimate', 'linear_fit', 'power_fit', 'derivative', 'fft', 'model_eval', 'residual', 'trial_aggregate',
      'quality_classify', 'grid_select_zone', 'grid_min', 'grid_to_points', 'summary_stat'];
    expect(OPERATOR_IDS.sort()).toEqual([...required].sort());
    for (const id of required) {
      const op = OPERATORS[id]!;
      expect(op.id).toBe(id);
      expect(op.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(typeof op.params.safeParse).toBe('function');
    }
  });

  it('refuses unknown operators, bad params, missing inputs and wrong shapes without throwing', () => {
    expect(runOperator('eval_js', {}).refusal?.code).toBe('UNKNOWN_OPERATOR');
    expect(runOperator('window', { signal: noisySine() }, { t0: 5, t1: 1 }).refusal?.code).toBe('BAD_PARAMS');
    expect(runOperator('window', {}, { t0: 0, t1: 1 }).refusal?.code).toBe('MISSING_INPUT');
    expect(runOperator('fft', { signal: { value: 1, unit: 'mm' } }).refusal?.code).toBe('BAD_SHAPE');
  });

  it('checks dimension rules statically for the compiler', () => {
    expect(checkOperator('derivative', { signal: 'mm' })).toMatchObject({ ok: true, unit: 'mm/s' });
    expect(checkOperator('linear_fit', { y: 's', 'y.x': 'm' })).toMatchObject({ ok: true, unit: 's/m' });
    expect(checkOperator('grid_to_points', { grid: 'degC' }, { fovDeg: 45, orientation: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 } }).refusal?.code).toBe('UNIT_MISMATCH');
    expect(checkOperator('residual', { measured: 's', predicted: 'mm' }).refusal?.code).toBe('UNIT_MISMATCH');
    expect(checkOperator('derivative', { signal: 'furlongs' }).refusal?.code).toBe('UNKNOWN_UNIT');
  });
});

describe('unit_convert', () => {
  it('converts series, scalars (with uncertainty) and grids, keeping invalid zones invalid', () => {
    const s = run<Series>('unit_convert', { signal: { t: [0, 1], v: [18, 250], unit: 'mm' } }, { to: 'm' });
    expect(s.out.v[0]).toBeCloseTo(0.018, 12);
    expect(s.out.v[1]).toBeCloseTo(0.25, 12);
    expect(s.unit).toBe('m');
    const c = run<Scalar>('unit_convert', { signal: { value: 25, unit: 'degC', uncertainty: 0.5 } }, { to: 'degF' });
    expect(c.out.value).toBeCloseTo(77, 9);
    expect(c.out.uncertainty).toBeCloseTo(0.9, 9);
    const g = run<GridFrames>('unit_convert', { signal: { t: [0], unit: 'mm', frames: [{ rows: 1, cols: 2, values: [1000, null] }] } }, { to: 'm' });
    expect(g.out.frames[0]!.values).toEqual([1, null]);
  });
  it('refuses a conversion across dimensions', () => {
    expect(runOperator('unit_convert', { signal: { t: [0], v: [1], unit: 'mm' } }, { to: 's' }).refusal?.code).toBe('UNIT_MISMATCH');
  });
});

describe('window / resample_uniform / moving_median', () => {
  it('window keeps t0 <= t <= t1 with quality', () => {
    const r = run<Series>('window', { signal: { t: [0, 1, 2, 3], v: [1, 2, 3, 4], unit: 'mm', quality: [['ok'], ['stale'], ['ok'], ['ok']] } }, { t0: 1, t1: 2 });
    expect(r.out.t).toEqual([1, 2]);
    expect(r.out.v).toEqual([2, 3]);
    expect(r.out.quality).toEqual([['stale'], ['ok']]);
    expect(runOperator('window', { signal: { t: [0, 1], v: [1, 2], unit: 'mm' } }, { t0: 5, t1: 6 }).refusal?.code).toBe('INSUFFICIENT_DATA');
  });

  it('resample_uniform interpolates linearly, marks output resampled and never fills long gaps', () => {
    const s: Series = { t: [0, 0.1, 0.2, 0.3, 1.3, 1.4], v: [0, 1, 2, 3, 13, 14], unit: 'mm' };
    const r = run<Series>('resample_uniform', { signal: s }, { rateHz: 20 });
    expect(r.out.resampled).toBe(true);
    expect(r.out.t[1]).toBeCloseTo(0.05, 12);
    expect(r.out.v[1]).toBeCloseTo(0.5, 12);
    // Nothing between 0.3 and 1.3 s (gap of 1 s >> 3 x 0.1 s).
    expect(r.out.t.filter((t) => t > 0.3 + 1e-9 && t < 1.3 - 1e-9)).toEqual([]);
    expect(r.warnings.join(' ')).toMatch(/not invented/);
    expect(runOperator('resample_uniform', { signal: { t: [0, 0, 1], v: [1, 2, 3], unit: 'mm' } }, { rateHz: 10 }).refusal?.code).toBe('NON_MONOTONIC_TIME');
  });

  it('moving_median removes a single spike', () => {
    const r = run<Series>('moving_median', { signal: { t: [0, 1, 2, 3, 4], v: [1, 1, 100, 1, 1], unit: 'mm' } }, { size: 3 });
    expect(r.out.v).toEqual([1, 1, 1, 1, 1]);
    expect(runOperator('moving_median', { signal: { t: [0], v: [1], unit: 'mm' } }, { size: 2 }).refusal?.code).toBe('BAD_PARAMS');
  });
});

describe('robust_summary', () => {
  it('matches hand-computed statistics and skips flagged samples', () => {
    const s: Series = { t: [0, 1, 2, 3, 4, 5], v: [1, 2, 3, 4, 100, 32767], unit: 'mm', quality: [['ok'], ['ok'], ['ok'], ['ok'], ['ok'], ['out-of-range']] };
    const r = run<Summary>('robust_summary', { signal: s });
    // Values 1,2,3,4,100: median 3, deviations 2,1,0,1,97 -> MAD 1; mean 22.
    expect(r.out).toMatchObject({ n: 5, median: 3, mad: 1, mean: 22, min: 1, max: 100 });
    // sd = sqrt(sum((x-22)^2)/4) = sqrt((441+400+361+324+6084)/4)
    expect(r.out.sd).toBeCloseTo(Math.sqrt(7610 / 4), 10);
    expect(r.warnings.join(' ')).toMatch(/1 sample\(s\) excluded/);
  });
});

describe('summary_stat', () => {
  const summary: Summary = { kind: 'summary', unit: 'mm', n: 4, median: 2.5, mad: 1, mean: 3, sd: 2, min: 1, max: 6 };

  it('picks a statistic as a scalar; the mean carries sd/sqrt(n)', () => {
    const mean = run<Scalar>('summary_stat', { summary }, { stat: 'mean' });
    expect(mean.out).toEqual({ value: 3, unit: 'mm', uncertainty: 1 });
    expect(mean.unit).toBe('mm');
    expect(run<Scalar>('summary_stat', { summary }, { stat: 'sd' }).out).toEqual({ value: 2, unit: 'mm' });
    const n = run<Scalar>('summary_stat', { summary }, { stat: 'n' });
    expect(n.out).toEqual({ value: 4, unit: '1' });
    expect(n.unit).toBe('1');
  });

  it('refuses an unknown statistic, an inherited name and an undefined value', () => {
    expect(runOperator('summary_stat', { summary }, { stat: 'toString' }).refusal?.code).toBe('BAD_PARAMS');
    expect(runOperator('summary_stat', { summary }, {}).refusal?.code).toBe('BAD_PARAMS');
    const single: Summary = { ...summary, n: 1, sd: NaN };
    expect(runOperator('summary_stat', { summary: single }, { stat: 'sd' }).refusal?.code).toBe('INSUFFICIENT_DATA');
    expect((runOperator('summary_stat', { summary: single }, { stat: 'mean' }).output as Scalar).uncertainty).toBeUndefined();
  });
});

describe('events and period', () => {
  it('threshold_events interpolates crossing times', () => {
    const r = run<Events>('threshold_events', { signal: { t: [0, 1, 2, 3], v: [0, 10, 10, 0], unit: 'mm' } }, { level: 5 });
    expect(r.out.events).toEqual([{ t: 0.5, direction: 'rising' }, { t: 2.5, direction: 'falling' }]);
  });

  it('zero_crossings of a noisy 0.5 Hz sine finds one rising crossing per cycle around the robust baseline', () => {
    const r = run<Events>('zero_crossings', { signal: noisySine() }, { direction: 'rising' });
    expect(r.out.level).toBeGreaterThan(299);
    expect(r.out.level).toBeLessThan(301);
    // Rising baseline crossings at t = 2k s for k = 1..9 (t = 0 is the start, not a crossing).
    expect(r.out.events.length).toBe(9);
    r.out.events.forEach((e, k) => expect(Math.abs(e.t - 2 * (k + 1))).toBeLessThan(0.05));
  });

  it('period_estimate gives 2.000 s for the noisy 0.5 Hz sine, with standard error from cycle spread', () => {
    const ev = runOperator('zero_crossings', { signal: noisySine() }).output!;
    const r = run<PeriodEstimate>('period_estimate', { events: ev });
    expect(r.refusal).toBeUndefined();
    expect(r.unit).toBe('s');
    // Auto picks the direction with more events: falling crossings at t = 1, 3, ..., 19 -> 9 cycles.
    expect(r.out.cycles).toBe(9);
    expect(Math.abs(r.out.value - 2)).toBeLessThan(0.01);
    expect(r.out.uncertainty).toBeGreaterThan(0);
    expect(r.out.uncertainty).toBeLessThan(0.02);
    // Independent check: SE = sd(periods)/sqrt(cycles).
    const p = r.out.periods;
    const m = p.reduce((a, b) => a + b, 0) / p.length;
    const sdp = Math.sqrt(p.reduce((a, b) => a + (b - m) ** 2, 0) / (p.length - 1));
    expect(r.out.uncertainty).toBeCloseTo(sdp / Math.sqrt(p.length), 12);
  });

  it('period_estimate refuses fewer than 3 cycles', () => {
    const short = sampled(10, 5, (t) => Math.sin(2 * Math.PI * 0.5 * t)); // 2.5 cycles -> 2 rising-to-rising cycles
    const ev = runOperator('zero_crossings', { signal: short }).output!;
    const r = runOperator('period_estimate', { events: ev });
    expect(r.output).toBeNull();
    expect(r.refusal?.code).toBe('TOO_FEW_CYCLES');
    expect(r.warnings.join(' ')).toMatch(/at least 3/);
    expect(runOperator('period_estimate', { events: ev }, { minCycles: 2 }).refusal?.code).toBe('BAD_PARAMS');
  });

  it('peak_detect honours prominence and minimum separation', () => {
    // Peaks of a 0.5 Hz sine at t = 0.5 + 2k; a small bump at t = 3.5 must be rejected by prominence.
    const s = sampled(20, 10, (t) => Math.sin(Math.PI * t) + (Math.abs(t - 3.5) < 0.06 ? 0.05 : 0));
    const r = run<Events>('peak_detect', { signal: s }, { minProminence: 0.5, minSeparationS: 1 });
    expect(r.out.events.map((e) => +e.t.toFixed(2))).toEqual([0.5, 2.5, 4.5, 6.5, 8.5]);
    const close = run<Events>('peak_detect', { signal: { t: [0, 1, 2, 3, 4, 5, 6], v: [0, 5, 0, 4, 0, 6, 0], unit: 'mm' } }, { minProminence: 1, minSeparationS: 2.5 });
    // Peaks at 1 (5), 3 (4), 5 (6): 5 kept first, 3 is within 2.5 s of 5, 1 is 4 s from 5.
    expect(close.out.events.map((e) => e.t)).toEqual([1, 5]);
    const peaks = runOperator('peak_detect', { signal: s }, { minProminence: 0.5 }).output!;
    expect((runOperator('period_estimate', { events: peaks }).output as PeriodEstimate).value).toBeCloseTo(2, 6);
  });
});

describe('fits', () => {
  it('linear_fit on exact data returns the known slope and intercept with zero error', () => {
    const r = run<LinearFit>('linear_fit', { y: { t: [0, 1, 2, 3, 4], v: [3, 5.5, 8, 10.5, 13], unit: 'mm' } });
    expect(r.out.slope.value).toBeCloseTo(2.5, 12);
    expect(r.out.intercept.value).toBeCloseTo(3, 12);
    expect(r.out.slope.uncertainty).toBeCloseTo(0, 10);
    expect(r.out.r2).toBeCloseTo(1, 12);
    expect(r.out.slope.unit).toBe('mm/s');
    expect(r.unit).toBe('mm/s');
  });

  it('linear_fit standard errors match the textbook formulas', () => {
    // x = 1..5, y = 2, 4, 5, 4, 5: slope 0.6, intercept 2.2, SSR 2.4, s² = 0.8, Sxx = 10.
    const xy: XY = { kind: 'xy', x: [1, 2, 3, 4, 5], y: [2, 4, 5, 4, 5], xUnit: 'm', yUnit: 's' };
    const r = run<LinearFit>('linear_fit', { y: xy });
    expect(r.out.slope.value).toBeCloseTo(0.6, 12);
    expect(r.out.intercept.value).toBeCloseTo(2.2, 12);
    expect(r.out.slope.uncertainty).toBeCloseTo(Math.sqrt(0.8 / 10), 12);
    expect(r.out.intercept.uncertainty).toBeCloseTo(Math.sqrt(0.8 * (1 / 5 + 9 / 10)), 12);
    expect(r.out.r2).toBeCloseTo(1 - 2.4 / 6, 12);
    expect(r.out.residuals.y.map((v) => +v.toFixed(10))).toEqual([-0.8, 0.6, 1, -0.6, -0.2]);
    expect(runOperator('linear_fit', { y: { kind: 'xy', x: [1, 2], y: [1, 2], xUnit: 'm', yUnit: 's' } }).refusal?.code).toBe('INSUFFICIENT_DATA');
  });

  it('power_fit recovers the pendulum law T = 2.006 L^0.5 and rejects non-positive data', () => {
    const L = [0.2, 0.4, 0.6, 0.8, 1.0];
    const xy: XY = { kind: 'xy', x: L, y: L.map((l) => 2 * Math.PI * Math.sqrt(l / 9.81)), xUnit: 'm', yUnit: 's' };
    const r = run<PowerFit>('power_fit', { y: xy });
    expect(r.out.exponent.value).toBeCloseTo(0.5, 10);
    expect(r.out.prefactor.value).toBeCloseTo(2 * Math.PI / Math.sqrt(9.81), 10);
    const bad = runOperator('power_fit', { y: { ...xy, y: [1, 2, 0, 4, 5] } });
    expect(bad.refusal?.code).toBe('NON_POSITIVE_DATA');
  });
});

describe('derivative', () => {
  it('derivative of t² is 2t everywhere (including the ends) on a non-uniform grid, with a noise warning', () => {
    const t = [0, 0.1, 0.25, 0.3, 0.5, 0.8, 1.0];
    const r = run<Series>('derivative', { signal: { t, v: t.map((x) => x * x), unit: 'm' } });
    r.out.v.forEach((d, i) => expect(d).toBeCloseTo(2 * t[i]!, 10));
    expect(r.out.unit).toBe('m/s');
    expect(r.warnings[0]).toMatch(/amplify measurement noise/);
  });
  it('refuses non-increasing time and reports degC rates as differences', () => {
    expect(runOperator('derivative', { signal: { t: [0, 1, 1, 2], v: [0, 1, 2, 3], unit: 'mm' } }).refusal?.code).toBe('NON_MONOTONIC_TIME');
    const r = runOperator('derivative', { signal: { t: [0, 1, 2], v: [20, 21, 22], unit: 'degC' } });
    expect(r.unit).toBe('delta_degC/s');
  });
});

describe('fft', () => {
  it('finds the 0.5 Hz peak of the noisy sine with roughly its amplitude, and states Nyquist', () => {
    const r = run<Spectrum>('fft', { signal: noisySine() });
    expect(r.out.nyquistHz).toBeCloseTo(5, 12);
    expect(r.out.resolutionHz).toBeCloseTo(0.05, 12);
    expect(Math.abs(r.out.peak!.f - 0.5)).toBeLessThan(0.01);
    expect(r.out.peak!.magnitude).toBeGreaterThan(17);
    expect(r.out.peak!.magnitude).toBeLessThan(21);
    expect(r.warnings.join(' ')).toMatch(/Nyquist/);
  });
  it('finds a 3 Hz tone and flags a peak near Nyquist as a possible alias', () => {
    const r = run<Spectrum>('fft', { signal: sampled(50, 4, (t) => Math.cos(2 * Math.PI * 3 * t)) });
    expect(Math.abs(r.out.peak!.f - 3)).toBeLessThan(0.05);
    const near = runOperator('fft', { signal: sampled(10, 10, (t) => Math.sin(2 * Math.PI * 4.6 * t)) });
    expect(near.warnings.join(' ')).toMatch(/alias/);
  });
  it('refuses non-uniform sampling and invalid samples', () => {
    const s = noisySine();
    const jittered: Series = { ...s, t: s.t.map((t, i) => t + (i % 3 === 0 ? 0.02 : 0)) };
    const r = runOperator('fft', { signal: jittered });
    expect(r.output).toBeNull();
    expect(r.refusal?.code).toBe('NON_UNIFORM_SAMPLING');
    expect(r.refusal?.message).toMatch(/resample_uniform/);
    expect(runOperator('fft', { signal: { ...s, v: s.v.map((v, i) => (i === 7 ? NaN : v)) } }).refusal?.code).toBe('INVALID_SAMPLES');
  });
});

const pendulum = {
  id: 'pendulum', label: 'Simple pendulum', expression: '2*pi*sqrt(L/g)',
  output: { symbol: 'T', quantity: 'time', unit: 's' },
  symbols: { L: { quantity: 'length', unit: 'm' }, g: { quantity: 'acceleration', unit: 'm/s^2', value: 9.81 } },
  assumptions: ['small angles'],
};

describe('model_eval and the expression interpreter', () => {
  it('evaluates with precedence, right-associative powers and unary minus; rejects code', () => {
    expect(evaluate('2 + 3 * 4 ^ 2 / 8', {})).toBe(8);
    expect(evaluate('2^3^2', {})).toBe(512);
    expect(evaluate('-x^2', { x: 3 })).toBe(-9);
    expect(evaluate('sqrt(abs(-16)) + log(e)', {})).toBe(5);
    expect(() => evaluate('constructor.constructor("return 1")()', {})).toThrow();
    expect(() => evaluate('alert(1)', {})).toThrow(/Unknown function/);
    expect(() => evaluate('x; y', { x: 1, y: 2 })).toThrow();
  });

  it('converts an input to the symbol unit (mm -> m) and uses stated values', () => {
    const r = run<Scalar>('model_eval', { L: { value: 500, unit: 'mm' } }, { model: pendulum });
    expect(r.out.value).toBeCloseTo(2 * Math.PI * Math.sqrt(0.5 / 9.81), 12);
    expect(r.unit).toBe('s');
  });

  it('evaluates over a series time base and as a sweep', () => {
    const s = run<Series>('model_eval', { L: { t: [0, 1], v: [0.25, 1], unit: 'm' } }, { model: pendulum });
    expect(s.out.t).toEqual([0, 1]);
    expect(s.out.v[1]).toBeCloseTo(2 * Math.PI / Math.sqrt(9.81), 12);
    const c = run<XY>('model_eval', {}, { model: pendulum, sweep: { symbol: 'L', from: 0.1, to: 1, n: 10 } });
    expect(c.out.x).toHaveLength(10);
    expect(c.out.y[9]).toBeCloseTo(2 * Math.PI / Math.sqrt(9.81), 12);
  });

  it('refuses missing symbols, wrong dimensions and bad syntax', () => {
    expect(runOperator('model_eval', {}, { model: pendulum }).refusal?.code).toBe('MISSING_INPUT');
    expect(runOperator('model_eval', { L: { value: 2, unit: 's' } }, { model: pendulum }).refusal?.code).toBe('UNIT_MISMATCH');
    expect(runOperator('model_eval', {}, { model: { ...pendulum, expression: '2*pi*sqrt(L/g' } }).refusal?.code).toBe('EXPRESSION_ERROR');
  });
});

describe('residual', () => {
  it('subtracts on a shared time base, broadcasts a scalar, and combines scalar uncertainties', () => {
    const m: Series = { t: [0, 1, 2], v: [10, 12, 14], unit: 'mm' };
    expect(run<Series>('residual', { measured: m, predicted: { t: [0, 1, 2], v: [9, 12, 15], unit: 'mm' } }).out.v).toEqual([1, 0, -1]);
    expect(run<Series>('residual', { measured: m, predicted: { value: 12, unit: 'mm' } }).out.v).toEqual([-2, 0, 2]);
    const s = run<Scalar>('residual', { measured: { value: 2.01, unit: 's', uncertainty: 0.03 }, predicted: { value: 2.0, unit: 's', uncertainty: 0.04 } });
    expect(s.out.value).toBeCloseTo(0.01, 12);
    expect(s.out.uncertainty).toBeCloseTo(0.05, 12);
  });
  it('refuses unit mismatch (same dimension or not) and misaligned series', () => {
    const m: Series = { t: [0, 1], v: [10, 12], unit: 'mm' };
    const r = runOperator('residual', { measured: m, predicted: { t: [0, 1], v: [0.01, 0.012], unit: 'm' } });
    expect(r.refusal?.code).toBe('UNIT_MISMATCH');
    expect(r.refusal?.message).toMatch(/unit_convert/);
    expect(runOperator('residual', { measured: m, predicted: { value: 1, unit: 's' } }).refusal?.code).toBe('UNIT_MISMATCH');
    expect(runOperator('residual', { measured: m, predicted: { t: [0, 2], v: [1, 1], unit: 'mm' } }).refusal?.code).toBe('MISALIGNED');
  });
});

describe('trial_aggregate', () => {
  it('groups by condition with mean, sd, n and sem, skips excluded trials, and feeds linear_fit', () => {
    const set: TrialSet = {
      unit: 's', conditionUnits: { length: 'm' },
      trials: [
        { id: 'a', conditions: { length: 0.5 }, value: 1.40 },
        { id: 'b', conditions: { length: 0.5 }, value: 1.44 },
        { id: 'c', conditions: { length: 0.5 }, value: 9.99, state: 'excluded' },
        { id: 'd', conditions: { length: 1.0 }, value: 2.00 },
        { id: 'e', conditions: { length: 1.0 }, value: 2.02 },
        { id: 'f', conditions: { length: 1.5 }, value: 2.46 },
      ],
    };
    const r = run<Aggregate>('trial_aggregate', { trials: set });
    expect(r.out.groups.map((g) => g.n)).toEqual([2, 2, 1]);
    expect(r.out.groups[0]!.mean).toBeCloseTo(1.42, 12);
    expect(r.out.groups[0]!.sd).toBeCloseTo(Math.sqrt(0.0008), 12);
    expect(r.out.groups[0]!.sem).toBeCloseTo(0.02, 12);
    expect(r.out.xy).toMatchObject({ x: [0.5, 1, 1.5], xUnit: 'm', yUnit: 's' });
    expect(r.warnings.join(' ')).toMatch(/1 trial\(s\) left out/);
    expect(r.warnings.join(' ')).toMatch(/single trial/);
    const fit = run<LinearFit>('linear_fit', { y: r.out });
    expect(fit.unit).toBe('s/m');
    expect(fit.out.n).toBe(3);
  });
});

describe('quality_classify', () => {
  it('counts gaps, stale runs, out-of-range sentinels, duplicates and clock regressions without changing values', () => {
    const t = [0, 0.1, 0.2, 0.2, 0.3, 0.25, 1.5, 1.6, 1.7, 1.8];
    const v = [5, 32767, 7, 7, 8, 9, 10, 10, 10, 10];
    const r = run<QualityReport>('quality_classify', { signal: { t, v, unit: 'mm' } }, { sentinels: [32767], staleRepeats: 4 });
    expect(r.out.v).toEqual(v);
    expect(r.out.counts).toMatchObject({ samples: 10, outOfRange: 1, duplicates: 1, clockRegressions: 1, gaps: 1, stale: 4 });
    expect(r.out.quality[1]).toContain('out-of-range');
    expect(r.out.quality[3]).toContain('duplicate');
    expect(r.out.quality[5]).toContain('clock-regression');
    expect(r.out.quality[6]).toContain('gap-before');
    expect(r.out.quality[0]).toEqual(['ok']);
    expect(r.out.observedRateHz).toBeCloseTo(10, 6);
    // Downstream statistics skip the flagged sentinel.
    expect((runOperator('robust_summary', { signal: r.out }).output as Summary).max).toBe(10);
  });
});

describe('grid operators', () => {
  const grid: GridFrames = {
    t: [0, 0.1],
    unit: 'mm',
    frames: [
      { rows: 2, cols: 2, values: [400, 300, null, 500] },
      { rows: 2, cols: 2, values: [null, null, null, null] },
    ],
  };

  it('grid_select_zone picks by index or row/col and keeps invalid zones as flagged NaN', () => {
    const r = run<Series>('grid_select_zone', { grid }, { zone: { row: 0, col: 1 } });
    expect(r.out.v[0]).toBe(300);
    expect(Number.isNaN(r.out.v[1])).toBe(true);
    expect(r.out.quality![1]).toEqual(['invalid']);
    expect(runOperator('grid_select_zone', { grid }, { zone: 9 }).refusal?.code).toBe('BAD_PARAMS');
  });

  it('grid_min ignores nulls and reports the zone', () => {
    const r = run<GridMinSeries>('grid_min', { grid });
    expect(r.out.v[0]).toBe(300);
    expect(r.out.zone).toEqual([1, null]);
    expect(r.out.quality![1]).toEqual(['invalid']);
  });

  it('grid_to_points places zones on rays from the stated FoV and is flagged for calibration', () => {
    const one: GridFrames = { t: [0], unit: 'mm', frames: [{ rows: 1, cols: 1, values: [1000] }] };
    const centre = run<PointFrames>('grid_to_points', { grid: one }, { fovDeg: 45, orientation: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 } });
    expect(centre.out.needsCalibration).toBe(true);
    expect(centre.warnings.join(' ')).toMatch(/calibrat/);
    const p = centre.out.frames[0]!.points[0]!;
    expect([p.x, p.y, p.z].map((x) => +x.toFixed(9))).toEqual([0, 0, 1000]);

    // 2x2 grid, 60° FoV: top-left zone centre sits at u = -tan(30°)/2, v = +tan(30°)/2 on the image plane.
    const r = run<PointFrames>('grid_to_points', { grid }, { fovDeg: 60, orientation: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 } });
    const pts = r.out.frames[0]!.points;
    expect(pts.map((q) => q.zone)).toEqual([0, 1, 3]);
    const tl = pts[0]!;
    const u = -Math.tan(Math.PI / 6) / 2;
    const len = Math.hypot(u, -u, 1);
    expect(tl.x).toBeCloseTo((u / len) * 400, 9);
    expect(tl.y).toBeCloseTo((-u / len) * 400, 9);
    expect(Math.hypot(tl.x, tl.y, tl.z)).toBeCloseTo(400, 9);
    expect(r.out.frames[1]!.points).toEqual([]);

    // Yaw 90° turns the boresight (+z) onto +x.
    const yawed = run<PointFrames>('grid_to_points', { grid: one }, { fovDeg: 45, orientation: { yawDeg: 90, pitchDeg: 0, rollDeg: 0 } });
    const q = yawed.out.frames[0]!.points[0]!;
    expect([q.x, q.y, q.z].map((x) => Math.round(x))).toEqual([1000, 0, 0]);
  });

  it('grid_to_points refuses without a stated orientation', () => {
    expect(runOperator('grid_to_points', { grid }, { fovDeg: 45 }).refusal?.code).toBe('BAD_PARAMS');
  });
});

describe('stand-in shapes and flagged samples', () => {
  it('compares a measured period with a model prediction', () => {
    const ev = runOperator('zero_crossings', { signal: noisySine() }).output!;
    const period = runOperator('period_estimate', { events: ev }).output!;
    const predicted = runOperator('model_eval', { L: { value: 0.994, unit: 'm' } }, { model: pendulum }).output!;
    const r = run<Scalar>('residual', { measured: period, predicted });
    expect(r.refusal).toBeUndefined();
    expect(Math.abs(r.out.value)).toBeLessThan(0.02);
    expect(r.out.uncertainty).toBeGreaterThan(0);
  });

  it('resample, median and derivative never use flagged samples; fft refuses them', () => {
    const s: Series = {
      t: [0, 0.1, 0.2, 0.3, 0.4, 0.5], v: [0, 1, 32767, 3, 4, 5], unit: 'mm',
      quality: [['ok'], ['ok'], ['out-of-range'], ['ok'], ['ok'], ['ok']],
    };
    const rs = run<Series>('resample_uniform', { signal: s }, { rateHz: 10, maxGapS: 0.25 });
    expect(Math.max(...rs.out.v)).toBeLessThanOrEqual(5);
    expect(rs.out.v[2]).toBeCloseTo(2, 12);
    expect(run<Series>('moving_median', { signal: s }, { size: 3 }).out.v[2]).toBe(2);
    const d = run<Series>('derivative', { signal: s });
    d.out.v.forEach((x) => expect(x).toBeCloseTo(10, 9));
    const clean = sampled(10, 2, (t) => Math.sin(2 * Math.PI * t));
    const flagged: Series = { ...clean, quality: clean.t.map((_, i) => (i === 4 ? ['saturated'] : ['ok'])) };
    expect(runOperator('fft', { signal: flagged }).refusal?.code).toBe('INVALID_SAMPLES');
  });
});

describe('recorded physical data', () => {
  it('quality_classify finds the duplicate host timestamps in the real 20 s capture', async () => {
    const { readFileSync } = await import('node:fs');
    const lines = readFileSync(new URL('../../../fixtures/recorded/2026-12-04-distance-min-static.ndjson', import.meta.url), 'utf8')
      .split('\n').filter(Boolean).map((l) => JSON.parse(l) as { host_t: number; packet: { payload?: { value?: number } } });
    const rows = lines.filter((l) => typeof l.packet.payload?.value === 'number');
    const s: Series = { t: rows.map((r) => r.host_t), v: rows.map((r) => r.packet.payload!.value!), unit: 'mm' };
    const q = run<QualityReport>('quality_classify', { signal: s }, { sentinels: [32767] });
    expect(q.out.counts.samples).toBe(rows.length);
    expect(q.out.counts.duplicates).toBeGreaterThan(0);
    const summary = run<Summary>('robust_summary', { signal: q.out });
    expect(summary.out.n).toBe(rows.length - q.out.counts.outOfRange - q.out.counts.nonFinite);
  });
});

describe('fits with an x series exclude flagged pairs', () => {
  it('drops pairs where x or y is flagged, for linear_fit and power_fit', () => {
    const ok: ['ok'] = ['ok'];
    const x: Series = { t: [0, 1, 2, 3, 4, 5], v: [1, 2, 3, 4, 32767, 6], unit: 'm', quality: [ok, ok, ok, ok, ['out-of-range'], ok] };
    const y: Series = { t: [0, 1, 2, 3, 4, 5], v: [2, 4, 32767, 8, 10, 12], unit: 's', quality: [ok, ok, ['invalid'], ok, ok, ok] };
    const lin = run<LinearFit>('linear_fit', { y, x });
    expect(lin.out.n).toBe(4);
    expect(lin.out.slope.value).toBeCloseTo(2, 12);
    expect(lin.out.intercept.value).toBeCloseTo(0, 12);
    expect(lin.warnings.join(' ')).toMatch(/2 x\/y pair\(s\) excluded/);
    const pow = run<PowerFit>('power_fit', { y, x });
    expect(pow.out.n).toBe(4);
    expect(pow.out.exponent.value).toBeCloseTo(1, 12);
    expect(pow.out.prefactor.value).toBeCloseTo(2, 12);
  });
});
