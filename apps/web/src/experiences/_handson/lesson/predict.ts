// Predict first, then record each trial beside the prediction. Pure logic of the lab's prediction flow.

export interface Trial {
  n: number;
  predicted: number;
  measured: number;
  difference: number;
  /** Difference as a share of the measurement, in percent; null when the measurement is zero. */
  percent: number | null;
}

/** The number typed in the prediction box, or null if it is not a finite number. */
export function parsePrediction(text: string): number | null {
  const v = parseFloat(text);
  return Number.isFinite(v) ? v : null;
}

/** A trial from the prediction and the live reading, or null if there is no usable reading yet. */
export function makeTrial(n: number, predicted: number, measured: number | undefined): Trial | null {
  if (typeof measured !== 'number' || !Number.isFinite(measured)) return null;
  const difference = clean(measured - predicted);
  return { n, predicted, measured, difference, percent: measured !== 0 ? (difference / Math.abs(measured)) * 100 : null };
}

// Removes binary floating-point noise such as 0.30000000000000004.
function clean(v: number): number {
  return Number(v.toPrecision(12));
}

/** `value` with `unit`, or just the number when there is no unit. */
export function withUnit(value: number, unit: string, digits?: number): string {
  const s = digits === undefined ? String(clean(value)) : value.toFixed(digits);
  return unit ? `${s} ${unit}` : s;
}

/** `+0.2 s (+5%)`: signed difference, with the percentage when the measurement is not zero. */
export function describeDifference(t: Trial, unit: string, digits?: number): string {
  const sign = (v: number) => (v >= 0 ? '+' : '');
  const d = sign(t.difference) + (digits === undefined ? String(t.difference) : t.difference.toFixed(digits));
  const pct = t.percent === null ? '' : ` (${sign(t.percent)}${t.percent.toFixed(0)}%)`;
  return d + (unit ? ` ${unit}` : '') + pct;
}
