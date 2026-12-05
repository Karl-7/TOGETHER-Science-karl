// Breath cloud on the board: the kit has no CO2 sensor, so the hands drive the room model and the board shows its
// CO2. Pure mappings from hand and room to lights, speaker and screen.
import { clamp } from '../_air/util';
import { BANDS, HAZE_FULL_PPM, MAX_PEOPLE, OUTDOOR_PPM, bandOf, ppmToLevel } from './model';

export type Rgb = [number, number, number];

/** Breathing out near the distance sensor: nearer is harder. `n` is 0 (touching) .. 1 (far or nothing in view). */
export const handBreath = (n: number) => (1 - clamp(n)) ** 2;

/** Room ventilation from the knob (0.5 is where it sat: shut; turn on to open) and a fanning shake, 0..1 each. */
export function ventilation(knobN: number, shake: number): number {
  return clamp(clamp((knobN - 0.5) * 2) + 0.6 * clamp(shake));
}

/** Next head-count when button 1 is pressed: 1..MAX_PEOPLE, then back to 1. */
export const nextPeople = (n: number) => (n >= MAX_PEOPLE ? 1 : n + 1);

/** CO2 above this is "poor" air by the model's own bands: the warning starts here. */
export const ALERT_PPM = BANDS.find((b) => b.id === 'fair')!.below;
/** Seconds between warning beeps while the air stays poor. */
export const ALERT_EVERY = 6;

/** Warning beep: when the level crosses the alert line, then every ALERT_EVERY seconds while it stays above. */
export function alertBeep(ppm: number, wasAbove: boolean, sinceBeep: number): { beep: { f: number; ms: number } | null; above: boolean } {
  const above = ppm >= ALERT_PPM;
  const due = above && (!wasAbove || sinceBeep >= ALERT_EVERY);
  // the further over, the higher the pitch
  const f = 600 + 900 * clamp((ppm - ALERT_PPM) / (HAZE_FULL_PPM - ALERT_PPM));
  return { beep: due ? { f: Math.round(f), ms: 160 } : null, above };
}

/** Cell colour of the scale: green at the bottom to red at the top. */
export function scaleColour(rank: number, cells = 9): Rgb {
  const t = clamp(rank / (cells - 1));
  return [Math.round(255 * clamp(t * 2)), Math.round(255 * clamp(2 - t * 2)), 0];
}

/** 3x3 grid as a CO2 gauge, filling from the bottom row up (left to right within a row): green low, red high. */
export function co2Lights(ppm: number): Rgb[] {
  const filled = ppmToLevel(ppm) * 9;
  return Array.from({ length: 9 }, (_, i) => {
    const rank = (2 - Math.floor(i / 3)) * 3 + (i % 3);
    const k = clamp(filled - rank);
    const c = scaleColour(rank);
    return [Math.round(c[0] * k), Math.round(c[1] * k), 0];
  });
}

/** Small screen: the reading, the band of air quality and how many people breathe. */
export function co2Screen(ppm: number, people: number) {
  const band = bandOf(ppm);
  const idx = BANDS.findIndex((b) => b.id === band.id);
  return {
    title: 'CO2 in the room',
    big: `${Math.round(Math.max(OUTDOOR_PPM - 20, ppm) / 5) * 5} ppm`,
    note: `${band.label}, ${people} ${people === 1 ? 'person' : 'people'}`,
    color: scaleColour((idx / (BANDS.length - 1)) * 8),
    level: ppmToLevel(ppm),
  };
}
