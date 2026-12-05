// Sizing rules shared by the 2D painter and the 3D scene, so both draw a lab the same way. Pure, no canvas.
import type { BodyObject } from '@together/labspec';
import { niceStep } from './color';

/** Smallest body side, scene units: keeps a body visible when its size expression reaches zero. */
const MIN_SIDE = 0.3;

/** A body's drawn width and height: a circle is round unless a different height is given (then an ellipse). */
export function bodyDims(shape: BodyObject['shape'], w: number, h: number): [number, number] {
  const bw = Math.max(MIN_SIDE, Math.abs(w));
  const rawH = Math.abs(h);
  return [bw, shape === 'circle' && !(rawH > MIN_SIDE) ? bw : Math.max(MIN_SIDE, rawH)];
}

/** A dial's ticks: a nice step for about four major marks, five minor marks to a step; v the value, k its 0..1 place. */
export function dialTicks(min: number, max: number): { step: number; ticks: { v: number; k: number; major: boolean }[] } {
  const lo = Number.isFinite(min) ? min : 0;
  const hi = Number.isFinite(max) && max !== lo ? max : lo + 1;
  const step = niceStep(hi - lo, 4);
  const minor = step / 5;
  const ticks: { v: number; k: number; major: boolean }[] = [];
  for (let v = Math.ceil(lo / minor - 1e-9) * minor, n = 0; v <= hi + 1e-9 && n < 100; v += minor, n++)
    ticks.push({ v, k: (v - lo) / (hi - lo) + 0, major: Math.abs(v / step - Math.round(v / step)) < 1e-6 });
  return { step, ticks };
}

/** Decimals that show a value on a scale of this step: as many as the step's first significant digit needs. */
export const digitsFor = (step: number) => (step > 0 && Number.isFinite(step) ? Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) : 0);
