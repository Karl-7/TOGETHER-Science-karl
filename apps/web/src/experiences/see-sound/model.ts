// Pure wave logic for "See your voice". Louder = taller, higher pitch = closer together.

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Wavelength as a fraction of the stage width: low pitch is long (0.34), high pitch is short (0.065). */
export const WAVELENGTH_LOW = 0.34;
export const WAVELENGTH_HIGH = 0.065;
/** How fast waves travel, in stage widths per second. */
export const WAVE_SPEED = 0.42;

/** Higher pitch gives a shorter wavelength (waves closer together). Ease so the middle of the range is roomy. */
export function wavelengthFor(pitch: number): number {
  const p = clamp01(pitch);
  return WAVELENGTH_LOW * Math.pow(WAVELENGTH_HIGH / WAVELENGTH_LOW, p);
}

/** Frequency in cycles per second at the source: speed / wavelength. */
export function frequencyFor(pitch: number): number {
  return WAVE_SPEED / wavelengthFor(pitch);
}

/** Loudness to wave height (0..1). A small gamma keeps quiet sounds visible without crushing loud ones. */
export function amplitudeFor(loud: number): number {
  return Math.pow(clamp01(loud), 0.8);
}

/** A sudden jump in loudness from near-quiet is a clap. */
export function isClap(prev: number, now: number, sinceLast: number): boolean {
  return sinceLast > 0.28 && now - prev > 0.22 && now > 0.38;
}

/**
 * Remembers what the speaker did recently so a point `d` away shows what was sent `d / speed` seconds ago.
 * That is what makes the picture a travelling wave instead of a standing one.
 */
export class WaveHistory {
  private amp: Float32Array;
  private phase: Float32Array;
  private head = 0;
  private count = 0;
  private acc = 0;
  private phaseNow = 0;
  readonly step = 1 / 60;

  constructor(readonly seconds = 4) {
    const n = Math.ceil(seconds / this.step) + 2;
    this.amp = new Float32Array(n);
    this.phase = new Float32Array(n);
  }

  /** Advance by dt seconds, sending `amp` (0..1) at `freq` Hz. Phase is spread evenly over the samples taken. */
  push(dt: number, amp: number, freq: number) {
    if (dt <= 0) return;
    const p0 = this.phaseNow;
    this.phaseNow += Math.PI * 2 * freq * dt;
    this.acc += dt;
    while (this.acc >= this.step) {
      this.acc -= this.step;
      const frac = (dt - this.acc) / dt;
      this.head = (this.head + 1) % this.amp.length;
      this.amp[this.head] = amp;
      this.phase[this.head] = p0 + (this.phaseNow - p0) * Math.min(1, frac);
      this.count = Math.min(this.count + 1, this.amp.length);
    }
  }

  private at(delay: number): [number, number] {
    const f = Math.max(0, delay) / this.step;
    const i = Math.min(Math.floor(f), this.count - 1);
    if (i < 0) return [0, 0];
    const fr = Math.min(1, f - i);
    const n = this.amp.length;
    const a = (this.head - i + n * 2) % n;
    const b = (this.head - Math.min(i + 1, this.count - 1) + n * 2) % n;
    return [lerp(this.amp[a]!, this.amp[b]!, fr), lerp(this.phase[a]!, this.phase[b]!, fr)];
  }

  /** Envelope (0..1) of the wave at a point `delay` seconds of travel from the source. */
  envelope(delay: number): number {
    return this.at(delay)[0];
  }

  /** Signed height (-1..1) at a point `delay` seconds of travel from the source. */
  height(delay: number): number {
    const [a, ph] = this.at(delay);
    return a * Math.sin(ph);
  }
}

/** Resting water line and the tallest crest, as fractions of the stage height. */
export const BASE_Y = 0.72;
export const MAX_RISE = 0.6;

export interface Star {
  /** Horizontal position, 0..1 of the width. */
  x: number;
  /** Vertical position, 0..1 of the height (small = high). */
  y: number;
  /** Wave envelope needed to reach it, 0..1. */
  need: number;
}

/** Stars hang in an arc; the farther and higher, the louder the wave must be. */
export function makeStars(count = 5): Star[] {
  const stars: Star[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const need = lerp(0.5, 0.86, Math.sin(t * Math.PI * 0.5));
    stars.push({ x: lerp(0.3, 0.9, t), y: BASE_Y - need * MAX_RISE, need });
  }
  return stars;
}

/** A star gathers charge while the wave reaches it and slowly loses it otherwise. Returns the new charge (0..1). */
export function stepStar(charge: number, envelope: number, need: number, dt: number): number {
  return clamp01(charge + (envelope >= need ? dt * 2.6 : -dt * 0.5));
}

export const allLit = (charges: number[]) => charges.length > 0 && charges.every((c) => c >= 1);

/** Live sound above this level means the child is making a sound, so the touch cue can go. */
export const SOUND_CUE_LEVEL = 0.12;

/** The on-stage cue stays until the child touches the stage or the microphone hears them. */
export function cueDone(done: boolean, touching: boolean, level: number): boolean {
  return done || touching || level > SOUND_CUE_LEVEL;
}

/** Short instruction for the cue: a drag when there is no microphone, a sound otherwise. */
export function cueLabel(source: 'kit' | 'phone' | 'touch'): string {
  return source === 'touch' ? 'Drag up' : 'Clap or hum';
}
