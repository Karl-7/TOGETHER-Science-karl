import type { Sample } from '@together/protocol';

/** A kit channel counts as present only if a real sample arrived this recently. */
export const FRESH_MS = 2000;

interface Entry {
  value: number;
  /** Host time (ms) of the latest sample. */
  at: number;
  /** False for out-of-range / invalid readings (the value is then not meaningful). */
  valid: boolean;
  /** First value seen on this connection (knob baseline). */
  first: number;
}

/**
 * Latest real sample per channel. Pure data: the connection code feeds it, the hooks read it.
 * Only live physical samples are accepted; rehearsal/synthetic and recorded samples are counted but ignored.
 */
export class KitHub {
  private entries = new Map<string, Entry>();
  private lastAny = -Infinity;
  private lastShake = -Infinity;
  private listeners = new Set<() => void>();
  private sampleListeners = new Set<(samples: readonly Sample[]) => void>();
  /** Samples ignored because they were synthetic or recorded. */
  ignored = 0;

  ingest(samples: readonly Sample[], now: number): void {
    let any = false;
    if (this.sampleListeners.size) {
      const live = samples.filter((s) => s.source === 'physical-live');
      if (live.length) this.sampleListeners.forEach((l) => l(live));
    }
    for (const s of samples) {
      if (s.source !== 'physical-live') { this.ignored += 1; continue; }
      if (typeof s.value !== 'number' || Number.isNaN(s.value)) continue;
      const bad = s.quality.includes('out-of-range') || s.quality.includes('invalid') || s.quality.includes('saturated');
      const prev = this.entries.get(s.channelId);
      this.entries.set(s.channelId, { value: s.value, at: now, valid: !bad, first: prev?.first ?? s.value });
      if (s.channelId === 'imu.shake' && s.value > 0) this.lastShake = now;
      any = true;
    }
    if (any) {
      this.lastAny = now;
      this.listeners.forEach((l) => l());
    }
  }

  get(channel: string): Entry | undefined {
    return this.entries.get(channel);
  }

  /** The channel delivered a real sample within the window. */
  fresh(channel: string, now: number, windowMs = FRESH_MS): boolean {
    const e = this.entries.get(channel);
    return !!e && now - e.at <= windowMs;
  }

  /** Any channel delivered a real sample within the window (the link is alive). */
  anyFresh(now: number, windowMs = FRESH_MS): boolean {
    return now - this.lastAny <= windowMs;
  }

  /** Any channel of a module (id prefix such as "imu.") delivered a real sample within the window. */
  freshPrefix(prefix: string, now: number, windowMs = FRESH_MS): boolean {
    for (const [id, e] of this.entries) if (id.startsWith(prefix) && now - e.at <= windowMs) return true;
    return false;
  }

  /** Event channels (button, knob) only send on a change: seen this connection and the link still alive. */
  sticky(channel: string, now: number): boolean {
    return this.entries.has(channel) && this.anyFresh(now);
  }

  shakeAgeMs(now: number): number {
    return now - this.lastShake;
  }

  lastSampleAt(): number | undefined {
    return Number.isFinite(this.lastAny) ? this.lastAny : undefined;
  }

  /** Forget everything (a new connection starts a new baseline). */
  reset(): void {
    this.entries.clear();
    this.lastAny = -Infinity;
    this.lastShake = -Infinity;
    this.listeners.forEach((l) => l());
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }

  /**
   * Every live physical sample batch as it arrives, any value shape (vectors, grids), in arrival order.
   * For consumers that must see each sample (press counters, device clocks), not only the latest number.
   */
  subscribeSamples(cb: (samples: readonly Sample[]) => void): () => void {
    this.sampleListeners.add(cb);
    return () => { this.sampleListeners.delete(cb); };
  }
}

export const kitHub = new KitHub();
