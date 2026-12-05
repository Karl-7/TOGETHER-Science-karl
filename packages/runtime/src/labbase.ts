import { BOARD_SOUNDS, FX_MAX_CHARS, type BoardSound, type GridValue, type QualityFlag, type Sample } from '@together/protocol';
import { TOF_OUT_OF_RANGE } from './registry';

// firmware/labbase on the wire: the "s" and "z" lines, and the fx output grammar. The bridge has the same
// functions in bridge/bridge.py (LabbaseDecoder, fx_error, fx_merge); both are tested against
// fixtures/labbase/*.json, so they cannot drift apart.

/** Numbers in one "s" line: the 15th is how long the board's last drawing of its small screen took (draw_us). */
export const LABBASE_FIELDS = 15;
/** Numbers in one "s" line of firmware from before the board drew its own screen (no draw_us). */
export const LABBASE_FIELDS_NO_DRAW = 14;
/** Event key of the depth picture (the "s" key is the registry's eventKeys for labbase.raw). */
export const LABBASE_ZONES_KEY = 'z';
export const LABBASE_RAW_KEY = 's';
/** Zones in one "z" line: tof.zones in the registry is an 8x8 grid. */
export const LABBASE_ZONE_SIDE = 8;
/** The Hands-on Lab page waits this long for an ack before sending the next frame. */
export const FX_ACK_TIMEOUT_MS = 300;

const MILLIS_WRAP = 2 ** 32; // the board's millis() is an unsigned 32-bit counter
const PRESS_WRAP = 2 ** 16; // the firmware's press counters are uint16_t
// imu.shake in registry/modules/icm40608.json: "value 1 when total acceleration departs more than 0.8 g
// from 1 g, at most every 300 ms".
const SHAKE_DEPARTURE_G = 0.8;
const SHAKE_MIN_GAP_MS = 300;
const DEG = 180 / Math.PI;

/** Units of the channels this decoder emits: they must equal the registry (tested). */
export const LABBASE_UNITS: Record<string, string> = {
  'labbase.raw': '1',
  'tof.min_distance': 'mm',
  'tof.zones': 'mm',
  'imu.accel': 'g0',
  'imu.gyro': 'deg/s',
  'imu.pitch': 'deg',
  'imu.roll': 'deg',
  'imu.tilt': 'deg',
  'imu.shake': '1',
  'knob.position': '1',
  'knob.pressed': '1',
  'button.pressed': '1',
  'button2.pressed': '1',
};

export interface LabbaseOut {
  channel: string;
  value: number | number[] | GridValue;
  quality: QualityFlag[];
  /** Seconds on the board clock; undefined = no board time yet (use the host's). */
  t: number | undefined;
}

const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isNumbers = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(isNumber);
const isSensorLine = (v: unknown): v is number[] => isNumbers(v, LABBASE_FIELDS) || isNumbers(v, LABBASE_FIELDS_NO_DRAW);

/**
 * Turns the labbase "s" and "z" lines into channel values. No clock, no I/O: the board clock (the last
 * number of an "s" line) times every value. Events (knob, button, shake) come on a change, plus the first
 * line of a connection so the state is known.
 */
export class LabbaseDecoder {
  private lastMs: number | undefined;
  private offset = 0;
  private prev: number[] | undefined;
  private lastShakeMs: number | undefined;
  private t: number | undefined;

  decodeSensor(v: unknown): LabbaseOut[] {
    if (!isSensorLine(v)) return [];
    const ms = Math.trunc(v[13]!);
    let flags: QualityFlag[] = [];
    if (this.lastMs !== undefined) {
      if (ms === this.lastMs) return []; // the same line twice
      if (ms < this.lastMs) {
        if (this.lastMs - ms > MILLIS_WRAP / 2) this.offset += MILLIS_WRAP; // the 32-bit clock wrapped
        else { // the board restarted: its counters start again
          flags = ['clock-regression'];
          this.prev = undefined;
          this.lastShakeMs = undefined;
        }
      }
    }
    this.lastMs = ms;
    const t = (ms + this.offset) / 1000;
    this.t = t;
    const [dist, ax, ay, az, gx, gy, gz, knob, mask] = v as [number, number, number, number, number, number, number, number, number];
    const out: LabbaseOut[] = [];
    const put = (channel: string, value: LabbaseOut['value'], q?: QualityFlag[]) =>
      out.push({ channel, value, quality: q ?? (flags.length ? [...flags] : ['ok']), t });

    put('labbase.raw', [...v]);
    if (dist <= 0 || dist >= TOF_OUT_OF_RANGE) put('tof.min_distance', TOF_OUT_OF_RANGE, ['out-of-range', 'invalid', ...flags]);
    else put('tof.min_distance', dist);
    put('imu.accel', [ax, ay, az]);
    put('imu.gyro', [gx, gy, gz]);
    const mag = Math.sqrt(ax * ax + ay * ay + az * az);
    if (mag > 0) { // gravity direction is undefined in free fall
      // Same definitions as the SDK driver (getPitch, getRoll, getTiltAngle).
      put('imu.pitch', Math.atan2(ax, Math.hypot(ay, az)) * DEG);
      put('imu.roll', Math.atan2(ay, az) * DEG);
      put('imu.tilt', Math.acos(Math.max(-1, Math.min(1, az / mag))) * DEG);
    }
    if (Math.abs(mag - 1) > SHAKE_DEPARTURE_G && (this.lastShakeMs === undefined || ms - this.lastShakeMs >= SHAKE_MIN_GAP_MS)) {
      this.lastShakeMs = ms;
      put('imu.shake', 1);
    }

    const prev = this.prev;
    if (!prev || prev[7] !== knob) put('knob.position', knob);
    // down_mask bit 0 = button 1, bit 1 = button 2; presses1 and presses2 count every press.
    for (const [channel, bit, count] of BUTTONS) {
      const down = mask & bit ? 1 : 0;
      if (!prev || (prev[8]! & bit ? 1 : 0) !== down) put(channel, down);
      else if (mod(v[count]! - prev[count]!, PRESS_WRAP) !== 0) { // a tap shorter than one line: the counter saw it
        put(channel, 1 - down);
        put(channel, down);
      }
    }
    if (prev && mod(v[11]! - prev[11]!, PRESS_WRAP) !== 0) put('knob.pressed', 1);
    this.prev = [...v];
    return out;
  }

  /** One "z" line -> the depth grid; zones with no reading are null. Timed by the last "s" line. */
  decodeZones(v: unknown): LabbaseOut | undefined {
    if (!isNumbers(v, LABBASE_ZONE_SIDE * LABBASE_ZONE_SIDE)) return undefined;
    const values = v.map((x) => (x > 0 && x < TOF_OUT_OF_RANGE ? x : null));
    const grid: GridValue = { rows: LABBASE_ZONE_SIDE, cols: LABBASE_ZONE_SIDE, values };
    return { channel: 'tof.zones', value: grid, quality: values.some((x) => x !== null) ? ['ok'] : ['out-of-range'], t: this.t };
  }
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
/** Each button: its channel, its bit in down_mask and the index of its press counter in an "s" line. */
const BUTTONS: [string, number, number][] = [['button.pressed', 1, 9], ['button2.pressed', 2, 10]];

/** One packet payload ("s" or "z" event) -> samples, or undefined when the key is not a labbase line. */
export function labbaseSamples(
  decoder: LabbaseDecoder,
  payload: { key?: unknown; value?: unknown },
  ctx: { stationId: string; source: Sample['source']; hostT: number; hostReceivedAt?: number; seq: (channel: string) => number; raw?: unknown },
): Sample[] | undefined {
  let outs: LabbaseOut[];
  if (payload.key === LABBASE_RAW_KEY && Array.isArray(payload.value) && (payload.value.length === LABBASE_FIELDS || payload.value.length === LABBASE_FIELDS_NO_DRAW)) outs = decoder.decodeSensor(payload.value);
  else if (payload.key === LABBASE_ZONES_KEY && Array.isArray(payload.value) && payload.value.length === LABBASE_ZONE_SIDE ** 2) {
    const z = decoder.decodeZones(payload.value);
    outs = z ? [z] : [];
  } else return undefined;
  return outs.map((o) => ({
    stationId: ctx.stationId,
    channelId: o.channel,
    seq: ctx.seq(o.channel),
    t: o.t ?? ctx.hostT,
    clockDomain: o.t === undefined ? 'host-monotonic' : 'device-monotonic',
    ...(ctx.hostReceivedAt !== undefined ? { hostReceivedAt: ctx.hostReceivedAt } : {}),
    value: o.value,
    unit: LABBASE_UNITS[o.channel]!,
    source: ctx.source,
    quality: o.quality,
    raw: ctx.raw,
  }));
}

// ---------------------------------------------------------------------------------------------
// fx output
// ---------------------------------------------------------------------------------------------

const HEX6 = '[0-9A-Fa-f]{6}';
// Printable ASCII except ; | " \ (the wire's separators and escapes).
const TEXT = '[ !#-:<-\\[\\]-{}~]';
/** A whole number 0..100, no leading zero (a sound's level and size). */
const PERCENT = '(100|[1-9]?[0-9])';
/** Token letter -> [argument pattern, what it is], from the firmware's fx handler. */
const FX_TOKEN: Record<string, [RegExp, string]> = {
  z: [/^[01]$/, 'z0 or z1'],
  p: [new RegExp(`^(${HEX6}){9}$`), 'p and 54 hex digits'],
  m: [/^-?[0-9]{1,3}$/, 'm and a speed -255..255'],
  t: [/^[0-9]+(\.[0-9]+)?(,[0-9]{1,9})?$/, 't<hz>,<ms>'],
  v: [/^(0(\.[0-9]+)?|1(\.0+)?)$/, 'v and a volume 0..1'],
  r: [new RegExp(`^${HEX6}$`), 'r and 6 hex digits'],
  b: [new RegExp(`^[12]${HEX6}$`), 'b1 or b2 and 6 hex digits'],
  d: [new RegExp(`^${HEX6}[0-9]{2}\\|${TEXT}{0,20}\\|${TEXT}{0,10}\\|${TEXT}{0,20}$`), 'd, 6 hex digits, 2 digit level, then |title(20)|big(10)|note(20)'],
  s: [
    new RegExp(`^(${Object.keys(BOARD_SOUNDS).join('|')})(,l=${PERCENT})?(,s=${PERCENT})?$`),
    `s and a sound (${Object.keys(BOARD_SOUNDS).join(' ')}), then ,l=0..100 and ,s=0..100 if given`,
  ],
};

/** A sound token that plays once (drip, thud...): kept like an event when frames merge. */
function soundOnce(tok: string): boolean {
  return tok[0] === 's' && BOARD_SOUNDS[tok.slice(1).split(',')[0] as BoardSound] === 'once';
}

// The board screen's picture (g) and events (e), as boardscreen.js `encode` / `encodeEvent` write them and the
// firmware's lab_take reads them: values are a number with up to 3 decimals, a word a-z or a colour (6 hex digits),
// at most LAB_VLEN = 12 characters; keys of 1-2 letters, at most LAB_KV = 24 of them; up to two text lines of a
// kind letter and LAB_TEXT = 26 characters (project.yaml).
const SCREEN_VLEN = 12;
const SCREEN_KV = 24;
const SCREEN_LINE = new RegExp(`^[mcsu]${TEXT}{0,26}$`);
const SCREEN_KEY_VALUE = /^[a-z]{1,2}=(-?[0-9]+(\.[0-9]{1,3})?|[0-9a-z]+)$/;
const SCREEN_SPEC: Record<string, [RegExp, string]> = {
  g: [/^[A-Z]$/, 'g0, or g, a kind letter A-Z, ,key=value (up to 24) and up to two |<m|c|s|u><text(26)>'],
  e: [/^[a-z]+$/, 'e, a name a-z and ,key=value (up to 24)'],
};

/** Why a g or e token is not one the board reads, or undefined. */
function screenError(tok: string): string | undefined {
  const [head = '', ...lines] = tok.slice(1).split('|');
  const [name = '', ...kvs] = head.split(',');
  const [namePattern, spec] = SCREEN_SPEC[tok[0]!]!;
  const at = JSON.stringify(tok.slice(0, 12));
  if (tok === 'g0') return undefined;
  if (!namePattern.test(name) || lines.length > (tok[0] === 'g' ? 2 : 0) || kvs.length > SCREEN_KV) return `fx token ${at} must be ${spec}`;
  if (!lines.every((l) => SCREEN_LINE.test(l)) || !kvs.every((kv) => SCREEN_KEY_VALUE.test(kv))) return `fx token ${at} must be ${spec}`;
  const long = kvs.find((kv) => kv.length - kv.indexOf('=') - 1 > SCREEN_VLEN);
  return long ? `fx token ${at}: ${JSON.stringify(long)} is longer than the board keeps (${SCREEN_VLEN})` : undefined;
}

/**
 * Why this fx string is not allowed, or undefined. The grammar is the firmware's fx handler
 * (firmware/labbase/project.yaml): ';'-separated tokens, every one must be valid.
 */
export function fxError(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return 'fx needs a non-empty string';
  if (value.length > FX_MAX_CHARS) return `fx is longer than ${FX_MAX_CHARS} characters`;
  for (const tok of value.split(';')) {
    if (tok[0] === 'g' || tok[0] === 'e') {
      const err = screenError(tok);
      if (err) return err;
      continue;
    }
    const spec = FX_TOKEN[tok.slice(0, 1)];
    if (!spec) return `fx token ${JSON.stringify(tok.slice(0, 12))} is not one of z p m t v r b d g e s`;
    if (!spec[0].test(tok.slice(1))) return `fx token ${JSON.stringify(tok.slice(0, 12))} must be ${spec[1]}`;
    if (tok[0] === 'm' && Math.abs(Number(tok.slice(1))) > 255) return `fx token ${JSON.stringify(tok)}: motor speed must be -255..255`;
  }
  return undefined;
}

/**
 * Two frames that both wait for the board become one: the newest token of each kind wins (kind = the letter, plus
 * the button number or the sound's name), so a token meant for something else is not lost. Events (e) and sounds that
 * play once are one-shot: every one is kept, in order; if the merged frame would not fit one line, the oldest go
 * first (as the Hands-on Lab page's queue).
 */
export function fxMerge(pending: string | undefined, next: string): string {
  const kind = (tok: string) => (tok[0] === 'b' ? tok.slice(0, 2) : tok[0] === 's' ? tok.split(',')[0]! : tok[0]!);
  const merged = new Map<string, string>();
  const events: string[] = [];
  for (const tok of [...(pending ? pending.split(';') : []), ...next.split(';')]) {
    if (tok[0] === 'e' || soundOnce(tok)) {
      events.push(tok);
      continue;
    }
    merged.delete(kind(tok));
    merged.set(kind(tok), tok);
  }
  const state = [...merged.values()];
  let size = [...state, ...events].join(';').length;
  while (events.length && size > FX_MAX_CHARS) size -= events.shift()!.length + 1;
  return [...state, ...events].join(';');
}

export interface FxGateOptions {
  /** Writes one frame to the board. */
  write: (value: string) => void;
  now?: () => number;
  timeoutMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/**
 * One action in flight, the rest merged and waiting (as the bridge does). The board's ack releases the
 * waiting frame; if no ack comes within `timeoutMs` the next frame goes anyway, as the Hands-on Lab page does.
 */
export class FxGate {
  private busyAt: number | undefined;
  private pending: string | undefined;
  private timer: unknown;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (id: unknown) => void;

  constructor(private readonly opts: FxGateOptions) {
    this.now = opts.now ?? (() => Date.now());
    this.timeoutMs = opts.timeoutMs ?? FX_ACK_TIMEOUT_MS;
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  }

  /** Send now, or wait behind the frame in flight. The caller has checked the value with fxError. */
  offer(value: string): void {
    this.pending = fxMerge(this.pending, value);
    if (this.busyAt === undefined || this.now() - this.busyAt >= this.timeoutMs) this.flush();
    else if (this.timer === undefined) this.timer = this.setTimer(() => { this.timer = undefined; this.flush(); }, this.timeoutMs - (this.now() - this.busyAt));
  }

  /** The board acknowledged the frame in flight. */
  ack(): void {
    this.busyAt = undefined;
    if (this.timer !== undefined) { this.clearTimer(this.timer); this.timer = undefined; }
    if (this.pending !== undefined) this.flush();
  }

  /** Forget everything (the port closed). */
  reset(): void {
    this.busyAt = undefined;
    this.pending = undefined;
    if (this.timer !== undefined) { this.clearTimer(this.timer); this.timer = undefined; }
  }

  private flush(): void {
    const v = this.pending;
    this.pending = undefined;
    if (v === undefined) return;
    this.busyAt = this.now();
    this.opts.write(v);
  }
}
