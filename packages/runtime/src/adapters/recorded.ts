import { SOURCE_LABEL, Sample as SampleSchema, type Sample, type SourceKind, type StationProfile } from '@together/protocol';
import { normalizeAtechPacket, parseLine } from '../normalize';
import { buildKeyMapping, type KeyMapping } from '../registry';
import { BaseAdapter, buildProfile, type BaseOptions } from './base';

export interface RecordedOptions extends BaseOptions {
  /** Playback speed multiplier (default 1 = original timing). */
  speed?: number;
  /**
   * Drop the leading block of lines that share the first timestamp (default true). A capture of the
   * local feed starts with the feed's history buffer, whose readings were all stamped at the moment of
   * capture rather than when they were measured.
   */
  dropBacklog?: boolean;
  mapping?: KeyMapping;
  profile?: StationProfile;
  label?: string;
}

/** Metadata from a `fixture-header` packet (first line of generated rehearsal files). */
export interface FixtureHeader {
  source: SourceKind;
  label?: string;
  generator?: string;
  channel?: string;
  model?: string;
  params?: Record<string, unknown>;
  /** Values the generator used, for checking analysis against ground truth. */
  truth?: Record<string, unknown>;
  timing?: string;
  [key: string]: unknown;
}

function readHeader(obj: Record<string, unknown>): FixtureHeader | undefined {
  const packet = (obj.packet ?? obj) as { type?: unknown; payload?: unknown };
  if (packet?.type !== 'fixture-header') return undefined;
  const payload = (packet.payload && typeof packet.payload === 'object' ? packet.payload : {}) as Record<string, unknown>;
  // A generated fixture is rehearsal data unless it explicitly says it is a physical recording.
  const source: SourceKind = payload.source === 'physical-recorded' ? 'physical-recorded' : 'synthetic-fixture';
  return { ...payload, source } as FixtureHeader;
}

interface Frame {
  t: number;
  samples: Sample[];
}

/**
 * Replays an NDJSON recording with its original timing. Accepted lines:
 * `{"host_t": s, "seq": n, "packet": {...wire packet...}}` (capture of the local feed) or a full
 * normalized Sample. Untimed bare packets cannot be replayed honestly and are counted, not guessed.
 * Samples are labelled `physical-recorded`, or `synthetic-fixture` when the file starts with a
 * synthetic `fixture-header` (its metadata is on `fixture`).
 */
export class RecordedAdapter extends BaseAdapter {
  readonly kind = 'recorded' as const;
  readonly source: SourceKind;
  /** Header of a generated fixture file, if present. */
  readonly fixture: FixtureHeader | undefined;
  private readonly frames: Frame[] = [];
  private readonly profile: StationProfile;
  private readonly speed: number;
  private cursor = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private playStartHost = 0;
  private playStartT = 0;
  /** Lines dropped as the capture's history buffer. */
  backlogDropped = 0;
  /** Bare packets without a timestamp. */
  untimed = 0;

  constructor(ndjson: string, opts: RecordedOptions = {}) {
    super(opts);
    this.speed = opts.speed && opts.speed > 0 ? opts.speed : 1;
    const mapping = opts.mapping ?? buildKeyMapping();
    const lines = ndjson.split(/\r?\n/);
    let fixture: FixtureHeader | undefined;
    const firstIdx = lines.findIndex((l) => l.trim().length > 0);
    if (firstIdx >= 0) {
      const first = parseLine(lines[firstIdx]!);
      fixture = first ? readHeader(first) : undefined;
      if (fixture) {
        lines.splice(firstIdx, 1);
        this.stats.lines++;
        this.stats.ignored++;
      }
    }
    this.fixture = fixture;

    type Timed = { t: number; seq?: number; packet?: unknown; sample?: Sample };
    const timed: Timed[] = [];
    for (const line of lines) {
      const obj = parseLine(line, this.stats);
      if (!obj) continue;
      if (typeof obj.host_t === 'number' && 'packet' in obj) {
        timed.push({ t: obj.host_t, packet: obj.packet, ...(typeof obj.seq === 'number' ? { seq: obj.seq } : {}) });
      } else if ('channelId' in obj) {
        const r = SampleSchema.safeParse(obj);
        if (r.success) timed.push({ t: r.data.t, sample: r.data }); // keeps its own source label
        else this.stats.malformed++;
      } else if (readHeader(obj)) this.stats.ignored++;
      else if (obj.type !== undefined) this.untimed++;
      else this.stats.malformed++;
    }

    // Station source: never weaker than any label in the file. Synthetic anywhere makes it a rehearsal.
    const labels = new Set<SourceKind>(timed.flatMap((r) => (r.sample ? [r.sample.source] : [])));
    if (fixture) labels.add(fixture.source);
    const firstSample = timed.find((r) => r.sample)?.sample;
    this.source = labels.has('synthetic-fixture') ? 'synthetic-fixture' : (fixture?.source ?? firstSample?.source ?? 'physical-recorded');
    if (labels.size > 1) this.log('warn', `Recording mixes source labels (${[...labels].join(', ')}); each sample keeps its own.`);
    const label = opts.label ?? (this.source === 'synthetic-fixture' ? 'Rehearsal: synthetic' : `Recording (${SOURCE_LABEL[this.source]})`);
    this.profile = opts.profile ?? buildProfile({ stationId: this.stationId, label, transport: 'recorded' });

    let start = 0;
    if (!fixture && opts.dropBacklog !== false && timed.length > 1 && !timed[0]!.sample && timed[1]!.t === timed[0]!.t) {
      while (start < timed.length && timed[start]!.t === timed[0]!.t) start++;
      this.backlogDropped = start;
    }
    for (const row of timed.slice(start)) {
      const samples = row.sample
        ? [row.sample]
        : normalizeAtechPacket(row.packet, {
            stationId: this.stationId, source: this.source, t: row.t, clockDomain: this.source === 'synthetic-fixture' ? 'fixture' : 'host-monotonic',
            ...(row.seq !== undefined ? { seq: row.seq } : {}), mapping, stats: this.stats, log: this.log, deviceClock: this.deviceClock,
          });
      if (!samples.length) continue;
      const last = this.frames[this.frames.length - 1];
      if (last && last.t === row.t) last.samples.push(...samples);
      else this.frames.push({ t: row.t, samples });
    }
  }

  describe(): StationProfile {
    return this.profile;
  }

  /** All replayable samples, without timing (e.g. for rehearsing analysis). */
  allSamples(): Sample[] {
    return this.frames.flatMap((f) => f.samples);
  }

  /** Recording length in seconds between first and last replayed frame. */
  get durationS(): number {
    return this.frames.length ? this.frames[this.frames.length - 1]!.t - this.frames[0]!.t : 0;
  }

  async connect(): Promise<void> {
    this.transition('connect');
    if (!this.frames.length) {
      this.publishStatus('Recording contains no replayable samples');
      return;
    }
    this.transition('verified', `${this.frames.length} frames, ${this.durationS.toFixed(1)} s`);
  }

  async start(channels: string[], runId?: string): Promise<void> {
    await super.start(channels, runId);
    this.play();
  }

  async stop(): Promise<void> {
    this.pause();
    await super.stop();
  }

  async close(): Promise<void> {
    this.pause();
    this.transition('close');
  }

  private play(): void {
    if (this.cursor >= this.frames.length) return;
    this.playStartHost = this.now();
    this.playStartT = this.frames[this.cursor]!.t;
    this.schedule();
  }

  private pause(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(): void {
    const frame = this.frames[this.cursor];
    if (!frame) {
      this.transition('end-of-data', 'End of recording');
      return;
    }
    const due = ((frame.t - this.playStartT) * 1000) / this.speed;
    const delay = Math.max(0, due - (this.now() - this.playStartHost));
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.cursor++;
      this.emit(frame.samples);
      this.schedule();
    }, delay);
  }
}
