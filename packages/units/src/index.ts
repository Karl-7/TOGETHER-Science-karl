// @together/units: exact, dependency-free dimensional analysis and unit conversion.
//
// A unit string parses to a dimension (exponents over the SI bases plus pseudo-dimensions) and an
// affine map to the base unit: base = (value + zero) * scale. Scales are kept as factor * 10^p10 so
// decimal prefixes convert by exact division (18 mm -> 0.018 m, not 0.018000000000000002).
import type { QuantityKind } from '@together/protocol';

/**
 * Base dimensions. L T M Theta I N J are SI. `angle` keeps rad/s apart from Hz. `rh`, `conc` and
 * `signal` are named dimensionless kinds (%RH, ppm, ADC counts) so they never silently interchange.
 */
export const BASE_DIMENSIONS = ['L', 'T', 'M', 'Theta', 'I', 'N', 'J', 'angle', 'rh', 'conc', 'signal'] as const;
export type BaseDimension = (typeof BASE_DIMENSIONS)[number];
export type Dimension = Readonly<Record<BaseDimension, number>>;

export interface ParsedUnit {
  dim: Dimension;
  /** Multiplier to the base unit (kg, m, s, K, rad, ...). */
  scale: number;
  /** Additive offset in base units: base = value * scale + offset. Non-zero only for degC/degF. */
  offset: number;
  /** Normalized spelling, e.g. " m / s^2 " -> "m/s^2", "µm" -> "um". */
  canonical: string;
}

export type UnitErrorCode =
  | 'SYNTAX'
  | 'UNKNOWN_UNIT'
  | 'AFFINE_COMPOUND'
  | 'AFFINE_OPERATION'
  | 'DIMENSION_MISMATCH';

export class UnitError extends Error {
  constructor(
    public readonly code: UnitErrorCode,
    message: string,
    public readonly unit?: string,
  ) {
    super(message);
    this.name = 'UnitError';
  }
}

// ---------------------------------------------------------------------------------------------
// Unit table
// ---------------------------------------------------------------------------------------------

interface Scale {
  f: number;
  p10: number;
}
interface AtomDef {
  dim: Partial<Record<BaseDimension, number>>;
  scale: Scale;
  /** Zero point in this unit's own numbers (degC 273.15, degF 459.67). Present => affine. */
  zero?: number;
}

const s = (f: number, p10 = 0): Scale => ({ f, p10 });
const DEG = Math.PI / 180;

const ATOMS: Record<string, AtomDef> = {
  m: { dim: { L: 1 }, scale: s(1) },
  s: { dim: { T: 1 }, scale: s(1) },
  min: { dim: { T: 1 }, scale: s(60) },
  h: { dim: { T: 1 }, scale: s(3600) },
  g: { dim: { M: 1 }, scale: s(1, -3) },
  Hz: { dim: { T: -1 }, scale: s(1) },
  g0: { dim: { L: 1, T: -2 }, scale: s(9.80665) },
  rad: { dim: { angle: 1 }, scale: s(1) },
  deg: { dim: { angle: 1 }, scale: s(DEG) },
  dps: { dim: { angle: 1, T: -1 }, scale: s(DEG) },
  K: { dim: { Theta: 1 }, scale: s(1) },
  degC: { dim: { Theta: 1 }, scale: s(1), zero: 273.15 },
  degF: { dim: { Theta: 1 }, scale: s(5 / 9), zero: 459.67 },
  delta_degC: { dim: { Theta: 1 }, scale: s(1) },
  delta_degF: { dim: { Theta: 1 }, scale: s(5 / 9) },
  '%': { dim: {}, scale: s(1, -2) },
  '%RH': { dim: { rh: 1 }, scale: s(1, -2) },
  ppm: { dim: { conc: 1 }, scale: s(1, -6) },
  counts: { dim: { signal: 1 }, scale: s(1) },
};

const ALIASES: Record<string, string> = { '°C': 'degC', '°F': 'degF', '°': 'deg', count: 'counts' };
const PREFIXES: Record<string, number> = { k: 3, c: -2, m: -3, u: -6, 'µ': -6, 'μ': -6, n: -9 };
const PREFIXABLE = new Set(['m', 's', 'g', 'Hz', 'rad']);

function resolveAtom(token: string): { symbol: string; def: AtomDef } {
  const name = ALIASES[token] ?? token;
  const exact = ATOMS[name];
  if (exact) return { symbol: name, def: exact };
  const p10 = PREFIXES[name[0]!];
  const rest = name.slice(1);
  const base = ATOMS[rest];
  if (p10 !== undefined && base && PREFIXABLE.has(rest)) {
    const prefix = p10 === -6 ? 'u' : name[0]!;
    return { symbol: prefix + rest, def: { dim: base.dim, scale: s(base.scale.f, base.scale.p10 + p10) } };
  }
  throw new UnitError('UNKNOWN_UNIT', `Unknown unit "${token}".`, token);
}

// ---------------------------------------------------------------------------------------------
// Parser: expr := term (('*' | '/') term)* ; term := atom ('^' int)? ; atom := name | '1' | '(' expr ')'
// ---------------------------------------------------------------------------------------------

interface Factor {
  symbol: string;
  power: number;
}

function tokenize(src: string): string[] {
  const text = src.trim().replace(/·/g, '*').replace(/⁻¹/g, '^-1').replace(/²/g, '^2').replace(/³/g, '^3');
  const out: string[] = [];
  const re = /\s*(?:(-?\d+(?:\.\d+)?)|([*/^()])|([A-Za-z%°µμ_][A-Za-z0-9%°µμ_]*))/y;
  let i = 0;
  while (i < text.length) {
    re.lastIndex = i;
    const m = re.exec(text);
    if (!m) throw new UnitError('SYNTAX', `Unexpected "${text[i]}" in unit "${src}".`, src);
    out.push(m[1] ?? m[2] ?? m[3]!);
    i = re.lastIndex;
  }
  return out;
}

function parseFactors(src: string): Factor[] {
  const tokens = tokenize(src);
  if (tokens.length === 0) throw new UnitError('SYNTAX', 'Empty unit; use "1" for dimensionless.', src);
  let pos = 0;
  const fail = (msg: string): never => {
    throw new UnitError('SYNTAX', `${msg} in unit "${src}".`, src);
  };

  const term = (): Factor[] => {
    const t = tokens[pos++];
    let factors: Factor[];
    if (t === undefined) return fail('Missing unit');
    if (t === '(') {
      factors = expr();
      if (tokens[pos++] !== ')') fail('Missing ")"');
    } else if (/^-?\d/.test(t)) {
      if (t !== '1') fail(`Numeric factor "${t}" is not a unit`);
      factors = [];
    } else if (/^[*/^)]$/.test(t)) {
      return fail(`Unexpected "${t}"`);
    } else {
      factors = [{ symbol: t, power: 1 }];
    }
    if (tokens[pos] === '^') {
      pos++;
      const e = tokens[pos++];
      if (e === undefined || !/^-?\d+$/.test(e)) fail('Exponent must be an integer');
      factors = factors.map((f) => ({ ...f, power: f.power * Number(e) }));
    }
    return factors;
  };

  const expr = (): Factor[] => {
    let acc = term();
    while (tokens[pos] === '*' || tokens[pos] === '/') {
      const op = tokens[pos++];
      const rhs = term();
      acc = acc.concat(op === '/' ? rhs.map((f) => ({ ...f, power: -f.power })) : rhs);
    }
    return acc;
  };

  const result = expr();
  if (pos < tokens.length) fail(`Unexpected "${tokens[pos]}"`);
  return result;
}

const ZERO_DIM: Dimension = Object.freeze(
  Object.fromEntries(BASE_DIMENSIONS.map((d) => [d, 0])) as Record<BaseDimension, number>,
);

/** Merge equal symbols and drop zero powers, keeping first-appearance order. */
function normalize(factors: Factor[]): Factor[] {
  const order: string[] = [];
  const powers = new Map<string, number>();
  for (const f of factors) {
    if (!powers.has(f.symbol)) order.push(f.symbol);
    powers.set(f.symbol, (powers.get(f.symbol) ?? 0) + f.power);
  }
  return order.filter((sym) => powers.get(sym) !== 0).map((symbol) => ({ symbol, power: powers.get(symbol)! }));
}

function formatFactors(factors: Factor[]): string {
  const pow = (f: Factor, p: number) => (p === 1 ? f.symbol : `${f.symbol}^${p}`);
  const num = factors.filter((f) => f.power > 0).map((f) => pow(f, f.power));
  const den = factors.filter((f) => f.power < 0).map((f) => pow(f, -f.power));
  const n = num.join('*') || '1';
  if (den.length === 0) return n;
  return `${n}/${den.length > 1 ? `(${den.join('*')})` : den[0]}`;
}

interface Internal extends ParsedUnit {
  factors: Factor[];
  sc: Scale;
  zero: number;
}

const cache = new Map<string, Internal>();

function parseInternal(u: string): Internal {
  const hit = cache.get(u);
  if (hit) return hit;
  const raw = parseFactors(u);
  const resolved = raw.map((f) => ({ ...resolveAtom(f.symbol), power: f.power }));
  const factors = normalize(resolved.map((r) => ({ symbol: r.symbol, power: r.power })));

  const affine = resolved.filter((r) => r.def.zero !== undefined);
  if (affine.length > 0 && !(factors.length === 1 && factors[0]!.power === 1 && affine.length === 1)) {
    const sym = affine[0]!.symbol;
    throw new UnitError(
      'AFFINE_COMPOUND',
      `"${sym}" is an absolute temperature and cannot be multiplied, raised to a power or combined in "${u}". ` +
        `For a temperature difference use "delta_${sym}" or "K".`,
      u,
    );
  }

  const dim: Record<BaseDimension, number> = { ...ZERO_DIM };
  let f = 1;
  let p10 = 0;
  for (const r of resolved) {
    for (const [k, v] of Object.entries(r.def.dim)) dim[k as BaseDimension] += v * r.power;
    f *= r.def.scale.f ** r.power;
    p10 += r.def.scale.p10 * r.power;
  }
  const sc = { f, p10 };
  const zero = affine[0]?.def.zero ?? 0;
  const scale = applyP10(f, p10);
  const out: Internal = { dim: Object.freeze(dim), scale, offset: zero * scale, canonical: formatFactors(factors), factors, sc, zero };
  cache.set(u, out);
  return out;
}

/** v * 10^p, dividing for negative p so decimal results are correctly rounded. */
function applyP10(v: number, p: number): number {
  return p >= 0 ? v * 10 ** p : v / 10 ** -p;
}

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------

/** Parse a unit string. Throws UnitError (SYNTAX, UNKNOWN_UNIT, AFFINE_COMPOUND). */
export function parseUnit(u: string): ParsedUnit {
  const { dim, scale, offset, canonical } = parseInternal(u);
  return { dim, scale, offset, canonical };
}

/** Non-throwing variant of parseUnit for validators. */
export function tryParseUnit(u: string): { ok: true; unit: ParsedUnit } | { ok: false; error: UnitError } {
  try {
    return { ok: true, unit: parseUnit(u) };
  } catch (e) {
    if (e instanceof UnitError) return { ok: false, error: e };
    throw e;
  }
}

export function dimensionOf(u: string): Dimension {
  return parseInternal(u).dim;
}

/** True for absolute temperature scales with a shifted zero (degC, degF). */
export function isAffine(u: string): boolean {
  return parseInternal(u).zero !== 0;
}

const toDim = (x: string | Dimension): Dimension => (typeof x === 'string' ? dimensionOf(x) : x);

export function sameDimension(a: string | Dimension, b: string | Dimension): boolean {
  const da = toDim(a);
  const db = toDim(b);
  return BASE_DIMENSIONS.every((k) => da[k] === db[k]);
}

/** Convert an absolute value. Affine temperatures convert correctly (25 degC -> 298.15 K). */
export function convert(v: number, from: string, to: string): number {
  const a = parseInternal(from);
  const b = parseInternal(to);
  if (!sameDimension(a.dim, b.dim)) {
    throw new UnitError(
      'DIMENSION_MISMATCH',
      `Cannot convert "${from}" (${formatDimension(a.dim)}) to "${to}" (${formatDimension(b.dim)}).`,
      from,
    );
  }
  if (a.zero === 0 && b.zero === 0) return applyP10((v * a.sc.f) / b.sc.f, a.sc.p10 - b.sc.p10);
  const base = applyP10((v + a.zero) * a.sc.f, a.sc.p10);
  return applyP10(base / b.sc.f, -b.sc.p10) - b.zero;
}

/** Converter for a fixed pair (dimension checked once), for series. */
export function converter(from: string, to: string): (v: number) => number {
  convert(0, from, to);
  return (v) => convert(v, from, to);
}

function combine(a: string, b: string, sign: 1 | -1): string {
  const pa = parseInternal(a);
  const pb = parseInternal(b);
  for (const [u, p] of [[a, pa], [b, pb]] as const) {
    if (p.zero !== 0) {
      throw new UnitError(
        'AFFINE_OPERATION',
        `"${u}" is an absolute temperature; scaling or combining it has no meaning. Use "delta_${p.canonical}" or "K" for differences.`,
        u,
      );
    }
  }
  return formatFactors(normalize([...pa.factors, ...pb.factors.map((f) => ({ ...f, power: f.power * sign }))]));
}

/** Canonical unit of a product, e.g. multiplyUnits("m/s", "s") -> "m". */
export function multiplyUnits(a: string, b: string): string {
  return combine(a, b, 1);
}

/** Canonical unit of a quotient, e.g. divideUnits("m", "s^2") -> "m/s^2". */
export function divideUnits(a: string, b: string): string {
  return combine(a, b, -1);
}

const dim = (d: Partial<Record<BaseDimension, number>>): Dimension => Object.freeze({ ...ZERO_DIM, ...d });

const KIND_DIMENSIONS: Record<QuantityKind, Dimension | null> = {
  length: dim({ L: 1 }),
  time: dim({ T: 1 }),
  frequency: dim({ T: -1 }),
  speed: dim({ L: 1, T: -1 }),
  acceleration: dim({ L: 1, T: -2 }),
  'acceleration-g': dim({ L: 1, T: -2 }),
  angle: dim({ angle: 1 }),
  'angular-rate': dim({ angle: 1, T: -1 }),
  temperature: dim({ Theta: 1 }),
  'temperature-difference': dim({ Theta: 1 }),
  'relative-humidity': dim({ rh: 1 }),
  concentration: dim({ conc: 1 }),
  'signal-level': dim({ signal: 1 }),
  count: ZERO_DIM,
  dimensionless: ZERO_DIM,
  mass: dim({ M: 1 }),
  other: null,
};

/** Expected dimension for a quantity kind; null for "other" (no check possible). */
export function kindDimension(kind: QuantityKind): Dimension | null {
  return KIND_DIMENSIONS[kind] ?? null;
}

/** Dimension matches the kind, and a temperature difference is never expressed in degC/degF. */
export function unitMatchesKind(u: string, kind: QuantityKind): boolean {
  const expected = kindDimension(kind);
  if (expected === null) return true;
  const r = tryParseUnit(u);
  if (!r.ok || !sameDimension(r.unit.dim, expected)) return false;
  return !(kind === 'temperature-difference' && isAffine(u));
}

/** Human-readable dimension, e.g. "L·T^-2", "angle·T^-1", "1". */
export function formatDimension(d: Dimension): string {
  const parts = BASE_DIMENSIONS.filter((k) => d[k] !== 0).map((k) => (d[k] === 1 ? k : `${k}^${d[k]}`));
  return parts.length ? parts.join('·') : '1';
}

/** Display spelling: degC -> °C, deg -> °, u -> µ prefix, * -> ·. */
export function prettyUnit(u: string): string {
  return u
    .split(/([*/^()])/)
    .map((t) => {
      if (t === '*') return '·';
      if (t === 'degC') return '°C';
      if (t === 'degF') return '°F';
      if (t === 'deg') return '°';
      if (t === 'delta_degC') return 'Δ°C';
      if (t === 'delta_degF') return 'Δ°F';
      if (/^u(m|s|g|Hz|rad)$/.test(t)) return `µ${t.slice(1)}`;
      return t;
    })
    .join('');
}

/** Format a number to `sig` significant figures (default 3) with its unit. Never adds precision. */
export function formatQuantity(v: number, u: string, opts: { sig?: number } = {}): string {
  const sig = Math.min(21, Math.max(1, Math.round(opts.sig ?? 3)));
  let num: string;
  if (!Number.isFinite(v)) {
    num = Number.isNaN(v) ? '—' : v > 0 ? '∞' : '−∞';
  } else if (v === 0) {
    num = sig > 1 ? `0.${'0'.repeat(sig - 1)}` : '0';
  } else {
    const abs = Math.abs(v);
    if (abs >= 1e-4 && abs < 1e6) {
      const exp = Math.floor(Math.log10(Number(abs.toPrecision(sig))));
      num = v.toFixed(Math.max(0, sig - 1 - exp));
      // toFixed for large values may print digits beyond `sig`; round those to zero.
      if (sig - 1 - exp < 0) num = String(Number(v.toPrecision(sig)));
    } else {
      const [mant, e] = v.toExponential(sig - 1).split('e');
      num = `${mant}e${Number(e)}`;
    }
  }
  const unit = prettyUnit(parseInternal(u).canonical);
  if (unit === '1') return num;
  if (unit === '°') return `${num}°`;
  return `${num} ${unit}`;
}
