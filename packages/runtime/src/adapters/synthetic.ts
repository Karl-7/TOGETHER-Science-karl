import type { GridValue, Sample, StationProfile } from '@together/protocol';
import { DEFAULT_DISTANCE_SENSOR } from '../registry';
import { BaseAdapter, buildProfile, type BaseOptions } from './base';

interface Common {
  rateHz?: number;
  /** Gaussian noise standard deviation in mm (default 0). */
  noiseMm?: number;
  seed?: number;
}

export type SyntheticSpec =
  | (Common & { kind: 'oscillation'; centerMm?: number; amplitudeMm?: number; periodS?: number; /** Exponential amplitude decay time. */ dampingS?: number })
  | (Common & { kind: 'linear'; startMm?: number; speedMmPerS?: number; endMm?: number })
  | (Common & {
      /**
       * A pendulum bob swinging through the view of a sensor at its lowest point: the range reads the bob
       * (sensorMm) while |x| < viewHalfWidthMm and the backstop otherwise, so there are two dips per period.
       * The period is set by periodS, or by lengthM and g through the small-angle relation.
       */
      kind: 'pendulum-pass';
      lengthM?: number;
      g?: number;
      periodS?: number;
      amplitudeMm?: number;
      viewHalfWidthMm?: number;
      sensorMm?: number;
      backstopMm?: number;
    })
  | (Common & {
      kind: 'depth-scene';
      backgroundMm?: number;
      /** A round target over the grid; its distance oscillates when periodS is set. */
      target?: { row: number; col: number; radius: number; distanceMm: number; amplitudeMm?: number; periodS?: number };
    });

/** Deterministic PRNG so rehearsals are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

const clampMm = (v: number) => Math.min(4000, Math.max(0, Math.round(v)));

function rateOf(spec: SyntheticSpec): number {
  return spec.rateHz && spec.rateHz > 0 ? spec.rateHz : 15;
}

/** Channels a spec produces. */
export function syntheticChannels(spec: SyntheticSpec): string[] {
  return spec.kind === 'depth-scene' ? ['tof.zones', 'tof.min_distance'] : ['tof.min_distance'];
}

/**
 * Generate samples k in [fromK, toK). Pure and deterministic for a given spec and seed.
 * Always labelled `synthetic-fixture` on the `fixture` clock.
 */
export function generateSynthetic(spec: SyntheticSpec, fromK: number, toK: number, stationId = 'rehearsal'): Sample[] {
  const rate = rateOf(spec);
  const noise = spec.noiseMm ?? 0;
  const out: Sample[] = [];
  for (let k = fromK; k < toK; k++) {
    const t = k / rate;
    const rand = mulberry32((spec.seed ?? 1) * 1_000_003 + k);
    const n = () => (noise ? noise * gauss(rand) : 0);
    const base = { stationId, seq: k, t, clockDomain: 'fixture' as const, unit: 'mm', source: 'synthetic-fixture' as const, quality: ['ok' as const] };
    if (spec.kind === 'oscillation') {
      const amp = (spec.amplitudeMm ?? 100) * (spec.dampingS ? Math.exp(-t / spec.dampingS) : 1);
      const v = (spec.centerMm ?? 300) + amp * Math.sin((2 * Math.PI * t) / (spec.periodS ?? 1.6));
      out.push({ ...base, channelId: 'tof.min_distance', value: clampMm(v + n()) });
    } else if (spec.kind === 'pendulum-pass') {
      const period = spec.periodS ?? 2 * Math.PI * Math.sqrt((spec.lengthM ?? 0.4) / (spec.g ?? 9.82));
      const x = (spec.amplitudeMm ?? 75) * Math.cos((2 * Math.PI * t) / period);
      const inView = Math.abs(x) < (spec.viewHalfWidthMm ?? 30);
      out.push({ ...base, channelId: 'tof.min_distance', value: clampMm((inView ? (spec.sensorMm ?? 80) : (spec.backstopMm ?? 350)) + n()) });
    } else if (spec.kind === 'linear') {
      const start = spec.startMm ?? 150;
      const end = spec.endMm ?? 800;
      const speed = spec.speedMmPerS ?? 50;
      const v = speed >= 0 ? Math.min(end, start + speed * t) : Math.max(end, start + speed * t);
      out.push({ ...base, channelId: 'tof.min_distance', value: clampMm(v + n()) });
    } else {
      const bg = spec.backgroundMm ?? 900;
      const tg = spec.target ?? { row: 3.5, col: 3.5, radius: 2, distanceMm: 300, amplitudeMm: 80, periodS: 2 };
      const d = tg.distanceMm + (tg.periodS ? (tg.amplitudeMm ?? 0) * Math.sin((2 * Math.PI * t) / tg.periodS) : 0);
      const values: (number | null)[] = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const inTarget = Math.hypot(r - tg.row, c - tg.col) <= tg.radius;
          const v = (inTarget ? d : bg) + n();
          values.push(v > 4000 ? null : clampMm(v));
        }
      }
      const grid: GridValue = { rows: 8, cols: 8, values };
      out.push({ ...base, channelId: 'tof.zones', value: grid });
      const valid = values.filter((v): v is number => v !== null);
      if (valid.length) out.push({ ...base, channelId: 'tof.min_distance', value: Math.min(...valid) });
      else out.push({ ...base, channelId: 'tof.min_distance', value: 32767, quality: ['out-of-range', 'invalid'] });
    }
  }
  return out;
}

export interface SyntheticOptions extends BaseOptions {
  label?: string;
}

/** Rehearsal station. Every sample is `synthetic-fixture`; there is no way to label it otherwise. */
export class SyntheticAdapter extends BaseAdapter {
  readonly kind = 'synthetic' as const;
  readonly source = 'synthetic-fixture' as const;
  private readonly profile: StationProfile;
  private timer: ReturnType<typeof setInterval> | undefined;
  private t0 = 0;
  private k = 0;

  constructor(readonly spec: SyntheticSpec, opts: SyntheticOptions = {}) {
    super(opts);
    const rate = rateOf(spec);
    const ids = syntheticChannels(spec);
    this.profile = buildProfile({
      stationId: this.stationId,
      label: opts.label ?? 'Rehearsal station',
      boardId: 'rehearsal',
      firmware: { name: 'synthetic', version: '1' },
      transport: 'synthetic',
      channels: DEFAULT_DISTANCE_SENSOR.channels.filter((c) => ids.includes(c.id)).map((c) => ({ ...c, rateHz: rate })),
    });
  }

  describe(): StationProfile {
    return this.profile;
  }

  async connect(): Promise<void> {
    this.transition('connect');
    this.transition('verified', 'Rehearsal data');
    if (this.timer !== undefined) return;
    this.t0 = this.now();
    this.k = 0;
    const rate = rateOf(this.spec);
    this.timer = setInterval(() => this.tick(), Math.max(10, 1000 / rate));
  }

  /** Emit every sample due by now (keeps the nominal rate even if timers run late). */
  tick(): void {
    const due = Math.floor(((this.now() - this.t0) / 1000) * rateOf(this.spec)) + 1;
    if (due <= this.k) return;
    const samples = generateSynthetic(this.spec, this.k, due, this.stationId);
    this.k = due;
    this.emit(samples);
  }

  async close(): Promise<void> {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.transition('close');
  }
}
