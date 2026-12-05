// Small numeric and colour helpers shared by the experiments (pure, no DOM).
import type { RGB } from '../_handson/board/useBoard';

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const clamp01 = (v: number) => clamp(v, 0, 1);

export const scaleRgb = (c: RGB, k: number): RGB => [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)];

/** Linear-light RGB (0..1) to 8-bit sRGB, by the sRGB transfer function (IEC 61966-2-1). */
export const toSrgb = (c: readonly [number, number, number]): RGB =>
  c.map((v) => Math.round(255 * clamp01(v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))) as RGB;
