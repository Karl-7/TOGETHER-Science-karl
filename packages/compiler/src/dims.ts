/**
 * Dimension algebra used by the compiler.
 *
 * Unit strings are checked through @together/units when it offers the call; the compiler keeps a small
 * local parser for the dimension arithmetic it needs (products, quotients, powers in expressions and
 * operator output units). Dimensions: L T M Θ I N J + angle, plus named dimensionless kinds (rh, conc,
 * signal, level) mirroring @together/units, so %RH, ppm, counts and dB never interchange.
 */
import type { QuantityKind } from '@together/protocol';
import * as unitsPkg from '@together/units';

export const DIM_NAMES = ['L', 'T', 'M', 'Θ', 'I', 'N', 'J', 'angle', 'rh', 'conc', 'signal', 'level'] as const;
export type Dim = [number, number, number, number, number, number, number, number, number, number, number, number];

export const ZERO: Dim = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const d = (L = 0, T = 0, M = 0, Th = 0, I = 0, N = 0, J = 0, A = 0): Dim => [L, T, M, Th, I, N, J, A, 0, 0, 0, 0];
/** A named dimensionless kind: 8 rh, 9 conc, 10 signal, 11 level (logarithmic). */
const named = (slot: 8 | 9 | 10 | 11): Dim => ZERO.map((_, i) => (i === slot ? 1 : 0)) as Dim;

export interface ParsedUnit {
  dim: Dim;
  scale: number;
  offset: number;
}

const round = (x: number) => Math.round(x * 1e9) / 1e9;
export const mulDim = (a: Dim, b: Dim): Dim => a.map((x, i) => round(x + b[i]!)) as Dim;
export const divDim = (a: Dim, b: Dim): Dim => a.map((x, i) => round(x - b[i]!)) as Dim;
export const powDim = (a: Dim, p: number): Dim => a.map((x) => round(x * p)) as Dim;
/** Strict equality, angle included. */
export const dimEq = (a: Dim, b: Dim): boolean => a.every((x, i) => Math.abs(x - b[i]!) < 1e-9);
/** Equality treating angle as dimensionless (SI convention), used for model expressions. */
export const dimEqLoose = (a: Dim, b: Dim): boolean => a.every((x, i) => i === 7 || Math.abs(x - b[i]!) < 1e-9);
export const isDimensionless = (a: Dim, loose = true): boolean => (loose ? dimEqLoose(a, ZERO) : dimEq(a, ZERO));

interface BaseUnit {
  dim: Dim;
  scale: number;
  offset?: number;
  prefixable?: boolean;
}

const BASE: Record<string, BaseUnit> = {
  m: { dim: d(1), scale: 1, prefixable: true },
  s: { dim: d(0, 1), scale: 1, prefixable: true },
  g: { dim: d(0, 0, 1), scale: 1e-3, prefixable: true },
  K: { dim: d(0, 0, 0, 1), scale: 1, prefixable: true },
  A: { dim: d(0, 0, 0, 0, 1), scale: 1, prefixable: true },
  mol: { dim: d(0, 0, 0, 0, 0, 1), scale: 1, prefixable: true },
  cd: { dim: d(0, 0, 0, 0, 0, 0, 1), scale: 1 },
  rad: { dim: d(0, 0, 0, 0, 0, 0, 0, 1), scale: 1, prefixable: true },
  deg: { dim: d(0, 0, 0, 0, 0, 0, 0, 1), scale: Math.PI / 180 },
  rev: { dim: d(0, 0, 0, 0, 0, 0, 0, 1), scale: 2 * Math.PI },
  Hz: { dim: d(0, -1), scale: 1, prefixable: true },
  rpm: { dim: d(0, -1, 0, 0, 0, 0, 0, 1), scale: (2 * Math.PI) / 60 },
  N: { dim: d(1, -2, 1), scale: 1, prefixable: true },
  Pa: { dim: d(-1, -2, 1), scale: 1, prefixable: true },
  bar: { dim: d(-1, -2, 1), scale: 1e5, prefixable: true },
  J: { dim: d(2, -2, 1), scale: 1, prefixable: true },
  W: { dim: d(2, -3, 1), scale: 1, prefixable: true },
  V: { dim: d(2, -3, 1, 0, -1), scale: 1, prefixable: true },
  ohm: { dim: d(2, -3, 1, 0, -2), scale: 1, prefixable: true },
  C: { dim: d(0, 1, 0, 0, 1), scale: 1, prefixable: true },
  L: { dim: d(3), scale: 1e-3, prefixable: true },
  l: { dim: d(3), scale: 1e-3, prefixable: true },
  min: { dim: d(0, 1), scale: 60 },
  h: { dim: d(0, 1), scale: 3600 },
  in: { dim: d(1), scale: 0.0254 },
  ft: { dim: d(1), scale: 0.3048 },
  lx: { dim: d(0, 0, 0, 0, 0, 0, 1), scale: 1, prefixable: true },
  degC: { dim: d(0, 0, 0, 1), scale: 1, offset: 273.15 },
  degF: { dim: d(0, 0, 0, 1), scale: 5 / 9, offset: 273.15 - (32 * 5) / 9 },
  gn: { dim: d(1, -2), scale: 9.80665 },
  delta_degC: { dim: d(0, 0, 0, 1), scale: 1 },
  delta_degF: { dim: d(0, 0, 0, 1), scale: 5 / 9 },
  dps: { dim: d(0, -1, 0, 0, 0, 0, 0, 1), scale: Math.PI / 180 },
  g0: { dim: d(1, -2), scale: 9.80665 },
  '1': { dim: ZERO, scale: 1 },
  '%': { dim: ZERO, scale: 0.01 },
  '%RH': { dim: named(8), scale: 0.01 },
  ppm: { dim: named(9), scale: 1e-6 },
  ppb: { dim: named(9), scale: 1e-9 },
  count: { dim: named(10), scale: 1 },
  counts: { dim: named(10), scale: 1 },
  raw: { dim: named(10), scale: 1 },
  // Logarithmic levels: dimensionless ratios. Converting between them is not a scale factor.
  dB: { dim: named(11), scale: 1 },
  dBFS: { dim: named(11), scale: 1 },
  dBSPL: { dim: named(11), scale: 1 },
  dBA: { dim: named(11), scale: 1 },
};

const ALIASES: Record<string, string> = {
  '°C': 'degC', '℃': 'degC', C_deg: 'degC', celsius: 'degC', '°F': 'degF', '°': 'deg', degree: 'deg', degrees: 'deg',
  sec: 's', Ω: 'ohm', 'dB SPL': 'dBSPL', 'dB(A)': 'dBA', 'dB FS': 'dBFS', '': '1', none: '1',
};

const PREFIX: Record<string, number> = {
  G: 1e9, M: 1e6, k: 1e3, h: 1e2, d: 1e-1, c: 1e-2, m: 1e-3, u: 1e-6, µ: 1e-6, μ: 1e-6, n: 1e-9, p: 1e-12,
};

export class UnitError extends Error {}

/** Own-property lookup: unit names such as "constructor" or "__proto__" never resolve through Object.prototype. */
function ownGet<T>(rec: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(rec, key) ? rec[key] : undefined;
}

function parseAtom(sym: string): ParsedUnit {
  const name = ownGet(ALIASES, sym) ?? sym;
  const b = ownGet(BASE, name);
  if (b) return { dim: b.dim, scale: b.scale, offset: b.offset ?? 0 };
  for (const [p, f] of Object.entries(PREFIX)) {
    if (name.startsWith(p) && name.length > p.length) {
      const rest = ownGet(BASE, name.slice(p.length));
      if (rest?.prefixable) return { dim: rest.dim, scale: rest.scale * f, offset: 0 };
    }
  }
  throw new UnitError(`Unknown unit "${sym}"`);
}

const cache = new Map<string, ParsedUnit>();

/** Parse "m/s^2", "kg*m/s^2", "mm", "1/s", "m s^-1", "(m/s)/s", "degC". Throws UnitError. */
export function parseUnitLocal(input: string): ParsedUnit {
  const key = input.trim();
  const hit = cache.get(key);
  if (hit) return hit;
  const aliased = ownGet(ALIASES, key);
  const src = aliased ?? key;
  const whole = ownGet(BASE, src);
  let out: ParsedUnit;
  if (whole) out = { dim: whole.dim, scale: whole.scale, offset: whole.offset ?? 0 };
  else out = parseCompound(src);
  if (out.offset !== 0 && !(whole && whole.offset)) throw new UnitError(`"${input}" combines an offset unit with others`);
  cache.set(key, out);
  return out;
}

function parseCompound(src: string): ParsedUnit {
  let i = 0;
  const peek = () => src[i];
  const skipWs = () => { while (src[i] === ' ') i++; };
  function factor(): ParsedUnit {
    skipWs();
    let base: ParsedUnit;
    if (peek() === '(') {
      i++;
      base = product();
      skipWs();
      if (peek() !== ')') throw new UnitError(`Missing ")" in "${src}"`);
      i++;
    } else {
      const m = /^(%RH|%|[A-Za-zµμΩ°][A-Za-z0-9µμΩ°_]*|1)/.exec(src.slice(i));
      if (!m) throw new UnitError(`Cannot read unit "${src}"`);
      i += m[0].length;
      base = parseAtom(m[0]);
    }
    skipWs();
    if (peek() === '^') {
      i++;
      const m = /^[-+]?\d+(\.\d+)?/.exec(src.slice(i));
      if (!m) throw new UnitError(`Bad exponent in "${src}"`);
      i += m[0].length;
      const p = Number(m[0]);
      base = { dim: powDim(base.dim, p), scale: base.scale ** p, offset: 0 };
    } else if (/^-?\d$/.test(src.slice(i, i + 1))) {
      // "m2", "s-1" shorthand is not supported to avoid ambiguity
      throw new UnitError(`Write powers with ^ in "${src}"`);
    }
    return { ...base, offset: base.offset };
  }
  function product(): ParsedUnit {
    let acc = factor();
    for (;;) {
      skipWs();
      const c = peek();
      if (c === '*' || c === '·' || c === '.') { i++; const f = factor(); acc = { dim: mulDim(acc.dim, f.dim), scale: acc.scale * f.scale, offset: 0 }; }
      else if (c === '/') { i++; const f = factor(); acc = { dim: divDim(acc.dim, f.dim), scale: acc.scale / f.scale, offset: 0 }; }
      else if (c && /[A-Za-zµμΩ(]/.test(c) && src[i - 1] === ' ') { const f = factor(); acc = { dim: mulDim(acc.dim, f.dim), scale: acc.scale * f.scale, offset: 0 }; }
      else return acc;
    }
  }
  const r = product();
  skipWs();
  if (i !== src.length) throw new UnitError(`Cannot read unit "${src}"`);
  return r;
}

const SI = ['m', 's', 'kg', 'K', 'A', 'mol', 'cd', 'rad', '%RH', 'ppm', 'counts', 'dB'];
/** Human form of a dimension in SI base units, e.g. [1,-2,...] -> "m/s^2". */
export function formatDim(dim: Dim): string {
  const num: string[] = [];
  const den: string[] = [];
  dim.forEach((p, i) => {
    if (Math.abs(p) < 1e-9) return;
    const s = SI[i]!;
    const a = Math.abs(p);
    const t = a === 1 ? s : `${s}^${Number.isInteger(a) ? a : a.toFixed(2).replace(/0+$/, '')}`;
    (p > 0 ? num : den).push(t);
  });
  if (!num.length && !den.length) return '1';
  return `${num.length ? num.join('*') : '1'}${den.length ? '/' + (den.length > 1 ? den.join('/') : den[0]) : ''}`;
}

const KIND_DIM: Partial<Record<QuantityKind, Dim>> = {
  length: d(1), time: d(0, 1), frequency: d(0, -1), speed: d(1, -1), acceleration: d(1, -2), angle: d(0, 0, 0, 0, 0, 0, 0, 1),
  'angular-rate': d(0, -1, 0, 0, 0, 0, 0, 1), temperature: d(0, 0, 0, 1), 'temperature-difference': d(0, 0, 0, 1),
  'relative-humidity': named(8), concentration: named(9), 'acceleration-g': d(1, -2), 'signal-level': named(10), count: ZERO,
  dimensionless: ZERO, mass: d(0, 0, 1),
};

/** Expected dimension of a quantity kind; undefined for "other" (anything goes). */
export function kindDim(kind: QuantityKind): Dim | undefined {
  return ownGet(KIND_DIM as Record<string, Dim>, kind);
}

// ---------------------------------------------------------------------------------------------
// Adapter over @together/units: use the shared package where it answers, local parser otherwise.
// ---------------------------------------------------------------------------------------------

interface UnitsApi {
  sameDimension(a: string, b: string): boolean;
  convert(v: number, from: string, to: string): number;
  isAffine(u: string): boolean;
  unitMatchesKind(u: string, kind: QuantityKind): boolean;
  tryParseUnit(u: string): { ok: boolean };
  divideUnits(a: string, b: string): string;
}
const ext = unitsPkg as unknown as Partial<UnitsApi>;

function extParses(u: string): boolean {
  try {
    return typeof ext.tryParseUnit === 'function' && ext.tryParseUnit(u).ok === true;
  } catch {
    return false;
  }
}

/** Unit of a quotient a/b, e.g. "mm" / "s" -> "mm/s". */
export function divideUnitStrings(a: string, b: string): string {
  if (typeof ext.divideUnits === 'function') {
    try {
      return ext.divideUnits(a, b);
    } catch {
      /* local */
    }
  }
  const wrap = (u: string) => (/[*/ ]/.test(u) ? `(${u})` : u);
  return `${wrap(a)}/${wrap(b)}`;
}

/** Dimension of a unit string, or undefined when it cannot be read. */
export function unitDim(u: string): Dim | undefined {
  try {
    return parseUnitLocal(u).dim;
  } catch {
    return undefined;
  }
}

export function knownUnit(u: string): boolean {
  if (unitDim(u)) return true;
  try {
    return typeof ext.sameDimension === 'function' && ext.sameDimension(u, u) === true;
  } catch {
    return false;
  }
}

/** True when a value in `a` can be converted to `b` (same dimension, angle strict). */
export function convertible(a: string, b: string): boolean {
  if (typeof ext.sameDimension === 'function') {
    const ka = extParses(a);
    const kb = extParses(b);
    // A unit the shared package knows never converts to one it does not (e.g. counts -> dB).
    if (ka !== kb && (ka ? unitDim(b) : unitDim(a))) return false;
    try {
      const r = ext.sameDimension(a, b);
      if (typeof r === 'boolean') return r;
    } catch {
      /* fall through to local */
    }
  }
  const da = unitDim(a);
  const db = unitDim(b);
  return !!da && !!db && dimEq(da, db);
}

export function isAffineUnit(u: string): boolean {
  if (typeof ext.isAffine === 'function') {
    try {
      const r = ext.isAffine(u);
      if (typeof r === 'boolean') return r;
    } catch {
      /* local */
    }
  }
  try {
    return parseUnitLocal(u).offset !== 0;
  } catch {
    return false;
  }
}

export function convertValue(v: number, from: string, to: string): number {
  if (typeof ext.convert === 'function') {
    try {
      const r = ext.convert(v, from, to);
      if (typeof r === 'number' && Number.isFinite(r)) return r;
    } catch {
      /* local */
    }
  }
  const a = parseUnitLocal(from);
  const b = parseUnitLocal(to);
  if (!dimEq(a.dim, b.dim)) throw new UnitError(`Cannot convert ${from} to ${to}`);
  return (v * a.scale + a.offset - b.offset) / b.scale;
}

/** Does `unit` express quantity `kind`? Unknown units return undefined (reported separately). */
export function kindAccepts(kind: QuantityKind, unit: string): boolean | undefined {
  if (typeof ext.unitMatchesKind === 'function' && extParses(unit)) {
    try {
      // Affine temperature differences are reported separately (AFFINE_TEMPERATURE).
      if (kind === 'temperature-difference' && isAffineUnit(unit)) return true;
      return ext.unitMatchesKind(unit, kind);
    } catch {
      /* local */
    }
  }
  const kd = kindDim(kind);
  if (!kd) return true;
  const ud = unitDim(unit);
  if (!ud) return undefined;
  // A relative level in dB is still a signal level.
  if (kind === 'signal-level' && dimEq(ud, named(11))) return true;
  return dimEq(kd, ud);
}

/** A typical unit for a kind, used in remedies. */
export const KIND_UNIT: Partial<Record<QuantityKind, string>> = {
  length: 'm', time: 's', frequency: 'Hz', speed: 'm/s', acceleration: 'm/s^2', angle: 'deg', 'angular-rate': 'deg/s',
  temperature: 'degC', 'temperature-difference': 'K', 'relative-humidity': '%RH', concentration: 'ppm', 'acceleration-g': 'g0',
  'signal-level': 'counts', count: '1', dimensionless: '1', mass: 'kg',
};
