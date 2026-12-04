/** Thin, failure-tolerant wrapper over @together/units so scene code never throws on a bad unit string. */
import { convert, sameDimension } from '@together/units';

export type UnitCheck = { ok: true } | { ok: false; reason: 'unknown-unit' | 'dimension-mismatch' };

export function checkUnits(from: string, to: string): UnitCheck {
  let same: boolean;
  try {
    same = sameDimension(from, to);
  } catch {
    return { ok: false, reason: 'unknown-unit' };
  }
  if (!same) return { ok: false, reason: 'dimension-mismatch' };
  try {
    const v = convert(1, from, to);
    if (!Number.isFinite(v)) return { ok: false, reason: 'dimension-mismatch' };
  } catch {
    return { ok: false, reason: 'dimension-mismatch' };
  }
  return { ok: true };
}

/** Convert, returning null instead of throwing. */
export function tryConvert(v: number, from: string, to: string): number | null {
  if (from === to) return v;
  try {
    const out = convert(v, from, to);
    return Number.isFinite(out) ? out : null;
  } catch {
    return null;
  }
}
