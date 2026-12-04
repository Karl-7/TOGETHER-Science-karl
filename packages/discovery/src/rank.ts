import { fitHypothesis, type FitResult } from './fit.js';
import { prettyExpression, type DataPoint, type Hypothesis } from './hypothesis.js';
import { resolveNoise, type NoiseModel, type ResolvedNoise } from './noise.js';

export interface Ranked {
  hypothesis: Hypothesis;
  fit: FitResult;
}

/** Fit every hypothesis with one shared set of uncertainties and order them by AIC (best first). */
export function rankHypotheses(hs: Hypothesis[], data: DataPoint[], noise?: NoiseModel): { ranked: Ranked[]; noise: ResolvedNoise } {
  const resolved = resolveNoise(data, hs, noise);
  const ranked = hs
    .map((hypothesis) => ({ hypothesis, fit: fitHypothesis(hypothesis, resolved.data) }))
    .sort((a, b) => (a.fit.ok === b.fit.ok ? a.fit.aic - b.fit.aic : a.fit.ok ? -1 : 1));
  return { ranked, noise: resolved };
}

/** Number with about `sig` significant figures, without trailing zeros or exponent for everyday sizes. */
export function fmt(v: number, sig = 3): string {
  if (!Number.isFinite(v)) return '–';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e6) {
    const decimals = Math.max(0, sig - 1 - Math.floor(Math.log10(a)));
    return v.toFixed(Math.min(decimals, 10)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  }
  return v.toPrecision(sig);
}

/** How a hypothesis is named in sentences: its label, or the expression when it has none. */
export const quote = (h: Hypothesis) => h.label.trim() || `"${prettyExpression(h.expression)}"`;

export function withUnit(v: string, unit?: string): string {
  return unit ? `${v} ${unit}` : v;
}
