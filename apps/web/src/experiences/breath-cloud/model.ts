// Breath cloud: how stale the room is, and how it clears. Pure functions, no drawing.
import { clamp } from '../_air/util';

export const BASE_PPM = 420;
export const STUFFY_PPM = 3000;
/** Cloud level the room must reach before the clearing challenge begins. */
export const FILL_LINE = 0.66;
/** Level the room must drop under to count as fresh. */
export const FRESH_LINE = 0.16;

/** CO2 ppm to a 0..1 stuffiness level. */
export function ppmToLevel(ppm: number): number {
  if (!Number.isFinite(ppm)) return 0;
  return clamp((ppm - BASE_PPM) / (STUFFY_PPM - BASE_PPM));
}

/** How much a new sensor reading adds to the room: only rises count, small jitter is ignored. */
export function sensorRise(prev: number, next: number, deadband = 0.003): number {
  return Math.max(0, next - prev - deadband);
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

export const RATES = {
  /** Level gained per second of a full breath. */
  breath: 0.17,
  /** Gain on each unit the sensor rises. */
  sensorGain: 1.15,
  /** Level lost per second by itself. */
  natural: 0.01,
  /** Level lost per second with a healthy plant. */
  plant: 0.034,
  /** Level lost per second with the window open. */
  window: 0.27,
} as const;

export interface RoomStep {
  dt: number;
  /** 0..1 breath intensity from the touch button or the mic. */
  breath: number;
  /** Level the sensor added since last frame (see sensorRise). */
  sensorAdd: number;
  windowOpen: boolean;
  /** 0..1 how well the plant is absorbing. */
  plant: number;
}

export function removalRates(windowOpen: boolean, plant: number) {
  return {
    natural: RATES.natural,
    plant: RATES.plant * clamp(plant),
    window: windowOpen ? RATES.window : 0,
  };
}

export function stepLevel(level: number, s: RoomStep): number {
  const gain = s.breath * RATES.breath * s.dt + s.sensorAdd * RATES.sensorGain;
  const r = removalRates(s.windowOpen, s.plant);
  const loss = (r.natural + r.plant + r.window) * s.dt * (0.35 + 0.65 * level);
  return clamp(level + gain - loss);
}

export type Phase = 'fill' | 'clear' | 'fresh';

/** Fill the room, then clear it below the line. */
export function stepPhase(phase: Phase, level: number): Phase {
  if (phase === 'fill') return level >= FILL_LINE ? 'clear' : 'fill';
  if (phase === 'clear') return level <= FRESH_LINE ? 'fresh' : 'clear';
  return 'fresh';
}

/** 0..1 yawn strength for a student; sleepier students (personality near 1) yawn later. */
export function yawnAmount(level: number, personality: number): number {
  const start = 0.32 + clamp(personality) * 0.2;
  return clamp((level - start) / 0.22);
}

/** How many cloud particles to keep alive for a level. */
export function targetParticles(level: number, max: number): number {
  return Math.round(clamp(level) ** 0.9 * max);
}

export type Exit = 'leave' | 'absorb' | 'fade';

/** Which way the next excess particle goes, weighted by how fast each route is clearing the room. */
export function pickExit(windowOpen: boolean, plant: number, roll: number): Exit {
  const r = removalRates(windowOpen, plant);
  const total = r.natural + r.plant + r.window;
  const x = roll * total;
  if (x < r.window) return 'leave';
  if (x < r.window + r.plant) return 'absorb';
  return 'fade';
}
