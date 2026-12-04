import { Sample as SampleSchema, type Sample, type StationProfile } from '@together/protocol';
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

interface Frame {
  t: number;
  samples: Sample[];
}

/**
 * Replays an NDJSON recording with its original timing. Accepted lines:
 * `{"host_t": s, "seq": n, "packet": {...wire packet...}}` (capture of the local feed) or a full
 * normalized Sample. Untimed bare packets cannot be replayed honestly and are counted, not guessed.
 * Every sample is labelled `physical-recorded`.
 */
export class RecordedAdapter extends BaseAdapter {
  readonly kind = 'recorded' as const;
  readonly source = 'physical-recorded' as const;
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
    this.profile = opts.profile ?? buildProfile({ stationId: this.stationId, label: opts.label ?? 'Recording', transport: 'recorded' });

    type Timed = { t: number; seq?: number; packet?: unknown; sample?: Sample };
    const timed: Timed[] = [];
    for (const line of ndjson.split(/\r?\n/)) {
      const obj = parseLine(line, this.stats);
      if (!obj) continue;
      if (typeof obj.host_t === 'number' && 'packet' in obj) {
        timed.push({ t: obj.host_t, packet: obj.packet, ...(typeof obj.seq === 'number' ? { seq: obj.seq } : {}) });
      } else if ('channelId' in obj) {
        const r = SampleSchema.safeParse(obj);
        if (r.success) timed.push({ t: r.data.t, sample: { ...r.data, source: this.source } });
        else this.stats.malformed++;
      } else if (obj.type !== undefined) this.untimed++;
      else this.stats.malformed++;
    }
    let start = 0;
    if (opts.dropBacklog !== false && timed.length > 1 && timed[1]!.t === timed[0]!.t) {
      while (start < timed.length && timed[start]!.t === timed[0]!.t) start++;
      this.backlogDropped = start;
    }
    for (const row of timed.slice(start)) {
      const samples = row.sample
        ? [row.sample]
        : normalizeAtechPacket(row.packet, {
            stationId: this.stationId, source: this.source, t: row.t, clockDomain: 'host-monotonic',
            ...(row.seq !== undefined ? { seq: row.seq } : {}), mapping, stats: this.stats, log: this.log,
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
