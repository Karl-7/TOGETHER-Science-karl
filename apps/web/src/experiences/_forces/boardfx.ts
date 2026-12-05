// Small helpers shared by the Forces & Fields board feedbacks (pure, no DOM).
import type { RGB } from '../_handson/board/useBoard';

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export const scaleRgb = (c: RGB, k: number): RGB => [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)];

/** Colour of a 0..1 level, cool to hot: blue, green, yellow, red. */
export function heat(t: number): RGB {
  const stops: RGB[] = [
    [40, 90, 255],
    [30, 220, 90],
    [255, 210, 20],
    [255, 40, 30],
  ];
  const x = clamp01(t) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = stops[i]!;
  const b = stops[i + 1]!;
  return [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f)];
}
