/** Small, transparent numerical helpers shared by the operators. */
import type { QualityFlag } from '@together/protocol';
import type { Series } from './types.js';

export function mean(xs: number[]): number {
  if (xs.length === 0) return NaN;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/** Sample standard deviation (n - 1). NaN for fewer than two values. */
export function sd(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) ** 2;
  return Math.sqrt(s / (xs.length - 1));
}

export function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const a = [...xs].sort((p, q) => p - q);
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid]! : (a[mid - 1]! + a[mid]!) / 2;
}

/** Median absolute deviation from the median (unscaled; multiply by 1.4826 for a Gaussian sd). */
export function mad(xs: number[]): number {
  const m = median(xs);
  return median(xs.map((x) => Math.abs(x - m)));
}

export const MAD_TO_SD = 1.4826;

export function diffs(xs: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) out.push(xs[i]! - xs[i - 1]!);
  return out;
}

/** Flags that make a sample unusable for statistics. */
const UNUSABLE: QualityFlag[] = ['invalid', 'out-of-range', 'saturated'];

/** True if sample i is finite (value and time) and carries no invalid/out-of-range/saturated flag. */
export function isUsable(s: Series, i: number): boolean {
  const q = s.quality?.[i];
  return Number.isFinite(s.v[i]!) && Number.isFinite(s.t[i]!) && !(q && q.some((f) => UNUSABLE.includes(f)));
}

/**
 * Drop samples that are non-finite or flagged invalid / out-of-range / saturated.
 * Returns the cleaned series and how many samples were dropped. Nothing is filled in.
 */
export function usableSamples(s: Series): { series: Series; excluded: number } {
  const t: number[] = [];
  const v: number[] = [];
  const quality: QualityFlag[][] = [];
  let excluded = 0;
  for (let i = 0; i < s.v.length; i++) {
    const val = s.v[i]!;
    const q = s.quality?.[i];
    if (!Number.isFinite(val) || !Number.isFinite(s.t[i]!) || (q && q.some((f) => UNUSABLE.includes(f)))) {
      excluded++;
      continue;
    }
    t.push(s.t[i]!);
    v.push(val);
    if (s.quality) quality.push(q ?? ['ok']);
  }
  const series: Series = { ...s, t, v };
  if (s.quality) series.quality = quality;
  else delete series.quality;
  return { series, excluded };
}

export function excludedWarning(n: number): string[] {
  return n > 0 ? [`${n} sample(s) excluded (non-finite or flagged invalid/out-of-range/saturated).`] : [];
}

/** True if every successive time is strictly greater than the previous one. */
export function strictlyIncreasing(t: number[]): boolean {
  for (let i = 1; i < t.length; i++) if (!(t[i]! > t[i - 1]!)) return false;
  return true;
}

/** Ordinary least squares y = a + b x with standard errors. Requires n >= 3 and spread in x. */
export function ols(x: number[], y: number[]) {
  const n = x.length;
  const mx = mean(x);
  const my = mean(y);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i]! - mx;
    const dy = y[i]! - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const residuals = x.map((xi, i) => y[i]! - (intercept + slope * xi));
  let ssr = 0;
  for (const r of residuals) ssr += r * r;
  const s2 = n > 2 ? ssr / (n - 2) : NaN;
  const seSlope = Math.sqrt(s2 / sxx);
  const seIntercept = Math.sqrt(s2 * (1 / n + (mx * mx) / sxx));
  const r2 = syy > 0 ? 1 - ssr / syy : 1;
  return { slope, intercept, seSlope, seIntercept, r2, residuals, sxx };
}

/** Linear interpolation of (t, v) at time x; assumes t strictly increasing and x within range. */
export function interpAt(t: number[], v: number[], x: number, hint = 0): { value: number; index: number } {
  let i = Math.max(0, Math.min(hint, t.length - 2));
  while (i < t.length - 2 && t[i + 1]! < x) i++;
  while (i > 0 && t[i]! > x) i--;
  const t0 = t[i]!;
  const t1 = t[i + 1]!;
  const f = t1 === t0 ? 0 : (x - t0) / (t1 - t0);
  return { value: v[i]! + f * (v[i + 1]! - v[i]!), index: i };
}
