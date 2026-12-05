import type { SampleStats } from './types';

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * Median, median absolute deviation, range and counts of a window of readings. Invalid readings (null)
 * are counted, never replaced. Robust statistics so one wild reading cannot move the summary far.
 */
export function sampleStats(values: Array<number | null>, windowS: number): SampleStats {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const med = median(valid);
  const mad = med === null ? null : median(valid.map((v) => Math.abs(v - med)));
  return {
    n: valid.length,
    invalid: values.length - valid.length,
    median: med,
    mad,
    min: valid.length ? Math.min(...valid) : null,
    max: valid.length ? Math.max(...valid) : null,
    windowS,
  };
}
