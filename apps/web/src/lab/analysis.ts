// Small, dependency-free analysis used by the Lab when @together/runtime has not provided executeAnalysis,
// plus helpers that turn derived outputs into plain sentences. Everything here is pure and tested.
import type { Sample } from '@together/protocol';

export interface PeriodResult {
  ok: boolean;
  value?: number;
  uncertainty?: number;
  cycles: number;
  unit: 's';
  reason?: string;
}

/** Numeric, valid points of a sample list (invalid samples are excluded, never patched). */
export function validPoints(samples: Sample[]): { t: number[]; v: number[] } {
  const t: number[] = [];
  const v: number[] = [];
  for (const s of samples) {
    if (typeof s.value !== 'number' || !Number.isFinite(s.value)) continue;
    if (s.quality.some((q) => q !== 'ok' && q !== 'gap-before')) continue;
    t.push(s.t);
    v.push(s.value);
  }
  return { t, v };
}

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Period from upward mean-crossings with hysteresis. Needs at least two full cycles. */
export function estimatePeriod(t: number[], v: number[]): PeriodResult {
  if (v.length < 8) return { ok: false, cycles: 0, unit: 's', reason: 'Too few valid readings to find a period.' };
  const mid = median(v);
  const dev = v.map((x) => Math.abs(x - mid));
  const spread = median(dev);
  if (!(spread > 0.5)) return { ok: false, cycles: 0, unit: 's', reason: 'No regular swing was detected in this recording.' };
  const smooth = v.map((_, i) => (v[Math.max(0, i - 1)]! + v[i]! + v[Math.min(v.length - 1, i + 1)]!) / 3 - mid);
  const h = spread * 0.3;
  const crossings: number[] = [];
  let armed = smooth[0]! < -h;
  for (let i = 1; i < smooth.length; i++) {
    if (smooth[i]! < -h) armed = true;
    if (armed && smooth[i - 1]! < 0 && smooth[i]! >= 0) {
      const f = -smooth[i - 1]! / (smooth[i]! - smooth[i - 1]!);
      crossings.push(t[i - 1]! + f * (t[i]! - t[i - 1]!));
      armed = false;
    }
  }
  const periods = crossings.slice(1).map((c, i) => c - crossings[i]!);
  if (periods.length < 2) {
    return { ok: false, cycles: periods.length, unit: 's', reason: `Found ${periods.length} full swing${periods.length === 1 ? '' : 's'}; at least 2 are needed. Record for longer or give a larger swing.` };
  }
  const T = median(periods);
  const mean = periods.reduce((a, b) => a + b, 0) / periods.length;
  const sd = Math.sqrt(periods.reduce((a, p) => a + (p - mean) ** 2, 0) / (periods.length - 1));
  return { ok: true, value: T, uncertainty: sd / Math.sqrt(periods.length), cycles: periods.length, unit: 's' };
}

/** Times where the signal crosses `level` in one direction, with hysteresis; interpolated between samples. */
export function thresholdEvents(t: number[], v: number[], level: number, direction: 'falling' | 'rising', hysteresis = 0): number[] {
  const out: number[] = [];
  const sign = direction === 'falling' ? -1 : 1;
  let armed = false;
  for (let i = 0; i < v.length; i++) {
    const d = sign * (v[i]! - level);
    if (d < -hysteresis) armed = true;
    if (i && armed && d >= 0) {
      const a = v[i - 1]!;
      const f = (level - a) / (v[i]! - a);
      out.push(t[i - 1]! + Math.min(1, Math.max(0, f)) * (t[i]! - t[i - 1]!));
      armed = false;
    }
  }
  return out;
}

/** Period from event times, k events per cycle. Uses non-overlapping cycles for the uncertainty. */
export function periodFromEvents(events: number[], k = 1, minCycles = 2): PeriodResult {
  const cycles = Math.floor((events.length - 1) / k);
  if (cycles < Math.max(2, minCycles)) {
    return { ok: false, cycles, unit: 's', reason: `Found ${cycles} full swing${cycles === 1 ? '' : 's'}; at least ${Math.max(2, minCycles)} are needed. Record for longer, or check the bob passes through the sensor's view on every swing.` };
  }
  const periods: number[] = [];
  for (let i = 0; i + k < events.length; i += k) periods.push(events[i + k]! - events[i]!);
  const mean = periods.reduce((a, b) => a + b, 0) / periods.length;
  const sd = Math.sqrt(periods.reduce((a, p) => a + (p - mean) ** 2, 0) / Math.max(1, periods.length - 1));
  return { ok: true, value: (events[cycles * k]! - events[0]!) / cycles, uncertainty: sd / Math.sqrt(periods.length), cycles, unit: 's' };
}

export function robustSummary(v: number[], unit: string) {
  if (!v.length) return { ok: false, reason: 'No valid readings in this recording.', unit, n: 0 };
  const s = [...v].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]!;
  return { ok: true, value: median(v), uncertainty: (q(0.75) - q(0.25)) / 1.349 / Math.sqrt(v.length), unit, n: v.length };
}

/** Round a value and its uncertainty consistently: uncertainty to 1 significant figure (2 if it starts with 1). */
export function formatWithUncertainty(value: number, u: number | undefined, unit: string): string {
  const unitText = unit && unit !== '1' ? ` ${unit}` : '';
  if (u === undefined || !Number.isFinite(u) || u <= 0) return `${toSig(value, 3)}${unitText}`;
  const exp = Math.floor(Math.log10(u));
  const lead = u / 10 ** exp;
  const digits = Math.max(0, -(exp - (lead < 2 ? 1 : 0)));
  return `${value.toFixed(digits)}${unitText} ± ${u.toFixed(digits)}`;
}

export function toSig(x: number, sig: number): string {
  if (!Number.isFinite(x)) return '–';
  if (x === 0) return '0';
  const d = Math.max(0, sig - 1 - Math.floor(Math.log10(Math.abs(x))));
  return x.toFixed(Math.min(d, 6));
}

export interface DerivedView {
  ok: boolean;
  value?: number;
  uncertainty?: number;
  unit: string;
  count?: number;
  countLabel?: string;
  reason?: string;
  warnings: string[];
}

const num = (o: Record<string, unknown>, keys: string[]) => {
  for (const k of keys) if (typeof o[k] === 'number' && Number.isFinite(o[k])) return o[k] as number;
  return undefined;
};

/** Read whatever shape a derived output has into one view. Unknown shapes are reported, not guessed into numbers. */
export function readDerived(x: unknown, fallbackUnit = ''): DerivedView {
  if (typeof x === 'number') return { ok: Number.isFinite(x), value: x, unit: fallbackUnit, warnings: [] };
  if (!x || typeof x !== 'object') return { ok: false, unit: fallbackUnit, reason: 'No result.', warnings: [] };
  const o = x as Record<string, unknown>;
  const inner = o.value && typeof o.value === 'object' && !Array.isArray(o.value) ? readDerived(o.value, fallbackUnit) : undefined;
  const warnings = Array.isArray(o.warnings) ? o.warnings.map(String) : [];
  const refusal = o.refusal && typeof o.refusal === 'object' ? (o.refusal as { message?: unknown }).message : undefined;
  const reason = [refusal, o.reason, o.insufficient, o.error, o.message].find((r) => typeof r === 'string') as string | undefined;
  const value = num(o, ['value', 'period', 'median', 'mean', 'slope', 'estimate']) ?? inner?.value;
  const unit = typeof o.unit === 'string' ? o.unit : inner?.unit ?? fallbackUnit;
  const uncertainty = num(o, ['uncertainty', 'stderr', 'standardError', 'sigma', 'u', 'sd']) ?? inner?.uncertainty;
  const countKey = ['cycles', 'n', 'count', 'samples'].find((k) => typeof o[k] === 'number');
  const ok = o.ok === false ? false : value !== undefined;
  return {
    ok,
    value,
    uncertainty,
    unit,
    count: countKey ? (o[countKey] as number) : inner?.count,
    countLabel: countKey === 'cycles' ? 'cycles' : countKey ? 'readings' : inner?.countLabel,
    reason: ok ? undefined : reason ?? 'Not enough data for this result.',
    warnings: [...warnings, ...(inner?.warnings ?? [])],
  };
}

export function sentence(label: string, d: DerivedView): string {
  if (!d.ok || d.value === undefined) return `${label}: ${d.reason ?? 'not enough data.'}`;
  const count = d.count !== undefined ? ` (${d.count} ${d.countLabel ?? 'readings'})` : '';
  return `${label} ${formatWithUncertainty(d.value, d.uncertainty, d.unit)}${count}`;
}

// --- Safe expression evaluation (fallback for compiler.evaluateExpression) -----------------------

const FUNCS: Record<string, (x: number) => number> = { sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, exp: Math.exp, log: Math.log, abs: Math.abs };

/** Evaluates the manifest model grammar: numbers, symbols, + - * / ^, pi, sqrt, sin, cos, exp, log, abs. No eval. */
export function evalExpression(expr: string, symbols: Record<string, number>): number {
  const tokens = expr.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*|[-+*/^()]/g) ?? [];
  if (tokens.join('') !== expr.replace(/\s+/g, '')) throw new Error('Unsupported characters in expression');
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const primary = (): number => {
    const tok = next();
    if (tok === undefined) throw new Error('Unexpected end of expression');
    if (tok === '(') { const v = sum(); if (next() !== ')') throw new Error('Missing )'); return v; }
    if (tok === '-') return -power();
    if (tok === '+') return power();
    if (/^[\d.]/.test(tok)) return Number(tok);
    if (tok === 'pi') return Math.PI;
    if (FUNCS[tok]) { if (next() !== '(') throw new Error(`${tok} needs (`); const v = sum(); if (next() !== ')') throw new Error('Missing )'); return FUNCS[tok]!(v); }
    if (tok in symbols) return symbols[tok]!;
    throw new Error(`Unknown symbol ${tok}`);
  };
  const power = (): number => { const b = primary(); if (peek() === '^') { next(); return b ** power(); } return b; };
  const product = (): number => { let v = power(); while (peek() === '*' || peek() === '/') { v = next() === '*' ? v * power() : v / power(); } return v; };
  const sum = (): number => { let v = product(); while (peek() === '+' || peek() === '-') { v = next() === '+' ? v + product() : v - product(); } return v; };
  const v = sum();
  if (i !== tokens.length) throw new Error('Unexpected token');
  return v;
}

const LENGTH: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001, km: 1000 };
const TIME: Record<string, number> = { s: 1, ms: 0.001, min: 60 };

/** Unit conversion fallback for the few units the Lab itself needs; returns undefined when unsure. */
export function simpleConvert(v: number, from: string, to: string): number | undefined {
  if (from === to) return v;
  for (const table of [LENGTH, TIME]) if (table[from] !== undefined && table[to] !== undefined) return (v * table[from]!) / table[to]!;
  return undefined;
}
