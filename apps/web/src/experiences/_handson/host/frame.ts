// The board's outputs, ported from the lab's app.js (`writeFrame` and its helpers): one `;`-joined token string per
// frame at most, carrying only what changed since the last one sent. The small screen at most four times a second.
import type { LabOut, RGB } from '../engine/lab';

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
  '↑': '', '⁺': '+', '⁻': '-', '’': "'",
};

export function plain(text: unknown, max: number): string {
  let out = '';
  for (const ch of String(text ?? '').split('')) {
    if (PLAIN[ch] != null) out += PLAIN[ch];
    else if (ch >= ' ' && ch <= '~' && ch !== ';' && ch !== '|' && ch !== '"' && ch !== '\\') out += ch;
  }
  return out.slice(0, max);
}

/** The small screen's redraw interval, seconds: redrawing takes the board a moment (app.js writeFrame). */
export const SCREEN_EVERY = 0.25;

interface Sent {
  z?: string;
  px?: string;
  m?: number;
  tone?: number;
  toneAt?: number;
  ring?: string;
  btn?: string[];
  lcd?: string;
  lcdAt?: number;
}

/** What has been sent to the board, so each frame carries only what changed (app.js `board.sent`). */
export class FrameWriter {
  private s: Sent = {};

  /** The board forgot everything (it restarted, or a new link opened): send it all again. */
  forget() {
    this.s = {};
  }

  /**
   * The tokens for this frame, '' when nothing changed. `zonesOff` is called when the depth picture is switched off,
   * so the page drops the last one.
   */
  build(O: LabOut, now: number, wantZones: boolean, zonesOff: () => void): string {
    const s = this.s;
    const tok: string[] = [];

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
    } else if (O.noise > 0.1) {
      if (now - (s.toneAt || 0) > 0.05) {
        tok.push('t' + Math.round(70 + Math.random() * 260) + ',60');
        s.tone = -1;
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
    // The small screen: redrawing it takes the board a moment, so at most four times a second.
    if (O.lcd && now - (s.lcdAt || 0) > SCREEN_EVERY) {
      const L = O.lcd;
      const d =
        'd' + hexOf(L.color) + ('0' + Math.round(clamp(L.level, 0, 1) * 99)).slice(-2) +
        '|' + plain(L.title, 20) + '|' + plain(L.big, 10) + '|' + plain(L.note, 20);
      if (d !== s.lcd) {
        tok.push(d);
        s.lcd = d;
        s.lcdAt = now;
      }
    }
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
    reads: [],
    plots: {},
    ring: null,
    btn: [null, null, null],
    scene: null,
    lcd: null,
    msg: null,
    errors: [],
  };
}
