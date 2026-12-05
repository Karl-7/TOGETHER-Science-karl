// What the page knows about the board, ported from the lab's app.js (`board`, `newLink`, `silentAfter`, `onLine`,
// `watchBoard`). The lab read JSON lines from Web Serial; here the same "s" array arrives as kit samples
// on channel `labbase.raw`, and the depth picture on `tof.zones`. Flow control (the lab's ack/busy) is downstream.
//
import type { Sample } from '@together/protocol';

// The "s" array: [dist_mm, ax, ay, az (g, in whole mg), gx, gy, gz (deg/s), knob, down_mask, presses1, presses2,
// pressesKnob, magnet_mode, millis, draw_us]; firmware from before the board drew its own screen sends no draw_us.

const UINT32 = 4294967296;
/** Intervals kept to learn the usual one (app.js GAP_HISTORY). */
const GAP_HISTORY = 64;

export interface Link {
  /** The board's last millis(). */
  raw: number | null;
  /** The same time in seconds, counted on from the first line. */
  dev: number;
  /** Host time (s) when the last line arrived. */
  host: number;
  /** The buffered replay after opening is over; lines are live. */
  live: boolean;
  hostGaps: number[];
  devGaps: number[];
  silent: boolean;
}

export const newLink = (): Link => ({ raw: null, dev: 0, host: 0, live: false, hostGaps: [], devGaps: [], silent: false });

export function median(a: readonly number[]): number {
  const b = [...a].sort((x, y) => x - y);
  const n = b.length;
  return n % 2 ? b[(n - 1) / 2]! : (b[n / 2 - 1]! + b[n / 2]!) / 2;
}

/**
 * How long a wait must be before it is not an ordinary interval: longer than the longest recent one by a whole
 * median interval, i.e. at least one more line than usual is missing.
 */
export const silentAfter = (gaps: readonly number[]) => Math.max(...gaps) + median(gaps);

function remember(gaps: number[], g: number) {
  gaps.push(g);
  if (gaps.length > GAP_HISTORY) gaps.shift();
}

export interface BoardLast {
  dist: number;
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
  knob: number;
  mask: number;
  presses: [number, number, number];
  dev: number;
}

export interface BoardHooks {
  /** The clock jumped: timings in progress start over (engine.restartTiming). */
  restartTiming(): void;
  /** The board restarted and forgot its outputs: send everything again. */
  forgetOutputs(): void;
  /** A message for the person at the page, or '' to clear it. */
  notice(text: string): void;
  /** The connected / silent state changed. */
  changed(): void;
}

export const OLD_FIRMWARE = 'The board runs older firmware that sends no clock. Flash the firmware again: atech upload firmware.';
export const SILENT = 'Board silent: no data from the board. The page is using the simulator until it speaks again. Check the cable.';
export const SENDS_NOTHING =
  'The board is sending nothing. Flash the firmware first (atech upload firmware) and close any other program using the serial port.';

export class BoardLink {
  connected = false;
  last: BoardLast | null = null;
  knob0 = 0;
  zones: readonly (number | null)[] | null = null;
  link: Link = newLink();
  warned = false;

  constructor(private hooks: BoardHooks) {}

  /** A link to the board opened (app.js connect, after the port opened). */
  connect() {
    this.connected = true;
    this.last = null;
    this.warned = false;
    this.zones = null;
    this.link = newLink();
    this.hooks.forgetOutputs();
    this.hooks.restartTiming();
    this.hooks.changed();
    this.hooks.notice('');
  }

  /** The link closed (app.js disconnect). */
  disconnect() {
    const was = this.connected;
    this.connected = false;
    this.last = null;
    this.hooks.restartTiming();
    if (was) this.hooks.changed();
  }

  /** Readings from the board count: connected, a line arrived, and it has not gone silent (app.js boardLive). */
  live(): boolean {
    return this.connected && !!this.last && !this.link.silent;
  }

  /** One "s" line (app.js onLine, the `s` event). `at` is the host time in seconds when it arrived. */
  onRaw(v: readonly number[], at: number) {
    if (v.length < 12) return;
    if (v.length < 14) {
      if (!this.warned) {
        this.warned = true;
        this.hooks.notice(OLD_FIRMWARE);
      }
      return;
    }
    let L = this.link;
    const clock = v[13]!;
    let step = L.raw == null ? 0 : (clock - L.raw + UINT32) % UINT32; // forward, across a wrap of the 32-bit clock
    if (L.raw != null && step === 0) return; // the same line twice
    if (step >= UINT32 / 2) {
      // The clock went backwards: the board restarted. It forgot the lights, the motor, the depth picture.
      L = this.link = newLink();
      this.last = null;
      this.hooks.restartTiming();
      step = 0;
      this.hooks.forgetOutputs();
      this.zones = null;
    }
    const first = L.raw == null;
    const devGap = step / 1000;
    const hostGap = first ? 0 : at - L.host;
    L.raw = clock;
    L.dev += devGap;
    L.host = at;
    if (!L.live) {
      // Opening the port replays the lines the board buffered meanwhile, all at once. They arrive faster than the
      // board sent them; the first line that had to wait for the board is live.
      if (first || hostGap < devGap) return;
      L.live = true;
      this.hooks.restartTiming();
    } else {
      if (L.devGaps.length && devGap > silentAfter(L.devGaps)) this.hooks.restartTiming(); // lines were lost
      if (L.silent) {
        L.silent = false;
        this.hooks.restartTiming();
        this.hooks.changed();
        this.hooks.notice('');
      }
    }
    if (!L.hostGaps.length || hostGap <= silentAfter(L.hostGaps)) remember(L.hostGaps, hostGap);
    if (!L.devGaps.length || devGap <= silentAfter(L.devGaps)) remember(L.devGaps, devGap);
    const firstLive = !this.last;
    this.last = {
      dist: v[0]!,
      ax: v[1]!,
      ay: v[2]!,
      az: v[3]!,
      gx: v[4]!,
      gy: v[5]!,
      gz: v[6]!,
      knob: v[7]!,
      mask: v[8]!,
      presses: [v[9]!, v[10]!, v[11]!],
      dev: L.dev,
    };
    if (firstLive) {
      this.knob0 = v[7]!;
      this.hooks.changed();
    }
  }

  /** The depth picture, row-major, null or 0 = no reading in that zone (app.js onLine, the `z` event). */
  onZones(values: readonly (number | null)[]) {
    if (values.length === 64) this.zones = values;
  }

  /** No line for longer than any recent interval allows: the last reading is old, not live (app.js watchBoard). */
  watch(now: number) {
    const L = this.link;
    if (!this.connected || !L.live || !L.hostGaps.length || L.silent) return;
    if (now - L.host > silentAfter(L.hostGaps)) {
      L.silent = true;
      this.hooks.restartTiming();
      this.hooks.changed();
      this.hooks.notice(SILENT);
    }
  }
}

/** Routes one batch of live kit samples to the board: the "s" line and the depth picture. `at` = arrival, seconds. */
export function ingestSamples(board: BoardLink, samples: readonly Sample[], at: number) {
  for (const s of samples) {
    if (s.channelId === 'labbase.raw' && Array.isArray(s.value)) board.onRaw(s.value, at);
    else if (s.channelId === 'tof.zones' && typeof s.value === 'object' && !Array.isArray(s.value) && 'values' in s.value) board.onZones(s.value.values);
  }
}
