import type { ChannelCapability, Sample, SourceKind, StationProfile } from '@together/protocol';
import { createStats, DeviceClock, type Logger, type NormalizeStats } from '../normalize';
import { DEFAULT_DISTANCE_SENSOR } from '../registry';
import { StaleDetector, StationMachine, type StationEvent, type StationStatus } from '../station';

export type AdapterKind = 'http-feed' | 'bridge-ws' | 'web-serial' | 'recorded' | 'synthetic';

export interface Adapter {
  readonly kind: AdapterKind;
  /** Evidence source of every sample this adapter emits. */
  readonly source: SourceKind;
  connect(): Promise<void>;
  describe(): StationProfile;
  /** Begin recording the given channels (all channels when empty). */
  start(channels: string[], runId?: string): Promise<void>;
  stop(): Promise<void>;
  onSamples(cb: (samples: Sample[]) => void): () => void;
  onStatus(cb: (status: StationStatus) => void): () => void;
  close(): Promise<void>;
  readonly status: StationStatus;
  readonly stats: NormalizeStats;
}

export interface BaseOptions {
  stationId?: string;
  /** Host-monotonic clock in milliseconds. */
  now?: () => number;
  log?: Logger;
  /** Expected sample interval for stale detection; defaults to the fastest declared channel rate. */
  expectedIntervalMs?: number;
}

export const hostNow = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Small stable hash (FNV-1a, 32-bit) over canonical JSON, for station configuration identity. */
export function configurationHash(value: unknown): string {
  const canon = (v: unknown): string => {
    if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
    if (v && typeof v === 'object') {
      return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined)
        .map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
    }
    return JSON.stringify(v);
  };
  const s = canon(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 'fnv1a:' + h.toString(16).padStart(8, '0');
}

export interface ProfileInput {
  stationId: string;
  label: string;
  boardId?: string;
  firmware?: StationProfile['firmware'];
  transport: StationProfile['transport'];
  modules?: StationProfile['modules'];
  channels?: ChannelCapability[];
  calibrations?: string[];
}

/** The station profile for the board on hand: a 10-port board with the distance sensor in port 4. */
export function buildProfile(p: ProfileInput): StationProfile {
  const body = {
    boardId: p.boardId ?? '10port',
    firmware: p.firmware ?? { name: 'atech', version: 'unknown' },
    modules: p.modules ?? [{ moduleId: 'distance_sensor', instance: 'distance', ports: [4] }],
    channels: p.channels ?? DEFAULT_DISTANCE_SENSOR.channels.filter((c) => c.id === 'tof.min_distance'),
    calibrations: p.calibrations ?? [],
  };
  return {
    stationId: p.stationId,
    label: p.label,
    transport: p.transport,
    ...body,
    configurationHash: configurationHash({ boardId: body.boardId, firmware: body.firmware, modules: body.modules, channels: body.channels.map((c) => c.id) }),
  };
}

/** Shared listener, state-machine and stale-detection plumbing for adapters. */
export abstract class BaseAdapter implements Adapter {
  abstract readonly kind: AdapterKind;
  abstract readonly source: SourceKind;
  readonly stats: NormalizeStats = createStats();
  /** Unwraps device millis for this station (stream firmware `t_ms`). */
  protected readonly deviceClock = new DeviceClock();
  protected readonly machine = new StationMachine();
  protected readonly now: () => number;
  protected readonly log: Logger;
  protected readonly stationId: string;
  protected runId: string | undefined;
  private channelFilter: Set<string> | undefined;
  private sampleCbs = new Set<(s: Sample[]) => void>();
  private statusCbs = new Set<(s: StationStatus) => void>();
  private staleDetector: StaleDetector | undefined;
  private staleTimer: ReturnType<typeof setInterval> | undefined;
  private lastStatus: StationStatus;

  constructor(protected readonly opts: BaseOptions = {}) {
    this.now = opts.now ?? hostNow;
    this.log = opts.log ?? (() => {});
    this.stationId = opts.stationId ?? 'station-1';
    this.lastStatus = { state: 'disconnected', stale: false, at: this.now() };
  }

  abstract connect(): Promise<void>;
  abstract describe(): StationProfile;
  abstract close(): Promise<void>;

  get status(): StationStatus {
    return this.lastStatus;
  }

  onSamples(cb: (s: Sample[]) => void): () => void {
    this.sampleCbs.add(cb);
    return () => this.sampleCbs.delete(cb);
  }

  onStatus(cb: (s: StationStatus) => void): () => void {
    this.statusCbs.add(cb);
    cb(this.lastStatus);
    return () => this.statusCbs.delete(cb);
  }

  async start(channels: string[], runId?: string): Promise<void> {
    this.channelFilter = channels.length ? new Set(channels) : undefined;
    this.runId = runId;
    if (!this.transition('start')) throw new Error(`Cannot start recording while ${this.machine.state}.`);
  }

  async stop(): Promise<void> {
    this.channelFilter = undefined;
    this.runId = undefined;
    this.transition('stop');
  }

  protected transition(ev: StationEvent, detail?: string): boolean {
    const before = this.machine.state;
    const next = this.machine.send(ev);
    if (next === undefined) return false;
    if (next !== before || detail !== this.lastStatus.detail) this.publishStatus(detail);
    const live = next === 'ready' || next === 'recording' || next === 'connected-unverified';
    if (live) this.armStale();
    else this.disarmStale();
    return true;
  }

  protected publishStatus(detail?: string): void {
    this.lastStatus = { state: this.machine.state, stale: this.staleDetector?.stale ?? false, at: this.now(), ...(detail ? { detail } : {}) };
    for (const cb of this.statusCbs) cb(this.lastStatus);
  }

  protected emit(samples: Sample[]): void {
    if (!samples.length) return;
    const now = this.now();
    if (this.staleDetector?.sample(now)) this.publishStatus();
    const filter = this.channelFilter;
    const runId = this.runId;
    const out = samples
      .filter((s) => !filter || filter.has(s.channelId))
      .map((s) => (runId && s.runId === undefined ? { ...s, runId } : s));
    if (!out.length) return;
    for (const cb of this.sampleCbs) cb(out);
  }

  protected expectedIntervalMs(): number {
    if (this.opts.expectedIntervalMs) return this.opts.expectedIntervalMs;
    const rates = this.describe().channels.map((c) => c.rateHz ?? 0).filter((r) => r > 0);
    return rates.length ? 1000 / Math.max(...rates) : 1000;
  }

  private armStale(): void {
    if (!this.staleDetector) this.staleDetector = new StaleDetector(this.expectedIntervalMs());
    if (this.staleTimer !== undefined) return;
    this.staleDetector.reset(this.now());
    const period = Math.max(50, Math.min(500, this.staleDetector.expectedIntervalMs / 2));
    this.staleTimer = setInterval(() => {
      if (this.staleDetector?.tick(this.now())) {
        this.publishStatus(`No samples for more than ${Math.round((3 * this.staleDetector.expectedIntervalMs) / 100) / 10} s`);
      }
    }, period);
  }

  private disarmStale(): void {
    if (this.staleTimer !== undefined) clearInterval(this.staleTimer);
    this.staleTimer = undefined;
    this.staleDetector?.reset();
  }

  /** Check staleness immediately (also used by tests with a fake clock). */
  checkStale(): boolean {
    if (this.staleDetector?.tick(this.now())) this.publishStatus('No samples');
    return this.staleDetector?.stale ?? false;
  }
}
