// Station connections for the Lab. Prefers @together/runtime adapters; the local versions below keep the
// Lab usable while the runtime lands. Rehearsal data is always labelled synthetic-fixture.
import type { Sample, StationProfile, StationState, SourceKind } from '@together/protocol';
import { runtime } from './integrations';

export type ConnectChoice = 'bridge' | 'serial' | 'recorded' | 'rehearsal' | 'sandbox';

export interface StatusEvent { state: StationState; detail?: string; stale?: boolean }

export interface LabAdapter {
  connect(): Promise<void>;
  describe(): StationProfile;
  /** Runtime signature. Local adapters stream from connect(); start/stop only mark recording. */
  start(channels: string[], runId?: string): Promise<void> | void;
  stop(): Promise<void> | void;
  onSamples(cb: (s: Sample[]) => void): (() => void) | void;
  onStatus(cb: (s: StatusEvent) => void): (() => void) | void;
  close(): Promise<void> | void;
  /** Write one labbase `fx` frame to the board (Web Serial only). False when it cannot be sent. */
  sendFx?(value: string): boolean;
  /** Web Serial: the port picker, from a click. `connect()` only opens a port this site was already allowed. */
  requestPermission?(): Promise<void>;
  /** Runtime adapters declare the evidence source of everything they emit. */
  readonly source?: SourceKind;
}

/** What to show before the first sample arrives. Afterwards the samples' own `source` is used. */
export const CHOICE_SOURCE: Record<ConnectChoice, SourceKind> = {
  bridge: 'physical-live', serial: 'physical-live', recorded: 'physical-recorded', rehearsal: 'synthetic-fixture', sandbox: 'synthetic-fixture',
};

export const BRIDGE_URL = 'ws://127.0.0.1:8787';

/** Listen briefly to the bridge and return the source label on its first samples message. */
export function probeBridgeSource(url: string, timeoutMs = 2500): Promise<SourceKind | undefined> {
  return new Promise((resolve) => {
    let ws: WebSocket;
    try { ws = new WebSocket(url); } catch { resolve(undefined); return; }
    const done = (v: SourceKind | undefined) => { clearTimeout(timer); try { ws.close(); } catch { /* closed */ } resolve(v); };
    const timer = setTimeout(() => done(undefined), timeoutMs);
    ws.onerror = () => done(undefined);
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(String(e.data)) as { type?: string; samples?: { source?: SourceKind }[] };
        if (msg.type === 'samples' && msg.samples?.[0]?.source) done(msg.samples[0].source);
      } catch { /* not JSON */ }
    };
  });
}

/** Options for the sources: the pendulum length drives the rehearsal period; a static target sits at its ruler distance. */
export interface ConnectOptions {
  lengthM?: number;
  pendulum?: boolean;
  /** Rehearsal of a still card at this distance (repeatability lessons). */
  staticTargetMm?: number;
  manifest?: unknown;
  /** Contents of a recorded capture the student picked (NDJSON). Without it, the first bundled capture plays. */
  recordedText?: string;
  recordedName?: string;
}

const MIN_DISTANCE = 'tof.min_distance';
const OUT_OF_RANGE = 32767;

function profile(transport: StationProfile['transport'], label: string, rateHz?: number): StationProfile {
  return {
    stationId: `station-${transport}`,
    label,
    boardId: 'atech-medium-10',
    firmware: { name: 'atech-tester', version: 'unknown' },
    transport,
    modules: [{ moduleId: 'distance_sensor', instance: 'distance', ports: [4] }],
    channels: [{
      id: MIN_DISTANCE, label: 'Nearest distance', quantity: { kind: 'length', unit: 'mm' }, shape: 'scalar',
      range: [0, 4000], rateHz, calibrationRequired: false, evidence: rateHz ? 'measured-on-configuration' : 'documented', cautions: [],
    }],
    calibrations: [],
    configurationHash: `${transport}:distance_sensor@4`,
  };
}

/** Converts one Atech event packet into a Sample (local fallback for runtime.normalizeAtechPacket). */
export function packetToSamples(packet: unknown, t: number, source: SourceKind, stationId: string, seq?: number): Sample[] {
  const p = (packet as { type?: string; payload?: { key?: string; value?: unknown; unit?: string } }) ?? {};
  if (p.type !== 'event' || !p.payload || typeof p.payload.value !== 'number') return [];
  if (!String(p.payload.key).endsWith('min_distance')) return [];
  const value = p.payload.value;
  return [{
    stationId, channelId: MIN_DISTANCE, seq, t, clockDomain: 'host-monotonic', hostReceivedAt: Date.now(), value,
    unit: p.payload.unit ?? 'mm', source, quality: value >= OUT_OF_RANGE ? ['out-of-range'] : ['ok'], raw: packet,
  }];
}

class Emitter {
  sampleCbs = new Set<(s: Sample[]) => void>();
  statusCbs = new Set<(s: StatusEvent) => void>();
  onSamples(cb: (s: Sample[]) => void) { this.sampleCbs.add(cb); return () => { this.sampleCbs.delete(cb); }; }
  onStatus(cb: (s: StatusEvent) => void) { this.statusCbs.add(cb); return () => { this.statusCbs.delete(cb); }; }
  emit(s: Sample[]) { if (s.length) this.sampleCbs.forEach((cb) => cb(s)); }
  status(s: StatusEvent) { this.statusCbs.forEach((cb) => cb(s)); }
}

/**
 * Rehearsal pendulum for the pass-timing geometry: the sensor sees the bob (about 80 mm away) while it is
 * near the lowest point and the backstop (about 400 mm) otherwise. Every sample is labelled synthetic-fixture.
 */
export class RehearsalAdapter extends Emitter implements LabAdapter {
  private timer: ReturnType<typeof setInterval> | undefined;
  private seq = 0;
  private phase0 = 0;
  constructor(private lengthM = 0.4) { super(); }
  async connect() {
    this.phase0 = performance.now() / 1000;
    this.timer = setInterval(() => this.tick(), 100);
    this.status({ state: 'ready', detail: 'Rehearsal signal' });
  }
  private tick() {
    const t = performance.now() / 1000;
    const T = 2 * Math.PI * Math.sqrt(this.lengthM / 9.82);
    const x = 75 * Math.exp(-(t - this.phase0) / 120) * Math.cos((2 * Math.PI * (t - this.phase0)) / T);
    const inView = Math.abs(x) < 30;
    const value = inView ? 82 + Math.abs(x) * 0.4 + (Math.random() - 0.5) * 3 : 410 + (Math.random() - 0.5) * 8;
    const invalid = Math.random() < 0.008;
    this.emit([{
      stationId: 'station-rehearsal', channelId: MIN_DISTANCE, seq: this.seq++, t, clockDomain: 'host-monotonic', value: invalid ? OUT_OF_RANGE : Math.round(value),
      unit: 'mm', source: 'synthetic-fixture', quality: invalid ? ['out-of-range'] : ['ok'],
    }]);
  }
  describe() { return profile('synthetic', 'Rehearsal distance sensor', 10); }
  start() {}
  stop() {}
  close() { clearInterval(this.timer); this.sampleCbs.clear(); this.statusCbs.clear(); }
}

/** Replays a recorded NDJSON capture at its original pace (labelled physical-recorded). */
export class LocalRecordedAdapter extends Emitter implements LabAdapter {
  private timers: ReturnType<typeof setTimeout>[] = [];
  constructor(private lines: { host_t: number; seq?: number; packet: unknown }[]) { super(); }
  async connect() {
    this.status({ state: 'ready', detail: `${this.lines.length} recorded events` });
    const base = performance.now() / 1000;
    for (const line of this.lines) {
      this.timers.push(setTimeout(() => this.emit(packetToSamples(line.packet, base + line.host_t, 'physical-recorded', 'station-recorded', line.seq)), line.host_t * 1000));
    }
  }
  describe() { return profile('recorded', 'Recorded distance sensor'); }
  start() {}
  stop() {}
  close() { this.timers.forEach(clearTimeout); this.timers = []; this.sampleCbs.clear(); this.statusCbs.clear(); }
}

const RECORDED = import.meta.glob('../../../../fixtures/recorded/*.ndjson', { query: '?raw', import: 'default' });

export const SERIAL_UNSUPPORTED = 'USB needs Chrome or Edge on a computer. On this device, use a recorded file or rehearsal.';
const MAX_RECORDING_BYTES = 20 * 1024 * 1024;

/** Bundled real captures, by file name. */
export function bundledCaptures(): string[] {
  return Object.keys(RECORDED).map((k) => k.split('/').at(-1)!);
}
export async function bundledCapture(name: string): Promise<string | undefined> {
  const key = Object.keys(RECORDED).find((k) => k.endsWith(`/${name}`));
  return key ? ((await RECORDED[key]!()) as string) : undefined;
}

/**
 * The synthetic signal for a rehearsal. Pendulum lessons use the runtime's pendulum-pass spec (two dips per
 * period through the sensor's view). A still card reads its ruler distance plus a small, distance-dependent
 * scatter and fixed offset: a practice signal, not a description of the real sensor.
 */
export function rehearsalSpec(opts: ConnectOptions): Record<string, unknown> {
  const lengthM = opts.lengthM && opts.lengthM > 0 ? opts.lengthM : 0.4;
  if (opts.pendulum) return { kind: 'pendulum-pass', lengthM, g: 9.82, noiseMm: 2, rateHz: 10, seed: Math.floor(Math.random() * 1e9) };
  if (opts.staticTargetMm !== undefined && opts.staticTargetMm > 0) {
    const d = opts.staticTargetMm;
    return { kind: 'linear', startMm: d + 6, endMm: d + 6, speedMmPerS: 0, noiseMm: 1 + d * 0.004, rateHz: 2, seed: Math.floor(Math.random() * 1e9) };
  }
  return { kind: 'oscillation', centerMm: 300, amplitudeMm: 80, periodS: 2, noiseMm: 2, rateHz: 10 };
}

export function webSerialAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

/** Build the adapter for a connect choice. Runtime adapters are used whenever they exist. */
const VIRTUAL = import.meta.glob(['../virtual/*.ts', '../virtual/*.tsx', '!../virtual/*.test.*', '!../virtual/*Page.tsx']);

/** Find a named export in a sibling folder that may not exist yet (index first, then a file of that name). */
export async function findExport<T>(mods: Record<string, () => Promise<unknown>>, name: string): Promise<T | undefined> {
  const keys = Object.keys(mods).sort((a, b) => rank(a, name) - rank(b, name));
  for (const k of keys) {
    try { const m = (await mods[k]!()) as Record<string, unknown>; if (m[name]) return m[name] as T; } catch { /* still being written */ }
  }
  return undefined;
}
const rank = (k: string, name: string) => (/\/index\.tsx?$/.test(k) ? 0 : k.includes(`/${name}.`) ? 1 : 2);
export const sandboxAvailable = () => Object.keys(VIRTUAL).length > 0;

/** Build the adapter for a connect choice. Runtime adapters are used whenever they exist. */
export async function createAdapter(choice: ConnectChoice, opts: ConnectOptions = {}): Promise<{ adapter: LabAdapter; fromRuntime: boolean }> {
  const R = runtime();
  const ctor = (name: string) => (typeof R[name] === 'function' ? (R[name] as new (...a: unknown[]) => LabAdapter) : undefined);
  switch (choice) {
    case 'rehearsal': {
      const lengthM = opts.lengthM && opts.lengthM > 0 ? opts.lengthM : 0.4;
      const Synth = ctor('SyntheticAdapter');
      if (Synth) return { adapter: new Synth(rehearsalSpec(opts), { label: 'Rehearsal station' }), fromRuntime: true };
      return { adapter: new RehearsalAdapter(lengthM), fromRuntime: false };
    }
    case 'sandbox': {
      const Virtual = await findExport<new (...a: unknown[]) => LabAdapter>(VIRTUAL, 'VirtualStationAdapter');
      if (!Virtual) throw new Error('The sandbox station is not available in this build yet.');
      return { adapter: new Virtual({ manifest: opts.manifest, lengthM: opts.lengthM }), fromRuntime: true };
    }
    case 'bridge': {
      const Bridge = ctor('BridgeAdapter');
      if (!Bridge) throw new Error('The local bridge connection is not available in this build yet.');
      // The bridge adapter only accepts samples carrying the source it was built with, so read the label
      // the bridge actually sends (e.g. synthetic-fixture under --simulate) instead of assuming live data.
      const source = await probeBridgeSource(BRIDGE_URL);
      return { adapter: new Bridge(BRIDGE_URL, source ? { source } : {}), fromRuntime: true };
    }
    case 'serial': {
      if (!webSerialAvailable()) throw new Error(SERIAL_UNSUPPORTED);
      const Serial = ctor('WebSerialAdapter');
      if (!Serial) throw new Error('USB serial is not available in this build yet.');
      return { adapter: new Serial(), fromRuntime: true };
    }
    case 'recorded': {
      let text = opts.recordedText;
      if (text === undefined) {
        const loader = Object.values(RECORDED)[0];
        if (!loader) throw new Error('No recorded capture is bundled.');
        text = (await loader()) as string;
      }
      if (text.length > MAX_RECORDING_BYTES) throw new Error('This file is too large to replay here (limit 20 MB).');
      if (!text.trim()) throw new Error('This file is empty.');
      const Rec = ctor('RecordedAdapter');
      if (Rec) return { adapter: new Rec(text, opts.recordedName ? { label: opts.recordedName } : {}), fromRuntime: true };
      let lines: { host_t: number; seq?: number; packet: unknown }[];
      try { lines = text.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as { host_t: number; seq?: number; packet: unknown }); }
      catch { throw new Error('This file is not a recorded capture (one JSON object per line).'); }
      return { adapter: new LocalRecordedAdapter(lines), fromRuntime: false };
    }
  }
}
