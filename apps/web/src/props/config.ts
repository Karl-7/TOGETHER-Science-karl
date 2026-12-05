import type { PropKind, PropOptions } from './types';

export interface KindConfig {
  unit: string;
  min: number;
  max: number;
  /** Log mapping between value and 0..1 (pitch). */
  log?: boolean;
  /** Smoothing: adaptive low-pass (calm when slow, quick when fast), envelope (fast attack, slow release) or none. */
  smooth: { mode: 'adaptive'; minCutoffHz: number; beta: number } | { mode: 'envelope'; attackMs: number; releaseMs: number } | { mode: 'none' };
  /** Touch value before the first drag. */
  initial: number;
  /** Phone can provide this kind. */
  phone: 'motion' | 'mic' | null;
}

export const KIND_CONFIG: Record<PropKind, KindConfig> = {
  distance: { unit: 'mm', min: 0, max: 500, smooth: { mode: 'adaptive', minCutoffHz: 2, beta: 8 }, initial: 1, phone: null },
  tilt: { unit: 'deg', min: 0, max: 90, smooth: { mode: 'adaptive', minCutoffHz: 2.5, beta: 8 }, initial: 0, phone: 'motion' },
  pourRate: { unit: '', min: 0, max: 1, smooth: { mode: 'adaptive', minCutoffHz: 3, beta: 6 }, initial: 0, phone: 'motion' },
  shake: { unit: '', min: 0, max: 1, smooth: { mode: 'envelope', attackMs: 40, releaseMs: 350 }, initial: 0, phone: 'motion' },
  sound: { unit: '', min: 0, max: 1, smooth: { mode: 'envelope', attackMs: 35, releaseMs: 180 }, initial: 0, phone: 'mic' },
  pitch: { unit: 'Hz', min: 100, max: 1000, log: true, smooth: { mode: 'adaptive', minCutoffHz: 4, beta: 10 }, initial: 0, phone: 'mic' },
  temperature: { unit: 'degC', min: 18, max: 40, smooth: { mode: 'adaptive', minCutoffHz: 0.6, beta: 0.5 }, initial: 0, phone: null },
  co2: { unit: 'ppm', min: 400, max: 2000, smooth: { mode: 'adaptive', minCutoffHz: 0.4, beta: 0.2 }, initial: 0, phone: null },
  moisture: { unit: '%', min: 0, max: 100, smooth: { mode: 'adaptive', minCutoffHz: 0.8, beta: 1 }, initial: 0, phone: null },
  knob: { unit: 'steps', min: -16, max: 16, smooth: { mode: 'adaptive', minCutoffHz: 8, beta: 2 }, initial: 0.5, phone: null },
  button: { unit: '', min: 0, max: 1, smooth: { mode: 'none' }, initial: 0, phone: null },
  button2: { unit: '', min: 0, max: 1, smooth: { mode: 'none' }, initial: 0, phone: null },
};

export interface ResolvedConfig extends KindConfig {
  threshold: number;
  full: number;
}

export function resolveConfig(kind: PropKind, o: PropOptions = {}): ResolvedConfig {
  const base = KIND_CONFIG[kind];
  let { min, max } = base;
  if (kind === 'knob' && o.steps) { min = -o.steps / 2; max = o.steps / 2; }
  if (o.min !== undefined) min = o.min;
  if (o.max !== undefined) max = o.max;
  return {
    ...base,
    min, max,
    initial: o.initial ?? base.initial,
    smooth: o.raw ? { mode: 'none' } : base.smooth,
    threshold: o.threshold ?? 30,
    full: o.full ?? 100,
  };
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export { clamp01 };

export function toNormalized(c: Pick<KindConfig, 'min' | 'max' | 'log'>, v: number): number {
  if (c.log) return clamp01(Math.log(Math.max(v, c.min) / c.min) / Math.log(c.max / c.min));
  return clamp01((v - c.min) / (c.max - c.min));
}

export function fromNormalized(c: Pick<KindConfig, 'min' | 'max' | 'log'>, n: number): number {
  const x = clamp01(n);
  return c.log ? c.min * Math.pow(c.max / c.min, x) : c.min + x * (c.max - c.min);
}
