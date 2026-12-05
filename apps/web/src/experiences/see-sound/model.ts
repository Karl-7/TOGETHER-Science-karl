// Pure logic for "See your voice": an oscilloscope trace, a spectrum and a bank of tuned reeds driven by
// pitch and loudness. Louder makes a taller trace; higher pitch packs more cycles into the same time.

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Pitch range the inputs report, in hertz (log mapped onto 0..1). */
export const F_MIN = 100;
export const F_MAX = 1000;

/** Normalized pitch (0..1, log) to hertz. */
export function hzFrom(n: number): number {
  return F_MIN * Math.pow(F_MAX / F_MIN, clamp01(n));
}

/** Level relative to full scale in decibels; silence floors at -60 dB. */
export const DB_FLOOR = -60;
export function dbFrom(level: number): number {
  const l = clamp01(level);
  return l <= 0.001 ? DB_FLOOR : Math.max(DB_FLOOR, 20 * Math.log10(l));
}

/** Loudness to trace height (0..1). A small gamma keeps quiet sounds visible without crushing loud ones. */
export function amplitudeFor(loud: number): number {
  return Math.pow(clamp01(loud), 0.8);
}

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Nearest equal-tempered note name with octave, A4 = 440 Hz. */
export function noteName(hz: number): string {
  if (!(hz > 0)) return '';
  const m = Math.round(12 * Math.log2(hz / 440) + 69);
  return `${NOTES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
}

/** Relative strengths of the 1st, 2nd and 3rd harmonics in the synthesized tone (a soft, voice-like timbre). */
export const HARMONICS = [1, 0.22, 0.09];
const H_SUM = HARMONICS.reduce((a, b) => a + b, 0);

/** Signed trace height (-1..1) at time t seconds for a tone of `hz` with peak `amp`. Phase 0 is a rising zero. */
export function waveAt(t: number, hz: number, amp: number): number {
  let v = 0;
  for (let k = 0; k < HARMONICS.length; k++) v += HARMONICS[k]! * Math.sin(2 * Math.PI * hz * (k + 1) * t);
  return (amp * v) / H_SUM;
}

/** Scope timebase: milliseconds per horizontal division. */
export const MS_PER_DIV = 2;

/** Number of full cycles visible across `divs` divisions at the scope timebase. */
export const cyclesOnScreen = (hz: number, divs: number) => (hz * divs * MS_PER_DIV) / 1000;

/** Spectrum axis, in hertz. */
export const SPEC_MIN = 50;
export const SPEC_MAX = 4000;
export const specX = (hz: number) => Math.log(hz / SPEC_MIN) / Math.log(SPEC_MAX / SPEC_MIN);
export const specHz = (x: number) => SPEC_MIN * Math.pow(SPEC_MAX / SPEC_MIN, x);

/** Spectrum level (dB) at frequency `f` for a tone at `hz` and level `level`: harmonic peaks over a noise floor. */
export function spectrumDb(f: number, hz: number, level: number): number {
  const base = dbFrom(level);
  let best = DB_FLOOR;
  for (let k = 0; k < HARMONICS.length; k++) {
    const fk = hz * (k + 1);
    const oct = Math.log2(f / fk);
    const peak = base + 20 * Math.log10(HARMONICS[k]!);
    best = Math.max(best, peak - 375 * oct * oct);
  }
  return Math.max(DB_FLOOR, best);
}

/** Reed bank: a third of an octave apart from A2 to A5. */
export const REEDS = Array.from({ length: 10 }, (_, i) => 110 * Math.pow(2, i / 3));
/** Damping ratio of each reed: low, so each answers only near its own frequency. */
export const REED_ZETA = 0.04;

/**
 * Steady-state response of a reed tuned to `f0` driven at `hz`, normalized so exact resonance gives 1.
 * |H| = 1 / sqrt((1 - r^2)^2 + (2 zeta r)^2), scaled by 2 zeta.
 */
export function reedResponse(hz: number, f0: number, zeta = REED_ZETA): number {
  const r = hz / f0;
  const d = Math.sqrt((1 - r * r) ** 2 + (2 * zeta * r) ** 2);
  return Math.min(1, (2 * zeta) / d);
}

/** A sudden jump in loudness from near-quiet is a clap. */
export function isClap(prev: number, now: number, sinceLast: number): boolean {
  return sinceLast > 0.28 && now - prev > 0.22 && now > 0.38;
}

/** Live sound above this level means someone is making a sound, so the cue can go. */
export const SOUND_CUE_LEVEL = 0.12;

/** The on-stage cue stays until the stage is touched or the microphone hears a sound. */
export function cueDone(done: boolean, touching: boolean, level: number): boolean {
  return done || touching || level > SOUND_CUE_LEVEL;
}

/** Short instruction for the cue: the knob on the board, a drag on the stage, the phone's microphone otherwise. */
export function cueLabel(source: 'kit' | 'phone' | 'touch'): string {
  return source === 'kit' ? 'Turn the knob' : source === 'touch' ? 'Drag to play a tone' : 'Hum, whistle or speak';
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  scope: Rect;
  spec: Rect;
  reeds: Rect;
  /** Horizontal and vertical graticule divisions on the scope. */
  divX: number;
  divY: number;
}

/**
 * Instrument panel layout for a stage of w x h CSS pixels, leaving `top` pixels for the readout strip.
 * Wide: scope on top, spectrum and reeds side by side below. Tall: scope, spectrum, reeds stacked.
 */
export function layoutFor(w: number, h: number, top = 64): Layout {
  const pad = w < 600 ? 12 : 20;
  const gap = w < 600 ? 10 : 16;
  const y0 = top;
  const avail = Math.max(120, h - y0 - pad);
  // Side by side on wide stages, and on any phone turned sideways, where stacking would crush the reeds.
  const wide = (w >= 700 && w / h > 1.05) || (w >= 520 && w / h > 1.5);
  if (wide) {
    // The lower row keeps at least 90 px so the spectrum labels and the reeds stay legible on short stages.
    const scopeH = Math.max(60, Math.min(Math.round(avail * 0.6), avail - gap - 90));
    const lowH = avail - scopeH - gap;
    const specW = Math.round((w - pad * 2 - gap) * 0.5);
    return {
      scope: { x: pad, y: y0, w: w - pad * 2, h: scopeH },
      spec: { x: pad, y: y0 + scopeH + gap, w: specW, h: lowH },
      reeds: { x: pad + specW + gap, y: y0 + scopeH + gap, w: w - pad * 2 - specW - gap, h: lowH },
      divX: 10,
      divY: 8,
    };
  }
  const scopeH = Math.round(avail * 0.46);
  const specH = Math.round(avail * 0.22);
  const reedH = avail - scopeH - specH - gap * 2;
  return {
    scope: { x: pad, y: y0, w: w - pad * 2, h: scopeH },
    spec: { x: pad, y: y0 + scopeH + gap, w: w - pad * 2, h: specH },
    reeds: { x: pad, y: y0 + scopeH + specH + gap * 2, w: w - pad * 2, h: reedH },
    divX: 8,
    divY: 6,
  };
}

// ---- the board answers: the child hears the tone they see ---------------------------------------------------

export type Rgb = [number, number, number];

/** Speed of sound in air at about 20 °C, m/s. */
export const SPEED_OF_SOUND = 343;

/** Wavelength in centimetres of a tone: speed / frequency. */
export const wavelengthCm = (hz: number) => (SPEED_OF_SOUND / Math.max(1, hz)) * 100;

/** Below this loudness the speaker stays quiet (a whisper of the trace is not worth a click). */
export const TONE_FLOOR = 0.02;

/** Hue colour for a pitch: low notes warm red, high notes cool violet, across the log pitch range. */
export function pitchColour(hz: number): Rgb {
  const t = clamp01(Math.log(hz / F_MIN) / Math.log(F_MAX / F_MIN));
  const h = t * 270; // red (0) through green to violet (270)
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}

/**
 * 3x3 spectrum: three columns are the 1st, 2nd and 3rd harmonics, each a bar of up to three lights whose height is
 * that harmonic's share of the tone. Louder fills higher; every bar takes the colour of the pitch.
 */
export function spectrumLights(hz: number, amp: number): Rgb[] {
  const col = pitchColour(hz);
  const a = amplitudeFor(amp);
  const out: Rgb[] = [];
  for (let row = 0; row < 3; row++) {
    for (let c = 0; c < 3; c++) {
      const h = HARMONICS[c]! * a * 3 * (c === 0 ? 1 : 3.2); // upper harmonics are weak: lift them so they show
      const fill = clamp01(h - (2 - row));
      out.push(col.map((v) => Math.round(v * fill)) as Rgb);
    }
  }
  return out;
}

/** The speaker plays the tone on screen, at its loudness; silent when the trace is flat. */
export function soundTone(hz: number, loud: number): { f: number; vol: number } | null {
  return loud < TONE_FLOOR ? null : { f: Math.round(hz), vol: clamp01(loud) };
}

/** Small screen: frequency large, then the note and the wavelength of the wave in air. */
export function soundScreen(hz: number, amp: number) {
  const cm = wavelengthCm(hz);
  return {
    title: `Note ${noteName(hz)}`,
    big: `${Math.round(hz)} Hz`,
    note: `wave ${cm >= 100 ? (cm / 100).toFixed(2) + ' m' : Math.round(cm) + ' cm'}`,
    color: pitchColour(hz),
    level: clamp01(amp),
  };
}
