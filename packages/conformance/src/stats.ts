import type { CheckStatus, ConformanceCheck, Percentiles } from './types';

/** Linear-interpolated quantile of sorted values (same rule as numpy's default). */
export function quantile(sorted: readonly number[], q: number): number {
  if (!sorted.length) return Number.NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

const round = (v: number, d = 3): number => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);

export function percentiles(values: readonly number[], digits = 3): Percentiles | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  const variance = s.length > 1 ? s.reduce((a, b) => a + (b - mean) ** 2, 0) / (s.length - 1) : 0;
  const q = (p: number) => round(quantile(s, p), digits);
  return {
    n: s.length,
    min: round(s[0]!, digits),
    p1: q(0.01),
    p5: q(0.05),
    p25: q(0.25),
    p50: q(0.5),
    p75: q(0.75),
    p95: q(0.95),
    p99: q(0.99),
    max: round(s[s.length - 1]!, digits),
    mean: round(mean, digits),
    stdev: round(Math.sqrt(variance), digits),
  };
}

const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];

/** Two-sided 95 % Student t quantile. */
export function t95(df: number): number {
  if (df < 1) return Number.POSITIVE_INFINITY;
  return T95[df - 1] ?? 1.96;
}

/**
 * Rate from arrival times: point estimate (n-1)/span and a 95 % interval from the least-squares
 * slope of time against sample index (the slope is the mean period).
 */
export function rateFromTimes(times: readonly number[]): { hz: number; ci95: [number, number] } | null {
  const n = times.length;
  if (n < 3) return null;
  const span = times[n - 1]! - times[0]!;
  if (!(span > 0)) return null;
  const hz = (n - 1) / span;
  const mi = (n - 1) / 2;
  const mt = times.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (i - mi) ** 2;
    sxy += (i - mi) * (times[i]! - mt);
  }
  const slope = sxy / sxx;
  let ssr = 0;
  for (let i = 0; i < n; i++) ssr += (times[i]! - (mt + slope * (i - mi))) ** 2;
  const se = Math.sqrt(ssr / (n - 2) / sxx);
  // Relative uncertainty of the period carries over to the rate (delta method), centred on the point.
  const rel = slope > 0 ? (t95(n - 2) * se) / slope : Number.POSITIVE_INFINITY;
  return { hz: round(hz, 4), ci95: [round(Math.max(0, hz * (1 - rel)), 4), round(hz * (1 + rel), 4)] };
}

export function verdictOf(checks: readonly ConformanceCheck[]): CheckStatus {
  if (checks.some((c) => c.status === 'fail')) return 'fail';
  if (checks.some((c) => c.status === 'warn')) return 'warn';
  return 'pass';
}

export function summarize(checks: readonly ConformanceCheck[]): Record<CheckStatus, number> {
  const out: Record<CheckStatus, number> = { pass: 0, warn: 0, fail: 0 };
  for (const c of checks) out[c.status]++;
  return out;
}

export { round };
