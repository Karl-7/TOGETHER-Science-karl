// The raw frame the engine ticks on, ported from the lab's app.js (`sim`, `simInputs`, `simZones`, `rawInputs`):
// from the board while it is live, otherwise from the on-screen simulator.
import type { LabRaw } from '../engine/lab';
import type { BoardLink } from './board';

/** The simulator's sliders (the lab page's index.html): range and starting value. */
export const SLIDERS = {
  dist: { min: 20, max: 1500, value: 400 },
  roll: { min: -120, max: 120, value: 0 },
  pitch: { min: -80, max: 80, value: 0 },
  spin: { min: 0, max: 250, value: 0 },
  mic: { min: 0, max: 100, value: 0 },
} as const;
export type SliderId = keyof typeof SLIDERS;

/** The swinging board: a 50 cm pendulum's period (s) and its peak rate (deg/s), app.js simInputs. */
const SWING_PERIOD = 1.42;
const SWING_DPS = 70;
/** How long one tap on Shake lasts and how long the board falls, seconds (app.js start). */
export const SHAKE_TAP = 0.25;
export const FALL_TIME = 0.3;
/** The roll the board takes while P (pour) is held, degrees (app.js simInputs). */
const POUR_ROLL = 85;

/** Index 0, 1 = buttons 1 and 2; index 2 = the knob's push, which is "button 3". */
export interface SimState {
  slider: Record<SliderId, number>;
  swing: boolean;
  knob: number;
  down: [boolean, boolean, boolean];
  presses: [number, number, number];
  shakeUntil: number;
  fallUntil: number;
  shaking: boolean;
  pouring: boolean;
}

export const newSim = (): SimState => ({
  slider: { dist: SLIDERS.dist.value, roll: SLIDERS.roll.value, pitch: SLIDERS.pitch.value, spin: SLIDERS.spin.value, mic: SLIDERS.mic.value },
  swing: false,
  knob: 0,
  down: [false, false, false],
  presses: [0, 0, 0],
  shakeUntil: 0,
  fallUntil: 0,
  shaking: false,
  pouring: false,
});

export function press(sim: SimState, i: 0 | 1 | 2) {
  if (!sim.down[i]) {
    sim.down[i] = true;
    sim.presses[i] += 1;
  }
}
export function release(sim: SimState, i: 0 | 1 | 2) {
  sim.down[i] = false;
}

type Motion = Pick<LabRaw, 'dist' | 'ax' | 'ay' | 'az' | 'gx' | 'gy' | 'gz'>;

export function simInputs(sim: SimState, now: number): Motion {
  const roll = ((sim.pouring ? POUR_ROLL : sim.slider.roll) * Math.PI) / 180;
  const pitch = (sim.slider.pitch * Math.PI) / 180;
  let ay = Math.sin(roll);
  let ax = Math.sin(pitch) * Math.cos(roll);
  let az = Math.cos(roll) * Math.cos(pitch);
  let gx = 0;
  const gz = sim.slider.spin;
  if (sim.swing) gx = SWING_DPS * Math.sin((2 * Math.PI * now) / SWING_PERIOD);
  if (now < sim.fallUntil) {
    ax = 0;
    ay = 0;
    az = 0.03;
  } else if (sim.shaking || now < sim.shakeUntil) {
    ax += Math.random() * 2 - 1;
    az += 1.6;
  }
  const d = sim.slider.dist;
  return { dist: d >= SLIDERS.dist.max ? null : d, ax, ay, az, gx, gy: 0, gz };
}

/**
 * A made-up depth picture for the simulator, marked zones_sim so the drawing says so: a flat wall at the Distance
 * slider (none at its far end, as for the distance) and a ball half as far away, which the two Tilt sliders move
 * across the 8 x 8 zones.
 */
export function simZones(sim: SimState): number[] {
  const d = sim.slider.dist;
  const wallMm = d >= SLIDERS.dist.max ? 0 : d;
  const cx = 3.5 + 3.5 * Math.sin((sim.slider.roll * Math.PI) / 180);
  const cy = 3.5 + 3.5 * Math.sin((sim.slider.pitch * Math.PI) / 180);
  const z: number[] = [];
  for (let i = 0; i < 64; i++) {
    const dx = (i % 8) - cx;
    const dy = Math.floor(i / 8) - cy;
    z.push(dx * dx + dy * dy <= 4 ? Math.round((wallMm || SLIDERS.dist.max) / 2) : wallMm);
  }
  return z;
}

/**
 * The frame for the engine (app.js rawInputs). On the board, the on-screen buttons and knob still add to the
 * board's own; the knob counts from where it stood when the board's first line (or the experiment) came.
 * `mic` is the laptop microphone's level, or null when it is off and the Sound slider stands in.
 */
export function rawInputs(board: BoardLink, sim: SimState, now: number, wantZones: boolean, mic: number | null): LabRaw {
  const L = board.live() ? board.last : null;
  let r: LabRaw;
  if (L) {
    r = {
      dist: L.dist, ax: L.ax, ay: L.ay, az: L.az, gx: L.gx, gy: L.gy, gz: L.gz, dev: L.dev,
      knob: L.knob - board.knob0 + sim.knob,
      down: sim.down.map((d, i) => d || !!(L.mask & (1 << i))),
      presses: sim.presses.map((n, i) => n + L.presses[i]!),
      mic: 0,
    };
    if (board.zones) r.zones = board.zones;
  } else {
    r = { ...simInputs(sim, now), knob: sim.knob, down: sim.down.slice(), presses: sim.presses.slice(), mic: 0 };
    if (wantZones) {
      r.zones = simZones(sim);
      r.zones_sim = true;
    }
  }
  r.mic = mic ?? sim.slider.mic / 100; // the board has no microphone: the laptop listens
  return r;
}
