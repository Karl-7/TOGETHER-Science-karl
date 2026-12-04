/** Thin wrappers over @together/units that turn its exceptions into results the operators can report. */
import { convert, divideUnits, isAffine, parseUnit, sameDimension, unitMatchesKind } from '@together/units';
import type { QuantityKind } from '@together/protocol';

export type Check = { ok: true } | { ok: false; unknown: boolean; message: string };

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function checkSameDimension(a: string, b: string): Check {
  try {
    return sameDimension(a, b)
      ? { ok: true }
      : { ok: false, unknown: false, message: `"${a}" and "${b}" have different dimensions.` };
  } catch (e) {
    return { ok: false, unknown: true, message: `Unit not understood: ${errText(e)}` };
  }
}

export function checkKind(unit: string, kind: QuantityKind): Check {
  try {
    parseUnit(unit);
  } catch (e) {
    return { ok: false, unknown: true, message: `Unit not understood: ${errText(e)}` };
  }
  return unitMatchesKind(unit, kind)
    ? { ok: true }
    : { ok: false, unknown: false, message: `"${unit}" is not a ${kind} unit.` };
}

/** Convert a value; affine units (degC, degF) are handled by @together/units. */
export function convertValue(v: number, from: string, to: string): number {
  return from === to ? v : convert(v, from, to);
}

/** Convert a difference or uncertainty (scale only, no offset). */
export function convertDelta(d: number, from: string, to: string): number {
  return from === to ? d : convert(d, from, to) - convert(0, from, to);
}

export function affine(unit: string): boolean {
  try {
    return isAffine(unit);
  } catch {
    return false;
  }
}

/**
 * Unit of a difference of two readings. Absolute temperatures (degC, degF) become their difference
 * units (delta_degC, delta_degF); every other unit is unchanged.
 */
export function differenceUnit(unit: string): string {
  return affine(unit) ? `delta_${parseUnit(unit).canonical}` : unit;
}

/** Unit of a ratio a/b via @together/units, e.g. ("mm", "s") -> "mm/s"; differences of degC per s -> "delta_degC/s". */
export function quotientUnit(a: string, b: string): string {
  return divideUnits(differenceUnit(a), b);
}
