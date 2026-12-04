import { describe, expect, it } from 'vitest';
import {
  UnitError,
  convert,
  dimensionOf,
  divideUnits,
  formatQuantity,
  isAffine,
  kindDimension,
  multiplyUnits,
  parseUnit,
  sameDimension,
  tryParseUnit,
  unitMatchesKind,
} from './index';

const code = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return e instanceof UnitError ? e.code : 'NOT_A_UNIT_ERROR';
  }
  return undefined;
};

describe('parseUnit', () => {
  it('parses products, quotients and powers', () => {
    const a = parseUnit('m/s^2');
    expect(a.dim).toMatchObject({ L: 1, T: -2, M: 0, angle: 0 });
    expect(a.scale).toBe(1);
    expect(sameDimension('m/s^2', 'm*s^-1/s')).toBe(true);
    expect(sameDimension('m/s', 'm/s^2')).toBe(false);
    expect(parseUnit(' m / s^2 ').canonical).toBe('m/s^2');
    expect(parseUnit('m/(s*s)').canonical).toBe('m/s^2');
    expect(parseUnit('kg').scale).toBe(1);
    expect(parseUnit('g').scale).toBe(0.001);
    expect(parseUnit('µm').canonical).toBe('um');
    expect(parseUnit('um').scale).toBe(1e-6);
    expect(parseUnit('ns').scale).toBe(1e-9);
  });

  it('keeps g (gram) and g0 (standard gravity) apart', () => {
    expect(dimensionOf('g')).toMatchObject({ M: 1, L: 0 });
    expect(sameDimension('g0', 'm/s^2')).toBe(true);
    expect(sameDimension('g0', 'g')).toBe(false);
  });

  it('rejects bad syntax and unknown units with typed errors', () => {
    expect(code(() => parseUnit(''))).toBe('SYNTAX');
    expect(code(() => parseUnit('m/'))).toBe('SYNTAX');
    expect(code(() => parseUnit('2*m'))).toBe('SYNTAX');
    expect(code(() => parseUnit('m^1.5'))).toBe('SYNTAX');
    expect(code(() => parseUnit('furlong'))).toBe('UNKNOWN_UNIT');
    expect(code(() => parseUnit('kmin'))).toBe('UNKNOWN_UNIT');
    const r = tryParseUnit('m/s^');
    expect(r.ok).toBe(false);
  });
});

describe('convert', () => {
  it('mm <-> m exactly', () => {
    expect(convert(18, 'mm', 'm')).toBe(0.018);
    expect(convert(0.018, 'm', 'mm')).toBe(18);
    expect(convert(1, 'km', 'cm')).toBe(100000);
    expect(convert(250, 'ms', 's')).toBe(0.25);
    expect(convert(1.5, 'h', 'min')).toBe(90);
  });

  it('m/s^2 <-> g0', () => {
    expect(convert(1, 'g0', 'm/s^2')).toBe(9.80665);
    expect(convert(19.6133, 'm/s^2', 'g0')).toBeCloseTo(2, 12);
    expect(convert(9806.65, 'mm/s^2', 'g0')).toBeCloseTo(1, 12);
  });

  it('Hz is 1/s', () => {
    expect(sameDimension('Hz', '1/s')).toBe(true);
    expect(convert(5, 'Hz', '1/s')).toBe(5);
    expect(convert(2, 'kHz', 'Hz')).toBe(2000);
    expect(convert(0.5, 's^-1', 'Hz')).toBe(0.5);
  });

  it('deg <-> rad, and angular rate is not frequency', () => {
    expect(convert(180, 'deg', 'rad')).toBeCloseTo(Math.PI, 14);
    expect(convert(Math.PI / 2, 'rad', 'deg')).toBeCloseTo(90, 12);
    expect(convert(90, 'dps', 'rad/s')).toBeCloseTo(Math.PI / 2, 14);
    expect(sameDimension('dps', 'deg/s')).toBe(true);
    expect(code(() => convert(1, 'rad/s', 'Hz'))).toBe('DIMENSION_MISMATCH');
  });

  it('converts absolute temperatures with offsets', () => {
    expect(convert(25, 'degC', 'K')).toBeCloseTo(298.15, 12);
    expect(convert(0, 'K', 'degC')).toBeCloseTo(-273.15, 12);
    expect(convert(212, 'degF', 'degC')).toBeCloseTo(100, 12);
    expect(convert(-40, 'degC', 'degF')).toBeCloseTo(-40, 12);
    expect(convert(300, 'K', 'degF')).toBeCloseTo(80.33, 12);
    // Differences convert by scale only.
    expect(convert(10, 'delta_degC', 'K')).toBe(10);
    expect(convert(9, 'delta_degF', 'delta_degC')).toBeCloseTo(5, 12);
  });

  it('refuses to convert across dimensions', () => {
    expect(code(() => convert(1, 'm', 's'))).toBe('DIMENSION_MISMATCH');
    expect(code(() => convert(1, 'm/s', 'm/s^2'))).toBe('DIMENSION_MISMATCH');
  });
});

describe('affine temperatures', () => {
  it('flags degC and degF as affine, K and differences not', () => {
    expect(isAffine('degC')).toBe(true);
    expect(isAffine('degF')).toBe(true);
    expect(isAffine('K')).toBe(false);
    expect(isAffine('delta_degC')).toBe(false);
    expect(parseUnit('degC').offset).toBe(273.15);
  });

  it('rejects multiplying or compounding an absolute temperature', () => {
    expect(code(() => multiplyUnits('degC', 'degC'))).toBe('AFFINE_OPERATION');
    expect(code(() => multiplyUnits('degC', '1'))).toBe('AFFINE_OPERATION');
    expect(code(() => divideUnits('degC', 's'))).toBe('AFFINE_OPERATION');
    expect(code(() => parseUnit('degC^2'))).toBe('AFFINE_COMPOUND');
    expect(code(() => parseUnit('degC*2'))).toBe('SYNTAX');
    expect(code(() => parseUnit('degC/s'))).toBe('AFFINE_COMPOUND');
    expect(code(() => parseUnit('1/degF'))).toBe('AFFINE_COMPOUND');
  });

  it('allows temperature-difference compounds', () => {
    expect(divideUnits('delta_degC', 's')).toBe('delta_degC/s');
    expect(convert(1, 'delta_degC/min', 'K/s')).toBeCloseTo(1 / 60, 15);
  });
});

describe('unit algebra', () => {
  it('returns canonical strings', () => {
    expect(divideUnits('m', 's^2')).toBe('m/s^2');
    expect(divideUnits('m/s', 's')).toBe('m/s^2');
    expect(multiplyUnits('m/s', 's')).toBe('m');
    expect(divideUnits('m', 'm')).toBe('1');
    expect(divideUnits('1', 's')).toBe('1/s');
    expect(divideUnits('m', 'kg*s')).toBe('m/(kg*s)');
    expect(multiplyUnits('m*s^-1', 'm')).toBe('m^2/s');
  });
});

describe('quantity kinds', () => {
  it('maps kinds to dimensions', () => {
    expect(sameDimension('m/s^2', kindDimension('acceleration')!)).toBe(true);
    expect(sameDimension('g0', kindDimension('acceleration-g')!)).toBe(true);
    expect(sameDimension('Hz', kindDimension('frequency')!)).toBe(true);
    expect(sameDimension('dps', kindDimension('angular-rate')!)).toBe(true);
    expect(sameDimension('dps', kindDimension('frequency')!)).toBe(false);
    expect(kindDimension('other')).toBeNull();
  });

  it('keeps ppm, %RH and counts as distinct dimensionless kinds', () => {
    expect(sameDimension('ppm', '%RH')).toBe(false);
    expect(sameDimension('ppm', '%')).toBe(false);
    expect(sameDimension('counts', '1')).toBe(false);
    expect(code(() => convert(400, 'ppm', '%RH'))).toBe('DIMENSION_MISMATCH');
    expect(sameDimension(kindDimension('concentration')!, kindDimension('relative-humidity')!)).toBe(false);
    expect(sameDimension(kindDimension('signal-level')!, kindDimension('dimensionless')!)).toBe(false);
    expect(unitMatchesKind('ppm', 'concentration')).toBe(true);
    expect(unitMatchesKind('ppm', 'relative-humidity')).toBe(false);
    expect(unitMatchesKind('%RH', 'relative-humidity')).toBe(true);
    expect(convert(50, '%', '1')).toBe(0.5);
  });

  it('rejects an absolute scale for a temperature difference', () => {
    expect(unitMatchesKind('degC', 'temperature')).toBe(true);
    expect(unitMatchesKind('degC', 'temperature-difference')).toBe(false);
    expect(unitMatchesKind('K', 'temperature-difference')).toBe(true);
    expect(unitMatchesKind('not-a-unit', 'length')).toBe(false);
  });
});

describe('formatQuantity', () => {
  it('prints exactly the requested significant figures', () => {
    expect(formatQuantity(0.0180000001, 'm', { sig: 3 })).toBe('0.0180 m');
    expect(formatQuantity(123.456, 'mm', { sig: 2 })).toBe('120 mm');
    expect(formatQuantity(12345, 'mm', { sig: 3 })).toBe('12300 mm');
    expect(formatQuantity(9.996, 's', { sig: 3 })).toBe('10.0 s');
    expect(formatQuantity(-0.00049, 'm', { sig: 1 })).toBe('-0.0005 m');
    expect(formatQuantity(3.14159, 'rad')).toBe('3.14 rad');
    expect(formatQuantity(6.02e23, '1', { sig: 3 })).toBe('6.02e23');
    expect(formatQuantity(1.5e-7, 's', { sig: 2 })).toBe('1.5e-7 s');
  });

  it('uses display spellings for units', () => {
    expect(formatQuantity(21.456, 'degC', { sig: 3 })).toBe('21.5 °C');
    expect(formatQuantity(30, 'deg', { sig: 2 })).toBe('30°');
    expect(formatQuantity(9.81, 'm/s^2', { sig: 3 })).toBe('9.81 m/s^2');
    expect(formatQuantity(4.2, 'um', { sig: 2 })).toBe('4.2 µm');
    expect(formatQuantity(Number.NaN, 'm')).toBe('— m');
  });
});
