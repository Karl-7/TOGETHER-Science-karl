// The Hands-on Lab's engine and scene drawers, unchanged from the lab (web/engine.js, web/scenes*.js at lab commit
// 79302c7). They are plain scripts that hang `LabEngine` and `LabScenes` on the global object; importing them here
// for their side effect, in the lab page's script order, runs them once in Vite and in vitest alike. This module is
// the only place that reaches for the globals, and it gives them types.
import './engine.js';
import './scenes.js';
import './scenes-chem.js';
import './scenes-mech.js';
import './scenes-waves.js';
import './scenes-misc.js';

export type RGB = [number, number, number];

/** One readout: where its number comes from is `kind` (measured, calculated, simulated or set). */
export interface LabRead {
  label: string;
  value: number | string;
  unit: string;
  digits: number;
  kind: string;
  err?: number;
}

/** The inputs as the engine derived them from the raw frame (engine.js `inputs`). */
export interface LabInputs {
  dist: number | null;
  knob: number;
  roll: number;
  pitch: number;
  gyro: number;
  mic: number;
  down: boolean[];
  press: boolean[];
}

/** One output frame (engine.js `Out`). */
export interface LabOut {
  px: RGB[];
  vib: number;
  spin: number;
  tone: { f: number; vol: number } | null;
  tone2: { f: number; vol: number } | null;
  clicks: number;
  noise: number;
  beeps: { f: number; ms: number }[];
  reads: LabRead[];
  plots: Record<string, number>;
  ring: RGB | null;
  btn: (RGB | null)[];
  scene: ({ kind: string } & Record<string, unknown>) | null;
  lcd: { title: string; big: string; note: string; color: RGB; level: number } | null;
  msg: string | null;
  errors: string[];
  inputs?: LabInputs;
}

/** The raw frame the page hands the engine (app.js `rawInputs`). */
export interface LabRaw {
  dist: number | null;
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
  /** The board's clock in seconds, only while a board is live. */
  dev?: number;
  knob: number;
  down: boolean[];
  presses: number[];
  zones?: readonly (number | null)[];
  zones_sim?: boolean;
  mic: number;
}

export interface LabEngineInstance {
  load(plan: unknown): void;
  tick(raw: LabRaw, now: number): LabOut;
  restartTiming(): void;
  resetLab(): void;
}

export interface LabEngineApi {
  create(catalog: unknown): LabEngineInstance;
  median(a: readonly number[]): number;
}

export interface LabScenesApi {
  kinds: Record<string, unknown>;
  draw(g: CanvasRenderingContext2D, W: number, H: number, O: LabOut, t: number): void;
}

const root = globalThis as unknown as { LabEngine: LabEngineApi; LabScenes: LabScenesApi };

export const LabEngine: LabEngineApi = root.LabEngine;
export const LabScenes: LabScenesApi = root.LabScenes;

/** The logical size every scene drawer draws in (scenes.js). */
export const SCENE_W = 720;
export const SCENE_H = 400;
