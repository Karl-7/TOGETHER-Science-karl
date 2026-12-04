/**
 * Referee: analysis operators against independent reference computations.
 * Each expected value is computed here from first principles, never by calling the operator twice.
 */
import { describe, expect, it } from 'vitest';
import { runOperator } from '@together/operators';
import { channel, rng } from './helpers';

type Any = any;

function sumsq(xs: number[]) { return xs.reduce((a, b) => a + b * b, 0); }
function sum(xs: number[]) { return xs.reduce((a, b) => a + b, 0); }

describe('period_estimate', () => {
  it('recovers a known period from jittered events (mean = span / cycles, SE = sd/sqrt(n))', () => {
    const T = 1.37;
    const r = rng(42);
    const t = Array.from({ length: 21 }, (_, k) => 0.3 + k * T + (r() - 0.5) * 0.04);
    const events = { kind: 'events', unit: 's', valueUnit: 'mm', events: t.map((x) => ({ t: x, direction: 'rising' as const })) };
    const res = runOperator('period_estimate', { events } as Any, { select: 'rising' });
    expect(res.refusal).toBeUndefined();
    const out = res.output as Any;
    const periods = t.slice(1).map((x, i) => x - t[i]!);
    const n = periods.length;
    const mean = sum(periods) / n;
    const sd = Math.sqrt(periods.reduce((a, p) => a + (p - mean) ** 2, 0) / (n - 1));
    expect(out.cycles).toBe(20);
    expect(out.value).toBeCloseTo((t[20]! - t[0]!) / 20, 12);
    expect(Math.abs(out.value - T)).toBeLessThan(0.005);
    expect(out.uncertainty).toBeCloseTo(sd / Math.sqrt(n), 12);
    expect(res.unit).toBe('s');
  });

  it('ignores opposite-direction events and handles two events per cycle', () => {
    const T = 0.9;
    const ev: Any[] = [];
    for (let k = 0; k < 12; k++) {
      ev.push({ t: k * T, direction: 'falling' });
      ev.push({ t: k * T + 0.2, direction: 'rising' });
    }
    const one = runOperator('period_estimate', { events: { kind: 'events', unit: 's', valueUnit: 'mm', events: ev } } as Any, { select: 'falling' });
    expect((one.output as Any).value).toBeCloseTo(T, 10);
    const both = runOperator('period_estimate', { events: { kind: 'events', unit: 's', valueUnit: 'mm', events: ev } } as Any, { select: 'all', eventsPerCycle: 2 });
    expect((both.output as Any).value).toBeCloseTo(T, 10);
  });

  it('end to end: noisy sine -> zero_crossings -> period_estimate within 1%', () => {
    const T = 1.6, fs = 25, r = rng(7);
    const t = Array.from({ length: fs * 20 }, (_, i) => i / fs);
    const v = t.map((x) => 300 + 80 * Math.sin((2 * Math.PI * x) / T) + (r() - 0.5) * 6);
    const zc = runOperator('zero_crossings', { signal: { t, v, unit: 'mm' } } as Any, {});
    expect(zc.refusal).toBeUndefined();
    const pe = runOperator('period_estimate', { events: zc.output } as Any, {});
    expect(pe.refusal).toBeUndefined();
    expect(Math.abs((pe.output as Any).value - T) / T).toBeLessThan(0.01);
  });

  it('refuses with too few cycles (2 cycles < minimum 3)', () => {
    const events = { kind: 'events', unit: 's', valueUnit: 'mm', events: [0, 1, 2].map((t) => ({ t, direction: 'rising' })) };
    const res = runOperator('period_estimate', { events } as Any, {});
    expect(res.output).toBeNull();
    expect(res.refusal?.code).toBe('TOO_FEW_CYCLES');
  });

  it('cannot be configured below 3 cycles', () => {
    const events = { kind: 'events', unit: 's', valueUnit: 'mm', events: [0, 1, 2].map((t) => ({ t, direction: 'rising' })) };
    const res = runOperator('period_estimate', { events } as Any, { minCycles: 1 });
    expect(res.output).toBeNull();
    expect(res.refusal?.code).toBe('BAD_PARAMS');
  });

  it('flat signal yields no fabricated period', () => {
    const t = Array.from({ length: 200 }, (_, i) => i / 10);
    const zc = runOperator('zero_crossings', { signal: { t, v: t.map(() => 400), unit: 'mm' } } as Any, {});
    const pe = runOperator('period_estimate', { events: zc.output } as Any, {});
    expect(pe.output).toBeNull();
    expect(pe.refusal?.code).toBe('TOO_FEW_CYCLES');
  });
});

describe('linear_fit', () => {
  /** Closed-form OLS using raw sums (a different formula from the product's centred one). */
  function reference(x: number[], y: number[]) {
    const n = x.length;
    const Sx = sum(x), Sy = sum(y), Sxx = sumsq(x), Sxy = sum(x.map((xi, i) => xi * y[i]!));
    const D = n * Sxx - Sx * Sx;
    const b = (n * Sxy - Sx * Sy) / D;
    const a = (Sy * Sxx - Sx * Sxy) / D;
    const res = x.map((xi, i) => y[i]! - (a + b * xi));
    const s2 = sumsq(res) / (n - 2);
    const seB = Math.sqrt((n * s2) / D);
    const seA = Math.sqrt((s2 * Sxx) / D);
    const my = Sy / n;
    const r2 = 1 - sumsq(res) / sumsq(y.map((yi) => yi - my));
    return { a, b, seA, seB, r2 };
  }

  it('matches closed-form least squares, standard errors and r² on random data', () => {
    const r = rng(99);
    for (let trial = 0; trial < 20; trial++) {
      const n = 3 + Math.floor(r() * 30);
      const x = Array.from({ length: n }, () => r() * 10 - 2);
      const y = x.map((xi) => 1.7 - 0.6 * xi + (r() - 0.5) * 2);
      const ref = reference(x, y);
      const res = runOperator('linear_fit', { y: { kind: 'xy', x, y, xUnit: 'm', yUnit: 's^2' } } as Any, {});
      expect(res.refusal).toBeUndefined();
      const f = res.output as Any;
      expect(f.slope.value).toBeCloseTo(ref.b, 9);
      expect(f.intercept.value).toBeCloseTo(ref.a, 9);
      expect(f.slope.uncertainty).toBeCloseTo(ref.seB, 9);
      expect(f.intercept.uncertainty).toBeCloseTo(ref.seA, 9);
      expect(f.r2).toBeCloseTo(ref.r2, 9);
      expect(f.slope.unit).toBe('s^2/m');
    }
  });

  it('series input: slope in y-unit per second, exact on a noiseless line', () => {
    const t = [0, 0.1, 0.25, 0.4, 0.7];
    const res = runOperator('linear_fit', { y: { t, v: t.map((x) => 150 + 50 * x), unit: 'mm' } } as Any, {});
    expect((res.output as Any).slope.value).toBeCloseTo(50, 10);
    expect(res.unit).toBe('mm/s');
  });

  it('refuses fewer than 3 points and constant x', () => {
    expect(runOperator('linear_fit', { y: { kind: 'xy', x: [1, 2], y: [1, 2], xUnit: 'm', yUnit: 's' } } as Any, {}).refusal?.code).toBe('INSUFFICIENT_DATA');
    expect(runOperator('linear_fit', { y: { kind: 'xy', x: [1, 1, 1], y: [1, 2, 3], xUnit: 'm', yUnit: 's' } } as Any, {}).refusal?.code).toBe('INSUFFICIENT_DATA');
  });

  it('leaves out samples flagged out-of-range (32767) when an x series is given', () => {
    const t = [0, 1, 2, 3, 4];
    const x = { t, v: [0, 1, 2, 3, 4], unit: 's' };
    const y = { t, v: [10, 20, 32767, 40, 50], unit: 'mm', quality: [['ok'], ['ok'], ['out-of-range', 'invalid'], ['ok'], ['ok']] };
    const res = runOperator('linear_fit', { y, x } as Any, {});
    expect(res.refusal).toBeUndefined();
    // Without the flagged sample the data is exactly y = 10 + 10 x.
    expect((res.output as Any).n).toBe(4);
    expect((res.output as Any).slope.value).toBeCloseTo(10, 9);
  });
});

describe('fft', () => {
  const tone = (f: number, A: number, fs: number, n: number, jitter = 0, seed = 1) => {
    const r = rng(seed);
    const t = Array.from({ length: n }, (_, i) => i / fs + (i > 0 && i < n - 1 ? (r() - 0.5) * jitter / fs : 0));
    return { t, v: t.map((x) => 5 + A * Math.sin(2 * Math.PI * f * x)), unit: 'mm' };
  };

  it('finds an on-bin tone with the right amplitude', () => {
    const res = runOperator('fft', { signal: tone(2.5, 3, 20, 200) } as Any, {});
    expect(res.refusal).toBeUndefined();
    const s = res.output as Any;
    expect(Math.abs(s.peak.f - 2.5)).toBeLessThan(s.resolutionHz / 2);
    expect(s.peak.magnitude).toBeCloseTo(3, 1);
    expect(s.nyquistHz).toBeCloseTo(10, 9);
  });

  it('locates an off-bin tone within one bin', () => {
    const res = runOperator('fft', { signal: tone(2.37, 1, 20, 256) } as Any, {});
    const s = res.output as Any;
    expect(Math.abs(s.peak.f - 2.37)).toBeLessThan(s.resolutionHz);
  });

  it('a 13 Hz tone sampled at 20 Hz folds to 7 Hz (aliasing is visible, with a Nyquist warning)', () => {
    const res = runOperator('fft', { signal: tone(13, 1, 20, 200) } as Any, {});
    const s = res.output as Any;
    expect(Math.abs(s.peak.f - 7)).toBeLessThan(s.resolutionHz);
    expect(res.warnings.join(' ')).toMatch(/Nyquist/);
  });

  it('refuses non-uniform sampling instead of silently resampling', () => {
    const res = runOperator('fft', { signal: tone(2, 1, 20, 128, 0.4, 3) } as Any, {});
    expect(res.output).toBeNull();
    expect(res.refusal?.code).toBe('NON_UNIFORM_SAMPLING');
  });

  it('refuses a series containing a flagged (out-of-range) sample', () => {
    const s = tone(2, 1, 20, 64);
    const quality = s.v.map((_, i) => (i === 10 ? ['out-of-range'] : ['ok']));
    const res = runOperator('fft', { signal: { ...s, quality } } as Any, {});
    expect(res.output).toBeNull();
  });
});

describe('derivative', () => {
  it('is exact for a quadratic on a non-uniform grid (3-point formulas)', () => {
    const t = [0, 0.07, 0.2, 0.26, 0.41, 0.55, 0.6, 0.83];
    const v = t.map((x) => 3 * x * x - 2 * x + 1);
    const res = runOperator('derivative', { signal: { t, v, unit: 'm' } } as Any, {});
    expect(res.refusal).toBeUndefined();
    const d = (res.output as Any).v as number[];
    t.forEach((x, i) => expect(d[i]).toBeCloseTo(6 * x - 2, 9));
    expect(res.unit).toBe('m/s');
    expect(res.warnings.join(' ')).toMatch(/noise/i);
  });

  it('central difference on a cubic has the known h² truncation error', () => {
    const h = 0.1;
    const t = Array.from({ length: 11 }, (_, i) => i * h);
    const res = runOperator('derivative', { signal: { t, v: t.map((x) => x ** 3), unit: 'mm' } } as Any, {});
    const d = (res.output as Any).v as number[];
    for (let i = 1; i < t.length - 1; i++) expect(d[i]).toBeCloseTo(3 * t[i]! ** 2 + h * h, 9);
  });

  it('a linear signal gives a constant rate everywhere including the ends', () => {
    const t = [0, 0.5, 1.5, 1.6, 3];
    const res = runOperator('derivative', { signal: { t, v: t.map((x) => 7 - 4 * x), unit: 'mm' } } as Any, {});
    for (const d of (res.output as Any).v) expect(d).toBeCloseTo(-4, 9);
  });

  it('a rate of an absolute temperature is a temperature-difference rate', () => {
    const t = [0, 1, 2, 3];
    const res = runOperator('derivative', { signal: { t, v: [20, 21, 22, 23], unit: 'degC' } } as Any, {});
    expect(res.unit).toBe('delta_degC/s');
  });

  it('refuses duplicated / regressing time instead of dividing by zero', () => {
    const res = runOperator('derivative', { signal: { t: [0, 1, 1, 2], v: [1, 2, 3, 4], unit: 'mm' } } as Any, {});
    expect(res.output).toBeNull();
    expect(res.refusal?.code).toBe('NON_MONOTONIC_TIME');
  });
});

describe('operator registry sanity against the real registry units', () => {
  it('can convert the IMU acceleration channel unit declared in registry/modules/icm40608.json', () => {
    const res = runOperator('unit_convert', { signal: { t: [0, 1], v: [1, 0.5], unit: channel('imu.accel').quantity.unit } } as Any, { to: 'm/s^2' });
    expect(res.refusal).toBeUndefined();
    expect((res.output as Any).v[0]).toBeCloseTo(9.80665, 9);
  });

  it('robust_summary leaves out 32767 out-of-range samples', () => {
    const res = runOperator('robust_summary', { signal: { t: [0, 1, 2, 3], v: [100, 102, 32767, 98], unit: 'mm', quality: [['ok'], ['ok'], ['out-of-range'], ['ok']] } } as Any, {});
    const s = res.output as Any;
    expect(s.n).toBe(3);
    expect(s.max).toBe(102);
    expect(s.median).toBe(100);
  });
});
