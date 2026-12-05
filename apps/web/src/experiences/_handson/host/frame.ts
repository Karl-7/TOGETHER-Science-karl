// The board's outputs, ported from the lab's app.js (`screenTokens`, `writeFrame` and their helpers): one `;`-joined
// token string per frame at most, carrying only what changed since the last one sent. The small screen's picture (g)
// when it changes, its text (d) at most four times a second, the one-shot events (e) in order.
import { BOARD_SOUNDS, FX_MAX_CHARS, type BoardSound } from '@together/protocol';
import { LabBoardScreen, type LabOut, type RGB } from '../engine/lab';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
function hex2(v: number) {
  const n = Math.round(clamp(v, 0, 255));
  return (n < 16 ? '0' : '') + n.toString(16);
}
export const hexOf = (c: RGB) => hex2(c[0]) + hex2(c[1]) + hex2(c[2]);

/** An LED at 30 % drive still looks bright; a screen pixel at 30 % looks dark. */
export function screenColor(c: RGB): string {
  const g = (v: number) => Math.round(255 * Math.pow(clamp(v, 0, 255) / 255, 0.55));
  return `rgb(${g(c[0])},${g(c[1])},${g(c[2])})`;
}

// Text for the board's screen: its font is plain ASCII, and ; and | are the wire's separators.
const PLAIN: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '²': '2', '³': '3', '°': ' deg', '→': '->', '×': 'x', '÷': '/', '−': '-', '–': '-', '—': '-', '…': '...',
  'μ': 'u', 'θ': 'angle', 'λ': 'wavelength', 'ω': 'w', 'ρ': 'rho', 'π': 'pi', 'Ω': 'ohm', 'Δ': 'd', '½': '1/2',
  '↑': '', '⁺': '+', '⁻': '-', '’': "'", '±': '+-',
};

export function plain(text: unknown, max?: number): string {
  let out = '';
  for (const ch of String(text ?? '').split('')) {
    if (PLAIN[ch] != null) out += PLAIN[ch];
    else if (ch >= ' ' && ch <= '~' && ch !== ';' && ch !== '|' && ch !== '"' && ch !== '\\') out += ch;
  }
  return out.slice(0, max);
}

/** The small screen's redraw interval, seconds: redrawing takes the board a moment (app.js writeFrame). */
export const SCREEN_EVERY = 0.25;
/** The firmware takes the page as gone after this long without a line, seconds (project.yaml, `hosted`; app.js). */
export const HOST_QUIET = 1.5;
/** The speaker module's default volume (1.0 clips the amplifier), app.js BOARD_VOLUME. */
export const BOARD_VOLUME = 0.4;
/** The laptop's gains for a sustained tone and a beep (app.js LAPTOP_TONE_GAIN, LAPTOP_BEEP_GAIN). */
export const LAPTOP_TONE_GAIN = 0.5;
export const LAPTOP_BEEP_GAIN = 0.3;

/** What the board's small screen is sent this frame, in the firmware's own words (app.js screenTokens). */
export interface ScreenTokens {
  /** The picture, or g0 for the text screen. */
  g: string;
  /** The text fallback, null when the experiment has no screen text. */
  d: string | null;
  /** The one-shot events. */
  e: string[];
  /** Why the picture or an event could not be written, '' when all could. */
  trouble: string;
}

/** The notice's start when the board screen falls back to the text (app.js SCREEN_TEXT). */
export const SCREEN_TEXT = 'The board screen shows text instead of the picture';

/**
 * The picture (g), its text fallback (d) and the events (e). A picture or an event that cannot be written (a value
 * that is not a number, or more than the board holds) must not stop the frame: the screen falls back to the text (g0
 * and d), the event is left out, and `trouble` says why.
 */
export function screenTokens(O: LabOut): ScreenTokens {
  const L = O.lcd;
  let g = 'g0';
  let trouble = '';
  const e: string[] = [];
  const d = L
    ? 'd' + hexOf(L.color) + ('0' + Math.round(clamp(L.level, 0, 1) * 99)).slice(-2) +
      '|' + plain(L.title, 20) + '|' + plain(L.big, 10) + '|' + plain(L.note, 20)
    : null;
  try {
    g = LabBoardScreen.encode(O.pic, (t) => plain(t));
  } catch (err) {
    trouble = err instanceof Error ? err.message : String(err);
  }
  for (const ev of O.events) {
    try {
      e.push(LabBoardScreen.encodeEvent(ev));
    } catch (err) {
      trouble = trouble || (err instanceof Error ? err.message : String(err));
    }
  }
  return { g, d, e, trouble };
}


/** The size the board's noise (O.noise, a rumble) is played at: the hiss effect at its biggest, lowest. */
export const NOISE_SIZE = 1;

/**
 * The sound effects of each frame as fx tokens (firmware/labbase `s`), only what changed: a sound that plays once
 * each time it is asked for, a sound at a level when its level or size changes (in whole percent), and l=0 once
 * when no longer asked for. The board's noise (O.noise) is the hiss effect at NOISE_SIZE. The board's writer and
 * the laptop's player each keep one, so the laptop plays what the board is sent.
 */
export class SoundWriter {
  private sent: Partial<Record<BoardSound, string>> = {};

  forget() {
    this.sent = {};
  }

  tokens(O: Pick<LabOut, 'sfx' | 'noise'>): string[] {
    const pct = (v: number) => Math.round(clamp(Number.isFinite(v) ? v : 0, 0, 1) * 100);
    const out: string[] = [];
    const level: Partial<Record<BoardSound, { l: number; s: number }>> = {};
    const want = (name: BoardSound, l: number, s: number) => {
      if (l > 0 && l > (level[name]?.l ?? 0)) level[name] = { l, s };
    };
    for (const x of O.sfx) {
      const name = x.name as BoardSound;
      const l = pct(x.level);
      const sz = pct(x.size);
      if (BOARD_SOUNDS[name] === 'once' && l > 0) out.push(`s${name},l=${l},s=${sz}`);
      else if (BOARD_SOUNDS[name] === 'level') want(name, l, sz);
    }
    want('hiss', pct(O.noise), pct(NOISE_SIZE));
    for (const name of new Set([...Object.keys(this.sent), ...Object.keys(level)]) as Set<BoardSound>) {
      const w = level[name];
      const tok = w ? `s${name},l=${w.l},s=${w.s}` : `s${name},l=0`;
      if (tok !== (this.sent[name] ?? `s${name},l=0`)) out.push(tok);
      this.sent[name] = tok;
    }
    return out;
  }
}

interface Sent {
  z?: string;
  px?: string;
  vol?: string;
  m?: number;
  tone?: number;
  toneAt?: number;
  ring?: string;
  btn?: string[];
  g?: string;
  lcd?: string | null;
  lcdAt?: number;
}

/** What has been sent to the board, so each frame carries only what changed (app.js `board.sent`). */
export class FrameWriter {
  private s: Sent = {};
  private sounds = new SoundWriter();
  /** Events waiting in order for the next line that goes out (app.js `board.events`). */
  private events: string[] = [];
  /** When the last line went out, seconds (app.js `board.busyAt`). */
  private lastAt = 0;

  /** The board forgot everything (it restarted, or a new link opened): send it all again; an event for before is stale. */
  forget() {
    this.s = {};
    this.events = [];
    this.sounds.forget();
  }

  /**
   * The tokens for this frame, '' when nothing changed. `zonesOff` is called when the depth picture is switched off,
   * so the page drops the last one. Flow control (one line in flight, the rest merged) is the fx gate's, downstream.
   */
  build(O: LabOut, now: number, scr: ScreenTokens, wantZones: boolean, zonesOff: () => void): string {
    const s = this.s;
    const tok: string[] = [];
    // Events wait in order for the next line; the queue holds at most one line's worth: anything older is dropped first.
    this.events.push(...scr.e);
    let queued = this.events.reduce((a, e) => a + e.length + 1, 0);
    while (this.events.length && queued > FX_MAX_CHARS) queued -= this.events.shift()!.length + 1;

    // The depth picture only while the experiment needs it: it halves the sensor's rate.
    const z = wantZones ? 'z1' : 'z0';
    if (z !== s.z) {
      tok.push(z);
      s.z = z;
      if (!wantZones) zonesOff();
    }

    const px = O.px.map(hexOf).join('');
    if (px !== s.px) {
      tok.push('p' + px);
      s.px = px;
    }

    // The speaker's volume follows the sustained tone's loudness the way the laptop's does (a tone plays at
    // LAPTOP_TONE_GAIN times its volume, a beep at LAPTOP_BEEP_GAIN, the board's beeps at BOARD_VOLUME), and never
    // above that safe default.
    const vol = O.tone && !O.beeps.length ? Math.min(BOARD_VOLUME, (BOARD_VOLUME * O.tone.vol * LAPTOP_TONE_GAIN) / LAPTOP_BEEP_GAIN) : BOARD_VOLUME;
    if (vol.toFixed(2) !== (s.vol || BOARD_VOLUME.toFixed(2))) {
      s.vol = vol.toFixed(2);
      tok.push('v' + s.vol);
    }

    let m = 0;
    if (Math.abs(O.spin) > 0.02) m = Math.round(O.spin * 255);
    else if (O.vib > 0.03) m = Math.round(90 + 165 * O.vib); // an off-centre weight on the shaft turns spin into buzz
    if (m !== s.m) {
      tok.push('m' + m);
      s.m = m;
    }

    const beep = O.beeps[0];
    if (beep) {
      tok.push('t' + Math.round(beep.f) + ',' + Math.round(beep.ms));
      s.tone = -1;
      s.toneAt = now;
    } else if (O.tone) {
      const f = Math.round(O.tone.f);
      if (f !== s.tone || now - (s.toneAt ?? 0) > 0.15) {
        tok.push('t' + f + ',250');
        s.tone = f;
        s.toneAt = now;
      }
    } else if (O.clicks) {
      tok.push('t2400,8');
      s.tone = -1;
      s.toneAt = now;
    } else if ((s.tone ?? 0) > 0) {
      tok.push('t0,0');
      s.tone = 0;
    }

    tok.push(...this.sounds.tokens(O));

    const ring = O.ring ? hexOf(O.ring) : null;
    if (ring && ring !== s.ring) {
      tok.push('r' + ring);
      s.ring = ring;
    }
    for (let i = 0; i < 2; i++) {
      const c = O.btn[i];
      const b = c ? hexOf(c) : '000000';
      if (b !== (s.btn ?? [])[i]) {
        tok.push('b' + (i + 1) + b);
        s.btn = s.btn ?? [];
        s.btn[i] = b;
      }
    }
    // The picture, only when it changes (its values are rounded to what a pixel can show, so a change too small to
    // see is no change). g0 puts the text screen back: the text is then sent again.
    if (scr.g !== s.g) {
      tok.push(scr.g);
      s.g = scr.g;
      if (scr.g === 'g0') {
        s.lcd = null;
        s.lcdAt = 0;
      }
    }
    // The text screen, still sent under a picture for firmware that has no pictures: redrawing it takes the board a
    // moment, so at most four times a second.
    if (scr.d && now - (s.lcdAt || 0) > SCREEN_EVERY && scr.d !== s.lcd) {
      tok.push(scr.d);
      s.lcd = scr.d;
      s.lcdAt = now;
    }
    while (this.events.length && [...tok, this.events[0]].join(';').length <= FX_MAX_CHARS) tok.push(this.events.shift()!);
    // The board drops a held picture once no line has come for HOST_QUIET s (it takes that as the page gone). A still
    // scene sends nothing, so the picture is sent again a third of that after the last line: two lines lost in a row
    // still do not look like silence.
    if (!tok.length && s.g && s.g !== 'g0' && now - this.lastAt > HOST_QUIET / 3) tok.push(s.g);
    if (tok.length) this.lastAt = now;
    return tok.join(';');
  }
}

/**
 * A frame with every output off: sent when the experiment pauses or closes, so the board does not keep buzzing or
 * glowing for an experiment nobody is running.
 */
export function quietFrame(): LabOut {
  return {
    px: Array.from({ length: 9 }, () => [0, 0, 0] as RGB),
    vib: 0,
    spin: 0,
    tone: null,
    tone2: null,
    clicks: 0,
    noise: 0,
    beeps: [],
    sfx: [],
    reads: [],
    plots: {},
    ring: null,
    btn: [null, null, null],
    scene: null,
    lcd: null,
    msg: null,
    errors: [],
    pic: null,
    events: [],
  };
}
