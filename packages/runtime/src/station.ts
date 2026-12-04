import type { StationState } from '@together/protocol';

/** Status emitted by every adapter. `stale` is set when samples stop arriving while connected. */
export interface StationStatus {
  state: StationState;
  detail?: string;
  stale: boolean;
  /** Host-monotonic milliseconds. */
  at: number;
}

export type StationEvent =
  | 'connect'
  | 'permission-needed'
  | 'link-up'
  | 'verified'
  | 'mismatch'
  | 'calibration-needed'
  | 'start'
  | 'stop'
  | 'link-lost'
  | 'retry'
  | 'end-of-data'
  | 'close';

const RECOVERABLE: StationState[] = ['interrupted', 'recovering'];

/**
 * Allowed transitions. Anything not listed is rejected (returns false) so that a late or out-of-order
 * transport event can never move a station into a state it cannot be in.
 */
const TABLE: Record<StationEvent, Partial<Record<StationState, StationState>> & { '*'?: StationState }> = {
  connect: { disconnected: 'connected-unverified', 'permission-required': 'connected-unverified', completed: 'connected-unverified' },
  'permission-needed': { disconnected: 'permission-required', 'connected-unverified': 'permission-required' },
  'link-up': { disconnected: 'connected-unverified', 'permission-required': 'connected-unverified', recovering: 'recovering', interrupted: 'recovering' },
  verified: {
    'connected-unverified': 'ready', 'configuration-mismatch': 'ready', 'calibration-required': 'ready',
    recovering: 'ready', completed: 'ready',
  },
  mismatch: { 'connected-unverified': 'configuration-mismatch', ready: 'configuration-mismatch' },
  'calibration-needed': { 'connected-unverified': 'calibration-required', ready: 'calibration-required' },
  start: { ready: 'recording' },
  stop: { recording: 'ready', interrupted: 'disconnected', recovering: 'connected-unverified' },
  'link-lost': {
    recording: 'interrupted', ready: 'disconnected', 'connected-unverified': 'disconnected',
    'configuration-mismatch': 'disconnected', 'calibration-required': 'disconnected', recovering: 'interrupted',
    interrupted: 'interrupted',
  },
  retry: { interrupted: 'recovering', disconnected: 'disconnected' },
  'end-of-data': { recording: 'completed', ready: 'completed' },
  close: { '*': 'disconnected' },
};

export class StationMachine {
  private s: StationState = 'disconnected';
  /** True when the link dropped during recording and has not been followed by a stop. */
  private wasRecording = false;

  get state(): StationState {
    return this.s;
  }

  /** Apply an event; returns the new state, or undefined if the transition is not allowed. */
  send(ev: StationEvent): StationState | undefined {
    const row = TABLE[ev];
    let next = row[this.s] ?? row['*'];
    if (ev === 'verified' && this.s === 'recovering' && this.wasRecording) next = 'recording';
    if (next === undefined) return undefined;
    if (ev === 'link-lost' && (this.s === 'recording' || RECOVERABLE.includes(this.s))) this.wasRecording = true;
    if (ev === 'stop' || ev === 'close' || ev === 'end-of-data') this.wasRecording = false;
    this.s = next;
    return next;
  }

  can(ev: StationEvent): boolean {
    const row = TABLE[ev];
    return (row[this.s] ?? row['*']) !== undefined;
  }
}

/**
 * Raises `stale` when no sample has arrived for more than `factor` x the expected interval.
 * Driven by `tick(now)` so it works with any clock (timers in adapters, fake clocks in tests).
 */
export class StaleDetector {
  private last: number | undefined;
  stale = false;
  constructor(public expectedIntervalMs: number, private readonly factor = 3) {}

  reset(now?: number): void {
    this.last = now;
    this.stale = false;
  }

  /** Record a sample arrival; returns true if this cleared a stale condition. */
  sample(now: number): boolean {
    this.last = now;
    if (this.stale) {
      this.stale = false;
      return true;
    }
    return false;
  }

  /** Returns true if the stale state changed to stale on this tick. */
  tick(now: number): boolean {
    if (this.last === undefined || this.stale) return false;
    if (now - this.last > this.factor * this.expectedIntervalMs) {
      this.stale = true;
      return true;
    }
    return false;
  }
}
