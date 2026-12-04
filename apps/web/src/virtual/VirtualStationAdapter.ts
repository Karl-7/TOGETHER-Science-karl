// The Rehearsal bench as a station: the same Adapter contract as a physical board, so any experiment runs
// through the same runtime, compiler and analysis. Every sample is `synthetic-fixture`, and the profile's
// transport ('synthetic') and configuration hash ('virtual-bench:' prefix) can never match a physical station.
import type { GridValue, Sample, StationProfile } from '@together/protocol';
import { BaseAdapter, configurationHash, DEFAULT_DISTANCE_SENSOR, type BaseOptions } from '@together/runtime';
import { DEFAULT_SCENE, MODEL, pendulumPeriod, simulateFrame, type BenchScene } from './model';

// ---------------------------------------------------------------------------------------------
// Shared bench: what the teacher arranges on /sandbox is what the Lab's "Sandbox" source measures.
// ---------------------------------------------------------------------------------------------

type Listener = (scene: BenchScene) => void;
let current: BenchScene = structuredClone(DEFAULT_SCENE);
const listeners = new Set<Listener>();

export const benchStore = {
  get: (): BenchScene => current,
  set(next: BenchScene | ((s: BenchScene) => BenchScene)): void {
    current = typeof next === 'function' ? next(current) : next;
    for (const l of listeners) l(current);
  },
  subscribe(l: Listener): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  reset(): void {
    benchStore.set(structuredClone(DEFAULT_SCENE));
  },
};

// ---------------------------------------------------------------------------------------------
// Station profile
// ---------------------------------------------------------------------------------------------

export const VIRTUAL_STATION_ID = 'virtual-bench';
export const VIRTUAL_HASH_PREFIX = 'virtual-bench:';

export function virtualProfile(stationId = VIRTUAL_STATION_ID): StationProfile {
  const channels = DEFAULT_DISTANCE_SENSOR.channels.map((c) => ({ ...c, rateHz: MODEL.rateHz, evidence: 'documented' as const }));
  const body = {
    boardId: 'virtual-bench',
    firmware: { name: 'virtual-bench', version: '1' },
    modules: [{ moduleId: 'distance_sensor', instance: 'virtual', ports: [0] }],
    channels,
    calibrations: [] as string[],
  };
  return {
    stationId,
    label: 'Rehearsal bench (virtual VL53L5CX)',
    transport: 'synthetic',
    ...body,
    configurationHash: VIRTUAL_HASH_PREFIX + configurationHash({ ...body, channels: channels.map((c) => c.id) }),
  };
}

/** True for a profile that came from the virtual bench (never eligible for a hardware-tested badge). */
export const isVirtualProfile = (p: Pick<StationProfile, 'configurationHash'>): boolean => p.configurationHash.startsWith(VIRTUAL_HASH_PREFIX);

// ---------------------------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------------------------

export interface VirtualStationOptions extends BaseOptions {
  /** A fixed bench; when omitted the adapter follows `benchStore` live. */
  scene?: BenchScene;
  /** Noise seed (default 1). */
  seed?: number;
}

export class VirtualStationAdapter extends BaseAdapter {
  readonly kind = 'synthetic' as const;
  readonly source = 'synthetic-fixture' as const;
  private readonly profile: StationProfile;
  private scene: BenchScene;
  private readonly follow: boolean;
  private unsub: (() => void) | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private t0 = 0;
  private k = 0;
  /** Simulation time of the last release, so changing the pendulum restarts the swing from rest. */
  private releaseT = 0;

  constructor(opts: VirtualStationOptions = {}) {
    super({ stationId: VIRTUAL_STATION_ID, ...opts });
    this.profile = virtualProfile(this.stationId);
    this.follow = !opts.scene;
    this.scene = opts.scene ?? benchStore.get();
  }

  describe(): StationProfile {
    return this.profile;
  }

  get bench(): BenchScene {
    return this.scene;
  }

  /** Seconds since connect on the fixture clock. */
  simTime(): number {
    return this.timer === undefined ? 0 : (this.now() - this.t0) / 1000;
  }

  /** Fixture-clock time of the last release (samples before it belong to the previous setup). */
  get releaseTime(): number {
    return this.releaseT;
  }

  /** Seconds since the pendulum was last released. */
  swingTime(t = this.simTime()): number {
    return t - this.releaseT;
  }

  /** Model period for the current pendulum, with the finite-amplitude correction. */
  modelPeriod(): number {
    return pendulumPeriod(this.scene.pendulum.lengthM, this.scene.pendulum.amplitudeDeg);
  }

  /** Lab trial condition: the pendulum length in metres. */
  setCondition(lengthM: number): void {
    if (!(lengthM > 0)) return;
    const next = { ...this.scene, mode: 'pendulum' as const, pendulum: { ...this.scene.pendulum, lengthM } };
    if (this.follow) benchStore.set(next);
    else this.apply(next);
  }

  private apply(next: BenchScene): void {
    const a = this.scene.pendulum, b = next.pendulum;
    if (a.lengthM !== b.lengthM || a.amplitudeDeg !== b.amplitudeDeg || this.scene.mode !== next.mode) this.releaseT = this.simTime();
    this.scene = next;
  }

  async connect(): Promise<void> {
    this.transition('connect');
    this.transition('verified', 'Rehearsal bench');
    if (this.timer !== undefined) return;
    if (this.follow) {
      this.scene = benchStore.get();
      this.unsub = benchStore.subscribe((s) => this.apply(s));
    }
    this.t0 = this.now();
    this.k = 0;
    this.releaseT = 0;
    this.timer = setInterval(() => this.tick(), 1000 / MODEL.rateHz);
  }

  /** Emit every frame due by now, so the nominal 15 Hz holds even when timers run late. */
  tick(): void {
    const due = Math.floor(this.simTime() * MODEL.rateHz) + 1;
    if (due <= this.k) return;
    const out: Sample[] = [];
    for (let k = this.k; k < due; k++) out.push(...frameSamples(this.scene, k, this.releaseT, this.stationId, this.opts as VirtualStationOptions));
    this.k = due;
    this.emit(out);
  }

  async close(): Promise<void> {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.unsub?.();
    this.unsub = undefined;
    this.transition('close');
  }
}

/** The two samples (zones grid and min distance) for frame k. Pure; exported for fixtures and tests. */
export function frameSamples(scene: BenchScene, k: number, releaseT = 0, stationId = VIRTUAL_STATION_ID, opts: { seed?: number } = {}): Sample[] {
  const t = k / MODEL.rateHz;
  const frame = simulateFrame(scene, t - releaseT, (opts.seed ?? 1) * 1_000_003 + k);
  const base = { stationId, seq: k, t, clockDomain: 'fixture' as const, unit: 'mm', source: 'synthetic-fixture' as const };
  const grid: GridValue = { rows: MODEL.rows, cols: MODEL.cols, values: frame.zones };
  return [
    { ...base, channelId: 'tof.zones', value: grid, quality: ['ok'] },
    frame.minMm === null
      ? { ...base, channelId: 'tof.min_distance', value: MODEL.outOfRange, quality: ['out-of-range', 'invalid'] }
      : { ...base, channelId: 'tof.min_distance', value: frame.minMm, quality: ['ok'] },
  ];
}

/**
 * A replayable NDJSON fixture: a `fixture-header` line (source synthetic-fixture, model, parameters, truth)
 * then one normalized Sample per line. RecordedAdapter replays it as rehearsal data.
 */
export function toFixtureNdjson(samples: Sample[], scene: BenchScene): string {
  const header = {
    host_t: 0,
    seq: 0,
    packet: {
      type: 'fixture-header',
      payload: {
        source: 'synthetic-fixture',
        label: 'Rehearsal - synthetic, not a measurement',
        generator: 'virtual-bench@1',
        channel: 'tof.zones,tof.min_distance',
        model: 'Ray cast of each zone centre direction in the documented 45 deg field of view; radial range; Gaussian noise sigma = 4 mm + 1% of range; zones beyond 4 m are null',
        params: { ...scene, rateHz: MODEL.rateHz, g_m_s2: MODEL.g },
        truth: scene.mode === 'pendulum' ? { periodS: Number(pendulumPeriod(scene.pendulum.lengthM, scene.pendulum.amplitudeDeg).toFixed(4)) } : {},
      },
    },
  };
  return [header, ...samples.map((s) => ({ ...s, source: 'synthetic-fixture' }))].map((l) => JSON.stringify(l)).join('\n') + '\n';
}
