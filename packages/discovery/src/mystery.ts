import { convert } from '@together/units';
import { fmt, withUnit } from './rank.js';

export interface Estimate {
  value: number;
  /** Standard uncertainty of the estimate, same unit. */
  uncertainty?: number;
  unit?: string;
}

/** The hidden value, passed in only after the teacher reveals it. */
export interface Reveal {
  value: number;
  uncertainty?: number;
  unit?: string;
}

export type MysteryResult =
  | { status: 'hidden'; message: string }
  | { status: 'unit-mismatch'; message: string }
  | {
      status: 'revealed';
      hidden: number;
      difference: number;
      relativeDifference: number;
      /** |difference| / combined uncertainty, when any uncertainty is known. */
      z?: number;
      verdict: 'consistent' | 'not-consistent' | 'no-uncertainty';
      message: string;
    };

/**
 * Mystery mode: compare a student's estimate with the hidden value. Until the teacher reveals it (`reveal` is
 * null or undefined) nothing about the hidden value is computed or returned.
 */
export function mysteryCheck(estimate: Estimate, reveal: Reveal | null | undefined): MysteryResult {
  if (!reveal) return { status: 'hidden', message: 'Your estimate is saved. Your teacher has not revealed the hidden value yet.' };
  let hidden = reveal.value;
  let hiddenU = reveal.uncertainty ?? 0;
  const unit = estimate.unit ?? reveal.unit;
  if (estimate.unit && reveal.unit && estimate.unit !== reveal.unit) {
    try {
      hidden = convert(reveal.value, reveal.unit, estimate.unit);
      hiddenU = Math.abs(convert(reveal.value + hiddenU, reveal.unit, estimate.unit) - hidden);
    } catch {
      return { status: 'unit-mismatch', message: `Your estimate is in ${estimate.unit} but the hidden value is in ${reveal.unit}; these measure different things.` };
    }
  }
  const difference = estimate.value - hidden;
  const relativeDifference = hidden !== 0 ? difference / Math.abs(hidden) : NaN;
  const u = Math.sqrt((estimate.uncertainty ?? 0) ** 2 + hiddenU ** 2);
  const pct = Number.isFinite(relativeDifference) ? ` (${fmt(Math.abs(relativeDifference) * 100, 2)}%)` : '';
  const base = `The hidden value is ${withUnit(fmt(hidden, 4), unit)}. Your estimate is ${withUnit(fmt(Math.abs(difference), 2), unit)}${pct} ${difference >= 0 ? 'above' : 'below'} it.`;
  if (!(u > 0)) {
    return { status: 'revealed', hidden, difference, relativeDifference, verdict: 'no-uncertainty', message: `${base} Without an uncertainty for your estimate, you cannot yet say whether that gap matters.` };
  }
  const z = Math.abs(difference) / u;
  const consistent = z <= 2;
  return {
    status: 'revealed', hidden, difference, relativeDifference, z, verdict: consistent ? 'consistent' : 'not-consistent',
    message: consistent
      ? `${base} That is within ${fmt(z, 2)} uncertainties: your estimate agrees with it.`
      : `${base} That is ${fmt(z, 2)} uncertainties: more than chance scatter explains. Look for a systematic error or an underestimated uncertainty.`,
  };
}
