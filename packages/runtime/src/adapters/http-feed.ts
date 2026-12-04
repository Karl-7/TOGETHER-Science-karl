import type { Sample, StationProfile } from '@together/protocol';
import { normalizeAtechPacket } from '../normalize';
import { buildKeyMapping, type KeyMapping } from '../registry';
import { BaseAdapter, buildProfile, type BaseOptions } from './base';

export interface HttpFeedOptions extends BaseOptions {
  /** Poll period in ms (default 40). Samples in one response share a receive time. */
  pollMs?: number;
  /** Consecutive failed polls before the link counts as lost (default 3). */
  failuresBeforeLost?: number;
  requestTimeoutMs?: number;
  fetch?: typeof fetch;
  mapping?: KeyMapping;
  profile?: StationProfile;
}

interface FeedResponse {
  state?: string;
  events?: Array<[number, unknown]>;
}

/**
 * Generic development adapter for an HTTP polling feed of wire packets
 * (`GET <url>?after=<seq>` -> `{state, events: [[seq, packet], ...]}`). The product's live paths are
 * BridgeAdapter and WebSerialAdapter.
 * The first response after connecting or recovering is the feed's history buffer, whose readings have
 * no trustworthy time, so it only sets the cursor. Timestamps are host-monotonic receive times.
 */
export class HttpFeedAdapter extends BaseAdapter {
  readonly kind = 'http-feed' as const;
  readonly source = 'physical-live' as const;
  private readonly pollMs: number;
  private readonly failuresBeforeLost: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly mapping: KeyMapping;
  private readonly profile: StationProfile;
  private cursor = 0;
  private primed = false;
  private failures = 0;
  private gapPending = false;
  private t0 = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private inflight: AbortController | undefined;
  /** Last `state` text reported by the feed (e.g. "COM4 open"). */
  feedState = '';

  constructor(readonly url: string, opts: HttpFeedOptions = {}) {
    super({ expectedIntervalMs: 1000, ...opts });
    this.pollMs = opts.pollMs ?? 40;
    this.failuresBeforeLost = opts.failuresBeforeLost ?? 3;
    this.timeoutMs = opts.requestTimeoutMs ?? 2000;
    this.fetchImpl = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    this.mapping = opts.mapping ?? buildKeyMapping();
    this.profile = opts.profile ?? buildProfile({ stationId: this.stationId, label: 'HTTP feed (development)', transport: 'bridge-ws' });
  }

  describe(): StationProfile {
    return this.profile;
  }

  async connect(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.t0 = this.now();
    this.primed = false;
    this.transition('connect', 'Contacting feed');
    await this.poll();
    if (this.failures > 0) this.log('warn', `Feed at ${this.url} did not answer; retrying.`);
  }

  async close(): Promise<void> {
    this.running = false;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.inflight?.abort();
    this.transition('close');
  }

  /** One poll cycle; schedules the next while running. Exposed for tests. */
  async poll(): Promise<void> {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    try {
      const data = await this.request();
      this.onResponse(data);
    } catch (err) {
      this.onFailure(err);
    } finally {
      if (this.running) this.timer = setTimeout(() => void this.poll(), this.pollMs);
    }
  }

  private async request(): Promise<FeedResponse> {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    this.inflight = ctrl;
    const to = ctrl ? setTimeout(() => ctrl.abort(), this.timeoutMs) : undefined;
    try {
      const sep = this.url.includes('?') ? '&' : '?';
      const res = await this.fetchImpl(`${this.url}${sep}after=${this.cursor}`, { cache: 'no-store', ...(ctrl ? { signal: ctrl.signal } : {}) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as FeedResponse;
    } finally {
      if (to !== undefined) clearTimeout(to);
      this.inflight = undefined;
    }
  }

  private onFailure(err: unknown): void {
    if (!this.running) return;
    this.failures++;
    if (this.failures === this.failuresBeforeLost) {
      this.primed = false;
      this.gapPending = true;
      this.transition('link-lost', `Feed unavailable (${err instanceof Error ? err.message : String(err)})`);
      this.transition('retry', 'Reconnecting to feed');
    }
  }

  private onResponse(data: FeedResponse): void {
    if (!this.running) return;
    const recovered = this.failures >= this.failuresBeforeLost;
    this.failures = 0;
    this.feedState = typeof data.state === 'string' ? data.state : '';
    const boardDown = /unavailable|invalid|disconnect/i.test(this.feedState);
    if (recovered) this.transition('link-up', this.feedState || 'Feed back');
    if (boardDown) {
      this.gapPending = true;
      if (this.transition('link-lost', this.feedState)) this.transition('retry', this.feedState);
    }

    const events = Array.isArray(data.events) ? data.events.filter((e) => Array.isArray(e) && typeof e[0] === 'number') : [];
    const maxSeq = events.reduce((m, e) => Math.max(m, e[0]), 0);
    // The feed only returns seq > after, unless it restarted (then it sends its whole new history).
    // An overlapping response that still contains our cursor is treated as a repeat and deduped.
    const minSeq = events.reduce((m, e) => Math.min(m, e[0]), Infinity);
    const restarted = this.primed && minSeq <= this.cursor && !events.some((e) => e[0] === this.cursor);

    if (!this.primed || restarted) {
      // History buffer: readings of unknown time. Set the cursor, emit nothing.
      if (restarted && this.primed) this.gapPending = true;
      this.cursor = restarted ? maxSeq : Math.max(this.cursor, maxSeq);
      this.primed = true;
      return;
    }

    const fresh = events.filter((e) => e[0] > this.cursor).sort((a, b) => a[0] - b[0]);
    if (!fresh.length) return;
    if (fresh[0]![0] > this.cursor + 1 && this.cursor > 0) this.gapPending = true; // feed buffer overflowed
    this.cursor = fresh[fresh.length - 1]![0];

    const t = (this.now() - this.t0) / 1000;
    const hostReceivedAt = Date.now();
    const out: Sample[] = [];
    for (const [seq, packet] of fresh) {
      const samples = normalizeAtechPacket(packet, {
        stationId: this.stationId, source: this.source, t, clockDomain: 'host-monotonic', hostReceivedAt, seq,
        mapping: this.mapping, stats: this.stats, log: this.log, deviceClock: this.deviceClock,
      });
      for (const s of samples) {
        if (this.gapPending) {
          s.quality = [...s.quality.filter((q) => q !== 'ok'), 'gap-before'];
          this.gapPending = false;
        }
        out.push(s);
      }
    }
    if (out.length && !boardDown) {
      if (this.machine.state === 'disconnected' || this.machine.state === 'interrupted') this.transition('link-up', this.feedState || undefined);
      const st = this.machine.state;
      if (st === 'connected-unverified' || st === 'recovering') this.transition('verified', this.feedState || undefined);
    }
    this.emit(out);
  }
}
