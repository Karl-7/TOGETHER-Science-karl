import type { GridValue, QualityFlag, Sample, SourceKind } from '@together/protocol';
import { buildKeyMapping, TOF_OUT_OF_RANGE, type KeyMapping } from './registry';

export type LogLevel = 'info' | 'warn' | 'error';
export type Logger = (level: LogLevel, message: string) => void;

/** Counters shared across a stream; pass the same object to every call. */
export interface NormalizeStats {
  lines: number;
  packets: number;
  samples: number;
  malformed: number;
  /** Non-sensor packets (boot, log, ...) that carry no observation. */
  ignored: number;
  unknownKeys: Record<string, number>;
  /** Event keys whose wire unit differed from the registry channel unit (registry wins). */
  unitMismatches: Record<string, { wire: string; registry: string; count: number }>;
}

export function createStats(): NormalizeStats {
  return { lines: 0, packets: 0, samples: 0, malformed: 0, ignored: 0, unknownKeys: {}, unitMismatches: {} };
}

export interface NormalizeContext {
  stationId: string;
  source: SourceKind;
  /** Seconds in `clockDomain`. */
  t: number;
  clockDomain: Sample['clockDomain'];
  hostReceivedAt?: number;
  seq?: number;
  runId?: string;
  mapping?: KeyMapping;
  stats?: NormalizeStats;
  log?: Logger;
  /** Unwraps device `t_ms`; pass one per station. Without it t_ms is used unwrapped. */
  deviceClock?: DeviceClock;
}

let defaultMapping: KeyMapping | undefined;
function mappingFor(ctx: NormalizeContext): KeyMapping {
  return ctx.mapping ?? (defaultMapping ??= buildKeyMapping());
}

/** Parse one NDJSON line. Returns undefined (and counts it) when the line is not a JSON object. */
export function parseLine(line: string, stats?: NormalizeStats): Record<string, unknown> | undefined {
  const s = line.trim();
  if (!s) return undefined;
  if (stats) stats.lines++;
  try {
    const v: unknown = JSON.parse(s);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  if (stats) stats.malformed++;
  return undefined;
}

/** VL53L5CX target status values that mean a valid range (5 = valid, 9 = valid with large pulse). */
export const VALID_ZONE_STATUS = new Set([5, 9]);

function isInvalidZone(v: unknown, status?: unknown): boolean {
  if (status !== undefined && !(typeof status === 'number' && VALID_ZONE_STATUS.has(status))) return true;
  return typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v >= TOF_OUT_OF_RANGE;
}

const MILLIS_WRAP = 2 ** 32;

/**
 * Turns a device `millis()` counter into monotonic seconds, unwrapping the 32-bit rollover
 * (about 49.7 days). A large backwards jump is a wrap; a small one is kept as-is so that a board
 * restart or a real regression stays visible (the run manager flags it).
 */
export class DeviceClock {
  private last: number | undefined;
  private offset = 0;
  wraps = 0;

  toSeconds(tMs: number): number {
    if (this.last !== undefined && tMs < this.last && this.last - tMs > MILLIS_WRAP / 2) {
      this.offset += MILLIS_WRAP;
      this.wraps++;
    }
    this.last = tMs;
    return (tMs + this.offset) / 1000;
  }
}

/** Accepts a flat row-major array (64 -> 8x8) or {rows, cols, values}. Invalid zones become null. */
export function toGrid(value: unknown, status?: unknown, shape?: { rows?: unknown; cols?: unknown }): GridValue | undefined {
  let rows: number;
  let cols: number;
  let values: unknown[];
  if (Array.isArray(value)) {
    if (typeof shape?.rows === 'number' && typeof shape?.cols === 'number') {
      if (!Number.isInteger(shape.rows) || !Number.isInteger(shape.cols) || shape.rows * shape.cols !== value.length || shape.rows < 1) return undefined;
      rows = shape.rows;
      cols = shape.cols;
    } else {
      const side = Math.round(Math.sqrt(value.length));
      if (side < 1 || side * side !== value.length) return undefined;
      rows = cols = side;
    }
    values = value;
  } else if (value && typeof value === 'object') {
    const g = value as { rows?: unknown; cols?: unknown; values?: unknown };
    if (typeof g.rows !== 'number' || typeof g.cols !== 'number' || !Array.isArray(g.values)) return undefined;
    if (!Number.isInteger(g.rows) || !Number.isInteger(g.cols) || g.rows < 1 || g.cols < 1) return undefined;
    if (g.values.length !== g.rows * g.cols) return undefined;
    rows = g.rows;
    cols = g.cols;
    values = g.values;
  } else return undefined;
  const st = Array.isArray(status) && status.length === values.length ? status : undefined;
  if (status !== undefined && !st) return undefined;
  return { rows, cols, values: values.map((v, i) => (isInvalidZone(v, st?.[i]) ? null : (v as number))) };
}

/**
 * Turn one Atech wire packet into normalized samples.
 * `{"type":"event","payload":{"event_type":"sensor","key":"distance_min_distance","value":18,"unit":"mm",...}}`
 * Unknown keys are logged and counted; nothing throws.
 */
export function normalizeAtechPacket(packet: unknown, ctx: NormalizeContext): Sample[] {
  const stats = ctx.stats;
  if (stats) stats.packets++;
  if (!packet || typeof packet !== 'object') {
    if (stats) stats.malformed++;
    return [];
  }
  const p = packet as { type?: unknown; payload?: unknown };
  if (p.type !== 'event') {
    if (stats) stats.ignored++;
    return [];
  }
  const payload = p.payload as {
    event_type?: unknown; key?: unknown; value?: unknown; unit?: unknown; source?: unknown;
    t_ms?: unknown; frame?: unknown; status?: unknown; rows?: unknown; cols?: unknown;
  } | undefined;
  if (!payload || typeof payload !== 'object' || typeof payload.key !== 'string') {
    if (stats) stats.malformed++;
    return [];
  }
  if (payload.event_type !== undefined && payload.event_type !== 'sensor') {
    if (stats) stats.ignored++;
    return [];
  }
  const key = payload.key;
  const source = typeof payload.source === 'string' ? payload.source : undefined;
  const match = mappingFor(ctx).resolve(key, source);
  if (!match) {
    if (stats) {
      const n = (stats.unknownKeys[key] ?? 0) + 1;
      stats.unknownKeys[key] = n;
      if (n === 1) ctx.log?.('warn', `Unknown event key "${key}"${source ? ` from ${source}` : ''}; ignored.`);
    } else ctx.log?.('warn', `Unknown event key "${key}"; ignored.`);
    return [];
  }

  const cap = match.capability;
  // The registry's channel unit is authoritative (e.g. wire "C" for an AHT20 is degC, not coulomb).
  // The wire unit stays in `raw`; a mismatch is logged once per key and counted.
  const wireUnit = typeof payload.unit === 'string' && payload.unit ? payload.unit : undefined;
  const unit = cap?.quantity.unit ?? wireUnit ?? '1';
  if (wireUnit !== undefined && cap && wireUnit !== cap.quantity.unit) {
    const m = stats?.unitMismatches[key];
    if (m) m.count++;
    else {
      if (stats) stats.unitMismatches[key] = { wire: wireUnit, registry: cap.quantity.unit, count: 1 };
      ctx.log?.('warn', `Event "${key}" says unit "${wireUnit}"; using the registry unit "${cap.quantity.unit}" for ${match.channelId}.`);
    }
  }
  // Device time and frame counter (stream firmware) take precedence over host time and line order.
  const hasDeviceTime = typeof payload.t_ms === 'number' && Number.isFinite(payload.t_ms) && payload.t_ms >= 0;
  const t = hasDeviceTime ? (ctx.deviceClock ? ctx.deviceClock.toSeconds(payload.t_ms as number) : (payload.t_ms as number) / 1000) : ctx.t;
  const frame = typeof payload.frame === 'number' && Number.isInteger(payload.frame) ? payload.frame : undefined;
  const seq = frame ?? ctx.seq;
  const base = {
    stationId: ctx.stationId,
    channelId: match.channelId,
    t,
    clockDomain: hasDeviceTime ? ('device-monotonic' as const) : ctx.clockDomain,
    unit,
    source: ctx.source,
    raw: packet,
    ...(ctx.runId !== undefined ? { runId: ctx.runId } : {}),
    ...(seq !== undefined ? { seq } : {}),
    ...(ctx.hostReceivedAt !== undefined ? { hostReceivedAt: ctx.hostReceivedAt } : {}),
  };

  const isGrid = cap?.shape === 'grid' || (cap === undefined && (Array.isArray(payload.value) || (typeof payload.value === 'object' && payload.value !== null)));
  let sample: Sample;
  if (isGrid) {
    const grid = toGrid(payload.value, payload.status, payload);
    if (!grid) {
      if (stats) stats.malformed++;
      ctx.log?.('warn', `Malformed grid for "${key}"; skipped.`);
      return [];
    }
    const anyValid = grid.values.some((v) => v !== null);
    sample = { ...base, value: grid, quality: anyValid ? ['ok'] : ['out-of-range'] };
  } else {
    const v = payload.value;
    if (typeof v === 'number' && Number.isFinite(v)) {
      const quality: QualityFlag[] = [];
      if (match.moduleId === 'distance_sensor' && v >= TOF_OUT_OF_RANGE) quality.push('out-of-range', 'invalid');
      else if (cap?.range && (v < cap.range[0] || v > cap.range[1])) quality.push('out-of-range');
      sample = { ...base, value: v, quality: quality.length ? quality : ['ok'] };
    } else if ((typeof v === 'boolean' || typeof v === 'string') && (cap === undefined || cap.shape === 'event')) {
      sample = { ...base, value: v, quality: ['ok'] };
    } else {
      if (stats) stats.malformed++;
      return [];
    }
  }
  if (stats) stats.samples++;
  return [sample];
}

/** True when a sample may be used as a measurement (not invalid, out of range, duplicate or regressed). */
export function isUsable(s: Sample): boolean {
  return !s.quality.some((q) => q === 'invalid' || q === 'out-of-range' || q === 'duplicate' || q === 'clock-regression' || q === 'stale');
}

/**
 * Splits a byte/text stream into lines, keeping a partial trailing line until its newline arrives.
 * Lines longer than `maxLine` characters are discarded and counted as overflow.
 */
export class LineSplitter {
  private buf = '';
  private dropping = false;
  overflow = 0;
  constructor(private readonly maxLine = 8192) {}

  push(chunk: string): string[] {
    const out: string[] = [];
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      if (chunk.charCodeAt(i) !== 10) continue;
      const piece = chunk.slice(start, i);
      start = i + 1;
      if (this.dropping) {
        this.dropping = false;
        this.buf = '';
        continue;
      }
      const line = (this.buf + piece).replace(/\r$/, '');
      this.buf = '';
      if (line.length > this.maxLine) {
        this.overflow++;
        continue;
      }
      if (line.length) out.push(line);
    }
    if (!this.dropping) {
      this.buf += chunk.slice(start);
      if (this.buf.length > this.maxLine) {
        this.overflow++;
        this.buf = '';
        this.dropping = true;
      }
    }
    return out;
  }

  /** Returns the unterminated remainder (if any) and clears it. */
  flush(): string | undefined {
    const rest = this.dropping ? '' : this.buf.replace(/\r$/, '');
    this.buf = '';
    this.dropping = false;
    return rest || undefined;
  }
}
