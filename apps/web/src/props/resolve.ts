import type { PropKind, PropSource } from './types';
import type { ResolvedConfig } from './config';
import { fromNormalized, toNormalized } from './config';
import type { KitHub } from './kitHub';
import { readKit } from './kitRead';
import { readPhone, type PhoneSnapshot } from './phoneHub';

export interface Raw {
  source: PropSource;
  /** Physical value before smoothing. */
  value: number;
}

export interface Candidates {
  kit?: number;
  phone?: number;
}

export function candidates(kind: PropKind, c: ResolvedConfig, now: number, hub: KitHub, phone: PhoneSnapshot): Candidates {
  return {
    kit: readKit(kind, hub, now, c),
    phone: c.phone ? readPhone(kind, phone, now, c) : undefined,
  };
}

export function availableSources(cand: Candidates): PropSource[] {
  const out: PropSource[] = [];
  if (cand.kit !== undefined) out.push('kit');
  if (cand.phone !== undefined) out.push('phone');
  out.push('touch');
  return out;
}

/**
 * Pick the source. A user's choice wins only if that source is delivering; otherwise automatic order:
 * kit, then phone, then touch. 'kit' is never returned without a fresh real value.
 */
export function pickSource(cand: Candidates, pref?: PropSource): PropSource {
  const avail = availableSources(cand);
  if (pref && avail.includes(pref)) return pref;
  return avail[0]!;
}

export function rawFor(source: PropSource, cand: Candidates, touchNorm: number | undefined, c: ResolvedConfig): Raw {
  if (source === 'kit') return { source, value: cand.kit! };
  if (source === 'phone') return { source, value: cand.phone! };
  return { source, value: fromNormalized(c, touchNorm ?? c.initial) };
}

export { toNormalized, fromNormalized };
