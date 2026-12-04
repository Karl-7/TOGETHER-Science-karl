import type { CompileReport, ExperimentManifest, QualityFlag, RunRecord, Sample, SourceKind, StationProfile, Trial } from '@together/protocol';
import type { Adapter } from './adapters/base';
import type { StationStatus } from './station';
import type { RunStore } from './store';

export type Annotation = RunRecord['annotations'][number];
export type ManualEntry = Trial['manual'][string];

export interface ChannelQuality {
  samples: number;
  usable: number;
  invalid: number;
  duplicates: number;
  clockRegressions: number;
  gaps: number;
  observedRateHz?: number;
}

export interface QualitySummary {
  samples: number;
  gaps: number;
  invalid: number;
  duplicates: number;
  clockRegressions: number;
  observedRateHz?: number;
  channels: Record<string, ChannelQuality>;
}

export interface RunManagerOptions {
  store?: RunStore;
  /** Samples kept per channel for live rendering (default 2000). All samples are retained separately. */
  liveBufferSize?: number;
  /** Wall clock for ISO timestamps. */
  clock?: () => Date;
  id?: () => string;
}

export interface CreateRunInput {
  manifest: ExperimentManifest;
  report: CompileReport;
  station: StationProfile;
  source: SourceKind;
  analysisVersion?: string;
}

interface ChannelTrack {
  lastT?: number;
  lastDomain?: Sample['clockDomain'];
  /** Seen sequence keys: seq, or seq@t for device frames (a restarted board reuses frame numbers). */
  seqs: Set<string>;
  firstT?: number;
  tailT?: number;
  usableCount: number;
  q: ChannelQuality;
  expectedIntervalS?: number;
}

const BAD: QualityFlag[] = ['invalid', 'out-of-range', 'duplicate', 'clock-regression', 'stale'];

let counter = 0;
const defaultId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `id-${Date.now().toString(36)}-${(counter++).toString(36)}`;

function withFlag(q: QualityFlag[], flag: QualityFlag): QualityFlag[] {
  if (q.includes(flag)) return q;
  return [...q.filter((x) => x !== 'ok'), flag];
}

/** Bounded ring buffer of samples for rendering. */
class Ring {
  private buf: Sample[] = [];
  private head = 0;
  constructor(private readonly size: number) {}
  push(s: Sample): void {
    if (this.buf.length < this.size) this.buf.push(s);
    else {
      this.buf[this.head] = s;
      this.head = (this.head + 1) % this.size;
    }
  }
  toArray(): Sample[] {
    return this.head === 0 ? this.buf.slice() : [...this.buf.slice(this.head), ...this.buf.slice(0, this.head)];
  }
}

/**
 * Owns one run at a time. Samples are append-only: flags are added on ingest (sequence, duplicate,
 * clock regression, gap after an interruption) and never removed; nothing is interpolated.
 */
export class RunManager {
  private run: RunRecord | undefined;
  private all: Sample[] = [];
  private live = new Map<string, Ring>();
  private tracks = new Map<string, ChannelTrack>();
  private lastStationSeq = new Map<string, number>();
  private current: Trial | undefined;
  private stationDown = false;
  private stationUp = false;
  private gapNext = false;
  private persisted = 0;
  private saveChain: Promise<void> = Promise.resolve();
  private listeners = new Set<() => void>();
  /** Last persistence failure, if any (the in-memory run is unaffected). */
  lastSaveError: unknown;
  private readonly liveSize: number;
  private readonly clock: () => Date;
  private readonly id: () => string;
  private manifest: ExperimentManifest | undefined;
  private profile: StationProfile | undefined;

  constructor(private readonly opts: RunManagerOptions = {}) {
    this.liveSize = opts.liveBufferSize ?? 2000;
    this.clock = opts.clock ?? (() => new Date());
    this.id = opts.id ?? defaultId;
  }

  private iso(): string {
    return this.clock().toISOString();
  }

  get record(): RunRecord | undefined {
    return this.run;
  }

  get activeTrial(): Trial | undefined {
    return this.current;
  }

  get experiment(): ExperimentManifest | undefined {
    return this.manifest;
  }

  /** Subscribe to any change (samples, trials, annotations). */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private changed(): void {
    for (const cb of this.listeners) cb();
  }

  createRun(input: CreateRunInput): RunRecord {
    const { manifest, report, station, source } = input;
    this.manifest = manifest;
    this.profile = station;
    this.all = [];
    this.live.clear();
    this.tracks.clear();
    this.lastStationSeq.clear();
    this.current = undefined;
    this.gapNext = false;
    this.persisted = 0;
    this.run = {
      runId: this.id(),
      experiment: { id: manifest.id, version: manifest.version, manifestHash: report.manifestHash },
      station: { stationId: station.stationId, configurationHash: station.configurationHash, boardId: station.boardId, firmware: `${station.firmware.name}@${station.firmware.version}` },
      source,
      createdAt: this.iso(),
      calibrations: [...station.calibrations],
      trials: [],
      analysisVersion: input.analysisVersion ?? report.compilerVersion,
      derived: {},
      annotations: [],
      revisions: [],
      state: 'recording',
    };
    this.save();
    this.changed();
    return this.run;
  }

  private requireRun(): RunRecord {
    if (!this.run) throw new Error('No run. Call createRun first.');
    return this.run;
  }

  /** Wire an adapter: its samples are ingested and a lost link interrupts the active trial. */
  attach(adapter: Adapter): () => void {
    if (this.run && adapter.source !== this.run.source) {
      throw new Error(`Adapter source ${adapter.source} does not match run source ${this.run.source}.`);
    }
    const offS = adapter.onSamples((s) => this.ingest(s));
    const offT = adapter.onStatus((st) => this.onStationStatus(st));
    return () => {
      offS();
      offT();
    };
  }

  onStationStatus(st: StationStatus): void {
    const down = st.state === 'interrupted' || st.state === 'disconnected' || st.state === 'recovering';
    const up = st.state === 'ready' || st.state === 'recording';
    if (down && this.stationUp && this.run) {
      // Only a link that was up can be lost; attaching before connecting is not an interruption.
      this.stationUp = false;
      this.stationDown = true;
      this.gapNext = true;
      if (this.current) this.interruptTrial(st.detail ?? `Station ${st.state}`);
      if (this.run.state === 'recording') this.run.state = 'interrupted';
      this.save();
      this.changed();
    } else if (up && !this.stationUp) {
      this.stationUp = true;
      if (this.stationDown) {
        this.stationDown = false;
        if (this.run?.state === 'interrupted') this.run.state = 'recording';
        this.changed();
      }
    }
  }

  startTrial(input: { conditions?: Record<string, number>; manual?: Record<string, ManualEntry>; prediction?: unknown } = {}): Trial {
    const run = this.requireRun();
    if (this.current) throw new Error(`Trial ${this.current.index} is still recording.`);
    if (run.state === 'completed') throw new Error('Run is completed.');
    if (this.stationDown) throw new Error('Station is not connected.');
    const trial: Trial = {
      id: this.id(),
      index: run.trials.length + 1,
      conditions: { ...(input.conditions ?? {}) },
      manual: { ...(input.manual ?? {}) },
      ...(input.prediction !== undefined ? { prediction: input.prediction } : {}),
      startedAt: this.iso(),
      state: 'recording',
      sampleRange: [this.all.length, this.all.length],
    };
    run.trials.push(trial);
    run.state = 'recording';
    this.current = trial;
    this.save();
    this.changed();
    return trial;
  }

  stopTrial(manual: Record<string, ManualEntry> = {}): Trial {
    const trial = this.current;
    if (!trial) throw new Error('No trial is recording.');
    trial.manual = { ...trial.manual, ...manual };
    trial.endedAt = this.iso();
    trial.state = 'completed';
    trial.sampleRange = [trial.sampleRange![0], this.all.length];
    this.current = undefined;
    this.save();
    this.changed();
    return trial;
  }

  private interruptTrial(detail: string): void {
    const trial = this.current!;
    trial.endedAt = this.iso();
    trial.state = 'interrupted';
    trial.sampleRange = [trial.sampleRange![0], this.all.length];
    this.current = undefined;
    this.requireRun().revisions.push({ at: this.iso(), note: `Trial ${trial.index} interrupted: ${detail}. Samples kept; no gap filling.` });
  }

  /** Exclude a finished trial from analysis. The trial and its samples stay; a revision records why. */
  excludeTrial(trialId: string, reason: string): void {
    const run = this.requireRun();
    const trial = run.trials.find((t) => t.id === trialId);
    if (!trial) throw new Error(`Unknown trial ${trialId}.`);
    if (trial.state === 'recording') throw new Error('Stop the trial before excluding it.');
    run.revisions.push({ at: this.iso(), note: `Trial ${trial.index} excluded (was ${trial.state}): ${reason}` });
    trial.state = 'excluded';
    trial.exclusionReason = reason;
    this.save();
    this.changed();
  }

  annotate(input: { author: string; text: string; anchor?: Annotation['anchor'] }): Annotation {
    const run = this.requireRun();
    const a: Annotation = { id: this.id(), author: input.author, createdAt: this.iso(), anchor: { ...(input.anchor ?? {}) }, text: input.text };
    run.annotations.push(a);
    this.save();
    this.changed();
    return a;
  }

  /** Append a revision note. Revisions are the only way to record a change of mind about recorded data. */
  revise(note: string): void {
    this.requireRun().revisions.push({ at: this.iso(), note });
    this.save();
    this.changed();
  }

  /** Store analysis results (recomputable from raw samples). Each update appends a revision. */
  setDerived(derived: Record<string, unknown>, note = 'Analysis recomputed'): void {
    const run = this.requireRun();
    run.derived = { ...derived };
    run.revisions.push({ at: this.iso(), note });
    this.save();
    this.changed();
  }

  private track(s: Sample): ChannelTrack {
    const key = `${s.stationId}\u0000${s.channelId}`;
    let tr = this.tracks.get(key);
    if (!tr) {
      const cap = this.profile?.channels.find((c) => c.id === s.channelId);
      tr = {
        seqs: new Set(), usableCount: 0,
        q: { samples: 0, usable: 0, invalid: 0, duplicates: 0, clockRegressions: 0, gaps: 0 },
        ...(cap?.rateHz ? { expectedIntervalS: 1 / cap.rateHz } : {}),
      };
      this.tracks.set(key, tr);
    }
    return tr;
  }

  /** Append samples. Returns the stored (flagged) copies. Input objects are never mutated. */
  ingest(samples: Sample[]): Sample[] {
    const run = this.requireRun();
    if (run.state === 'completed') return [];
    const stored: Sample[] = [];
    for (const input of samples) {
      if (input.source !== run.source) throw new Error(`Sample source ${input.source} does not match run source ${run.source}.`);
      let quality = [...(input.quality ?? ['ok'])];
      const tr = this.track(input);
      if (input.seq !== undefined) {
        const key = input.clockDomain === 'device-monotonic' ? `${input.seq}@${input.t}` : String(input.seq);
        if (tr.seqs.has(key)) quality = withFlag(quality, 'duplicate');
        else {
          tr.seqs.add(key);
          // Frames/sequence are shared by a station's channels: skipped numbers or a restarted counter mean a gap.
          const last = this.lastStationSeq.get(input.stationId);
          if (last !== undefined && (input.seq > last + 1 || input.seq < last)) quality = withFlag(quality, 'gap-before');
          this.lastStationSeq.set(input.stationId, input.seq);
        }
      }
      if (tr.lastT !== undefined && tr.lastDomain === input.clockDomain && input.t < tr.lastT) quality = withFlag(quality, 'clock-regression');
      if (!quality.includes('duplicate')) {
        if (!quality.includes('clock-regression') && tr.lastT !== undefined && tr.expectedIntervalS && input.t - tr.lastT > 3 * tr.expectedIntervalS && tr.lastDomain === input.clockDomain) {
          quality = withFlag(quality, 'gap-before');
        }
        // A regression starts a new time baseline (e.g. a board restart), so later samples are not all flagged.
        tr.lastT = input.t;
        tr.lastDomain = input.clockDomain;
      }
      if (this.gapNext) {
        quality = withFlag(quality, 'gap-before');
        this.gapNext = false;
      }
      const s: Sample = { ...input, runId: run.runId, quality };
      // quality bookkeeping
      tr.q.samples++;
      if (quality.includes('duplicate')) tr.q.duplicates++;
      if (quality.includes('clock-regression')) tr.q.clockRegressions++;
      if (quality.includes('gap-before')) tr.q.gaps++;
      if (quality.includes('invalid') || quality.includes('out-of-range')) tr.q.invalid++;
      if (!quality.some((q) => BAD.includes(q))) {
        tr.q.usable++;
        tr.firstT ??= s.t;
        tr.tailT = s.t;
      }
      this.all.push(s);
      let ring = this.live.get(s.channelId);
      if (!ring) this.live.set(s.channelId, (ring = new Ring(this.liveSize)));
      ring.push(s);
      stored.push(s);
    }
    if (this.current) this.current.sampleRange = [this.current.sampleRange![0], this.all.length];
    if (stored.length) {
      this.saveSamples();
      this.changed();
    }
    return stored;
  }

  /** Bounded recent samples for rendering. */
  liveBuffer(channelId: string): Sample[] {
    return this.live.get(channelId)?.toArray() ?? [];
  }

  /** Every retained sample, in arrival order. */
  samples(): readonly Sample[] {
    return this.all;
  }

  trialSamples(trialId: string): Sample[] {
    const t = this.run?.trials.find((x) => x.id === trialId);
    if (!t?.sampleRange) return [];
    return this.all.slice(t.sampleRange[0], t.sampleRange[1]);
  }

  quality(): QualitySummary {
    const channels: Record<string, ChannelQuality> = {};
    const sum = { samples: 0, gaps: 0, invalid: 0, duplicates: 0, clockRegressions: 0 };
    let primary: ChannelQuality | undefined;
    for (const [key, tr] of this.tracks) {
      const channelId = key.split('\u0000')[1]!;
      const span = tr.firstT !== undefined && tr.tailT !== undefined ? tr.tailT - tr.firstT : 0;
      const q: ChannelQuality = { ...tr.q, ...(span > 0 && tr.q.usable > 1 ? { observedRateHz: (tr.q.usable - 1) / span } : {}) };
      channels[channelId] = q;
      sum.samples += q.samples;
      sum.gaps += q.gaps;
      sum.invalid += q.invalid;
      sum.duplicates += q.duplicates;
      sum.clockRegressions += q.clockRegressions;
      if (!primary || q.samples > primary.samples) primary = q;
    }
    return { ...sum, ...(primary?.observedRateHz !== undefined ? { observedRateHz: primary.observedRateHz } : {}), channels };
  }

  /** Close the run. An active trial is completed first. */
  finish(): RunRecord {
    const run = this.requireRun();
    if (this.current) this.stopTrial();
    const q = this.quality();
    run.quality = { samples: q.samples, gaps: q.gaps, invalid: q.invalid, ...(q.observedRateHz !== undefined ? { observedRateHz: q.observedRateHz } : {}) };
    run.state = 'completed';
    this.save();
    this.changed();
    return run;
  }

  /** Resolves when everything ingested so far has been written to the store. */
  flush(): Promise<void> {
    return this.saveChain;
  }

  private save(): void {
    const store = this.opts.store;
    const run = this.run;
    if (!store || !run) return;
    const snapshot = structuredClone(run);
    this.saveChain = this.saveChain.then(() => store.putRun(snapshot)).catch((e: unknown) => { this.lastSaveError = e; });
  }

  private saveSamples(): void {
    const store = this.opts.store;
    const run = this.run;
    if (!store || !run) return;
    const from = this.persisted;
    const batch = this.all.slice(from);
    this.persisted = this.all.length;
    this.saveChain = this.saveChain.then(() => store.appendSamples(run.runId, from, batch)).catch((e: unknown) => { this.lastSaveError = e; });
  }
}
