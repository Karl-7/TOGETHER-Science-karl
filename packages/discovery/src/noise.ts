import type { DataPoint, Hypothesis } from './hypothesis.js';
import { fitHypothesis } from './fit.js';

/**
 * Expected measurement uncertainty of one trial: sqrt(absolute^2 + (relative * y)^2).
 * Example: a stopwatch timing 10 swings by hand, { absolute: 0.02 } seconds per period.
 */
export interface NoiseModel {
  absolute?: number;
  relative?: number;
}

export type SigmaSource = 'reported' | 'noise-model' | 'repeat-scatter' | 'fit-scatter' | 'unknown';

export const SIGMA_SOURCE_TEXT: Record<SigmaSource, string> = {
  reported: 'recorded per trial',
  'noise-model': 'equipment specification',
  'repeat-scatter': 'spread of repeated trials',
  'fit-scatter': 'scatter about the best curve',
  unknown: 'unknown',
};

export function noiseSigma(model: NoiseModel, y: number): number {
  const a = model.absolute ?? 0;
  const r = (model.relative ?? 0) * y;
  return Math.sqrt(a * a + r * r);
}

/** Pooled standard deviation of repeats at the same condition, or NaN when nothing is repeated. */
export function repeatScatter(data: DataPoint[]): number {
  const groups = new Map<number, number[]>();
  for (const d of data) groups.set(d.x, [...(groups.get(d.x) ?? []), d.y]);
  let ss = 0;
  let df = 0;
  for (const ys of groups.values()) {
    if (ys.length < 2) continue;
    const m = ys.reduce((a, b) => a + b, 0) / ys.length;
    ss += ys.reduce((a, y) => a + (y - m) ** 2, 0);
    df += ys.length - 1;
  }
  return df > 0 && ss > 0 ? Math.sqrt(ss / df) : NaN;
}

export interface ResolvedNoise {
  data: DataPoint[];
  source: SigmaSource;
  /** Typical per-trial uncertainty (median over points), NaN when unknown. */
  typical: number;
  /** Uncertainty for a new trial whose predicted value is y. */
  at: (y: number) => number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : NaN;
};

/**
 * Give every point an uncertainty, choosing in order: what was recorded, the equipment noise model, the spread
 * of repeats, the scatter around the best-fitting hypothesis. One shared choice keeps the comparison fair.
 */
export function resolveNoise(data: DataPoint[], hs: Hypothesis[], noise?: NoiseModel): ResolvedNoise {
  const ok = (s: number | undefined): s is number => s !== undefined && s > 0 && Number.isFinite(s);
  if (data.length > 0 && data.every((d) => ok(d.sy))) {
    const typical = median(data.map((d) => d.sy!));
    return { data, source: 'reported', typical, at: (y) => (noise ? noiseSigma(noise, y) || typical : typical) };
  }
  let fallback: ((d: DataPoint) => number) | null = null;
  let source: SigmaSource = 'unknown';
  if (noise && ((noise.absolute ?? 0) > 0 || (noise.relative ?? 0) > 0)) {
    fallback = (d) => noiseSigma(noise, d.y);
    source = 'noise-model';
  } else {
    const rs = repeatScatter(data);
    if (Number.isFinite(rs)) { fallback = () => rs; source = 'repeat-scatter'; }
    else if (data.length >= 2) {
      const fits = hs.map((h) => fitHypothesis(h, data)).filter((f) => f.ok && f.dof > 0);
      const best = fits.reduce<number>((m, f) => Math.min(m, f.sse / f.dof), Infinity);
      if (Number.isFinite(best) && best > 0) { const s = Math.sqrt(best); fallback = () => s; source = 'fit-scatter'; }
    }
  }
  if (!fallback) return { data, source: 'unknown', typical: NaN, at: () => NaN };
  const f = fallback;
  const resolved = data.map((d) => (ok(d.sy) ? d : { ...d, sy: f(d) }));
  const typical = median(resolved.map((d) => d.sy!));
  const at = noise && source === 'noise-model' ? (y: number) => noiseSigma(noise, y) : () => typical;
  return { data: resolved, source, typical, at };
}
