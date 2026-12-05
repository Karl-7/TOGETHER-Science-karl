// Breath cloud: CO2 in a closed room. A well-mixed box model with real rates, run faster than real time.
// Pure functions, no drawing.
import { clamp } from '../_air/util';

/** Outdoor air today. */
export const OUTDOOR_PPM = 420;
/** Where the haze is at its thickest; the readout keeps counting past it. */
export const HAZE_FULL_PPM = 2600;
/** Room volume in cubic metres (about 5 m x 3.6 m x 2.7 m). */
export const ROOM_M3 = 48;
/** CO2 breathed out by a seated adult, litres per second. */
export const PERSON_LPS = 0.0052;
/** Extra CO2 while breathing hard (after exercise), litres per second. */
export const HARD_BREATH_LPS = 0.03;
/** CO2 a large leafy houseplant takes up in good light, litres per second (a generous figure). */
export const PLANT_LPS = 0.0001;
/** Air changes per hour through gaps with the window shut, and with it wide open. */
export const ACH_CLOSED = 0.5;
export const ACH_OPEN = 7;
/** Simulated seconds per real second: one real second is two minutes in the room. */
export const TIME_SCALE = 120;
export const MAX_PEOPLE = 6;

export interface RoomStep {
  /** Real seconds since the last step. */
  dt: number;
  people: number;
  /** 0..1 how hard you are breathing out on top of resting (touch button or mic). */
  breath: number;
  /** 0 shut .. 1 wide open. */
  windowOpen: number;
  plant: boolean;
}

/** Air changes per hour for a window opening (0..1). */
export const airChanges = (windowOpen: number) => ACH_CLOSED + (ACH_OPEN - ACH_CLOSED) * clamp(windowOpen);

/** Net CO2 added to the room, litres per second. */
export function sourceLps(people: number, breath: number, plant: boolean): number {
  return Math.max(0, people) * PERSON_LPS + clamp(breath) * HARD_BREATH_LPS - (plant ? PLANT_LPS : 0);
}

/** The level the room settles at if nothing changes. */
export function steadyPpm(people: number, windowOpen: number, plant: boolean, breath = 0): number {
  const q = (ROOM_M3 * airChanges(windowOpen)) / 3600; // m3 of outside air per second
  return OUTDOOR_PPM + ((sourceLps(people, breath, plant) / 1000) / q) * 1e6;
}

/** Advance the room's CO2 (ppm). Exact for constant inputs, so any frame rate gives the same curve. */
export function stepPpm(ppm: number, s: RoomStep): number {
  if (!(s.dt > 0)) return ppm;
  const target = steadyPpm(s.people, s.windowOpen, s.plant, s.breath);
  const k = airChanges(s.windowOpen) / 3600;
  const next = target + (ppm - target) * Math.exp(-k * s.dt * TIME_SCALE);
  return Math.max(OUTDOOR_PPM - 20, next);
}

/** Ease toward a live sensor reading (the kit measures the real room). */
export function followSensor(ppm: number, reading: number, dt: number): number {
  if (!Number.isFinite(reading) || reading <= 0) return ppm;
  return reading + (ppm - reading) * Math.exp(-2.5 * Math.max(0, dt));
}

export type BandId = 'good' | 'fair' | 'poor' | 'bad';
export interface Band {
  id: BandId;
  label: string;
  color: string;
}
export const BANDS: (Band & { below: number })[] = [
  { id: 'good', label: 'Good', color: '#2f8a5b', below: 800 },
  { id: 'fair', label: 'Fair', color: '#b98a12', below: 1200 },
  { id: 'poor', label: 'Poor', color: '#c8641e', below: 2000 },
  { id: 'bad', label: 'Very poor', color: '#b23a3a', below: Infinity },
];

/** Common indoor air guidance bands. */
export function bandOf(ppm: number): Band {
  const b = BANDS.find((x) => ppm < x.below) ?? BANDS[BANDS.length - 1]!;
  return { id: b.id, label: b.label, color: b.color };
}

/** CO2 ppm to a 0..1 haze level. */
export function ppmToLevel(ppm: number): number {
  if (!Number.isFinite(ppm)) return 0;
  return clamp((ppm - OUTDOOR_PPM) / (HAZE_FULL_PPM - OUTDOOR_PPM));
}

/** Smooth a 0..1 breath intensity toward holding / not holding. */
export function breathEnvelope(current: number, holding: boolean, dt: number): number {
  const target = holding ? 1 : 0;
  const rate = holding ? 7 : 4;
  return target + (current - target) * Math.exp(-rate * dt);
}

/** Blowing into the phone mic counts as breathing once it is clearly louder than room noise. */
export function micBreath(sound01: number): number {
  return clamp((sound01 - 0.12) / 0.4);
}

/** 0..1 how drowsy people get: noticeable from about 1400 ppm, strong past 2500. */
export function drowsiness(ppm: number): number {
  return clamp((ppm - 1400) / 1200);
}

/** How many haze particles to keep alive for a level. */
export function targetParticles(level: number, max: number): number {
  return Math.round(clamp(level) ** 0.9 * max);
}

export type Exit = 'leave' | 'absorb' | 'fade';

/** Which way the next excess particle goes, weighted by how much each route is removing. */
export function pickExit(windowOpen: number, plant: boolean, roll: number): Exit {
  const leak = ACH_CLOSED;
  const win = airChanges(windowOpen) - ACH_CLOSED;
  // The plant's share is tiny in reality; give it a visible sliver so its leaves can be seen working.
  const leaf = plant ? 0.25 : 0;
  const x = roll * (leak + win + leaf);
  if (x < win) return 'leave';
  if (x < win + leaf) return 'absorb';
  return 'fade';
}
