/** Referee: units. Expected values are textbook constants, not product output. */
import { describe, expect, it } from 'vitest';
import {
  convert, dimensionOf, formatQuantity, isAffine, kindDimension, multiplyUnits, divideUnits, parseUnit, sameDimension, unitMatchesKind,
} from '@together/units';
import { compile } from '@together/compiler';
import { REGISTRY, channel, devStation, loadExperiment, raw, reparse, HERO } from './helpers';

describe('absolute temperature conversions', () => {
  it.each([
    [25, 'degC', 'K', 298.15],
    [0, 'degC', 'degF', 32],
    [100, 'degC', 'degF', 212],
    [-40, 'degC', 'degF', -40],
    [-40, 'degF', 'degC', -40],
    [0, 'degF', 'degC', -160 / 9],
    [300, 'K', 'degC', 26.85],
    [0, 'K', 'degF', -459.67],
    [98.6, 'degF', 'K', 310.15],
  ])('%s %s -> %s', (v, from, to, want) => {
    expect(convert(v, from, to)).toBeCloseTo(want, 9);
  });

  it('temperature differences scale without an offset', () => {
    expect(convert(1, 'delta_degC', 'K')).toBeCloseTo(1, 12);
    expect(convert(9, 'delta_degF', 'delta_degC')).toBeCloseTo(5, 12);
    expect(convert(9, 'delta_degF', 'K')).toBeCloseTo(5, 12);
    expect(isAffine('degC')).toBe(true);
    expect(isAffine('delta_degC')).toBe(false);
    expect(isAffine('K')).toBe(false);
  });

  it('round trip degC -> degF -> K -> degC is the identity', () => {
    for (const c of [-273.15, -12.5, 0, 21.3, 1000]) {
      expect(convert(convert(convert(c, 'degC', 'degF'), 'degF', 'K'), 'K', 'degC')).toBeCloseTo(c, 9);
    }
  });
});

describe('affine misuse is rejected', () => {
  it.each(['degC^2', 'degC/s', 'degC*m', 'm/degF', '1/degC'])('parseUnit(%s) throws', (u) => {
    expect(() => parseUnit(u)).toThrow();
  });
  it('multiplying or dividing an absolute temperature throws', () => {
    expect(() => multiplyUnits('degC', 's')).toThrow();
    expect(() => divideUnits('degF', 'h')).toThrow();
    expect(divideUnits('delta_degC', 's')).toBe('delta_degC/s');
  });
  it('a temperature-difference kind never accepts an absolute scale', () => {
    expect(unitMatchesKind('degC', 'temperature-difference')).toBe(false);
    expect(unitMatchesKind('K', 'temperature-difference')).toBe(true);
    expect(unitMatchesKind('delta_degC', 'temperature-difference')).toBe(true);
  });
});

describe('named dimensionless kinds never interchange', () => {
  it('ppm is not %RH, and neither is a plain percent', () => {
    expect(sameDimension('ppm', '%RH')).toBe(false);
    expect(sameDimension('%RH', '%')).toBe(false);
    expect(sameDimension('ppm', '%')).toBe(false);
    expect(() => convert(400, 'ppm', '%RH')).toThrow();
    expect(() => convert(50, '%RH', '1')).toThrow();
    expect(unitMatchesKind('ppm', 'relative-humidity')).toBe(false);
    expect(unitMatchesKind('%RH', 'concentration')).toBe(false);
  });
  it('ppm and percent scale correctly within their own kind', () => {
    expect(convert(1, '%', '1')).toBeCloseTo(0.01, 15);
  });
});

describe('g0 (standard gravity) is not g (gram)', () => {
  it('dimensions and scales differ', () => {
    expect(sameDimension('g0', 'g')).toBe(false);
    expect(convert(1, 'g0', 'm/s^2')).toBeCloseTo(9.80665, 12);
    expect(convert(1000, 'g', 'kg')).toBeCloseTo(1, 12);
    expect(convert(250, 'mg', 'g')).toBeCloseTo(0.25, 12);
    expect(() => convert(1, 'g', 'm/s^2')).toThrow();
    expect(sameDimension(dimensionOf('g0'), kindDimension('acceleration-g')!)).toBe(true);
    expect(unitMatchesKind('g', 'acceleration-g')).toBe(false);
    expect(unitMatchesKind('g', 'mass')).toBe(true);
  });

  it('the compiler rejects "g" as the unit of an acceleration-g variable (gram, not gravity)', () => {
    const m = raw(loadExperiment(HERO));
    m.variables.push({ id: 'tilt_acc', label: 'Acceleration along z', quantity: 'acceleration-g', unit: 'g', role: 'observed', source: { kind: 'manual', instrument: 'accelerometer app' } });
    const report = compile(reparse(m), { station: devStation(), registry: REGISTRY });
    const hit = report.diagnostics.find((d) => d.severity === 'error' && /UNIT/.test(d.code) && d.path.startsWith(`/variables/${m.variables.length - 1}`));
    expect(hit, JSON.stringify(report.diagnostics.map((d) => d.code))).toBeDefined();
  });

  it('every unit declared in registry/modules is understood by @together/units', () => {
    const unknown: string[] = [];
    for (const mod of REGISTRY) for (const c of mod.channels) {
      try { parseUnit(c.quantity.unit); } catch { unknown.push(`${c.id}: ${c.quantity.unit}`); }
    }
    expect(unknown).toEqual([]);
  });

  it('every registry channel unit matches its declared quantity kind', () => {
    const bad: string[] = [];
    for (const mod of REGISTRY) for (const c of mod.channels) {
      let ok = false;
      try { ok = unitMatchesKind(c.quantity.unit, c.quantity.kind); } catch { ok = false; }
      if (!ok) bad.push(`${c.id}: ${c.quantity.unit} as ${c.quantity.kind}`);
    }
    expect(bad).toEqual([]);
  });

  it('channel() helper sanity', () => { expect(channel('tof.min_distance').quantity.unit).toBe('mm'); });
});

describe('formatQuantity never adds precision', () => {
  it.each([
    [0.0123456, 'm', 3, '0.0123 m'],
    [1234.5, 'mm', 2, '1200 mm'],
    [25, 'degC', 3, '25.0 °C'],
    [9.80665, 'm/s^2', 4, '9.807 m/s^2'],
  ])('%s %s sig %s', (v, u, sig, want) => {
    expect(formatQuantity(v, u, { sig })).toBe(want);
  });
});
